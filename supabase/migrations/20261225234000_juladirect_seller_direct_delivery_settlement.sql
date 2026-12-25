-- Seller-direct delivery must preserve the chosen payer and settle the handler correctly.
CREATE OR REPLACE FUNCTION public.juladirect_quote_delivery(
  p_product_ids uuid[],
  p_receiving text,
  p_buyer_station uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
  v_seller uuid;
  v_method text;
  v_seller_station uuid;
  v_payer text;
  v_route text;
  v_origin public.juladirect_delivery_localities%ROWTYPE;
  v_destination public.juladirect_delivery_localities%ROWTYPE;
  v_buyer_location public.juladirect_checkout_delivery_locations%ROWTYPE;
  v_buyer_station public.pickup_stations%ROWTYPE;
  v_origin_text text;
  v_distance_meters numeric := 0;
  v_distance_km numeric := 0;
  v_transport numeric := 0;
  v_station_fee numeric := 0;
  v_rounding numeric := 5;
  v_base numeric := 40;
  v_per_km numeric := 20;
  v_minimum numeric := 100;
  v_route_cost numeric := 0;
  v_buyer_fee numeric := 0;
  v_seller_deduction numeric := 0;
  v_seller_compensation numeric := 0;
  v_a double precision;
  v_h double precision;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF p_product_ids IS NULL OR cardinality(p_product_ids)=0
     OR p_receiving IS NULL OR p_receiving NOT IN ('home','station') THEN
    RAISE EXCEPTION 'INVALID_ROUTE';
  END IF;

  IF p_receiving='station' THEN
    SELECT * INTO v_buyer_station
    FROM public.pickup_stations
    WHERE id=p_buyer_station AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_UNAVAILABLE'; END IF;
  ELSIF p_buyer_station IS NOT NULL THEN
    RAISE EXCEPTION 'UNEXPECTED_STATION';
  ELSE
    SELECT * INTO v_buyer_location
    FROM public.juladirect_checkout_delivery_locations
    WHERE user_id=auth.uid() AND expires_at>now();
    IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_LOCATION_REQUIRED'; END IF;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.products
  WHERE id=ANY(p_product_ids) AND status='approved';
  IF v_count<>cardinality(p_product_ids) THEN RAISE EXCEPTION 'INVALID_PRODUCTS'; END IF;

  SELECT seller_id,seller_handover_method,seller_handover_station_id,delivery_payment_responsibility,location
  INTO v_seller,v_method,v_seller_station,v_payer,v_origin_text
  FROM public.products WHERE id=p_product_ids[1];

  IF v_seller IS NULL OR EXISTS (
    SELECT 1 FROM public.products
    WHERE id=ANY(p_product_ids)
      AND (seller_id IS DISTINCT FROM v_seller
        OR seller_handover_method IS DISTINCT FROM v_method
        OR seller_handover_station_id IS DISTINCT FROM v_seller_station
        OR delivery_payment_responsibility IS DISTINCT FROM v_payer)
  ) THEN RAISE EXCEPTION 'INCOMPATIBLE_CART'; END IF;

  IF v_method='seller_direct' THEN
    SELECT * INTO v_origin
    FROM public.juladirect_delivery_localities l
    WHERE lower(trim(split_part(COALESCE(v_origin_text,''),',',1))) IN
      (lower(l.id),lower(l.name))
      OR lower(trim(split_part(COALESCE(v_origin_text,''),',',1)))=ANY(
        ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias))
      );
    IF NOT FOUND THEN RAISE EXCEPTION 'SELLER_ORIGIN_UNSUPPORTED'; END IF;
    IF p_receiving='station' THEN
      SELECT * INTO v_destination
      FROM public.juladirect_delivery_localities l
      WHERE lower(l.name)=lower(trim(v_buyer_station.area))
        OR lower(l.id)=lower(trim(v_buyer_station.area))
        OR lower(trim(v_buyer_station.area))=ANY(ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias)));
      IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_AREA_UNSUPPORTED'; END IF;
      v_route:='seller_to_buyer_station';
    ELSE
      v_route:='seller_to_home';
    END IF;
  ELSIF v_method='station_dropoff' THEN
    SELECT l.* INTO v_origin
    FROM public.pickup_stations s
    JOIN public.juladirect_delivery_localities l
      ON lower(l.name)=lower(trim(s.area))
      OR lower(l.id)=lower(trim(s.area))
    WHERE s.id=v_seller_station AND s.is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'SELLER_STATION_UNSUPPORTED'; END IF;
    IF p_receiving='home' THEN
      v_route:='station_to_home';
    ELSE
      SELECT * INTO v_destination
      FROM public.juladirect_delivery_localities l
      WHERE lower(l.name)=lower(trim(v_buyer_station.area))
        OR lower(l.id)=lower(trim(v_buyer_station.area))
        OR lower(trim(v_buyer_station.area))=ANY(ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias)));
      IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_AREA_UNSUPPORTED'; END IF;
      v_route:=CASE WHEN v_seller_station=p_buyer_station THEN 'same_station' ELSE 'station_transfer' END;
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_HANDOVER';
  END IF;

  SELECT base_fee,per_km_fee,minimum_fee,station_fee,rounding_increment
  INTO v_base,v_per_km,v_minimum,v_station_fee,v_rounding
  FROM public.juladirect_delivery_pricing_rates
  WHERE route=v_route AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_PRICE_NOT_CONFIGURED'; END IF;

  IF v_route<>'same_station' THEN
    IF p_receiving='home' THEN
      v_a:=sin(radians(v_buyer_location.latitude-v_origin.latitude)/2)^2
        + cos(radians(v_origin.latitude))*cos(radians(v_buyer_location.latitude))
        * sin(radians(v_buyer_location.longitude-v_origin.longitude)/2)^2;
    ELSE
      v_a:=sin(radians(v_destination.latitude-v_origin.latitude)/2)^2
        + cos(radians(v_origin.latitude))*cos(radians(v_destination.latitude))
        * sin(radians(v_destination.longitude-v_origin.longitude)/2)^2;
    END IF;
    v_h:=2*6371008.8*asin(sqrt(least(1,greatest(0,v_a))));
    v_distance_meters:=round(v_h*1.25/100)*100;
    v_distance_km:=v_distance_meters/1000;
    v_transport:=ceil(greatest(v_minimum,v_base+(v_distance_km*v_per_km))/v_rounding)*v_rounding;
  END IF;

  IF v_route='same_station' THEN
    v_transport:=0;
    v_station_fee:=0;
  ELSIF v_route='seller_to_buyer_station' THEN
    -- The D50 station-handling fee is separate from the transport leg.
    -- Free delivery means the seller funds transport; buyer-paid transport
    -- is credited to the seller who performs the direct delivery.
    IF v_payer='buyer' THEN
      v_buyer_fee:=v_transport+v_station_fee;
      v_seller_compensation:=v_transport;
    ELSE
      v_buyer_fee:=v_station_fee;
      v_seller_deduction:=v_transport;
    END IF;
  ELSIF v_route='seller_to_home' THEN
    IF v_payer='buyer' THEN
      v_buyer_fee:=v_transport;
      v_seller_compensation:=v_transport;
    ELSE
      v_seller_deduction:=v_transport;
    END IF;
  ELSIF v_payer='buyer' THEN
    v_buyer_fee:=v_transport+v_station_fee;
  ELSE
    v_seller_deduction:=v_transport+v_station_fee;
  END IF;

  v_route_cost:=v_transport+v_station_fee;
  RETURN jsonb_build_object(
    'route',v_route,'payer',v_payer,'route_cost',v_route_cost,
    'distance_meters',v_distance_meters,'distance_km',round(v_distance_km,2),
    'distance_method','locality-reference-points-with-1.25-road-factor',
    'distance_is_estimate',true,
    'buyer_delivery_fee',v_buyer_fee,
    'seller_delivery_deduction',v_seller_deduction,
    'seller_delivery_compensation',v_seller_compensation,
    'station_fee',v_station_fee,
    'pricing',jsonb_build_object('base_fee',v_base,'per_km_fee',v_per_km,
      'minimum_fee',v_minimum,'rounding_increment',v_rounding)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_order(
 p_items jsonb, p_fulfillment_type character varying, p_pickup_station_id uuid,
 p_delivery_address text DEFAULT NULL, p_delivery_region character varying DEFAULT NULL,
 p_delivery_area character varying DEFAULT NULL, p_delivery_phone character varying DEFAULT NULL,
 p_delivery_instructions text DEFAULT NULL, p_payment_method character varying DEFAULT NULL,
 p_coupon_code character varying DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 v_order jsonb; v_fulfillment text := lower(trim(COALESCE(p_fulfillment_type,'')));
 v_method text := NULLIF(trim(p_payment_method),''); v_internal_fulfillment varchar;
 v_seller_id uuid; v_buyer_id uuid := auth.uid(); v_order_id uuid;
 v_station public.pickup_stations%ROWTYPE; v_quote jsonb; v_ids uuid[];
 v_delivery numeric(12,2); v_total numeric(12,2);
 v_route text; v_seller_station uuid; v_handover text;
BEGIN
 IF v_buyer_id IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
 IF v_fulfillment NOT IN ('delivery','pickup_station') THEN RAISE EXCEPTION 'INVALID_FULFILLMENT'; END IF;
 IF v_method IS NULL OR v_method NOT IN ('wave','qmoney','afrimoney') THEN RAISE EXCEPTION 'ONLINE_PAYMENT_REQUIRED'; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'CART_EMPTY'; END IF;
 SELECT array_agg((x->>'product_id')::uuid ORDER BY ord) INTO v_ids
 FROM jsonb_array_elements(p_items) WITH ORDINALITY AS a(x,ord);
 IF v_fulfillment='pickup_station' THEN
   IF p_pickup_station_id IS NULL THEN RAISE EXCEPTION 'PICKUP_STATION_REQUIRED'; END IF;
   SELECT * INTO v_station FROM public.pickup_stations WHERE id=p_pickup_station_id AND is_active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'PICKUP_STATION_UNAVAILABLE'; END IF;
   IF lower(trim(COALESCE(p_delivery_region,'')))<>lower(trim(v_station.region)) OR lower(trim(COALESCE(p_delivery_area,'')))<>lower(trim(v_station.area)) THEN RAISE EXCEPTION 'PICKUP_STATION_LOCATION_MISMATCH'; END IF;
   IF NULLIF(trim(COALESCE(p_delivery_phone,'')),'') IS NULL THEN RAISE EXCEPTION 'PICKUP_CONTACT_REQUIRED'; END IF;
   v_internal_fulfillment:='pickup';
 ELSE
   IF p_pickup_station_id IS NOT NULL THEN RAISE EXCEPTION 'UNEXPECTED_PICKUP_STATION'; END IF;
   v_internal_fulfillment:='delivery';
 END IF;
 v_quote:=public.juladirect_quote_delivery(v_ids,CASE WHEN v_fulfillment='pickup_station' THEN 'station' ELSE 'home' END,p_pickup_station_id);
 PERFORM set_config('app.juladirect_order_creation','on',true);
 v_order:=public.juladirect_core_create_order_internal(
   p_items,v_internal_fulfillment,
   CASE WHEN v_fulfillment='pickup_station' THEN NULL ELSE p_delivery_address END,
   CASE WHEN v_fulfillment='pickup_station' THEN v_station.region ELSE p_delivery_region END,
   CASE WHEN v_fulfillment='pickup_station' THEN v_station.area ELSE p_delivery_area END,
   p_delivery_phone,CASE WHEN v_fulfillment='pickup_station' THEN NULL ELSE p_delivery_instructions END,
   'cash_on_delivery',p_coupon_code);
 v_order_id:=(v_order->>'id')::uuid;
 v_delivery:=COALESCE((v_quote->>'buyer_delivery_fee')::numeric,0);
 SELECT seller_id,seller_handover_method,seller_handover_station_id INTO v_seller_id,v_handover,v_seller_station
 FROM public.products WHERE id=v_ids[1];
 UPDATE public.orders SET payment_method=v_method,
   pickup_station_id=CASE WHEN v_fulfillment='pickup_station' THEN v_station.id ELSE NULL END,
   pickup_station_region=CASE WHEN v_fulfillment='pickup_station' THEN v_station.region ELSE NULL END,
   pickup_station_name=CASE WHEN v_fulfillment='pickup_station' THEN v_station.station_name ELSE NULL END,
   pickup_station_city=CASE WHEN v_fulfillment='pickup_station' THEN v_station.area ELSE NULL END,
   pickup_station_address=CASE WHEN v_fulfillment='pickup_station' THEN v_station.address ELSE NULL END,
   pickup_location=CASE WHEN v_fulfillment='pickup_station' THEN v_station.station_name||', '||v_station.area ELSE pickup_location END,
   delivery_region=CASE WHEN v_fulfillment='pickup_station' THEN v_station.region ELSE delivery_region END,
   delivery_area=CASE WHEN v_fulfillment='pickup_station' THEN v_station.area ELSE delivery_area END,
   delivery_address=CASE WHEN v_fulfillment='pickup_station' THEN NULL ELSE delivery_address END,
   delivery_instructions=CASE WHEN v_fulfillment='pickup_station' THEN NULL ELSE delivery_instructions END,
   delivery_fee=v_delivery,total=GREATEST(0,subtotal+v_delivery-discount_amount),
   delivery_route=v_quote->>'route',delivery_payer=v_quote->>'payer',
   seller_handover_method=v_handover,seller_handover_station_id=v_seller_station,
   seller_delivery_deduction=COALESCE((v_quote->>'seller_delivery_deduction')::numeric,0),
   seller_delivery_compensation=COALESCE((v_quote->>'seller_delivery_compensation')::numeric,0),
   delivery_station_fee=COALESCE((v_quote->>'station_fee')::numeric,0),
   delivery_quote_snapshot=v_quote,updated_at=now()
 WHERE id=v_order_id AND buyer_id=v_buyer_id AND order_status='pending' AND payment_status='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'ONLINE_ORDER_SETUP_FAILED'; END IF;
 -- Platform courier work is created only for platform-managed legs.
 IF v_quote->>'route' IN ('station_transfer','station_to_home') THEN
   INSERT INTO public.delivery_requests(order_id,pickup_location,delivery_destination,delivery_area,estimated_fee,status)
   VALUES(v_order_id,
     CASE WHEN v_handover='station_dropoff' THEN (SELECT station_name||', '||area FROM public.pickup_stations WHERE id=v_seller_station) ELSE COALESCE((SELECT location FROM public.products WHERE id=v_ids[1]),'Seller pickup location') END,
     CASE WHEN v_fulfillment='pickup_station' THEN v_station.station_name||', '||v_station.address ELSE p_delivery_address END,
     CASE WHEN v_fulfillment='pickup_station' THEN v_station.area ELSE p_delivery_area END,
     COALESCE((v_quote->>'route_cost')::numeric,0),'awaiting_seller')
   ON CONFLICT(order_id) DO UPDATE SET pickup_location=EXCLUDED.pickup_location,
     delivery_destination=EXCLUDED.delivery_destination,delivery_area=EXCLUDED.delivery_area,
     estimated_fee=EXCLUDED.estimated_fee,status='awaiting_seller',updated_at=now();
 ELSE
   DELETE FROM public.delivery_requests WHERE order_id=v_order_id AND status IN ('awaiting_seller','pending');
 END IF;
 IF v_handover='seller_direct' THEN
   UPDATE public.notifications SET title='New order — direct delivery required',
    message=CASE WHEN v_quote->>'payer'='buyer' THEN
      'You must deliver this order directly to the buyer’s selected destination. The buyer-funded route delivery amount of D'||to_char(COALESCE((v_quote->>'seller_delivery_compensation')::numeric,0),'FM999999990.00')||' will be credited to your seller settlement after successful payment. Any station-handling fee is separate.'
    ELSE
      'You must deliver this order directly to the buyer’s selected destination. You selected Free delivery, so you cover the route cost; it will be deducted from your seller settlement. No extra delivery compensation is due. Any station-handling fee is separate.'
    END,
    data=COALESCE(data,'{}'::jsonb)||jsonb_build_object('order_id',v_order_id,'fulfillment_type',v_fulfillment,
      'delivery_route',v_quote->>'route','delivery_payer',v_quote->>'payer',
      'seller_delivery_deduction',COALESCE((v_quote->>'seller_delivery_deduction')::numeric,0),
      'seller_delivery_compensation',COALESCE((v_quote->>'seller_delivery_compensation')::numeric,0),
      'delivery_station_fee',COALESCE((v_quote->>'station_fee')::numeric,0))
   WHERE user_id=v_seller_id AND data->>'order_id'=v_order_id::text;
 ELSIF v_fulfillment='pickup_station' THEN
   UPDATE public.notifications SET title='New pickup-station order',
    message=CASE WHEN v_quote->>'route'='station_transfer' THEN 'Prepare this order for transfer from your selected handover station to the buyer’s chosen station.' ELSE 'Prepare this order and take it to '||v_station.station_name||', '||v_station.area||'.' END,
    data=COALESCE(data,'{}'::jsonb)||jsonb_build_object('order_id',v_order_id,'fulfillment_type','pickup_station','pickup_station_id',v_station.id,'pickup_station_name',v_station.station_name,'pickup_station_area',v_station.area,'delivery_route',v_quote->>'route')
   WHERE user_id=v_seller_id AND data->>'order_id'=v_order_id::text;
 END IF;
 IF v_fulfillment='pickup_station' THEN
   UPDATE public.notifications SET title='Order placed — pickup station',
    message='Your order will be delivered to '||v_station.station_name||', '||v_station.area||'. We will notify you when it is ready for collection.',
    data=COALESCE(data,'{}'::jsonb)||jsonb_build_object('order_id',v_order_id,'fulfillment_type','pickup_station','pickup_station_id',v_station.id,'pickup_station_name',v_station.station_name,'pickup_station_area',v_station.area)
   WHERE user_id=v_buyer_id AND data->>'order_id'=v_order_id::text;
 END IF;
 RETURN v_order||jsonb_build_object('fulfillment_type',v_fulfillment,'delivery_fee',v_delivery,
   'total',GREATEST(0,(v_order->>'subtotal')::numeric+v_delivery-COALESCE((v_order->>'discount')::numeric,0)),
   'delivery_quote',v_quote,'pickup_station_id',CASE WHEN v_fulfillment='pickup_station' THEN v_station.id ELSE NULL END,
   'pickup_station_name',CASE WHEN v_fulfillment='pickup_station' THEN v_station.station_name ELSE NULL END,
   'pickup_station_region',CASE WHEN v_fulfillment='pickup_station' THEN v_station.region ELSE NULL END,
   'pickup_station_area',CASE WHEN v_fulfillment='pickup_station' THEN v_station.area ELSE NULL END,
   'pickup_station_address',CASE WHEN v_fulfillment='pickup_station' THEN v_station.address ELSE NULL END);
END;$function$;
