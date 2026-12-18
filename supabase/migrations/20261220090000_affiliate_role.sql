-- Affiliate as a real role: application + terms, admin review, refund/cancel reversal, analytics for the dashboard.
-- Additive: no existing affiliate function is replaced. Safe to re-run.

BEGIN;

-- ---------------------------------------------------------------- columns
ALTER TABLE public.affiliate_profiles
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS channels text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS audience text,
  ADD COLUMN IF NOT EXISTS about text,
  ADD COLUMN IF NOT EXISTS payout_method text,
  ADD COLUMN IF NOT EXISTS payout_account text,
  ADD COLUMN IF NOT EXISTS admin_note text;

ALTER TABLE public.affiliate_settings
  ADD COLUMN IF NOT EXISTS require_application boolean NOT NULL DEFAULT false;

-- Allow pending / rejected profiles.
DO $c$
DECLARE r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.affiliate_profiles'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%' AND pg_get_constraintdef(oid) ILIKE '%suspended%' LOOP
    EXECUTE format('ALTER TABLE public.affiliate_profiles DROP CONSTRAINT %I', r.conname);
  END LOOP;
  ALTER TABLE public.affiliate_profiles ADD CONSTRAINT affiliate_profiles_status_check CHECK (status IN ('active','pending','suspended','disabled','rejected'));
END
$c$;

-- When applications are required, a brand-new profile starts as pending instead of active.
CREATE OR REPLACE FUNCTION public.affiliate_new_profile_state()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF COALESCE((SELECT require_application FROM public.affiliate_settings LIMIT 1), false) THEN NEW.status := 'pending'; END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS affiliate_new_profile_state_trg ON public.affiliate_profiles;
CREATE TRIGGER affiliate_new_profile_state_trg BEFORE INSERT ON public.affiliate_profiles FOR EACH ROW EXECUTE FUNCTION public.affiliate_new_profile_state();

-- ---------------------------------------------------------------- affiliate: my status + apply
CREATE OR REPLACE FUNCTION public.affiliate_my_status()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE ap public.affiliate_profiles%ROWTYPE; s public.affiliate_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO s FROM public.affiliate_settings LIMIT 1;
  SELECT * INTO ap FROM public.affiliate_profiles WHERE user_id = auth.uid();
  RETURN jsonb_build_object(
    'enabled', COALESCE(s.enabled, true), 'require_application', COALESCE(s.require_application, false),
    'default_rate', s.default_commission_rate, 'minimum_payout', s.minimum_payout, 'attribution_days', s.attribution_days,
    'exists', ap.id IS NOT NULL, 'status', ap.status, 'code', ap.affiliate_code,
    'terms_accepted', ap.terms_accepted_at IS NOT NULL, 'applied', ap.applied_at IS NOT NULL,
    'note', CASE WHEN ap.status IN ('rejected','suspended') THEN ap.admin_note END,
    'payout_method', ap.payout_method, 'payout_account', ap.payout_account);
END
$fn$;

CREATE OR REPLACE FUNCTION public.affiliate_apply(p_channels text[], p_audience text, p_about text, p_payout_method text, p_payout_account text, p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE ap public.affiliate_profiles%ROWTYPE; v_req boolean; v_status text; v_ch text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT COALESCE(p_accept, false) THEN RAISE EXCEPTION 'You need to accept the affiliate terms'; END IF;
  IF p_payout_method IS NOT NULL AND p_payout_method NOT IN ('','wave','qmoney','afrimoney','bank_transfer') THEN RAISE EXCEPTION 'Unsupported payout method'; END IF;
  IF char_length(COALESCE(p_about,'')) > 600 OR char_length(COALESCE(p_audience,'')) > 120 OR char_length(COALESCE(p_payout_account,'')) > 120 THEN RAISE EXCEPTION 'One of the fields is too long'; END IF;
  v_ch := ARRAY(SELECT DISTINCT c FROM unnest(COALESCE(p_channels,'{}')) c WHERE c IN ('whatsapp','facebook','instagram','tiktok','youtube','x','website','friends','other') LIMIT 9);
  SELECT COALESCE(require_application,false) INTO v_req FROM public.affiliate_settings LIMIT 1;
  SELECT * INTO ap FROM public.affiliate_profiles WHERE user_id = auth.uid();
  IF NOT FOUND THEN SELECT * INTO ap FROM public.get_or_create_affiliate_profile(); END IF;
  IF ap.status IN ('suspended','disabled','rejected') THEN RAISE EXCEPTION 'This affiliate account is not active. Contact JulaDirect support.'; END IF;
  v_status := CASE WHEN ap.status = 'active' THEN 'active' WHEN v_req THEN 'pending' ELSE 'active' END;
  UPDATE public.affiliate_profiles SET terms_accepted_at = COALESCE(terms_accepted_at, now()), applied_at = COALESCE(applied_at, now()), channels = v_ch,
    audience = NULLIF(btrim(p_audience),''), about = NULLIF(btrim(p_about),''), payout_method = NULLIF(p_payout_method,''), payout_account = NULLIF(btrim(p_payout_account),''),
    status = v_status, updated_at = now() WHERE id = ap.id;
  RETURN jsonb_build_object('status', v_status);
END
$fn$;

-- ---------------------------------------------------------------- affiliate: analytics for the dashboard
CREATE OR REPLACE FUNCTION public.affiliate_overview(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days,30),1),180); ap public.affiliate_profiles%ROWTYPE;
  v_from timestamptz; v_clicks bigint := 0; v_prev_clicks bigint := 0; v_series jsonb := '[]'::jsonb; v_top jsonb := '[]'::jsonb; v_lb jsonb := '[]'::jsonb; v_rank integer; v_cnt integer;
  v_orders integer; v_comm numeric; v_prev_comm numeric; v_pending numeric; v_approved numeric; v_paid numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO ap FROM public.affiliate_profiles WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Affiliate account not found'; END IF;
  v_from := date_trunc('day', now()) - ((v_days - 1) || ' days')::interval;

  BEGIN
    SELECT count(*) FILTER (WHERE created_at >= v_from), count(*) FILTER (WHERE created_at >= v_from - (v_days || ' days')::interval AND created_at < v_from) INTO v_clicks, v_prev_clicks FROM public.affiliate_clicks WHERE affiliate_id = ap.id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN v_clicks := 0; v_prev_clicks := 0; END;

  SELECT count(*) FILTER (WHERE created_at >= v_from AND status <> 'rejected'),
         COALESCE(sum(commission_amount) FILTER (WHERE created_at >= v_from AND status <> 'rejected'),0),
         COALESCE(sum(commission_amount) FILTER (WHERE created_at >= v_from - (v_days || ' days')::interval AND created_at < v_from AND status <> 'rejected'),0),
         COALESCE(sum(commission_amount) FILTER (WHERE status = 'pending'),0), COALESCE(sum(commission_amount) FILTER (WHERE status = 'approved'),0), COALESCE(sum(commission_amount) FILTER (WHERE status = 'paid'),0)
    INTO v_orders, v_comm, v_prev_comm, v_pending, v_approved, v_paid FROM public.affiliate_conversions WHERE affiliate_id = ap.id;

  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM-DD'), 'orders', COALESCE(c.n,0), 'commission', COALESCE(c.amt,0), 'clicks', COALESCE(k.n,0)) ORDER BY g.d), '[]'::jsonb) INTO v_series
    FROM generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') g(d)
    LEFT JOIN (SELECT date_trunc('day', created_at) d, count(*) n, sum(commission_amount) amt FROM public.affiliate_conversions WHERE affiliate_id = ap.id AND status <> 'rejected' AND created_at >= v_from GROUP BY 1) c ON c.d = g.d
    LEFT JOIN (SELECT date_trunc('day', created_at) d, count(*) n FROM public.affiliate_clicks WHERE affiliate_id = ap.id AND created_at >= v_from GROUP BY 1) k ON k.d = g.d;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM-DD'), 'orders', COALESCE(c.n,0), 'commission', COALESCE(c.amt,0), 'clicks', 0) ORDER BY g.d), '[]'::jsonb) INTO v_series
    FROM generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') g(d)
    LEFT JOIN (SELECT date_trunc('day', created_at) d, count(*) n, sum(commission_amount) amt FROM public.affiliate_conversions WHERE affiliate_id = ap.id AND status <> 'rejected' AND created_at >= v_from GROUP BY 1) c ON c.d = g.d;
  END;

  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_top FROM (
    SELECT jsonb_build_object('product_id', p.id, 'title', p.title, 'image', p.main_image, 'orders', count(c.id), 'commission', COALESCE(sum(c.commission_amount),0)) t
    FROM public.affiliate_conversions c JOIN public.affiliate_links l ON l.id = c.affiliate_link_id JOIN public.products p ON p.id = l.product_id
    WHERE c.affiliate_id = ap.id AND c.status <> 'rejected' AND c.created_at >= v_from GROUP BY p.id, p.title, p.main_image ORDER BY sum(c.commission_amount) DESC LIMIT 5) q;

  -- Monthly leaderboard (names shortened, nobody's earnings are shown).
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_lb FROM (
    SELECT jsonb_build_object('rank', row_number() OVER (ORDER BY n DESC, a.created_at), 'name', left(COALESCE(NULLIF(pr.first_name,''), NULLIF(a.display_name,''), 'Affiliate'), 1) || '***', 'orders', n, 'me', a.id = ap.id) t
    FROM (SELECT affiliate_id, count(*) n FROM public.affiliate_conversions WHERE status IN ('pending','approved','paid') AND created_at >= date_trunc('month', now()) GROUP BY 1) m
    JOIN public.affiliate_profiles a ON a.id = m.affiliate_id JOIN public.profiles pr ON pr.id = a.user_id ORDER BY n DESC, a.created_at LIMIT 5) q;
  SELECT r INTO v_rank FROM (SELECT affiliate_id, row_number() OVER (ORDER BY count(*) DESC) r FROM public.affiliate_conversions WHERE status IN ('pending','approved','paid') AND created_at >= date_trunc('month', now()) GROUP BY 1) z WHERE affiliate_id = ap.id;
  SELECT count(DISTINCT affiliate_id) INTO v_cnt FROM public.affiliate_conversions WHERE status IN ('pending','approved','paid') AND created_at >= date_trunc('month', now());

  RETURN jsonb_build_object('days', v_days, 'clicks', v_clicks, 'prev_clicks', v_prev_clicks, 'orders', v_orders, 'commission', v_comm, 'prev_commission', v_prev_comm,
    'pending', v_pending, 'approved', v_approved, 'paid', v_paid, 'series', v_series, 'top_products', v_top, 'leaderboard', v_lb, 'my_rank', v_rank, 'ranked_affiliates', v_cnt);
END
$fn$;

-- ---------------------------------------------------------------- reversal when an order is refunded or cancelled
CREATE OR REPLACE FUNCTION public.affiliate_reverse_on_order_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF lower(COALESCE(NEW.payment_status,'')) IN ('refunded','failed') OR lower(COALESCE(NEW.order_status,'')) IN ('cancelled','canceled','refunded') THEN
    UPDATE public.affiliate_conversions SET status = 'rejected', rejection_reason = 'The order was cancelled or refunded'
    WHERE order_id = NEW.id AND status IN ('pending','approved');
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS affiliate_reverse_on_order_change_trg ON public.orders;
CREATE TRIGGER affiliate_reverse_on_order_change_trg AFTER UPDATE OF payment_status, order_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.affiliate_reverse_on_order_change();

-- ---------------------------------------------------------------- admin
CREATE OR REPLACE FUNCTION public.admin_list_affiliate_applications()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF NOT COALESCE(public.is_affiliate_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'code',a.affiliate_code,'name',COALESCE(NULLIF(trim(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')),''), a.display_name, p.email),'email',p.email,'phone',p.phone,
      'channels',a.channels,'audience',a.audience,'about',a.about,'applied_at',a.applied_at,'status',a.status,'account_age_days',GREATEST(0, (now()::date - p.created_at::date))) ORDER BY a.applied_at DESC)
    FROM public.affiliate_profiles a JOIN public.profiles p ON p.id = a.user_id WHERE a.status = 'pending' AND a.applied_at IS NOT NULL), '[]'::jsonb);
END
$fn$;

CREATE OR REPLACE FUNCTION public.admin_review_affiliate(p_affiliate_id uuid, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE v_status text;
BEGIN
  IF NOT COALESCE(public.is_affiliate_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  v_status := CASE p_decision WHEN 'approve' THEN 'active' WHEN 'reject' THEN 'rejected' WHEN 'suspend' THEN 'suspended' WHEN 'reactivate' THEN 'active' ELSE NULL END;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Unknown decision'; END IF;
  IF p_decision IN ('reject','suspend') AND NULLIF(btrim(p_note),'') IS NULL THEN RAISE EXCEPTION 'Write a short reason for the affiliate'; END IF;
  UPDATE public.affiliate_profiles SET status = v_status, reviewed_at = now(), admin_note = NULLIF(btrim(p_note),''), updated_at = now() WHERE id = p_affiliate_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Affiliate not found'; END IF;
  RETURN jsonb_build_object('status', v_status);
END
$fn$;

CREATE OR REPLACE FUNCTION public.admin_approve_eligible_commissions(p_min_age_days integer DEFAULT 7)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE n integer;
BEGIN
  IF NOT COALESCE(public.is_affiliate_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  UPDATE public.affiliate_conversions c SET status = 'approved', approved_at = now(), rejection_reason = NULL
  FROM public.orders o
  WHERE c.order_id = o.id AND c.status = 'pending' AND lower(COALESCE(o.payment_status,'')) IN ('paid','completed','success','successful') AND lower(COALESCE(o.order_status,'')) = 'delivered'
    AND c.created_at <= now() - (GREATEST(COALESCE(p_min_age_days,7),0) || ' days')::interval;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$fn$;

CREATE OR REPLACE FUNCTION public.admin_set_affiliate_require_application(p_value boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF NOT COALESCE(public.is_affiliate_admin(), false) THEN RAISE EXCEPTION 'Admin access required'; END IF;
  UPDATE public.affiliate_settings SET require_application = COALESCE(p_value,false);
  RETURN COALESCE(p_value,false);
END
$fn$;

REVOKE ALL ON FUNCTION public.affiliate_my_status(), public.affiliate_apply(text[],text,text,text,text,boolean), public.affiliate_overview(integer), public.admin_list_affiliate_applications(), public.admin_review_affiliate(uuid,text,text), public.admin_approve_eligible_commissions(integer), public.admin_set_affiliate_require_application(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.affiliate_my_status(), public.affiliate_apply(text[],text,text,text,text,boolean), public.affiliate_overview(integer), public.admin_list_affiliate_applications(), public.admin_review_affiliate(uuid,text,text), public.admin_approve_eligible_commissions(integer), public.admin_set_affiliate_require_application(boolean) TO authenticated;


-- Harden helpers that pre-date this migration but are used by the affiliate workflow.
-- All object references are schema-qualified, so an empty search_path is safe.
CREATE OR REPLACE FUNCTION public.is_affiliate_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role_id = 'admin'
      AND COALESCE(ur.is_active, true)
  );
$fn$;

CREATE OR REPLACE FUNCTION public.get_or_create_affiliate()
RETURNS public.affiliate_profiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  current_user_id uuid;
  result public.affiliate_profiles;
BEGIN
  current_user_id := auth.uid();
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  SELECT * INTO result
  FROM public.affiliate_profiles
  WHERE user_id = current_user_id;
  IF FOUND THEN
    RETURN result;
  END IF;
  INSERT INTO public.affiliate_profiles (user_id, affiliate_code, display_name)
  VALUES (current_user_id, public.generate_affiliate_code(), 'GamBasket Affiliate')
  RETURNING * INTO result;
  RETURN result;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.touch_affiliate_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$fn$;


COMMIT;
