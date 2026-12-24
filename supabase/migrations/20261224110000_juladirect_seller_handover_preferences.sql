-- Persist the seller's handover method independently from the buyer's receiving choice.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS seller_handover_method text NOT NULL DEFAULT 'seller_direct',
  ADD COLUMN IF NOT EXISTS seller_handover_station_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_seller_handover_method_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_seller_handover_method_check
      CHECK (
        (seller_handover_method = 'seller_direct' AND seller_handover_station_id IS NULL)
        OR
        (seller_handover_method = 'station_dropoff')
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_seller_handover_station_fk'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_seller_handover_station_fk
      FOREIGN KEY (seller_handover_station_id)
      REFERENCES public.pickup_stations(id)
      ON DELETE SET NULL;
  END IF;
END $$;

COMMENT ON COLUMN public.products.seller_handover_method IS
  'Seller-side handover preference; independent of the buyer-selected receiving method.';
COMMENT ON COLUMN public.products.seller_handover_station_id IS
  'Seller-to-JulaDirect drop-off station. Not the buyer collection station unless buyer independently chooses the same station.';

COMMIT;
