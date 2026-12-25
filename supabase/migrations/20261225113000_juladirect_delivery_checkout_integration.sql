-- Persist the server-calculated delivery decision with each order.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_route text,
  ADD COLUMN IF NOT EXISTS delivery_payer text,
  ADD COLUMN IF NOT EXISTS seller_handover_method text,
  ADD COLUMN IF NOT EXISTS seller_handover_station_id uuid,
  ADD COLUMN IF NOT EXISTS seller_delivery_deduction numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS seller_delivery_compensation numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_station_fee numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_quote_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Keep the existing published D100 home-delivery amount and explicit D50
-- direct-to-station fee. Other routes remain disabled until configured.
UPDATE public.juladirect_delivery_route_prices
SET route_cost = CASE route
  WHEN 'seller_to_home' THEN 100
  WHEN 'seller_to_buyer_station' THEN 50
  ELSE route_cost
END,
updated_at = now()
WHERE route IN ('seller_to_home','seller_to_buyer_station');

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
 IF v_fulfillment='pickup_station' THEN
   UPDATE public.notifications SET title='New pickup-station order',
    message=CASE WHEN v_quote->>'route'='station_transfer' THEN 'Prepare this order for transfer from your selected handover station to the buyer’s chosen station.' ELSE 'Prepare this order and take it to '||v_station.station_name||', '||v_station.area||'.' END,
    data=COALESCE(data,'{}'::jsonb)||jsonb_build_object('order_id',v_order_id,'fulfillment_type','pickup_station','pickup_station_id',v_station.id,'pickup_station_name',v_station.station_name,'pickup_station_area',v_station.area,'delivery_route',v_quote->>'route')
   WHERE user_id=v_seller_id AND data->>'order_id'=v_order_id::text;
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

CREATE OR REPLACE FUNCTION public.juladirect_core_process_modempay_charge(p_event_id text, p_event_type text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_eid text:=left(trim(COALESCE(p_event_id,'')),240);
  v_type text:=lower(trim(COALESCE(p_event_type,'')));
  v_local text:=p_payload->'metadata'->>'juladirect_payment_id';
  v_intent text:=NULLIF(p_payload->>'payment_intent_id','');
  v_ref text:=NULLIF(p_payload->>'transaction_reference','');
  v_payment public.juladirect_payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_event uuid;
  v_amount numeric(14,2);
  v_merchandise numeric(14,2);
  v_rate numeric(5,2);
  v_commission numeric(14,2);
  v_seller_net numeric(14,2);
  v_delivery numeric(14,2);
  v_batch uuid;
  v_status text:=lower(COALESCE(p_payload->>'status',''));
BEGIN
  IF v_eid='' OR jsonb_typeof(p_payload)<>'object' THEN RAISE EXCEPTION 'Invalid ModemPay event'; END IF;
  INSERT INTO public.juladirect_payment_events(provider,provider_event_id,event_type,signature_verified,payload,processing_status)
  VALUES('modempay',v_eid,v_type,true,p_payload,'received')
  ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING id INTO v_event;
  IF v_event IS NULL THEN RETURN jsonb_build_object('success',true,'duplicate',true); END IF;

  SELECT * INTO v_payment FROM public.juladirect_payments p
  WHERE (v_local ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND p.id=v_local::uuid)
     OR (v_intent IS NOT NULL AND p.provider_intent_id=v_intent)
     OR (v_ref IS NOT NULL AND p.provider_reference=v_ref)
  ORDER BY p.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.juladirect_payment_events SET processing_status='ignored',processed_at=now(),
      processing_error='No matching local payment' WHERE id=v_event;
    RETURN jsonb_build_object('success',true,'ignored',true);
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id=v_payment.order_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.juladirect_payment_events SET processing_status='failed',processed_at=now(),
      processing_error='Order not found' WHERE id=v_event;
    RETURN jsonb_build_object('success',false,'error','ORDER_NOT_FOUND');
  END IF;

  v_amount:=NULLIF(p_payload->>'amount','')::numeric;
  IF v_amount IS NULL OR round(v_amount,2)<>v_payment.amount
     OR upper(COALESCE(p_payload->>'currency',''))<>'GMD'
     OR v_payment.currency<>'GMD'
     OR (p_payload->>'payment_method' IS NOT NULL AND
         lower(p_payload->>'payment_method')<>lower(v_payment.metadata->>'payment_method')) THEN
    UPDATE public.juladirect_payment_events SET processing_status='failed',processed_at=now(),
      processing_error='Amount, currency or payment method mismatch' WHERE id=v_event;
    RETURN jsonb_build_object('success',false,'error','PAYMENT_MISMATCH');
  END IF;
  UPDATE public.juladirect_payment_events SET payment_id=v_payment.id WHERE id=v_event;

  IF v_type IN ('charge.succeeded','payment.succeeded') OR v_status IN ('completed','succeeded') THEN
    IF v_payment.status='succeeded' THEN
      UPDATE public.juladirect_payment_events SET processing_status='processed',processed_at=now() WHERE id=v_event;
      RETURN jsonb_build_object('success',true,'already_succeeded',true);
    END IF;
    IF v_payment.status IN ('cancelled','refunded','failed') THEN
      UPDATE public.juladirect_payment_events SET processing_status='failed',processed_at=now(),
        processing_error='Charge received for a closed payment' WHERE id=v_event;
      RETURN jsonb_build_object('success',false,'error','PAYMENT_ALREADY_CLOSED');
    END IF;

    SELECT commission_rate INTO v_rate FROM public.juladirect_finance_settings WHERE id=1;
    v_rate:=COALESCE(v_rate,5.00);
    v_merchandise:=GREATEST(v_order.subtotal-v_order.discount_amount,0);
    v_commission:=round(v_merchandise*v_rate/100,2);
    v_seller_net:=v_merchandise-v_commission
      - COALESCE(v_order.seller_delivery_deduction,0)
      + COALESCE(v_order.seller_delivery_compensation,0);
    v_delivery:=COALESCE(v_order.delivery_fee,0)
      + COALESCE(v_order.seller_delivery_deduction,0)
      - COALESCE(v_order.seller_delivery_compensation,0);
    IF v_seller_net < 0 OR v_delivery < 0 THEN
      RAISE EXCEPTION 'DELIVERY_ALLOCATION_EXCEEDS_ORDER_PROCEEDS';
    END IF;

    INSERT INTO public.seller_wallet_ledger_batches(idempotency_key,source_type,source_id,description,created_by)
    VALUES('modempay-charge:'||v_payment.id::text,'payment',v_payment.id,
      'ModemPay verified payment for order '||v_order.order_number,NULL)
    ON CONFLICT(idempotency_key) DO NOTHING RETURNING id INTO v_batch;
    IF v_batch IS NOT NULL THEN
      INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,debit,currency,order_id,payment_id)
      VALUES(v_batch,'gateway_clearing',v_payment.amount,'GMD',v_order.id,v_payment.id);
      IF v_seller_net>0 THEN
        INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,account_owner_id,credit,currency,order_id,payment_id)
        VALUES(v_batch,'seller_pending',v_order.seller_id,v_seller_net,'GMD',v_order.id,v_payment.id);
      END IF;
      IF v_commission>0 THEN
        INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,credit,currency,order_id,payment_id)
        VALUES(v_batch,'platform_commission',v_commission,'GMD',v_order.id,v_payment.id);
      END IF;
      IF v_delivery>0 THEN
        INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,credit,currency,order_id,payment_id)
        VALUES(v_batch,'delivery_payable',v_delivery,'GMD',v_order.id,v_payment.id);
      END IF;
    END IF;

    UPDATE public.juladirect_payments SET status='succeeded',
      provider_reference=COALESCE(v_ref,provider_reference),
      provider_intent_id=COALESCE(v_intent,provider_intent_id),
      provider_payload=jsonb_build_object('last_event',v_type,'provider_status',v_status,'transaction_reference',v_ref),
      succeeded_at=COALESCE(succeeded_at,now()),updated_at=now()
    WHERE id=v_payment.id;
    UPDATE public.orders SET payment_status='paid',updated_at=now() WHERE id=v_order.id;

    IF v_order.order_status='cancelled' THEN
      INSERT INTO public.order_refund_cases(order_id,payment_id,buyer_id,seller_id,requested_amount,reason,description,status)
      VALUES(v_order.id,v_payment.id,v_order.buyer_id,v_order.seller_id,v_payment.amount,
        'Order cancelled before payment confirmation',
        'Payment was completed after cancellation; administrator refund review is required.','requested');
    END IF;

    UPDATE public.juladirect_payment_events SET processing_status='processed',processed_at=now() WHERE id=v_event;
    RETURN jsonb_build_object('success',true,'payment_id',v_payment.id,'order_id',v_order.id,
      'seller_pending',v_seller_net,'commission',v_commission);
  ELSIF v_type IN ('charge.failed','charge.cancelled','payment_intent.cancelled')
     OR v_status IN ('failed','cancelled','canceled') THEN
    UPDATE public.juladirect_payments SET
      status=CASE WHEN v_type LIKE '%cancel%' OR v_status IN ('cancelled','canceled') THEN 'cancelled' ELSE 'failed' END,
      provider_reference=COALESCE(v_ref,provider_reference),provider_intent_id=COALESCE(v_intent,provider_intent_id),
      provider_payload=jsonb_build_object('last_event',v_type,'provider_status',v_status),updated_at=now()
    WHERE id=v_payment.id AND status IN ('created','pending');
    UPDATE public.orders SET payment_status='failed',updated_at=now()
    WHERE id=v_order.id AND payment_status='pending';
    UPDATE public.juladirect_payment_events SET processing_status='processed',processed_at=now() WHERE id=v_event;
    RETURN jsonb_build_object('success',true,'payment_id',v_payment.id,'status','failed');
  END IF;
  UPDATE public.juladirect_payment_events SET processing_status='ignored',processed_at=now() WHERE id=v_event;
  RETURN jsonb_build_object('success',true,'ignored_event',v_type);
END;
$function$;

CREATE OR REPLACE FUNCTION public.juladirect_core_validate_refund_case(p_case_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_case public.order_refund_cases%ROWTYPE;
  v_payment public.juladirect_payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_rate numeric(5,2);
  v_window_hours integer;
  v_merchandise numeric(14,2);
  v_commission numeric(14,2);
  v_seller_share numeric(14,2);
  v_ratio numeric(14,8);
  v_seller_refund numeric(14,2);
  v_commission_refund numeric(14,2);
  v_delivery_refund numeric(14,2);
  v_pending numeric(14,2);
  v_available numeric(14,2);
  v_commission_balance numeric(14,2);
  v_delivery_balance numeric(14,2);
  v_reserved numeric(14,2);
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('juladirect-refund-ledger', 0)
  );

  SELECT * INTO v_case
  FROM public.order_refund_cases
  WHERE id = p_case_id
  FOR UPDATE;

  IF NOT FOUND OR v_case.status NOT IN ('approved', 'provider_pending') THEN
    RAISE EXCEPTION 'Refund must be approved by an administrator first';
  END IF;

  SELECT * INTO v_payment
  FROM public.juladirect_payments
  WHERE id = v_case.payment_id
  FOR UPDATE;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = v_case.order_id
  FOR UPDATE;

  IF v_payment.status NOT IN ('succeeded', 'partially_refunded')
     OR v_payment.provider_reference IS NULL THEN
    RAISE EXCEPTION 'Completed provider transaction reference is missing';
  END IF;

  SELECT refund_provider_window_hours
  INTO v_window_hours
  FROM public.juladirect_finance_settings
  WHERE id = 1;

  v_window_hours := COALESCE(v_window_hours, 24);

  -- The 24-hour deadline applies until provider processing has begun.
  -- Once the case is provider_pending, allow reconciliation/finalisation to
  -- complete even if ModemPay confirms after the request window has elapsed.
  IF v_case.status = 'approved'
     AND (v_payment.succeeded_at IS NULL
       OR now() > v_payment.succeeded_at + make_interval(hours => v_window_hours)) THEN
    RAISE EXCEPTION 'MODEMPAY_REFUND_WINDOW_EXPIRED';
  END IF;

  SELECT COALESCE(SUM(requested_amount), 0)::numeric(14,2)
  INTO v_reserved
  FROM public.order_refund_cases
  WHERE payment_id = v_payment.id
    AND id <> p_case_id
    AND status IN ('requested', 'under_review', 'approved', 'provider_pending', 'succeeded');

  IF v_reserved + v_case.requested_amount > v_payment.amount THEN
    RAISE EXCEPTION 'Refund exceeds remaining payment balance';
  END IF;

  SELECT commission_rate
  INTO v_rate
  FROM public.juladirect_finance_settings
  WHERE id = 1;

  v_rate := COALESCE(v_rate, 5.00);
  v_merchandise := GREATEST(v_order.subtotal - v_order.discount_amount, 0);
  v_commission := round(v_merchandise * v_rate / 100, 2);
  v_seller_share := v_merchandise - v_commission;
  v_ratio := v_case.requested_amount / v_payment.amount;
  v_seller_refund := round((v_seller_share
    - COALESCE(v_order.seller_delivery_deduction,0)
    + COALESCE(v_order.seller_delivery_compensation,0)) * v_ratio, 2);
  v_commission_refund := round(v_commission * v_ratio, 2);
  v_delivery_refund := v_case.requested_amount - v_seller_refund - v_commission_refund;

  SELECT
    COALESCE(SUM(e.credit - e.debit) FILTER (WHERE e.account_code = 'seller_pending'), 0)::numeric(14,2),
    COALESCE(SUM(e.credit - e.debit) FILTER (WHERE e.account_code = 'seller_available'), 0)::numeric(14,2)
  INTO v_pending, v_available
  FROM public.seller_wallet_ledger_entries e
  WHERE e.account_owner_id = v_order.seller_id
    AND (
      e.account_code = 'seller_available'
      OR (e.account_code = 'seller_pending' AND e.order_id = v_order.id)
    );

  SELECT COALESCE(SUM(e.credit - e.debit), 0)::numeric(14,2)
  INTO v_commission_balance
  FROM public.seller_wallet_ledger_entries e
  WHERE e.account_code = 'platform_commission'
    AND e.payment_id = v_payment.id;

  SELECT COALESCE(SUM(e.credit - e.debit), 0)::numeric(14,2)
  INTO v_delivery_balance
  FROM public.seller_wallet_ledger_entries e
  WHERE e.account_code = 'delivery_payable'
    AND e.payment_id = v_payment.id;

  IF v_pending + v_available < v_seller_refund
     OR v_commission_balance < v_commission_refund
     OR v_delivery_balance < v_delivery_refund THEN
    RAISE EXCEPTION 'REFUND_REQUIRES_MANUAL_FINANCIAL_REVIEW';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'provider_reference', v_payment.provider_reference,
    'amount', v_case.requested_amount,
    'currency', 'GMD',
    'seller_refund', v_seller_refund,
    'commission_refund', v_commission_refund,
    'delivery_refund', v_delivery_refund
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.juladirect_quote_delivery(p_product_ids uuid[], p_receiving text, p_buyer_station uuid DEFAULT NULL)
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
   v_station_fee:=50; v_cost:=greatest(v_cost,50);
   IF v_payer='buyer' THEN v_comp:=v_cost-50; END IF;
 ELSIF v_route='seller_to_home' AND v_payer='buyer' THEN
   v_comp:=v_cost;
 END IF;
 RETURN jsonb_build_object('route',v_route,'payer',v_payer,'route_cost',v_cost,
   'buyer_delivery_fee',CASE WHEN v_payer='buyer' THEN v_cost ELSE 0 END,
   'seller_delivery_deduction',CASE WHEN v_payer='seller' THEN v_cost ELSE 0 END,
   'seller_delivery_compensation',v_comp,'station_fee',v_station_fee);
END; $$;
REVOKE ALL ON FUNCTION public.juladirect_quote_delivery(uuid[],text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.juladirect_quote_delivery(uuid[],text,uuid) TO authenticated;
