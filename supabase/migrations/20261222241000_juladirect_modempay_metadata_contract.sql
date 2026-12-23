-- Normalize JulaDirect provider metadata before handing events to the
-- historical ledger implementation. The provider-facing contract is JulaDirect;
-- the legacy metadata keys are temporary internal storage details until the
-- physical finance schema/function rename is completed.
BEGIN;

CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_charge(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT public.gambasket_process_modempay_charge(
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
$fn$;

CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_transfer_event(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT public.gambasket_process_modempay_transfer_event(
    p_event_id,
    p_event_type,
    CASE
      WHEN COALESCE(p_payload->'metadata', '{}'::jsonb) ? 'juladirect_payout_id'
      THEN jsonb_set(
        p_payload,
        '{metadata,gambasket_payout_id}',
        p_payload->'metadata'->'juladirect_payout_id',
        true
      )
      ELSE p_payload
    END
  );
$fn$;

COMMIT;
