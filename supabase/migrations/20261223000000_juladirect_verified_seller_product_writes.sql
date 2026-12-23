-- Require verified, active seller/supplier profiles for every direct product write.
-- This closes the gap where an active role alone could insert or edit a listing.
BEGIN;

CREATE OR REPLACE FUNCTION public.juladirect_is_approved_business_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
     AND (
       EXISTS (
         SELECT 1
         FROM public.user_roles ur
         JOIN public.seller_profiles sp ON sp.user_id = ur.user_id
         WHERE ur.user_id = (SELECT auth.uid())
           AND ur.role_id = 'seller'
           AND COALESCE(ur.is_active, true) = true
           AND sp.verification_status = 'verified'
           AND sp.is_active IS TRUE
       )
       OR EXISTS (
         SELECT 1
         FROM public.user_roles ur
         JOIN public.supplier_profiles sup ON sup.user_id = ur.user_id
         WHERE ur.user_id = (SELECT auth.uid())
           AND ur.role_id = 'supplier'
           AND COALESCE(ur.is_active, true) = true
           AND sup.is_verified IS TRUE
           AND sup.is_active IS TRUE
       )
     );
$function$;

REVOKE ALL ON FUNCTION public.juladirect_is_approved_business_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.juladirect_is_approved_business_user() TO authenticated;

-- Keep the existing product guard's status, moderation, stock and ownership rules.
-- Replace only the two role-only checks (INSERT and seller-owned UPDATE).
DO $migration$
DECLARE
  v_definition text;
  v_insert_old text := $legacy$
       OR NOT (public.has_role(auth.uid(),'seller'::character varying)
               OR public.has_role(auth.uid(),'supplier'::character varying)) THEN$legacy$;
  v_insert_new text := '       OR NOT public.juladirect_is_approved_business_user() THEN';
  v_update_old text := $legacy$
  IF NOT (public.has_role(auth.uid(),'seller'::character varying)
          OR public.has_role(auth.uid(),'supplier'::character varying)) THEN
    RAISE EXCEPTION 'Seller or supplier role required';
  END IF;$legacy$;
  v_update_new text := $modern$
  IF NOT public.juladirect_is_approved_business_user() THEN
    RAISE EXCEPTION 'A verified and active seller or supplier profile is required';
  END IF;$modern$;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef('public.guard_product_write()'::regprocedure);

  IF pg_catalog.strpos(v_definition, v_insert_old) = 0 THEN
    RAISE EXCEPTION 'Expected INSERT role-only check was not found in guard_product_write(); refusing partial cutover';
  END IF;
  IF pg_catalog.strpos(v_definition, v_update_old) = 0 THEN
    RAISE EXCEPTION 'Expected UPDATE role-only check was not found in guard_product_write(); refusing partial cutover';
  END IF;

  v_definition := pg_catalog.replace(v_definition, v_insert_old, v_insert_new);
  v_definition := pg_catalog.replace(v_definition, v_update_old, v_update_new);
  EXECUTE v_definition;
END;
$migration$;

-- The helper includes both the active role and verified/active profile checks.
ALTER POLICY "Sellers can create products"
ON public.products
WITH CHECK (
  seller_id = (SELECT auth.uid())
  AND public.juladirect_is_approved_business_user()
);

-- Keep moderator and administrator update rights unchanged, but require an
-- approved profile for the seller-owned branch of the update policy.
ALTER POLICY "Sellers can update own products"
ON public.products
USING (
  (
    seller_id = (SELECT auth.uid())
    AND public.juladirect_is_approved_business_user()
  )
  OR public.has_permission((SELECT auth.uid()), 'products.review'::character varying)
  OR public.has_role((SELECT auth.uid()), 'marketplace_worker'::character varying)
  OR public.is_juladirect_admin()
)
WITH CHECK (
  (
    seller_id = (SELECT auth.uid())
    AND public.juladirect_is_approved_business_user()
  )
  OR public.has_permission((SELECT auth.uid()), 'products.review'::character varying)
  OR public.has_role((SELECT auth.uid()), 'marketplace_worker'::character varying)
  OR public.is_juladirect_admin()
);

-- The gift ledger guard only raises an exception and does not need a writable
-- search_path. Pin it to the same empty path used by other hardened routines.
ALTER FUNCTION public.gift_block_mutation() SET search_path TO '';

COMMIT;
