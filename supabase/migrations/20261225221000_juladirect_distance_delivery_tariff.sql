-- JulaDirect distance-delivery tariff (GMD).
-- Launch proposal benchmarked against published Greater Banjul courier bands.
-- This is configuration only; quote RPC integration is a separate server-side step.
CREATE TABLE IF NOT EXISTS public.juladirect_delivery_pricing_rates (
  route text PRIMARY KEY CHECK (route IN (
    'same_station',
    'station_transfer',
    'station_to_home',
    'seller_to_buyer_station',
    'seller_to_home'
  )),
  base_fee numeric(10,2) NOT NULL DEFAULT 40 CHECK (base_fee >= 0),
  per_km_fee numeric(10,2) NOT NULL DEFAULT 20 CHECK (per_km_fee >= 0),
  minimum_fee numeric(10,2) NOT NULL DEFAULT 100 CHECK (minimum_fee >= 0),
  station_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (station_fee >= 0),
  rounding_increment numeric(10,2) NOT NULL DEFAULT 5 CHECK (rounding_increment > 0),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.juladirect_delivery_pricing_rates IS
  'Server-side GMD delivery tariff configuration. Distances must be calculated/validated server-side; never accept client-calculated prices.';

INSERT INTO public.juladirect_delivery_pricing_rates
  (route, base_fee, per_km_fee, minimum_fee, station_fee, rounding_increment, is_active)
VALUES
  ('same_station', 0, 0, 0, 0, 5, true),
  ('station_transfer', 40, 20, 100, 0, 5, true),
  ('station_to_home', 40, 20, 100, 0, 5, true),
  ('seller_to_buyer_station', 40, 20, 100, 50, 5, true),
  ('seller_to_home', 40, 20, 100, 0, 5, true)
ON CONFLICT (route) DO UPDATE SET
  base_fee = EXCLUDED.base_fee,
  per_km_fee = EXCLUDED.per_km_fee,
  minimum_fee = EXCLUDED.minimum_fee,
  station_fee = EXCLUDED.station_fee,
  rounding_increment = EXCLUDED.rounding_increment,
  is_active = EXCLUDED.is_active,
  updated_at = now();

ALTER TABLE public.juladirect_delivery_pricing_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.juladirect_delivery_pricing_rates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.juladirect_delivery_pricing_rates TO service_role;
