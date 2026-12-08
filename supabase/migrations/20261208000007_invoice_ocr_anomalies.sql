-- Invoice attachments (OCR) and financial review alerts (anomaly detection).
-- Safe to re-run. No existing data is changed or deleted.

-- attachment_url holds the private Storage object path "<org_id>/<year>/<file>", not a public link.
ALTER TABLE public.purchase_invoices
  ADD COLUMN IF NOT EXISTS attachment_url TEXT;

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS attachment_url TEXT,
  ADD COLUMN IF NOT EXISTS vendor_name TEXT,
  ADD COLUMN IF NOT EXISTS vendor_invoice_number TEXT;

ALTER TABLE public.purchase_invoices DROP CONSTRAINT IF EXISTS purchase_invoices_attachment_path_check;
ALTER TABLE public.purchase_invoices
  ADD CONSTRAINT purchase_invoices_attachment_path_check CHECK (
    attachment_url IS NULL
    OR (attachment_url LIKE org_id::TEXT || '/%' AND length(attachment_url) <= 300 AND position('..' IN attachment_url) = 0)
  );

ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_attachment_path_check;
ALTER TABLE public.journal_entries
  ADD CONSTRAINT journal_entries_attachment_path_check CHECK (
    attachment_url IS NULL
    OR (attachment_url LIKE org_id::TEXT || '/%' AND length(attachment_url) <= 300 AND position('..' IN attachment_url) = 0)
  );

CREATE INDEX IF NOT EXISTS journal_entries_vendor_invoice_idx
  ON public.journal_entries (org_id, lower(vendor_invoice_number))
  WHERE vendor_invoice_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.anomaly_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('purchase_invoice', 'expense_voucher')),
  source_id UUID NOT NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('duplicate_invoice', 'amount_spike', 'total_mismatch', 'posted_total_mismatch')),
  severity TEXT NOT NULL CHECK (severity IN ('warning', 'critical')),
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT
);

CREATE INDEX IF NOT EXISTS anomaly_alerts_org_status_idx
  ON public.anomaly_alerts (org_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS anomaly_alerts_source_idx
  ON public.anomaly_alerts (source_type, source_id);

ALTER TABLE public.anomaly_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.anomaly_alerts FROM anon, authenticated;
GRANT SELECT ON public.anomaly_alerts TO authenticated;

-- Members read their own organization only; writes go through the functions below.
DROP POLICY IF EXISTS anomaly_alerts_org_read ON public.anomaly_alerts;
CREATE POLICY anomaly_alerts_org_read ON public.anomaly_alerts
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = anomaly_alerts.org_id
      AND org_users.auth_user_id = auth.uid()
  ));

-- Average net amount per posted entry on one expense account and branch over the window ending at p_as_of.
CREATE OR REPLACE FUNCTION public.get_expense_baseline(
  p_org_id UUID,
  p_branch_id UUID,
  p_account_id UUID,
  p_as_of DATE DEFAULT CURRENT_DATE,
  p_months INTEGER DEFAULT 3
)
RETURNS TABLE (sample_count INTEGER, average_amount NUMERIC)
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
  IF NOT EXISTS (
    SELECT 1 FROM public.accounts WHERE accounts.id = p_account_id AND accounts.org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'Account does not belong to this organization';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE branches.id = p_branch_id AND branches.org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'Branch does not belong to this organization';
  END IF;

  RETURN QUERY
  WITH per_entry AS (
    SELECT je.id, sum(jl.debit) - sum(jl.credit) AS net_amount
    FROM public.journal_lines jl
    JOIN public.journal_entries je ON je.id = jl.entry_id
    WHERE je.org_id = p_org_id
      AND je.branch_id = p_branch_id
      AND je.status = 'posted'
      AND COALESCE(je.reference_type, '') <> 'opening_balance'
      AND jl.account_id = p_account_id
      AND je.entry_date > (p_as_of - make_interval(months => LEAST(GREATEST(COALESCE(p_months, 3), 1), 12)))::DATE
      AND je.entry_date <= p_as_of
    GROUP BY je.id
    HAVING sum(jl.debit) - sum(jl.credit) > 0
  )
  SELECT count(*)::INTEGER, COALESCE(round(avg(per_entry.net_amount), 2), 0)
  FROM per_entry;
END;
$$;

-- p_alerts: [{alert_type, severity, details}] attached to an already saved purchase invoice or expense voucher.
CREATE OR REPLACE FUNCTION public.record_anomaly_alerts(
  p_org_id UUID,
  p_branch_id UUID,
  p_source_type TEXT,
  p_source_id UUID,
  p_alerts JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_alert JSONB;
  v_count INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization' USING ERRCODE = '42501';
  END IF;
  IF p_alerts IS NULL OR jsonb_typeof(p_alerts) <> 'array' OR jsonb_array_length(p_alerts) = 0 THEN
    RETURN 0;
  END IF;
  IF jsonb_array_length(p_alerts) > 20 THEN
    RAISE EXCEPTION 'Too many alerts';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches WHERE branches.id = p_branch_id AND branches.org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'Branch does not belong to this organization';
  END IF;

  IF p_source_type = 'purchase_invoice' THEN
    IF NOT EXISTS (SELECT 1 FROM public.purchase_invoices WHERE id = p_source_id AND org_id = p_org_id) THEN
      RAISE EXCEPTION 'The alert source does not belong to this organization';
    END IF;
  ELSIF p_source_type = 'expense_voucher' THEN
    IF NOT EXISTS (SELECT 1 FROM public.journal_entries WHERE id = p_source_id AND org_id = p_org_id) THEN
      RAISE EXCEPTION 'The alert source does not belong to this organization';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown alert source';
  END IF;

  FOR v_alert IN SELECT value FROM jsonb_array_elements(p_alerts)
  LOOP
    IF jsonb_typeof(v_alert -> 'details') <> 'object' OR length((v_alert -> 'details')::TEXT) > 4000 THEN
      RAISE EXCEPTION 'Invalid alert details';
    END IF;
    INSERT INTO public.anomaly_alerts (
      org_id, branch_id, source_type, source_id, alert_type, severity, details, created_by
    )
    VALUES (
      p_org_id, p_branch_id, p_source_type, p_source_id,
      v_alert ->> 'alert_type', v_alert ->> 'severity', v_alert -> 'details', auth.uid()
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- Only the organization owner can close an alert.
CREATE OR REPLACE FUNCTION public.review_anomaly_alert(p_alert_id UUID, p_status TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_alert public.anomaly_alerts%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('reviewed', 'dismissed') THEN
    RAISE EXCEPTION 'Unknown review status';
  END IF;

  SELECT * INTO v_alert FROM public.anomaly_alerts WHERE id = p_alert_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alert not found';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = v_alert.org_id
      AND org_users.auth_user_id = auth.uid()
      AND org_users.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Only the organization owner can review alerts' USING ERRCODE = '42501';
  END IF;

  UPDATE public.anomaly_alerts
  SET status = p_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_note = NULLIF(left(btrim(COALESCE(p_note, '')), 500), '')
  WHERE id = p_alert_id;

  RETURN jsonb_build_object('alert_id', p_alert_id, 'status', p_status);
END;
$$;

-- The attachment path is now stored with the invoice. The old 9-argument signature is replaced so
-- named-argument calls from older clients still resolve (the new argument has a default).
DROP FUNCTION IF EXISTS public.post_purchase_invoice(UUID, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, UUID, UUID);

CREATE OR REPLACE FUNCTION public.post_purchase_invoice(
  p_org_id UUID,
  p_branch_id UUID,
  p_supplier_id UUID,
  p_invoice_number TEXT,
  p_invoice_date DATE,
  p_description TEXT,
  p_net_amount NUMERIC,
  p_expense_account_id UUID,
  p_payment_account_id UUID,
  p_attachment_url TEXT DEFAULT NULL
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
  v_attachment TEXT := NULLIF(btrim(COALESCE(p_attachment_url, '')), '');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization';
  END IF;

  IF v_attachment IS NOT NULL AND (
    split_part(v_attachment, '/', 1) <> p_org_id::TEXT
    OR length(v_attachment) > 300
    OR position('..' IN v_attachment) > 0
  ) THEN
    RAISE EXCEPTION 'The attachment does not belong to this organization';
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
    expense_account_id, payment_account_id, subtotal, vat_amount, total_amount, status, attachment_url
  ) VALUES (
    p_org_id, p_branch_id, p_supplier_id, btrim(p_invoice_number), p_invoice_date, v_description,
    p_expense_account_id, p_payment_account_id, v_subtotal, v_vat, v_total, 'posted', v_attachment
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

REVOKE ALL ON FUNCTION public.get_expense_baseline(UUID, UUID, UUID, DATE, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_anomaly_alerts(UUID, UUID, TEXT, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_anomaly_alert(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_purchase_invoice(UUID, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_expense_baseline(UUID, UUID, UUID, DATE, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_anomaly_alerts(UUID, UUID, TEXT, UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_anomaly_alert(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_purchase_invoice(UUID, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, UUID, UUID, TEXT) TO authenticated;

-- Private Storage bucket for the invoice photos / PDFs. Files live under "<org_id>/..." and are
-- readable and uploadable only by members of that organization; nothing can be edited or deleted by users.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'invoice-attachments', 'invoice-attachments', FALSE, 10485760,
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = FALSE,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS invoice_attachments_read ON storage.objects;
    CREATE POLICY invoice_attachments_read ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'invoice-attachments'
        AND EXISTS (
          SELECT 1 FROM public.org_users
          WHERE org_users.auth_user_id = auth.uid()
            AND org_users.org_id::TEXT = (storage.foldername(name))[1]
        )
      );

    DROP POLICY IF EXISTS invoice_attachments_insert ON storage.objects;
    CREATE POLICY invoice_attachments_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'invoice-attachments'
        AND EXISTS (
          SELECT 1 FROM public.org_users
          WHERE org_users.auth_user_id = auth.uid()
            AND org_users.org_id::TEXT = (storage.foldername(name))[1]
        )
      );
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
