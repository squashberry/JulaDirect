import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const migrationsDir = "supabase/migrations";
const names = [
  "20261114090000_gambasket_finance_ledger.sql",
  "20261114091000_gambasket_seller_wallet_payouts.sql",
  "20261114092000_gambasket_refunds_delivery_proof.sql",
  "20261114093000_admin_payout_method_review.sql",
  "20261114094000_persist_order_discounts.sql"
];
const migrations = names.map(name => readFileSync(`${migrationsDir}/${name}`, "utf8"));
const opsWorkbench = readFileSync("supabase/migrations/20261217090000_ops_listing_workbench.sql", "utf8");
const restaurantApp = readFileSync("supabase/migrations/20261218090000_restaurant_kitchen_and_sales.sql", "utf8");
const adminFinance = readFileSync("supabase/migrations/20261219090000_admin_finance_and_catalogue.sql", "utf8");
const [ledger, payouts, refunds] = migrations;
const allSql = readdirSync(migrationsDir)
  .filter(name => name.endsWith(".sql"))
  .map(name => readFileSync(`${migrationsDir}/${name}`, "utf8"))
  .join("\n");

assert.match(ledger, /commission_rate numeric\(5,2\) NOT NULL DEFAULT 5\.00/);
assert.match(ledger, /seller_release_window_hours integer NOT NULL DEFAULT 24/);
assert.match(ledger, /refund_provider_window_hours integer NOT NULL DEFAULT 48/);
assert.match(ledger, /CREATE CONSTRAINT TRIGGER seller_wallet_batch_balanced/);
assert.match(ledger, /CREATE CONSTRAINT TRIGGER seller_wallet_entries_balanced/);
assert.match(ledger, /CREATE TRIGGER seller_wallet_entries_immutable/);
assert.match(ledger, /CREATE POLICY seller_wallet_entries_owner_read/);
assert.match(ledger, /UNIQUE\s*\(provider, provider_event_id\)/);

assert.match(payouts, /network IN \('wave','afrimoney'\)/);
assert.match(payouts, /CREATE FUNCTION public\.seller_get_wallet_summary/);
assert.match(payouts, /CREATE FUNCTION public\.seller_add_payout_method/);
assert.match(payouts, /CREATE FUNCTION public\.seller_update_wallet_preferences/);
assert.match(payouts, /CREATE FUNCTION public\.seller_request_payout/);
assert.match(payouts, /pg_advisory_xact_lock/);
assert.match(payouts, /payout-reservation:/);
assert.match(payouts, /INSUFFICIENT_AVAILABLE_BALANCE/);
assert.match(allSql, /FUNCTION public\.admin_review_seller_payout_method/);
assert.match(allSql, /ADD COLUMN IF NOT EXISTS discount_amount/);
assert.match(allSql, /set_gambasket_order_discount_amount/);

assert.match(refunds, /CREATE TABLE public\.order_refund_cases/);
assert.match(refunds, /CREATE TABLE public\.order_refund_events/);
assert.match(refunds, /CREATE TABLE public\.delivery_otp_confirmations/);
assert.match(refunds, /REVOKE ALL ON TABLE public\.order_refund_cases, public\.order_refund_events,/);
assert.match(refunds, /No client policy exists for delivery_otp_confirmations/);

const onlineOnly = readFileSync(
  "supabase/migrations/20261123020824_online_payment_only_checkout_20261123001500.sql",
  "utf8"
);
assert.match(onlineOnly, /v_method NOT IN \('wave','qmoney','afrimoney'\)/);
assert.match(onlineOnly, /ONLINE_PAYMENT_REQUIRED/);
assert.match(onlineOnly, /NEW\.payment_method IN \('pending_online','wave','qmoney','afrimoney'\)/);

const checkoutHtml = readFileSync("checkout.html", "utf8");
assert.doesNotMatch(checkoutHtml, /id="cod"/i, "Cash on Delivery must not be offered to buyers.");
for (const method of ["wave", "qmoney", "afrimoney"]) {
  assert.match(checkoutHtml, new RegExp('id="' + method + '"'));
}
assert.match(allSql, /ALTER COLUMN refund_provider_window_hours SET DEFAULT 24/i);
assert.match(allSql, /SET refund_provider_window_hours = 24/i);
assert.match(allSql, /make_interval\(hours => v_window_hours\)/i);
assert.match(allSql, /CREATE TABLE IF NOT EXISTS public\.pickup_stations/i);
assert.match(allSql, /station_name text NOT NULL/i);
assert.match(allSql, /'SRN'/i);
assert.match(allSql, /pickup_station_id uuid/i);
assert.match(allSql, /p_pickup_station_id uuid/i);
assert.match(allSql, /gambasket_get_pickup_station_config/);
assert.match(allSql, /gambasket_notify_pickup_station_ready/);
assert.match(allSql, /gambasket_guard_delivery_area/);
assert.match(allSql, /orders_enforce_homepage_delivery_areas/);
for (const area of ["Banjul", "Serrekunda", "Bakau", "Kololi", "Fajara", "Brikama"]) {
  assert.match(allSql, new RegExp(area, "i"));
}
assert.match(checkoutHtml, /24-hour refund eligibility/i);
assert.match(opsWorkbench, /'total',\s*o\.total\b/);
assert.doesNotMatch(opsWorkbench, /o\.total_amount/);
assert.match(opsWorkbench, /regexp_replace/);
assert.match(opsWorkbench, /to_jsonb\(NEW\) - ARRAY/);
assert.match(opsWorkbench, /app\.ops_listing_edit/);
assert.equal((restaurantApp.match(/SET search_path TO ''/g) || []).length, 2);
assert.match(adminFinance, /public\.seller_payout_requests/);
assert.match(adminFinance, /status IN \('requested','processing'\)/);
const customerCare = readFileSync("supabase/migrations/20261214090000_customer_care_channel.sql", "utf8");
const supportChannels = readFileSync("supabase/migrations/20261214100000_support_channels.sql", "utf8");
const voiceNotes = readFileSync("supabase/migrations/20261215090000_product_voice_notes.sql", "utf8");
for (const [name, sql, expected] of [
  ["customer care", customerCare, 4],
  ["support channels", supportChannels, 4],
  ["voice notes", voiceNotes, 5]
]) {
  assert.equal((sql.match(/SECURITY DEFINER SET search_path TO ''/g) || []).length, expected, name + " SECURITY DEFINER search paths must be pinned");
  assert.doesNotMatch(sql, /SECURITY DEFINER SET search_path = public/i, name + " must not use the mutable public search path");
}
assert.match(checkoutHtml, /id="pickup" value="pickup_station"/i);
assert.match(checkoutHtml, /id="pickupStationArea"/i);
assert.match(checkoutHtml, /id="pickupStationSelect"/i);
assert.match(checkoutHtml, /<select id="area"/i);
assert.doesNotMatch(checkoutHtml, /<input id="area"/i);
assert.doesNotMatch(checkoutHtml, /Collect from our Banjul station/i);
assert.match(checkoutHtml, /All requests are reviewed by JulaDirect/i);

console.log("PASS: JulaDirect financial foundation schema and security contracts.");
console.log("PASS: 5% commission, 24-hour seller release and refund eligibility windows, pickup station routing and private OTP records.");
console.log("PASS: New orders require Wave, QMoney or Afrimoney; COD remains historical only.");
