BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_quick_sell boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.products.is_quick_sell IS
  'True only for a single personal-item listing submitted through juladirect_submit_quick_sell_listing.';

CREATE UNIQUE INDEX IF NOT EXISTS products_one_active_quick_sell_per_user_idx
  ON public.products (seller_id)
  WHERE is_quick_sell IS TRUE
    AND status IN ('pending_review', 'approved', 'suspended')
    AND stock > 0;

DO $migration$
DECLARE
  v_definition text;
  v_start integer;
  v_end integer;
  v_admin_marker text := $marker$  IF v_admin THEN RETURN NEW; END IF;$marker$;
  v_admin_replacement text := $replacement$  IF v_admin THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' AND NEW.is_quick_sell IS DISTINCT FROM OLD.is_quick_sell THEN
    RAISE EXCEPTION 'The Quick Sell marker is managed only by the trusted listing workflow';
  END IF;$replacement$;
  v_insert_new text := $new$
  IF TG_OP='INSERT' THEN
    IF pg_catalog.current_setting('app.juladirect_quick_sell', true) = 'on' THEN
      IF auth.uid() IS NULL
         OR NEW.seller_id IS DISTINCT FROM auth.uid()
         OR NEW.is_quick_sell IS DISTINCT FROM TRUE
         OR NEW.status IS DISTINCT FROM 'pending_review'
         OR NEW.stock IS DISTINCT FROM 1
         OR NEW.currency IS DISTINCT FROM 'GMD'
         OR NEW.listing_type IS DISTINCT FROM 'retail'
         OR NEW.fulfillment_type IS DISTINCT FROM 'seller_stock'
         OR NEW.min_order_quantity IS DISTINCT FROM 1
         OR NEW.minimum_order_quantity IS DISTINCT FROM 1
         OR NEW.wholesale_enabled IS DISTINCT FROM FALSE
         OR NEW.wholesale_price IS NOT NULL
         OR NEW.wholesale_currency IS NOT NULL
         OR NEW.supplier_id IS NOT NULL
         OR NEW.is_featured IS DISTINCT FROM FALSE
         OR NEW.featured_until IS NOT NULL
         OR NEW.promotion_id IS NOT NULL
         OR NEW.searchable IS DISTINCT FROM TRUE
         OR NEW.delivery_available IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Invalid Quick Sell listing payload';
      END IF;
      NEW.status := 'pending_review';
      NEW.rejection_reason := NULL;
      NEW.is_featured := FALSE;
      NEW.featured_until := NULL;
      NEW.views_count := 0;
      NEW.sales_count := 0;
      NEW.verification_status := 'unverified';
      RETURN NEW;
    END IF;

    IF auth.uid() IS NULL
       OR NEW.seller_id IS DISTINCT FROM auth.uid()
       OR NOT public.juladirect_is_approved_business_user()
       OR NEW.is_quick_sell IS TRUE THEN
      RAISE EXCEPTION 'A verified and active seller or supplier must use the seller listing workflow';
    END IF;
    NEW.is_quick_sell := FALSE;
    NEW.status := 'pending_review';
    NEW.rejection_reason := NULL;
    NEW.is_featured := FALSE;
    NEW.featured_until := NULL;
    NEW.views_count := 0;
    NEW.sales_count := 0;
    NEW.verification_status := 'unverified';
    RETURN NEW;
  END IF;
$new$;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef('public.guard_product_write()'::regprocedure);
  v_start := pg_catalog.strpos(v_definition, '  IF TG_OP=''INSERT'' THEN');
  v_end := pg_catalog.strpos(v_definition, '  IF current_setting(''app.juladirect_internal'',true)=''on''');

  IF v_start = 0 OR v_end = 0 OR v_end <= v_start THEN
    RAISE EXCEPTION 'Expected product INSERT guard boundaries were not found; refusing Quick Sell trigger cutover';
  END IF;
  IF pg_catalog.strpos(v_definition, v_admin_marker) = 0 THEN
    RAISE EXCEPTION 'Expected product admin guard was not found; refusing Quick Sell update guard cutover';
  END IF;

  v_definition :=
    pg_catalog.substr(v_definition, 1, v_start - 1) ||
    v_insert_new ||
    pg_catalog.substr(v_definition, v_end);

  IF pg_catalog.strpos(v_definition, v_admin_replacement) <> 0 THEN
    RAISE EXCEPTION 'Quick Sell update guard already appears in product trigger; refusing duplicate cutover';
  END IF;

  v_definition := pg_catalog.replace(v_definition, v_admin_marker, v_admin_replacement);
  EXECUTE v_definition;
END;
$migration$;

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
      'title','description','price','category_id','condition','location','attributes','image_urls'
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
    searchable, verification_status, attributes, delivery_available, is_quick_sell
  ) VALUES (
    v_user_id, v_title, v_description, v_price, 'GMD', v_category, v_condition,
    1, v_location, v_main_image, 'pending_review', 'retail', 'seller_stock',
    1, 1, FALSE, NULL, NULL, NULL, FALSE, NULL, NULL,
    TRUE, 'unverified', v_attributes, TRUE, TRUE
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