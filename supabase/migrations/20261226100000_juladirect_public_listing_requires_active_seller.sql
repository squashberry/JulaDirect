-- Hide public listings and stores belonging to inactive or unverified business sellers.
-- Active Quick Sell listings remain public; supplier listings require an active, verified supplier profile.
CREATE OR REPLACE FUNCTION public.juladirect_public_seller_active(
  p_seller_id uuid,
  p_is_quick_sell boolean DEFAULT false
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.seller_profiles sp WHERE sp.user_id = p_seller_id)
    THEN EXISTS (
      SELECT 1 FROM public.seller_profiles sp
      WHERE sp.user_id = p_seller_id
        AND sp.is_active IS TRUE
        AND (p_is_quick_sell IS TRUE OR sp.verification_status = 'verified')
    )
    WHEN EXISTS (SELECT 1 FROM public.supplier_profiles sup WHERE sup.user_id = p_seller_id)
    THEN EXISTS (
      SELECT 1 FROM public.supplier_profiles sup
      WHERE sup.user_id = p_seller_id
        AND sup.is_active IS TRUE
        AND sup.is_verified IS TRUE
    )
    ELSE TRUE
  END;
$function$;

REVOKE ALL ON FUNCTION public.juladirect_public_seller_active(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.juladirect_public_seller_active(uuid, boolean) TO anon, authenticated;

ALTER POLICY "Approved products are viewable by everyone"
ON public.products
USING (
  (
    status = 'approved'::character varying
    AND public.juladirect_public_seller_active(seller_id, is_quick_sell)
  )
  OR seller_id = (SELECT auth.uid())
  OR public.has_permission((SELECT auth.uid()), 'products.review'::character varying)
  OR public.has_role((SELECT auth.uid()), 'marketplace_worker'::character varying)
  OR public.is_juladirect_admin()
);

ALTER POLICY "stores_public_read_active"
ON public.stores
USING (
  (is_active IS TRUE AND public.juladirect_public_seller_active(seller_id, FALSE))
  OR seller_id = (SELECT auth.uid())
  OR public.is_juladirect_admin()
);
