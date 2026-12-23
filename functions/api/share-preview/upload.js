const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const MAX_BYTES = 850 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = new Set(["product", "seller", "supplier"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function rest(path, headers) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: { ...headers, Accept: "application/json" },
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error("Permission lookup failed.");
  return response.json();
}

async function authenticate(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const apiKey = request.headers.get("apikey") || "";
  if (!token || !apiKey.startsWith("sb_publishable_")) return null;
  const headers = { apikey: apiKey, Authorization: "Bearer " + token };
  const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers,
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id ? { user, headers } : null;
}

async function isAdmin(auth) {
  try {
    const rows = await rest("user_roles?select=role_id&user_id=eq." +
      encodeURIComponent(auth.user.id) + "&role_id=eq.admin&is_active=eq.true&limit=1", auth.headers);
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

async function mayCreatePreview(kind, id, auth) {
  if (await isAdmin(auth)) return true;
  const userId = auth.user.id;
  if (kind === "product") {
    const rows = await rest("products?select=id&id=eq." + id +
      "&seller_id=eq." + userId + "&status=eq.approved&limit=1", auth.headers);
    return Array.isArray(rows) && rows.length > 0;
  }
  if (kind === "seller") {
    if (id !== userId) return false;
    const [stores, products] = await Promise.all([
      rest("stores?select=id&seller_id=eq." + userId + "&is_active=eq.true&limit=1", auth.headers),
      rest("products?select=id&seller_id=eq." + userId + "&status=eq.approved&limit=1", auth.headers)
    ]);
    return (Array.isArray(stores) && stores.length > 0) || (Array.isArray(products) && products.length > 0);
  }
  const rows = await rest("supplier_profiles?select=id&id=eq." + id +
    "&user_id=eq." + userId + "&is_active=eq.true&limit=1", auth.headers);
  return Array.isArray(rows) && rows.length > 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.JULADIRECT_MEDIA) return json({ error: "Share preview storage is unavailable." }, 503);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Cross-origin uploads are not allowed." }, 403);

  try {
    const auth = await authenticate(request);
    if (!auth) return json({ error: "Sign in to prepare this share preview." }, 401);

    const requestSize = Number(request.headers.get("Content-Length") || 0);
    if (requestSize > MAX_BYTES + 40 * 1024) return json({ error: "The preview image is too large." }, 413);
    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) return json({ error: "Send the preview as an image file." }, 415);

    const form = await request.formData();
    const kind = String(form.get("kind") || "");
    const id = String(form.get("id") || "");
    const version = String(form.get("version") || "").slice(0, 160);
    const file = form.get("file");
    if (!KINDS.has(kind) || !UUID.test(id) || !version) return json({ error: "Invalid preview target or version." }, 400);
    if (!file || typeof file.arrayBuffer !== "function" || String(file.type || "").toLowerCase() !== "image/jpeg") {
      return json({ error: "The branded preview must be a JPEG image." }, 415);
    }
    if (!file.size || file.size > MAX_BYTES) return json({ error: "The preview image must be smaller than 850 KB." }, 413);

    const permitted = await mayCreatePreview(kind, id, auth);
    if (!permitted) return json({ error: "Only the listing owner or a JulaDirect administrator can publish its branded preview." }, 403);

    const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    if (signature[0] !== 0xff || signature[1] !== 0xd8 || signature[2] !== 0xff) {
      return json({ error: "The uploaded file is not a valid JPEG." }, 415);
    }

    const key = `share-previews/${kind}/${id}.jpg`;
    await env.JULADIRECT_MEDIA.put(key, file.stream(), {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { kind, entityId: id, ownerId: auth.user.id, version, purpose: "juladirect-branded-share-preview" }
    });
    return json({ ok: true, url: `/api/share-preview/${kind}/${id}` }, 201);
  } catch (error) {
    console.error("[JulaDirect share preview upload]", error?.message || error);
    return json({ error: "The branded preview could not be saved. Please try sharing again." }, 500);
  }
}
