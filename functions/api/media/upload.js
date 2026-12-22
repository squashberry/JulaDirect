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
    role_id: "in.(seller,supplier,admin)",
    limit: "1",
  }).toString();
  const roleResponse = await fetch(roleUrl, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!roleResponse.ok) throw new Error("Seller permission lookup failed.");
  const roles = await roleResponse.json();
  if (!Array.isArray(roles) || !roles.length) return null;
  return user;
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
