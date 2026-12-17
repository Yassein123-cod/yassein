-- Privileged mutations require non-forgeable organization membership.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'Manual journal deletion requires secured organization membership';
  END IF;
END;
$$;

CREATE TABLE public.journal_entry_deletion_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  old_entry JSONB NOT NULL,
  old_lines JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.journal_entry_deletion_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.journal_entry_deletion_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.journal_entry_deletion_audit TO authenticated;
CREATE POLICY journal_entry_deletion_audit_read ON public.journal_entry_deletion_audit
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = journal_entry_deletion_audit.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );

CREATE FUNCTION public.delete_manual_journal_entry(p_org_id UUID, p_entry_id UUID, p_expected JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_entry public.journal_entries%ROWTYPE;
  v_lines JSONB;
  v_snapshot_lines JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = p_org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'JOURNAL_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries
    WHERE id = p_entry_id AND org_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOURNAL_NOT_FOUND'; END IF;
  IF v_entry.reference_type IN ('invoice', 'purchase_invoice') THEN
    RAISE EXCEPTION 'JOURNAL_INVOICE_LINKED';
  END IF;
  IF v_entry.reference_type IS DISTINCT FROM 'manual'
    OR v_entry.reference_id IS NOT NULL OR v_entry.status IS DISTINCT FROM 'posted' THEN
    RAISE EXCEPTION 'JOURNAL_NOT_MANUAL';
  END IF;

  PERFORM 1 FROM public.journal_lines WHERE entry_id = p_entry_id ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.bank_reconciliation_items r
      JOIN public.journal_lines l ON l.id = r.journal_line_id WHERE l.entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'JOURNAL_RECONCILED';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb),
    COALESCE(jsonb_agg(jsonb_build_object(
      'id', l.id, 'account_id', l.account_id, 'debit', l.debit,
      'credit', l.credit, 'memo', l.memo
    ) ORDER BY l.id), '[]'::jsonb)
    INTO v_lines, v_snapshot_lines
    FROM public.journal_lines l WHERE l.entry_id = p_entry_id;
  IF jsonb_array_length(v_lines) = 0 THEN RAISE EXCEPTION 'JOURNAL_NO_LINES'; END IF;
  IF p_expected IS DISTINCT FROM jsonb_build_object(
    'entry_number', v_entry.entry_number, 'entry_date', v_entry.entry_date,
    'description', v_entry.description, 'branch_id', v_entry.branch_id, 'lines', v_snapshot_lines
  ) THEN RAISE EXCEPTION 'JOURNAL_CHANGED'; END IF;

  INSERT INTO public.journal_entry_deletion_audit (org_id, entry_id, actor_id, old_entry, old_lines)
    VALUES (p_org_id, p_entry_id, auth.uid(), to_jsonb(v_entry), v_lines);
  DELETE FROM public.journal_lines WHERE entry_id = p_entry_id;
  DELETE FROM public.journal_entries WHERE id = p_entry_id AND org_id = p_org_id;
  RETURN jsonb_build_object('entry_id', p_entry_id);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_manual_journal_entry(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_manual_journal_entry(UUID, UUID, JSONB) TO authenticated;
NOTIFY pgrst, 'reload schema';
