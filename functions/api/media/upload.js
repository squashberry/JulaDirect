const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function authenticateApprovedSeller(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const apiKey = request.headers.get("apikey") || "";
  if (!token || !apiKey.startsWith("sb_publishable_")) return null;

  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!userResponse.ok) return null;
  const user = await userResponse.json();
  if (!user?.id) return null;

  const roleUrl = new URL(`${SUPABASE_URL}/rest/v1/user_roles`);
  roleUrl.search = new URLSearchParams({
    select: "role_id",
    user_id: `eq.${user.id}`,
    is_active: "eq.true",
    role_id: "in.(admin,seller,supplier)",
  }).toString();
  const roleResponse = await fetch(roleUrl, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!roleResponse.ok) throw new Error("Seller permission lookup failed.");
  const roles = await roleResponse.json();
  if (!Array.isArray(roles) || !roles.length) return null;

  if (roles.some((role) => role.role_id === "admin")) return user;

  if (roles.some((role) => role.role_id === "seller")) {
    const sellerUrl = new URL(`${SUPABASE_URL}/rest/v1/seller_profiles`);
    sellerUrl.search = new URLSearchParams({
      select: "verification_status,is_active",
      user_id: `eq.${user.id}`,
      limit: "1",
    }).toString();
    const sellerResponse = await fetch(sellerUrl, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!sellerResponse.ok) throw new Error("Seller verification lookup failed.");
    const profiles = await sellerResponse.json();
    if (Array.isArray(profiles) && profiles.some((profile) =>
      profile.verification_status === "verified" && profile.is_active === true
    )) return user;
  }

  if (roles.some((role) => role.role_id === "supplier")) {
    const supplierUrl = new URL(`${SUPABASE_URL}/rest/v1/supplier_profiles`);
    supplierUrl.search = new URLSearchParams({
      select: "is_verified,is_active",
      user_id: `eq.${user.id}`,
      limit: "1",
    }).toString();
    const supplierResponse = await fetch(supplierUrl, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!supplierResponse.ok) throw new Error("Supplier verification lookup failed.");
    const profiles = await supplierResponse.json();
    if (Array.isArray(profiles) && profiles.some((profile) =>
      profile.is_verified === true && profile.is_active === true
    )) return user;
  }

  return null;
}

export async function onRequestPost({ request, env }) {
  if (!env.JULADIRECT_MEDIA) return json({ error: "Image storage is not available on this deployment." }, 503);

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Cross-origin uploads are not allowed." }, 403);
  }

  try {
    const user = await authenticateApprovedSeller(request);
    if (!user) return json({ error: "Only signed-in, approved seller accounts can upload product photos." }, 403);

    const requestSize = Number(request.headers.get("Content-Length") || 0);
    if (requestSize > MAX_IMAGE_BYTES + 64 * 1024) {
      return json({ error: "The optimized image must be smaller than 2 MB." }, 413);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      return json({ error: "Send the optimized image as a file upload." }, 415);
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      return json({ error: "Choose a product photo first." }, 400);
    }
    const mime = String(file.type || "").toLowerCase();
    if (!ALLOWED_TYPES.has(mime)) {
      return json({ error: "Product photos must be compressed WebP, JPG or PNG images." }, 415);
    }
    if (!file.size || file.size > MAX_IMAGE_BYTES) {
      return json({ error: "The optimized image must be smaller than 2 MB. Please choose another photo." }, 413);
    }

    const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isWebp = mime === "image/webp" &&
      signature.length >= 12 &&
      String.fromCharCode(...signature.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...signature.slice(8, 12)) === "WEBP";
    const isPng = mime === "image/png" &&
      signature.length >= 8 &&
      signature[0] === 0x89 && signature[1] === 0x50 &&
      signature[2] === 0x4e && signature[3] === 0x47 &&
      signature[4] === 0x0d && signature[5] === 0x0a &&
      signature[6] === 0x1a && signature[7] === 0x0a;
    const isJpeg = mime === "image/jpeg" &&
      signature.length >= 3 &&
      signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    if (!(isWebp || isPng || isJpeg)) {
      return json({ error: "The uploaded file does not match its image format." }, 415);
    }

    const extension = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
    const key = `products-${user.id}-${crypto.randomUUID()}.${extension}`;
    await env.JULADIRECT_MEDIA.put(`products/${key}`, file.stream(), {
      httpMetadata: {
        contentType: mime,
        cacheControl: "public, max-age=31536000, immutable",
      },
      customMetadata: {
        ownerId: user.id,
        purpose: "juladirect-product-image",
      },
    });

    const url = new URL(`/api/media/${key}`, request.url).toString();
    return json({ ok: true, url, key, size: file.size, contentType: mime }, 201);
  } catch (error) {
    console.error("[JulaDirect R2 upload]", error?.message || error);
    return json({ error: "The product photo could not be uploaded. Please try again." }, 500);
  }
}
