-- Admin Analytics: one read-only report that powers admin/analytics.html.
-- Every section runs in its own block, so a table that does not exist yet (affiliates, food, ...) returns
-- {"error": "..."} for that card only and never fails the whole report.

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_analytics_report(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days,30),1),366);
  v_from timestamptz := date_trunc('day', now()) - ((LEAST(GREATEST(COALESCE(p_days,30),1),366) - 1) || ' days')::interval;
  v_prev timestamptz := date_trunc('day', now()) - ((2 * LEAST(GREATEST(COALESCE(p_days,30),1),366) - 1) || ' days')::interval;
  r jsonb := '{}'::jsonb;
  x jsonb;
BEGIN
  IF NOT COALESCE(public.is_gambasket_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;

  r := jsonb_build_object('days', v_days, 'from', v_from, 'generated_at', now());

  -- Headline numbers with the previous period beside them
  BEGIN
    SELECT jsonb_build_object(
      'gross',        COALESCE(SUM(total) FILTER (WHERE payment_status='paid' AND created_at >= v_from),0),
      'gross_prev',   COALESCE(SUM(total) FILTER (WHERE payment_status='paid' AND created_at >= v_prev AND created_at < v_from),0),
      'orders',       COUNT(*) FILTER (WHERE created_at >= v_from),
      'orders_prev',  COUNT(*) FILTER (WHERE created_at >= v_prev AND created_at < v_from),
      'paid',         COUNT(*) FILTER (WHERE payment_status='paid' AND created_at >= v_from),
      'paid_prev',    COUNT(*) FILTER (WHERE payment_status='paid' AND created_at >= v_prev AND created_at < v_from),
      'cancelled',    COUNT(*) FILTER (WHERE order_status='cancelled' AND created_at >= v_from),
      'refunded',     COUNT(*) FILTER (WHERE payment_status='refunded' AND created_at >= v_from),
      'delivery_fees',COALESCE(SUM(delivery_fee) FILTER (WHERE payment_status='paid' AND created_at >= v_from),0),
      'buyers',       COUNT(DISTINCT buyer_id) FILTER (WHERE created_at >= v_from),
      'buyers_prev',  COUNT(DISTINCT buyer_id) FILTER (WHERE created_at >= v_prev AND created_at < v_from)
    ) INTO x FROM public.orders;
    r := r || jsonb_build_object('summary', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('summary', jsonb_build_object('error', SQLERRM));
  END;

  -- Daily series: revenue, orders, new accounts
  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM-DD'), 'gross', COALESCE(o.gross,0), 'orders', COALESCE(o.n,0), 'users', COALESCE(u.n,0)) ORDER BY g.d),'[]'::jsonb)
      INTO x
      FROM generate_series(v_from::date, now()::date, interval '1 day') g(d)
      LEFT JOIN (SELECT created_at::date d, COUNT(*) n, SUM(total) FILTER (WHERE payment_status='paid') gross
                   FROM public.orders WHERE created_at >= v_from GROUP BY 1) o ON o.d = g.d::date
      LEFT JOIN (SELECT created_at::date d, COUNT(*) n FROM public.profiles WHERE created_at >= v_from GROUP BY 1) u ON u.d = g.d::date;
    r := r || jsonb_build_object('series', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('series', jsonb_build_object('error', SQLERRM));
  END;

  -- Orders by status and by payment method
  BEGIN
    SELECT jsonb_build_object(
      'by_status', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', s, 'n', n) ORDER BY n DESC) FROM (SELECT COALESCE(order_status,'unknown') s, COUNT(*) n FROM public.orders WHERE created_at >= v_from GROUP BY 1) a),'[]'::jsonb),
      'by_method', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', s, 'n', n, 'gross', g) ORDER BY n DESC) FROM (SELECT COALESCE(payment_method,'unknown') s, COUNT(*) n, COALESCE(SUM(total) FILTER (WHERE payment_status='paid'),0) g FROM public.orders WHERE created_at >= v_from GROUP BY 1) a),'[]'::jsonb),
      'by_fulfilment', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', s, 'n', n) ORDER BY n DESC) FROM (SELECT COALESCE(fulfillment_type,'unknown') s, COUNT(*) n FROM public.orders WHERE created_at >= v_from GROUP BY 1) a),'[]'::jsonb)
    ) INTO x;
    r := r || jsonb_build_object('orders', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('orders', jsonb_build_object('error', SQLERRM));
  END;

  -- Conversion funnel
  BEGIN
    SELECT jsonb_build_object(
      'carts',     (SELECT COUNT(DISTINCT user_id) FROM public.cart_items WHERE created_at >= v_from),
      'wishlists', (SELECT COUNT(DISTINCT user_id) FROM public.wishlist_items WHERE created_at >= v_from),
      'placed',    (SELECT COUNT(DISTINCT buyer_id) FROM public.orders WHERE created_at >= v_from),
      'paid',      (SELECT COUNT(DISTINCT buyer_id) FROM public.orders WHERE created_at >= v_from AND payment_status='paid'),
      'delivered', (SELECT COUNT(DISTINCT buyer_id) FROM public.orders WHERE created_at >= v_from AND order_status IN ('delivered','completed'))
    ) INTO x;
    r := r || jsonb_build_object('funnel', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('funnel', jsonb_build_object('error', SQLERRM));
  END;

  -- Accounts
  BEGIN
    SELECT jsonb_build_object(
      'total',   (SELECT COUNT(*) FROM public.profiles),
      'new',     (SELECT COUNT(*) FROM public.profiles WHERE created_at >= v_from),
      'new_prev',(SELECT COUNT(*) FROM public.profiles WHERE created_at >= v_prev AND created_at < v_from),
      'inactive',(SELECT COUNT(*) FROM public.profiles WHERE is_active = false),
      'by_role', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', role_id, 'n', n) ORDER BY n DESC) FROM (SELECT role_id, COUNT(DISTINCT user_id) n FROM public.user_roles WHERE is_active GROUP BY 1) a),'[]'::jsonb),
      'by_country', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', k, 'n', n) ORDER BY n DESC) FROM (SELECT COALESCE(NULLIF(country,''),'Unknown') k, COUNT(*) n FROM public.profiles GROUP BY 1 ORDER BY 2 DESC LIMIT 8) a),'[]'::jsonb)
    ) INTO x;
    r := r || jsonb_build_object('users', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('users', jsonb_build_object('error', SQLERRM));
  END;

  -- Sellers and stores
  BEGIN
    SELECT jsonb_build_object(
      'stores',  (SELECT COUNT(*) FROM public.stores),
      'active',  (SELECT COUNT(*) FROM public.stores WHERE is_active),
      'verified',(SELECT COUNT(*) FROM public.stores WHERE is_verified),
      'selling', (SELECT COUNT(DISTINCT seller_id) FROM public.orders WHERE created_at >= v_from AND payment_status='paid'),
      'pending_applications', (SELECT COUNT(*) FROM public.seller_applications WHERE status='pending'),
      'top', COALESCE((SELECT jsonb_agg(t ORDER BY (t->>'gross')::numeric DESC) FROM (
          SELECT jsonb_build_object('id', o.seller_id, 'name', COALESCE(s.name, p.first_name || ' ' || COALESCE(p.last_name,''), 'Seller'), 'orders', COUNT(*), 'gross', COALESCE(SUM(o.total),0)) t
            FROM public.orders o
            LEFT JOIN public.stores s ON s.seller_id = o.seller_id
            LEFT JOIN public.profiles p ON p.id = o.seller_id
           WHERE o.created_at >= v_from AND o.payment_status='paid'
           GROUP BY o.seller_id, s.name, p.first_name, p.last_name
           ORDER BY SUM(o.total) DESC LIMIT 8) q),'[]'::jsonb)
    ) INTO x;
    r := r || jsonb_build_object('sellers', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('sellers', jsonb_build_object('error', SQLERRM));
  END;

  -- Catalogue
  BEGIN
    SELECT jsonb_build_object(
      'total',    (SELECT COUNT(*) FROM public.products),
      'approved', (SELECT COUNT(*) FROM public.products WHERE status='approved'),
      'pending',  (SELECT COUNT(*) FROM public.products WHERE status='pending_review'),
      'rejected', (SELECT COUNT(*) FROM public.products WHERE status='rejected'),
      'suspended',(SELECT COUNT(*) FROM public.products WHERE status='suspended'),
      'out_of_stock', (SELECT COUNT(*) FROM public.products WHERE status='approved' AND COALESCE(stock,0) <= 0),
      'low_stock',    (SELECT COUNT(*) FROM public.products WHERE status='approved' AND COALESCE(stock,0) BETWEEN 1 AND 5),
      'new',      (SELECT COUNT(*) FROM public.products WHERE created_at >= v_from),
      'top', COALESCE((SELECT jsonb_agg(t ORDER BY (t->>'units')::numeric DESC) FROM (
          SELECT jsonb_build_object('id', oi.product_id, 'title', MAX(oi.title), 'units', SUM(oi.quantity), 'gross', SUM(oi.subtotal)) t
            FROM public.order_items oi JOIN public.orders o ON o.id = oi.order_id
           WHERE o.created_at >= v_from AND o.payment_status='paid'
           GROUP BY oi.product_id ORDER BY SUM(oi.quantity) DESC LIMIT 8) q),'[]'::jsonb),
      'most_viewed', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'title', title, 'views', COALESCE(views_count,0), 'sales', COALESCE(sales_count,0))) FROM (
          SELECT id, title, views_count, sales_count FROM public.products WHERE status='approved' ORDER BY COALESCE(views_count,0) DESC LIMIT 6) q),'[]'::jsonb)
    ) INTO x;
    r := r || jsonb_build_object('products', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('products', jsonb_build_object('error', SQLERRM));
  END;

  -- Revenue by category
  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('k', k, 'units', u, 'gross', g) ORDER BY g DESC),'[]'::jsonb) INTO x FROM (
      SELECT COALESCE(c.name,'Uncategorised') k, SUM(oi.quantity) u, SUM(oi.subtotal) g
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.products p ON p.id = oi.product_id
        LEFT JOIN public.categories c ON c.id = p.category_id
       WHERE o.created_at >= v_from AND o.payment_status='paid'
       GROUP BY 1 ORDER BY 3 DESC LIMIT 10) a;
    r := r || jsonb_build_object('categories', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('categories', jsonb_build_object('error', SQLERRM));
  END;

  -- Where orders are going
  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('k', k, 'n', n, 'gross', g) ORDER BY n DESC),'[]'::jsonb) INTO x FROM (
      SELECT COALESCE(NULLIF(delivery_region,''),'Not set') k, COUNT(*) n, COALESCE(SUM(total) FILTER (WHERE payment_status='paid'),0) g
        FROM public.orders WHERE created_at >= v_from GROUP BY 1 ORDER BY 2 DESC LIMIT 10) a;
    r := r || jsonb_build_object('regions', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('regions', jsonb_build_object('error', SQLERRM));
  END;

  -- Delivery performance
  BEGIN
    SELECT jsonb_build_object(
      'total',     COUNT(*) FILTER (WHERE created_at >= v_from),
      'delivered', COUNT(*) FILTER (WHERE created_at >= v_from AND status='delivered'),
      'in_flight', COUNT(*) FILTER (WHERE status IN ('assigned','picked_up','out_for_delivery')),
      'unassigned',COUNT(*) FILTER (WHERE status='pending'),
      'avg_minutes', ROUND(AVG(EXTRACT(EPOCH FROM (delivered_at - picked_up_at))/60) FILTER (WHERE delivered_at IS NOT NULL AND picked_up_at IS NOT NULL AND created_at >= v_from)::numeric,1),
      'avg_assign_minutes', ROUND(AVG(EXTRACT(EPOCH FROM (assigned_at - created_at))/60) FILTER (WHERE assigned_at IS NOT NULL AND created_at >= v_from)::numeric,1),
      'couriers',  COUNT(DISTINCT assigned_worker_id) FILTER (WHERE created_at >= v_from),
      'by_status', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', s, 'n', n) ORDER BY n DESC) FROM (SELECT status s, COUNT(*) n FROM public.delivery_requests WHERE created_at >= v_from GROUP BY 1) a),'[]'::jsonb)
    ) INTO x FROM public.delivery_requests;
    r := r || jsonb_build_object('delivery', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('delivery', jsonb_build_object('error', SQLERRM));
  END;

  -- Support, reports and reviews
  BEGIN
    SELECT jsonb_build_object(
      'messages',      (SELECT COUNT(*) FROM public.messages WHERE created_at >= v_from),
      'conversations', (SELECT COUNT(*) FROM public.conversations WHERE created_at >= v_from),
      'reports_open',  (SELECT COUNT(*) FROM public.reports WHERE status IN ('open','pending')),
      'reports_new',   (SELECT COUNT(*) FROM public.reports WHERE created_at >= v_from),
      'reports_by_reason', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', k, 'n', n) ORDER BY n DESC) FROM (SELECT COALESCE(reason,'other') k, COUNT(*) n FROM public.reports WHERE created_at >= v_from GROUP BY 1 LIMIT 6) a),'[]'::jsonb)
    ) INTO x;
    r := r || jsonb_build_object('support', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('support', jsonb_build_object('error', SQLERRM));
  END;

  BEGIN
    SELECT jsonb_build_object(
      'count', COUNT(*) FILTER (WHERE created_at >= v_from),
      'avg',   ROUND(AVG(rating) FILTER (WHERE created_at >= v_from)::numeric,2),
      'dist',  COALESCE((SELECT jsonb_agg(jsonb_build_object('k', s, 'n', COALESCE(n,0)) ORDER BY s DESC) FROM generate_series(1,5) s LEFT JOIN (SELECT rating, COUNT(*) n FROM public.reviews WHERE created_at >= v_from GROUP BY 1) q ON q.rating = s),'[]'::jsonb)
    ) INTO x FROM public.reviews;
    r := r || jsonb_build_object('reviews', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('reviews', jsonb_build_object('error', SQLERRM));
  END;

  -- Money out: payouts and wallets
  BEGIN
    SELECT jsonb_build_object(
      'pending_count',  COUNT(*) FILTER (WHERE status IN ('pending','processing')),
      'pending_amount', COALESCE(SUM(amount) FILTER (WHERE status IN ('pending','processing')),0),
      'paid_amount',    COALESCE(SUM(amount) FILTER (WHERE status='completed' AND created_at >= v_from),0),
      'by_role', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', k, 'n', n, 'amount', a) ORDER BY a DESC) FROM (SELECT COALESCE(role_name,'other') k, COUNT(*) n, SUM(amount) a FROM public.payout_requests WHERE created_at >= v_from GROUP BY 1) q),'[]'::jsonb)
    ) INTO x FROM public.payout_requests;
    r := r || jsonb_build_object('payouts', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('payouts', jsonb_build_object('error', SQLERRM));
  END;

  -- Gift cards
  BEGIN
    SELECT jsonb_build_object(
      'issued',       COUNT(*) FILTER (WHERE created_at >= v_from),
      'issued_value', COALESCE(SUM(initial_amount) FILTER (WHERE created_at >= v_from),0),
      'outstanding',  COALESCE(SUM(balance) FILTER (WHERE status='active'),0),
      'active',       COUNT(*) FILTER (WHERE status='active')
    ) INTO x FROM public.gift_cards;
    r := r || jsonb_build_object('giftcards', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('giftcards', jsonb_build_object('error', SQLERRM));
  END;

  -- Food orders
  BEGIN
    SELECT jsonb_build_object(
      'orders', COUNT(*) FILTER (WHERE created_at >= v_from),
      'gross',  COALESCE(SUM(total) FILTER (WHERE created_at >= v_from AND status NOT IN ('cancelled','rejected')),0),
      'restaurants', COUNT(DISTINCT restaurant_id) FILTER (WHERE created_at >= v_from)
    ) INTO x FROM public.food_orders;
    r := r || jsonb_build_object('food', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('food', jsonb_build_object('error', SQLERRM));
  END;

  -- Voice-note review queue
  BEGIN
    SELECT jsonb_build_object(
      'pending', COUNT(*) FILTER (WHERE status IN ('pending','submitted')),
      'total',   COUNT(*) FILTER (WHERE created_at >= v_from),
      'by_language', COALESCE((SELECT jsonb_agg(jsonb_build_object('k', k, 'n', n) ORDER BY n DESC) FROM (SELECT COALESCE(language,'other') k, COUNT(*) n FROM public.product_voice_notes WHERE created_at >= v_from GROUP BY 1) q),'[]'::jsonb)
    ) INTO x FROM public.product_voice_notes;
    r := r || jsonb_build_object('voice', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('voice', jsonb_build_object('error', SQLERRM));
  END;

  -- Affiliates (optional module)
  BEGIN
    IF to_regclass('public.affiliate_profiles') IS NULL THEN
      r := r || jsonb_build_object('affiliates', jsonb_build_object('missing', true));
    ELSE
      EXECUTE $q$SELECT jsonb_build_object('affiliates', COUNT(*)) FROM public.affiliate_profiles$q$ INTO x;
      r := r || jsonb_build_object('affiliates', x);
    END IF;
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('affiliates', jsonb_build_object('error', SQLERRM));
  END;

  -- When people order: weekday x hour
  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('dow', dow, 'hr', hr, 'n', n)),'[]'::jsonb) INTO x FROM (
      SELECT EXTRACT(dow FROM created_at)::int dow, EXTRACT(hour FROM created_at)::int hr, COUNT(*) n
        FROM public.orders WHERE created_at >= v_from GROUP BY 1,2) a;
    r := r || jsonb_build_object('heatmap', x);
  EXCEPTION WHEN OTHERS THEN r := r || jsonb_build_object('heatmap', jsonb_build_object('error', SQLERRM));
  END;

  RETURN r;
END
$fn$;

REVOKE ALL ON FUNCTION public.admin_analytics_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_analytics_report(integer) TO authenticated;

COMMIT;
