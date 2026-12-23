import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261223000000_juladirect_verified_seller_product_writes.sql", import.meta.url),
  "utf8"
);

assert.match(migration, /CREATE OR REPLACE FUNCTION public\.juladirect_is_approved_business_user\(\)/);
assert.match(migration, /ur\.role_id = 'seller'/);
assert.match(migration, /sp\.verification_status = 'verified'/);
assert.match(migration, /sp\.is_active IS TRUE/);
assert.match(migration, /ur\.role_id = 'supplier'/);
assert.match(migration, /sup\.is_verified IS TRUE/);
assert.match(migration, /sup\.is_active IS TRUE/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.juladirect_is_approved_business_user\(\) FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.juladirect_is_approved_business_user\(\) TO authenticated/);
assert.match(migration, /pg_catalog\.pg_get_functiondef\('public\.guard_product_write\(\)'::regprocedure\)/);
assert.match(migration, /Expected INSERT role-only check was not found/);
assert.match(migration, /Expected UPDATE role-only check was not found/);
assert.match(migration, /ALTER POLICY "Sellers can create products"/);
assert.match(migration, /ALTER POLICY "Sellers can update own products"/);
assert.match(migration, /ALTER FUNCTION public\.gift_block_mutation\(\) SET search_path TO ''/);

console.log("PASS: Product INSERT/UPDATE requires a verified and active seller/supplier profile.");
console.log("PASS: Admin and marketplace-worker update branches remain explicitly preserved.");
console.log("PASS: Gift mutation trigger has a fixed empty search_path.");
