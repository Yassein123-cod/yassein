-- Refuse to rely on forgeable organization membership.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'ZATCA drafts require secured organization membership; review the deployment prerequisites';
  END IF;
END;
$$;

CREATE TABLE public.zatca_onboarding_drafts (
  id UUID PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  device_name TEXT NOT NULL DEFAULT '' CHECK (length(btrim(device_name)) <= 100),
  invoice_type TEXT NOT NULL DEFAULT '' CHECK (invoice_type IN ('', 'simplified', 'standard', 'both')),
  current_step SMALLINT NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 4),
  plan_signature BOOLEAN NOT NULL DEFAULT FALSE,
  plan_qr BOOLEAN NOT NULL DEFAULT FALSE,
  plan_simplified BOOLEAN NOT NULL DEFAULT FALSE,
  plan_standard BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.zatca_onboarding_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zatca_onboarding_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.zatca_onboarding_drafts TO authenticated;
GRANT ALL ON public.zatca_onboarding_drafts TO service_role;
CREATE POLICY zatca_draft_read ON public.zatca_onboarding_drafts
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = zatca_onboarding_drafts.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );
CREATE POLICY zatca_draft_insert ON public.zatca_onboarding_drafts
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = zatca_onboarding_drafts.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
    AND (branch_id IS NULL OR EXISTS (SELECT 1 FROM public.branches b WHERE b.id = zatca_onboarding_drafts.branch_id
      AND b.org_id = zatca_onboarding_drafts.org_id))
  );
CREATE POLICY zatca_draft_update ON public.zatca_onboarding_drafts
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = zatca_onboarding_drafts.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = zatca_onboarding_drafts.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
    AND (branch_id IS NULL OR EXISTS (SELECT 1 FROM public.branches b WHERE b.id = zatca_onboarding_drafts.branch_id
      AND b.org_id = zatca_onboarding_drafts.org_id))
  );

CREATE FUNCTION public.touch_zatca_onboarding_draft()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER zatca_draft_touch BEFORE UPDATE ON public.zatca_onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION public.touch_zatca_onboarding_draft();
CREATE TRIGGER subscription_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zatca_onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_subscription();
NOTIFY pgrst, 'reload schema';
