import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const auth = await readFile(new URL("../js/auth.js", import.meta.url), "utf8");
const config = await readFile(new URL("../js/config.js", import.meta.url), "utf8");
const client = await readFile(new URL("../js/supabase.js", import.meta.url), "utf8");

assert.doesNotMatch(auth, /dev-user|Fallback dev state/i,
  "Signup and login must never create synthetic local users.");
assert.match(auth, /Account registration is unavailable because JulaDirect authentication is not configured/);
assert.match(auth, /Sign-in is unavailable because JulaDirect authentication is not configured/);
assert.match(auth, /signUp\(/);
assert.match(auth, /signIn\(/);

assert.match(config, /SUPABASE_URL:\s*"https:\/\//);
assert.match(config, /SUPABASE_PUBLISHABLE_KEY:\s*"sb_publishable_/);
assert.doesNotMatch(config, /sb_secret_|service_role|SUPABASE_SERVICE_ROLE_KEY/i);
assert.doesNotMatch(client, /sb_secret_[A-Za-z0-9_-]+|SUPABASE_SERVICE_ROLE_KEY|service_role/i);

console.log("PASS: Authentication fails closed; no synthetic signup/login users.");
console.log("PASS: Browser configuration exposes only the Supabase publishable key.");
