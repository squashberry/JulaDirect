-- Route seller-direct delivery and platform station-transfer handoffs through the existing buyer OTP proof.
CREATE OR REPLACE FUNCTION public.seller_update_order_status(p_order_id uuid, p_next_status text, p_reason text DEFAULT NULL::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.orders%ROWTYPE;
  old_status text;
  allowed boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO o
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF NOT public.is_juladirect_admin()
     AND (o.seller_id IS DISTINCT FROM auth.uid()
          OR NOT public.has_role(auth.uid(), 'seller'::character varying)) THEN
    RAISE EXCEPTION 'Seller access required';
  END IF;

  -- A seller must never advance an order that the payment provider has not settled.
  IF p_next_status = 'confirmed'
     AND o.payment_status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Payment must be completed before the seller can confirm this order';
  END IF;

  old_status := o.order_status;
  allowed := CASE old_status
    WHEN 'pending' THEN p_next_status IN ('confirmed', 'cancelled')
    WHEN 'confirmed' THEN p_next_status IN ('processing', 'cancelled')
    WHEN 'processing' THEN p_next_status IN ('ready_for_pickup', 'ready_for_delivery', 'cancelled')
    WHEN 'ready_for_delivery' THEN p_next_status = 'cancelled'
    WHEN 'ready_for_pickup' THEN p_next_status IN ('completed', 'delivered', 'cancelled')
    WHEN 'delivered' THEN p_next_status = 'completed'
    ELSE false
  END;

  IF NOT COALESCE(allowed, false) THEN
    RAISE EXCEPTION 'Invalid order status transition: % -> %', old_status, p_next_status;
  END IF;

  IF o.fulfillment_type = 'delivery'
     AND p_next_status IN ('completed', 'delivered') THEN
    RAISE EXCEPTION 'Delivery orders must be completed through the delivery-worker workflow';
  END IF;

  IF p_next_status = 'cancelled' THEN
    p_reason := COALESCE(NULLIF(trim(p_reason), ''), 'Cancelled by seller');
    PERFORM set_config('app.juladirect_internal', 'on', true);

    UPDATE public.products p
    SET stock = p.stock + oi.quantity,
        sales_count = GREATEST(COALESCE(p.sales_count, 0) - oi.quantity, 0),
        updated_at = now()
    FROM public.order_items oi
    WHERE oi.order_id = o.id
      AND oi.product_id = p.id;

    UPDATE public.delivery_requests
    SET status = 'cancelled',
        updated_at = now()
    WHERE order_id = o.id
      AND status IN ('awaiting_seller', 'pending');
  END IF;

  UPDATE public.orders
  SET order_status = p_next_status,
      cancellation_reason = CASE
        WHEN p_next_status = 'cancelled' THEN p_reason
        ELSE cancellation_reason
      END,
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO o;

  IF p_next_status = 'ready_for_delivery' AND o.delivery_route = 'station_to_home' THEN
    UPDATE public.delivery_requests
    SET status = 'pending', updated_at = now()
    WHERE order_id = o.id AND status IN ('awaiting_seller', 'pending');
  ELSIF p_next_status = 'ready_for_pickup' AND o.delivery_route = 'station_transfer' THEN
    UPDATE public.delivery_requests
    SET status = 'pending', updated_at = now()
    WHERE order_id = o.id AND status IN ('awaiting_seller', 'pending');
  END IF;

  INSERT INTO public.order_status_history(
    order_id, from_status, to_status, changed_by, notes
  )
  VALUES (
    o.id, old_status, p_next_status, auth.uid(), NULLIF(trim(p_reason), '')
  );

  RETURN o;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.juladirect_core_issue_delivery_otp(p_order_id uuid, p_otp_hash bytea)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_delivery public.delivery_requests%ROWTYPE;
  v_courier uuid;
  v_delivery_id uuid;
  v_expiry timestamptz:=now()+interval '20 minutes';
BEGIN
  IF auth.uid() IS NULL OR p_otp_hash IS NULL OR octet_length(p_otp_hash)<>32 THEN
    RAISE EXCEPTION 'Authenticated buyer and valid delivery code required';
  END IF;
  SELECT * INTO v_order FROM public.orders
  WHERE id=p_order_id AND buyer_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;

  IF v_order.fulfillment_type='delivery'
     AND v_order.delivery_route='seller_to_home'
     AND v_order.seller_handover_method='seller_direct' THEN
    IF v_order.order_status<>'ready_for_delivery' THEN
      RAISE EXCEPTION 'The seller must mark the order ready for delivery first';
    END IF;
    v_courier:=v_order.seller_id;
  ELSIF v_order.fulfillment_type='delivery' THEN
    SELECT * INTO v_delivery FROM public.delivery_requests
    WHERE order_id=p_order_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND OR v_delivery.status NOT IN ('picked_up','out_for_delivery')
       OR v_delivery.assigned_worker_id IS NULL THEN
      RAISE EXCEPTION 'The courier must collect the order before a delivery code is issued';
    END IF;
    v_courier:=v_delivery.assigned_worker_id;
    v_delivery_id:=v_delivery.id;
  ELSIF v_order.fulfillment_type='pickup' AND v_order.delivery_route='station_transfer' THEN
    SELECT * INTO v_delivery FROM public.delivery_requests
    WHERE order_id=p_order_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND OR v_delivery.status NOT IN ('picked_up','out_for_delivery')
       OR v_delivery.assigned_worker_id IS NULL THEN
      RAISE EXCEPTION 'The station transfer courier must collect the order first';
    END IF;
    v_courier:=v_delivery.assigned_worker_id;
    v_delivery_id:=v_delivery.id;
  ELSIF v_order.fulfillment_type='pickup' THEN
    IF v_order.order_status<>'ready_for_pickup' THEN
      RAISE EXCEPTION 'The seller must mark the order ready for pickup first';
    END IF;
    v_courier:=v_order.seller_id;
  ELSE
    RAISE EXCEPTION 'Unsupported fulfillment type';
  END IF;

  INSERT INTO public.delivery_otp_confirmations(
    order_id,delivery_request_id,buyer_id,courier_id,otp_hash,issued_at,expires_at,
    failed_attempts,courier_marked_delivered_at,buyer_confirmed_at,dispute_until,released_at,invalidated_at,updated_at
  ) VALUES (
    p_order_id,v_delivery_id,v_order.buyer_id,v_courier,p_otp_hash,now(),v_expiry,
    0,NULL,NULL,NULL,NULL,NULL,now()
  )
  ON CONFLICT(order_id) DO UPDATE SET
    delivery_request_id=EXCLUDED.delivery_request_id,
    buyer_id=EXCLUDED.buyer_id,courier_id=EXCLUDED.courier_id,otp_hash=EXCLUDED.otp_hash,
    issued_at=EXCLUDED.issued_at,expires_at=EXCLUDED.expires_at,failed_attempts=0,
    courier_marked_delivered_at=NULL,buyer_confirmed_at=NULL,dispute_until=NULL,
    released_at=NULL,invalidated_at=NULL,updated_at=now()
  WHERE public.delivery_otp_confirmations.buyer_confirmed_at IS NULL
    AND public.delivery_otp_confirmations.released_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery has already been confirmed'; END IF;
  RETURN jsonb_build_object('success',true,'expires_at',v_expiry);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.juladirect_core_confirm_delivery_with_otp(p_order_id uuid, p_otp_hash bytea)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_delivery public.delivery_requests%ROWTYPE;
  v_proof public.delivery_otp_confirmations%ROWTYPE;
  v_now timestamptz:=now();
  v_until timestamptz;
BEGIN
  IF auth.uid() IS NULL OR p_otp_hash IS NULL OR octet_length(p_otp_hash)<>32 THEN
    RAISE EXCEPTION 'Authenticated courier or seller and valid code required';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  SELECT * INTO v_proof FROM public.delivery_otp_confirmations
  WHERE order_id=p_order_id FOR UPDATE;

  IF NOT FOUND OR v_proof.buyer_id<>v_order.buyer_id
     OR v_proof.courier_id IS DISTINCT FROM auth.uid()
     OR v_proof.invalidated_at IS NOT NULL OR v_proof.expires_at<=v_now
     OR v_proof.failed_attempts>=10 OR v_proof.buyer_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('success',false,'error','DELIVERY_CODE_EXPIRED_OR_INVALID');
  END IF;
  IF v_proof.otp_hash<>p_otp_hash THEN
    UPDATE public.delivery_otp_confirmations
    SET failed_attempts=LEAST(failed_attempts+1,10),updated_at=v_now WHERE id=v_proof.id;
    RETURN jsonb_build_object('success',false,'error','INCORRECT_DELIVERY_CODE',
      'attempts_remaining',GREATEST(0,9-v_proof.failed_attempts));
  END IF;

  IF v_order.fulfillment_type='delivery'
     AND v_order.delivery_route='seller_to_home'
     AND v_order.seller_handover_method='seller_direct' THEN
    IF v_order.seller_id<>auth.uid() OR v_order.order_status<>'ready_for_delivery' THEN
      RETURN jsonb_build_object('success',false,'error','SELLER_DELIVERY_NOT_READY');
    END IF;
  ELSIF v_order.fulfillment_type='delivery'
     OR (v_order.fulfillment_type='pickup' AND v_order.delivery_route='station_transfer') THEN
    SELECT * INTO v_delivery FROM public.delivery_requests
    WHERE id=v_proof.delivery_request_id AND order_id=p_order_id
      AND assigned_worker_id=auth.uid() FOR UPDATE;
    IF NOT FOUND OR v_delivery.status<>'out_for_delivery' THEN
      RETURN jsonb_build_object('success',false,'error','DELIVERY_NOT_OUT_FOR_DELIVERY');
    END IF;
  ELSIF v_order.fulfillment_type='pickup' THEN
    IF v_order.seller_id<>auth.uid() OR v_order.order_status<>'ready_for_pickup' THEN
      RETURN jsonb_build_object('success',false,'error','PICKUP_NOT_READY');
    END IF;
  ELSE
    RETURN jsonb_build_object('success',false,'error','UNSUPPORTED_FULFILLMENT');
  END IF;

  v_until:=v_now+interval '24 hours';
  PERFORM set_config('app.juladirect_delivery_verified','on',true);
  UPDATE public.delivery_otp_confirmations
  SET courier_marked_delivered_at=v_now,buyer_confirmed_at=v_now,
      dispute_until=v_until,invalidated_at=v_now,updated_at=v_now
  WHERE id=v_proof.id;

  IF v_order.fulfillment_type='delivery'
     AND v_order.delivery_route='seller_to_home'
     AND v_order.seller_handover_method='seller_direct' THEN
    UPDATE public.orders SET order_status='delivered',updated_at=v_now WHERE id=p_order_id;
  ELSIF v_order.fulfillment_type='delivery'
     OR (v_order.fulfillment_type='pickup' AND v_order.delivery_route='station_transfer') THEN
    UPDATE public.delivery_requests SET status='delivered',delivered_at=v_now,updated_at=v_now
    WHERE id=v_delivery.id;
    UPDATE public.orders SET order_status=CASE WHEN v_order.fulfillment_type='delivery' THEN 'delivered' ELSE 'completed' END,updated_at=v_now WHERE id=p_order_id;
    INSERT INTO public.delivery_status_history(delivery_request_id,status,updated_by,notes)
    VALUES(v_delivery.id,'delivered',auth.uid(),'Buyer OTP verified at handoff');
    INSERT INTO public.earning_transactions(user_id,role_name,action_type,reference_id,amount,currency,status,description)
    SELECT auth.uid(),'delivery_worker','delivery_completed',v_delivery.id::text,
      GREATEST(COALESCE(v_delivery.estimated_fee,0),0),'GMD','available',
      'Completed delivery '||COALESCE(v_order.order_number,v_delivery.id::text)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.earning_transactions et
      WHERE et.user_id=auth.uid() AND et.role_name='delivery_worker'
        AND et.action_type='delivery_completed' AND et.reference_id=v_delivery.id::text
    );
    UPDATE public.delivery_profiles SET status='available',
      total_completed_deliveries=COALESCE(total_completed_deliveries,0)+1,updated_at=now()
    WHERE user_id=auth.uid();
  ELSE
    UPDATE public.orders SET order_status='completed',updated_at=v_now WHERE id=p_order_id;
  END IF;

  INSERT INTO public.order_status_history(order_id,from_status,to_status,changed_by,notes)
  VALUES(p_order_id,v_order.order_status,
    CASE WHEN v_order.fulfillment_type='delivery' THEN 'delivered' ELSE 'completed' END,
    auth.uid(),'Courier/seller submitted buyer delivery OTP; handoff confirmed');
  IF v_order.buyer_id IS NOT NULL THEN
    INSERT INTO public.notifications(user_id,type,title,message,data)
    VALUES(v_order.buyer_id,'delivery','Delivery confirmed',
      'Your delivery was confirmed with your one-time code.',
      jsonb_build_object('order_id',p_order_id,'dispute_until',v_until));
  END IF;
  RETURN jsonb_build_object('success',true,'order_id',p_order_id,'dispute_until',v_until,
    'seller_funds_release_after',v_until);
END;
$function$
;
