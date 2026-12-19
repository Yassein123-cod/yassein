-- Membership must not be writable by API users outside the controlled function below.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'Branch isolation requires secured organization membership';
  END IF;
END;
$$;

ALTER TABLE public.org_users ADD COLUMN IF NOT EXISTS branch_id UUID;

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.org_users u
    LEFT JOIN public.branches b ON b.id = u.branch_id AND b.org_id = u.org_id
    WHERE u.branch_id IS NOT NULL AND b.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Organization memberships contain invalid branch assignments';
  END IF;
  FOR constraint_name IN
    SELECT c.conname FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'branch_id'
    WHERE c.conrelid = 'public.org_users'::regclass AND c.contype = 'f'
      AND c.conkey = ARRAY[a.attnum]::SMALLINT[]
  LOOP
    EXECUTE format('ALTER TABLE public.org_users DROP CONSTRAINT %I', constraint_name);
  END LOOP;
  ALTER TABLE public.org_users ADD CONSTRAINT org_users_branch_id_fkey
    FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE RESTRICT;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_branch(p_org_id UUID, p_branch_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL
    AND (p_branch_id IS NULL OR EXISTS (
      SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.org_id = p_org_id
    ))
    AND EXISTS (
      SELECT 1 FROM public.org_users u
      WHERE u.org_id = p_org_id AND u.auth_user_id = auth.uid()
        AND COALESCE(u.is_active, true)
        AND (u.role IN ('owner', 'admin') OR u.branch_id IS NULL OR u.branch_id = p_branch_id)
    );
$$;
REVOKE ALL ON FUNCTION public.can_access_branch(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_branch(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_user_branch(p_org_id UUID, p_membership_id UUID, p_branch_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = p_org_id
    AND u.auth_user_id = auth.uid() AND COALESCE(u.is_active, true) AND u.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'BRANCH_MANAGEMENT_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'INVALID_USER_BRANCH';
  END IF;
  UPDATE public.org_users SET branch_id = p_branch_id WHERE id = p_membership_id AND org_id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_user_branch(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_user_branch(UUID, UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_user_branches(p_org_id UUID)
RETURNS TABLE (id UUID, full_name TEXT, email TEXT, role TEXT, branch_id UUID)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = p_org_id
    AND u.auth_user_id = auth.uid() AND COALESCE(u.is_active, true) AND u.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'BRANCH_MANAGEMENT_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT u.id, u.full_name::TEXT, u.email::TEXT, u.role::TEXT, u.branch_id
    FROM public.org_users u WHERE u.org_id = p_org_id ORDER BY u.full_name, u.id;
END;
$$;
REVOKE ALL ON FUNCTION public.list_user_branches(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_user_branches(UUID) TO authenticated;

REVOKE ALL ON public.invoices, public.purchase_invoices, public.journal_entries, public.journal_lines FROM PUBLIC, anon;
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['invoices', 'purchase_invoices', 'journal_entries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS branch_isolation ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY branch_isolation ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.can_access_branch(org_id, branch_id)) WITH CHECK (public.can_access_branch(org_id, branch_id))',
      table_name
    );
  END LOOP;
END;
$$;

ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS branch_isolation ON public.journal_lines;
CREATE POLICY branch_isolation ON public.journal_lines AS RESTRICTIVE FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.journal_entries e WHERE e.id = journal_lines.entry_id
    AND public.can_access_branch(e.org_id, e.branch_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.journal_entries e WHERE e.id = journal_lines.entry_id
    AND public.can_access_branch(e.org_id, e.branch_id)));

-- Definer RPCs bypass RLS; enforce the same branch check on their writes.
CREATE OR REPLACE FUNCTION public.enforce_branch_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP <> 'INSERT' AND NOT public.can_access_branch(OLD.org_id, OLD.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'DELETE' AND NOT public.can_access_branch(NEW.org_id, NEW.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_journal_line_branch_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP <> 'INSERT' AND NOT EXISTS (
    SELECT 1 FROM public.journal_entries e WHERE e.id = OLD.entry_id
      AND public.can_access_branch(e.org_id, e.branch_id)
  ) THEN RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF TG_OP <> 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.journal_entries e WHERE e.id = NEW.entry_id
      AND public.can_access_branch(e.org_id, e.branch_id)
  ) THEN RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['invoices', 'purchase_invoices', 'journal_entries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS branch_write_guard ON public.%I', table_name);
    EXECUTE format('CREATE TRIGGER branch_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_write()', table_name);
  END LOOP;
END;
$$;
DROP TRIGGER IF EXISTS branch_write_guard ON public.journal_lines;
CREATE TRIGGER branch_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.enforce_journal_line_branch_write();

-- Read-only RPCs must run with the caller's RLS rather than bypassing it.
DO $$
BEGIN
  IF to_regprocedure('public.get_bank_reconciliation_lines(uuid,uuid,date,date)') IS NOT NULL THEN
    ALTER FUNCTION public.get_bank_reconciliation_lines(UUID, UUID, DATE, DATE) SECURITY INVOKER;
  END IF;
  IF to_regprocedure('public.get_expense_baseline(uuid,uuid,uuid,date,integer)') IS NOT NULL THEN
    ALTER FUNCTION public.get_expense_baseline(UUID, UUID, UUID, DATE, INTEGER) SECURITY INVOKER;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_reconciliation_line_branch()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
    WHERE l.id = NEW.journal_line_id AND e.org_id = NEW.org_id
      AND public.can_access_branch(e.org_id, e.branch_id)
  ) THEN RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END;
$$;
DO $$
BEGIN
  IF to_regclass('public.bank_reconciliations') IS NOT NULL THEN
    REVOKE ALL ON public.bank_reconciliations FROM PUBLIC, anon;
    DROP POLICY IF EXISTS branch_isolation ON public.bank_reconciliations;
    CREATE POLICY branch_isolation ON public.bank_reconciliations AS RESTRICTIVE FOR SELECT TO authenticated
      USING (public.can_access_branch(org_id, branch_id));
    DROP TRIGGER IF EXISTS branch_write_guard ON public.bank_reconciliations;
    CREATE TRIGGER branch_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.bank_reconciliations
      FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_write();
  END IF;
  IF to_regclass('public.bank_reconciliation_items') IS NOT NULL THEN
    REVOKE ALL ON public.bank_reconciliation_items FROM PUBLIC, anon;
    DROP POLICY IF EXISTS branch_isolation ON public.bank_reconciliation_items;
    CREATE POLICY branch_isolation ON public.bank_reconciliation_items AS RESTRICTIVE FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
        WHERE l.id = bank_reconciliation_items.journal_line_id AND e.org_id = bank_reconciliation_items.org_id
          AND public.can_access_branch(e.org_id, e.branch_id)));
    DROP TRIGGER IF EXISTS branch_write_guard ON public.bank_reconciliation_items;
    CREATE TRIGGER branch_write_guard BEFORE INSERT OR UPDATE ON public.bank_reconciliation_items
      FOR EACH ROW EXECUTE FUNCTION public.enforce_reconciliation_line_branch();
  END IF;
END;
$$;

DO $outer$
BEGIN
  IF to_regprocedure('public.issue_invoice_share_token(uuid)') IS NOT NULL THEN
    EXECUTE $definition$
      CREATE OR REPLACE FUNCTION public.issue_invoice_share_token(p_invoice_id UUID)
      RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $body$
      DECLARE
        v_org_id UUID;
        v_branch_id UUID;
        v_token UUID;
      BEGIN
        SELECT i.org_id, i.branch_id, i.share_token INTO v_org_id, v_branch_id, v_token
          FROM public.invoices i WHERE i.id = p_invoice_id FOR UPDATE;
        IF NOT FOUND OR NOT public.can_access_branch(v_org_id, v_branch_id) THEN
          RAISE EXCEPTION 'Invoice not found or access denied' USING ERRCODE = '42501';
        END IF;
        IF v_token IS NULL THEN
          UPDATE public.invoices SET share_token = gen_random_uuid()
            WHERE id = p_invoice_id RETURNING share_token INTO v_token;
        END IF;
        RETURN v_token;
      END;
      $body$;
    $definition$;
  END IF;
END;
$outer$;

NOTIFY pgrst, 'reload schema';
