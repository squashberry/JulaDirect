-- JulaDirect role-management repair
-- Keep user_roles as the authorization source while synchronizing the business
-- profile records required by seller/supplier workspaces.
BEGIN;

INSERT INTO public.roles (id, name, description) VALUES
  ('buyer', 'Buyer', 'Customer account with marketplace purchasing capabilities.'),
  ('seller', 'Seller', 'Marketplace seller account.'),
  ('supplier', 'Supplier', 'Wholesale supplier account.'),
  ('restaurant', 'Restaurant Owner', 'Restaurant operator account.'),
  ('delivery_worker', 'Delivery Worker', 'Courier and delivery workspace access.'),
  ('marketplace_worker', 'Marketplace Worker', 'Marketplace operations workspace access.'),
  ('affiliate', 'Affiliate', 'Affiliate referral and commission workspace access.'),
  ('admin', 'Administrator', 'JulaDirect platform administration access.')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name, description = EXCLUDED.description;

-- Match the database has_role helper: legacy NULL is_active rows remain active.
CREATE OR REPLACE FUNCTION public.get_my_active_roles()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(
    array_agg(ur.role_id ORDER BY ur.role_id),
    ARRAY[]::text[]
  )
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
    AND COALESCE(ur.is_active, true) IS TRUE;
$function$;

REVOKE ALL ON FUNCTION public.get_my_active_roles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_active_roles() TO authenticated;

-- Keep the users table consistent with the role helpers for legacy NULL flags.
CREATE OR REPLACE FUNCTION public.admin_list_users()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_juladirect_admin() THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'first_name', p.first_name,
        'last_name', p.last_name,
        'email', p.email,
        'phone', p.phone,
        'country', p.country,
        'region', p.region,
        'area', p.area,
        'is_banned', p.is_banned,
        'ban_reason', p.ban_reason,
        'created_at', p.created_at,
        'roles', COALESCE((
          SELECT jsonb_agg(ur.role_id ORDER BY ur.role_id)
          FROM public.user_roles ur
          WHERE ur.user_id = p.id
            AND COALESCE(ur.is_active, true) IS TRUE
        ), '[]'::jsonb),
        'product_count', (SELECT count(*) FROM public.products pr WHERE pr.seller_id = p.id),
        'store_count', (SELECT count(*) FROM public.stores st WHERE st.seller_id = p.id),
        'website_count', (SELECT count(*) FROM public.business_websites bw WHERE bw.user_id = p.id),
        'order_count', (SELECT count(*) FROM public.orders o WHERE o.buyer_id = p.id OR o.seller_id = p.id)
      )
      ORDER BY p.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO result
  FROM public.profiles p;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_users() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_users() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_user_id uuid,
  p_role_id text,
  p_enabled boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_phone text;
  v_location text;
  v_active_admins bigint;
BEGIN
  IF NOT public.is_juladirect_admin() THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;
  IF p_user_id IS NULL OR p_role_id IS NULL OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'User, role and enabled state are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id) THEN
    RAISE EXCEPTION 'User account not found';
  END IF;
  IF p_role_id = 'buyer' THEN
    RAISE EXCEPTION 'Buyer is the default account type and cannot be manually assigned or revoked';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = p_role_id) THEN
    RAISE EXCEPTION 'Unknown role: %', p_role_id;
  END IF;

  IF p_role_id = 'admin' AND NOT p_enabled THEN
    IF p_user_id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot remove your own administrator role';
    END IF;
    SELECT count(*) INTO v_active_admins
    FROM public.user_roles ur
    WHERE ur.role_id = 'admin'
      AND COALESCE(ur.is_active, true) IS TRUE
      AND ur.user_id <> p_user_id;
    IF v_active_admins < 1 THEN
      RAISE EXCEPTION 'The last active administrator cannot be removed';
    END IF;
  END IF;

  IF p_enabled THEN
    INSERT INTO public.user_roles(user_id, role_id, assigned_by, is_active)
    VALUES (p_user_id, p_role_id, auth.uid(), true)
    ON CONFLICT (user_id, role_id)
    DO UPDATE SET is_active = true, assigned_by = auth.uid();

    IF p_role_id IN ('seller', 'supplier') THEN
      SELECT p.phone, COALESCE(NULLIF(p.area, ''), NULLIF(p.region, ''), 'The Gambia')
      INTO v_phone, v_location
      FROM public.profiles p
      WHERE p.id = p_user_id;

      IF p_role_id = 'seller' THEN
        INSERT INTO public.seller_profiles
          (user_id, business_name, phone, location, verification_status, is_active)
        VALUES
          (p_user_id, 'New seller', v_phone, v_location, 'pending', true)
        ON CONFLICT (user_id) DO UPDATE
          SET is_active = true,
              phone = COALESCE(EXCLUDED.phone, public.seller_profiles.phone),
              location = COALESCE(NULLIF(public.seller_profiles.location, ''), EXCLUDED.location),
              updated_at = now();
      ELSE
        INSERT INTO public.supplier_profiles
          (user_id, business_name, phone, location, is_verified, is_active)
        VALUES
          (p_user_id, 'New supplier', v_phone, v_location, false, true)
        ON CONFLICT (user_id) DO UPDATE
          SET is_active = true,
              phone = COALESCE(EXCLUDED.phone, public.supplier_profiles.phone),
              location = COALESCE(NULLIF(public.supplier_profiles.location, ''), EXCLUDED.location),
              updated_at = now();
      END IF;

      IF pg_catalog.to_regprocedure('public.sync_public_profile_business_fields(uuid)') IS NOT NULL THEN
        EXECUTE 'SELECT public.sync_public_profile_business_fields($1)' USING p_user_id;
      END IF;
    END IF;
  ELSE
    UPDATE public.user_roles
    SET is_active = false, assigned_by = auth.uid()
    WHERE user_id = p_user_id AND role_id = p_role_id;

    -- Revoke workspace/public activity without deleting business history,
    -- stores, products, orders, payouts or audit records.
    IF p_role_id = 'seller' THEN
      UPDATE public.seller_profiles
      SET is_active = false, updated_at = now()
      WHERE user_id = p_user_id;
      IF pg_catalog.to_regprocedure('public.sync_public_profile_business_fields(uuid)') IS NOT NULL THEN
        EXECUTE 'SELECT public.sync_public_profile_business_fields($1)' USING p_user_id;
      END IF;
    ELSIF p_role_id = 'supplier' THEN
      UPDATE public.supplier_profiles
      SET is_active = false, updated_at = now()
      WHERE user_id = p_user_id;
      IF pg_catalog.to_regprocedure('public.sync_public_profile_business_fields(uuid)') IS NOT NULL THEN
        EXECUTE 'SELECT public.sync_public_profile_business_fields($1)' USING p_user_id;
      END IF;
    END IF;
  END IF;

  PERFORM public.admin_write_log(
    CASE WHEN p_enabled THEN 'ROLE_GRANTED' ELSE 'ROLE_REVOKED' END,
    p_user_id,
    jsonb_build_object('role_id', p_role_id, 'enabled', p_enabled)
  );
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_set_user_role(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text, boolean) TO authenticated;

COMMIT;
