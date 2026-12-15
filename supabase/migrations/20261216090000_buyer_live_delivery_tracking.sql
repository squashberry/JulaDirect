-- Live delivery tracking for the customer.
-- A buyer can see, for THEIR OWN order only: the delivery stage, the courier's first name and vehicle,
-- the courier's last known position (only while the parcel is on its way and the position is fresh),
-- and the courier's phone only while the order is out for delivery. Nothing about other orders or couriers.

CREATE OR REPLACE FUNCTION public.buyer_track_delivery(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  v_user uuid := auth.uid();
  o public.orders%ROWTYPE;
  dr public.delivery_requests%ROWTYPE;
  dp public.delivery_profiles%ROWTYPE;
  v_first text;
  v_on_way boolean;
  v_fresh boolean;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to track your order'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id AND buyer_id = v_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;

  SELECT * INTO dr FROM public.delivery_requests WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('has_delivery', false, 'order_status', o.order_status);
  END IF;

  v_on_way := dr.status IN ('picked_up', 'out_for_delivery');
  IF dr.assigned_worker_id IS NOT NULL AND dr.status IN ('assigned', 'picked_up', 'out_for_delivery') THEN
    SELECT * INTO dp FROM public.delivery_profiles WHERE user_id = dr.assigned_worker_id;
    SELECT first_name INTO v_first FROM public.profiles WHERE id = dr.assigned_worker_id;
  END IF;
  v_fresh := dp.last_seen_at IS NOT NULL AND dp.last_seen_at > now() - interval '10 minutes';

  RETURN jsonb_build_object(
    'has_delivery', true,
    'status', dr.status,
    'order_status', o.order_status,
    'delivery_area', dr.delivery_area,
    'destination', dr.delivery_destination,
    'dropoff_lat', dr.dropoff_lat, 'dropoff_lng', dr.dropoff_lng,
    'assigned_at', dr.assigned_at, 'picked_up_at', dr.picked_up_at,
    'out_for_delivery_at', dr.out_for_delivery_at, 'delivered_at', dr.delivered_at,
    'courier', CASE WHEN dp.user_id IS NULL THEN NULL ELSE jsonb_build_object(
      'first_name', COALESCE(NULLIF(v_first, ''), 'Your courier'),
      'vehicle', dp.vehicle_type,
      'rating', dp.rating,
      'phone', CASE WHEN dr.status = 'out_for_delivery' THEN dp.phone ELSE NULL END,
      'lat', CASE WHEN v_on_way AND v_fresh THEN round(dp.last_lat::numeric, 5) ELSE NULL END,
      'lng', CASE WHEN v_on_way AND v_fresh THEN round(dp.last_lng::numeric, 5) ELSE NULL END,
      'seen_at', CASE WHEN v_on_way AND v_fresh THEN dp.last_seen_at ELSE NULL END
    ) END
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.buyer_track_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_track_delivery(uuid) TO authenticated;
