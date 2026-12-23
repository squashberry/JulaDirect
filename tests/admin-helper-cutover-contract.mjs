import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261222245000_juladirect_admin_policy_cutover.sql", import.meta.url),
  "utf8"
);
const businessBootstrap = await readFile(new URL("../supabase/business_trust_growth.sql", import.meta.url), "utf8");
const messagingRepair = await readFile(new URL("../supabase/fix_messaging_rls_recursion.sql", import.meta.url), "utf8");

assert.match(migration, /CREATE OR REPLACE FUNCTION public\.is_juladirect_admin/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.has_role/);
assert.match(migration, /ALTER POLICY/);
assert.match(migration, /pg_get_functiondef/);
assert.match(migration, /RAISE EXCEPTION 'Legacy admin helper remains in an RLS policy'/);
assert.match(migration, /RAISE EXCEPTION 'Legacy admin helper remains in a stored routine'/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.is_gambasket_admin/);
assert.match(migration, /SELECT public\.is_juladirect_admin\(\)/);
assert.doesNotMatch(migration, /DELETE FROM public\.|TRUNCATE|DROP TABLE/i);
assert.doesNotMatch(businessBootstrap, /is_gambasket_admin/);
assert.doesNotMatch(messagingRepair, /is_gambasket_admin/);
assert.match(businessBootstrap, /is_juladirect_admin/);
assert.match(messagingRepair, /is_juladirect_admin/);

console.log("JulaDirect admin helper cutover contract passed.");
