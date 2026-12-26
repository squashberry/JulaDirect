// Builds the promote.juladirect.com Cloudflare Pages output into dist-ads/.
// Cloudflare Pages settings for the promote project:  Build command: node scripts/build-ads.mjs   Output directory: dist-ads
// Pages Functions still compile from the repo-root /functions folder; ads/_routes.json limits the promote site to /api/ads-media/*.
import { cpSync, mkdirSync, rmSync, existsSync, copyFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-ads");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "js"), { recursive: true });

cpSync(join(root, "ads"), out, { recursive: true, filter: (src) => !/[\\/](functions|node_modules)([\\/]|$)/.test(src) });

// Shared files the promote site reuses from the marketplace (single source of truth).
const shared = [["js/config.js", "js/config.js"], ["js/jd-sso-storage.js", "js/jd-sso-storage.js"], ["assets/logo.png", "assets/logo.png"], ["favicon.svg", "favicon.svg"], ["favicon.ico", "favicon.ico"]];
for (const [from, to] of shared) {
  const src = join(root, from);
  if (!existsSync(src)) throw new Error("Missing shared file: " + from);
  mkdirSync(dirname(join(out, to)), { recursive: true });
  copyFileSync(src, join(out, to));
}

let files = 0, bytes = 0;
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : (files++, bytes += statSync(p).size); } })(out);
console.log(`dist-ads ready: ${files} files, ${(bytes / 1024).toFixed(0)} KB`);
