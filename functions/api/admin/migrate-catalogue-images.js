const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const FALLBACK_KEY = "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BYTES = 5 * 1024 * 1024;
const ROOT = "https://juladirect.com";
const SYSTEM_OWNER_ID = "00000000-0000-4000-8000-000000000000";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-JD-Migration-Release": "20261223-r2-2"
    }
  });
}

function authorized(request, env) {
  const expected = String(env.JD_MEDIA_MIGRATION_TOKEN || "");
  const supplied = String(request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  return expected.length >= 40 && supplied.length === expected.length && supplied === expected;
}

function sourceAllowed(value, allowedHosts) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.username || url.password || !allowedHosts.has(url.hostname.toLowerCase())) return null;

    if (url.hostname.toLowerCase() === "images.unsplash.com") {
      if (!/^\/photo-[^/]+$/i.test(url.pathname)) return null;
    } else {
      const segments = url.pathname.split("/").filter(Boolean);
      const hasVersion = segments.length === 7 && /^v[0-9]+$/i.test(segments[3] || "");
      const folderMatches = segments[0] === "jx9bpjdb" && segments[1] === "image" &&
        segments[2] === "upload" && (
          (segments.length === 6 && segments[3] === "juladirect" && segments[4] === "products") ||
          (hasVersion && segments[4] === "juladirect" && segments[5] === "products")
        );
      const filename = segments[segments.length - 1] || "";
      const dot = filename.lastIndexOf(".");
      const basename = filename.slice(0, dot);
      const extension = filename.slice(dot + 1).toLowerCase();
      if (!folderMatches || !/^[a-z0-9][a-z0-9_-]{0,119}$/i.test(basename) ||
          !["jpg", "jpeg", "png", "webp"].includes(extension)) return null;
    }
    return url;
  } catch {
    return null;
  }
}
function imageType(bytes, declared) {
  const b = new Uint8Array(bytes.slice(0, 12));
  const jpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
  const webp = b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  if (jpeg && declared === "image/jpeg") return { mime: "image/jpeg", ext: "jpg" };
  if (png && declared === "image/png") return { mime: "image/png", ext: "png" };
  if (webp && declared === "image/webp") return { mime: "image/webp", ext: "webp" };
  return null;
}

async function listProducts(key, offset, limit) {
  const url = new URL(SUPABASE_URL + "/rest/v1/products");
  url.search = new URLSearchParams({
    select: "id,seller_id,main_image",
    status: "eq.approved",
    main_image: "not.is.null",
    order: "id.asc",
    offset: String(offset),
    limit: String(limit)
  }).toString();
  const response = await fetch(url, {
    headers: { apikey: key, Accept: "application/json" },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Catalogue lookup failed (" + response.status + ").");
  return response.json();
}

export async function onRequestPost({ request, env }) {
  if (!authorized(request, env)) return json({ error: "Not authorized." }, 401);
  if (!env.JULADIRECT_MEDIA) return json({ error: "R2 media storage is unavailable." }, 503);

  try {
    const body = await request.json().catch(() => ({}));
    const offset = Number.isInteger(body.offset) && body.offset >= 0 ? body.offset : 0;
    const limit = Number.isInteger(body.limit) ? Math.min(Math.max(body.limit, 1), 15) : 10;
    const hosts = new Set(String(env.JD_MEDIA_MIGRATION_ALLOWED_HOSTS || "")
      .split(",").map(value => value.trim().toLowerCase()).filter(Boolean));
    if (!hosts.size) return json({ error: "Migration source allowlist is not configured." }, 503);

    const key = env.SUPABASE_PUBLISHABLE_KEY || FALLBACK_KEY;
    const products = await listProducts(key, offset, limit);
    const results = [];

    for (const product of products) {
      if (!UUID.test(String(product.id || "")) || (product.seller_id && !UUID.test(String(product.seller_id)))) {
        results.push({ id: product.id || null, ok: false, error: "Invalid listing or seller identifier." });
        continue;
      }

      const ownerId = product.seller_id || SYSTEM_OWNER_ID;
      const current = String(product.main_image || "");
      if (current.startsWith(ROOT + "/api/media/")) {
        results.push({ id: product.id, ok: true, skipped: true, url: current });
        continue;
      }

      const source = sourceAllowed(current, hosts);
      if (!source) {
        results.push({ id: product.id, ok: false, error: "Source URL is outside the migration allowlist." });
        continue;
      }

      try {
        const response = await fetch(source.href, {
          headers: { Accept: "image/jpeg,image/png,image/webp" },
          redirect: "manual",
          signal: AbortSignal.timeout(15000)
        });
        if (!response.ok) throw new Error("Source returned HTTP " + response.status + ".");
        const declared = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        if (!["image/jpeg", "image/png", "image/webp"].includes(declared)) throw new Error("Unsupported image content type.");
        const length = Number(response.headers.get("Content-Length") || 0);
        if (length > MAX_BYTES) throw new Error("Image exceeds the 5 MB migration limit.");
        const bytes = await response.arrayBuffer();
        if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) throw new Error("Image is empty or exceeds the 5 MB limit.");
        const type = imageType(bytes, declared);
        if (!type) throw new Error("Image bytes do not match their declared format.");

        const objectKey = "products-" + ownerId + "-" + product.id + "." + type.ext;
        await env.JULADIRECT_MEDIA.put("products/" + objectKey, bytes, {
          httpMetadata: {
            contentType: type.mime,
            cacheControl: "public, max-age=31536000, immutable"
          },
          customMetadata: {
            purpose: "juladirect-product-image-migration",
            productId: product.id,
            sellerId: product.seller_id || "system"
          }
        });

        results.push({
          id: product.id,
          sellerId: product.seller_id,
          oldUrl: current,
          ok: true,
          url: ROOT + "/api/media/" + objectKey,
          bytes: bytes.byteLength,
          contentType: type.mime
        });
      } catch (error) {
        results.push({ id: product.id, ok: false, error: error?.message || "Migration failed." });
      }
    }

    return json({
      ok: results.every(item => item.ok),
      offset,
      requested: limit,
      returned: products.length,
      migrated: results.filter(item => item.ok && !item.skipped).length,
      skipped: results.filter(item => item.skipped).length,
      failed: results.filter(item => !item.ok).length,
      results
    });
  } catch (error) {
    console.error("[JulaDirect media migration]", error?.message || error);
    return json({ error: "Media migration batch failed.", detail: error?.message || "Unknown error." }, 500);
  }
}