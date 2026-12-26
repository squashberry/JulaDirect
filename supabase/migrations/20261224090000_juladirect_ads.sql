-- =============================================================================
-- JulaDirect Ads  (ads.juladirect.com)
--
-- DRAFT FOR REVIEW. NOT APPLIED. Nothing in the repository applies this file.
--
-- What this adds
--   ads_advertisers          one row per JulaDirect account that advertises
--   ads_placements           what can be bought (homepage banner, sponsored card, category banner)
--   ads_placement_prices     fixed-duration prices in GMD, edited by admins, never hardcoded in the UI
--   ads_campaigns            a purchase: placement + dates + product/external creative
--   ads_creatives            banner images (desktop / mobile / default)
--   ads_reservations         slot holds and bookings, used to stop overselling
--   ads_payments             ModemPay payments for campaigns (separate from orders / seller wallets)
--   ads_payment_events       webhook de-duplication
--   ads_campaign_events      audit log
--   ads_metrics_daily        aggregated impressions / clicks per campaign per day
--   ads_event_dedupe         short-lived de-duplication + rate-limit rows (pruned)
--   ads_settings             small key/value config
--
-- Security model
--   * Every table has RLS enabled and NO direct grants for anon/authenticated, except the
--     public price list (placements + prices). All reads/writes go through SECURITY DEFINER
--     functions that check auth.uid() / is_juladirect_admin() themselves.
--   * Prices, amounts, payment state and campaign state are decided here. The browser only
--     sends choices (placement, duration, start date, product id); never an amount.
--   * Payment functions are callable only by service_role (the edge functions).
--   * The public delivery function returns only what is needed to render an ad. It never
--     returns advertiser, payment or review data.
--
-- Run order: after the existing products / categories / user_roles / is_juladirect_admin().
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ads_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.ads_settings (key, value) VALUES
  ('hold_minutes',          '30'::jsonb),     -- how long a slot is held while the advertiser pays
  ('min_lead_days',         '1'::jsonb),      -- earliest start = today + this (review needs time)
  ('max_days_ahead',        '180'::jsonb),
  ('sponsored_max_per_view','4'::jsonb),      -- cap on sponsored product cards in one grid
  ('terms_version',         '"2026-12"'::jsonb),
  ('creative_url_regex',    to_jsonb('^https://(juladirect\.com|ads\.juladirect\.com)/api/media/ads-[0-9a-f-]{36}-[0-9a-f-]{36}\.(webp|jpg|png)$'::text))
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ads_advertisers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  kind              text NOT NULL DEFAULT 'external' CHECK (kind IN ('seller','external')),
  display_name      text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 120),
  business_name     text CHECK (business_name IS NULL OR char_length(business_name) <= 160),
  contact_email     text,
  phone             text CHECK (phone IS NULL OR char_length(phone) <= 40),
  website           text CHECK (website IS NULL OR website ~ '^https://'),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  terms_version     text,
  terms_accepted_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ads_placements (
  id             text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]{2,40}$'),
  name           text NOT NULL,
  description    text NOT NULL DEFAULT '',
  scope_type     text NOT NULL DEFAULT 'none' CHECK (scope_type IN ('none','category','store','search')),
  capacity       integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 0 AND 50), -- simultaneous campaigns per scope per day
  needs_product  boolean NOT NULL DEFAULT false,
  allows_external boolean NOT NULL DEFAULT true,
  needs_creative boolean NOT NULL DEFAULT false,
  creative_spec  jsonb NOT NULL DEFAULT '{}'::jsonb,  -- {desktop:{width,height}, mobile:{width,height}, max_bytes}
  is_active      boolean NOT NULL DEFAULT true,
  sort_order     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ads_placement_prices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  placement_id  text NOT NULL REFERENCES public.ads_placements(id) ON DELETE CASCADE,
  duration_days integer NOT NULL CHECK (duration_days BETWEEN 1 AND 90),
  price         numeric(12,2) NOT NULL CHECK (price >= 0),
  currency      text NOT NULL DEFAULT 'GMD' CHECK (currency = 'GMD'),
  is_active     boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (placement_id, duration_days),
  CONSTRAINT ads_price_positive_when_active CHECK (NOT is_active OR price > 0)
);

CREATE TABLE IF NOT EXISTS public.ads_campaigns (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id    uuid NOT NULL REFERENCES public.ads_advertisers(id) ON DELETE RESTRICT,
  name             text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  placement_id     text NOT NULL REFERENCES public.ads_placements(id),
  scope_key        text NOT NULL DEFAULT '',                 -- category id for category banners, '' otherwise
  kind             text NOT NULL CHECK (kind IN ('product','external')),
  product_id       uuid REFERENCES public.products(id) ON DELETE SET NULL,
  destination_url  text NOT NULL CHECK (destination_url ~ '^https://'),
  headline         text CHECK (headline IS NULL OR char_length(headline) <= 90),
  start_date       date NOT NULL,
  end_date         date NOT NULL,
  duration_days    integer NOT NULL CHECK (duration_days BETWEEN 1 AND 90),
  price_id         uuid REFERENCES public.ads_placement_prices(id),
  amount_due       numeric(12,2) NOT NULL CHECK (amount_due >= 0),
  currency         text NOT NULL DEFAULT 'GMD' CHECK (currency = 'GMD'),
  status           text NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','pending_payment','pending_review','approved','paused','rejected','cancelled')),
  review_decision  text NOT NULL DEFAULT 'pending' CHECK (review_decision IN ('pending','approved','rejected')),
  paid_at          timestamptz,
  paused_by        text CHECK (paused_by IN ('advertiser','admin')),
  reviewed_by      uuid REFERENCES auth.users(id),
  reviewed_at      timestamptz,
  rejection_reason text,
  cancellation_requested_at timestamptz,
  submitted_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (kind <> 'product' OR product_id IS NOT NULL OR status IN ('cancelled','rejected'))
);
CREATE INDEX IF NOT EXISTS ads_campaigns_advertiser_idx ON public.ads_campaigns (advertiser_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ads_campaigns_delivery_idx   ON public.ads_campaigns (placement_id, scope_key, start_date, end_date)
  WHERE paid_at IS NOT NULL AND review_decision = 'approved';
CREATE INDEX IF NOT EXISTS ads_campaigns_product_idx    ON public.ads_campaigns (product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ads_campaigns_status_idx     ON public.ads_campaigns (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ads_creatives (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ads_campaigns(id) ON DELETE CASCADE,
  device      text NOT NULL DEFAULT 'default' CHECK (device IN ('default','desktop','mobile')),
  image_url   text NOT NULL CHECK (image_url ~ '^https://'),
  width       integer CHECK (width IS NULL OR width BETWEEN 1 AND 6000),
  height      integer CHECK (height IS NULL OR height BETWEEN 1 AND 6000),
  alt_text    text CHECK (alt_text IS NULL OR char_length(alt_text) <= 160),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, device)
);

CREATE TABLE IF NOT EXISTS public.ads_reservations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id     uuid NOT NULL UNIQUE REFERENCES public.ads_campaigns(id) ON DELETE CASCADE,
  placement_id    text NOT NULL REFERENCES public.ads_placements(id),
  scope_key       text NOT NULL DEFAULT '',
  start_date      date NOT NULL,
  end_date        date NOT NULL,
  status          text NOT NULL DEFAULT 'held' CHECK (status IN ('held','confirmed','released')),
  hold_expires_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS ads_reservations_lookup_idx ON public.ads_reservations (placement_id, scope_key, start_date, end_date)
  WHERE status IN ('held','confirmed');

CREATE SEQUENCE IF NOT EXISTS public.ads_receipt_seq START 1001;

CREATE TABLE IF NOT EXISTS public.ads_payments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id        uuid NOT NULL REFERENCES public.ads_campaigns(id) ON DELETE RESTRICT,
  advertiser_id      uuid NOT NULL REFERENCES public.ads_advertisers(id) ON DELETE RESTRICT,
  provider           text NOT NULL DEFAULT 'modempay' CHECK (provider = 'modempay'),
  idempotency_key    text NOT NULL,
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  currency           text NOT NULL DEFAULT 'GMD' CHECK (currency = 'GMD'),
  status             text NOT NULL DEFAULT 'created'
                     CHECK (status IN ('created','pending','succeeded','failed','cancelled','refunded','partially_refunded')),
  provider_intent_id text,
  provider_payload   jsonb NOT NULL DEFAULT '{}'::jsonb,   -- includes payment_link; never returned to the browser by RPC
  receipt_number     text UNIQUE,
  paid_at            timestamptz,
  refunded_amount    numeric(12,2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  refund_reference   text,
  refund_note        text,
  needs_review       boolean NOT NULL DEFAULT false,
  review_note        text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, idempotency_key)
);
-- At most one open payment attempt per campaign; a succeeded one blocks any further charge.
CREATE UNIQUE INDEX IF NOT EXISTS ads_payments_one_open ON public.ads_payments (campaign_id) WHERE status IN ('created','pending');
CREATE UNIQUE INDEX IF NOT EXISTS ads_payments_one_success ON public.ads_payments (campaign_id) WHERE status IN ('succeeded','partially_refunded');
CREATE INDEX IF NOT EXISTS ads_payments_advertiser_idx ON public.ads_payments (advertiser_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ads_payment_events (
  event_id    text PRIMARY KEY,
  event_type  text NOT NULL,
  payment_id  uuid REFERENCES public.ads_payments(id),
  outcome     text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ads_campaign_events (
  id          bigserial PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES public.ads_campaigns(id) ON DELETE CASCADE,
  actor_id    uuid,
  actor_role  text NOT NULL DEFAULT 'system' CHECK (actor_role IN ('advertiser','admin','system')),
  action      text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ads_campaign_events_idx ON public.ads_campaign_events (campaign_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ads_metrics_daily (
  campaign_id uuid NOT NULL REFERENCES public.ads_campaigns(id) ON DELETE CASCADE,
  day         date NOT NULL,
  impressions integer NOT NULL DEFAULT 0,
  clicks      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, day)
);

CREATE TABLE IF NOT EXISTS public.ads_event_dedupe (
  campaign_id uuid NOT NULL,
  kind        text NOT NULL,
  vkey        text NOT NULL,
  bucket      bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, kind, vkey, bucket)
);
CREATE INDEX IF NOT EXISTS ads_event_dedupe_vkey_idx ON public.ads_event_dedupe (vkey, created_at);

-- ---------------------------------------------------------------------------
-- 2. Row level security: default deny. Only the public price list is readable.
-- ---------------------------------------------------------------------------

ALTER TABLE public.ads_settings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_advertisers      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_placements       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_placement_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_campaigns        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_creatives        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_reservations     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_payments         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_payment_events   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_campaign_events  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_metrics_daily    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_event_dedupe     ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ads_settings, public.ads_advertisers, public.ads_placements, public.ads_placement_prices,
  public.ads_campaigns, public.ads_creatives, public.ads_reservations, public.ads_payments,
  public.ads_payment_events, public.ads_campaign_events, public.ads_metrics_daily, public.ads_event_dedupe
  FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS ads_placements_public_read ON public.ads_placements;
CREATE POLICY ads_placements_public_read ON public.ads_placements FOR SELECT TO anon, authenticated USING (is_active);
DROP POLICY IF EXISTS ads_prices_public_read ON public.ads_placement_prices;
CREATE POLICY ads_prices_public_read ON public.ads_placement_prices FOR SELECT TO anon, authenticated
  USING (is_active AND EXISTS (SELECT 1 FROM public.ads_placements p WHERE p.id = placement_id AND p.is_active));
GRANT SELECT ON public.ads_placements, public.ads_placement_prices TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Seed placements (prices are seeded INACTIVE at 0: an admin sets real GMD prices and turns them on)
-- ---------------------------------------------------------------------------

INSERT INTO public.ads_placements
  (id, name, description, scope_type, capacity, needs_product, allows_external, needs_creative, creative_spec, sort_order)
VALUES
  ('homepage_banner', 'Homepage banner',
   'A wide banner at the top of the JulaDirect homepage. Banners rotate when more than one campaign is booked.',
   'none', 3, false, true, true,
   '{"desktop":{"width":1600,"height":500},"mobile":{"width":800,"height":600},"max_bytes":2097152}'::jsonb, 1),
  ('sponsored_product', 'Sponsored product card',
   'Your product appears inside product grids using the normal product card, labelled Sponsored.',
   'none', 12, true, false, false,
   '{}'::jsonb, 2),
  ('category_banner', 'Category banner',
   'A banner on the page of one category, shown to shoppers browsing that category.',
   'category', 2, false, true, true,
   '{"desktop":{"width":1400,"height":400},"mobile":{"width":800,"height":500},"max_bytes":2097152}'::jsonb, 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.ads_placement_prices (placement_id, duration_days, price, is_active)
SELECT p.id, d.days, 0, false
FROM public.ads_placements p CROSS JOIN (VALUES (7),(14),(30)) AS d(days)
ON CONFLICT (placement_id, duration_days) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_setting(p_key text, p_default jsonb DEFAULT 'null'::jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT value FROM public.ads_settings WHERE key = p_key), p_default);
$$;

CREATE OR REPLACE FUNCTION public.ads_log(p_campaign uuid, p_role text, p_action text, p_detail jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.ads_campaign_events (campaign_id, actor_id, actor_role, action, detail)
  VALUES (p_campaign, (SELECT auth.uid()), p_role, p_action, COALESCE(p_detail, '{}'::jsonb));
$$;

-- The status a person sees. Stored status holds the lifecycle; time based states are derived.
CREATE OR REPLACE FUNCTION public.ads_display_status(c public.ads_campaigns)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN c.status IN ('draft','pending_payment','pending_review','rejected','cancelled','paused') THEN c.status
    WHEN c.paid_at IS NULL THEN 'pending_payment'
    WHEN c.review_decision <> 'approved' THEN 'pending_review'
    WHEN current_date > c.end_date THEN 'expired'
    WHEN current_date < c.start_date THEN 'scheduled'
    ELSE 'active'
  END;
$$;

-- Can this campaign be shown to shoppers right now? (payment AND approval AND dates AND product state)
CREATE OR REPLACE FUNCTION public.ads_is_deliverable(c public.ads_campaigns)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.status = 'approved'
     AND c.paid_at IS NOT NULL
     AND c.review_decision = 'approved'
     AND current_date BETWEEN c.start_date AND c.end_date
     AND EXISTS (SELECT 1 FROM public.ads_placements pl WHERE pl.id = c.placement_id AND pl.is_active)
     AND EXISTS (SELECT 1 FROM public.ads_advertisers a WHERE a.id = c.advertiser_id AND a.status = 'active')
     AND (c.product_id IS NULL OR EXISTS (
            SELECT 1 FROM public.products p WHERE p.id = c.product_id AND p.status = 'approved' AND p.stock > 0))
     AND (c.kind <> 'product' OR c.product_id IS NOT NULL);
$$;

-- Highest number of simultaneously booked campaigns for the placement/scope in the window.
CREATE OR REPLACE FUNCTION public.ads_peak_booked(p_placement text, p_scope text, p_start date, p_end date, p_exclude uuid DEFAULT NULL)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(max(cnt), 0)::integer FROM (
    SELECT d::date AS day, count(r.id) AS cnt
    FROM generate_series(p_start, p_end, interval '1 day') d
    LEFT JOIN public.ads_reservations r
      ON r.placement_id = p_placement AND r.scope_key = COALESCE(p_scope, '')
     AND r.status IN ('held','confirmed')
     AND (r.status = 'confirmed' OR r.hold_expires_at > now())
     AND r.campaign_id IS DISTINCT FROM p_exclude
     AND d::date BETWEEN r.start_date AND r.end_date
    GROUP BY d
  ) t;
$$;

CREATE OR REPLACE FUNCTION public.ads_my_advertiser_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT id FROM public.ads_advertisers WHERE user_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.ads_require_user()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := (SELECT auth.uid());
BEGIN
  IF v IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000'; END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.ads_require_admin()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := (SELECT auth.uid());
BEGIN
  IF v IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.ads_campaign_json(c public.ads_campaigns)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', c.id, 'name', c.name, 'placement_id', c.placement_id,
    'placement_name', (SELECT name FROM public.ads_placements WHERE id = c.placement_id),
    'scope_key', c.scope_key, 'kind', c.kind, 'product_id', c.product_id,
    'product', (SELECT jsonb_build_object('id', p.id, 'title', p.title, 'price', p.price, 'currency', p.currency,
                  'image', p.main_image, 'status', p.status, 'stock', p.stock)
                FROM public.products p WHERE p.id = c.product_id),
    'destination_url', c.destination_url, 'headline', c.headline,
    'start_date', c.start_date, 'end_date', c.end_date, 'duration_days', c.duration_days,
    'amount_due', c.amount_due, 'currency', c.currency,
    'status', c.status, 'display_status', public.ads_display_status(c),
    'review_decision', c.review_decision, 'rejection_reason', c.rejection_reason,
    'paid_at', c.paid_at, 'paused_by', c.paused_by,
    'cancellation_requested', c.cancellation_requested_at IS NOT NULL,
    'submitted_at', c.submitted_at, 'created_at', c.created_at, 'updated_at', c.updated_at,
    'hold_expires_at', (SELECT r.hold_expires_at FROM public.ads_reservations r WHERE r.campaign_id = c.id AND r.status = 'held'),
    'product_blocked', (c.product_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.products p WHERE p.id = c.product_id AND p.status = 'approved' AND p.stock > 0)),
    'creatives', COALESCE((SELECT jsonb_agg(jsonb_build_object('device', cr.device, 'image_url', cr.image_url,
                  'width', cr.width, 'height', cr.height, 'alt_text', cr.alt_text) ORDER BY cr.device)
                FROM public.ads_creatives cr WHERE cr.campaign_id = c.id), '[]'::jsonb),
    'impressions', COALESCE((SELECT sum(m.impressions) FROM public.ads_metrics_daily m WHERE m.campaign_id = c.id), 0),
    'clicks', COALESCE((SELECT sum(m.clicks) FROM public.ads_metrics_daily m WHERE m.campaign_id = c.id), 0)
  );
$$;

-- Release holds that ran out (called lazily; also safe to schedule).
CREATE OR REPLACE FUNCTION public.ads_release_expired_holds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  WITH r AS (
    UPDATE public.ads_reservations SET status = 'released', updated_at = now()
    WHERE status = 'held' AND hold_expires_at <= now() RETURNING 1)
  SELECT count(*) INTO n FROM r;
  RETURN n;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Advertiser account
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_ensure_advertiser(
  p_display_name text DEFAULT NULL, p_business_name text DEFAULT NULL,
  p_phone text DEFAULT NULL, p_website text DEFAULT NULL, p_accept_terms boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := public.ads_require_user();
  v_row public.ads_advertisers;
  v_is_seller boolean;
  v_email text;
  v_name text;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_uid AND ur.role_id IN ('seller','supplier')
                 AND COALESCE(ur.is_active, true)) INTO v_is_seller;
  SELECT u.email, COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1))
    INTO v_email, v_name FROM auth.users u WHERE u.id = v_uid;

  SELECT * INTO v_row FROM public.ads_advertisers WHERE user_id = v_uid;
  IF NOT FOUND THEN
    INSERT INTO public.ads_advertisers (user_id, kind, display_name, business_name, contact_email, phone, website,
                                        terms_version, terms_accepted_at)
    VALUES (v_uid, CASE WHEN v_is_seller THEN 'seller' ELSE 'external' END,
            CASE WHEN char_length(COALESCE(NULLIF(trim(p_display_name), ''), NULLIF(v_name, ''), '')) >= 2
                 THEN left(COALESCE(NULLIF(trim(p_display_name), ''), NULLIF(v_name, '')), 120) ELSE 'Advertiser' END,
            NULLIF(trim(p_business_name), ''), v_email, NULLIF(trim(p_phone), ''), NULLIF(trim(p_website), ''),
            CASE WHEN p_accept_terms THEN public.ads_setting('terms_version') #>> '{}' END,
            CASE WHEN p_accept_terms THEN now() END)
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.ads_advertisers SET
      display_name  = CASE WHEN char_length(trim(COALESCE(p_display_name, ''))) >= 2 THEN left(trim(p_display_name), 120) ELSE display_name END,
      business_name = COALESCE(NULLIF(trim(p_business_name), ''), business_name),
      phone         = COALESCE(NULLIF(trim(p_phone), ''), phone),
      website       = COALESCE(NULLIF(trim(p_website), ''), website),
      kind          = CASE WHEN v_is_seller THEN 'seller' ELSE kind END,
      terms_version = CASE WHEN p_accept_terms AND terms_accepted_at IS NULL THEN public.ads_setting('terms_version') #>> '{}' ELSE terms_version END,
      terms_accepted_at = CASE WHEN p_accept_terms AND terms_accepted_at IS NULL THEN now() ELSE terms_accepted_at END,
      updated_at = now()
    WHERE id = v_row.id RETURNING * INTO v_row;
  END IF;

  RETURN jsonb_build_object('id', v_row.id, 'kind', v_row.kind, 'display_name', v_row.display_name,
    'business_name', v_row.business_name, 'contact_email', v_row.contact_email, 'phone', v_row.phone,
    'website', v_row.website, 'status', v_row.status,
    'terms_accepted', v_row.terms_accepted_at IS NOT NULL, 'terms_version', v_row.terms_version,
    'current_terms_version', public.ads_setting('terms_version') #>> '{}');
END $$;

-- ---------------------------------------------------------------------------
-- 6. Availability
-- ---------------------------------------------------------------------------

-- Per-day free slots, for the wizard calendar.
CREATE OR REPLACE FUNCTION public.ads_availability(p_placement text, p_scope text, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_cap integer;
BEGIN
  IF p_to < p_from OR p_to - p_from > 200 THEN RAISE EXCEPTION 'INVALID_RANGE'; END IF;
  SELECT capacity INTO v_cap FROM public.ads_placements WHERE id = p_placement AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLACEMENT_NOT_FOUND'; END IF;
  RETURN jsonb_build_object('capacity', v_cap, 'days', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('day', day, 'free', GREATEST(v_cap - cnt, 0)) ORDER BY day) FROM (
      SELECT d::date AS day, count(r.id)::integer AS cnt
      FROM generate_series(p_from, p_to, interval '1 day') d
      LEFT JOIN public.ads_reservations r
        ON r.placement_id = p_placement AND r.scope_key = COALESCE(p_scope, '')
       AND r.status IN ('held','confirmed') AND (r.status = 'confirmed' OR r.hold_expires_at > now())
       AND d::date BETWEEN r.start_date AND r.end_date
      GROUP BY d) t), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- 7. Campaign drafts (price and destination are computed here, never taken from the browser)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_save_draft(p_campaign_id uuid, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := public.ads_require_user();
  v_adv public.ads_advertisers;
  v_c   public.ads_campaigns;
  v_pl  public.ads_placements;
  v_price public.ads_placement_prices;
  v_prod public.products;
  v_placement text := p_data->>'placement_id';
  v_scope text := COALESCE(NULLIF(p_data->>'scope_key', ''), '');
  v_product uuid := NULLIF(p_data->>'product_id', '')::uuid;
  v_days integer := NULLIF(p_data->>'duration_days', '')::integer;
  v_start date := NULLIF(p_data->>'start_date', '')::date;
  v_dest text;
  v_kind text;
  v_name text := trim(COALESCE(p_data->>'name', ''));
  v_regex text := public.ads_setting('creative_url_regex') #>> '{}';
  v_cr jsonb;
  v_is_admin boolean := public.is_juladirect_admin();
BEGIN
  SELECT * INTO v_adv FROM public.ads_advertisers WHERE user_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADVERTISER_REQUIRED'; END IF;
  IF v_adv.status <> 'active' THEN RAISE EXCEPTION 'ADVERTISER_SUSPENDED'; END IF;

  IF p_campaign_id IS NOT NULL THEN
    SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF v_c.status <> 'draft' THEN RAISE EXCEPTION 'NOT_EDITABLE'; END IF;
    v_placement := COALESCE(v_placement, v_c.placement_id);
  END IF;

  SELECT * INTO v_pl FROM public.ads_placements WHERE id = v_placement AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLACEMENT_NOT_FOUND'; END IF;

  IF v_pl.scope_type = 'category' THEN
    IF v_scope = '' OR v_scope = 'All' OR NOT EXISTS (SELECT 1 FROM public.categories WHERE id = v_scope AND is_active) THEN
      RAISE EXCEPTION 'CATEGORY_REQUIRED';
    END IF;
  ELSE
    v_scope := '';
  END IF;

  IF v_product IS NOT NULL THEN
    SELECT * INTO v_prod FROM public.products WHERE id = v_product;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_NOT_FOUND'; END IF;
    IF v_prod.seller_id IS DISTINCT FROM v_uid AND NOT v_is_admin THEN RAISE EXCEPTION 'NOT_YOUR_PRODUCT'; END IF;
    IF v_prod.status IN ('rejected','suspended') THEN RAISE EXCEPTION 'PRODUCT_NOT_PROMOTABLE'; END IF;
    v_kind := 'product';
    v_dest := 'https://juladirect.com/product.html?id=' || v_product::text;
  ELSE
    IF v_pl.needs_product THEN RAISE EXCEPTION 'PRODUCT_REQUIRED'; END IF;
    IF NOT v_pl.allows_external THEN RAISE EXCEPTION 'EXTERNAL_NOT_ALLOWED'; END IF;
    v_kind := 'external';
    v_dest := trim(COALESCE(p_data->>'destination_url', ''));
    IF v_dest !~ '^https://[^\s/]+\.[^\s/]+(/[^\s]*)?$' OR char_length(v_dest) > 500 THEN RAISE EXCEPTION 'INVALID_DESTINATION'; END IF;
  END IF;

  IF char_length(v_name) < 2 THEN RAISE EXCEPTION 'NAME_REQUIRED'; END IF;

  SELECT * INTO v_price FROM public.ads_placement_prices
   WHERE placement_id = v_placement AND duration_days = v_days AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRICE_NOT_AVAILABLE'; END IF;

  IF v_start IS NULL OR v_start < current_date + (public.ads_setting('min_lead_days', '1'::jsonb) #>> '{}')::int
     OR v_start > current_date + (public.ads_setting('max_days_ahead', '180'::jsonb) #>> '{}')::int THEN
    RAISE EXCEPTION 'INVALID_START_DATE';
  END IF;

  IF v_c.id IS NULL THEN
    INSERT INTO public.ads_campaigns (advertiser_id, name, placement_id, scope_key, kind, product_id, destination_url,
        headline, start_date, end_date, duration_days, price_id, amount_due)
    VALUES (v_adv.id, v_name, v_placement, v_scope, v_kind, v_product, v_dest,
        NULLIF(trim(p_data->>'headline'), ''), v_start, v_start + v_days - 1, v_days, v_price.id, v_price.price)
    RETURNING * INTO v_c;
    PERFORM public.ads_log(v_c.id, 'advertiser', 'draft_created', jsonb_build_object('placement', v_placement));
  ELSE
    UPDATE public.ads_campaigns SET name = v_name, placement_id = v_placement, scope_key = v_scope, kind = v_kind,
      product_id = v_product, destination_url = v_dest, headline = NULLIF(trim(p_data->>'headline'), ''),
      start_date = v_start, end_date = v_start + v_days - 1, duration_days = v_days,
      price_id = v_price.id, amount_due = v_price.price, updated_at = now()
    WHERE id = v_c.id RETURNING * INTO v_c;
  END IF;

  IF p_data ? 'creatives' THEN
    DELETE FROM public.ads_creatives WHERE campaign_id = v_c.id;
    FOR v_cr IN SELECT * FROM jsonb_array_elements(COALESCE(p_data->'creatives', '[]'::jsonb)) LOOP
      IF COALESCE(v_cr->>'image_url', '') !~ v_regex THEN RAISE EXCEPTION 'INVALID_CREATIVE_URL'; END IF;
      IF COALESCE(v_cr->>'device', 'default') NOT IN ('default','desktop','mobile') THEN RAISE EXCEPTION 'INVALID_CREATIVE_DEVICE'; END IF;
      INSERT INTO public.ads_creatives (campaign_id, device, image_url, width, height, alt_text)
      VALUES (v_c.id, COALESCE(v_cr->>'device', 'default'), v_cr->>'image_url',
              NULLIF(v_cr->>'width', '')::int, NULLIF(v_cr->>'height', '')::int, NULLIF(left(v_cr->>'alt_text', 160), ''));
    END LOOP;
  END IF;

  RETURN public.ads_campaign_json(v_c);
END $$;

-- Submit: validates everything again, takes a slot hold, and asks for payment.
CREATE OR REPLACE FUNCTION public.ads_submit_campaign(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := public.ads_require_user();
  v_adv public.ads_advertisers;
  v_c public.ads_campaigns;
  v_pl public.ads_placements;
  v_price public.ads_placement_prices;
  v_hold integer := (public.ads_setting('hold_minutes', '30'::jsonb) #>> '{}')::int;
BEGIN
  SELECT * INTO v_adv FROM public.ads_advertisers WHERE user_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADVERTISER_REQUIRED'; END IF;
  IF v_adv.terms_accepted_at IS NULL THEN RAISE EXCEPTION 'TERMS_REQUIRED'; END IF;
  IF v_adv.status <> 'active' THEN RAISE EXCEPTION 'ADVERTISER_SUSPENDED'; END IF;

  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_c.status <> 'draft' THEN RAISE EXCEPTION 'NOT_EDITABLE'; END IF;

  SELECT * INTO v_pl FROM public.ads_placements WHERE id = v_c.placement_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLACEMENT_NOT_FOUND'; END IF;
  SELECT * INTO v_price FROM public.ads_placement_prices WHERE id = v_c.price_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRICE_NOT_AVAILABLE'; END IF;
  IF v_c.start_date < current_date + (public.ads_setting('min_lead_days', '1'::jsonb) #>> '{}')::int THEN
    RAISE EXCEPTION 'INVALID_START_DATE';
  END IF;
  IF v_pl.needs_creative AND NOT EXISTS (SELECT 1 FROM public.ads_creatives WHERE campaign_id = v_c.id) THEN
    RAISE EXCEPTION 'CREATIVE_REQUIRED';
  END IF;
  IF v_pl.needs_creative AND NOT EXISTS (SELECT 1 FROM public.ads_creatives WHERE campaign_id = v_c.id AND device IN ('default','desktop')) THEN
    RAISE EXCEPTION 'CREATIVE_REQUIRED';
  END IF;

  -- Serialise bookings for this placement/scope so two buyers cannot take the last slot together.
  PERFORM pg_advisory_xact_lock(hashtext('ads:' || v_c.placement_id || ':' || v_c.scope_key));
  PERFORM public.ads_release_expired_holds();
  IF public.ads_peak_booked(v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, v_c.id) >= v_pl.capacity THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE';
  END IF;

  INSERT INTO public.ads_reservations (campaign_id, placement_id, scope_key, start_date, end_date, status, hold_expires_at)
  VALUES (v_c.id, v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, 'held', now() + make_interval(mins => v_hold))
  ON CONFLICT (campaign_id) DO UPDATE SET status = 'held', placement_id = EXCLUDED.placement_id, scope_key = EXCLUDED.scope_key,
      start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, hold_expires_at = EXCLUDED.hold_expires_at, updated_at = now();

  UPDATE public.ads_campaigns SET status = 'pending_payment', amount_due = v_price.price, submitted_at = now(), updated_at = now()
  WHERE id = v_c.id RETURNING * INTO v_c;
  PERFORM public.ads_log(v_c.id, 'advertiser', 'submitted', jsonb_build_object('amount_due', v_c.amount_due));
  RETURN public.ads_campaign_json(v_c);
END $$;

-- Back to draft (unpaid campaigns only): releases the hold so details can be changed.
CREATE OR REPLACE FUNCTION public.ads_reopen_draft(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_c.status <> 'pending_payment' OR v_c.paid_at IS NOT NULL THEN RAISE EXCEPTION 'NOT_EDITABLE'; END IF;
  IF EXISTS (SELECT 1 FROM public.ads_payments WHERE campaign_id = v_c.id AND status IN ('created','pending','succeeded')) THEN
    RAISE EXCEPTION 'PAYMENT_IN_PROGRESS';
  END IF;
  UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v_c.id;
  UPDATE public.ads_campaigns SET status = 'draft', review_decision = 'pending', updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
  PERFORM public.ads_log(v_c.id, 'advertiser', 'reopened', '{}'::jsonb);
  RETURN public.ads_campaign_json(v_c);
END $$;

CREATE OR REPLACE FUNCTION public.ads_delete_draft(p_campaign_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  DELETE FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv AND status = 'draft'
    AND NOT EXISTS (SELECT 1 FROM public.ads_payments WHERE campaign_id = p_campaign_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
END $$;

-- Pause/resume by the advertiser. A campaign the admin paused cannot be resumed by the advertiser.
CREATE OR REPLACE FUNCTION public.ads_set_paused(p_campaign_id uuid, p_paused boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF p_paused THEN
    IF v_c.status <> 'approved' OR v_c.paid_at IS NULL THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE public.ads_campaigns SET status = 'paused', paused_by = 'advertiser', updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
  ELSE
    IF v_c.status <> 'paused' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    IF v_c.paused_by = 'admin' THEN RAISE EXCEPTION 'PAUSED_BY_ADMIN'; END IF;
    UPDATE public.ads_campaigns SET status = 'approved', paused_by = NULL, updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
  END IF;
  PERFORM public.ads_log(v_c.id, 'advertiser', CASE WHEN p_paused THEN 'paused' ELSE 'resumed' END, '{}'::jsonb);
  RETURN public.ads_campaign_json(v_c);
END $$;

-- Unpaid campaigns are cancelled outright. Paid campaigns can only be flagged: refunds are decided by an admin.
CREATE OR REPLACE FUNCTION public.ads_cancel_campaign(p_campaign_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_c.status IN ('cancelled','rejected') OR public.ads_display_status(v_c) = 'expired' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_c.paid_at IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.ads_payments WHERE campaign_id = v_c.id AND status = 'pending') THEN
      RAISE EXCEPTION 'PAYMENT_IN_PROGRESS';
    END IF;
    UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v_c.id;
    UPDATE public.ads_campaigns SET status = 'cancelled', updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
    PERFORM public.ads_log(v_c.id, 'advertiser', 'cancelled', '{}'::jsonb);
  ELSE
    UPDATE public.ads_campaigns SET cancellation_requested_at = COALESCE(cancellation_requested_at, now()), updated_at = now()
    WHERE id = v_c.id RETURNING * INTO v_c;
    PERFORM public.ads_log(v_c.id, 'advertiser', 'cancellation_requested', jsonb_build_object('note', left(COALESCE(p_note, ''), 500)));
  END IF;
  RETURN public.ads_campaign_json(v_c);
END $$;

-- ---------------------------------------------------------------------------
-- 8. Advertiser reads
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_my_campaigns(p_status text DEFAULT NULL, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  PERFORM public.ads_require_user();
  RETURN COALESCE((SELECT jsonb_agg(public.ads_campaign_json(c) ORDER BY c.created_at DESC)
    FROM (SELECT * FROM public.ads_campaigns c WHERE c.advertiser_id = v_adv
            AND (p_status IS NULL OR public.ads_display_status(c) = p_status)
          ORDER BY c.created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0)) c), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.ads_campaign_detail(p_campaign_id uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  PERFORM public.ads_require_user();
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  RETURN public.ads_campaign_json(v_c) || jsonb_build_object(
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', m.day, 'impressions', m.impressions, 'clicks', m.clicks) ORDER BY m.day)
       FROM public.ads_metrics_daily m WHERE m.campaign_id = v_c.id
        AND m.day BETWEEN COALESCE(p_from, v_c.start_date) AND COALESCE(p_to, v_c.end_date)), '[]'::jsonb),
    'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'currency', p.currency,
         'status', p.status, 'receipt_number', p.receipt_number, 'paid_at', p.paid_at, 'refunded_amount', p.refunded_amount,
         'created_at', p.created_at) ORDER BY p.created_at DESC)
       FROM public.ads_payments p WHERE p.campaign_id = v_c.id), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'actor_role', e.actor_role,
         'created_at', e.created_at, 'reason', e.detail->>'reason') ORDER BY e.created_at DESC)
       FROM public.ads_campaign_events e WHERE e.campaign_id = v_c.id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.ads_my_overview(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_adv uuid := public.ads_my_advertiser_id();
  v_from date := COALESCE(p_from, current_date - 29);
  v_to date := COALESCE(p_to, current_date);
  v_imp bigint; v_clk bigint; v_spend numeric;
BEGIN
  PERFORM public.ads_require_user();
  SELECT COALESCE(sum(m.impressions),0), COALESCE(sum(m.clicks),0) INTO v_imp, v_clk
    FROM public.ads_metrics_daily m JOIN public.ads_campaigns c ON c.id = m.campaign_id
   WHERE c.advertiser_id = v_adv AND m.day BETWEEN v_from AND v_to;
  SELECT COALESCE(sum(p.amount - p.refunded_amount),0) INTO v_spend FROM public.ads_payments p
   WHERE p.advertiser_id = v_adv AND p.status IN ('succeeded','partially_refunded')
     AND p.paid_at::date BETWEEN v_from AND v_to;
  RETURN jsonb_build_object('from', v_from, 'to', v_to, 'impressions', v_imp, 'clicks', v_clk,
    'ctr', CASE WHEN v_imp > 0 THEN round(v_clk::numeric * 100 / v_imp, 2) END,
    'spend', v_spend, 'currency', 'GMD',
    'active_campaigns', (SELECT count(*) FROM public.ads_campaigns c WHERE c.advertiser_id = v_adv AND public.ads_display_status(c) = 'active'),
    'pending_campaigns', (SELECT count(*) FROM public.ads_campaigns c WHERE c.advertiser_id = v_adv AND public.ads_display_status(c) IN ('pending_review','pending_payment')),
    'total_campaigns', (SELECT count(*) FROM public.ads_campaigns c WHERE c.advertiser_id = v_adv),
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', day, 'impressions', i, 'clicks', k) ORDER BY day) FROM (
        SELECT m.day, sum(m.impressions) i, sum(m.clicks) k FROM public.ads_metrics_daily m
          JOIN public.ads_campaigns c ON c.id = m.campaign_id
         WHERE c.advertiser_id = v_adv AND m.day BETWEEN v_from AND v_to GROUP BY m.day) s), '[]'::jsonb),
    'by_placement', COALESCE((SELECT jsonb_agg(jsonb_build_object('placement_id', pid, 'name', nm, 'impressions', i, 'clicks', k)) FROM (
        SELECT c.placement_id pid, pl.name nm, sum(m.impressions) i, sum(m.clicks) k
          FROM public.ads_metrics_daily m JOIN public.ads_campaigns c ON c.id = m.campaign_id
          JOIN public.ads_placements pl ON pl.id = c.placement_id
         WHERE c.advertiser_id = v_adv AND m.day BETWEEN v_from AND v_to GROUP BY c.placement_id, pl.name) s), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.ads_my_payments(p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  PERFORM public.ads_require_user();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'campaign_id', p.campaign_id, 'campaign_name', c.name,
      'amount', p.amount, 'currency', p.currency, 'status', p.status, 'receipt_number', p.receipt_number,
      'paid_at', p.paid_at, 'refunded_amount', p.refunded_amount, 'created_at', p.created_at) ORDER BY p.created_at DESC)
    FROM (SELECT * FROM public.ads_payments WHERE advertiser_id = v_adv ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit,1),200)) p
    JOIN public.ads_campaigns c ON c.id = p.campaign_id), '[]'::jsonb);
END $$;

-- Polled by the "payment return" page. Only server-confirmed state is reported.
CREATE OR REPLACE FUNCTION public.ads_payment_status(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_p public.ads_payments;
BEGIN
  SELECT c.* INTO v_c FROM public.ads_campaigns c WHERE c.id = p_campaign_id AND c.advertiser_id = public.ads_my_advertiser_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO v_p FROM public.ads_payments WHERE campaign_id = v_c.id ORDER BY created_at DESC LIMIT 1;
  RETURN jsonb_build_object('paid', v_c.paid_at IS NOT NULL, 'campaign_status', public.ads_display_status(v_c),
    'payment_status', v_p.status, 'receipt_number', v_p.receipt_number, 'needs_review', COALESCE(v_p.needs_review, false));
END $$;

-- "Promote" buttons: existing promotions for a list of products.
CREATE OR REPLACE FUNCTION public.ads_product_promotions(p_product_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_adv uuid := public.ads_my_advertiser_id();
BEGIN
  PERFORM public.ads_require_user();
  IF v_adv IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('product_id', product_id, 'campaign_id', id,
      'display_status', public.ads_display_status(c), 'placement_id', placement_id, 'end_date', end_date))
    FROM (SELECT DISTINCT ON (c.product_id) c.* FROM public.ads_campaigns c
           WHERE c.advertiser_id = v_adv AND c.product_id = ANY (p_product_ids)
             AND c.status NOT IN ('cancelled','rejected')
             AND public.ads_display_status(c) <> 'expired'
           ORDER BY c.product_id,
             CASE public.ads_display_status(c) WHEN 'active' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'pending_review' THEN 2
                  WHEN 'pending_payment' THEN 3 WHEN 'paused' THEN 4 ELSE 5 END, c.created_at DESC) c), '[]'::jsonb);
END $$;

-- ---------------------------------------------------------------------------
-- 9. Payments (service_role only: called by the edge functions, never by a browser)
-- ---------------------------------------------------------------------------

-- Called by the checkout edge function *with the user's JWT forwarded*, so auth.uid() is the payer.
CREATE OR REPLACE FUNCTION public.ads_prepare_payment(p_campaign_id uuid, p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := public.ads_require_user();
  v_adv public.ads_advertisers;
  v_c public.ads_campaigns;
  v_pl public.ads_placements;
  v_res public.ads_reservations;
  v_pay public.ads_payments;
  v_hold integer := (public.ads_setting('hold_minutes', '30'::jsonb) #>> '{}')::int;
BEGIN
  IF char_length(COALESCE(p_idempotency_key, '')) NOT BETWEEN 12 AND 128 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;
  SELECT * INTO v_adv FROM public.ads_advertisers WHERE user_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADVERTISER_REQUIRED'; END IF;
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id AND advertiser_id = v_adv.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_c.paid_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.ads_payments WHERE campaign_id = v_c.id AND status IN ('succeeded','partially_refunded')) THEN
    RAISE EXCEPTION 'ALREADY_PAID';
  END IF;
  IF v_c.status <> 'pending_payment' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_c.amount_due <= 0 THEN RAISE EXCEPTION 'PRICE_NOT_AVAILABLE'; END IF;
  IF v_c.start_date < current_date THEN RAISE EXCEPTION 'INVALID_START_DATE'; END IF;

  SELECT * INTO v_pl FROM public.ads_placements WHERE id = v_c.placement_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLACEMENT_NOT_FOUND'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ads:' || v_c.placement_id || ':' || v_c.scope_key));
  SELECT * INTO v_res FROM public.ads_reservations WHERE campaign_id = v_c.id FOR UPDATE;
  IF NOT FOUND OR v_res.status = 'released' OR (v_res.status = 'held' AND v_res.hold_expires_at <= now()) THEN
    -- Hold lapsed: only continue if the slot is still free.
    IF public.ads_peak_booked(v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, v_c.id) >= v_pl.capacity THEN
      RAISE EXCEPTION 'SLOT_UNAVAILABLE';
    END IF;
    INSERT INTO public.ads_reservations (campaign_id, placement_id, scope_key, start_date, end_date, status, hold_expires_at)
    VALUES (v_c.id, v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, 'held', now() + make_interval(mins => v_hold))
    ON CONFLICT (campaign_id) DO UPDATE SET status = 'held', hold_expires_at = EXCLUDED.hold_expires_at, updated_at = now();
  ELSE
    -- Give the payer the full window to finish checkout.
    UPDATE public.ads_reservations SET hold_expires_at = GREATEST(hold_expires_at, now() + make_interval(mins => v_hold)), updated_at = now()
     WHERE campaign_id = v_c.id AND status = 'held';
  END IF;

  SELECT * INTO v_pay FROM public.ads_payments WHERE campaign_id = v_c.id AND status IN ('created','pending');
  IF NOT FOUND THEN
    INSERT INTO public.ads_payments (campaign_id, advertiser_id, idempotency_key, amount, currency, status)
    VALUES (v_c.id, v_adv.id, p_idempotency_key, v_c.amount_due, 'GMD', 'created')
    ON CONFLICT (advertiser_id, idempotency_key) DO UPDATE SET updated_at = now()
    RETURNING * INTO v_pay;
  END IF;

  RETURN jsonb_build_object('payment_id', v_pay.id, 'amount', v_pay.amount, 'currency', v_pay.currency,
    'status', v_pay.status, 'payment_link', CASE WHEN v_pay.status = 'pending' THEN v_pay.provider_payload->>'payment_link' END,
    'campaign_id', v_c.id, 'campaign_name', v_c.name);
END $$;

CREATE OR REPLACE FUNCTION public.ads_attach_provider(p_payment_id uuid, p_intent_id text, p_link text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.ads_payments SET status = 'pending', provider_intent_id = COALESCE(p_intent_id, provider_intent_id),
    provider_payload = COALESCE(provider_payload, '{}'::jsonb) || COALESCE(p_payload, '{}'::jsonb) || jsonb_build_object('payment_link', p_link),
    updated_at = now()
  WHERE id = p_payment_id AND status IN ('created','pending');
$$;

CREATE OR REPLACE FUNCTION public.ads_fail_payment(p_payment_id uuid, p_message text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.ads_payments SET status = 'failed', updated_at = now(),
    provider_payload = COALESCE(provider_payload, '{}'::jsonb) || jsonb_build_object('error', left(COALESCE(p_message, ''), 300))
  WHERE id = p_payment_id AND status IN ('created','pending');
$$;

-- Webhook entry point. Idempotent on the event id; never trusts amounts from the browser.
CREATE OR REPLACE FUNCTION public.ads_process_payment(p_event_id text, p_event_type text, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_meta jsonb := COALESCE(p_payload->'metadata', '{}'::jsonb);
  v_pid uuid;
  v_pay public.ads_payments;
  v_c public.ads_campaigns;
  v_pl public.ads_placements;
  v_res public.ads_reservations;
  v_amount numeric;
  v_inserted boolean;
  v_type text := lower(COALESCE(p_event_type, ''));
  v_intent text := NULLIF(COALESCE(p_payload->>'id', p_payload->>'payment_intent_id'), '');
BEGIN
  BEGIN
    v_pid := (v_meta->>'ads_payment_id')::uuid;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_metadata');
  END;
  IF v_pid IS NULL THEN RETURN jsonb_build_object('success', false, 'reason', 'not_an_ads_payment'); END IF;

  INSERT INTO public.ads_payment_events (event_id, event_type, payment_id, outcome)
  VALUES (left(p_event_id, 240), v_type, v_pid, 'received') ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF NOT v_inserted THEN RETURN jsonb_build_object('success', true, 'duplicate', true); END IF;

  SELECT * INTO v_pay FROM public.ads_payments WHERE id = v_pid FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.ads_payment_events SET outcome = 'unknown_payment' WHERE event_id = left(p_event_id, 240);
    RETURN jsonb_build_object('success', false, 'reason', 'unknown_payment');
  END IF;
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = v_pay.campaign_id FOR UPDATE;

  IF v_type IN ('charge.succeeded', 'payment.succeeded', 'payment.completed', 'charge.completed') THEN
    BEGIN v_amount := NULLIF(p_payload->>'amount', '')::numeric; EXCEPTION WHEN others THEN v_amount := NULL; END;
    IF v_pay.provider_intent_id IS NOT NULL AND v_intent IS NOT NULL AND v_intent <> v_pay.provider_intent_id
       AND COALESCE(v_meta->>'ads_payment_id', '') <> v_pay.id::text THEN
      UPDATE public.ads_payments SET needs_review = true, review_note = 'Provider reference mismatch', updated_at = now() WHERE id = v_pay.id;
      UPDATE public.ads_payment_events SET outcome = 'reference_mismatch' WHERE event_id = left(p_event_id, 240);
      RETURN jsonb_build_object('success', false, 'reason', 'reference_mismatch');
    END IF;
    IF v_amount IS NULL OR v_amount <> v_pay.amount
       OR upper(COALESCE(p_payload->>'currency', 'GMD')) <> v_pay.currency THEN
      UPDATE public.ads_payments SET needs_review = true,
        review_note = 'Amount or currency did not match (expected ' || v_pay.amount || ' ' || v_pay.currency || ')', updated_at = now()
      WHERE id = v_pay.id;
      UPDATE public.ads_payment_events SET outcome = 'amount_mismatch' WHERE event_id = left(p_event_id, 240);
      RETURN jsonb_build_object('success', false, 'reason', 'amount_mismatch');
    END IF;
    IF v_pay.status IN ('succeeded','partially_refunded','refunded') THEN
      UPDATE public.ads_payment_events SET outcome = 'already_succeeded' WHERE event_id = left(p_event_id, 240);
      RETURN jsonb_build_object('success', true, 'already', true);
    END IF;

    UPDATE public.ads_payments SET status = 'succeeded', paid_at = now(), provider_intent_id = COALESCE(provider_intent_id, v_intent),
      receipt_number = 'JDA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.ads_receipt_seq')::text, 6, '0'), updated_at = now()
    WHERE id = v_pay.id RETURNING * INTO v_pay;

    -- Re-check the slot: if the hold lapsed AND the slot filled in the meantime, do not run it; flag for refund.
    SELECT * INTO v_pl FROM public.ads_placements WHERE id = v_c.placement_id;
    PERFORM pg_advisory_xact_lock(hashtext('ads:' || v_c.placement_id || ':' || v_c.scope_key));
    SELECT * INTO v_res FROM public.ads_reservations WHERE campaign_id = v_c.id FOR UPDATE;
    IF v_c.status <> 'pending_payment' OR (v_res.status IS DISTINCT FROM 'confirmed' AND (
         v_res.id IS NULL OR v_res.status = 'released' OR v_res.hold_expires_at <= now())
         AND public.ads_peak_booked(v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, v_c.id) >= v_pl.capacity) THEN
      UPDATE public.ads_payments SET needs_review = true,
        review_note = 'Paid, but the slot or campaign was no longer available. Refund or rebook.' WHERE id = v_pay.id;
      UPDATE public.ads_campaigns SET paid_at = now(), updated_at = now() WHERE id = v_c.id AND v_c.status = 'pending_payment';
      UPDATE public.ads_payment_events SET outcome = 'paid_needs_review' WHERE event_id = left(p_event_id, 240);
      PERFORM public.ads_log(v_c.id, 'system', 'paid_needs_review', jsonb_build_object('payment_id', v_pay.id));
      RETURN jsonb_build_object('success', true, 'needs_review', true);
    END IF;

    INSERT INTO public.ads_reservations (campaign_id, placement_id, scope_key, start_date, end_date, status)
    VALUES (v_c.id, v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, 'confirmed')
    ON CONFLICT (campaign_id) DO UPDATE SET status = 'confirmed', hold_expires_at = NULL, updated_at = now();
    UPDATE public.ads_campaigns SET paid_at = now(),
      status = CASE WHEN review_decision = 'approved' THEN 'approved' ELSE 'pending_review' END, updated_at = now()
    WHERE id = v_c.id;
    UPDATE public.ads_payment_events SET outcome = 'succeeded' WHERE event_id = left(p_event_id, 240);
    PERFORM public.ads_log(v_c.id, 'system', 'payment_confirmed', jsonb_build_object('payment_id', v_pay.id, 'amount', v_pay.amount));
    RETURN jsonb_build_object('success', true, 'paid', true);

  ELSIF v_type IN ('charge.failed', 'payment.failed', 'charge.cancelled', 'payment.cancelled', 'charge.expired') THEN
    IF v_pay.status IN ('created','pending') THEN
      UPDATE public.ads_payments SET status = CASE WHEN v_type LIKE '%cancel%' THEN 'cancelled' ELSE 'failed' END, updated_at = now() WHERE id = v_pay.id;
    END IF;
    UPDATE public.ads_payment_events SET outcome = 'failed' WHERE event_id = left(p_event_id, 240);
    PERFORM public.ads_log(v_c.id, 'system', 'payment_failed', jsonb_build_object('payment_id', v_pay.id));
    RETURN jsonb_build_object('success', true, 'failed', true);

  ELSIF v_type IN ('charge.refunded', 'payment.refunded') THEN
    BEGIN v_amount := COALESCE(NULLIF(p_payload->>'refunded_amount', '')::numeric, NULLIF(p_payload->>'amount', '')::numeric, v_pay.amount);
    EXCEPTION WHEN others THEN v_amount := v_pay.amount; END;
    v_amount := LEAST(v_amount, v_pay.amount);
    UPDATE public.ads_payments SET refunded_amount = v_amount,
      status = CASE WHEN v_amount >= amount THEN 'refunded' ELSE 'partially_refunded' END, updated_at = now() WHERE id = v_pay.id;
    IF v_amount >= v_pay.amount THEN
      UPDATE public.ads_campaigns SET status = 'cancelled', updated_at = now() WHERE id = v_c.id;
      UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v_c.id;
    END IF;
    UPDATE public.ads_payment_events SET outcome = 'refunded' WHERE event_id = left(p_event_id, 240);
    PERFORM public.ads_log(v_c.id, 'system', 'payment_refunded', jsonb_build_object('payment_id', v_pay.id, 'amount', v_amount));
    RETURN jsonb_build_object('success', true, 'refunded', true);
  END IF;

  UPDATE public.ads_payment_events SET outcome = 'ignored' WHERE event_id = left(p_event_id, 240);
  RETURN jsonb_build_object('success', true, 'ignored', true);
END $$;

-- ---------------------------------------------------------------------------
-- 10. Public delivery + tracking (anonymous). Minimal data only.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_get_ads(p_placement text, p_scope text DEFAULT NULL, p_limit integer DEFAULT 1, p_exclude uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 12);
  v_scope text := COALESCE(p_scope, '');
BEGIN
  IF p_placement NOT IN (SELECT id FROM public.ads_placements WHERE is_active) THEN RETURN '[]'::jsonb; END IF;
  IF p_placement = 'sponsored_product' THEN
    v_limit := LEAST(v_limit, (public.ads_setting('sponsored_max_per_view', '4'::jsonb) #>> '{}')::int);
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object(
      'campaign_id', c.id, 'placement_id', c.placement_id, 'kind', c.kind, 'headline', c.headline,
      'href', c.destination_url,
      'product_id', c.product_id, 'title', p.title, 'price', p.price, 'currency', p.currency, 'product_image', p.main_image,
      'image_desktop', (SELECT image_url FROM public.ads_creatives WHERE campaign_id = c.id AND device IN ('desktop','default') ORDER BY (device = 'desktop') DESC LIMIT 1),
      'image_mobile',  (SELECT image_url FROM public.ads_creatives WHERE campaign_id = c.id AND device IN ('mobile','default') ORDER BY (device = 'mobile') DESC LIMIT 1),
      'alt', (SELECT alt_text FROM public.ads_creatives WHERE campaign_id = c.id AND alt_text IS NOT NULL LIMIT 1)
    ) AS x
    FROM public.ads_campaigns c
    LEFT JOIN public.products p ON p.id = c.product_id
    WHERE c.placement_id = p_placement AND c.scope_key = v_scope
      AND public.ads_is_deliverable(c)
      AND NOT (c.id = ANY (COALESCE(p_exclude, '{}')))
    ORDER BY random() LIMIT v_limit) s), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.ads_track(p_campaign uuid, p_kind text, p_visitor text, p_placement text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_c public.ads_campaigns;
  v_headers jsonb;
  v_ua text;
  v_vkey text;
  v_bucket bigint;
  v_rows integer;
BEGIN
  IF p_kind NOT IN ('impression','click') OR p_visitor !~ '^[A-Za-z0-9_-]{16,64}$' THEN RETURN jsonb_build_object('counted', false); END IF;
  BEGIN v_headers := COALESCE(NULLIF(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  EXCEPTION WHEN others THEN v_headers := '{}'::jsonb; END;
  v_ua := lower(COALESCE(v_headers->>'user-agent', ''));
  IF v_ua = '' OR v_ua ~ '(bot|crawl|spider|slurp|headless|phantom|curl/|wget|python-requests|httpclient|monitor|preview)' THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'automated');
  END IF;

  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign;
  IF NOT FOUND OR NOT public.ads_is_deliverable(v_c) THEN RETURN jsonb_build_object('counted', false); END IF;
  IF p_placement IS NOT NULL AND p_placement <> v_c.placement_id THEN RETURN jsonb_build_object('counted', false); END IF;

  v_vkey := md5(p_visitor || ':' || current_date::text);
  -- Per-visitor ceiling per hour across all campaigns.
  IF (SELECT count(*) FROM public.ads_event_dedupe WHERE vkey = v_vkey AND created_at > now() - interval '1 hour') > 300 THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'rate_limited');
  END IF;

  IF p_kind = 'click' AND NOT EXISTS (SELECT 1 FROM public.ads_event_dedupe
        WHERE campaign_id = p_campaign AND kind = 'impression' AND vkey = v_vkey) THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'no_impression');
  END IF;

  v_bucket := CASE WHEN p_kind = 'impression' THEN floor(extract(epoch FROM now()) / 3600)
                   ELSE floor(extract(epoch FROM now()) / 600) END;
  INSERT INTO public.ads_event_dedupe (campaign_id, kind, vkey, bucket) VALUES (p_campaign, p_kind, v_vkey, v_bucket)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RETURN jsonb_build_object('counted', false, 'reason', 'duplicate'); END IF;

  INSERT INTO public.ads_metrics_daily (campaign_id, day, impressions, clicks)
  VALUES (p_campaign, current_date, (p_kind = 'impression')::int, (p_kind = 'click')::int)
  ON CONFLICT (campaign_id, day) DO UPDATE SET
    impressions = public.ads_metrics_daily.impressions + (p_kind = 'impression')::int,
    clicks      = public.ads_metrics_daily.clicks      + (p_kind = 'click')::int;
  RETURN jsonb_build_object('counted', true);
END $$;

CREATE OR REPLACE FUNCTION public.ads_prune_events()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  WITH d AS (DELETE FROM public.ads_event_dedupe WHERE created_at < now() - interval '2 days' RETURNING 1) SELECT count(*) INTO n FROM d;
  PERFORM public.ads_release_expired_holds();
  RETURN n;
END $$;

-- ---------------------------------------------------------------------------
-- 11. Admin
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_admin_list(p_status text DEFAULT NULL, p_search text DEFAULT NULL, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  RETURN jsonb_build_object(
    'counts', COALESCE((SELECT jsonb_object_agg(s, n) FROM (
        SELECT public.ads_display_status(c) s, count(*) n FROM public.ads_campaigns c GROUP BY 1) t), '{}'::jsonb),
    'items', COALESCE((SELECT jsonb_agg(public.ads_campaign_json(c) || jsonb_build_object(
          'advertiser', jsonb_build_object('id', a.id, 'display_name', a.display_name, 'business_name', a.business_name, 'kind', a.kind),
          'payment_needs_review', EXISTS (SELECT 1 FROM public.ads_payments p WHERE p.campaign_id = c.id AND p.needs_review))
        ORDER BY c.created_at DESC)
      FROM (SELECT * FROM public.ads_campaigns c
             WHERE (p_status IS NULL OR public.ads_display_status(c) = p_status)
               AND (p_search IS NULL OR c.name ILIKE '%' || p_search || '%'
                    OR EXISTS (SELECT 1 FROM public.ads_advertisers a2 WHERE a2.id = c.advertiser_id
                               AND (a2.display_name ILIKE '%' || p_search || '%' OR a2.business_name ILIKE '%' || p_search || '%')))
             ORDER BY c.created_at DESC LIMIT LEAST(GREATEST(p_limit,1),200) OFFSET GREATEST(p_offset,0)) c
      JOIN public.ads_advertisers a ON a.id = c.advertiser_id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_get(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns; v_a public.ads_advertisers;
BEGIN
  PERFORM public.ads_require_admin();
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO v_a FROM public.ads_advertisers WHERE id = v_c.advertiser_id;
  RETURN public.ads_campaign_json(v_c) || jsonb_build_object(
    'advertiser', jsonb_build_object('id', v_a.id, 'user_id', v_a.user_id, 'kind', v_a.kind, 'display_name', v_a.display_name,
        'business_name', v_a.business_name, 'contact_email', v_a.contact_email, 'phone', v_a.phone, 'website', v_a.website, 'status', v_a.status,
        'campaign_count', (SELECT count(*) FROM public.ads_campaigns WHERE advertiser_id = v_a.id),
        'total_paid', (SELECT COALESCE(sum(amount - refunded_amount), 0) FROM public.ads_payments WHERE advertiser_id = v_a.id AND status IN ('succeeded','partially_refunded'))),
    'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'status', p.status, 'receipt_number', p.receipt_number,
         'paid_at', p.paid_at, 'refunded_amount', p.refunded_amount, 'refund_reference', p.refund_reference, 'needs_review', p.needs_review,
         'review_note', p.review_note, 'provider_intent_id', p.provider_intent_id, 'created_at', p.created_at) ORDER BY p.created_at DESC)
       FROM public.ads_payments p WHERE p.campaign_id = v_c.id), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'actor_role', e.actor_role, 'detail', e.detail, 'created_at', e.created_at) ORDER BY e.created_at DESC)
       FROM public.ads_campaign_events e WHERE e.campaign_id = v_c.id), '[]'::jsonb),
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', m.day, 'impressions', m.impressions, 'clicks', m.clicks) ORDER BY m.day)
       FROM public.ads_metrics_daily m WHERE m.campaign_id = v_c.id), '[]'::jsonb),
    'availability_peak', public.ads_peak_booked(v_c.placement_id, v_c.scope_key, v_c.start_date, v_c.end_date, v_c.id),
    'placement_capacity', (SELECT capacity FROM public.ads_placements WHERE id = v_c.placement_id));
END $$;

-- decision: approve | reject. Approval never marks anything paid.
CREATE OR REPLACE FUNCTION public.ads_admin_review(p_campaign_id uuid, p_decision text, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_admin uuid := public.ads_require_admin(); v_c public.ads_campaigns;
BEGIN
  IF p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  IF p_decision = 'reject' AND char_length(trim(COALESCE(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_c.status NOT IN ('pending_payment','pending_review') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  IF p_decision = 'approve' THEN
    UPDATE public.ads_campaigns SET review_decision = 'approved', reviewed_by = v_admin, reviewed_at = now(), rejection_reason = NULL,
      status = CASE WHEN paid_at IS NOT NULL THEN 'approved' ELSE status END, updated_at = now()
    WHERE id = v_c.id RETURNING * INTO v_c;
  ELSE
    UPDATE public.ads_campaigns SET review_decision = 'rejected', reviewed_by = v_admin, reviewed_at = now(), rejection_reason = trim(p_reason),
      status = 'rejected', updated_at = now()
    WHERE id = v_c.id RETURNING * INTO v_c;
    UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v_c.id;
    -- A rejected campaign that was already paid needs a refund decision.
    UPDATE public.ads_payments SET needs_review = true, review_note = 'Campaign rejected after payment. Refund required.', updated_at = now()
     WHERE campaign_id = v_c.id AND status = 'succeeded';
  END IF;
  PERFORM public.ads_log(v_c.id, 'admin', p_decision, jsonb_build_object('reason', left(COALESCE(p_reason, ''), 500)));
  RETURN public.ads_campaign_json(v_c);
END $$;

-- action: pause | resume | remove
CREATE OR REPLACE FUNCTION public.ads_admin_set_state(p_campaign_id uuid, p_action text, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c public.ads_campaigns;
BEGIN
  PERFORM public.ads_require_admin();
  IF p_action NOT IN ('pause','resume','remove') THEN RAISE EXCEPTION 'INVALID_ACTION'; END IF;
  IF p_action IN ('pause','remove') AND char_length(trim(COALESCE(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT * INTO v_c FROM public.ads_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF p_action = 'pause' THEN
    IF v_c.status <> 'approved' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE public.ads_campaigns SET status = 'paused', paused_by = 'admin', updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
  ELSIF p_action = 'resume' THEN
    IF v_c.status <> 'paused' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE public.ads_campaigns SET status = 'approved', paused_by = NULL, updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
  ELSE
    IF v_c.status = 'cancelled' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v_c.id;
    UPDATE public.ads_campaigns SET status = 'cancelled', paused_by = NULL, updated_at = now() WHERE id = v_c.id RETURNING * INTO v_c;
    UPDATE public.ads_payments SET needs_review = true, review_note = 'Campaign removed by admin. Decide on a refund.', updated_at = now()
     WHERE campaign_id = v_c.id AND status = 'succeeded';
  END IF;
  PERFORM public.ads_log(v_c.id, 'admin', p_action, jsonb_build_object('reason', left(COALESCE(p_reason, ''), 500)));
  RETURN public.ads_campaign_json(v_c);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_placements()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(pl) || jsonb_build_object('prices', COALESCE((
      SELECT jsonb_agg(to_jsonb(pp) ORDER BY pp.duration_days) FROM public.ads_placement_prices pp WHERE pp.placement_id = pl.id), '[]'::jsonb))
      ORDER BY pl.sort_order) FROM public.ads_placements pl), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_upsert_placement(p_id text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.ads_placements;
BEGIN
  PERFORM public.ads_require_admin();
  UPDATE public.ads_placements SET
    name = COALESCE(NULLIF(trim(p_data->>'name'), ''), name),
    description = COALESCE(p_data->>'description', description),
    capacity = COALESCE(NULLIF(p_data->>'capacity', '')::int, capacity),
    is_active = COALESCE(NULLIF(p_data->>'is_active', '')::boolean, is_active),
    sort_order = COALESCE(NULLIF(p_data->>'sort_order', '')::int, sort_order),
    updated_at = now()
  WHERE id = p_id RETURNING * INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  RETURN to_jsonb(v);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_upsert_price(p_placement text, p_duration integer, p_price numeric, p_active boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.ads_placement_prices;
BEGIN
  PERFORM public.ads_require_admin();
  IF p_active AND COALESCE(p_price, 0) <= 0 THEN RAISE EXCEPTION 'PRICE_MUST_BE_POSITIVE'; END IF;
  INSERT INTO public.ads_placement_prices (placement_id, duration_days, price, is_active)
  VALUES (p_placement, p_duration, p_price, p_active)
  ON CONFLICT (placement_id, duration_days) DO UPDATE SET price = EXCLUDED.price, is_active = EXCLUDED.is_active, updated_at = now()
  RETURNING * INTO v;
  RETURN to_jsonb(v);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_set_setting(p_key text, p_value jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  IF p_key NOT IN ('hold_minutes','min_lead_days','max_days_ahead','sponsored_max_per_view','terms_version') THEN RAISE EXCEPTION 'UNKNOWN_SETTING'; END IF;
  INSERT INTO public.ads_settings (key, value) VALUES (p_key, p_value)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  RETURN COALESCE((SELECT jsonb_object_agg(key, value) FROM public.ads_settings WHERE key <> 'creative_url_regex'), '{}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_payments(p_filter text DEFAULT NULL, p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'campaign_id', p.campaign_id, 'campaign_name', c.name,
      'advertiser', a.display_name, 'amount', p.amount, 'status', p.status, 'receipt_number', p.receipt_number, 'paid_at', p.paid_at,
      'refunded_amount', p.refunded_amount, 'refund_reference', p.refund_reference, 'needs_review', p.needs_review,
      'review_note', p.review_note, 'created_at', p.created_at) ORDER BY p.created_at DESC)
    FROM (SELECT * FROM public.ads_payments WHERE
            (p_filter IS NULL OR (p_filter = 'needs_review' AND needs_review) OR status = p_filter)
          ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit,1),300)) p
    JOIN public.ads_campaigns c ON c.id = p.campaign_id JOIN public.ads_advertisers a ON a.id = p.advertiser_id), '[]'::jsonb);
END $$;

-- Records a refund that was actually made in ModemPay. It does NOT move money by itself.
CREATE OR REPLACE FUNCTION public.ads_admin_record_refund(p_payment_id uuid, p_amount numeric, p_reference text, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.ads_payments; v_admin uuid := public.ads_require_admin();
BEGIN
  IF COALESCE(p_amount, 0) <= 0 OR char_length(trim(COALESCE(p_reference, ''))) < 3 THEN RAISE EXCEPTION 'REFUND_DETAILS_REQUIRED'; END IF;
  SELECT * INTO v FROM public.ads_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v.status NOT IN ('succeeded','partially_refunded') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v.refunded_amount + p_amount > v.amount THEN RAISE EXCEPTION 'REFUND_EXCEEDS_PAYMENT'; END IF;
  UPDATE public.ads_payments SET refunded_amount = refunded_amount + p_amount,
    status = CASE WHEN refunded_amount + p_amount >= amount THEN 'refunded' ELSE 'partially_refunded' END,
    refund_reference = trim(p_reference), refund_note = left(COALESCE(p_note, ''), 500), needs_review = false, updated_at = now()
  WHERE id = v.id RETURNING * INTO v;
  IF v.status = 'refunded' THEN
    UPDATE public.ads_campaigns SET status = 'cancelled', updated_at = now() WHERE id = v.campaign_id AND status <> 'cancelled';
    UPDATE public.ads_reservations SET status = 'released', updated_at = now() WHERE campaign_id = v.campaign_id;
  END IF;
  PERFORM public.ads_log(v.campaign_id, 'admin', 'refund_recorded', jsonb_build_object('amount', p_amount, 'reference', p_reference));
  RETURN jsonb_build_object('id', v.id, 'status', v.status, 'refunded_amount', v.refunded_amount);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_overview(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_from date := COALESCE(p_from, current_date - 29); v_to date := COALESCE(p_to, current_date);
BEGIN
  PERFORM public.ads_require_admin();
  RETURN jsonb_build_object('from', v_from, 'to', v_to,
    'revenue', (SELECT COALESCE(sum(amount - refunded_amount), 0) FROM public.ads_payments WHERE status IN ('succeeded','partially_refunded') AND paid_at::date BETWEEN v_from AND v_to),
    'gross', (SELECT COALESCE(sum(amount), 0) FROM public.ads_payments WHERE status IN ('succeeded','partially_refunded','refunded') AND paid_at::date BETWEEN v_from AND v_to),
    'refunded', (SELECT COALESCE(sum(refunded_amount), 0) FROM public.ads_payments WHERE paid_at::date BETWEEN v_from AND v_to),
    'impressions', (SELECT COALESCE(sum(impressions), 0) FROM public.ads_metrics_daily WHERE day BETWEEN v_from AND v_to),
    'clicks', (SELECT COALESCE(sum(clicks), 0) FROM public.ads_metrics_daily WHERE day BETWEEN v_from AND v_to),
    'pending_review', (SELECT count(*) FROM public.ads_campaigns c WHERE public.ads_display_status(c) = 'pending_review'),
    'active', (SELECT count(*) FROM public.ads_campaigns c WHERE public.ads_display_status(c) = 'active'),
    'payments_needing_review', (SELECT count(*) FROM public.ads_payments WHERE needs_review),
    'advertisers', (SELECT count(*) FROM public.ads_advertisers),
    'by_placement', COALESCE((SELECT jsonb_agg(jsonb_build_object('placement_id', pid, 'name', nm, 'impressions', i, 'clicks', k, 'revenue', r)) FROM (
        SELECT pl.id pid, pl.name nm,
          COALESCE((SELECT sum(m.impressions) FROM public.ads_metrics_daily m JOIN public.ads_campaigns c ON c.id = m.campaign_id
                     WHERE c.placement_id = pl.id AND m.day BETWEEN v_from AND v_to), 0) i,
          COALESCE((SELECT sum(m.clicks) FROM public.ads_metrics_daily m JOIN public.ads_campaigns c ON c.id = m.campaign_id
                     WHERE c.placement_id = pl.id AND m.day BETWEEN v_from AND v_to), 0) k,
          COALESCE((SELECT sum(p.amount - p.refunded_amount) FROM public.ads_payments p JOIN public.ads_campaigns c ON c.id = p.campaign_id
                     WHERE c.placement_id = pl.id AND p.status IN ('succeeded','partially_refunded') AND p.paid_at::date BETWEEN v_from AND v_to), 0) r
        FROM public.ads_placements pl) s), '[]'::jsonb),
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', day, 'impressions', i, 'clicks', k) ORDER BY day) FROM (
        SELECT day, sum(impressions) i, sum(clicks) k FROM public.ads_metrics_daily WHERE day BETWEEN v_from AND v_to GROUP BY day) s), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_advertisers(p_search text DEFAULT NULL, p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'display_name', a.display_name, 'business_name', a.business_name,
      'contact_email', a.contact_email, 'phone', a.phone, 'status', a.status, 'created_at', a.created_at,
      'campaigns', (SELECT count(*) FROM public.ads_campaigns WHERE advertiser_id = a.id),
      'total_paid', (SELECT COALESCE(sum(amount - refunded_amount), 0) FROM public.ads_payments WHERE advertiser_id = a.id AND status IN ('succeeded','partially_refunded')))
      ORDER BY a.created_at DESC)
    FROM (SELECT * FROM public.ads_advertisers WHERE p_search IS NULL OR display_name ILIKE '%' || p_search || '%' OR business_name ILIKE '%' || p_search || '%' OR contact_email ILIKE '%' || p_search || '%'
          ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit,1),300)) a), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.ads_admin_set_advertiser_status(p_advertiser_id uuid, p_status text, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ads_require_admin();
  IF p_status NOT IN ('active','suspended') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  UPDATE public.ads_advertisers SET status = p_status, updated_at = now() WHERE id = p_advertiser_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 12. Function privileges
-- ---------------------------------------------------------------------------

DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'ads\_%' ESCAPE '\' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- Public (anonymous): delivery, tracking, availability.
GRANT EXECUTE ON FUNCTION public.ads_get_ads(text, text, integer, uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ads_track(uuid, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ads_availability(text, text, date, date) TO anon, authenticated;

-- Signed-in advertisers.
GRANT EXECUTE ON FUNCTION public.ads_ensure_advertiser(text, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_save_draft(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_submit_campaign(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_reopen_draft(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_delete_draft(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_set_paused(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_cancel_campaign(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_my_campaigns(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_campaign_detail(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_my_overview(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_my_payments(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_payment_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_product_promotions(uuid[]) TO authenticated;

-- Admin (each function also checks is_juladirect_admin() itself).
GRANT EXECUTE ON FUNCTION public.ads_admin_list(text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_get(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_review(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_set_state(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_placements() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_upsert_placement(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_upsert_price(text, integer, numeric, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_set_setting(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_payments(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_record_refund(uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_overview(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_advertisers(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ads_admin_set_advertiser_status(uuid, text, text) TO authenticated;

-- Payment preparation runs with the payer's JWT (edge function forwards it) so auth.uid() is the advertiser.
GRANT EXECUTE ON FUNCTION public.ads_prepare_payment(uuid, text) TO authenticated;
-- ads_attach_provider / ads_fail_payment / ads_process_payment / ads_prune_events: service_role only (granted above).

COMMIT;
