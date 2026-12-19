-- Do not deploy while organization membership can be forged by API users.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'Purchase mutations require secured organization membership';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.purchase_invoice_mutation_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('update', 'delete')),
  actor_id UUID NOT NULL,
  old_invoice JSONB NOT NULL,
  old_entry JSONB NOT NULL,
  old_lines JSONB NOT NULL,
  new_invoice JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.purchase_invoice_mutation_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.purchase_invoice_mutation_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.purchase_invoice_mutation_audit TO authenticated;
DROP POLICY IF EXISTS purchase_mutation_audit_read ON public.purchase_invoice_mutation_audit;
CREATE POLICY purchase_mutation_audit_read ON public.purchase_invoice_mutation_audit
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = purchase_invoice_mutation_audit.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );

CREATE OR REPLACE FUNCTION public.mutate_purchase_invoice(
  p_org_id UUID,
  p_invoice_id UUID,
  p_expected JSONB,
  p_delete BOOLEAN,
  p_branch_id UUID DEFAULT NULL,
  p_supplier_id UUID DEFAULT NULL,
  p_invoice_number TEXT DEFAULT NULL,
  p_invoice_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_subtotal NUMERIC DEFAULT NULL,
  p_vat NUMERIC DEFAULT NULL,
  p_expense_account_id UUID DEFAULT NULL,
  p_payment_account_id UUID DEFAULT NULL,
  p_attachment_url TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invoice public.purchase_invoices%ROWTYPE;
  v_entry public.journal_entries%ROWTYPE;
  v_expected JSONB;
  v_lines JSONB;
  v_branch_name TEXT;
  v_supplier_name TEXT;
  v_vat_account UUID;
  v_audit UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = p_org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'PURCHASE_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  IF p_delete IS NULL THEN RAISE EXCEPTION 'INVALID_PURCHASE_ACTION'; END IF;
  SELECT * INTO v_invoice FROM public.purchase_invoices
    WHERE id = p_invoice_id AND org_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PURCHASE_NOT_FOUND'; END IF;
  v_expected := jsonb_build_object(
    'id', v_invoice.id, 'branch_id', v_invoice.branch_id, 'supplier_id', v_invoice.supplier_id,
    'invoice_number', v_invoice.invoice_number, 'invoice_date', v_invoice.invoice_date,
    'description', v_invoice.description, 'expense_account_id', v_invoice.expense_account_id,
    'payment_account_id', v_invoice.payment_account_id, 'subtotal', v_invoice.subtotal,
    'vat_amount', v_invoice.vat_amount, 'total_amount', v_invoice.total_amount,
    'journal_entry_id', v_invoice.journal_entry_id, 'attachment_url', to_jsonb(v_invoice)->'attachment_url'
  );
  IF p_expected IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'PURCHASE_CHANGED'; END IF;
  SELECT * INTO v_entry FROM public.journal_entries
    WHERE id = v_invoice.journal_entry_id AND org_id = p_org_id
      AND reference_type = 'purchase_invoice' AND reference_id = p_invoice_id AND status = 'posted'
    FOR UPDATE;
  IF NOT FOUND OR (SELECT count(*) FROM public.journal_entries
      WHERE org_id = p_org_id AND reference_type = 'purchase_invoice' AND reference_id = p_invoice_id) <> 1 THEN
    RAISE EXCEPTION 'PURCHASE_ENTRY_INVALID';
  END IF;
  PERFORM 1 FROM public.journal_lines WHERE entry_id = v_entry.id ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.bank_reconciliation_items r
      JOIN public.journal_lines l ON l.id = r.journal_line_id WHERE l.entry_id = v_entry.id) THEN
    RAISE EXCEPTION 'PURCHASE_RECONCILED';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) INTO v_lines
    FROM public.journal_lines l WHERE l.entry_id = v_entry.id;
  IF (SELECT count(*) FROM public.journal_lines WHERE entry_id = v_entry.id) <> (CASE WHEN v_invoice.vat_amount > 0 THEN 3 ELSE 2 END)
    OR NOT EXISTS (SELECT 1 FROM public.journal_lines WHERE entry_id = v_entry.id
      AND account_id = v_invoice.expense_account_id AND debit = v_invoice.subtotal AND credit = 0)
    OR NOT EXISTS (SELECT 1 FROM public.journal_lines WHERE entry_id = v_entry.id
      AND account_id = v_invoice.payment_account_id AND credit = v_invoice.total_amount AND debit = 0)
    OR (v_invoice.vat_amount > 0 AND NOT EXISTS (
      SELECT 1 FROM public.journal_lines l JOIN public.accounts a ON a.id = l.account_id
      WHERE l.entry_id = v_entry.id AND a.org_id = p_org_id AND a.code = '1201'
        AND l.debit = v_invoice.vat_amount AND l.credit = 0
    )) THEN RAISE EXCEPTION 'PURCHASE_ENTRY_INVALID'; END IF;

  IF NOT p_delete THEN
    IF p_invoice_date IS NULL OR NULLIF(btrim(p_invoice_number), '') IS NULL OR
      p_subtotal IS NULL OR p_subtotal <= 0 OR p_subtotal <> round(p_subtotal, 2) OR
      p_vat IS NULL OR p_vat < 0 OR p_vat <> round(p_vat, 2) THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_DETAILS';
    END IF;
    IF p_attachment_url IS NOT NULL AND (
      split_part(p_attachment_url, '/', 1) <> p_org_id::text OR
      length(p_attachment_url) > 300 OR position('..' IN p_attachment_url) > 0
    ) THEN RAISE EXCEPTION 'INVALID_PURCHASE_ATTACHMENT'; END IF;
    IF p_attachment_url IS NOT NULL AND NOT (to_jsonb(v_invoice) ? 'attachment_url') THEN
      RAISE EXCEPTION 'PURCHASE_ATTACHMENT_UNAVAILABLE';
    END IF;
    SELECT name INTO v_branch_name FROM public.branches WHERE id = p_branch_id AND org_id = p_org_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PURCHASE_BRANCH'; END IF;
    SELECT name INTO v_supplier_name FROM public.business_partners
      WHERE id = p_supplier_id AND org_id = p_org_id AND partner_type = 'supplier';
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PURCHASE_SUPPLIER'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = p_expense_account_id AND org_id = p_org_id
        AND is_active AND NOT is_group AND (account_type = 'expense' OR code = '1104'))
      OR NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = p_payment_account_id AND org_id = p_org_id
        AND is_active AND NOT is_group AND ((code = '2102' AND account_type = 'liability')
          OR (account_type = 'asset' AND (code LIKE '1101%' OR code = '1102')))) THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_ACCOUNT';
    END IF;
    SELECT id INTO v_vat_account FROM public.accounts WHERE org_id = p_org_id AND code = '1201'
      AND account_type = 'asset' AND is_active AND NOT is_group;
    IF p_vat > 0 AND v_vat_account IS NULL THEN RAISE EXCEPTION 'PURCHASE_VAT_ACCOUNT_MISSING'; END IF;
  END IF;

  INSERT INTO public.purchase_invoice_mutation_audit
    (org_id, invoice_id, action, actor_id, old_invoice, old_entry, old_lines)
    VALUES (p_org_id, p_invoice_id, CASE WHEN p_delete THEN 'delete' ELSE 'update' END,
      auth.uid(), to_jsonb(v_invoice), to_jsonb(v_entry), v_lines) RETURNING id INTO v_audit;
  DELETE FROM public.journal_lines WHERE entry_id = v_entry.id;
  IF p_delete THEN
    DELETE FROM public.purchase_invoices WHERE id = p_invoice_id AND org_id = p_org_id;
    DELETE FROM public.journal_entries WHERE id = v_entry.id AND org_id = p_org_id;
  ELSE
    UPDATE public.purchase_invoices SET branch_id = p_branch_id, supplier_id = p_supplier_id,
      invoice_number = btrim(p_invoice_number), invoice_date = p_invoice_date,
      description = COALESCE(NULLIF(btrim(p_description), ''), 'Purchase from ' || v_supplier_name),
      expense_account_id = p_expense_account_id, payment_account_id = p_payment_account_id,
      subtotal = p_subtotal, vat_amount = p_vat, total_amount = p_subtotal + p_vat
      WHERE id = p_invoice_id AND org_id = p_org_id RETURNING * INTO v_invoice;
    IF to_jsonb(v_invoice) ? 'attachment_url'
      AND (to_jsonb(v_invoice)->>'attachment_url') IS DISTINCT FROM p_attachment_url THEN
      EXECUTE 'UPDATE public.purchase_invoices SET attachment_url = $1 WHERE id = $2 AND org_id = $3 RETURNING *'
        INTO v_invoice USING p_attachment_url, p_invoice_id, p_org_id;
    END IF;
    UPDATE public.journal_entries SET branch_id = p_branch_id, entry_date = p_invoice_date,
      description = 'Purchase invoice ' || btrim(p_invoice_number) || ' - ' || v_branch_name
      WHERE id = v_entry.id AND org_id = p_org_id;
    INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo) VALUES
      (v_entry.id, p_expense_account_id, p_subtotal, 0, v_invoice.description),
      (v_entry.id, p_payment_account_id, 0, p_subtotal + p_vat, 'Payment / payable for ' || btrim(p_invoice_number));
    IF p_vat > 0 THEN
      INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
        VALUES (v_entry.id, v_vat_account, p_vat, 0, 'Input VAT - ' || btrim(p_invoice_number));
    END IF;
    UPDATE public.purchase_invoice_mutation_audit SET new_invoice = to_jsonb(v_invoice) WHERE id = v_audit;
  END IF;
  UPDATE public.anomaly_alerts SET status = 'dismissed', reviewed_by = auth.uid(),
    reviewed_at = now(), review_note = 'Source purchase invoice changed or deleted'
    WHERE org_id = p_org_id AND source_type = 'purchase_invoice' AND source_id = p_invoice_id AND status = 'open';
  RETURN jsonb_build_object('invoice_id', p_invoice_id, 'entry_number', v_entry.entry_number,
    'total_amount', CASE WHEN p_delete THEN NULL ELSE p_subtotal + p_vat END);
END;
$$;
REVOKE ALL ON FUNCTION public.mutate_purchase_invoice(UUID, UUID, JSONB, BOOLEAN, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mutate_purchase_invoice(UUID, UUID, JSONB, BOOLEAN, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID, UUID, TEXT) TO authenticated;
NOTIFY pgrst, 'reload schema';
