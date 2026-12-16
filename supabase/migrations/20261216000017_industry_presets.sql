-- Runs with the caller's permissions and RLS; no privileges are elevated.
CREATE OR REPLACE FUNCTION public.apply_industry_preset(
  p_org_id UUID,
  p_preset_id TEXT,
  p_accounts JSONB,
  p_items JSONB
) RETURNS JSONB
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_row JSONB;
  v_parent public.accounts%ROWTYPE;
  v_code TEXT;
  v_sequence INTEGER;
  v_accounts_added INTEGER := 0;
  v_items_added INTEGER := 0;
  v_accounts_skipped INTEGER := 0;
  v_items_skipped INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.org_users
    WHERE org_id = p_org_id AND auth_user_id = auth.uid() AND role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'PRESET_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  IF p_preset_id IS NULL OR p_preset_id NOT IN ('salon_spa', 'medical_clinics', 'retail', 'restaurant_cafe', 'services')
    OR jsonb_typeof(p_accounts) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'INVALID_INDUSTRY_PRESET';
  END IF;
  IF jsonb_array_length(p_accounts) > 50 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'INVALID_INDUSTRY_PRESET';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRESET_ORGANIZATION_NOT_FOUND'; END IF;
  IF COALESCE(v_org.tax_rate, 15) < 0 OR COALESCE(v_org.tax_rate, 15) > 100 THEN
    RAISE EXCEPTION 'INVALID_ORGANIZATION_TAX_RATE';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_accounts) LOOP
    IF COALESCE(v_row->>'type', '') NOT IN ('revenue', 'expense')
      OR COALESCE(trim(v_row->>'name_ar'), '') = ''
      OR COALESCE(trim(v_row->>'name_en'), '') = ''
      OR length(v_row->>'name_ar') > 200 OR length(v_row->>'name_en') > 200 THEN
      RAISE EXCEPTION 'INVALID_PRESET_ACCOUNT';
    END IF;
    IF EXISTS (SELECT 1 FROM public.accounts WHERE org_id = p_org_id
      AND (lower(trim(name_ar)) = lower(trim(v_row->>'name_ar'))
        OR lower(trim(name_en)) = lower(trim(v_row->>'name_en')))) THEN
      v_accounts_skipped := v_accounts_skipped + 1;
      CONTINUE;
    END IF;
    SELECT * INTO v_parent FROM public.accounts
      WHERE org_id = p_org_id AND code = CASE v_row->>'type' WHEN 'revenue' THEN '4' ELSE '5' END
        AND account_type = v_row->>'type' AND is_group AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRESET_PARENT_ACCOUNT_MISSING'; END IF;
    v_sequence := 1;
    LOOP
      IF v_sequence > 99999 THEN RAISE EXCEPTION 'PRESET_ACCOUNT_CODES_EXHAUSTED'; END IF;
      v_code := v_parent.code || lpad(v_sequence::text, GREATEST(2, length(v_sequence::text)), '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.accounts WHERE org_id = p_org_id AND code = v_code);
      v_sequence := v_sequence + 1;
    END LOOP;
    INSERT INTO public.accounts (org_id, code, name_ar, name_en, account_type, parent_id, normal_balance, is_group, is_active)
      VALUES (p_org_id, v_code, trim(v_row->>'name_ar'), trim(v_row->>'name_en'), v_row->>'type',
        v_parent.id, CASE v_row->>'type' WHEN 'expense' THEN 'debit' ELSE 'credit' END, false, true);
    v_accounts_added := v_accounts_added + 1;
  END LOOP;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF COALESCE(trim(v_row->>'name_ar'), '') = '' OR length(v_row->>'name_ar') > 200
      OR COALESCE(v_row->>'item_type', '') NOT IN ('service', 'product')
      OR jsonb_typeof(v_row->'sale_price') IS DISTINCT FROM 'number'
      OR (v_row->>'sale_price')::numeric <= 0 OR (v_row->>'sale_price')::numeric > 100000000 THEN
      RAISE EXCEPTION 'INVALID_PRESET_ITEM';
    END IF;
    IF EXISTS (SELECT 1 FROM public.items WHERE org_id = p_org_id
      AND (lower(trim(name_ar)) = lower(trim(v_row->>'name_ar'))
        OR lower(trim(name_ar)) = lower(trim(v_row->>'name_en')))) THEN
      v_items_skipped := v_items_skipped + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.items (org_id, name_ar, sale_price, tax_rate, item_type, opening_stock, is_active)
      VALUES (p_org_id, trim(v_row->>'name_ar'), (v_row->>'sale_price')::numeric,
        COALESCE(v_org.tax_rate, 15), v_row->>'item_type', 0, true);
    v_items_added := v_items_added + 1;
  END LOOP;

  UPDATE public.organizations SET business_type = p_preset_id WHERE id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRESET_ORGANIZATION_UPDATE_DENIED'; END IF;
  RETURN jsonb_build_object('accounts_added', v_accounts_added, 'accounts_skipped', v_accounts_skipped,
    'items_added', v_items_added, 'items_skipped', v_items_skipped);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_industry_preset(UUID, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_industry_preset(UUID, TEXT, JSONB, JSONB) TO authenticated;
NOTIFY pgrst, 'reload schema';
