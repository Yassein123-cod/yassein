ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS address TEXT;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.business_partners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_name TEXT,
  ADD COLUMN IF NOT EXISTS customer_phone TEXT,
  ADD COLUMN IF NOT EXISTS customer_tax_number TEXT;

CREATE INDEX IF NOT EXISTS invoices_customer_id_idx
  ON public.invoices (customer_id)
  WHERE customer_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.update_branch_details(
  p_branch_id UUID,
  p_name TEXT,
  p_city TEXT,
  p_address TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org_id UUID;
  v_cash_account_id UUID;
  v_updated_rows INTEGER;
BEGIN
  IF p_name IS NULL OR length(btrim(p_name)) = 0 OR length(btrim(p_name)) > 200 THEN
    RAISE EXCEPTION 'Branch name is required and must be at most 200 characters';
  END IF;
  IF p_city IS NULL OR length(btrim(p_city)) = 0 OR length(btrim(p_city)) > 200 THEN
    RAISE EXCEPTION 'Branch city is required and must be at most 200 characters';
  END IF;
  IF length(btrim(COALESCE(p_address, ''))) > 500 THEN
    RAISE EXCEPTION 'Branch address must be at most 500 characters';
  END IF;

  SELECT branches.org_id, branches.cash_account_id
  INTO v_org_id, v_cash_account_id
  FROM public.branches
  WHERE branches.id = p_branch_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch not found'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = v_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization' USING ERRCODE = '42501';
  END IF;

  UPDATE public.branches
  SET name = btrim(p_name),
      city = btrim(p_city),
      address = NULLIF(btrim(COALESCE(p_address, '')), '')
  WHERE id = p_branch_id AND org_id = v_org_id;

  IF v_cash_account_id IS NOT NULL THEN
    UPDATE public.accounts
    SET name_ar = 'صندوق نقدية - ' || btrim(p_name)
    WHERE id = v_cash_account_id AND org_id = v_org_id;
    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
    IF v_updated_rows = 0 THEN
      RAISE EXCEPTION 'The branch cash account could not be found in this organization';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_sales_invoice(
  p_org_id UUID,
  p_invoice_id UUID,
  p_items JSONB,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_tax_number TEXT,
  p_subtotal NUMERIC,
  p_vat_amount NUMERIC,
  p_total_amount NUMERIC,
  p_invoice_qr TEXT,
  p_zatca_qr TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_item JSONB;
  v_item_id TEXT;
  v_item_name TEXT;
  v_item_price NUMERIC;
  v_item_qty NUMERIC;
  v_items JSONB := '[]'::JSONB;
  v_raw_subtotal NUMERIC := 0;
  v_raw_total NUMERIC := 0;
  v_subtotal NUMERIC(12, 2);
  v_vat_amount NUMERIC(12, 2);
  v_total_amount NUMERIC(12, 2);
  v_entry_id UUID;
  v_branch_name TEXT;
  v_items_summary TEXT;
  v_debit_line_id UUID;
  v_revenue_line_id UUID;
  v_vat_line_id UUID;
  v_vat_account_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization' USING ERRCODE = '42501';
  END IF;

  SELECT invoices.* INTO v_invoice
  FROM public.invoices
  WHERE invoices.id = p_invoice_id AND invoices.org_id = p_org_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found in this organization'; END IF;

  IF p_customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_partners
    WHERE business_partners.id = p_customer_id
      AND business_partners.org_id = p_org_id
      AND business_partners.partner_type = 'customer'
  ) THEN
    RAISE EXCEPTION 'Customer does not belong to this organization';
  END IF;
  IF length(btrim(COALESCE(p_customer_name, ''))) > 200
    OR length(btrim(COALESCE(p_customer_phone, ''))) > 40
    OR length(btrim(COALESCE(p_customer_tax_number, ''))) > 80 THEN
    RAISE EXCEPTION 'Customer information exceeds the allowed length';
  END IF;
  IF p_invoice_qr IS NULL OR length(p_invoice_qr) = 0 THEN
    RAISE EXCEPTION 'Invoice QR payload is required';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invoice items must be a JSON array';
  END IF;
  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'Invoice must contain between 1 and 200 items';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS items(value)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Invalid invoice item';
    END IF;
    v_item_name := NULLIF(btrim(COALESCE(v_item ->> 'name', '')), '');
    IF v_item_name IS NULL OR length(v_item_name) > 200 THEN
      RAISE EXCEPTION 'Each invoice item must have a name of at most 200 characters';
    END IF;

    BEGIN
      v_item_price := (v_item ->> 'price')::NUMERIC;
      v_item_qty := (v_item ->> 'qty')::NUMERIC;
      v_item_id := NULLIF(v_item ->> 'id', '');
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Invalid invoice item price, quantity, or identifier';
    END;
    IF v_item_price IS NULL OR v_item_price < 0 OR v_item_price <> round(v_item_price, 2)
      OR v_item_price::TEXT IN ('NaN', 'Infinity', '-Infinity')
      OR v_item_qty IS NULL OR v_item_qty <= 0
      OR v_item_qty::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'Invoice item prices must be non-negative with at most two decimals and quantities must be positive';
    END IF;

    v_raw_total := v_raw_total + v_item_price * v_item_qty;
    v_raw_subtotal := v_raw_subtotal + (v_item_price * v_item_qty) / 1.15;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', v_item_id,
      'name', v_item_name,
      'price', v_item_price,
      'qty', v_item_qty,
      'tax_rate', 15
    ));
  END LOOP;

  v_total_amount := round(v_raw_total, 2);
  v_subtotal := round(v_raw_subtotal, 2);
  v_vat_amount := round(v_total_amount - v_subtotal, 2);
  IF round(COALESCE(p_subtotal, -1), 2) <> v_subtotal
    OR round(COALESCE(p_vat_amount, -1), 2) <> v_vat_amount
    OR round(COALESCE(p_total_amount, -1), 2) <> v_total_amount THEN
    RAISE EXCEPTION 'Invoice totals do not match its items and 15 percent VAT';
  END IF;

  SELECT branches.name INTO v_branch_name
  FROM public.branches
  WHERE branches.id = v_invoice.branch_id AND branches.org_id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice branch not found'; END IF;

  SELECT journal_entries.id INTO v_entry_id
  FROM public.journal_entries
  WHERE journal_entries.org_id = p_org_id
    AND journal_entries.reference_type = 'invoice'
    AND journal_entries.reference_id = p_invoice_id
  ORDER BY journal_entries.entry_date DESC, journal_entries.id
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The accounting entry linked to this invoice was not found'; END IF;

  SELECT journal_lines.id INTO v_debit_line_id
  FROM public.journal_lines
  JOIN public.accounts ON accounts.id = journal_lines.account_id
  WHERE journal_lines.entry_id = v_entry_id
    AND journal_lines.debit > 0
    AND accounts.account_type = 'asset'
  ORDER BY journal_lines.id
  LIMIT 1
  FOR UPDATE OF journal_lines;
  SELECT journal_lines.id INTO v_revenue_line_id
  FROM public.journal_lines
  JOIN public.accounts ON accounts.id = journal_lines.account_id
  WHERE journal_lines.entry_id = v_entry_id
    AND journal_lines.credit > 0
    AND accounts.account_type = 'revenue'
  ORDER BY journal_lines.id
  LIMIT 1
  FOR UPDATE OF journal_lines;
  SELECT journal_lines.id INTO v_vat_line_id
  FROM public.journal_lines
  JOIN public.accounts ON accounts.id = journal_lines.account_id
  WHERE journal_lines.entry_id = v_entry_id
    AND journal_lines.credit > 0
    AND accounts.code = '2101'
  ORDER BY journal_lines.id
  LIMIT 1
  FOR UPDATE OF journal_lines;

  IF v_debit_line_id IS NULL OR v_revenue_line_id IS NULL THEN
    RAISE EXCEPTION 'The linked accounting entry is missing its cash or revenue line';
  END IF;

  UPDATE public.journal_lines
  SET debit = v_total_amount, credit = 0
  WHERE id = v_debit_line_id;
  UPDATE public.journal_lines
  SET debit = 0, credit = v_subtotal
  WHERE id = v_revenue_line_id;

  IF v_vat_amount > 0 THEN
    IF v_vat_line_id IS NOT NULL THEN
      UPDATE public.journal_lines
      SET debit = 0, credit = v_vat_amount
      WHERE id = v_vat_line_id;
    ELSE
      SELECT accounts.id INTO v_vat_account_id
      FROM public.accounts
      WHERE accounts.org_id = p_org_id AND accounts.code = '2101';
      IF NOT FOUND THEN RAISE EXCEPTION 'VAT account 2101 is missing'; END IF;
      INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
      VALUES (v_entry_id, v_vat_account_id, 0, v_vat_amount, 'ضريبة القيمة المضافة - فاتورة ' || v_invoice.invoice_number);
    END IF;
  ELSIF v_vat_line_id IS NOT NULL THEN
    DELETE FROM public.journal_lines WHERE id = v_vat_line_id;
  END IF;

  SELECT string_agg((value ->> 'name') || ' (×' || (value ->> 'qty') || ')', '، ')
  INTO v_items_summary
  FROM jsonb_array_elements(v_items) AS item(value);

  UPDATE public.invoices
  SET items = v_items,
      subtotal = v_subtotal,
      vat_amount = v_vat_amount,
      total_amount = v_total_amount,
      invoice_qr = p_invoice_qr,
      zatca_qr = p_zatca_qr,
      customer_id = p_customer_id,
      customer_name = NULLIF(btrim(COALESCE(p_customer_name, '')), ''),
      customer_phone = NULLIF(btrim(COALESCE(p_customer_phone, '')), ''),
      customer_tax_number = NULLIF(btrim(COALESCE(p_customer_tax_number, '')), '')
  WHERE id = p_invoice_id AND org_id = p_org_id;

  UPDATE public.journal_entries
  SET description = 'إثبات مبيعات فاتورة رقم ' || v_invoice.invoice_number ||
    ' - ' || v_branch_name || ' (' || COALESCE(v_items_summary, '') || ')'
  WHERE id = v_entry_id AND org_id = p_org_id;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice_id,
    'journal_entry_id', v_entry_id,
    'subtotal', v_subtotal,
    'vat_amount', v_vat_amount,
    'total_amount', v_total_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_branch_details(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_branch_details(UUID, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.update_sales_invoice(UUID, UUID, JSONB, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sales_invoice(UUID, UUID, JSONB, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
