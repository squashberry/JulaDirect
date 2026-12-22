-- Move the remaining Gambasket RPC implementations behind canonical
-- JulaDirect core names, update every stored routine call site, and remove
-- unused Gambasket trigger/admin helpers. Public JulaDirect wrappers remain.
BEGIN;

DO $$
DECLARE
  r record;
  v_new_name text;
  v_definition text;
  v_pair text[];
  v_policy record;
  v_using text;
  v_check text;
  v_statement text;
  v_pairs text[][] := ARRAY[
    ARRAY['gambasket_cod_checkout_eligibility','juladirect_core_cod_checkout_eligibility'],
    ARRAY['gambasket_confirm_delivery_with_otp','juladirect_core_confirm_delivery_with_otp'],
    ARRAY['gambasket_create_order_internal','juladirect_core_create_order_internal'],
    ARRAY['gambasket_finalize_modempay_refund','juladirect_core_finalize_modempay_refund'],
    ARRAY['gambasket_get_pickup_station_config','juladirect_core_get_pickup_station_config'],
    ARRAY['gambasket_issue_delivery_otp','juladirect_core_issue_delivery_otp'],
    ARRAY['gambasket_mark_refund_failed','juladirect_core_mark_refund_failed'],
    ARRAY['gambasket_mark_refund_provider_pending','juladirect_core_mark_refund_provider_pending'],
    ARRAY['gambasket_process_modempay_charge','juladirect_core_process_modempay_charge'],
    ARRAY['gambasket_process_modempay_transfer_event','juladirect_core_process_modempay_transfer_event'],
    ARRAY['gambasket_queue_automatic_payouts','juladirect_core_queue_automatic_payouts'],
    ARRAY['gambasket_release_due_seller_funds','juladirect_core_release_due_seller_funds'],
    ARRAY['gambasket_release_due_seller_funds_legacy','juladirect_core_release_due_seller_funds_legacy'],
    ARRAY['gambasket_request_order_refund','juladirect_core_request_order_refund'],
    ARRAY['gambasket_validate_refund_case','juladirect_core_validate_refund_case'],
    ARRAY['admin_review_gambasket_refund_case','juladirect_core_admin_review_refund_case']
  ];
  v_drop_names text[] := ARRAY[
    'gambasket_guard_delivery_area',
    'gambasket_guard_order_payment_method',
    'gambasket_notify_pickup_station_ready',
    'gambasket_prevent_unverified_delivery',
    'gambasket_prevent_unverified_order_completion',
    'gambasket_release_cod_commission_on_cancel',
    'gambasket_require_paid_online_order_before_acceptance',
    'gambasket_reserve_cod_commission_for_order',
    'assert_gambasket_ledger_batch_balanced',
    'reject_gambasket_ledger_mutation',
    'set_gambasket_order_discount_amount',
    'is_gambasket_admin'
  ];
BEGIN
  -- Refuse name collisions before renaming any implementation.
  FOR r IN
    SELECT p.oid, p.proname, oidvectortypes(p.proargtypes) AS arg_types
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(ARRAY[
        'gambasket_cod_checkout_eligibility',
        'gambasket_confirm_delivery_with_otp',
        'gambasket_create_order_internal',
        'gambasket_finalize_modempay_refund',
        'gambasket_get_pickup_station_config',
        'gambasket_issue_delivery_otp',
        'gambasket_mark_refund_failed',
        'gambasket_mark_refund_provider_pending',
        'gambasket_process_modempay_charge',
        'gambasket_process_modempay_transfer_event',
        'gambasket_queue_automatic_payouts',
        'gambasket_release_due_seller_funds',
        'gambasket_release_due_seller_funds_legacy',
        'gambasket_request_order_refund',
        'gambasket_validate_refund_case'
      ])
  LOOP
    v_new_name := 'juladirect_core_' || substr(r.proname, 11);
    IF to_regprocedure('public.' || v_new_name || '(' || r.arg_types || ')') IS NOT NULL THEN
      RAISE EXCEPTION 'Target core routine already exists: %', v_new_name;
    END IF;
  END LOOP;

  IF to_regprocedure('public.juladirect_core_admin_review_refund_case(uuid,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Target admin refund core routine already exists';
  END IF;

  -- The old trigger functions are not attached to any live trigger and have
  -- no remaining routine callers. Abort rather than dropping if that changes.
  IF EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal
      AND p.proname = ANY(v_drop_names)
  ) THEN
    RAISE EXCEPTION 'A legacy Gambasket trigger function is still attached to a live trigger';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname <> ALL(v_drop_names)
      AND pg_get_functiondef(p.oid) ~* '(gambasket_guard_delivery_area|gambasket_guard_order_payment_method|gambasket_notify_pickup_station_ready|gambasket_prevent_unverified_delivery|gambasket_prevent_unverified_order_completion|gambasket_release_cod_commission_on_cancel|gambasket_require_paid_online_order_before_acceptance|gambasket_reserve_cod_commission_for_order|assert_gambasket_ledger_batch_balanced|reject_gambasket_ledger_mutation|set_gambasket_order_discount_amount|is_gambasket_admin)\s*\('
  ) THEN
    RAISE EXCEPTION 'A routine still calls a legacy Gambasket helper scheduled for removal';
  END IF;

  -- Rename the 15 legacy business implementations to private JulaDirect core names.
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(ARRAY[
        'gambasket_cod_checkout_eligibility',
        'gambasket_confirm_delivery_with_otp',
        'gambasket_create_order_internal',
        'gambasket_finalize_modempay_refund',
        'gambasket_get_pickup_station_config',
        'gambasket_issue_delivery_otp',
        'gambasket_mark_refund_failed',
        'gambasket_mark_refund_provider_pending',
        'gambasket_process_modempay_charge',
        'gambasket_process_modempay_transfer_event',
        'gambasket_queue_automatic_payouts',
        'gambasket_release_due_seller_funds',
        'gambasket_release_due_seller_funds_legacy',
        'gambasket_request_order_refund',
        'gambasket_validate_refund_case'
      ])
  LOOP
    v_new_name := 'juladirect_core_' || substr(r.proname, 11);
    EXECUTE format('ALTER FUNCTION %s RENAME TO %I', r.oid::regprocedure, v_new_name);
  END LOOP;

  ALTER FUNCTION public.admin_review_gambasket_refund_case(uuid,text)
    RENAME TO juladirect_core_admin_review_refund_case;

  -- Remove obsolete duplicate trigger/admin helpers. The live triggers already
  -- use their JulaDirect counterparts and the policies use is_juladirect_admin().
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_drop_names)
  LOOP
    EXECUTE format('DROP FUNCTION %s', r.oid::regprocedure);
  END LOOP;

  -- Rewrite all remaining function bodies. First map calls to renamed core
  -- routines, then normalize legacy metadata keys, error identifiers and
  -- transaction-local setting names.
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f','p')
      AND pg_get_functiondef(p.oid) ILIKE '%gambasket%'
  LOOP
    v_definition := pg_get_functiondef(r.oid);
    FOREACH v_pair SLICE 1 IN ARRAY v_pairs LOOP
      v_definition := replace(v_definition, 'public.' || v_pair[1] || '(', 'public.' || v_pair[2] || '(');
      v_definition := replace(v_definition, v_pair[1] || '(', v_pair[2] || '(');
    END LOOP;
    v_definition := replace(v_definition, 'public.admin_review_gambasket_refund_case(', 'public.juladirect_core_admin_review_refund_case(');
    v_definition := regexp_replace(v_definition, 'gambasket_', 'juladirect_', 'gi');
    v_definition := regexp_replace(v_definition, 'gambasket', 'JulaDirect', 'gi');
    EXECUTE v_definition;
  END LOOP;

  -- Remove the last three legacy aliases from policy expressions. These
  -- aliases do not affect authorization semantics, but should not survive
  -- the backend rename.
  FOR v_policy IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) ILIKE '%gambasket_%'
  LOOP
    v_using := CASE WHEN v_policy.qual IS NULL THEN NULL ELSE
      regexp_replace(v_policy.qual, 'gambasket', 'juladirect', 'gi')
    END;
    v_check := CASE WHEN v_policy.with_check IS NULL THEN NULL ELSE
      regexp_replace(v_policy.with_check, 'gambasket', 'juladirect', 'gi')
    END;
    v_statement := format(
      'ALTER POLICY %I ON %I.%I',
      v_policy.policyname, v_policy.schemaname, v_policy.tablename
    );
    IF v_using IS NOT NULL THEN
      v_statement := v_statement || format(' USING (%s)', v_using);
    END IF;
    IF v_check IS NOT NULL THEN
      v_statement := v_statement || format(' WITH CHECK (%s)', v_check);
    END IF;
    EXECUTE v_statement;
  END LOOP;

  -- Core functions are callable only through their guarded JulaDirect wrappers
  -- or elevated server-side roles, not directly by browser users.
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname LIKE 'juladirect_core_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.oid::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.oid::regprocedure);
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%gambasket%' OR pg_get_functiondef(p.oid) ILIKE '%gambasket_%')
  ) THEN
    RAISE EXCEPTION 'A Gambasket-named routine or identifier remains after routine cutover';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) ILIKE '%gambasket_%'
  ) THEN
    RAISE EXCEPTION 'A RLS policy still contains a legacy Gambasket identifier';
  END IF;
END;
$$;

-- The provider metadata is JulaDirect-native now; no legacy-key translation.
CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_charge(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF lower(trim(COALESCE(p_event_type, ''))) = 'charge.refunded' THEN
    RETURN public.juladirect_record_modempay_refund_notification(
      p_event_id, p_event_type, p_payload
    );
  END IF;

  RETURN public.juladirect_core_process_modempay_charge(
    p_event_id, p_event_type, p_payload
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_transfer_event(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.juladirect_core_process_modempay_transfer_event(
    p_event_id, p_event_type, p_payload
  );
$function$;

CREATE OR REPLACE FUNCTION public.juladirect_record_modempay_refund_notification(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event_id text := left(trim(COALESCE(p_event_id, '')), 240);
  v_type text := lower(trim(COALESCE(p_event_type, '')));
  v_local text := NULLIF(p_payload->'metadata'->>'juladirect_payment_id', '');
  v_intent text := NULLIF(p_payload->>'payment_intent_id', '');
  v_reference text := COALESCE(
    NULLIF(p_payload->>'transaction_reference', ''),
    NULLIF(p_payload->>'reference', '')
  );
  v_payment public.juladirect_payments%ROWTYPE;
  v_event uuid;
BEGIN
  IF v_event_id = '' OR v_type <> 'charge.refunded'
     OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid ModemPay refund notification';
  END IF;

  INSERT INTO public.juladirect_payment_events(
    provider, provider_event_id, event_type, signature_verified,
    payload, processing_status
  )
  VALUES('modempay', v_event_id, v_type, true, p_payload, 'received')
  ON CONFLICT(provider, provider_event_id) DO NOTHING
  RETURNING id INTO v_event;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true);
  END IF;

  SELECT * INTO v_payment
  FROM public.juladirect_payments p
  WHERE p.id = CASE
      WHEN v_local ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN v_local::uuid
      ELSE NULL::uuid
    END
     OR (v_intent IS NOT NULL AND p.provider_intent_id = v_intent)
     OR (v_reference IS NOT NULL AND p.provider_reference = v_reference)
  ORDER BY p.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.juladirect_payment_events
    SET processing_status = 'failed',
        processed_at = now(),
        processing_error = 'MANUAL_RECONCILIATION_REQUIRED: ModemPay reported a refund but no local payment matched.'
    WHERE id = v_event;
    RETURN jsonb_build_object(
      'success', false,
      'manual_review_required', true,
      'error', 'REFUND_PAYMENT_NOT_MATCHED',
      'event_id', v_event
    );
  END IF;

  UPDATE public.juladirect_payment_events
  SET payment_id = v_payment.id,
      processing_status = 'failed',
      processed_at = now(),
      processing_error = 'MANUAL_RECONCILIATION_REQUIRED: Provider refund notification recorded. No payment status or wallet ledger was changed; reconcile the provider refund amount against an approved refund case before finalizing.'
  WHERE id = v_event;

  RETURN jsonb_build_object(
    'success', false,
    'manual_review_required', true,
    'payment_id', v_payment.id,
    'refund_event_id', v_event,
    'message', 'Refund event recorded for manual reconciliation; no financial ledger mutation occurred.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.juladirect_process_modempay_transfer_event(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_process_modempay_transfer_event(text,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  TO service_role;

COMMIT;
