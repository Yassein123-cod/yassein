-- Run after branch isolation and only with secured membership provisioning.
DO $$
BEGIN
  IF NOT COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_users'::regclass), false)
    OR has_any_column_privilege('anon', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('anon', 'public.org_users', 'DELETE,TRUNCATE')
    OR has_any_column_privilege('authenticated', 'public.org_users', 'INSERT,UPDATE')
    OR has_table_privilege('authenticated', 'public.org_users', 'DELETE,TRUNCATE')
  THEN
    RAISE EXCEPTION 'ZATCA Phase 2 requires secured organization membership';
  END IF;
END;
$$;

CREATE TABLE public.zatca_egs_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  common_name TEXT NOT NULL CHECK (length(btrim(common_name)) BETWEEN 1 AND 200),
  serial_number TEXT NOT NULL CHECK (length(btrim(serial_number)) BETWEEN 1 AND 200),
  environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'simulation', 'production')),
  compliance_request_id TEXT,
  compliance_csid TEXT,
  compliance_secret TEXT,
  production_csid TEXT,
  production_secret TEXT,
  onboarding_started_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'compliance_issued', 'compliance_verified', 'production_active', 'error'
  )),
  last_icv BIGINT NOT NULL DEFAULT 0 CHECK (last_icv >= 0),
  -- Base64 of the raw SHA-256 digest of UTF-8 "0", not Base64 of its hex text.
  last_pih TEXT NOT NULL DEFAULT 'X+zrZv/IbzjZUnhsbWlsecLbwjndTpG0ZynXOif7V+k=',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, branch_id, environment),
  CHECK (last_pih ~ '^[A-Za-z0-9+/]{43}=$'),
  CHECK (status NOT IN ('compliance_issued', 'compliance_verified', 'production_active')
    OR (compliance_csid IS NOT NULL AND compliance_secret IS NOT NULL AND compliance_request_id IS NOT NULL)),
  CHECK (status <> 'production_active' OR (production_csid IS NOT NULL AND production_secret IS NOT NULL))
);

CREATE TABLE public.zatca_invoice_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  egs_unit_id UUID NOT NULL REFERENCES public.zatca_egs_units(id) ON DELETE RESTRICT,
  uuid UUID NOT NULL,
  icv BIGINT NOT NULL CHECK (icv > 0),
  pih TEXT NOT NULL CHECK (pih ~ '^[A-Za-z0-9+/]{43}=$'),
  invoice_hash TEXT CHECK (invoice_hash IS NULL OR invoice_hash ~ '^[A-Za-z0-9+/]{43}=$'),
  ubl_xml TEXT,
  signed_xml TEXT,
  submission_type TEXT NOT NULL CHECK (submission_type IN ('reporting', 'clearance')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reported', 'cleared', 'rejected', 'warning')),
  zatca_response JSONB,
  error_message TEXT,
  submission_started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (invoice_id),
  UNIQUE (egs_unit_id, icv),
  UNIQUE (uuid),
  CHECK ((signed_xml IS NULL) = (invoice_hash IS NULL)),
  CHECK (status = 'pending' OR (signed_xml IS NOT NULL AND invoice_hash IS NOT NULL))
);
CREATE INDEX zatca_invoice_logs_org_idx ON public.zatca_invoice_logs (org_id, created_at DESC);

ALTER TABLE public.zatca_egs_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zatca_invoice_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zatca_egs_units, public.zatca_invoice_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.zatca_egs_units, public.zatca_invoice_logs TO service_role;
GRANT SELECT (id, org_id, branch_id, common_name, serial_number, environment, status, last_icv, created_at, updated_at)
  ON public.zatca_egs_units TO authenticated;
GRANT SELECT (id, org_id, invoice_id, egs_unit_id, uuid, icv, submission_type, status, created_at)
  ON public.zatca_invoice_logs TO authenticated;

CREATE POLICY zatca_egs_metadata_read ON public.zatca_egs_units FOR SELECT TO authenticated
  USING (public.can_access_branch(org_id, branch_id));
CREATE POLICY zatca_log_metadata_read ON public.zatca_invoice_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.zatca_egs_units e
    WHERE e.id = zatca_invoice_logs.egs_unit_id AND public.can_access_branch(e.org_id, e.branch_id)));

CREATE FUNCTION public.guard_zatca_relations()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'zatca_egs_units' THEN
    IF NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = NEW.branch_id AND b.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'ZATCA_BRANCH_ORGANIZATION_MISMATCH';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.org_id, NEW.branch_id, NEW.environment, NEW.serial_number, NEW.common_name)
      IS DISTINCT FROM (OLD.org_id, OLD.branch_id, OLD.environment, OLD.serial_number, OLD.common_name) THEN
      RAISE EXCEPTION 'ZATCA_EGS_IDENTITY_IMMUTABLE';
    END IF;
    NEW.updated_at := clock_timestamp();
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.invoices i JOIN public.zatca_egs_units e ON e.id = NEW.egs_unit_id
      WHERE i.id = NEW.invoice_id AND i.org_id = NEW.org_id AND e.org_id = NEW.org_id AND i.branch_id = e.branch_id
    ) THEN
      RAISE EXCEPTION 'ZATCA_INVOICE_ORGANIZATION_MISMATCH';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF (NEW.org_id, NEW.invoice_id, NEW.egs_unit_id, NEW.uuid, NEW.icv, NEW.pih, NEW.submission_type)
        IS DISTINCT FROM (OLD.org_id, OLD.invoice_id, OLD.egs_unit_id, OLD.uuid, OLD.icv, OLD.pih, OLD.submission_type) THEN
        RAISE EXCEPTION 'ZATCA_CHAIN_IDENTITY_IMMUTABLE';
      END IF;
      IF OLD.signed_xml IS NOT NULL AND (NEW.ubl_xml, NEW.signed_xml, NEW.invoice_hash)
        IS DISTINCT FROM (OLD.ubl_xml, OLD.signed_xml, OLD.invoice_hash) THEN
        RAISE EXCEPTION 'ZATCA_SIGNED_INVOICE_IMMUTABLE';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zatca_egs_relations BEFORE INSERT OR UPDATE ON public.zatca_egs_units
  FOR EACH ROW EXECUTE FUNCTION public.guard_zatca_relations();
CREATE TRIGGER zatca_log_relations BEFORE INSERT OR UPDATE ON public.zatca_invoice_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_zatca_relations();

CREATE FUNCTION public.guard_zatca_branch_identity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.org_id IS DISTINCT FROM OLD.org_id AND EXISTS (
    SELECT 1 FROM public.zatca_egs_units e WHERE e.branch_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'ZATCA_BRANCH_IDENTITY_LOCKED';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zatca_branch_identity BEFORE UPDATE OF org_id ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.guard_zatca_branch_identity();

-- Freeze the source snapshot once its immutable Phase 2 chain identity is reserved.
CREATE FUNCTION public.guard_zatca_invoice_snapshot()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.zatca_invoice_logs l WHERE l.invoice_id = OLD.id)
    AND (to_jsonb(NEW) - ARRAY['share_token', 'share_token_created_at', 'updated_at'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['share_token', 'share_token_created_at', 'updated_at']) THEN
    RAISE EXCEPTION 'ZATCA_INVOICE_SNAPSHOT_LOCKED';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zatca_invoice_snapshot BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_zatca_invoice_snapshot();

CREATE FUNCTION public.reserve_zatca_invoice(p_invoice_id UUID, p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  invoice_row public.invoices%ROWTYPE;
  unit_row public.zatca_egs_units%ROWTYPE;
  log_row public.zatca_invoice_logs%ROWTYPE;
BEGIN
  SELECT * INTO invoice_row FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVOICE_NOT_FOUND'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users u WHERE u.org_id = invoice_row.org_id AND u.auth_user_id = p_user_id
      AND COALESCE(u.is_active, true)
      AND (u.role IN ('owner', 'admin') OR u.branch_id IS NULL OR u.branch_id = invoice_row.branch_id)
  ) THEN
    RAISE EXCEPTION 'ZATCA_INVOICE_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO log_row FROM public.zatca_invoice_logs WHERE invoice_id = p_invoice_id;
  IF FOUND THEN RETURN to_jsonb(log_row) || jsonb_build_object('icv', log_row.icv::TEXT); END IF;
  IF NOT public.organization_has_active_access(invoice_row.org_id) THEN RAISE EXCEPTION 'SUBSCRIPTION_EXPIRED'; END IF;
  IF COALESCE(invoice_row.country_code, 'SA') <> 'SA' OR COALESCE(invoice_row.currency_code, 'SAR') <> 'SAR'
    OR invoice_row.invoice_type NOT IN ('simplified', 'standard') OR invoice_row.invoice_type IS NULL THEN
    RAISE EXCEPTION 'UNSUPPORTED_ZATCA_INVOICE';
  END IF;
  SELECT * INTO unit_row FROM public.zatca_egs_units
    WHERE org_id = invoice_row.org_id AND branch_id = invoice_row.branch_id
      AND status = 'production_active' AND environment = 'production' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ZATCA_EGS_NOT_ACTIVE'; END IF;
  IF EXISTS (SELECT 1 FROM public.zatca_invoice_logs WHERE egs_unit_id = unit_row.id AND status = 'pending') THEN
    RAISE EXCEPTION 'ZATCA_PREVIOUS_INVOICE_PENDING';
  END IF;
  INSERT INTO public.zatca_invoice_logs (org_id, invoice_id, egs_unit_id, uuid, icv, pih, submission_type)
  VALUES (invoice_row.org_id, invoice_row.id, unit_row.id, COALESCE(NULLIF(invoice_row.zatca_uuid::TEXT, '')::UUID, gen_random_uuid()),
    unit_row.last_icv + 1, unit_row.last_pih,
    CASE invoice_row.invoice_type WHEN 'simplified' THEN 'reporting' ELSE 'clearance' END)
  RETURNING * INTO log_row;
  UPDATE public.zatca_egs_units SET last_icv = log_row.icv WHERE id = unit_row.id;
  RETURN to_jsonb(log_row) || jsonb_build_object('icv', log_row.icv::TEXT);
END;
$$;

CREATE FUNCTION public.get_zatca_invoice_log(p_log_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(l) || jsonb_build_object('icv', l.icv::TEXT)
  FROM public.zatca_invoice_logs l WHERE l.id = p_log_id;
$$;

-- Only a trusted server-side signer may supply canonical hash + validated signed XML.
CREATE FUNCTION public.finalize_zatca_signature(p_log_id UUID, p_signed_xml TEXT, p_invoice_hash TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  log_row public.zatca_invoice_logs%ROWTYPE;
  unit_row public.zatca_egs_units%ROWTYPE;
BEGIN
  SELECT * INTO log_row FROM public.zatca_invoice_logs WHERE id = p_log_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ZATCA_LOG_NOT_FOUND'; END IF;
  SELECT * INTO unit_row FROM public.zatca_egs_units WHERE id = log_row.egs_unit_id FOR UPDATE;
  SELECT * INTO log_row FROM public.zatca_invoice_logs WHERE id = p_log_id FOR UPDATE;
  IF log_row.signed_xml IS NOT NULL OR log_row.status <> 'pending' OR log_row.ubl_xml IS NULL
    OR log_row.submission_started_at IS NOT NULL OR unit_row.last_icv <> log_row.icv
    OR unit_row.last_pih <> log_row.pih THEN
    RAISE EXCEPTION 'ZATCA_SIGNING_STATE_CONFLICT';
  END IF;
  IF p_signed_xml IS NULL OR length(p_signed_xml) < 100 OR length(p_signed_xml) > 5000000
    OR p_invoice_hash IS NULL OR p_invoice_hash !~ '^[A-Za-z0-9+/]{43}=$' THEN
    RAISE EXCEPTION 'INVALID_ZATCA_SIGNATURE_ARTIFACTS';
  END IF;
  UPDATE public.zatca_invoice_logs SET signed_xml = p_signed_xml, invoice_hash = p_invoice_hash,
    error_message = NULL WHERE id = p_log_id;
  UPDATE public.zatca_egs_units SET last_pih = p_invoice_hash WHERE id = unit_row.id;
END;
$$;

-- An uncertain network outcome is never automatically re-sent.
CREATE FUNCTION public.claim_zatca_submission(p_log_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.zatca_invoice_logs SET submission_started_at = clock_timestamp(), error_message = NULL
  WHERE id = p_log_id AND status = 'pending' AND submission_started_at IS NULL
    AND signed_xml IS NOT NULL AND invoice_hash IS NOT NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_zatca_invoice(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_zatca_invoice_log(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_zatca_signature(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_zatca_submission(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_zatca_relations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_zatca_invoice_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_zatca_branch_identity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_zatca_invoice(UUID, UUID), public.get_zatca_invoice_log(UUID),
  public.finalize_zatca_signature(UUID, TEXT, TEXT), public.claim_zatca_submission(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.organization_has_active_access(UUID) TO service_role;
NOTIFY pgrst, 'reload schema';
