-- Additive delivery quote foundation. Configure route costs before enabling checkout.
CREATE TABLE public.juladirect_delivery_route_prices (
  route text PRIMARY KEY CHECK (route IN ('seller_to_buyer_station','seller_to_home','same_station','station_transfer','station_to_home')),
  route_cost numeric(12,2) CHECK (route_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.juladirect_delivery_route_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.juladirect_delivery_route_prices FROM PUBLIC, anon, authenticated;
INSERT INTO public.juladirect_delivery_route_prices(route) VALUES
 ('seller_to_buyer_station'),('seller_to_home'),('same_station'),('station_transfer'),('station_to_home');
CREATE FUNCTION public.juladirect_quote_delivery(p_product_ids uuid[], p_receiving text, p_buyer_station uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_count integer; v_seller uuid; v_method text; v_station uuid; v_payer text;
 v_route text; v_cost numeric; v_comp numeric := 0; v_station_fee numeric := 0;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
 IF p_product_ids IS NULL OR cardinality(p_product_ids)=0 OR p_receiving IS NULL OR p_receiving NOT IN ('home','station') THEN RAISE EXCEPTION 'INVALID_ROUTE'; END IF;
 IF p_receiving='station' AND NOT EXISTS (SELECT 1 FROM public.pickup_stations WHERE id=p_buyer_station AND is_active) THEN RAISE EXCEPTION 'BUYER_STATION_UNAVAILABLE'; END IF;
 IF p_receiving='home' AND p_buyer_station IS NOT NULL THEN RAISE EXCEPTION 'UNEXPECTED_STATION'; END IF;
 SELECT count(*) INTO v_count FROM public.products WHERE id=ANY(p_product_ids) AND status='approved';
 IF v_count<>cardinality(p_product_ids) THEN RAISE EXCEPTION 'INVALID_PRODUCTS'; END IF;
 SELECT seller_id,seller_handover_method,seller_handover_station_id,delivery_payment_responsibility
 INTO v_seller,v_method,v_station,v_payer FROM public.products WHERE id=p_product_ids[1];
 IF v_seller IS NULL OR EXISTS (SELECT 1 FROM public.products WHERE id=ANY(p_product_ids) AND
   (seller_id IS DISTINCT FROM v_seller OR seller_handover_method IS DISTINCT FROM v_method OR seller_handover_station_id IS DISTINCT FROM v_station OR delivery_payment_responsibility IS DISTINCT FROM v_payer)) THEN RAISE EXCEPTION 'INCOMPATIBLE_CART'; END IF;
 IF v_method='seller_direct' THEN
   v_route:=CASE WHEN p_receiving='station' THEN 'seller_to_buyer_station' ELSE 'seller_to_home' END;
 ELSIF v_method='station_dropoff' THEN
   IF NOT EXISTS (SELECT 1 FROM public.pickup_stations WHERE id=v_station AND is_active) THEN RAISE EXCEPTION 'SELLER_STATION_UNAVAILABLE'; END IF;
   v_route:=CASE WHEN p_receiving='home' THEN 'station_to_home' WHEN v_station=p_buyer_station THEN 'same_station' ELSE 'station_transfer' END;
 ELSE RAISE EXCEPTION 'INVALID_HANDOVER'; END IF;
 SELECT route_cost INTO v_cost FROM public.juladirect_delivery_route_prices WHERE route=v_route;
 IF v_cost IS NULL THEN RAISE EXCEPTION 'DELIVERY_PRICE_NOT_CONFIGURED'; END IF;
 IF v_route='seller_to_buyer_station' THEN
   v_station_fee:=50; v_cost:=greatest(v_cost,50); v_comp:=v_cost-50;
 ELSIF v_route='seller_to_home' THEN v_comp:=v_cost;
 END IF;
 RETURN jsonb_build_object('route',v_route,'payer',v_payer,'route_cost',v_cost,
   'buyer_delivery_fee',CASE WHEN v_payer='buyer' THEN v_cost ELSE 0 END,
   'seller_delivery_deduction',CASE WHEN v_payer='seller' THEN v_cost ELSE 0 END,
   'seller_delivery_compensation',v_comp,'station_fee',v_station_fee);
END; $$;
REVOKE ALL ON FUNCTION public.juladirect_quote_delivery(uuid[],text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.juladirect_quote_delivery(uuid[],text,uuid) TO authenticated;
