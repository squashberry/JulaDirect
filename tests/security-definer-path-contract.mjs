import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261222240000_juladirect_security_definer_path_hardening.sql", import.meta.url), "utf8");
const schema = await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const functions = [
  "admin_save_site_banner(uuid, jsonb)",
  "admin_set_site_banner_active(uuid, boolean)",
  "admin_delete_site_banner(uuid)",
  "admin_save_site_popup(uuid, jsonb)",
  "admin_set_site_popup_active(uuid, boolean)",
  "admin_delete_site_popup(uuid)"
];

for (const signature of functions) {
  assert.ok(
    migration.includes(`ALTER FUNCTION public.${signature} SET search_path = '';`),
    `Missing empty search_path hardening for ${signature}`
  );
}

assert.match(migration, /BEGIN;/);
assert.match(migration, /COMMIT;/);
assert.equal((schema.match(/SECURITY DEFINER SET search_path = /g) || []).length, 4,
  "The bootstrap schema snapshot must pin all four legacy SECURITY DEFINER functions to an empty search_path.");
console.log(`PASS: Empty search_path hardening is declared for all ${functions.length} admin banner/popup SECURITY DEFINER RPCs.`);
