-- Apply the verified/active seller requirement to product gallery writes as
-- well as the primary product row. Public gallery reads remain unchanged.
BEGIN;

ALTER POLICY product_images_owner_insert
ON public.product_images
WITH CHECK (
  (
    EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id = product_images.product_id
        AND (
          (p.seller_id = (SELECT auth.uid())
           AND public.juladirect_is_approved_business_user())
          OR public.is_juladirect_admin()
        )
    )
  )
  AND image_url ~ '^https?://'
);

ALTER POLICY product_images_owner_update
ON public.product_images
USING (
  EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = product_images.product_id
      AND (
        (p.seller_id = (SELECT auth.uid())
         AND public.juladirect_is_approved_business_user())
        OR public.is_juladirect_admin()
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = product_images.product_id
      AND (
        (p.seller_id = (SELECT auth.uid())
         AND public.juladirect_is_approved_business_user())
        OR public.is_juladirect_admin()
      )
  )
  AND image_url ~ '^https?://'
);

ALTER POLICY product_images_owner_delete
ON public.product_images
USING (
  EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = product_images.product_id
      AND (
        (p.seller_id = (SELECT auth.uid())
         AND public.juladirect_is_approved_business_user())
        OR public.is_juladirect_admin()
      )
  )
);

COMMIT;
