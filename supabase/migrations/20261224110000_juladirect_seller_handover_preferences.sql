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
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.juladirect_validate_seller_handover_station()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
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
$$;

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

CREATE OR REPLACE FUNCTION public.juladirect_submit_quick_sell_listing(p_listing jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile_active boolean;
  v_profile_banned boolean;
  v_title text;
  v_description text;
  v_location text;
  v_category text;
  v_condition text;
  v_price numeric;
  v_attributes jsonb;
  v_images jsonb;
  v_image_url text;
  v_main_image text;
  v_product_id uuid;
  v_image_count integer;
  v_handover_method text;
  v_handover_station_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in before submitting a Quick Sell listing';
  END IF;
  IF p_listing IS NULL OR pg_catalog.jsonb_typeof(p_listing) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'INVALID_LISTING: Listing details are required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_listing) AS supplied(key)
    WHERE supplied.key NOT IN (
      'title','description','price','category_id','condition','location','attributes','image_urls','seller_handover_method','seller_handover_station_id'
    )
  ) THEN
    RAISE EXCEPTION 'INVALID_LISTING: The listing contains unsupported fields';
  END IF;

  SELECT p.is_active, p.is_banned
    INTO v_profile_active, v_profile_banned
  FROM public.profiles AS p
  WHERE p.id = v_user_id;
  IF NOT FOUND OR v_profile_active IS DISTINCT FROM TRUE OR v_profile_banned IS TRUE THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_ELIGIBLE: Your JulaDirect account cannot submit listings';
  END IF;

  v_title := pg_catalog.btrim(COALESCE(p_listing->>'title',''));
  v_description := pg_catalog.btrim(COALESCE(p_listing->>'description',''));
  v_location := pg_catalog.btrim(COALESCE(p_listing->>'location',''));
  v_category := pg_catalog.btrim(COALESCE(p_listing->>'category_id',''));
  v_condition := pg_catalog.btrim(COALESCE(p_listing->>'condition',''));
  v_handover_method := COALESCE(NULLIF(pg_catalog.btrim(p_listing->>'seller_handover_method'), ''), 'seller_direct');
  BEGIN
    v_handover_station_id := NULLIF(p_listing->>'seller_handover_station_id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'INVALID_HANDOVER_STATION: Choose a valid JulaDirect handover station';
  END;
  IF v_handover_method NOT IN ('seller_direct','station_dropoff') THEN
    RAISE EXCEPTION 'INVALID_HANDOVER_METHOD: Choose a valid seller handover method';
  END IF;
  IF v_handover_method = 'station_dropoff' AND NOT EXISTS (
    SELECT 1 FROM public.pickup_stations s
    WHERE s.id = v_handover_station_id AND s.is_active IS TRUE
  ) THEN
    RAISE EXCEPTION 'INVALID_HANDOVER_STATION: Choose an active JulaDirect handover station';
  END IF;
  IF v_handover_method = 'seller_direct' THEN v_handover_station_id := NULL; END IF;

  IF v_title = '' OR pg_catalog.char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'INVALID_TITLE: Item name is required and must be 120 characters or fewer';
  END IF;
  IF pg_catalog.char_length(v_description) < 8 OR pg_catalog.char_length(v_description) > 2000 THEN
    RAISE EXCEPTION 'INVALID_DESCRIPTION: Add a useful description of up to 2,000 characters';
  END IF;
  IF v_location = '' OR pg_catalog.char_length(v_location) > 120 THEN
    RAISE EXCEPTION 'INVALID_LOCATION: Enter a valid item location';
  END IF;
  IF v_condition NOT IN ('New','Like New','Refurbished','Used - Good','Used - Fair') THEN
    RAISE EXCEPTION 'INVALID_CONDITION: Choose a valid item condition';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.categories AS c
    WHERE c.id = v_category AND c.is_active IS TRUE AND c.id <> 'All'
  ) THEN
    RAISE EXCEPTION 'INVALID_CATEGORY: Choose an active JulaDirect category';
  END IF;

  BEGIN
    v_price := (p_listing->>'price')::numeric;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'INVALID_PRICE: Enter a valid price in Gambian dalasi';
  END;
  IF v_price IS NULL OR v_price <= 0 OR v_price > 1000000000 THEN
    RAISE EXCEPTION 'INVALID_PRICE: Price must be greater than zero';
  END IF;

  v_attributes := COALESCE(p_listing->'attributes', '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_attributes) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_object_length(v_attributes) > 16
     OR pg_catalog.octet_length(v_attributes::text) > 4000 THEN
    RAISE EXCEPTION 'INVALID_ATTRIBUTES: Product details exceed the allowed size';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_each(v_attributes) AS item(key, value)
    WHERE item.key !~ '^[a-z][a-z0-9_]{0,39}$'

       OR pg_catalog.jsonb_typeof(item.value) NOT IN ('string','number','boolean')
       OR pg_catalog.char_length(COALESCE(item.value #>> '{}','')) > 120
  ) THEN
    RAISE EXCEPTION 'INVALID_ATTRIBUTES: Product details contain unsupported values';
  END IF;

  v_images := p_listing->'image_urls';
  IF pg_catalog.jsonb_typeof(v_images) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'IMAGES_REQUIRED: Add at least one product photo';
  END IF;
  v_image_count := pg_catalog.jsonb_array_length(v_images);
  IF v_image_count < 1 OR v_image_count > 8 THEN
    RAISE EXCEPTION 'INVALID_IMAGES: Add between one and eight product photos';
  END IF;
  IF (
    SELECT pg_catalog.count(DISTINCT entry.value)
    FROM pg_catalog.jsonb_array_elements_text(v_images) AS entry(value)
  ) <> v_image_count THEN
    RAISE EXCEPTION 'INVALID_IMAGES: Duplicate product photos are not allowed';
  END IF;

  FOR v_image_url IN
    SELECT entry.value
    FROM pg_catalog.jsonb_array_elements_text(v_images) AS entry(value)
  LOOP
    IF v_image_url !~ (
      '^https://(www[.])?juladirect[.]com/api/media/products-' ||
      v_user_id::text ||
      '-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](webp|jpg|png)$'

    ) THEN
      RAISE EXCEPTION 'INVALID_IMAGE_OWNER: Product photos must be uploaded through JulaDirect using your account';
    END IF;
  END LOOP;
  v_main_image := v_images->>0;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));
  IF EXISTS (
    SELECT 1
    FROM public.products AS p
    WHERE p.seller_id = v_user_id
      AND p.is_quick_sell IS TRUE
      AND p.status IN ('pending_review','approved','suspended')
      AND p.stock > 0
  ) THEN
    RAISE EXCEPTION 'ACTIVE_QUICK_SELL_EXISTS: You already have an active Quick Sell listing';
  END IF;

  PERFORM pg_catalog.set_config('app.juladirect_quick_sell', 'on', true);

  INSERT INTO public.products (
    seller_id, title, description, price, currency, category_id, condition,
    stock, location, main_image, status, listing_type, fulfillment_type,
    min_order_quantity, minimum_order_quantity, wholesale_enabled, wholesale_price,
    wholesale_currency, supplier_id, is_featured, featured_until, promotion_id,
    searchable, verification_status, attributes, delivery_available, is_quick_sell,
    seller_handover_method, seller_handover_station_id
  ) VALUES (
    v_user_id, v_title, v_description, v_price, 'GMD', v_category, v_condition,
    1, v_location, v_main_image, 'pending_review', 'retail', 'seller_stock',
    1, 1, FALSE, NULL, NULL, NULL, FALSE, NULL, NULL,
    TRUE, 'unverified', v_attributes, TRUE, TRUE,
    v_handover_method, v_handover_station_id
  )
  RETURNING id INTO v_product_id;

  INSERT INTO public.product_images (product_id, image_url, sort_order)
  SELECT v_product_id, entry.value, (entry.ordinality - 1)::integer
  FROM pg_catalog.jsonb_array_elements_text(v_images) WITH ORDINALITY AS entry(value, ordinality)
  WHERE entry.ordinality > 1;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_product_id,
    'status', 'pending_review',
    'is_quick_sell', TRUE,
    'photo_count', v_image_count
  );
END;
$function$;


ALTER FUNCTION public.juladirect_submit_quick_sell_listing(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.juladirect_submit_quick_sell_listing(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_submit_quick_sell_listing(jsonb) TO authenticated;

COMMIT;
