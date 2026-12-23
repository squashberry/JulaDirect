import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [preview, productSeo, sellerSeo, panel, panelRoute, productShare, sellerShare, supplierSeo, quickView, coreShare, shareSheet, contextShare, affiliateShare, affiliatePage, supplierProShare, legacyProductShare] = await Promise.all([
  readFile("functions/api/share-preview/[kind]/[id].js", "utf8"),
  readFile("functions/product.js", "utf8"),
  readFile("functions/seller.js", "utf8"),
  readFile("assets/juladirect-share-panel.svg", "utf8"),
  readFile("functions/api/share-preview/panel.js", "utf8"),
  readFile("js/jd-product.js", "utf8"),
  readFile("js/jd-profile.js", "utf8"),
  readFile("functions/supplier-profile.js", "utf8"),
  readFile("js/jd-quickview.js", "utf8"),
  readFile("js/jd-core.js", "utf8"),
  readFile("js/jd-share.js", "utf8"),
  readFile("js/jd-context.js", "utf8"),
  readFile("js/affiliate.js", "utf8"),
  readFile("js/affiliate-page.js", "utf8"),
  readFile("js/sx-pro.js", "utf8"),
  readFile("js/product-detail.js", "utf8")
]);

assert.match(preview, /cf:\s*\{\s*image:\s*\{/,
  "Public social previews must use Cloudflare's image transformation pipeline.");
assert.match(preview, /format:\s*"jpeg"/,
  "Social preview output must be JPEG for broad crawler compatibility.");
assert.match(preview, /width:\s*1200[\s\S]*height:\s*630/,
  "Social preview output must use the 1200x630 Open Graph aspect ratio.");
assert.ok(preview.includes("/api/share-preview/panel"),
  "Every generated preview must include the R2-backed JulaDirect side panel.");
assert.ok(panelRoute.includes("brand/juladirect-share-panel.png"));
assert.ok(panelRoute.includes('headers.set("Content-Type", "image/png")'));
assert.match(preview, /product_images\?select=image_url/,
  "Product previews must fall back to the approved product gallery.");
assert.match(preview, /banner_url[\s\S]*avatar_url/,
  "Seller previews must prioritize the shop banner/logo and seller avatar.");
assert.match(preview, /SOURCE_HOSTS/,
  "Image sources must remain restricted to trusted public hosts.");
assert.match(preview, /url\.pathname\.startsWith\("\/api\/media\/"\)/,
  "Product previews must use JulaDirect R2 media URLs after catalogue migration.");
assert.doesNotMatch(preview, /redirect:\s*"error"/,
  "Cloudflare Pages fetches must not use its unsupported redirect error mode.");
assert.equal((preview.match(/redirect:\s*"manual"/g) || []).length, 2,
  "Both transformed and raw preview fetches must reject redirects explicitly.");
assert.match(preview, /MAX_SOURCE_BYTES/,
  "Fallback source images must have a strict size limit.");
assert.match(preview, /request\.method === "HEAD"/,
  "Existing preview HEAD checks must remain supported.");
assert.match(preview, /status: 200,/,
  "HEAD requests must report an available dynamic preview instead of a missing image.");
assert.match(preview, /"Content-Type": "image\/jpeg"/);
assert.doesNotMatch(preview, /status: matches \? 200 : 204/);
assert.match(preview, /sourceOnly/,
  "The browser preview builder must still be able to fetch the original photo.");
assert.match(preview, /\["GET", "HEAD"\]/,
  "The public preview endpoint must reject all non-read methods.");
assert.match(productSeo, /og:description/);
assert.match(productSeo, /twitter:description/);
assert.match(productSeo, /api\/share-preview\/product\//);
assert.match(sellerSeo, /og:description/);
assert.match(sellerSeo, /twitter:description/);
assert.match(sellerSeo, /api\/share-preview\/seller\//);
assert.doesNotMatch(preview, /Authorization:\s*"Bearer"\s*\+\s*SUPABASE_PUBLISHABLE_KEY/);
assert.doesNotMatch(productSeo, /Authorization:\s*"Bearer"\s*\+\s*c\.key/);
assert.doesNotMatch(sellerSeo, /Authorization:\s*"Bearer"\s*\+\s*c\.key/);
assert.match(panel, /Jula/);
assert.match(panel, /Direct/);
assert.match(panel, /#4b9bff/i);

assert.ok(productSeo.includes('og:image:type" content="image/jpeg"'));
assert.ok(productSeo.includes('og:image:width" content="1200"'));
assert.ok(productSeo.includes('og:image:height" content="630"'));
assert.ok(sellerSeo.includes('og:image:type" content="image/jpeg"'));
assert.ok(sellerSeo.includes('og:image:width" content="1200"'));
assert.ok(sellerSeo.includes('og:image:height" content="630"'));
assert.ok(productSeo.includes('url.searchParams.get("jdshare") === "preview-v2"'));
assert.ok(sellerSeo.includes('url.searchParams.get("jdshare") === "preview-v2"'));
assert.ok(productShare.includes('searchParams.set("jdshare", "preview-v2")'));
assert.ok(sellerShare.includes('searchParams.set("jdshare", "preview-v2")'));
assert.ok(supplierSeo.includes('url.searchParams.get("jdshare")==="preview-v2"'));
assert.ok(quickView.includes('shareTarget.searchParams.set("jdshare", "preview-v2")'));
assert.ok(coreShare.includes("JD.shareUrl = value"));
assert.ok(coreShare.includes('jd-quickview.js?v=20261223-share-v2-1'));
assert.ok(shareSheet.includes("window.JD.shareUrl"));
assert.ok(contextShare.includes("shareableUrl"));
assert.ok(affiliateShare.includes('jdshare: "preview-v2"'));
assert.ok(affiliatePage.includes('productShareUrl.searchParams.set("jdshare", "preview-v2")'));
assert.ok(supplierProShare.includes('sharePath'));
assert.ok(legacyProductShare.includes('shareTarget.searchParams.set("jdshare", "preview-v2")'));

console.log("PASS: branded product and seller social-preview contracts.");
