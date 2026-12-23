const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = new Set(["product", "seller", "supplier"]);
const SOURCE_HOSTS = new Set([
  "juladirect.com",
  "www.juladirect.com",
  "res.cloudinary.com",
  "iwxcepbwmnnkxocskopx.supabase.co",
  "lh3.googleusercontent.com",
  "avatars.githubusercontent.com"
]);

function imageResponse(body, contentType, generated) {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType || "image/jpeg",
      "Cache-Control": generated ? "public, max-age=31536000, immutable" : "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-JulaDirect-Preview-Generated": generated ? "1" : "0",
      "Vary": "Accept"
    }
  });
}

async function rest(path) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error("Public listing lookup failed.");
  return response.json();
}

function safeImageUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(String(value));
    if (url.protocol !== "https:" || !SOURCE_HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password) return "";
    if (url.hostname === "juladirect.com" || url.hostname === "www.juladirect.com") {
      if (!url.pathname.startsWith("/api/media/")) return "";
    }
    if (url.hostname === "iwxcepbwmnnkxocskopx.supabase.co" && !url.pathname.startsWith("/storage/v1/object/public/")) return "";
    return url.href;
  } catch {
    return "";
  }
}

async function fallbackImage(kind, id) {
  if (kind === "product") {
    const rows = await rest("products?select=main_image&id=eq." + id + "&status=eq.approved&limit=1");
    return safeImageUrl(rows[0]?.main_image);
  }
  if (kind === "seller") {
    const [profiles, stores, products] = await Promise.all([
      rest("public_profiles?select=id,avatar_url&id=eq." + id + "&limit=1").catch(() => []),
      rest("stores?select=logo_url,banner_url&seller_id=eq." + id + "&is_active=eq.true&limit=1").catch(() => []),
      rest("products?select=main_image&seller_id=eq." + id + "&status=eq.approved&main_image=not.is.null&order=created_at.desc&limit=1").catch(() => [])
    ]);
    return safeImageUrl(stores[0]?.banner_url) || safeImageUrl(stores[0]?.logo_url) ||
      safeImageUrl(profiles[0]?.avatar_url) || safeImageUrl(products[0]?.main_image);
  }
  let suppliers = await rest("supplier_profiles?select=id,user_id,logo_url,banner_url&id=eq." + id + "&is_active=eq.true&limit=1");
  if (!suppliers.length) suppliers = await rest("supplier_profiles?select=id,user_id,logo_url,banner_url&user_id=eq." + id + "&is_active=eq.true&limit=1");
  if (!suppliers.length) return "";
  const supplier = suppliers[0];
  const [profiles, products] = await Promise.all([
    rest("public_profiles?select=avatar_url&id=eq." + supplier.user_id + "&limit=1").catch(() => []),
    rest("products?select=main_image&supplier_id=eq." + supplier.id + "&status=eq.approved&main_image=not.is.null&order=created_at.desc&limit=1").catch(() => [])
  ]);
  return safeImageUrl(supplier.banner_url) || safeImageUrl(supplier.logo_url) ||
    safeImageUrl(profiles[0]?.avatar_url) || safeImageUrl(products[0]?.main_image);
}

export async function onRequest({ request, env, params }) {
  if (!env.JULADIRECT_MEDIA) return new Response("Share preview storage is unavailable.", { status: 503 });
  const kind = String(params?.kind || "").toLowerCase();
  const id = String(params?.id || "").toLowerCase();
  if (!KINDS.has(kind) || !UUID.test(id)) return new Response("Not found.", { status: 404 });

  const key = `share-previews/${kind}/${id}.jpg`;
  try {
    const requestedVersion = String(new URL(request.url).searchParams.get("v") || "");
    if (request.method === "HEAD") {
      const object = await env.JULADIRECT_MEDIA.head(key);
      const currentVersion = String(object?.customMetadata?.version || "");
      const matches = !!object && !!requestedVersion && currentVersion === requestedVersion;
      return new Response(null, {
        status: matches ? 200 : 204,
        headers: {
          "X-JulaDirect-Preview-Generated": matches ? "1" : "0",
          "X-JulaDirect-Preview-Version": currentVersion,
          "Cache-Control": "no-store"
        }
      });
    }

    const sourceOnly = new URL(request.url).searchParams.get("source") === "1";
    const object = await env.JULADIRECT_MEDIA.get(key);
    if (!sourceOnly && object && requestedVersion && String(object.customMetadata?.version || "") === requestedVersion) {
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("ETag", object.httpEtag);
      headers.set("Content-Type", "image/jpeg");
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("X-JulaDirect-Preview-Generated", "1");
      if (request.headers.get("If-None-Match") === object.httpEtag) return new Response(null, { status: 304, headers });
      return new Response(object.body, { status: 200, headers });
    }

    const sourceUrl = await fallbackImage(kind, id);
    if (!sourceUrl) return new Response("Preview photo not found.", { status: 404 });
    const source = await fetch(sourceUrl, {
      headers: { Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(8000)
    });
    if (!source.ok) return new Response("Preview photo not found.", { status: 404 });
    const type = (source.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return new Response("Unsupported preview photo.", { status: 415 });
    const length = Number(source.headers.get("Content-Length") || 0);
    if (length > 5 * 1024 * 1024) return new Response("Preview photo is too large.", { status: 413 });
    const bytes = await source.arrayBuffer();
    if (bytes.byteLength > 5 * 1024 * 1024) return new Response("Preview photo is too large.", { status: 413 });
    return imageResponse(bytes, type, false);
  } catch (error) {
    console.error("[JulaDirect share preview]", error?.message || error);
    return new Response("Preview unavailable.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
