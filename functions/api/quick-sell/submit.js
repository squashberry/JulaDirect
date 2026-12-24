const SUPABASE_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_IMAGES = 8;
const ALLOWED_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const PRODUCT_MEDIA_ORIGIN = "https://juladirect.com";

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

async function authenticate(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const apiKey = request.headers.get("apikey") || "";
  if (!token || apiKey !== SUPABASE_PUBLISHABLE_KEY) return null;

  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id ? { user, token, apiKey } : null;
}

function imageMatchesMime(bytes, mime) {
  if (mime === "image/webp") {
    return bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  if (mime === "image/png") {
    return bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a &&
      bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff &&
      bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return false;
}

async function supabaseGet(path, auth) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: auth.apiKey,
      Authorization: `Bearer ${auth.token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Your JulaDirect account could not be checked. Please try again.");
  return response.json();
}

export async function onRequestPost({ request, env }) {
  if (!env.JULADIRECT_MEDIA) {
    return json({ error: "Quick Sell photo storage is not available on this deployment." }, 503);
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Cross-origin Quick Sell submissions are not allowed." }, 403);
  }

  const declaredSize = Number(request.headers.get("Content-Length") || 0);
  if (declaredSize > MAX_IMAGES * MAX_IMAGE_BYTES + 1024 * 1024) {
    return json({ error: "The total photo upload is too large. Use up to eight optimized photos." }, 413);
  }

  const uploadedKeys = [];
  try {
    const auth = await authenticate(request);
    if (!auth) return json({ error: "Sign in to JulaDirect before submitting a personal listing." }, 401);

    const profileQuery = new URLSearchParams({
      select: "is_active,is_banned",
      id: `eq.${auth.user.id}`,
      limit: "1",
    });
    const profiles = await supabaseGet(`profiles?${profileQuery.toString()}`, auth);
    if (!Array.isArray(profiles) || profiles.length !== 1 ||
        profiles[0].is_active !== true || profiles[0].is_banned !== false) {
      return json({ error: "This JulaDirect account is not eligible to submit listings." }, 403);
    }

    const activeQuery = new URLSearchParams({
      select: "id,title,status,stock",
      seller_id: `eq.${auth.user.id}`,
      is_quick_sell: "eq.true",
      status: "in.(pending_review,approved,suspended)",
      stock: "gt.0",
      limit: "1",
    });
    const activeListings = await supabaseGet(`products?${activeQuery.toString()}`, auth);
    if (Array.isArray(activeListings) && activeListings.length) {
      return json({
        error: "You already have an active Quick Sell listing. It must sell or leave review before you can list another item.",
        code: "active_quick_sell_exists",
        listing: activeListings[0],
      }, 409);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      return json({ error: "Send your listing and photos using the Quick Sell form." }, 415);
    }

    const form = await request.formData();
    const listingText = form.get("listing");
    if (typeof listingText !== "string" || !listingText.trim()) {
      return json({ error: "Your item details are missing." }, 400);
    }

    let listing;
    try {
      listing = JSON.parse(listingText);
    } catch {
      return json({ error: "The listing details could not be read. Please review the form." }, 400);
    }
    if (!listing || typeof listing !== "object" || Array.isArray(listing)) {
      return json({ error: "Invalid listing details." }, 400);
    }

    const files = form.getAll("photos").filter(file =>
      file && typeof file.arrayBuffer === "function"
    );
    if (files.length < 1 || files.length > MAX_IMAGES) {
      return json({ error: "Add between one and eight product photos." }, 400);
    }

    const imageUrls = [];
    for (const file of files) {
      const mime = String(file.type || "").toLowerCase();
      if (!ALLOWED_TYPES.has(mime)) {
        throw Object.assign(new Error("Photos must be optimized JPG, PNG or WebP images."), { status: 415 });
      }
      if (!file.size || file.size > MAX_IMAGE_BYTES) {
        throw Object.assign(new Error("Each optimized photo must be 2 MB or smaller."), { status: 413 });
      }

      const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      if (!imageMatchesMime(signature, mime)) {
        throw Object.assign(new Error("A photo's file contents do not match its image type."), { status: 415 });
      }

      const extension = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
      const key = `products-${auth.user.id}-${crypto.randomUUID()}.${extension}`;
      await env.JULADIRECT_MEDIA.put(`products/${key}`, file.stream(), {
        httpMetadata: {
          contentType: mime,
          cacheControl: "public, max-age=31536000, immutable",
        },
        customMetadata: {
          ownerId: auth.user.id,
          purpose: "juladirect-quick-sell-product-image",
        },
      });
      uploadedKeys.push(key);
      imageUrls.push(`${PRODUCT_MEDIA_ORIGIN}/api/media/${key}`);
    }

    const rpcResponse = await fetch(
      `${SUPABASE_URL}/rest/v1/rpc/juladirect_submit_quick_sell_listing`,
      {
        method: "POST",
        headers: {
          apikey: auth.apiKey,
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          p_listing: {
            title: listing.title,
            description: listing.description,
            price: listing.price,
            category_id: listing.category_id,
            condition: listing.condition,
            location: listing.location,
            attributes: listing.attributes || {},
            image_urls: imageUrls,
            seller_handover_method: listing.seller_handover_method,
            seller_handover_station_id: listing.seller_handover_station_id,
          },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );

    let rpcResult = null;
    try { rpcResult = await rpcResponse.json(); } catch {}
    if (!rpcResponse.ok) {
      const message = String(rpcResult?.message || rpcResult?.details || "");
      if (/ACTIVE_QUICK_SELL_EXISTS|products_one_active_quick_sell_per_user_idx|duplicate key/i.test(message)) {
        throw Object.assign(
          new Error("You already have an active Quick Sell listing. It must sell or leave review before you can list another item."),
          { status: 409, code: "active_quick_sell_exists" }
        );
      }
      if (/INVALID_TITLE|INVALID_DESCRIPTION|INVALID_PRICE|INVALID_CATEGORY|INVALID_CONDITION|INVALID_LOCATION|INVALID_ATTRIBUTES|INVALID_IMAGES|INVALID_IMAGE_OWNER|ACCOUNT_NOT_ELIGIBLE/i.test(message)) {
        throw Object.assign(
          new Error(message.replace(/^[A-Z_]+:\s*/, "") || "Please review your listing details."),
          { status: 422 }
        );
      }
      throw new Error("JulaDirect could not save your listing. Please try again.");
    }

    uploadedKeys.length = 0;
    return json({
      ok: true,
      listing: rpcResult,
      message: "Your item has been submitted for review. It will appear publicly after approval.",
    }, 201);
  } catch (error) {
    await Promise.allSettled(
      uploadedKeys.map(key => env.JULADIRECT_MEDIA.delete(`products/${key}`))
    );
    const status = Number(error?.status);
    if (status === 409) {
      return json({ error: error.message, code: error.code || "active_quick_sell_exists" }, 409);
    }
    if (status === 413 || status === 415 || status === 422) {
      return json({ error: error.message }, status);
    }
    console.error("[JulaDirect Quick Sell] Submission failed:", error?.message || error);
    return json({
      error: error?.message || "Your item could not be submitted. Please try again.",
    }, 500);
  }
}
