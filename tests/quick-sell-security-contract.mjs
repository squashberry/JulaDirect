import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

const [page, client, endpoint, submitMigration, withdrawMigration, regularUpload] = await Promise.all([
  read("../quick-sell.html"),
  read("../js/quick-sell.js"),
  read("../functions/api/quick-sell/submit.js"),
  read("../supabase/migrations/20261224094400_juladirect_quick_sell_personal_listings.sql"),
  read("../supabase/migrations/20261224094600_juladirect_quick_sell_withdraw.sql"),
  read("../functions/api/media/upload.js"),
]);

// Quick Sell must use a dedicated authenticated server path, not client-side table writes.
assert.match(client, /\/api\/quick-sell\/submit/);
assert.doesNotMatch(client, /\.from\(["']products["']\)\s*\.insert/);
assert.doesNotMatch(client, /\.from\(["']product_images["']\)\s*\.insert/);
assert.match(endpoint, /\/auth\/v1\/user/);
assert.match(endpoint, /is_active/);
assert.match(endpoint, /is_banned/);
assert.match(endpoint, /juladirect_submit_quick_sell_listing/);
assert.match(endpoint, /MAX_IMAGES = 8/);
assert.match(endpoint, /MAX_IMAGE_BYTES = 2 \* 1024 \* 1024/);
assert.match(endpoint, /imageMatchesMime/);
assert.match(endpoint, /JULADIRECT_MEDIA\.delete/);

// The personal listing is one item, retail stock, delivery/station enabled, and moderated.
assert.match(submitMigration, /ADD COLUMN IF NOT EXISTS is_quick_sell boolean NOT NULL DEFAULT false/i);
assert.match(submitMigration, /products_one_active_quick_sell_per_user_idx/);
assert.match(submitMigration, /pg_advisory_xact_lock/);
assert.match(submitMigration, /NEW\.is_quick_sell IS DISTINCT FROM TRUE/);
assert.match(submitMigration, /public\.juladirect_is_approved_business_user\(\)/);
assert.match(submitMigration, /NEW\.status := 'pending_review'/);
assert.match(submitMigration, /'seller_stock'/);
assert.match(submitMigration, /'retail'/);
assert.match(submitMigration, /TRUE, 'unverified', v_attributes, TRUE, TRUE/);
assert.match(submitMigration, /GRANT EXECUTE ON FUNCTION public\.juladirect_submit_quick_sell_listing\(jsonb\) TO authenticated/i);
assert.match(submitMigration, /REVOKE ALL ON FUNCTION public\.juladirect_submit_quick_sell_listing\(jsonb\) FROM PUBLIC, anon, authenticated/i);
assert.doesNotMatch(submitMigration, /ALTER POLICY|DROP POLICY/i);

// A user can withdraw only their own item, and never erase an item with order history.
assert.match(withdrawMigration, /OLD\.seller_id IS DISTINCT FROM auth\.uid\(\)/);
assert.match(withdrawMigration, /OLD\.is_quick_sell IS DISTINCT FROM TRUE/);
assert.match(withdrawMigration, /public\.order_items/);
assert.match(withdrawMigration, /LISTING_HAS_ORDER_HISTORY/);
assert.match(withdrawMigration, /'Withdrawn by listing owner'/);
assert.match(withdrawMigration, /GRANT EXECUTE ON FUNCTION public\.juladirect_withdraw_quick_sell_listing\(uuid\) TO authenticated/i);
assert.match(client, /juladirect_withdraw_quick_sell_listing/);

// Listing copy and checkout promises must match the live marketplace workflow.
assert.match(page, /5%/);
assert.doesNotMatch(page, /7%|quickSellDelivery|paste a hosted main photo URL|5MB each/i);
assert.match(page, /JulaDirect Stations/);
assert.match(page, /seller's handover station/i);
assert.match(page, /buyers independently choose any available station for collection or home delivery/i);
assert.match(page, /quickSellCommissionEstimate/);
assert.match(client, /COMMISSION_RATE = 5/);
assert.match(client, /juladirect_get_pickup_station_config/);
assert.doesNotMatch(client, /\.from\(["']pickup_stations["']\)/);
assert.match(client, /\.eq\("is_quick_sell", true\)/);
assert.match(client, /pending_review/);

// The existing general seller upload path remains reserved for approved business sellers.
assert.match(regularUpload, /authenticateApprovedSeller/);
assert.match(regularUpload, /Only signed-in, approved seller accounts can upload product photos/);

console.log("PASS: Quick Sell uses authenticated server submission and verified account/profile checks.");
console.log("PASS: Product writes remain moderated and the verified-seller RLS policy is not relaxed.");
console.log("PASS: A user has one active personal listing and can safely withdraw it without deleting order history.");
console.log("PASS: JulaDirect delivery/station checkout, five-percent commission copy, and photo limits are aligned.");
console.log("PASS: The normal seller media-upload path remains approved-seller-only.");
