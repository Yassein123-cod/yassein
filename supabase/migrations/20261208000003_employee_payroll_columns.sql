ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS basic_salary NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS status TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'base_salary'
  ) THEN
    EXECUTE '
      UPDATE public.employees
      SET basic_salary = base_salary
      WHERE basic_salary IS NULL
    ';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'is_active'
  ) THEN
    EXECUTE '
      UPDATE public.employees
      SET status = CASE WHEN is_active THEN ''active'' ELSE ''inactive'' END
      WHERE status IS NULL
    ';
  END IF;
END
$$;

UPDATE public.employees
SET basic_salary = 0
WHERE basic_salary IS NULL;

UPDATE public.employees
SET status = CASE
  WHEN lower(btrim(COALESCE(status, 'active'))) IN ('inactive', 'disabled', 'terminated', 'false')
    THEN 'inactive'
  ELSE 'active'
END;

ALTER TABLE public.employees
  ALTER COLUMN basic_salary SET DEFAULT 0,
  ALTER COLUMN basic_salary SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'active',
  ALTER COLUMN status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.employees'::regclass
      AND conname = 'employees_status_check'
  ) THEN
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_status_check CHECK (status IN ('active', 'inactive'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS employees_org_branch_status_idx
  ON public.employees (org_id, branch_id, status);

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

  SELECT count(*)::INTEGER, round(COALESCE(sum(employees.basic_salary), 0), 2)
    INTO v_employee_count, v_total_amount
  FROM public.employees
  WHERE employees.org_id = p_org_id
    AND employees.status = 'active';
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

NOTIFY pgrst, 'reload schema';
