CREATE TABLE IF NOT EXISTS public.daily_whatsapp_summary_settings (
  org_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  primary_phone TEXT,
  secondary_phone TEXT,
  send_time TIME NOT NULL DEFAULT '22:00',
  language TEXT NOT NULL DEFAULT 'ar',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT daily_summary_time_check CHECK (send_time IN ('22:00', '23:00', '23:30', '00:00')),
  CONSTRAINT daily_summary_language_check CHECK (language IN ('ar', 'en')),
  CONSTRAINT daily_summary_primary_phone_check CHECK (primary_phone IS NULL OR primary_phone ~ '^(\+9665[0-9]{8}|\+201[0125][0-9]{8})$'),
  CONSTRAINT daily_summary_secondary_phone_check CHECK (secondary_phone IS NULL OR secondary_phone ~ '^(\+9665[0-9]{8}|\+201[0125][0-9]{8})$'),
  CONSTRAINT daily_summary_distinct_phones_check CHECK (secondary_phone IS NULL OR secondary_phone IS DISTINCT FROM primary_phone),
  CONSTRAINT daily_summary_enabled_phone_check CHECK (NOT enabled OR primary_phone IS NOT NULL)
);

ALTER TABLE public.daily_whatsapp_summary_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_whatsapp_summary_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.daily_whatsapp_summary_settings TO authenticated;
GRANT ALL ON public.daily_whatsapp_summary_settings TO service_role;
CREATE TRIGGER subscription_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.daily_whatsapp_summary_settings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_subscription();
GRANT EXECUTE ON FUNCTION public.organization_has_active_access(UUID) TO service_role;

CREATE POLICY daily_summary_settings_read ON public.daily_whatsapp_summary_settings
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = daily_whatsapp_summary_settings.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );
CREATE POLICY daily_summary_settings_insert ON public.daily_whatsapp_summary_settings
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = daily_whatsapp_summary_settings.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );
CREATE POLICY daily_summary_settings_update ON public.daily_whatsapp_summary_settings
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = daily_whatsapp_summary_settings.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = daily_whatsapp_summary_settings.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );

CREATE TABLE IF NOT EXISTS public.daily_whatsapp_summary_logs (
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  summary_date DATE NOT NULL,
  recipient_slot TEXT NOT NULL CHECK (recipient_slot IN ('primary', 'secondary')),
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed', 'unknown')),
  provider_message_id TEXT,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, summary_date, recipient_slot)
);

ALTER TABLE public.daily_whatsapp_summary_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_whatsapp_summary_logs FROM anon, authenticated;
GRANT SELECT ON public.daily_whatsapp_summary_logs TO authenticated;
GRANT ALL ON public.daily_whatsapp_summary_logs TO service_role;
CREATE POLICY daily_summary_logs_read ON public.daily_whatsapp_summary_logs
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id = daily_whatsapp_summary_logs.org_id
      AND u.auth_user_id = auth.uid() AND u.role IN ('owner', 'admin'))
  );
