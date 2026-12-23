import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261223010000_juladirect_definer_acl_and_path_hardening.sql", import.meta.url),
  "utf8"
);

const pinned = [
  "admin_account_action", "admin_affiliate_overview", "admin_approve_affiliate_payout",
  "admin_get_affiliate_detail", "admin_list_affiliate_clicks", "admin_list_affiliate_conversions",
  "admin_list_affiliate_payouts", "admin_list_affiliates", "admin_reject_affiliate_payout",
  "admin_reject_commission", "admin_set_affiliate_status", "admin_update_affiliate_settings",
  "create_affiliate_link", "create_seller_promotion", "food_enabled", "generate_affiliate_code",
  "mark_conversation_read", "notify_message_recipient", "place_food_order", "restaurants_guard",
  "start_product_conversation", "validate_coupon", "validate_supplier_product"
];

for (const name of pinned) {
  assert.match(migration, new RegExp("ALTER FUNCTION public\\." + name + "\\([^;]*\\) SET search_path TO ''"));
}

const triggerOnly = [
  "affiliate_new_profile_state", "affiliate_reverse_on_order_change", "food_orders_guard",
  "gift_notify_recipient", "gift_physical_card_created", "restaurants_guard"
];
for (const name of triggerOnly) {
  assert.match(migration, new RegExp("REVOKE ALL ON FUNCTION public\\." + name + "\\(\\) FROM PUBLIC, anon, authenticated"));
}

for (const name of ["gift_can_staff", "gift_is_admin", "gift_is_owner_of_restaurant", "gift_owns_card"]) {
  assert.match(migration, new RegExp("REVOKE ALL ON FUNCTION public\\." + name + "\\("));
  assert.match(migration, new RegExp("GRANT EXECUTE ON FUNCTION public\\." + name + "\\("));
}
assert.match(migration, /REVOKE ALL ON FUNCTION public\.place_food_order\([^;]+ FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.place_food_order\([^;]+ TO authenticated/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.is_gambasket_admin\(\) FROM PUBLIC, anon/);
assert.match(migration, /A SECURITY DEFINER routine still has search_path=public/);
assert.match(migration, /A trigger-only function remains directly executable by anon/);

console.log("PASS: All 23 remaining SECURITY DEFINER routines are pinned to an empty search_path.");
console.log("PASS: Trigger-only functions and authenticated-only gift/order helpers have no anonymous EXECUTE grants.");
