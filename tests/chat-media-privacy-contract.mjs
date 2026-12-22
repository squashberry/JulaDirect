import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const client = await readFile(new URL("../js/supabase.js", import.meta.url), "utf8");
const helper = client.slice(client.indexOf("uploadChatMedia:"), client.indexOf("\n        }", client.indexOf("uploadChatMedia:")));
const migration = await readFile(new URL("../supabase/migrations/20261222243000_juladirect_chat_media_private.sql", import.meta.url), "utf8");

assert.match(helper, /temporarily unavailable/);
assert.doesNotMatch(helper, /storage\.from\(["']chat-media["']\)/);
assert.doesNotMatch(helper, /getPublicUrl/);
assert.match(migration, /UPDATE storage\.buckets[\s\S]*public = false/);
assert.match(migration, /DROP POLICY IF EXISTS "chat media upload own folder"/);
assert.match(migration, /CREATE POLICY "chat media read own"/);
console.log("JulaDirect chat-media privacy contract passed.");
