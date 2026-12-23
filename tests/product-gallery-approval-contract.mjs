import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261223020000_juladirect_product_gallery_approval_gate.sql", import.meta.url),
  "utf8"
);

for (const policy of [
  "product_images_owner_insert",
  "product_images_owner_update",
  "product_images_owner_delete"
]) {
  assert.match(migration, new RegExp("ALTER POLICY " + policy));
}
assert.equal((migration.match(/public\.juladirect_is_approved_business_user\(\)/g) || []).length, 3);
assert.match(migration, /image_url ~ '\^https\?:\/\/'/);
assert.doesNotMatch(migration, /ALTER POLICY product_images_public_or_owner_read/);
assert.match(migration, /public\.is_juladirect_admin\(\)/);

console.log("PASS: Product gallery INSERT/UPDATE/DELETE requires an approved active seller profile or admin.");
console.log("PASS: Public gallery read policy is untouched and image URL validation is preserved.");
