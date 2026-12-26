-- JulaDirect transactional order email delivery.
-- Extend the existing outbox triggers and schedule the already-deployed Brevo worker.

CREATE OR REPLACE FUNCTION public.juladirect_email_order_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  buyer_email text;
  seller_email text;
  buyer_name text;
  seller_name text;
  items_payload jsonb;
  payload jsonb;
begin
  select p.email, concat_ws(' ', p.first_name, p.last_name)
    into buyer_email, buyer_name
  from public.profiles p where p.id = new.buyer_id;

  select p.email, concat_ws(' ', p.first_name, p.last_name)
    into seller_email, seller_name
  from public.profiles p where p.id = new.seller_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'title', oi.title,
    'quantity', oi.quantity,
    'price', oi.price,
    'subtotal', oi.subtotal
  ) order by oi.created_at), '[]'::jsonb)
  into items_payload
  from public.order_items oi where oi.order_id = new.id;

  payload := jsonb_build_object(
    'order_id', new.id,
    'order_number', new.order_number,
    'subtotal', new.subtotal,
    'delivery_fee', new.delivery_fee,
    'total', new.total,
    'currency', new.currency,
    'fulfillment_type', new.fulfillment_type,
    'delivery_address', new.delivery_address,
    'delivery_area', new.delivery_area,
    'pickup_station_name', new.pickup_station_name,
    'payment_method', new.payment_method,
    'payment_status', new.payment_status,
    'order_status', new.order_status,
    'buyer_name', buyer_name,
    'seller_name', seller_name,
    'items', items_payload
  );

  if tg_op = 'INSERT' then
    perform public.juladirect_queue_email('order.created', new.id::text, buyer_email, new.buyer_id, payload);
    -- Notify the seller as soon as the order is placed, including COD orders.
    perform public.juladirect_queue_email('seller.new_order', new.id::text, seller_email, new.seller_id, payload);
    if new.payment_status = 'paid' then
      perform public.juladirect_queue_email('payment.succeeded', new.id::text, buyer_email, new.buyer_id, payload);
    end if;
  elsif new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    perform public.juladirect_queue_email('payment.succeeded', new.id::text, buyer_email, new.buyer_id, payload);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.juladirect_email_order_status_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  buyer_email text;
  buyer_name text;
  status_label text;
  items_payload jsonb;
begin
  if new.order_status is distinct from old.order_status then
    select p.email, concat_ws(' ', p.first_name, p.last_name)
      into buyer_email, buyer_name
    from public.profiles p where p.id = new.buyer_id;

    select coalesce(jsonb_agg(jsonb_build_object(
      'title', oi.title, 'quantity', oi.quantity, 'price', oi.price, 'subtotal', oi.subtotal
    ) order by oi.created_at), '[]'::jsonb)
    into items_payload
    from public.order_items oi where oi.order_id = new.id;

    status_label := case new.order_status
      when 'pending' then 'Pending confirmation'
      when 'confirmed' then 'Confirmed'
      when 'processing' then 'Being prepared'
      when 'ready_for_delivery' then 'Ready for delivery'
      when 'delivery_assigned' then 'Courier assigned'
      when 'picked_up' then 'Picked up by courier'
      when 'out_for_delivery' then 'Out for delivery'
      when 'ready_for_pickup' then 'Ready for pickup'
      when 'delivered' then 'Delivered'
      when 'completed' then 'Completed'
      when 'cancelled' then 'Cancelled'
      else replace(initcap(new.order_status), '_', ' ')
    end;

    perform public.juladirect_queue_email(
      case when new.order_status in ('delivered', 'completed') then 'order.delivered' else 'order.status_changed' end,
      new.id::text || ':' || new.order_status,
      buyer_email,
      new.buyer_id,
      jsonb_build_object(
        'order_id', new.id,
        'order_number', new.order_number,
        'buyer_name', buyer_name,
        'status_label', status_label,
        'order_status', new.order_status,
        'total', new.total,
        'currency', new.currency,
        'fulfillment_type', new.fulfillment_type,
        'delivery_address', new.delivery_address,
        'pickup_station_name', new.pickup_station_name,
        'payment_method', new.payment_method,
        'payment_status', new.payment_status,
        'items', items_payload
      )
    );
  end if;
  return new;
end;
$function$;

DO $schedule$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'juladirect-email-outbox-worker') THEN
    PERFORM cron.schedule(
      'juladirect-email-outbox-worker',
      '* * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://iwxcepbwmnnkxocskopx.supabase.co/functions/v1/juladirect-email-dispatch',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-juladirect-cron-secret', (
              SELECT decrypted_secret FROM vault.decrypted_secrets
              WHERE name = 'juladirect_email_cron_secret'
            )
          ),
          body := '{"action":"run"}'::jsonb
        );
      $job$
    );
  END IF;
END;
$schedule$;
