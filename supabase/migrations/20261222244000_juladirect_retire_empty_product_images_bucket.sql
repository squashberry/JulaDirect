-- Remove legacy product-images policies after product uploads moved to the
-- authenticated JulaDirect R2 media service. The empty bucket itself must be
-- deleted separately through the Supabase Storage API (direct SQL deletion is blocked).
-- Abort if any objects remain; this migration must never delete user files.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM storage.objects
    WHERE bucket_id = 'product-images'
  ) THEN
    RAISE EXCEPTION 'Cannot retire product-images: storage objects still exist';
  END IF;
END;
$$;

DROP POLICY IF EXISTS "gambasket_product_images_owner_delete" ON storage.objects;
DROP POLICY IF EXISTS "gambasket_product_images_owner_insert" ON storage.objects;
DROP POLICY IF EXISTS "gambasket_product_images_owner_update" ON storage.objects;
DROP POLICY IF EXISTS "gambasket_product_images_public_read" ON storage.objects;

COMMIT;
