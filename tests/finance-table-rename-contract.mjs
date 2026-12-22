import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261222246000_juladirect_physical_finance_tables.sql", import.meta.url),
  "utf8"
);
const legacyCheckout = await readFile(new URL("../supabase/functions/gambasket-modempay-checkout/index.ts", import.meta.url), "utf8");

for (const view of ["juladirect_finance_settings", "juladirect_payment_events", "juladirect_payments"]) {
  assert.match(migration, new RegExp(`DROP VIEW public\\.${view}`));
}
for (const table of ["finance_settings", "payments", "payment_events"]) {
  assert.match(migration, new RegExp(`ALTER TABLE public\\.gambasket_${table} RENAME TO juladirect_${table}`));
}
assert.match(migration, /v_settings_before <> v_settings_after/);
assert.match(migration, /v_payments_before <> v_payments_after/);
assert.match(migration, /v_events_before <> v_events_after/);
assert.match(migration, /pg_get_functiondef/);
assert.match(migration, /RENAME CONSTRAINT/);
assert.match(migration, /RENAME TO juladirect_one_open_payment_per_order_idx/);
assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM|CASCADE/i);
assert.doesNotMatch(legacyCheckout, /gambasket_(finance_settings|payments|payment_events)/);
assert.match(legacyCheckout, /juladirect_payments/);

console.log("JulaDirect physical finance table rename contract passed.");
