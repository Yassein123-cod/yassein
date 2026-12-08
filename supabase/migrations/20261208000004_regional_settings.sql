-- Tax rates are percentages; preserve any existing workspace currency.
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS currency_code TEXT,
  ADD COLUMN IF NOT EXISTS currency_symbol TEXT,
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5, 2);

WITH legacy AS (
  SELECT id, COALESCE(currency_code, upper(NULLIF(btrim(currency), '')), 'SAR') AS code
  FROM public.organizations
)
UPDATE public.organizations AS org
SET currency_code = legacy.code,
    country_code = COALESCE(org.country_code, CASE legacy.code
      WHEN 'EGP' THEN 'EG' WHEN 'AED' THEN 'AE' WHEN 'KWD' THEN 'KW'
      WHEN 'SAR' THEN 'SA' ELSE 'OTHER' END),
    currency_symbol = COALESCE(org.currency_symbol, CASE legacy.code
      WHEN 'EGP' THEN 'ج.م' WHEN 'AED' THEN 'د.إ' WHEN 'KWD' THEN 'د.ك'
      WHEN 'SAR' THEN 'ر.س' ELSE legacy.code END),
    tax_rate = COALESCE(org.tax_rate, CASE legacy.code
      WHEN 'EGP' THEN 14 WHEN 'AED' THEN 5 WHEN 'KWD' THEN 0
      WHEN 'SAR' THEN 15 ELSE 0 END),
    currency = legacy.code
FROM legacy WHERE legacy.id = org.id;

ALTER TABLE public.organizations
  ALTER COLUMN country_code SET DEFAULT 'SA',
  ALTER COLUMN country_code SET NOT NULL,
  ALTER COLUMN currency_code SET DEFAULT 'SAR',
  ALTER COLUMN currency_code SET NOT NULL,
  ALTER COLUMN currency_symbol SET DEFAULT 'ر.س',
  ALTER COLUMN currency_symbol SET NOT NULL,
  ALTER COLUMN tax_rate SET DEFAULT 15,
  ALTER COLUMN tax_rate SET NOT NULL;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_country_code_check CHECK (country_code IN ('SA', 'EG', 'AE', 'KW', 'OTHER')),
  ADD CONSTRAINT organizations_currency_code_check CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT organizations_currency_symbol_check CHECK (length(btrim(currency_symbol)) BETWEEN 1 AND 20),
  ADD CONSTRAINT organizations_tax_rate_check CHECK (tax_rate BETWEEN 0 AND 100);

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS currency_code TEXT,
  ADD COLUMN IF NOT EXISTS currency_symbol TEXT,
  ADD COLUMN IF NOT EXISTS invoice_qr TEXT;

ALTER TABLE public.invoices
  ALTER COLUMN zatca_qr DROP NOT NULL,
  ALTER COLUMN zatca_uuid DROP NOT NULL;

UPDATE public.invoices AS invoice
SET country_code = COALESCE(invoice.country_code, org.country_code),
    currency_code = COALESCE(invoice.currency_code, org.currency_code),
    currency_symbol = COALESCE(invoice.currency_symbol, org.currency_symbol)
FROM public.organizations AS org
WHERE invoice.org_id = org.id
  AND (invoice.country_code IS NULL OR invoice.currency_code IS NULL OR invoice.currency_symbol IS NULL);

CREATE OR REPLACE FUNCTION public.prevent_currency_change_after_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM NEW.currency_code THEN
    RAISE EXCEPTION 'The legacy currency and currency_code must match';
  END IF;
  IF NEW.currency_code IS DISTINCT FROM OLD.currency_code AND (
    EXISTS (SELECT 1 FROM public.journal_entries WHERE org_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE org_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.purchase_invoices WHERE org_id = OLD.id)
  ) THEN
    RAISE EXCEPTION 'Cannot change currency after financial activity has been recorded';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_currency_guard ON public.organizations;
CREATE TRIGGER organizations_currency_guard
BEFORE UPDATE OF currency, currency_code ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.prevent_currency_change_after_activity();

CREATE OR REPLACE FUNCTION public.post_purchase_invoice(
  p_org_id UUID,
  p_branch_id UUID,
  p_supplier_id UUID,
  p_invoice_number TEXT,
  p_invoice_date DATE,
  p_description TEXT,
  p_net_amount NUMERIC,
  p_expense_account_id UUID,
  p_payment_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_supplier_name TEXT;
  v_branch_name TEXT;
  v_expense_code TEXT;
  v_expense_type TEXT;
  v_payment_code TEXT;
  v_payment_type TEXT;
  v_vat_account_id UUID;
  v_tax_rate NUMERIC(5, 2);
  v_subtotal NUMERIC(12, 2);
  v_vat NUMERIC(12, 2);
  v_total NUMERIC(12, 2);
  v_invoice_id UUID;
  v_entry_id UUID;
  v_entry_number TEXT;
  v_description TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization';
  END IF;

  SELECT tax_rate INTO STRICT v_tax_rate FROM public.organizations WHERE id = p_org_id;
  IF p_invoice_number IS NULL OR length(btrim(p_invoice_number)) = 0 THEN
    RAISE EXCEPTION 'Supplier invoice number is required';
  END IF;
  IF p_net_amount IS NULL OR p_net_amount <= 0 OR p_net_amount <> round(p_net_amount, 2) THEN
    RAISE EXCEPTION 'Net purchase amount must be positive with at most two decimal places';
  END IF;

  SELECT branches.name INTO v_branch_name FROM public.branches
  WHERE branches.id = p_branch_id AND branches.org_id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch does not belong to this organization'; END IF;

  SELECT business_partners.name INTO v_supplier_name FROM public.business_partners
  WHERE business_partners.id = p_supplier_id AND business_partners.org_id = p_org_id
    AND business_partners.partner_type = 'supplier';
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier does not belong to this organization'; END IF;

  SELECT accounts.code, accounts.account_type INTO v_expense_code, v_expense_type
  FROM public.accounts WHERE accounts.id = p_expense_account_id AND accounts.org_id = p_org_id;
  IF NOT FOUND OR (v_expense_type <> 'expense' AND v_expense_code <> '1104') THEN
    RAISE EXCEPTION 'Choose an expense or inventory account belonging to this organization';
  END IF;

  SELECT accounts.id INTO v_vat_account_id FROM public.accounts
  WHERE accounts.org_id = p_org_id AND accounts.code = '1201' AND accounts.account_type = 'asset';
  IF NOT FOUND THEN RAISE EXCEPTION 'Input VAT account 1201 is missing'; END IF;

  SELECT accounts.code, accounts.account_type INTO v_payment_code, v_payment_type
  FROM public.accounts WHERE accounts.id = p_payment_account_id AND accounts.org_id = p_org_id;
  IF NOT FOUND OR NOT (
    (v_payment_code = '2102' AND v_payment_type = 'liability')
    OR (v_payment_type = 'asset' AND (v_payment_code LIKE '1101%' OR v_payment_code = '1102'))
  ) THEN
    RAISE EXCEPTION 'Choose an organization cash, bank, or supplier payable account';
  END IF;

  v_subtotal := p_net_amount::NUMERIC(12, 2);
  v_vat := round(v_subtotal * v_tax_rate / 100, 2);
  v_total := v_subtotal + v_vat;
  v_description := COALESCE(NULLIF(btrim(p_description), ''), 'Purchase from ' || v_supplier_name);
  v_entry_number := 'PUR-' || to_char(p_invoice_date, 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::TEXT, 1, 6));

  INSERT INTO public.purchase_invoices (
    org_id, branch_id, supplier_id, invoice_number, invoice_date, description,
    expense_account_id, payment_account_id, subtotal, vat_amount, total_amount, status
  ) VALUES (
    p_org_id, p_branch_id, p_supplier_id, btrim(p_invoice_number), p_invoice_date, v_description,
    p_expense_account_id, p_payment_account_id, v_subtotal, v_vat, v_total, 'posted'
  ) RETURNING id INTO v_invoice_id;

  INSERT INTO public.journal_entries (
    org_id, branch_id, entry_number, entry_date, description, reference_type, reference_id, status
  ) VALUES (
    p_org_id, p_branch_id, v_entry_number, p_invoice_date,
    'Purchase invoice ' || btrim(p_invoice_number) || ' - ' || v_branch_name,
    'purchase_invoice', v_invoice_id, 'posted'
  ) RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo) VALUES
    (v_entry_id, p_expense_account_id, v_subtotal, 0, v_description),
    (v_entry_id, p_payment_account_id, 0, v_total, 'Payment / payable for ' || btrim(p_invoice_number));
  IF v_vat > 0 THEN
    INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
    VALUES (v_entry_id, v_vat_account_id, v_vat, 0, 'Input VAT ' || v_tax_rate || '% - ' || btrim(p_invoice_number));
  END IF;

  UPDATE public.purchase_invoices SET journal_entry_id = v_entry_id
  WHERE id = v_invoice_id AND org_id = p_org_id;

  RETURN jsonb_build_object(
    'invoice_id', v_invoice_id, 'journal_entry_id', v_entry_id, 'entry_number', v_entry_number,
    'subtotal', v_subtotal, 'vat_amount', v_vat, 'total_amount', v_total
  );
END;
$$;
