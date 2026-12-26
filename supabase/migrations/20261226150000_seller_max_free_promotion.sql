-- JulaDirect seller Max promotion entitlement
INSERT INTO public.seller_plans (plan_key,name,monthly_fee,commission_rate,active_listing_limit,description,is_active)
VALUES ('max','Max',0,0,1000,'Highest seller tier. Automatically included at no cost while the free seller promotion is active.',true)
ON CONFLICT (plan_key) DO UPDATE SET name=EXCLUDED.name,monthly_fee=EXCLUDED.monthly_fee,commission_rate=EXCLUDED.commission_rate,active_listing_limit=EXCLUDED.active_listing_limit,description=EXCLUDED.description,is_active=true,updated_at=now();

CREATE OR REPLACE FUNCTION public.get_my_seller_entitlement()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_user uuid:=auth.uid(); v_free boolean:=false; v_plan public.seller_plans%ROWTYPE; v_plan_key text;
BEGIN
 IF v_user IS NULL OR NOT (public.has_role(v_user,'seller'::character varying) OR public.is_juladirect_admin()) THEN RAISE EXCEPTION 'Seller access required'; END IF;
 SELECT COALESCE((s.value->>'free_seller_promotion')::boolean,false) INTO v_free FROM public.admin_settings s WHERE s.key='platform';
 v_plan_key:=CASE WHEN v_free THEN 'max' ELSE 'starter' END;
 SELECT * INTO v_plan FROM public.seller_plans WHERE plan_key=v_plan_key AND is_active=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'Seller plan configuration is unavailable'; END IF;
 RETURN jsonb_build_object('free_promotion',v_free,'plan_key',v_plan.plan_key,'name',v_plan.name,'monthly_fee',CASE WHEN v_free THEN 0 ELSE v_plan.monthly_fee END,'commission_rate',CASE WHEN v_free THEN 0 ELSE v_plan.commission_rate END,'active_listing_limit',v_plan.active_listing_limit,'description',v_plan.description,'payment_required',NOT v_free);
END; $function$;
REVOKE ALL ON FUNCTION public.get_my_seller_entitlement() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_seller_entitlement() TO authenticated;