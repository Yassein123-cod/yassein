-- Bank & POS reconciliation: sessions, reconciled items and atomic posting.
-- Safe to re-run. Reconciled records are never deleted by this migration.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'journal_lines'
      AND column_name = 'id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'public.journal_lines.id must be a UUID column to support bank reconciliation';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  bank_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  expense_account_id UUID REFERENCES public.accounts(id) ON DELETE RESTRICT,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  statement_name TEXT,
  matched_count INTEGER NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
  commission_total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (commission_total >= 0),
  journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  journal_entry_number TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (period_to >= period_from)
);

CREATE INDEX IF NOT EXISTS bank_reconciliations_org_created_idx
  ON public.bank_reconciliations (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bank_reconciliation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  reconciliation_id UUID NOT NULL REFERENCES public.bank_reconciliations(id) ON DELETE CASCADE,
  bank_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  item_type TEXT NOT NULL CHECK (item_type IN ('matched', 'commission', 'commission_adjustment')),
  match_method TEXT NOT NULL CHECK (match_method IN ('auto', 'manual', 'system')),
  journal_line_id UUID NOT NULL REFERENCES public.journal_lines(id) ON DELETE RESTRICT,
  bank_row_key TEXT,
  bank_date DATE,
  bank_description TEXT,
  bank_amount NUMERIC(14, 2),
  system_amount NUMERIC(14, 2) NOT NULL,
  difference_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (difference_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (item_type = 'commission_adjustment' AND bank_row_key IS NULL AND bank_amount IS NULL)
    OR (item_type <> 'commission_adjustment' AND bank_row_key IS NOT NULL
        AND bank_date IS NOT NULL AND bank_amount IS NOT NULL)
  ),
  CHECK (
    (item_type = 'commission' AND difference_amount > 0)
    OR (item_type <> 'commission' AND difference_amount = 0)
  )
);

-- A journal movement, and a statement line, can each be reconciled only once.
CREATE UNIQUE INDEX IF NOT EXISTS bank_reconciliation_items_line_unique
  ON public.bank_reconciliation_items (journal_line_id);
CREATE UNIQUE INDEX IF NOT EXISTS bank_reconciliation_items_bank_row_unique
  ON public.bank_reconciliation_items (org_id, bank_account_id, bank_row_key)
  WHERE bank_row_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS bank_reconciliation_items_period_idx
  ON public.bank_reconciliation_items (org_id, bank_account_id, bank_date);
CREATE INDEX IF NOT EXISTS bank_reconciliation_items_session_idx
  ON public.bank_reconciliation_items (reconciliation_id);

ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_reconciliation_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_reconciliations, public.bank_reconciliation_items FROM anon, authenticated;
GRANT SELECT ON public.bank_reconciliations, public.bank_reconciliation_items TO authenticated;

-- Members read their own organization only; all writes go through post_bank_reconciliation().
DROP POLICY IF EXISTS bank_reconciliations_org_read ON public.bank_reconciliations;
CREATE POLICY bank_reconciliations_org_read ON public.bank_reconciliations
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = bank_reconciliations.org_id
      AND org_users.auth_user_id = auth.uid()
  ));

DROP POLICY IF EXISTS bank_reconciliation_items_org_read ON public.bank_reconciliation_items;
CREATE POLICY bank_reconciliation_items_org_read ON public.bank_reconciliation_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = bank_reconciliation_items.org_id
      AND org_users.auth_user_id = auth.uid()
  ));

-- Posted movements on one account for a period, flagged when already reconciled.
CREATE OR REPLACE FUNCTION public.get_bank_reconciliation_lines(
  p_org_id UUID,
  p_account_id UUID,
  p_from DATE,
  p_to DATE
)
RETURNS TABLE (
  line_id UUID,
  entry_id UUID,
  entry_number TEXT,
  entry_date DATE,
  description TEXT,
  memo TEXT,
  debit NUMERIC,
  credit NUMERIC,
  reconciled BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'Choose a valid reconciliation period';
  END IF;
  IF p_to - p_from > 420 THEN
    RAISE EXCEPTION 'The reconciliation period cannot exceed one year';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.accounts
    WHERE accounts.id = p_account_id AND accounts.org_id = p_org_id AND accounts.account_type = 'asset'
  ) THEN
    RAISE EXCEPTION 'Choose a bank or POS account belonging to this organization';
  END IF;

  RETURN QUERY
  SELECT
    jl.id,
    je.id,
    je.entry_number::TEXT,
    je.entry_date::DATE,
    je.description::TEXT,
    jl.memo::TEXT,
    jl.debit::NUMERIC,
    jl.credit::NUMERIC,
    EXISTS (SELECT 1 FROM public.bank_reconciliation_items i WHERE i.journal_line_id = jl.id)
  FROM public.journal_lines jl
  JOIN public.journal_entries je ON je.id = jl.entry_id
  WHERE je.org_id = p_org_id
    AND je.status = 'posted'
    AND jl.account_id = p_account_id
    AND je.entry_date >= p_from
    AND je.entry_date <= p_to
  ORDER BY je.entry_date, jl.id;
END;
$$;

-- p_items: [{journal_line_id, bank_row_key, bank_date, bank_description, bank_amount, match_type}]
-- match_type is 'auto' or 'manual'. System amounts and differences are always recomputed here.
-- One call = one transaction: reconciliation record, items and the commission journal entry.
CREATE OR REPLACE FUNCTION public.post_bank_reconciliation(
  p_org_id UUID,
  p_branch_id UUID,
  p_bank_account_id UUID,
  p_expense_account_id UUID,
  p_period_from DATE,
  p_period_to DATE,
  p_statement_name TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch_name TEXT;
  v_bank_type TEXT;
  v_expense_type TEXT;
  v_reconciliation_id UUID;
  v_item JSONB;
  v_line_id UUID;
  v_line_debit NUMERIC;
  v_line_credit NUMERIC;
  v_system NUMERIC(14, 2);
  v_bank NUMERIC(14, 2);
  v_diff NUMERIC(14, 2);
  v_type TEXT;
  v_method TEXT;
  v_key TEXT;
  v_count INTEGER := 0;
  v_commission NUMERIC(14, 2) := 0;
  v_entry_id UUID;
  v_entry_number TEXT;
  v_adjust_line_id UUID;
  v_has_access BOOLEAN;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization' USING ERRCODE = '42501';
  END IF;

  -- Soft lock: expired organizations cannot record reconciliations (only when the subscriptions migration is installed).
  IF to_regprocedure('public.organization_has_active_access(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT public.organization_has_active_access($1)' INTO v_has_access USING p_org_id;
    IF NOT COALESCE(v_has_access, FALSE) THEN
      RAISE EXCEPTION 'Subscription expired. Renew the subscription to add or change records.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_period_from IS NULL OR p_period_to IS NULL OR p_period_to < p_period_from THEN
    RAISE EXCEPTION 'Choose a valid reconciliation period';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No reconciliation items were supplied';
  END IF;
  IF jsonb_array_length(p_items) > 2000 THEN
    RAISE EXCEPTION 'A reconciliation can contain at most 2000 items';
  END IF;

  SELECT branches.name INTO v_branch_name
  FROM public.branches
  WHERE branches.id = p_branch_id AND branches.org_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch does not belong to this organization';
  END IF;

  SELECT accounts.account_type INTO v_bank_type
  FROM public.accounts
  WHERE accounts.id = p_bank_account_id AND accounts.org_id = p_org_id;
  IF NOT FOUND OR v_bank_type <> 'asset' THEN
    RAISE EXCEPTION 'Choose a bank or POS account belonging to this organization';
  END IF;

  INSERT INTO public.bank_reconciliations (
    org_id, branch_id, bank_account_id, period_from, period_to, statement_name, created_by
  )
  VALUES (
    p_org_id, p_branch_id, p_bank_account_id, p_period_from, p_period_to,
    NULLIF(left(btrim(COALESCE(p_statement_name, '')), 200), ''), auth.uid()
  )
  RETURNING id INTO v_reconciliation_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_line_id := (v_item ->> 'journal_line_id')::UUID;
    v_key := btrim(COALESCE(v_item ->> 'bank_row_key', ''));
    v_method := COALESCE(v_item ->> 'match_type', '');
    v_bank := (v_item ->> 'bank_amount')::NUMERIC;

    IF v_key = '' OR length(v_key) > 500 THEN
      RAISE EXCEPTION 'Every item needs a valid statement row key';
    END IF;
    IF v_method NOT IN ('auto', 'manual') THEN
      RAISE EXCEPTION 'Unknown match type';
    END IF;
    IF v_bank IS NULL OR v_bank = 0 OR v_bank <> round(v_bank, 2) THEN
      RAISE EXCEPTION 'Statement amounts must be non-zero with at most two decimal places';
    END IF;

    SELECT jl.debit, jl.credit INTO v_line_debit, v_line_credit
    FROM public.journal_lines jl
    JOIN public.journal_entries je ON je.id = jl.entry_id
    WHERE jl.id = v_line_id
      AND jl.account_id = p_bank_account_id
      AND je.org_id = p_org_id
      AND je.status = 'posted'
    FOR UPDATE OF jl;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A selected movement is not a posted entry on the chosen account';
    END IF;

    IF EXISTS (SELECT 1 FROM public.bank_reconciliation_items WHERE journal_line_id = v_line_id) THEN
      RAISE EXCEPTION 'A selected movement was already reconciled';
    END IF;

    v_system := round(COALESCE(v_line_debit, 0) - COALESCE(v_line_credit, 0), 2);
    IF v_system = 0 OR sign(v_system) <> sign(v_bank) THEN
      RAISE EXCEPTION 'Statement and system movements must have the same direction';
    END IF;

    IF v_system > 0 THEN
      IF v_bank > v_system THEN
        RAISE EXCEPTION 'A bank deposit cannot exceed the recorded system amount';
      END IF;
      v_diff := v_system - v_bank;
    ELSE
      IF v_bank <> v_system THEN
        RAISE EXCEPTION 'Withdrawals must match the system amount exactly';
      END IF;
      v_diff := 0;
    END IF;

    v_type := CASE WHEN v_diff > 0 THEN 'commission' ELSE 'matched' END;

    INSERT INTO public.bank_reconciliation_items (
      org_id, reconciliation_id, bank_account_id, item_type, match_method, journal_line_id,
      bank_row_key, bank_date, bank_description, bank_amount, system_amount, difference_amount
    )
    VALUES (
      p_org_id, v_reconciliation_id, p_bank_account_id, v_type, v_method, v_line_id,
      v_key, (v_item ->> 'bank_date')::DATE, left(v_item ->> 'bank_description', 300),
      v_bank, v_system, v_diff
    );

    v_count := v_count + 1;
    v_commission := v_commission + v_diff;
  END LOOP;

  IF v_commission > 0 THEN
    SELECT accounts.account_type INTO v_expense_type
    FROM public.accounts
    WHERE accounts.id = p_expense_account_id AND accounts.org_id = p_org_id;
    IF NOT FOUND OR v_expense_type <> 'expense' THEN
      RAISE EXCEPTION 'Choose a bank-commission expense account belonging to this organization';
    END IF;

    v_entry_number := 'BRC-' || to_char(p_period_to, 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::TEXT, 1, 6));

    INSERT INTO public.journal_entries (
      org_id, branch_id, entry_number, entry_date, description,
      reference_type, reference_id, status
    )
    VALUES (
      p_org_id, p_branch_id, v_entry_number, p_period_to,
      'عمولات بنكية ومدى - تسوية بنكية ' || to_char(p_period_from, 'YYYY-MM-DD') || ' / ' || to_char(p_period_to, 'YYYY-MM-DD') || ' - ' || v_branch_name,
      'bank_reconciliation', v_reconciliation_id, 'posted'
    )
    RETURNING id INTO v_entry_id;

    INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
    VALUES (v_entry_id, p_expense_account_id, v_commission, 0, 'مصروفات عمولات بنكية ومدى - ' || v_entry_number);

    INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
    VALUES (v_entry_id, p_bank_account_id, 0, v_commission, 'عمولات مخصومة من الإيداعات - ' || v_entry_number)
    RETURNING id INTO v_adjust_line_id;

    -- The commission entry's own bank line is already settled, so it never shows up as pending.
    INSERT INTO public.bank_reconciliation_items (
      org_id, reconciliation_id, bank_account_id, item_type, match_method, journal_line_id, system_amount
    )
    VALUES (
      p_org_id, v_reconciliation_id, p_bank_account_id, 'commission_adjustment', 'system',
      v_adjust_line_id, -v_commission
    );
  END IF;

  UPDATE public.bank_reconciliations
  SET matched_count = v_count,
      commission_total = v_commission,
      expense_account_id = CASE WHEN v_commission > 0 THEN p_expense_account_id ELSE NULL END,
      journal_entry_id = v_entry_id,
      journal_entry_number = v_entry_number
  WHERE id = v_reconciliation_id;

  RETURN jsonb_build_object(
    'reconciliation_id', v_reconciliation_id,
    'matched_count', v_count,
    'commission_total', v_commission,
    'journal_entry_id', v_entry_id,
    'entry_number', v_entry_number
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_bank_reconciliation_lines(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_bank_reconciliation(UUID, UUID, UUID, UUID, DATE, DATE, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_bank_reconciliation_lines(UUID, UUID, DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_bank_reconciliation(UUID, UUID, UUID, UUID, DATE, DATE, TEXT, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
