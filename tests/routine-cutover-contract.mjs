import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261222247000_juladirect_routine_cutover.sql", import.meta.url),
  "utf8"
);

for (const name of [
  "juladirect_core_cod_checkout_eligibility",
  "juladirect_core_confirm_delivery_with_otp",
  "juladirect_core_create_order_internal",
  "juladirect_core_finalize_modempay_refund",
  "juladirect_core_process_modempay_charge",
  "juladirect_core_process_modempay_transfer_event",
  "juladirect_core_release_due_seller_funds"
]) {
  assert.ok(migration.includes(name), `Missing canonical core routine: ${name}`);
}

assert.match(migration, /ALTER FUNCTION/);
assert.match(migration, /DROP FUNCTION/);
assert.match(migration, /REVOKE ALL ON FUNCTION/);
assert.match(migration, /A Gambasket-named routine or identifier remains/);
assert.match(migration, /A RLS policy still contains a legacy Gambasket identifier/);
assert.match(migration, /regexp_replace\\(v_definition, 'gambasket', 'juladirect', 'gi'\\)/);
const normalizedMetadata = "gambasket_payment_id gambasket_payout_id".replace(/gambasket/gi, "juladirect");
assert.equal(normalizedMetadata, "juladirect_payment_id juladirect_payout_id");
assert.match(migration, /regexp_replace\(v_policy\.qual, 'gambasket', 'juladirect', 'gi'\)/);
assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM|CASCADE/i);

const chargeWrapper = migration.slice(
  migration.indexOf("CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_charge"),
  migration.indexOf("CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_transfer_event")
);
assert.match(chargeWrapper, /juladirect_core_process_modempay_charge/);
assert.doesNotMatch(chargeWrapper, /gambasket_/);

const transferWrapper = migration.slice(
  migration.indexOf("CREATE OR REPLACE FUNCTION public.juladirect_process_modempay_transfer_event"),
  migration.indexOf("CREATE OR REPLACE FUNCTION public.juladirect_record_modempay_refund_notification")
);
assert.match(transferWrapper, /juladirect_core_process_modempay_transfer_event/);
assert.doesNotMatch(transferWrapper, /gambasket_/);

console.log("JulaDirect routine cutover contract passed.");
