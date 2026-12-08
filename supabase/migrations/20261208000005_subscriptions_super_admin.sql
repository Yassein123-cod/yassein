-- Subscription lifecycle, platform super admin and server-side soft lock.
-- Safe to re-run. No tenant data is ever deleted by this migration.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS subscription_status TEXT,
  ADD COLUMN IF NOT EXISTS subscription_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS subscription_period TEXT;

UPDATE public.organizations
SET subscription_status = CASE
  WHEN is_unlimited IS TRUE OR subscription_plan IN ('active', 'enterprise') THEN 'active'
  ELSE 'trial'
END
WHERE subscription_status IS NULL;

ALTER TABLE public.organizations
  ALTER COLUMN subscription_status SET DEFAULT 'trial',
  ALTER COLUMN subscription_status SET NOT NULL;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_subscription_status_check,
  DROP CONSTRAINT IF EXISTS organizations_subscription_period_check;
ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_subscription_status_check CHECK (subscription_status IN ('trial', 'active')),
  ADD CONSTRAINT organizations_subscription_period_check CHECK (subscription_period IS NULL OR subscription_period IN ('monthly', 'annual'));

-- Platform administrators. Matched by a CONFIRMED auth e-mail, so the row can be
-- created before the administrator registers. Not readable by tenants.
CREATE TABLE IF NOT EXISTS public.platform_admins (
  email TEXT PRIMARY KEY CHECK (email = lower(btrim(email))),
  is_super_admin BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_admins FROM anon, authenticated;

INSERT INTO public.platform_admins (email, is_super_admin)
VALUES ('yassein589@gmail.com', TRUE)
ON CONFLICT (email) DO UPDATE SET is_super_admin = TRUE;

CREATE TABLE IF NOT EXISTS public.subscription_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  admin_user_id UUID,
  action TEXT NOT NULL,
  previous_status TEXT,
  previous_ends_at TIMESTAMPTZ,
  new_status TEXT NOT NULL,
  new_ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.subscription_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_audit_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    JOIN auth.users u ON lower(u.email) = pa.email
    WHERE u.id = auth.uid()
      AND pa.is_super_admin
      AND u.email_confirmed_at IS NOT NULL
  );
$$;

-- Single source of truth for access; mirrors getSubscriptionState() in the app.
-- A missing end date means no expiry (legacy organizations).
CREATE OR REPLACE FUNCTION public.organization_has_active_access(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN o.is_unlimited IS TRUE THEN TRUE
      WHEN o.subscription_status = 'active' THEN o.subscription_ends_at IS NULL OR o.subscription_ends_at > now()
      ELSE o.trial_ends_at IS NULL OR o.trial_ends_at > now()
    END
    FROM public.organizations o
    WHERE o.id = p_org_id
  ), FALSE);
$$;

-- Tenants must not be able to grant themselves time through the API.
-- auth.uid() IS NULL covers the SQL editor and service role.
CREATE OR REPLACE FUNCTION public.protect_subscription_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.subscription_plan := 'trial';
    NEW.subscription_status := 'trial';
    NEW.trial_ends_at := now() + interval '15 days';
    NEW.subscription_ends_at := NULL;
    NEW.subscription_period := NULL;
    NEW.is_unlimited := FALSE;
  ELSIF (
    NEW.subscription_plan, NEW.subscription_status, NEW.trial_ends_at,
    NEW.subscription_ends_at, NEW.subscription_period, NEW.is_unlimited
  ) IS DISTINCT FROM (
    OLD.subscription_plan, OLD.subscription_status, OLD.trial_ends_at,
    OLD.subscription_ends_at, OLD.subscription_period, OLD.is_unlimited
  ) THEN
    RAISE EXCEPTION 'Subscription fields can only be changed by a platform administrator'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_subscription_protect ON public.organizations;
CREATE TRIGGER organizations_subscription_protect
BEFORE INSERT OR UPDATE ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.protect_subscription_fields();

-- Soft lock: expired organizations keep every row but cannot add, change or remove records.
CREATE OR REPLACE FUNCTION public.enforce_active_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org UUID;
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  v_org := NULLIF(
    CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END ->> 'org_id',
    ''
  )::UUID;

  IF v_org IS NOT NULL AND NOT public.organization_has_active_access(v_org) THEN
    RAISE EXCEPTION 'Subscription expired. Renew the subscription to add or change records.'
      USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_active_subscription_for_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org UUID;
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  SELECT journal_entries.org_id INTO v_org
  FROM public.journal_entries
  WHERE journal_entries.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entry_id ELSE NEW.entry_id END;

  IF v_org IS NOT NULL AND NOT public.organization_has_active_access(v_org) THEN
    RAISE EXCEPTION 'Subscription expired. Renew the subscription to add or change records.'
      USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'accounts', 'branches', 'items', 'journal_entries', 'invoices',
    'business_partners', 'employees', 'attendance_records', 'attendance_logs',
    'warehouses', 'purchase_invoices', 'payroll_runs'
  ]
  LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_table AND column_name = 'org_id'
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS subscription_write_guard ON public.%I', v_table);
      EXECUTE format(
        'CREATE TRIGGER subscription_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_active_subscription()',
        v_table
      );
    END IF;
  END LOOP;

  IF to_regclass('public.journal_lines') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS subscription_write_guard ON public.journal_lines;
    CREATE TRIGGER subscription_write_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines
    FOR EACH ROW EXECUTE FUNCTION public.enforce_active_subscription_for_lines();
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.admin_list_organizations()
RETURNS TABLE (
  org_id UUID,
  org_name TEXT,
  owner_email TEXT,
  owner_name TEXT,
  country_code TEXT,
  subscription_status TEXT,
  subscription_plan TEXT,
  subscription_period TEXT,
  trial_ends_at TIMESTAMPTZ,
  subscription_ends_at TIMESTAMPTZ,
  is_unlimited BOOLEAN,
  has_access BOOLEAN,
  branch_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only platform administrators can list organizations' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.name::TEXT,
    COALESCE(owner_user.email, auth_user.email)::TEXT,
    owner_user.full_name::TEXT,
    o.country_code::TEXT,
    o.subscription_status::TEXT,
    o.subscription_plan::TEXT,
    o.subscription_period::TEXT,
    o.trial_ends_at,
    o.subscription_ends_at,
    COALESCE(o.is_unlimited, FALSE),
    public.organization_has_active_access(o.id),
    (SELECT count(*) FROM public.branches b WHERE b.org_id = o.id)
  FROM public.organizations o
  LEFT JOIN LATERAL (
    SELECT u.email, u.full_name, u.auth_user_id
    FROM public.org_users u
    WHERE u.org_id = o.id
    ORDER BY (u.role = 'owner') DESC, u.created_at ASC
    LIMIT 1
  ) owner_user ON TRUE
  LEFT JOIN auth.users auth_user ON auth_user.id = owner_user.auth_user_id
  ORDER BY o.name;
END;
$$;

-- p_action: 'monthly' (+30 days), 'annual' (+365 days) or 'trial' (+15 days, stays on trial).
-- Time is added to the current end date when it is still in the future.
CREATE OR REPLACE FUNCTION public.admin_extend_subscription(p_org_id UUID, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_base TIMESTAMPTZ;
  v_new_end TIMESTAMPTZ;
  v_previous_end TIMESTAMPTZ;
  v_previous_status TEXT;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only platform administrators can manage subscriptions' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('monthly', 'annual', 'trial') THEN
    RAISE EXCEPTION 'Unknown subscription action';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found';
  END IF;
  v_previous_status := v_org.subscription_status;

  IF p_action = 'trial' THEN
    IF v_org.subscription_status = 'active'
       AND (v_org.subscription_ends_at IS NULL OR v_org.subscription_ends_at > v_now) THEN
      RAISE EXCEPTION 'The organization has an active subscription; renew it instead of extending the trial';
    END IF;
    v_previous_end := v_org.trial_ends_at;
    v_new_end := GREATEST(v_now, COALESCE(v_org.trial_ends_at, v_now)) + interval '15 days';

    UPDATE public.organizations
    SET subscription_status = 'trial',
        subscription_plan = 'trial',
        trial_ends_at = v_new_end
    WHERE id = p_org_id
    RETURNING * INTO v_org;
  ELSE
    v_previous_end := v_org.subscription_ends_at;
    v_base := GREATEST(
      v_now,
      CASE WHEN v_org.subscription_status = 'active' THEN COALESCE(v_org.subscription_ends_at, v_now) ELSE v_now END
    );
    v_new_end := v_base + CASE p_action WHEN 'monthly' THEN interval '30 days' ELSE interval '365 days' END;

    UPDATE public.organizations
    SET subscription_status = 'active',
        subscription_plan = 'active',
        subscription_period = p_action,
        subscription_ends_at = v_new_end
    WHERE id = p_org_id
    RETURNING * INTO v_org;
  END IF;

  INSERT INTO public.subscription_audit_log (
    org_id, admin_user_id, action, previous_status, previous_ends_at, new_status, new_ends_at
  )
  VALUES (p_org_id, auth.uid(), p_action, v_previous_status, v_previous_end, v_org.subscription_status, v_new_end);

  RETURN jsonb_build_object(
    'org_id', v_org.id,
    'subscription_status', v_org.subscription_status,
    'subscription_period', v_org.subscription_period,
    'trial_ends_at', v_org.trial_ends_at,
    'subscription_ends_at', v_org.subscription_ends_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organization_has_active_access(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_list_organizations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_extend_subscription(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_organizations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_extend_subscription(UUID, TEXT) TO authenticated;
