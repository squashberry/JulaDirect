/*
  JulaDirect Ads: banner image upload (R2).
  Runs on ads.juladirect.com (same origin). Stores under the private-write `ads/` prefix of the
  JULADIRECT_MEDIA bucket; images are served read-only through juladirect.com/api/media/ads-*.

  Checks: signed-in user who already has an advertiser profile, real image bytes (not just the
  declared type), size, and dimensions/aspect ratio for the chosen placement and device.
*/
const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(["image/webp", "image/jpeg", "image/png"]);
const ORIGINS = new Set(["https://ads.juladirect.com", "https://juladirect.com"]);

/* Expected banner shapes (must match ads_placements.creative_spec). Ratio tolerance 6%. */
const SPECS = {
  homepage_banner: { desktop: [1600, 500], mobile: [800, 600], default: [1600, 500] },
  category_banner: { desktop: [1400, 400], mobile: [800, 500], default: [1400, 400] },
};
const MIN_WIDTH = 600;

function cors(request) {
  const origin = request.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://ads.juladirect.com",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors(request) },
  });
}

function dimensions(bytes, mime) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mime === "image/png") {
      if (bytes.length < 24) return null;
      return { width: dv.getUint32(16), height: dv.getUint32(20) };
    }
    if (mime === "image/webp") {
      const tag = String.fromCharCode(...bytes.slice(12, 16));
      if (tag === "VP8X") {
        return { width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
      }
      if (tag === "VP8L") {
        const b = dv.getUint32(21, true);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      if (tag === "VP8 ") return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
      return null;
    }
    if (mime === "image/jpeg") {
      let i = 2;
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
        }
        i += 2 + dv.getUint16(i + 2);
      }
    }
  } catch { /* fall through */ }
  return null;
}

function signatureOk(sig, mime) {
  if (mime === "image/webp") return sig.length >= 12 && String.fromCharCode(...sig.slice(0, 4)) === "RIFF" && String.fromCharCode(...sig.slice(8, 12)) === "WEBP";
  if (mime === "image/png") return sig.length >= 8 && sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47 && sig[4] === 0x0d && sig[5] === 0x0a && sig[6] === 0x1a && sig[7] === 0x0a;
  if (mime === "image/jpeg") return sig.length >= 3 && sig[0] === 0xff && sig[1] === 0xd8 && sig[2] === 0xff;
  return false;
}

async function advertiser(request) {
  const token = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  const apiKey = request.headers.get("apikey") || "";
  if (!token || !apiKey.startsWith("sb_publishable_")) return null;
  const headers = { apikey: apiKey, Authorization: `Bearer ${token}`, Accept: "application/json" };
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers, signal: AbortSignal.timeout(8000) });
  if (!userResponse.ok) return null;
  const user = await userResponse.json();
  if (!user?.id) return null;
  // ads_my_overview only succeeds for a signed-in user with an advertiser profile (the database decides).
  const probe = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ads_my_overview`, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(8000),
  });
  if (!probe.ok) return null;
  const overview = await probe.json().catch(() => null);
  return overview && typeof overview === "object" ? user : null;
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function onRequestPost({ request, env }) {
  if (!env.JULADIRECT_MEDIA) return json(request, { error: "Image storage is not available on this deployment." }, 503);
  const origin = request.headers.get("Origin");
  if (origin && !ORIGINS.has(origin)) return json(request, { error: "Cross-origin uploads are not allowed." }, 403);

  try {
    const user = await advertiser(request);
    if (!user) return json(request, { error: "Sign in and finish your advertiser profile before uploading a banner." }, 403);
    if (Number(request.headers.get("Content-Length") || 0) > MAX_BYTES + 64 * 1024) return json(request, { error: "Banner images must be smaller than 2 MB." }, 413);
    if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("multipart/form-data")) return json(request, { error: "Send the banner as a file upload." }, 415);

    const form = await request.formData();
    const file = form.get("file");
    const placement = String(form.get("placement") || "");
    const device = String(form.get("device") || "default");
    if (!file || typeof file.arrayBuffer !== "function") return json(request, { error: "Choose a banner image first." }, 400);
    if (!SPECS[placement] || !["default", "desktop", "mobile"].includes(device)) return json(request, { error: "Choose a banner placement first." }, 400);

    const mime = String(file.type || "").toLowerCase();
    if (!ALLOWED.has(mime)) return json(request, { error: "Banners must be WebP, JPG or PNG images." }, 415);
    if (!file.size || file.size > MAX_BYTES) return json(request, { error: "Banner images must be smaller than 2 MB." }, 413);

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!signatureOk(bytes.slice(0, 12), mime)) return json(request, { error: "The file does not match its image format." }, 415);

    const dim = dimensions(bytes, mime);
    if (!dim || !dim.width || !dim.height) return json(request, { error: "We could not read the size of that image. Try exporting it again." }, 422);
    const [w, h] = SPECS[placement][device];
    if (dim.width < MIN_WIDTH) return json(request, { error: `The image is too small. Use at least ${MIN_WIDTH}px wide (recommended ${w} x ${h}).` }, 422);
    const want = w / h, have = dim.width / dim.height;
    if (Math.abs(have - want) / want > 0.06) {
      return json(request, { error: `The shape is wrong. This slot needs about ${w} x ${h} (your image is ${dim.width} x ${dim.height}).` }, 422);
    }

    const ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
    const key = `ads-${user.id}-${crypto.randomUUID()}.${ext}`;
    await env.JULADIRECT_MEDIA.put(`ads/${key}`, bytes, {
      httpMetadata: { contentType: mime, cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { ownerId: user.id, purpose: "juladirect-ad-creative", placement, device },
    });
    return json(request, { ok: true, url: `https://juladirect.com/api/media/${key}`, key, width: dim.width, height: dim.height }, 201);
  } catch (error) {
    console.error("[JulaDirect ads upload]", error?.message || error);
    return json(request, { error: "The banner could not be uploaded. Please try again." }, 500);
  }
}
