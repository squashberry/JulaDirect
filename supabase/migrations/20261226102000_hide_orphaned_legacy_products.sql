-- Orphaned legacy rows with no seller owner are not public marketplace listings.
ALTER POLICY "Approved products are viewable by everyone"
ON public.products
USING (
  (
    status = 'approved'::character varying
    AND seller_id IS NOT NULL
    AND public.juladirect_public_seller_active(seller_id, is_quick_sell)
  )
  OR seller_id = (SELECT auth.uid())
  OR public.has_permission((SELECT auth.uid()), 'products.review'::character varying)
  OR public.has_role((SELECT auth.uid()), 'marketplace_worker'::character varying)
  OR public.is_juladirect_admin()
);