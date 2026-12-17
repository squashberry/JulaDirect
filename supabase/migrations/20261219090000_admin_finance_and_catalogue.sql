-- Admin Finance report and Catalogue editor.
-- Finance reads the immutable double-entry ledger (platform_commission account) plus paid orders and payouts.
-- Catalogue: admin-only list / edit / bulk RPCs with an edit history row per change (product_listing_edits).

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_finance_report(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days,30),1),366);
  v_from timestamptz := date_trunc('day', now()) - ((LEAST(GREATEST(COALESCE(p_days,30),1),366) - 1) || ' days')::interval;
  v_prev_from timestamptz := date_trunc('day', now()) - ((2 * LEAST(GREATEST(COALESCE(p_days,30),1),366) - 1) || ' days')::interval;
  o jsonb; c jsonb; l jsonb; pay jsonb; series jsonb; top jsonb; rate numeric;
BEGIN
  IF NOT COALESCE(public.is_gambasket_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;

  SELECT jsonb_build_object(
    'paid_orders', count(*) FILTER (WHERE payment_status = 'paid' AND created_at >= v_from),
    'gross', COALESCE(sum(total) FILTER (WHERE payment_status = 'paid' AND created_at >= v_from),0),
    'merchandise', COALESCE(sum(subtotal) FILTER (WHERE payment_status = 'paid' AND created_at >= v_from),0),
    'delivery_fees', COALESCE(sum(delivery_fee) FILTER (WHERE payment_status = 'paid' AND created_at >= v_from),0),
    'refunded', COALESCE(sum(total) FILTER (WHERE payment_status = 'refunded' AND created_at >= v_from),0),
    'refunded_orders', count(*) FILTER (WHERE payment_status = 'refunded' AND created_at >= v_from),
    'prev_gross', COALESCE(sum(total) FILTER (WHERE payment_status = 'paid' AND created_at >= v_prev_from AND created_at < v_from),0),
    'prev_orders', count(*) FILTER (WHERE payment_status = 'paid' AND created_at >= v_prev_from AND created_at < v_from),
    'cod_expected', COALESCE(sum(total) FILTER (WHERE payment_status = 'pending' AND payment_method = 'cash_on_delivery' AND order_status NOT IN ('cancelled','refunded','failed')),0)
  ) INTO o FROM public.orders WHERE created_at >= v_prev_from OR (payment_status = 'pending' AND payment_method = 'cash_on_delivery');

  SELECT jsonb_build_object(
    'earned', COALESCE(sum(e.credit) FILTER (WHERE e.created_at >= v_from AND e.account_code = 'platform_commission'),0),
    'reversed', COALESCE(sum(e.debit) FILTER (WHERE e.created_at >= v_from AND e.account_code = 'platform_commission'),0),
    'prev_net', COALESCE(sum(e.credit - e.debit) FILTER (WHERE e.created_at >= v_prev_from AND e.created_at < v_from AND e.account_code = 'platform_commission'),0),
    'delivery_cost', COALESCE(sum(e.credit - e.debit) FILTER (WHERE e.created_at >= v_from AND e.account_code = 'delivery_payable'),0)
  ) INTO c FROM public.seller_wallet_ledger_entries e WHERE e.account_code IN ('platform_commission','delivery_payable');

  SELECT jsonb_build_object(
    'seller_pending', COALESCE(sum(credit - debit) FILTER (WHERE account_code = 'seller_pending'),0),
    'seller_available', COALESCE(sum(credit - debit) FILTER (WHERE account_code = 'seller_available'),0),
    'seller_in_transit', COALESCE(sum(credit - debit) FILTER (WHERE account_code = 'seller_payout_in_transit'),0),
    'seller_reserve', COALESCE(sum(credit - debit) FILTER (WHERE account_code = 'seller_reserve'),0),
    'delivery_payable', COALESCE(sum(credit - debit) FILTER (WHERE account_code = 'delivery_payable'),0),
    'gateway_clearing', COALESCE(sum(debit - credit) FILTER (WHERE account_code = 'gateway_clearing'),0)
  ) INTO l FROM public.seller_wallet_ledger_entries;

  SELECT jsonb_build_object(
    'completed',
      COALESCE((SELECT sum(amount) FROM public.payout_requests WHERE status = 'completed' AND updated_at >= v_from),0)
      + COALESCE((SELECT sum(amount) FROM public.seller_payout_requests WHERE status = 'succeeded' AND updated_at >= v_from),0),
    'waiting',
      COALESCE((SELECT sum(amount) FROM public.payout_requests WHERE status IN ('pending','approved','processing')),0)
      + COALESCE((SELECT sum(amount) FROM public.seller_payout_requests WHERE status IN ('requested','processing')),0),
    'waiting_count',
      COALESCE((SELECT count(*) FROM public.payout_requests WHERE status IN ('pending','approved','processing')),0)
      + COALESCE((SELECT count(*) FROM public.seller_payout_requests WHERE status IN ('requested','processing')),0),
    'seller_waiting',
      COALESCE((SELECT sum(amount) FROM public.seller_payout_requests WHERE status IN ('requested','processing')),0),
    'worker_waiting',
      COALESCE((SELECT sum(amount) FROM public.payout_requests WHERE status IN ('pending','approved','processing')),0)
  ) INTO pay;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM-DD'), 'gross', COALESCE(x.gross,0), 'commission', COALESCE(y.comm,0)) ORDER BY g.d), '[]'::jsonb) INTO series
  FROM generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') AS g(d)
  LEFT JOIN (SELECT date_trunc('day', created_at) d, sum(total) gross FROM public.orders WHERE payment_status = 'paid' AND created_at >= v_from GROUP BY 1) x ON x.d = g.d
  LEFT JOIN (SELECT date_trunc('day', created_at) d, sum(credit - debit) comm FROM public.seller_wallet_ledger_entries WHERE account_code = 'platform_commission' AND created_at >= v_from GROUP BY 1) y ON y.d = g.d;

  SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'sales')::numeric DESC), '[]'::jsonb) INTO top FROM (
    SELECT jsonb_build_object('seller_id', e.account_owner_id, 'name', COALESCE(NULLIF(trim(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')),''), p.email, 'Seller'), 'sales', sum(e.credit - e.debit)) AS t
    FROM public.seller_wallet_ledger_entries e JOIN public.seller_wallet_ledger_batches b ON b.id = e.batch_id AND b.source_type IN ('payment','refund')
    LEFT JOIN public.profiles p ON p.id = e.account_owner_id
    WHERE e.account_code = 'seller_pending' AND e.created_at >= v_from AND e.account_owner_id IS NOT NULL
    GROUP BY e.account_owner_id, p.first_name, p.last_name, p.email HAVING sum(e.credit - e.debit) > 0 ORDER BY sum(e.credit - e.debit) DESC LIMIT 8) s;

  SELECT commission_rate INTO rate FROM public.gambasket_finance_settings WHERE id = 1;
  RETURN jsonb_build_object('days', v_days, 'from', v_from, 'commission_rate', rate, 'orders', o, 'commission', c, 'liabilities', l, 'payouts', pay, 'series', series, 'top_sellers', top);
END
$fn$;
REVOKE ALL ON FUNCTION public.admin_finance_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_finance_report(integer) TO authenticated;

-- ---------------------------------------------------------------- catalogue
CREATE OR REPLACE FUNCTION public.admin_catalog_list(p_q text DEFAULT NULL, p_status text DEFAULT NULL, p_category text DEFAULT NULL, p_sort text DEFAULT 'newest', p_limit integer DEFAULT 40, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE v_q text := NULLIF(btrim(COALESCE(p_q,'')),''); v_lim integer := LEAST(GREATEST(COALESCE(p_limit,40),1),100); v_off integer := GREATEST(COALESCE(p_offset,0),0); v_total bigint; v_rows jsonb; v_counts jsonb;
BEGIN
  IF NOT COALESCE(public.is_gambasket_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT count(*) INTO v_total FROM public.products pr LEFT JOIN public.profiles s ON s.id = pr.seller_id
   WHERE (p_status IS NULL OR p_status = '' OR pr.status = p_status) AND (p_category IS NULL OR p_category = '' OR pr.category_id = p_category)
     AND (v_q IS NULL OR pr.title ILIKE '%' || v_q || '%' OR s.email ILIKE '%' || v_q || '%' OR (COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')) ILIKE '%' || v_q || '%' OR pr.id::text = v_q);
  SELECT COALESCE(jsonb_agg(r), '[]'::jsonb) INTO v_rows FROM (
    SELECT jsonb_build_object('id',pr.id,'title',pr.title,'price',pr.price,'stock',pr.stock,'status',pr.status,'category_id',pr.category_id,'seller_id',pr.seller_id,
        'seller_name',COALESCE(NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')),''), s.email, 'Unknown'),'main_image',pr.main_image,'is_featured',COALESCE(pr.is_featured,false),
        'views',pr.views_count,'sales',pr.sales_count,'created_at',pr.created_at,'updated_at',pr.updated_at) AS r
    FROM public.products pr LEFT JOIN public.profiles s ON s.id = pr.seller_id
    WHERE (p_status IS NULL OR p_status = '' OR pr.status = p_status) AND (p_category IS NULL OR p_category = '' OR pr.category_id = p_category)
      AND (v_q IS NULL OR pr.title ILIKE '%' || v_q || '%' OR s.email ILIKE '%' || v_q || '%' OR (COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')) ILIKE '%' || v_q || '%' OR pr.id::text = v_q)
    ORDER BY CASE WHEN p_sort = 'price_high' THEN pr.price END DESC NULLS LAST, CASE WHEN p_sort = 'price_low' THEN pr.price END ASC NULLS LAST,
             CASE WHEN p_sort = 'stock_low' THEN pr.stock END ASC NULLS LAST, CASE WHEN p_sort = 'sales' THEN pr.sales_count END DESC NULLS LAST, pr.created_at DESC
    LIMIT v_lim OFFSET v_off) q;
  SELECT COALESCE(jsonb_object_agg(status, n), '{}'::jsonb) INTO v_counts FROM (SELECT status, count(*) n FROM public.products GROUP BY status) c;
  RETURN jsonb_build_object('total', v_total, 'rows', v_rows, 'counts', v_counts);
END
$fn$;

CREATE OR REPLACE FUNCTION public.admin_catalog_update(p_product_id uuid, p_changes jsonb, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE p public.products%ROWTYPE; v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := ARRAY[]::text[]; k text; v_title text; v_cat text;
BEGIN
  IF NOT COALESCE(public.is_gambasket_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' OR p_changes = '{}'::jsonb THEN RAISE EXCEPTION 'Nothing to change'; END IF;
  FOR k IN SELECT jsonb_object_keys(p_changes) LOOP
    IF k NOT IN ('title','description','price','stock','status','category_id','is_featured','rejection_reason') THEN RAISE EXCEPTION 'Field % cannot be edited here', k; END IF;
  END LOOP;
  SELECT * INTO p FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

  IF p_changes ? 'title' THEN v_title := btrim(p_changes->>'title'); IF char_length(v_title) < 3 OR char_length(v_title) > 120 THEN RAISE EXCEPTION 'Title must be 3 to 120 characters'; END IF;
    IF v_title IS DISTINCT FROM p.title THEN v_before := v_before || jsonb_build_object('title',p.title); v_after := v_after || jsonb_build_object('title',v_title); v_fields := array_append(v_fields, 'title'); END IF; END IF;
  IF p_changes ? 'description' THEN IF char_length(COALESCE(p_changes->>'description','')) > 4000 THEN RAISE EXCEPTION 'Description is too long (4000 characters)'; END IF;
    IF btrim(COALESCE(p_changes->>'description','')) IS DISTINCT FROM COALESCE(p.description,'') THEN v_before := v_before || jsonb_build_object('description',p.description); v_after := v_after || jsonb_build_object('description',btrim(p_changes->>'description')); v_fields := array_append(v_fields, 'description'); END IF; END IF;
  IF p_changes ? 'price' THEN IF (p_changes->>'price')::numeric < 0 THEN RAISE EXCEPTION 'Price cannot be negative'; END IF;
    IF (p_changes->>'price')::numeric IS DISTINCT FROM p.price THEN v_before := v_before || jsonb_build_object('price',p.price); v_after := v_after || jsonb_build_object('price',(p_changes->>'price')::numeric); v_fields := array_append(v_fields, 'price'); END IF; END IF;
  IF p_changes ? 'stock' THEN IF (p_changes->>'stock')::integer < 0 THEN RAISE EXCEPTION 'Stock cannot be negative'; END IF;
    IF (p_changes->>'stock')::integer IS DISTINCT FROM p.stock THEN v_before := v_before || jsonb_build_object('stock',p.stock); v_after := v_after || jsonb_build_object('stock',(p_changes->>'stock')::integer); v_fields := array_append(v_fields, 'stock'); END IF; END IF;
  IF p_changes ? 'status' THEN IF p_changes->>'status' NOT IN ('draft','pending_review','approved','rejected','suspended') THEN RAISE EXCEPTION 'Unknown status'; END IF;
    IF p_changes->>'status' IS DISTINCT FROM p.status THEN v_before := v_before || jsonb_build_object('status',p.status); v_after := v_after || jsonb_build_object('status',p_changes->>'status'); v_fields := array_append(v_fields, 'status'); END IF; END IF;
  IF p_changes ? 'category_id' THEN v_cat := NULLIF(p_changes->>'category_id','');
    IF v_cat IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.categories WHERE id = v_cat) THEN RAISE EXCEPTION 'Unknown category'; END IF;
    IF v_cat IS DISTINCT FROM p.category_id THEN v_before := v_before || jsonb_build_object('category_id',p.category_id); v_after := v_after || jsonb_build_object('category_id',v_cat); v_fields := array_append(v_fields, 'category_id'); END IF; END IF;
  IF p_changes ? 'is_featured' THEN IF (p_changes->>'is_featured')::boolean IS DISTINCT FROM COALESCE(p.is_featured,false) THEN v_before := v_before || jsonb_build_object('is_featured',COALESCE(p.is_featured,false)); v_after := v_after || jsonb_build_object('is_featured',(p_changes->>'is_featured')::boolean); v_fields := array_append(v_fields, 'is_featured'); END IF; END IF;
  IF p_changes ? 'rejection_reason' THEN IF NULLIF(btrim(p_changes->>'rejection_reason'),'') IS DISTINCT FROM p.rejection_reason THEN v_before := v_before || jsonb_build_object('rejection_reason',p.rejection_reason); v_after := v_after || jsonb_build_object('rejection_reason',NULLIF(btrim(p_changes->>'rejection_reason'),'')); v_fields := array_append(v_fields, 'rejection_reason'); END IF; END IF;

  IF array_length(v_fields,1) IS NULL THEN RETURN jsonb_build_object('changed', false); END IF;
  UPDATE public.products SET
    title = COALESCE(v_after->>'title', title), description = CASE WHEN v_after ? 'description' THEN v_after->>'description' ELSE description END,
    price = COALESCE((v_after->>'price')::numeric, price), stock = COALESCE((v_after->>'stock')::integer, stock), status = COALESCE(v_after->>'status', status),
    category_id = CASE WHEN v_after ? 'category_id' THEN v_after->>'category_id' ELSE category_id END, is_featured = COALESCE((v_after->>'is_featured')::boolean, is_featured),
    rejection_reason = CASE WHEN v_after ? 'rejection_reason' THEN v_after->>'rejection_reason' ELSE rejection_reason END, updated_at = now()
  WHERE id = p_product_id;
  INSERT INTO public.product_listing_edits(product_id, editor_id, fields, before, after, ai_assisted, note) VALUES (p_product_id, auth.uid(), v_fields, v_before, v_after, false, COALESCE(NULLIF(btrim(p_note),''), 'Catalogue edit by admin'));
  RETURN jsonb_build_object('changed', true, 'fields', to_jsonb(v_fields));
END
$fn$;

CREATE OR REPLACE FUNCTION public.admin_catalog_bulk(p_ids uuid[], p_action text, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE v_n integer := 0; v_id uuid; v_changes jsonb; r jsonb;
BEGIN
  IF NOT COALESCE(public.is_gambasket_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN RAISE EXCEPTION 'Pick at least one product'; END IF;
  IF cardinality(p_ids) > 200 THEN RAISE EXCEPTION 'Pick 200 products or fewer at a time'; END IF;
  v_changes := CASE p_action WHEN 'approve' THEN '{"status":"approved","rejection_reason":null}'::jsonb WHEN 'suspend' THEN '{"status":"suspended"}'::jsonb
    WHEN 'reject' THEN jsonb_build_object('status','rejected','rejection_reason',COALESCE(NULLIF(btrim(p_reason),''),'Does not meet JulaDirect listing rules'))
    WHEN 'draft' THEN '{"status":"draft"}'::jsonb WHEN 'feature' THEN '{"is_featured":true}'::jsonb WHEN 'unfeature' THEN '{"is_featured":false}'::jsonb ELSE NULL END;
  IF v_changes IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  FOREACH v_id IN ARRAY p_ids LOOP
    r := public.admin_catalog_update(v_id, v_changes, 'Bulk ' || p_action);
    IF COALESCE((r->>'changed')::boolean,false) THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('changed', v_n, 'requested', cardinality(p_ids));
END
$fn$;

REVOKE ALL ON FUNCTION public.admin_catalog_list(text,text,text,text,integer,integer), public.admin_catalog_update(uuid,jsonb,text), public.admin_catalog_bulk(uuid[],text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_catalog_list(text,text,text,text,integer,integer), public.admin_catalog_update(uuid,jsonb,text), public.admin_catalog_bulk(uuid[],text,text) TO authenticated;

COMMIT;
