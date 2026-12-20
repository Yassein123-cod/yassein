-- Paid capacities: Basic 1, Standard 5, Comprehensive 15 (expandable).
-- Trials and legacy organizations retain at least 15 branches.
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS branch_limit INTEGER;

UPDATE public.organizations o
SET branch_limit = GREATEST(15, (SELECT count(*) FROM public.branches b WHERE b.org_id = o.id))
WHERE o.branch_limit IS NULL;

ALTER TABLE public.organizations
  ALTER COLUMN branch_limit SET DEFAULT 15,
  ALTER COLUMN branch_limit SET NOT NULL,
  DROP CONSTRAINT IF EXISTS organizations_branch_limit_check;
ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_branch_limit_check CHECK (branch_limit >= 1);

CREATE OR REPLACE FUNCTION public.protect_branch_limit()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.branch_limit := 15;
  ELSIF NEW.branch_limit IS DISTINCT FROM OLD.branch_limit THEN
    RAISE EXCEPTION 'Branch limits can only be changed by a platform administrator'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_branch_limit_protect ON public.organizations;
CREATE TRIGGER organizations_branch_limit_protect
BEFORE INSERT OR UPDATE ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.protect_branch_limit();

CREATE OR REPLACE FUNCTION public.enforce_branch_limits()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  allowed_limit INTEGER;
  used_branches BIGINT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.org_id IS NOT DISTINCT FROM OLD.org_id THEN
    RETURN NEW;
  END IF;

  -- Serialize additions for this organization, including concurrent API requests.
  SELECT o.branch_limit INTO allowed_limit
  FROM public.organizations o WHERE o.id = NEW.org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORGANIZATION_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  SELECT count(*) INTO used_branches FROM public.branches b WHERE b.org_id = NEW.org_id;
  IF used_branches >= allowed_limit THEN
    RAISE EXCEPTION 'BRANCH_LIMIT_REACHED'
      USING ERRCODE = 'P0001',
            DETAIL = format('Branches used: %s; branch limit: %s', used_branches, allowed_limit);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS branches_limit_guard ON public.branches;
CREATE TRIGGER branches_limit_guard
BEFORE INSERT OR UPDATE OF org_id ON public.branches
FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_limits();

-- Count all branches even when table RLS restricts the caller's visible rows.
CREATE OR REPLACE FUNCTION public.get_branch_usage(p_org_id UUID)
RETURNS TABLE (used_branches BIGINT, branch_limit INTEGER)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users u
    WHERE u.org_id = p_org_id AND u.auth_user_id = auth.uid() AND COALESCE(u.is_active, true)
  ) THEN
    RAISE EXCEPTION 'BRANCH_USAGE_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT (SELECT count(*) FROM public.branches b WHERE b.org_id = o.id), o.branch_limit
    FROM public.organizations o WHERE o.id = p_org_id;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_branch_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_branch_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_branch_usage(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_branch_usage(UUID) TO authenticated;
