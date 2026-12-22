import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const client = await readFile(new URL("../js/supabase.js", import.meta.url), "utf8");
const helper = client.slice(client.indexOf("uploadChatMedia:"), client.indexOf("\n        }", client.indexOf("uploadChatMedia:")));

assert.match(helper, /temporarily unavailable/);
assert.doesNotMatch(helper, /storage\.from\(["']chat-media["']\)/);
assert.doesNotMatch(helper, /getPublicUrl/);
console.log("JulaDirect chat-media privacy contract passed.");
