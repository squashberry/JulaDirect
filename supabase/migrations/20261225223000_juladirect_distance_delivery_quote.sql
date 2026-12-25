-- Distance-based checkout quoting using supported JulaDirect localities only.
-- Distances are locality/doorstep straight-line estimates with the existing 1.25 road factor.
-- Seller origins must resolve to a supported locality; unknown origins fail closed.

CREATE TABLE IF NOT EXISTS public.juladirect_delivery_localities (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  checkout_region text NOT NULL,
  district text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN 13.15 AND 13.55),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -16.88 AND -16.52),
  aliases text[] NOT NULL DEFAULT '{}'
);

INSERT INTO public.juladirect_delivery_localities
  (id,name,checkout_region,district,latitude,longitude,aliases)
VALUES
('banjul','Banjul','Banjul City','Banjul',13.4549,-16.5790,ARRAY['Banjul City']),
('serrekunda','Serrekunda','Kanifing Municipality','Kanifing',13.4380,-16.6800,ARRAY['Serekunda','Sere Kunda','Serre Kunda']),
('westfield','Westfield','Kanifing Municipality','Kanifing',13.4440,-16.6740,ARRAY['West Field']),
('bakau','Bakau','Kanifing Municipality','Kanifing',13.48056,-16.66972,ARRAY[]::text[]),
('fajara','Fajara','Kanifing Municipality','Kanifing',13.4770,-16.6860,ARRAY[]::text[]),
('kotu','Kotu','Kanifing Municipality','Kanifing',13.4660,-16.7040,ARRAY[]::text[]),
('kololi','Kololi','Kanifing Municipality','Kanifing',13.4510,-16.7130,ARRAY[]::text[]),
('cape point','Cape Point','Kanifing Municipality','Kanifing',13.4890,-16.6670,ARRAY[]::text[]),
('kanifing','Kanifing','Kanifing Municipality','Kanifing',13.4560,-16.6750,ARRAY[]::text[]),
('manjai kunda','Manjai Kunda','Kanifing Municipality','Kanifing',13.4550,-16.7040,ARRAY['Manjai']),
('latrikunda sabiji','Latrikunda Sabiji','Kanifing Municipality','Kanifing',13.4110,-16.6730,ARRAY['Latrikunda','Latri Kunda Sabiji']),
('tallinding','Tallinding','Kanifing Municipality','Kanifing',13.4280,-16.6640,ARRAY['Talinding']),
('bundung','Bundung','Kanifing Municipality','Kanifing',13.4240,-16.6770,ARRAY['Bundung Six Junction','Bundung Borehole']),
('bakoteh','Bakoteh','Kanifing Municipality','Kanifing',13.4330,-16.6980,ARRAY[]::text[]),
('dippa kunda','Dippa Kunda','Kanifing Municipality','Kanifing',13.4430,-16.6850,ARRAY[]::text[]),
('faji kunda','Faji Kunda','Kanifing Municipality','Kanifing',13.4150,-16.6620,ARRAY['Fajikunda']),
('old jeshwang','Old Jeshwang','Kanifing Municipality','Kanifing',13.4560,-16.6590,ARRAY['Old Jeswang']),
('new jeshwang','New Jeshwang','Kanifing Municipality','Kanifing',13.4450,-16.6540,ARRAY['New Jeswang']),
('ebo town','Ebo Town','Kanifing Municipality','Kanifing',13.4380,-16.6500,ARRAY[]::text[]),
('abuko','Abuko','Kombo North','Kombo North',13.3980,-16.6550,ARRAY[]::text[]),
('lamin','Lamin','Kombo North','Kombo North',13.3630,-16.6110,ARRAY[]::text[]),
('sukuta','Sukuta','Kombo North','Kombo North',13.4140,-16.7150,ARRAY[]::text[]),
('bijilo','Bijilo','Kombo North','Kombo North',13.4270,-16.7250,ARRAY[]::text[]),
('brusubi','Brusubi','Kombo North','Kombo North',13.41394,-16.73016,ARRAY[]::text[]),
('brufut','Brufut','Kombo North','Kombo North',13.3860,-16.7580,ARRAY[]::text[]),
('old yundum','Old Yundum','Kombo North','Kombo North',13.3700,-16.6800,ARRAY[]::text[]),
('yundum','Yundum','Kombo North','Kombo North',13.3600,-16.7000,ARRAY[]::text[]),
('farato','Farato','Kombo North','Kombo North',13.3000,-16.6800,ARRAY[]::text[]),
('tanji','Tanji','Kombo North','Kombo North',13.3600,-16.7900,ARRAY[]::text[]),
('brikama','Brikama','Kombo Central','Kombo Central',13.27216,-16.64939,ARRAY[]::text[]),
('busumbala','Busumbala','Kombo North','Kombo North',13.3650,-16.7350,ARRAY[]::text[]),
('sanyang','Sanyang','Kombo South','Kombo South',13.3010,-16.7330,ARRAY[]::text[]),
('gunjur','Gunjur','Kombo South','Kombo South',13.1850,-16.7550,ARRAY[]::text[]),
('tujering','Tujering','Kombo South','Kombo South',13.2500,-16.7700,ARRAY[]::text[]),
('jambanjelly','Jambanjelly','Kombo South','Kombo South',13.3000,-16.7200,ARRAY[]::text[]),
('jambur','Jambur','Kombo South','Kombo South',13.3100,-16.7000,ARRAY[]::text[])
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, checkout_region=EXCLUDED.checkout_region,
  district=EXCLUDED.district, latitude=EXCLUDED.latitude,
  longitude=EXCLUDED.longitude, aliases=EXCLUDED.aliases;

CREATE TABLE IF NOT EXISTS public.juladirect_checkout_delivery_locations (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  locality_id text NOT NULL REFERENCES public.juladirect_delivery_localities(id),
  label text,
  selected_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 minutes')
);

ALTER TABLE public.juladirect_delivery_localities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.juladirect_checkout_delivery_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.juladirect_delivery_localities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.juladirect_checkout_delivery_locations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.juladirect_delivery_localities TO service_role;
GRANT ALL ON public.juladirect_delivery_localities TO service_role;
GRANT ALL ON public.juladirect_checkout_delivery_locations TO service_role;

CREATE OR REPLACE FUNCTION public.juladirect_set_checkout_delivery_location(
  p_latitude double precision,
  p_longitude double precision,
  p_area text,
  p_region text,
  p_label text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_locality public.juladirect_delivery_localities%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude NOT BETWEEN 13.15 AND 13.55
     OR p_longitude NOT BETWEEN -16.88 AND -16.52 THEN
    RAISE EXCEPTION 'UNSUPPORTED_DELIVERY_LOCATION';
  END IF;

  SELECT * INTO v_locality
  FROM public.juladirect_delivery_localities l
  WHERE lower(l.name)=lower(trim(COALESCE(p_area,'')))
    AND lower(l.checkout_region)=lower(trim(COALESCE(p_region,'')));

  IF NOT FOUND THEN RAISE EXCEPTION 'UNSUPPORTED_DELIVERY_AREA'; END IF;

  INSERT INTO public.juladirect_checkout_delivery_locations
    (user_id,latitude,longitude,locality_id,label,selected_at,expires_at)
  VALUES
    (v_user,p_latitude,p_longitude,v_locality.id,NULLIF(trim(p_label),''),now(),now()+interval '30 minutes')
  ON CONFLICT (user_id) DO UPDATE SET
    latitude=EXCLUDED.latitude, longitude=EXCLUDED.longitude,
    locality_id=EXCLUDED.locality_id, label=EXCLUDED.label,
    selected_at=now(), expires_at=now()+interval '30 minutes';

  RETURN jsonb_build_object('saved',true,'area',v_locality.name,'region',v_locality.checkout_region);
END;
$function$;

REVOKE ALL ON FUNCTION public.juladirect_set_checkout_delivery_location(double precision,double precision,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.juladirect_set_checkout_delivery_location(double precision,double precision,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.juladirect_quote_delivery(
  p_product_ids uuid[],
  p_receiving text,
  p_buyer_station uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
  v_seller uuid;
  v_method text;
  v_seller_station uuid;
  v_payer text;
  v_route text;
  v_origin public.juladirect_delivery_localities%ROWTYPE;
  v_destination public.juladirect_delivery_localities%ROWTYPE;
  v_buyer_location public.juladirect_checkout_delivery_locations%ROWTYPE;
  v_buyer_station public.pickup_stations%ROWTYPE;
  v_origin_text text;
  v_distance_meters numeric := 0;
  v_distance_km numeric := 0;
  v_transport numeric := 0;
  v_station_fee numeric := 0;
  v_rounding numeric := 5;
  v_base numeric := 40;
  v_per_km numeric := 20;
  v_minimum numeric := 100;
  v_route_cost numeric := 0;
  v_buyer_fee numeric := 0;
  v_seller_deduction numeric := 0;
  v_seller_compensation numeric := 0;
  v_a double precision;
  v_h double precision;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF p_product_ids IS NULL OR cardinality(p_product_ids)=0
     OR p_receiving IS NULL OR p_receiving NOT IN ('home','station') THEN
    RAISE EXCEPTION 'INVALID_ROUTE';
  END IF;

  IF p_receiving='station' THEN
    SELECT * INTO v_buyer_station
    FROM public.pickup_stations
    WHERE id=p_buyer_station AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_UNAVAILABLE'; END IF;
  ELSIF p_buyer_station IS NOT NULL THEN
    RAISE EXCEPTION 'UNEXPECTED_STATION';
  ELSE
    SELECT * INTO v_buyer_location
    FROM public.juladirect_checkout_delivery_locations
    WHERE user_id=auth.uid() AND expires_at>now();
    IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_LOCATION_REQUIRED'; END IF;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.products
  WHERE id=ANY(p_product_ids) AND status='approved';
  IF v_count<>cardinality(p_product_ids) THEN RAISE EXCEPTION 'INVALID_PRODUCTS'; END IF;

  SELECT seller_id,seller_handover_method,seller_handover_station_id,delivery_payment_responsibility,location
  INTO v_seller,v_method,v_seller_station,v_payer,v_origin_text
  FROM public.products WHERE id=p_product_ids[1];

  IF v_seller IS NULL OR EXISTS (
    SELECT 1 FROM public.products
    WHERE id=ANY(p_product_ids)
      AND (seller_id IS DISTINCT FROM v_seller
        OR seller_handover_method IS DISTINCT FROM v_method
        OR seller_handover_station_id IS DISTINCT FROM v_seller_station
        OR delivery_payment_responsibility IS DISTINCT FROM v_payer)
  ) THEN RAISE EXCEPTION 'INCOMPATIBLE_CART'; END IF;

  IF v_method='seller_direct' THEN
    SELECT * INTO v_origin
    FROM public.juladirect_delivery_localities l
    WHERE lower(trim(split_part(COALESCE(v_origin_text,''),',',1))) IN
      (lower(l.id),lower(l.name))
      OR lower(trim(split_part(COALESCE(v_origin_text,''),',',1)))=ANY(
        ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias))
      );
    IF NOT FOUND THEN RAISE EXCEPTION 'SELLER_ORIGIN_UNSUPPORTED'; END IF;
    IF p_receiving='station' THEN
      SELECT * INTO v_destination
      FROM public.juladirect_delivery_localities l
      WHERE lower(l.name)=lower(trim(v_buyer_station.area))
        OR lower(l.id)=lower(trim(v_buyer_station.area))
        OR lower(trim(v_buyer_station.area))=ANY(ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias)));
      IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_AREA_UNSUPPORTED'; END IF;
      v_route:='seller_to_buyer_station';
    ELSE
      v_route:='seller_to_home';
    END IF;
  ELSIF v_method='station_dropoff' THEN
    SELECT l.* INTO v_origin
    FROM public.pickup_stations s
    JOIN public.juladirect_delivery_localities l
      ON lower(l.name)=lower(trim(s.area))
      OR lower(l.id)=lower(trim(s.area))
    WHERE s.id=v_seller_station AND s.is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'SELLER_STATION_UNSUPPORTED'; END IF;
    IF p_receiving='home' THEN
      v_route:='station_to_home';
    ELSE
      SELECT * INTO v_destination
      FROM public.juladirect_delivery_localities l
      WHERE lower(l.name)=lower(trim(v_buyer_station.area))
        OR lower(l.id)=lower(trim(v_buyer_station.area))
        OR lower(trim(v_buyer_station.area))=ANY(ARRAY(SELECT lower(x.alias) FROM unnest(l.aliases) AS x(alias)));
      IF NOT FOUND THEN RAISE EXCEPTION 'BUYER_STATION_AREA_UNSUPPORTED'; END IF;
      v_route:=CASE WHEN v_seller_station=p_buyer_station THEN 'same_station' ELSE 'station_transfer' END;
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_HANDOVER';
  END IF;

  SELECT base_fee,per_km_fee,minimum_fee,station_fee,rounding_increment
  INTO v_base,v_per_km,v_minimum,v_station_fee,v_rounding
  FROM public.juladirect_delivery_pricing_rates
  WHERE route=v_route AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_PRICE_NOT_CONFIGURED'; END IF;

  IF v_route<>'same_station' THEN
    IF p_receiving='home' THEN
      v_a:=sin(radians(v_buyer_location.latitude-v_origin.latitude)/2)^2
        + cos(radians(v_origin.latitude))*cos(radians(v_buyer_location.latitude))
        * sin(radians(v_buyer_location.longitude-v_origin.longitude)/2)^2;
    ELSE
      v_a:=sin(radians(v_destination.latitude-v_origin.latitude)/2)^2
        + cos(radians(v_origin.latitude))*cos(radians(v_destination.latitude))
        * sin(radians(v_destination.longitude-v_origin.longitude)/2)^2;
    END IF;
    v_h:=2*6371008.8*asin(sqrt(least(1,greatest(0,v_a))));
    v_distance_meters:=round(v_h*1.25/100)*100;
    v_distance_km:=v_distance_meters/1000;
    v_transport:=ceil(greatest(v_minimum,v_base+(v_distance_km*v_per_km))/v_rounding)*v_rounding;
  END IF;

  IF v_route='same_station' THEN
    v_transport:=0;
    v_station_fee:=0;
  ELSIF v_route='seller_to_buyer_station' THEN
    -- Buyer pays the fixed D50 station-handling charge; when seller covers
    -- delivery, JulaDirect compensates the seller for the distance leg.
    v_buyer_fee:=CASE WHEN v_payer='seller' THEN v_station_fee ELSE v_transport+v_station_fee END;
    v_seller_compensation:=CASE WHEN v_payer='seller' THEN v_transport ELSE 0 END;
  ELSIF v_payer='buyer' THEN
    v_buyer_fee:=v_transport;
  ELSE
    v_seller_deduction:=v_transport;
  END IF;

  v_route_cost:=v_transport+v_station_fee;
  RETURN jsonb_build_object(
    'route',v_route,'payer',v_payer,'route_cost',v_route_cost,
    'distance_meters',v_distance_meters,'distance_km',round(v_distance_km,2),
    'distance_method','locality-reference-points-with-1.25-road-factor',
    'distance_is_estimate',true,
    'buyer_delivery_fee',v_buyer_fee,
    'seller_delivery_deduction',v_seller_deduction,
    'seller_delivery_compensation',v_seller_compensation,
    'station_fee',v_station_fee,
    'pricing',jsonb_build_object('base_fee',v_base,'per_km_fee',v_per_km,
      'minimum_fee',v_minimum,'rounding_increment',v_rounding)
  );
END;
$function$;
