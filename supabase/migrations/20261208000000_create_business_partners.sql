CREATE TABLE IF NOT EXISTS public.business_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  partner_type TEXT NOT NULL CHECK (partner_type IN ('customer', 'supplier')),
  phone TEXT,
  tax_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS business_partners_org_type_idx
  ON public.business_partners (org_id, partner_type);

ALTER TABLE public.business_partners ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_partners TO authenticated;

DROP POLICY IF EXISTS business_partners_org_access ON public.business_partners;
CREATE POLICY business_partners_org_access
  ON public.business_partners
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.org_users
      WHERE org_users.org_id = business_partners.org_id
        AND org_users.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.org_users
      WHERE org_users.org_id = business_partners.org_id
        AND org_users.auth_user_id = auth.uid()
    )
  );

NOTIFY pgrst, 'reload schema';
