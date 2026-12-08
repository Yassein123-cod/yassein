CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL CHECK (length(btrim(full_name)) > 0),
  job_title TEXT NOT NULL CHECK (length(btrim(job_title)) > 0),
  phone TEXT,
  base_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS employees_org_branch_active_idx
  ON public.employees (org_id, branch_id, is_active);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  check_in_time TIME,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS attendance_org_date_idx
  ON public.attendance_records (org_id, attendance_date);

CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  location TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, branch_id, name)
);

CREATE INDEX IF NOT EXISTS warehouses_org_branch_idx
  ON public.warehouses (org_id, branch_id);

CREATE TABLE IF NOT EXISTS public.purchase_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  supplier_id UUID NOT NULL REFERENCES public.business_partners(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL CHECK (length(btrim(invoice_number)) > 0),
  invoice_date DATE NOT NULL,
  description TEXT NOT NULL,
  expense_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  payment_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal > 0),
  vat_amount NUMERIC(12, 2) NOT NULL CHECK (vat_amount >= 0),
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount = subtotal + vat_amount),
  journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS purchase_invoices_org_date_idx
  ON public.purchase_invoices (org_id, invoice_date DESC);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  payroll_month DATE NOT NULL CHECK (extract(day FROM payroll_month) = 1),
  employee_count INTEGER NOT NULL CHECK (employee_count > 0),
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
  payment_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, payroll_month)
);

CREATE INDEX IF NOT EXISTS payroll_runs_org_month_idx
  ON public.payroll_runs (org_id, payroll_month DESC);

INSERT INTO public.accounts (org_id, code, name_ar, account_type)
SELECT organizations.id, '1201', 'ضريبة مدخلات القيمة المضافة القابلة للاسترداد', 'asset'
FROM public.organizations
WHERE NOT EXISTS (
  SELECT 1
  FROM public.accounts
  WHERE accounts.org_id = organizations.id
    AND accounts.code = '1201'
);

DO $$
DECLARE
  table_name TEXT;
  access_check TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'employees',
    'attendance_records',
    'warehouses',
    'purchase_invoices',
    'payroll_runs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_org_access', table_name);

    access_check := format(
      'EXISTS (SELECT 1 FROM public.org_users WHERE org_users.org_id = %I.org_id AND org_users.auth_user_id = auth.uid())',
      table_name
    );

    IF table_name IN ('employees', 'warehouses') THEN
      access_check := access_check || format(
        ' AND EXISTS (SELECT 1 FROM public.branches WHERE branches.id = %I.branch_id AND branches.org_id = %I.org_id)',
        table_name,
        table_name
      );
    ELSIF table_name = 'attendance_records' THEN
      access_check := access_check || format(
        ' AND EXISTS (SELECT 1 FROM public.employees WHERE employees.id = attendance_records.employee_id AND employees.org_id = attendance_records.org_id)'
      );
    END IF;

    IF table_name IN ('purchase_invoices', 'payroll_runs') THEN
      EXECUTE format(
        'GRANT SELECT ON public.%I TO authenticated',
        table_name
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)',
        table_name || '_org_access',
        table_name,
        access_check
      );
    ELSE
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated',
        table_name
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
        table_name || '_org_access',
        table_name,
        access_check,
        access_check
      );
    END IF;
  END LOOP;
END
$$;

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
    WHERE org_users.org_id = p_org_id
      AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization';
  END IF;

  IF p_invoice_number IS NULL OR length(btrim(p_invoice_number)) = 0 THEN
    RAISE EXCEPTION 'Supplier invoice number is required';
  END IF;
  IF p_net_amount IS NULL OR p_net_amount <= 0 OR p_net_amount <> round(p_net_amount, 2) THEN
    RAISE EXCEPTION 'Net purchase amount must be positive with at most two decimal places';
  END IF;

  SELECT branches.name INTO v_branch_name
  FROM public.branches
  WHERE branches.id = p_branch_id
    AND branches.org_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch does not belong to this organization';
  END IF;

  SELECT business_partners.name INTO v_supplier_name
  FROM public.business_partners
  WHERE business_partners.id = p_supplier_id
    AND business_partners.org_id = p_org_id
    AND business_partners.partner_type = 'supplier';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier does not belong to this organization';
  END IF;

  SELECT accounts.code, accounts.account_type
    INTO v_expense_code, v_expense_type
  FROM public.accounts
  WHERE accounts.id = p_expense_account_id
    AND accounts.org_id = p_org_id;
  IF NOT FOUND OR (v_expense_type <> 'expense' AND v_expense_code <> '1104') THEN
    RAISE EXCEPTION 'Choose an expense or inventory account belonging to this organization';
  END IF;

  SELECT accounts.id INTO v_vat_account_id
  FROM public.accounts
  WHERE accounts.org_id = p_org_id
    AND accounts.code = '1201'
    AND accounts.account_type = 'asset';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Input VAT account 1201 is missing';
  END IF;

  SELECT accounts.code, accounts.account_type
    INTO v_payment_code, v_payment_type
  FROM public.accounts
  WHERE accounts.id = p_payment_account_id
    AND accounts.org_id = p_org_id;
  IF NOT FOUND OR NOT (
    (v_payment_code = '2102' AND v_payment_type = 'liability')
    OR (v_payment_type = 'asset' AND (v_payment_code LIKE '1101%' OR v_payment_code = '1102'))
  ) THEN
    RAISE EXCEPTION 'Choose an organization cash, bank, or supplier payable account';
  END IF;

  v_subtotal := p_net_amount::NUMERIC(12, 2);
  v_vat := round(v_subtotal * 0.15, 2);
  v_total := v_subtotal + v_vat;
  v_description := COALESCE(NULLIF(btrim(p_description), ''), 'Purchase from ' || v_supplier_name);
  v_entry_number := 'PUR-' || to_char(p_invoice_date, 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::TEXT, 1, 6));

  INSERT INTO public.purchase_invoices (
    org_id, branch_id, supplier_id, invoice_number, invoice_date,
    description, expense_account_id, payment_account_id,
    subtotal, vat_amount, total_amount, status
  )
  VALUES (
    p_org_id, p_branch_id, p_supplier_id, btrim(p_invoice_number), p_invoice_date,
    v_description, p_expense_account_id, p_payment_account_id,
    v_subtotal, v_vat, v_total, 'posted'
  )
  RETURNING id INTO v_invoice_id;

  INSERT INTO public.journal_entries (
    org_id, branch_id, entry_number, entry_date, description,
    reference_type, reference_id, status
  )
  VALUES (
    p_org_id, p_branch_id, v_entry_number, p_invoice_date,
    'Purchase invoice ' || btrim(p_invoice_number) || ' - ' || v_branch_name,
    'purchase_invoice', v_invoice_id, 'posted'
  )
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
  VALUES
    (v_entry_id, p_expense_account_id, v_subtotal, 0, v_description),
    (v_entry_id, v_vat_account_id, v_vat, 0, 'Input VAT 15% - ' || btrim(p_invoice_number)),
    (v_entry_id, p_payment_account_id, 0, v_total, 'Payment / payable for ' || btrim(p_invoice_number));

  UPDATE public.purchase_invoices
  SET journal_entry_id = v_entry_id
  WHERE id = v_invoice_id
    AND org_id = p_org_id;

  RETURN jsonb_build_object(
    'invoice_id', v_invoice_id,
    'journal_entry_id', v_entry_id,
    'entry_number', v_entry_number,
    'subtotal', v_subtotal,
    'vat_amount', v_vat,
    'total_amount', v_total
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.post_payroll_run(
  p_org_id UUID,
  p_branch_id UUID,
  p_payroll_month DATE,
  p_payment_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch_name TEXT;
  v_employee_count INTEGER;
  v_total_amount NUMERIC(12, 2);
  v_salary_account_id UUID;
  v_salary_account_code TEXT;
  v_payment_account_code TEXT;
  v_payment_account_type TEXT;
  v_run_id UUID;
  v_entry_id UUID;
  v_entry_number TEXT;
  v_entry_date DATE;
  v_month DATE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_users.org_id = p_org_id
      AND org_users.auth_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of this organization';
  END IF;

  v_month := date_trunc('month', p_payroll_month)::DATE;
  IF p_payroll_month IS NULL OR p_payroll_month <> v_month THEN
    RAISE EXCEPTION 'Payroll month must be the first day of a month';
  END IF;

  SELECT branches.name INTO v_branch_name
  FROM public.branches
  WHERE branches.id = p_branch_id
    AND branches.org_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch does not belong to this organization';
  END IF;

  SELECT count(*)::INTEGER, round(COALESCE(sum(employees.base_salary), 0), 2)
    INTO v_employee_count, v_total_amount
  FROM public.employees
  WHERE employees.org_id = p_org_id
    AND employees.is_active = TRUE;
  IF v_employee_count = 0 OR v_total_amount <= 0 THEN
    RAISE EXCEPTION 'No active employees with payable salaries were found';
  END IF;

  SELECT accounts.id INTO v_salary_account_id
  FROM public.accounts
  WHERE accounts.org_id = p_org_id
    AND accounts.code = '5101'
    AND accounts.account_type = 'expense';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Salary expense account 5101 is missing';
  END IF;

  SELECT accounts.code, accounts.account_type
    INTO v_payment_account_code, v_payment_account_type
  FROM public.accounts
  WHERE accounts.id = p_payment_account_id
    AND accounts.org_id = p_org_id;
  IF NOT FOUND OR v_payment_account_type <> 'asset'
     OR NOT (v_payment_account_code LIKE '1101%' OR v_payment_account_code = '1102') THEN
    RAISE EXCEPTION 'Choose an organization cash or bank account';
  END IF;

  v_entry_date := (v_month + INTERVAL '1 month - 1 day')::DATE;
  v_entry_number := 'PAY-' || to_char(v_month, 'YYYYMM') || '-' || upper(substr(gen_random_uuid()::TEXT, 1, 6));

  INSERT INTO public.payroll_runs (
    org_id, branch_id, payroll_month, employee_count,
    total_amount, payment_account_id, status
  )
  VALUES (
    p_org_id, p_branch_id, v_month, v_employee_count,
    v_total_amount, p_payment_account_id, 'posted'
  )
  RETURNING id INTO v_run_id;

  INSERT INTO public.journal_entries (
    org_id, branch_id, entry_number, entry_date, description,
    reference_type, reference_id, status
  )
  VALUES (
    p_org_id, p_branch_id, v_entry_number, v_entry_date,
    'Payroll for ' || to_char(v_month, 'YYYY-MM') || ' - ' || v_branch_name,
    'payroll', v_run_id, 'posted'
  )
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (entry_id, account_id, debit, credit, memo)
  VALUES
    (v_entry_id, v_salary_account_id, v_total_amount, 0, 'Salary expense for ' || to_char(v_month, 'YYYY-MM')),
    (v_entry_id, p_payment_account_id, 0, v_total_amount, 'Payroll paid for ' || to_char(v_month, 'YYYY-MM'));

  UPDATE public.payroll_runs
  SET journal_entry_id = v_entry_id
  WHERE id = v_run_id
    AND org_id = p_org_id;

  RETURN jsonb_build_object(
    'payroll_run_id', v_run_id,
    'journal_entry_id', v_entry_id,
    'entry_number', v_entry_number,
    'payroll_month', v_month,
    'employee_count', v_employee_count,
    'total_amount', v_total_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.post_purchase_invoice(UUID, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_purchase_invoice(UUID, UUID, UUID, TEXT, DATE, TEXT, NUMERIC, UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.post_payroll_run(UUID, UUID, DATE, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_payroll_run(UUID, UUID, DATE, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
