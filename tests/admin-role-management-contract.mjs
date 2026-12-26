import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const admin = await read("../js/admin.js");
const html = await read("../admin/index.html");
const migration = await read("../supabase/migrations/20261226170000_admin_role_management_repair.sql");
const auth = await read("../js/supabase.js");
const robots = await read("../functions/robots.txt.js");
const llms = await read("../functions/llms.txt.js");

assert.match(admin, /role\.is_active !== false/);
assert.match(admin, /roleGroups = \[/);
assert.match(admin, /activeRoleIds\.has\(item\.id\)/);
assert.match(admin, /p_enabled: !currentlyActive/);
assert.match(admin, /Could not update this role/);
assert.match(html, /<optgroup label="Commerce">/);
assert.match(html, /<option value="supplier">Supplier<\/option>/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.get_my_active_roles/);
assert.match(migration, /COALESCE\(ur\.is_active, true\)/);
assert.match(auth, /rpc\("get_my_active_roles"\)/);
assert.match(auth, /is_active\.eq\.true,is_active\.is\.null/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_set_user_role/);
assert.match(migration, /INSERT INTO public\.seller_profiles/);
assert.match(migration, /verification_status, is_active/);
assert.match(migration, /SET is_active = false, updated_at = now\(\)/);
assert.match(migration, /last active administrator cannot be removed/);
assert.match(robots, /addGroup\("Googlebot"\)/);
assert.match(robots, /addGroup\("Google-Extended"\)/);
assert.match(robots, /addGroup\("OAI-SearchBot"\)/);
assert.match(robots, /User-agent: GPTBot/);
assert.match(llms, /JulaDirect/);
assert.match(llms, /sitemap\.xml/);

console.log("PASS: role toggles use active state and are grouped.");
console.log("PASS: seller/supplier role changes initialize or deactivate profile access safely.");
console.log("PASS: last administrator protection and AI crawler discovery files are present.");
