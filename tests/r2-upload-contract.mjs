import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../functions/api/media/upload.js", import.meta.url), "utf8");
const client = await readFile(new URL("../js/supabase.js", import.meta.url), "utf8");
const routes = JSON.parse(await readFile(new URL("../_routes.json", import.meta.url), "utf8"));
const retirement = await readFile(new URL("../supabase/migrations/20261222244000_juladirect_retire_empty_product_images_bucket.sql", import.meta.url), "utf8");

assert.ok(routes.include.includes("/api/media/*"), "Cloudflare Pages must route media paths to Functions.");
assert.match(source, /env\.JULADIRECT_MEDIA/);
assert.match(source, /env\.JULADIRECT_MEDIA\.put/);
assert.match(source, /role_id === "admin"/);
assert.match(source, /seller_profiles/);
assert.match(source, /verification_status === "verified"/);
assert.match(source, /profile\.is_active === true/);
assert.match(source, /supplier_profiles/);
assert.match(source, /profile\.is_verified === true/);
assert.match(source, /Only signed-in, approved seller accounts can upload product photos/);
assert.doesNotMatch(client, /\.from\(["']product-images["']\)/);
assert.doesNotMatch(client, /product-images/);
assert.match(retirement, /IF EXISTS \([\s\S]*storage\.objects[\s\S]*bucket_id = 'product-images'[\s\S]*RAISE EXCEPTION/);
assert.match(retirement, /DROP POLICY IF EXISTS "gambasket_product_images_public_read"/);
assert.doesNotMatch(retirement, /DELETE FROM storage\\.buckets/);
assert.match(client, /\/api\/media\/upload/);

console.log("JulaDirect R2 upload authorization contracts passed.");
