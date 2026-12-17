-- Membership must not be forgeable by API users before installing privileged mutations.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'Sales invoice deletion requires secured organization membership';
  END IF;
END;
$$;

-- Deletes must use the audited, atomic owner/admin functions.
REVOKE DELETE ON public.invoices, public.purchase_invoices FROM PUBLIC, anon, authenticated;

CREATE TABLE public.sales_invoice_deletion_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  old_invoice JSONB NOT NULL,
  old_entry JSONB NOT NULL,
  old_lines JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.sales_invoice_deletion_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_invoice_deletion_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.sales_invoice_deletion_audit TO authenticated;
CREATE POLICY sales_invoice_deletion_audit_read ON public.sales_invoice_deletion_audit
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = sales_invoice_deletion_audit.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );

CREATE FUNCTION public.delete_sales_invoice(p_org_id UUID, p_invoice_id UUID, p_expected JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_entry public.journal_entries%ROWTYPE;
  v_lines JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = p_org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'SALES_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_invoice FROM public.invoices
    WHERE id = p_invoice_id AND org_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SALES_NOT_FOUND'; END IF;
  IF p_expected IS DISTINCT FROM jsonb_build_object(
    'invoice_number', v_invoice.invoice_number, 'customer_id', v_invoice.customer_id,
    'customer_name', v_invoice.customer_name, 'branch_id', v_invoice.branch_id,
    'subtotal', v_invoice.subtotal, 'vat_amount', v_invoice.vat_amount,
    'total_amount', v_invoice.total_amount, 'items', v_invoice.items
  ) THEN RAISE EXCEPTION 'SALES_CHANGED'; END IF;

  SELECT * INTO v_entry FROM public.journal_entries
    WHERE org_id = p_org_id AND reference_type = 'invoice' AND reference_id = p_invoice_id
    ORDER BY id LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR v_entry.status IS DISTINCT FROM 'posted'
    OR v_entry.branch_id IS DISTINCT FROM v_invoice.branch_id
    OR (SELECT count(*) FROM public.journal_entries WHERE org_id = p_org_id
      AND reference_type = 'invoice' AND reference_id = p_invoice_id) <> 1 THEN
    RAISE EXCEPTION 'SALES_ENTRY_INVALID';
  END IF;
  PERFORM 1 FROM public.journal_lines WHERE entry_id = v_entry.id ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.bank_reconciliation_items r
      JOIN public.journal_lines l ON l.id = r.journal_line_id WHERE l.entry_id = v_entry.id) THEN
    RAISE EXCEPTION 'SALES_RECONCILED';
  END IF;
  IF v_invoice.subtotal IS NULL OR v_invoice.vat_amount IS NULL OR v_invoice.total_amount IS NULL
    OR v_invoice.total_amount <> v_invoice.subtotal + v_invoice.vat_amount
    OR (SELECT count(*) FROM public.journal_lines WHERE entry_id = v_entry.id) <> (CASE WHEN v_invoice.vat_amount > 0 THEN 3 ELSE 2 END)
    OR NOT EXISTS (SELECT 1 FROM public.journal_lines l JOIN public.accounts a ON a.id = l.account_id
      WHERE l.entry_id = v_entry.id AND a.org_id = p_org_id AND a.account_type = 'asset'
        AND l.debit = v_invoice.total_amount AND l.credit = 0)
    OR NOT EXISTS (SELECT 1 FROM public.journal_lines l JOIN public.accounts a ON a.id = l.account_id
      WHERE l.entry_id = v_entry.id AND a.org_id = p_org_id AND a.account_type = 'revenue'
        AND l.credit = v_invoice.subtotal AND l.debit = 0)
    OR (v_invoice.vat_amount > 0 AND NOT EXISTS (
      SELECT 1 FROM public.journal_lines l JOIN public.accounts a ON a.id = l.account_id
      WHERE l.entry_id = v_entry.id AND a.org_id = p_org_id AND a.code = '2101'
        AND l.credit = v_invoice.vat_amount AND l.debit = 0
    )) THEN RAISE EXCEPTION 'SALES_ENTRY_INVALID'; END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) INTO v_lines
    FROM public.journal_lines l WHERE l.entry_id = v_entry.id;
  INSERT INTO public.sales_invoice_deletion_audit
    (org_id, invoice_id, actor_id, old_invoice, old_entry, old_lines)
    VALUES (p_org_id, p_invoice_id, auth.uid(), to_jsonb(v_invoice), to_jsonb(v_entry), v_lines);
  DELETE FROM public.journal_lines WHERE entry_id = v_entry.id;
  DELETE FROM public.invoices WHERE id = p_invoice_id AND org_id = p_org_id;
  DELETE FROM public.journal_entries WHERE id = v_entry.id AND org_id = p_org_id;
  RETURN jsonb_build_object('invoice_id', p_invoice_id, 'entry_number', v_entry.entry_number);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_sales_invoice(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_sales_invoice(UUID, UUID, JSONB) TO authenticated;
NOTIFY pgrst, 'reload schema';
