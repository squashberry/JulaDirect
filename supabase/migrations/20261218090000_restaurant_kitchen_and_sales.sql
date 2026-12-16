-- Restaurant app v2: prep time, decline reason, order timestamps, and a sales report for the owner.
ALTER TABLE public.food_orders
  ADD COLUMN IF NOT EXISTS prep_minutes int CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 1 AND 240),
  ADD COLUMN IF NOT EXISTS decline_reason text CHECK (decline_reason IS NULL OR char_length(decline_reason) <= 200),
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS ready_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- Same guard as before, plus: only the restaurant owner (or an admin) may set the new fields,
-- and the status timestamps are stamped here so the client cannot fake them.
CREATE OR REPLACE FUNCTION public.food_orders_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE is_owner boolean;
BEGIN
  new.updated_at := now();
  IF public.is_gambasket_admin() THEN RETURN new; END IF;
  SELECT EXISTS(SELECT 1 FROM public.restaurants r WHERE r.id = old.restaurant_id AND r.owner_id = auth.uid()) INTO is_owner;
  new.restaurant_id := old.restaurant_id; new.customer_id := old.customer_id; new.items := old.items;
  new.subtotal := old.subtotal; new.delivery_fee := old.delivery_fee; new.total := old.total; new.code := old.code;
  new.customer_name := old.customer_name; new.customer_phone := old.customer_phone; new.address := old.address; new.note := old.note; new.fulfilment := old.fulfilment;
  new.accepted_at := old.accepted_at; new.ready_at := old.ready_at; new.completed_at := old.completed_at;
  IF NOT is_owner THEN
    new.prep_minutes := old.prep_minutes; new.decline_reason := old.decline_reason;
    IF new.status <> 'cancelled' THEN new.status := old.status; END IF;
  END IF;
  IF new.status IS DISTINCT FROM old.status THEN
    IF new.status IN ('accepted','preparing') AND new.accepted_at IS NULL THEN new.accepted_at := now(); END IF;
    IF new.status = 'ready' AND new.ready_at IS NULL THEN new.ready_at := now(); END IF;
    IF new.status IN ('completed','cancelled') AND new.completed_at IS NULL THEN new.completed_at := now(); END IF;
  END IF;
  RETURN new;
END $$;

-- Owner sales report: daily totals, top meals, busiest hours. Cancelled orders are not counted as sales.
CREATE OR REPLACE FUNCTION public.restaurant_sales_report(p_restaurant uuid, p_days int DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d int := LEAST(GREATEST(COALESCE(p_days,30),1),365); since timestamptz; res jsonb;
BEGIN
  IF NOT (COALESCE(public.is_gambasket_admin(), false) OR EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant AND r.owner_id = auth.uid())) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  since := date_trunc('day', now()) - ((d - 1) || ' days')::interval;
  SELECT jsonb_build_object(
    'days', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', g::date, 'orders', COALESCE(x.n,0), 'sales', COALESCE(x.s,0)) ORDER BY g)
        FROM generate_series(since::date, now()::date, interval '1 day') g
        LEFT JOIN (SELECT created_at::date AS day, count(*) AS n, sum(total) AS s FROM public.food_orders WHERE restaurant_id = p_restaurant AND created_at >= since AND status <> 'cancelled' GROUP BY 1) x ON x.day = g::date), '[]'::jsonb),
    'top', COALESCE((SELECT jsonb_agg(t) FROM (SELECT i->>'name' AS name, sum(COALESCE((i->>'quantity')::numeric,(i->>'qty')::numeric,1)) AS qty,
        sum(COALESCE((i->>'price')::numeric,0) * COALESCE((i->>'quantity')::numeric,(i->>'qty')::numeric,1)) AS sales
        FROM public.food_orders o, jsonb_array_elements(o.items) i WHERE o.restaurant_id = p_restaurant AND o.created_at >= since AND o.status <> 'cancelled'
        GROUP BY 1 ORDER BY 2 DESC LIMIT 8) t), '[]'::jsonb),
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object('h', h, 'orders', COALESCE(c.n,0)) ORDER BY h) FROM generate_series(0,23) h
        LEFT JOIN (SELECT extract(hour FROM created_at)::int AS h, count(*) AS n FROM public.food_orders WHERE restaurant_id = p_restaurant AND created_at >= since AND status <> 'cancelled' GROUP BY 1) c USING (h)), '[]'::jsonb),
    'totals', (SELECT jsonb_build_object('orders', count(*) FILTER (WHERE status <> 'cancelled'), 'sales', COALESCE(sum(total) FILTER (WHERE status <> 'cancelled'),0),
        'cancelled', count(*) FILTER (WHERE status = 'cancelled'), 'delivery', count(*) FILTER (WHERE status <> 'cancelled' AND fulfilment = 'delivery'),
        'pickup', count(*) FILTER (WHERE status <> 'cancelled' AND fulfilment = 'pickup'),
        'avg_prep_minutes', round(avg(extract(epoch FROM (ready_at - accepted_at)) / 60) FILTER (WHERE ready_at IS NOT NULL AND accepted_at IS NOT NULL))::int)
        FROM public.food_orders WHERE restaurant_id = p_restaurant AND created_at >= since))
  INTO res;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.restaurant_sales_report(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restaurant_sales_report(uuid, int) TO authenticated;
