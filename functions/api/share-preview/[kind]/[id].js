const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = new Set(["product", "seller", "supplier"]);
const SOURCE_HOSTS = new Set([
  "juladirect.com",
  "www.juladirect.com",
  "iwxcepbwmnnkxocskopx.supabase.co",
  "lh3.googleusercontent.com",
  "avatars.githubusercontent.com",
  // Read-only compatibility for existing approved listings. New uploads still go to R2.
  "res.cloudinary.com",
  "images.unsplash.com"
]);
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

function imageResponse(body, contentType, generated) {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType || "image/jpeg",
      "Cache-Control": generated
        ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800"
        : "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-JulaDirect-Preview-Generated": generated ? "1" : "0",
      "Vary": "Accept"
    }
  });
}

async function rest(path) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Accept: "application/json"
    },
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
    // Existing catalogue photos are still hosted on this one legacy Cloudinary account.
    // Restrict the exception to JulaDirect's product folder; do not permit arbitrary Cloudinary URLs.
    if (url.hostname === "res.cloudinary.com" &&
        !url.pathname.toLowerCase().startsWith("/jx9bpjdb/image/upload/juladirect/products/")) return "";
    // Only accept normal public Unsplash photo asset paths used by the current catalogue.
    if (url.hostname === "images.unsplash.com" && !/^\\/photo-[a-z0-9-]+$/i.test(url.pathname)) return "";
    return url.href;
  } catch {
    return "";
  }
}

async function firstGalleryImage(productId) {
  if (!productId) return "";
  const rows = await rest(
    "product_images?select=image_url,sort_order&product_id=eq." +
    encodeURIComponent(productId) + "&order=sort_order.asc&limit=12"
  ).catch(() => []);
  return rows.map(row => safeImageUrl(row.image_url)).find(Boolean) || "";
}

async function fallbackImage(kind, id) {
  if (kind === "product") {
    const rows = await rest(
      "products?select=id,main_image&id=eq." + encodeURIComponent(id) +
      "&status=eq.approved&limit=1"
    );
    const product = rows[0];
    if (!product) return "";
    return safeImageUrl(product.main_image) || await firstGalleryImage(product.id);
  }

  if (kind === "seller") {
    const [profiles, stores, products] = await Promise.all([
      rest("public_profiles?select=id,avatar_url&id=eq." + encodeURIComponent(id) + "&limit=1").catch(() => []),
      rest("stores?select=logo_url,banner_url&seller_id=eq." + encodeURIComponent(id) + "&is_active=eq.true&limit=1").catch(() => []),
      rest("products?select=id,main_image&seller_id=eq." + encodeURIComponent(id) + "&status=eq.approved&order=created_at.desc&limit=12").catch(() => [])
    ]);
    const image = safeImageUrl(stores[0]?.banner_url) ||
      safeImageUrl(stores[0]?.logo_url) ||
      safeImageUrl(profiles[0]?.avatar_url) ||
      products.map(product => safeImageUrl(product.main_image)).find(Boolean);
    if (image) return image;
    for (const product of products) {
      const galleryImage = await firstGalleryImage(product.id);
      if (galleryImage) return galleryImage;
    }
    return "";
  }

  let suppliers = await rest(
    "supplier_profiles?select=id,user_id,logo_url,banner_url&id=eq." + encodeURIComponent(id) +
    "&is_active=eq.true&limit=1"
  );
  if (!suppliers.length) {
    suppliers = await rest(
      "supplier_profiles?select=id,user_id,logo_url,banner_url&user_id=eq." +
      encodeURIComponent(id) + "&is_active=eq.true&limit=1"
    );
  }
  if (!suppliers.length) return "";

  const supplier = suppliers[0];
  const [profiles, products] = await Promise.all([
    rest("public_profiles?select=avatar_url&id=eq." + encodeURIComponent(supplier.user_id) + "&limit=1").catch(() => []),
    rest("products?select=id,main_image&supplier_id=eq." + encodeURIComponent(supplier.id) + "&status=eq.approved&order=created_at.desc&limit=12").catch(() => [])
  ]);
  const image = safeImageUrl(supplier.banner_url) ||
    safeImageUrl(supplier.logo_url) ||
    safeImageUrl(profiles[0]?.avatar_url) ||
    products.map(product => safeImageUrl(product.main_image)).find(Boolean);
  if (image) return image;
  for (const product of products) {
    const galleryImage = await firstGalleryImage(product.id);
    if (galleryImage) return galleryImage;
  }
  return "";
}

async function fetchRawImage(sourceUrl) {
  const response = await fetch(sourceUrl, {
    headers: { Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8" },
    redirect: "error",
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Preview photo could not be loaded.");
  const type = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) {
    throw new Error("Preview photo is not a supported image.");
  }
  const length = Number(response.headers.get("Content-Length") || 0);
  if (length > MAX_SOURCE_BYTES) throw new Error("Preview photo exceeds the size limit.");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_SOURCE_BYTES) throw new Error("Preview photo exceeds the size limit.");
  return { bytes, type };
}

async function renderBrandedPreview(sourceUrl, requestUrl) {
  const panelUrl = new URL("/assets/juladirect-share-panel.svg", requestUrl).href;
  const response = await fetch(sourceUrl, {
    headers: { Accept: "image/jpeg,image/png,image/webp" },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    cf: {
      image: {
        width: 1200,
        height: 630,
        fit: "cover",
        format: "jpeg",
        quality: 86,
        draw: [{
          url: panelUrl,
          right: 0,
          top: 0,
          width: 376,
          height: 630,
          fit: "cover"
        }]
      }
    }
  });
  const type = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!response.ok || type !== "image/jpeg") {
    throw new Error("Branded preview transformation failed.");
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "image/jpeg");
  headers.set("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-JulaDirect-Preview-Generated", "1");
  headers.set("Vary", "Accept");
  return new Response(response.body, { status: 200, headers });
}

export async function onRequest({ request, env, params }) {
  const kind = String(params?.kind || "").toLowerCase();
  const id = String(params?.id || "").toLowerCase();
  if (!KINDS.has(kind) || !UUID.test(id)) return new Response("Not found.", { status: 404 });
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method not allowed.", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const key = `share-previews/${kind}/${id}.jpg`;
  try {
    const url = new URL(request.url);
    const requestedVersion = String(url.searchParams.get("v") || "");
    const sourceOnly = url.searchParams.get("source") === "1";

    if (request.method === "HEAD") {
      const object = env.JULADIRECT_MEDIA ? await env.JULADIRECT_MEDIA.head(key) : null;
      const currentVersion = String(object?.customMetadata?.version || "");
      const matches = !!object && !!requestedVersion && currentVersion === requestedVersion;
      return new Response(null, {
        status: 200,
        headers: {
          "Content-Type": "image/jpeg",
          ...(object?.size ? { "Content-Length": String(object.size) } : {}),
          "X-JulaDirect-Preview-Generated": matches ? "1" : "0",
          "X-JulaDirect-Preview-Version": currentVersion,
          "Cache-Control": "no-store"
        }
      });
    }

    if (!sourceOnly && env.JULADIRECT_MEDIA) {
      const object = await env.JULADIRECT_MEDIA.get(key);
      if (object && requestedVersion && String(object.customMetadata?.version || "") === requestedVersion) {
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set("ETag", object.httpEtag);
        headers.set("Content-Type", "image/jpeg");
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("X-JulaDirect-Preview-Generated", "1");
        if (request.headers.get("If-None-Match") === object.httpEtag) {
          return new Response(null, { status: 304, headers });
        }
        return new Response(object.body, { status: 200, headers });
      }
    }

    const sourceUrl = await fallbackImage(kind, id);
    if (!sourceUrl) return new Response("Preview photo not found.", { status: 404 });
    if (sourceOnly) {
      const raw = await fetchRawImage(sourceUrl);
      return imageResponse(raw.bytes, raw.type, false);
    }

    try {
      return await renderBrandedPreview(sourceUrl, request.url);
    } catch (transformError) {
      console.warn("[JulaDirect share preview] Branded transform fallback:", transformError?.message || transformError);
      const raw = await fetchRawImage(sourceUrl);
      return imageResponse(raw.bytes, raw.type, false);
    }
  } catch (error) {
    console.error("[JulaDirect share preview]", error?.message || error);
    return new Response("Preview unavailable.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
