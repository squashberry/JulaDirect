-- Treat provider-confirmed refunds as financial exceptions until a matching
-- approved refund case and final provider refund amount can be reconciled.
-- This path records the signed event but deliberately does not mutate balances.
BEGIN;

CREATE OR REPLACE FUNCTION public.juladirect_record_modempay_refund_notification(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_event_id text := left(trim(COALESCE(p_event_id, '')), 240);
  v_type text := lower(trim(COALESCE(p_event_type, '')));
  v_local text := COALESCE(
    NULLIF(p_payload->'metadata'->>'gambasket_payment_id', ''),
    NULLIF(p_payload->'metadata'->>'juladirect_payment_id', '')
  );
  v_intent text := NULLIF(p_payload->>'payment_intent_id', '');
  v_reference text := COALESCE(
    NULLIF(p_payload->>'transaction_reference', ''),
    NULLIF(p_payload->>'reference', '')
  );
  v_payment public.gambasket_payments%ROWTYPE;
  v_event uuid;
BEGIN
  IF v_event_id = '' OR v_type <> 'charge.refunded'
     OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid ModemPay refund notification';
  END IF;

  INSERT INTO public.gambasket_payment_events(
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
  FROM public.gambasket_payments p
  WHERE (
    p.id = CASE
      WHEN v_local ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  )
  OR (v_intent IS NOT NULL AND p.provider_intent_id = v_intent)
  OR (v_reference IS NOT NULL AND p.provider_reference = v_reference)
  ORDER BY p.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.gambasket_payment_events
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

  UPDATE public.gambasket_payment_events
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
$fn$;

CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_charge(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF lower(trim(COALESCE(p_event_type, ''))) = 'charge.refunded' THEN
    RETURN public.juladirect_record_modempay_refund_notification(
      p_event_id, p_event_type, p_payload
    );
  END IF;

  RETURN public.gambasket_process_modempay_charge(
    p_event_id,
    p_event_type,
    CASE
      WHEN COALESCE(p_payload->'metadata', '{}'::jsonb) ? 'juladirect_payment_id'
      THEN jsonb_set(
        p_payload,
        '{metadata,gambasket_payment_id}',
        p_payload->'metadata'->'juladirect_payment_id',
        true
      )
      ELSE p_payload
    END
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  TO service_role;

COMMIT;

      THEN v_local::uuid
      ELSE NULL::uuid
    END
  )
  OR (v_intent IS NOT NULL AND p.provider_intent_id = v_intent)
  OR (v_reference IS NOT NULL AND p.provider_reference = v_reference)
  ORDER BY p.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.gambasket_payment_events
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

  UPDATE public.gambasket_payment_events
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
$fn$;

CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_charge(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF lower(trim(COALESCE(p_event_type, ''))) = 'charge.refunded' THEN
    RETURN public.juladirect_record_modempay_refund_notification(
      p_event_id, p_event_type, p_payload
    );
  END IF;

  RETURN public.gambasket_process_modempay_charge(
    p_event_id,
    p_event_type,
    CASE
      WHEN COALESCE(p_payload->'metadata', '{}'::jsonb) ? 'juladirect_payment_id'
      THEN jsonb_set(
        p_payload,
        '{metadata,gambasket_payment_id}',
        p_payload->'metadata'->'juladirect_payment_id',
        true
      )
      ELSE p_payload
    END
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_record_modempay_refund_notification(text,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.juladirect_process_modempay_charge(text,text,jsonb)
  TO service_role;

COMMIT;
