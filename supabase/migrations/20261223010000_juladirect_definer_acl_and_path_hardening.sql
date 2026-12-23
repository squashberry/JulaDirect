-- Pin remaining SECURITY DEFINER routines to an empty search_path and
-- remove unnecessary anonymous EXECUTE grants from trigger/internal RPC helpers.
BEGIN;

-- All application relations and helper calls in these bodies are schema-qualified.
ALTER FUNCTION public.admin_account_action(uuid, character varying, text, timestamp with time zone) SET search_path TO '';
ALTER FUNCTION public.admin_affiliate_overview() SET search_path TO '';
ALTER FUNCTION public.admin_approve_affiliate_payout(uuid, text) SET search_path TO '';
ALTER FUNCTION public.admin_get_affiliate_detail(uuid) SET search_path TO '';
ALTER FUNCTION public.admin_list_affiliate_clicks(uuid, integer) SET search_path TO '';
ALTER FUNCTION public.admin_list_affiliate_conversions(character varying, integer) SET search_path TO '';
ALTER FUNCTION public.admin_list_affiliate_payouts(character varying, integer) SET search_path TO '';
ALTER FUNCTION public.admin_list_affiliates(text, text, integer, integer) SET search_path TO '';
ALTER FUNCTION public.admin_reject_affiliate_payout(uuid, text) SET search_path TO '';
ALTER FUNCTION public.admin_reject_commission(uuid, text) SET search_path TO '';
ALTER FUNCTION public.admin_set_affiliate_status(uuid, character varying) SET search_path TO '';
ALTER FUNCTION public.admin_update_affiliate_settings(boolean, numeric, numeric, integer) SET search_path TO '';
ALTER FUNCTION public.create_affiliate_link(uuid) SET search_path TO '';
ALTER FUNCTION public.create_seller_promotion(character varying, text, character varying, numeric, numeric, timestamp with time zone, timestamp with time zone) SET search_path TO '';
ALTER FUNCTION public.food_enabled() SET search_path TO '';
ALTER FUNCTION public.generate_affiliate_code() SET search_path TO '';
ALTER FUNCTION public.mark_conversation_read(uuid) SET search_path TO '';
ALTER FUNCTION public.notify_message_recipient() SET search_path TO '';
ALTER FUNCTION public.place_food_order(uuid, jsonb, text, text, text, text, text) SET search_path TO '';
ALTER FUNCTION public.restaurants_guard() SET search_path TO '';
ALTER FUNCTION public.start_product_conversation(uuid) SET search_path TO '';
ALTER FUNCTION public.validate_coupon(character varying, numeric) SET search_path TO '';
ALTER FUNCTION public.validate_supplier_product() SET search_path TO '';

-- These six SECURITY DEFINER functions are trigger entrypoints, not RPCs.
-- Existing triggers retain their function OID and continue to execute.
REVOKE ALL ON FUNCTION public.affiliate_new_profile_state() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.affiliate_reverse_on_order_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.food_orders_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gift_notify_recipient() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gift_physical_card_created() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restaurants_guard() FROM PUBLIC, anon, authenticated;

-- Gift authorization helpers are used by authenticated-only RLS policies.
REVOKE ALL ON FUNCTION public.gift_can_staff(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gift_is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gift_is_owner_of_restaurant(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gift_owns_card(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gift_can_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gift_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.gift_is_owner_of_restaurant(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gift_owns_card(uuid) TO authenticated;

-- This RPC explicitly rejects auth.uid() IS NULL; anonymous execution is
-- unnecessary and the supported browser flow is authenticated.
REVOKE ALL ON FUNCTION public.place_food_order(uuid, jsonb, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_food_order(uuid, jsonb, text, text, text, text, text) TO authenticated;

-- Keep the compatibility shim available to signed-in legacy callers only.
REVOKE ALL ON FUNCTION public.is_gambasket_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_gambasket_admin() TO authenticated;

DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.prosecdef
      AND p.proconfig @> ARRAY['search_path=public']
  ) THEN
    RAISE EXCEPTION 'A SECURITY DEFINER routine still has search_path=public';
  END IF;

  IF pg_catalog.has_function_privilege('anon','public.gift_can_staff(uuid)'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.gift_is_admin()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.gift_is_owner_of_restaurant(uuid)'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.gift_owns_card(uuid)'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.place_food_order(uuid,jsonb,text,text,text,text,text)'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.is_gambasket_admin()'::regprocedure,'EXECUTE') THEN
    RAISE EXCEPTION 'An anonymous EXECUTE grant remains on a restricted RPC helper';
  END IF;

  IF NOT pg_catalog.has_function_privilege('authenticated','public.gift_can_staff(uuid)'::regprocedure,'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('authenticated','public.place_food_order(uuid,jsonb,text,text,text,text,text)'::regprocedure,'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated execution was removed from a required application RPC helper';
  END IF;

  IF pg_catalog.has_function_privilege('anon','public.affiliate_new_profile_state()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.affiliate_reverse_on_order_change()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.food_orders_guard()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.gift_notify_recipient()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.gift_physical_card_created()'::regprocedure,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.restaurants_guard()'::regprocedure,'EXECUTE') THEN
    RAISE EXCEPTION 'A trigger-only function remains directly executable by anon';
  END IF;
END;
$verify$;

COMMIT;
