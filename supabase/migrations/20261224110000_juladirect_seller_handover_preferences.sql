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
        (seller_handover_method = 'station_dropoff' AND seller_handover_station_id IS NOT NULL)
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

CREATE OR REPLACE FUNCTION public.juladirect_validate_seller_handover_station()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $
BEGIN
  IF NEW.seller_handover_method = 'station_dropoff' THEN
    IF NEW.seller_handover_station_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.pickup_stations s
      WHERE s.id = NEW.seller_handover_station_id AND s.is_active IS TRUE
    ) THEN
      RAISE EXCEPTION 'Choose an active JulaDirect handover station';
    END IF;
  ELSIF NEW.seller_handover_method = 'seller_direct' THEN
    NEW.seller_handover_station_id := NULL;
  ELSE
    RAISE EXCEPTION 'Invalid seller handover method';
  END IF;
  RETURN NEW;
END;
$;

DROP TRIGGER IF EXISTS products_validate_seller_handover_station ON public.products;
CREATE TRIGGER products_validate_seller_handover_station
BEFORE INSERT OR UPDATE OF seller_handover_method, seller_handover_station_id
ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.juladirect_validate_seller_handover_station();

REVOKE ALL ON FUNCTION public.juladirect_validate_seller_handover_station()
FROM PUBLIC, anon, authenticated;

COMMENT ON COLUMN public.products.seller_handover_method IS
  'Seller-side handover preference; independent of the buyer-selected receiving method.';
COMMENT ON COLUMN public.products.seller_handover_station_id IS
  'Seller-to-JulaDirect drop-off station. Not the buyer collection station unless buyer independently chooses the same station.';

COMMIT;
