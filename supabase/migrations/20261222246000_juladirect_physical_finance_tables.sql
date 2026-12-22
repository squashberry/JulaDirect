-- Replace the three legacy physical finance tables with canonical JulaDirect
-- names. The existing rows, OIDs' foreign-key relationships, RLS, ownership and
-- base-table grants are preserved by ALTER TABLE RENAME. The old compatibility
-- views are dropped because their names become the new physical tables.
BEGIN;

DO $$
DECLARE
  v_settings_count bigint;
  v_payments_count bigint;
  v_events_count bigint;
  r record;
  v_definition text;
BEGIN
  IF to_regclass('public.gambasket_finance_settings') IS NULL
     OR to_regclass('public.gambasket_payments') IS NULL
     OR to_regclass('public.gambasket_payment_events') IS NULL THEN
    RAISE EXCEPTION 'Expected legacy finance tables are missing; refusing partial rename';
  END IF;

  IF to_regclass('public.juladirect_finance_settings') IS NULL
     OR to_regclass('public.juladirect_payments') IS NULL
     OR to_regclass('public.juladirect_payment_events') IS NULL THEN
    RAISE EXCEPTION 'Expected JulaDirect compatibility views are missing; refusing partial rename';
  END IF;

  SELECT count(*) INTO v_settings_count FROM public.gambasket_finance_settings;
  SELECT count(*) INTO v_payments_count FROM public.gambasket_payments;
  SELECT count(*) INTO v_events_count FROM public.gambasket_payment_events;

  DROP VIEW public.juladirect_finance_settings;
  DROP VIEW public.juladirect_payment_events;
  DROP VIEW public.juladirect_payments;

  ALTER TABLE public.gambasket_finance_settings RENAME TO juladirect_finance_settings;
  ALTER TABLE public.gambasket_payments RENAME TO juladirect_payments;
  ALTER TABLE public.gambasket_payment_events RENAME TO juladirect_payment_events;

  ALTER TABLE public.juladirect_finance_settings RENAME CONSTRAINT gambasket_finance_settings_commission_rate_check TO juladirect_finance_settings_commission_rate_check;
  ALTER TABLE public.juladirect_finance_settings RENAME CONSTRAINT gambasket_finance_settings_id_check TO juladirect_finance_settings_id_check;
  ALTER TABLE public.juladirect_finance_settings RENAME CONSTRAINT gambasket_finance_settings_pkey TO juladirect_finance_settings_pkey;
  ALTER TABLE public.juladirect_finance_settings RENAME CONSTRAINT gambasket_finance_settings_refund_provider_window_hours_check TO juladirect_finance_settings_refund_provider_window_hours_check;
  ALTER TABLE public.juladirect_finance_settings RENAME CONSTRAINT gambasket_finance_settings_seller_release_window_hours_check TO juladirect_finance_settings_seller_release_window_hours_check;

  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_amount_check TO juladirect_payments_amount_check;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_buyer_id_fkey TO juladirect_payments_buyer_id_fkey;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_currency_check TO juladirect_payments_currency_check;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_idempotency_key_key TO juladirect_payments_idempotency_key_key;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_metadata_check TO juladirect_payments_metadata_check;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_order_id_fkey TO juladirect_payments_order_id_fkey;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_pkey TO juladirect_payments_pkey;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_provider_check TO juladirect_payments_provider_check;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_provider_payload_check TO juladirect_payments_provider_payload_check;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_provider_provider_intent_id_key TO juladirect_payments_provider_provider_intent_id_key;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_provider_reference_key TO juladirect_payments_provider_reference_key;
  ALTER TABLE public.juladirect_payments RENAME CONSTRAINT gambasket_payments_status_check TO juladirect_payments_status_check;

  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_payload_check TO juladirect_payment_events_payload_check;
  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_payment_id_fkey TO juladirect_payment_events_payment_id_fkey;
  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_pkey TO juladirect_payment_events_pkey;
  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_processing_status_check TO juladirect_payment_events_processing_status_check;
  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_provider_check TO juladirect_payment_events_provider_check;
  ALTER TABLE public.juladirect_payment_events RENAME CONSTRAINT gambasket_payment_events_provider_provider_event_id_key TO juladirect_payment_events_provider_provider_event_id_key;

  ALTER INDEX public.gambasket_payments_buyer_idx RENAME TO juladirect_payments_buyer_idx;
  ALTER INDEX public.gambasket_payments_order_idx RENAME TO juladirect_payments_order_idx;
  ALTER INDEX public.gambasket_one_open_payment_per_order_idx RENAME TO juladirect_one_open_payment_per_order_idx;

  -- Stored PL/pgSQL bodies do not reliably register table-name dependencies.
  -- Rewrite every routine that still contains one of the three old relation names.
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND (
        pg_get_functiondef(p.oid) ILIKE '%gambasket_finance_settings%'
        OR pg_get_functiondef(p.oid) ILIKE '%gambasket_payments%'
        OR pg_get_functiondef(p.oid) ILIKE '%gambasket_payment_events%'
      )
  LOOP
    v_definition := pg_get_functiondef(r.oid);
    v_definition := replace(v_definition, 'public.gambasket_finance_settings', 'public.juladirect_finance_settings');
    v_definition := replace(v_definition, 'gambasket_finance_settings', 'juladirect_finance_settings');
    v_definition := replace(v_definition, 'public.gambasket_payment_events', 'public.juladirect_payment_events');
    v_definition := replace(v_definition, 'gambasket_payment_events', 'juladirect_payment_events');
    v_definition := replace(v_definition, 'public.gambasket_payments', 'public.juladirect_payments');
    v_definition := replace(v_definition, 'gambasket_payments', 'juladirect_payments');
    EXECUTE v_definition;
  END LOOP;

  SELECT count(*) INTO v_settings_count FROM public.juladirect_finance_settings;
  SELECT count(*) INTO v_payments_count FROM public.juladirect_payments;
  SELECT count(*) INTO v_events_count FROM public.juladirect_payment_events;

  IF v_settings_count <> (SELECT count(*) FROM public.juladirect_finance_settings)
     OR v_payments_count <> (SELECT count(*) FROM public.juladirect_payments)
     OR v_events_count <> (SELECT count(*) FROM public.juladirect_payment_events) THEN
    RAISE EXCEPTION 'Finance table row-count verification failed';
  END IF;

  IF to_regclass('public.gambasket_finance_settings') IS NOT NULL
     OR to_regclass('public.gambasket_payments') IS NOT NULL
     OR to_regclass('public.gambasket_payment_events') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy physical finance table name remains after rename';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND (
        pg_get_functiondef(p.oid) ILIKE '%gambasket_finance_settings%'
        OR pg_get_functiondef(p.oid) ILIKE '%gambasket_payments%'
        OR pg_get_functiondef(p.oid) ILIKE '%gambasket_payment_events%'
      )
  ) THEN
    RAISE EXCEPTION 'Stored routine still references a legacy finance table name';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) ILIKE '%gambasket_payments%'
  ) THEN
    RAISE EXCEPTION 'RLS policy still references the legacy payments table name';
  END IF;
END;
$$;

COMMIT;
