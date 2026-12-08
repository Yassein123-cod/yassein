CREATE TABLE IF NOT EXISTS public.attendance_logs (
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

CREATE INDEX IF NOT EXISTS attendance_logs_org_date_idx
  ON public.attendance_logs (org_id, attendance_date);

ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attendance_logs TO authenticated;

DROP POLICY IF EXISTS attendance_logs_org_access ON public.attendance_logs;
CREATE POLICY attendance_logs_org_access
  ON public.attendance_logs
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.org_users
      WHERE org_users.org_id = attendance_logs.org_id
        AND org_users.auth_user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.employees
      WHERE employees.id = attendance_logs.employee_id
        AND employees.org_id = attendance_logs.org_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.org_users
      WHERE org_users.org_id = attendance_logs.org_id
        AND org_users.auth_user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.employees
      WHERE employees.id = attendance_logs.employee_id
        AND employees.org_id = attendance_logs.org_id
    )
  );

DO $$
BEGIN
  IF to_regclass('public.attendance_records') IS NOT NULL THEN
    INSERT INTO public.attendance_logs (
      org_id,
      employee_id,
      attendance_date,
      status,
      check_in_time,
      notes,
      created_at
    )
    SELECT
      org_id,
      employee_id,
      attendance_date,
      status,
      check_in_time,
      notes,
      created_at
    FROM public.attendance_records
    ON CONFLICT (org_id, employee_id, attendance_date) DO NOTHING;
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
