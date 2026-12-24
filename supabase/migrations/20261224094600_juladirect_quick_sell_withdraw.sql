BEGIN;

DO $migration$
DECLARE
  v_definition text;
  v_start integer;
  v_marker text := '  IF TG_OP = ''UPDATE'' AND NEW.is_quick_sell IS DISTINCT FROM OLD.is_quick_sell THEN';
  v_withdraw_branch text := $branch$
  IF TG_OP = 'UPDATE'
     AND pg_catalog.current_setting('app.juladirect_quick_sell', true) = 'withdraw' THEN
    IF auth.uid() IS NULL
       OR OLD.seller_id IS DISTINCT FROM auth.uid()
       OR OLD.is_quick_sell IS DISTINCT FROM TRUE
       OR OLD.status NOT IN ('pending_review','approved','suspended')
       OR OLD.stock <= 0
       OR NEW.status IS DISTINCT FROM 'rejected'
       OR NEW.stock IS DISTINCT FROM 0
       OR NEW.rejection_reason IS DISTINCT FROM 'Withdrawn by listing owner'
       OR (pg_catalog.to_jsonb(NEW) - ARRAY['status','stock','rejection_reason','updated_at']::text[])
          IS DISTINCT FROM
          (pg_catalog.to_jsonb(OLD) - ARRAY['status','stock','rejection_reason','updated_at']::text[]) THEN
      RAISE EXCEPTION 'Invalid Quick Sell withdrawal operation';
    END IF;
    RETURN NEW;
  END IF;

$branch$;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef('public.guard_product_write()'::regprocedure);
  v_start := pg_catalog.strpos(v_definition, v_marker);
  IF v_start = 0 THEN
    RAISE EXCEPTION 'Expected Quick Sell update marker was not found; refusing withdrawal cutover';
  END IF;
  IF pg_catalog.strpos(v_definition, 'app.juladirect_quick_sell') = 0 THEN
    RAISE EXCEPTION 'Quick Sell submit guard is missing; refusing withdrawal cutover';
  END IF;
  IF pg_catalog.strpos(v_definition, 'current_setting(''app.juladirect_quick_sell'', true) = ''withdraw''') <> 0 THEN
    RAISE EXCEPTION 'Quick Sell withdrawal trigger branch already exists; refusing duplicate cutover';
  END IF;
  v_definition :=
    pg_catalog.substr(v_definition, 1, v_start - 1) ||
    v_withdraw_branch ||
    pg_catalog.substr(v_definition, v_start);
  EXECUTE v_definition;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.juladirect_withdraw_quick_sell_listing(p_product_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_listing public.products%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in before withdrawing a listing';
  END IF;
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_LISTING: Select a Quick Sell listing to withdraw';
  END IF;

  SELECT *
    INTO v_listing
  FROM public.products AS p
  WHERE p.id = p_product_id
    AND p.seller_id = v_user_id
    AND p.is_quick_sell IS TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LISTING_NOT_FOUND: This Quick Sell listing could not be found';
  END IF;
  IF v_listing.status NOT IN ('pending_review','approved','suspended') OR v_listing.stock <= 0 THEN
    RAISE EXCEPTION 'LISTING_NOT_ACTIVE: This Quick Sell listing is no longer active';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.order_items AS oi
    WHERE oi.product_id = v_listing.id
  ) THEN
    RAISE EXCEPTION 'LISTING_HAS_ORDER_HISTORY: This item has order history. Contact JulaDirect support before removing it.';
  END IF;

  PERFORM pg_catalog.set_config('app.juladirect_quick_sell', 'withdraw', true);

  UPDATE public.products AS p
  SET status = 'rejected',
      stock = 0,
      rejection_reason = 'Withdrawn by listing owner',
      updated_at = pg_catalog.now()
  WHERE p.id = v_listing.id
    AND p.seller_id = v_user_id
    AND p.is_quick_sell IS TRUE;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_listing.id,
    'status', 'rejected',
    'withdrawn', TRUE
  );
END;
$function$;

ALTER FUNCTION public.juladirect_withdraw_quick_sell_listing(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.juladirect_withdraw_quick_sell_listing(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_withdraw_quick_sell_listing(uuid) TO authenticated;

COMMIT;