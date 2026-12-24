const PROJECT_URL = "https://iwxcepbwmnnkxocskopx.supabase.co";
const PRO_AUTH_URL = "https://facbnnzcqbbevicmilew.supabase.co";
const BUCKET = "website-hosting";
const TERMS_VERSION = "2026-12";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-requested-with, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "error", status = 400) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
});

const env = (name: string) => Deno.env.get(name) || "";
function serviceKey(): string {
  const direct = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_KEY");
  if (direct) return direct;
  const raw = env("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      return parsed.default || Object.values(parsed)[0] || "";
    } catch { return raw; }
  }
  return "";
}
const supabaseUrl = () => (env("SUPABASE_URL") || PROJECT_URL).replace(/\/$/, "");
const storageUrl = () => supabaseUrl() + "/storage/v1";

async function readJson(response: Response): Promise<any> {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { raw: raw.slice(0, 300) }; }
}

async function rest(path: string, init: RequestInit = {}): Promise<any> {
  const key = serviceKey();
  if (!key) throw new ApiError("JulaDirect database credentials are not configured.", "server_config", 503);
  const response = await fetch(supabaseUrl() + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  const data = await readJson(response);
  if (!response.ok) {
    const message = String(data?.message || data?.hint || "database request failed").slice(0, 220);
    throw new ApiError("JulaDirect database request failed: " + message, "database_error", response.status >= 500 ? 503 : 400);
  }
  return data;
}

async function restAsUser(baseUrl: string, apiKey: string, token: string, path: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(baseUrl.replace(/\/$/, "") + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: apiKey,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new ApiError("The account could not verify website ownership.", "ownership_check_failed", response.status === 401 ? 401 : 403);
  }
  return data;
}

async function authenticatedJulaUser(token: string): Promise<any> {
  if (!token) throw new ApiError("Sign in to JulaDirect to continue.", "unauthenticated", 401);
  const key = serviceKey();
  const response = await fetch(supabaseUrl() + "/auth/v1/user", {
    headers: { apikey: key, Authorization: "Bearer " + token }
  });
  const data = await readJson(response);
  if (!response.ok || !data?.id) throw new ApiError("Your JulaDirect session is invalid or has expired.", "unauthenticated", 401);
  return { user: data, token };
}

async function authenticatedProUser(input: any): Promise<any> {
  const token = String(input?.pro_access_token || "");
  const publicKey = String(input?.pro_apikey || "");
  if (!token || !publicKey || publicKey.length > 700) {
    throw new ApiError("Sign in to SquashberryPro to continue.", "unauthenticated", 401);
  }
  const response = await fetch(PRO_AUTH_URL + "/auth/v1/user", {
    headers: { apikey: publicKey, Authorization: "Bearer " + token }
  });
  const data = await readJson(response);
  if (!response.ok || !data?.id) {
    throw new ApiError("Your SquashberryPro session is invalid or has expired.", "unauthenticated", 401);
  }
  return { user: data, token, apikey: publicKey };
}

function enc(value: unknown): string { return encodeURIComponent(String(value ?? "")); }
function safeString(value: unknown, max = 160): string { return String(value ?? "").trim().slice(0, max); }
function uuid(value: unknown): string {
  const v = String(value || "");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v) ? v : "";
}
function validSubdomain(value: unknown): string {
  const v = String(value || "").trim().toLowerCase();
  return v.length >= 3 && v.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) ? v : "";
}
function slugPath(path: string): string {
  return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}
function isoNow(): string { return new Date().toISOString(); }
function safeObjectName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(-80) || "asset";
}
function mimeExt(type: string): string {
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "image/gif": "gif", "image/avif": "avif", "video/mp4": "mp4",
    "video/webm": "webm", "video/ogg": "ogv", "video/quicktime": "mov"
  };
  return map[type] || "";
}
function sha256(bytes: ArrayBuffer): Promise<string> {
  return crypto.subtle.digest("SHA-256", bytes).then((digest) =>
    [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
  );
}

async function sellerProfile(sellerId: string): Promise<any> {
  const rows = await rest("seller_profiles?select=user_id,business_name,business_category,description,phone,whatsapp,location,verification_status,is_active,created_at&user_id=eq." + enc(sellerId) + "&limit=1");
  if (!rows?.length || rows[0].is_active === false) {
    throw new ApiError("An active JulaDirect seller profile is required.", "forbidden", 403);
  }
  return rows[0];
}

async function sellerProfileDto(sellerId: string, admin = false): Promise<any> {
  const [seller, profileRows] = await Promise.all([
    sellerProfile(sellerId),
    rest("profiles?select=first_name,last_name,email,phone,country,created_at&id=eq." + enc(sellerId) + "&limit=1")
  ]);
  const dto: any = {
    business_name: seller.business_name || "JulaDirect seller",
    category: seller.business_category || null,
    location: seller.location || null,
    whatsapp: seller.whatsapp || seller.phone || null,
    verified: ["verified", "approved"].includes(String(seller.verification_status || "").toLowerCase())
  };
  if (admin) {
    const p = profileRows?.[0] || {};
    const counts = await Promise.all([
      rest("products?select=id&seller_id=eq." + enc(sellerId) + "&limit=1000"),
      rest("orders?select=id&seller_id=eq." + enc(sellerId) + "&limit=1000")
    ]);
    dto.owner = [p.first_name, p.last_name].filter(Boolean).join(" ") || null;
    dto.email = p.email || null;
    dto.phone = p.phone || seller.phone || null;
    dto.joined_at = p.created_at || seller.created_at || null;
    dto.products = Array.isArray(counts[0]) ? counts[0].length : 0;
    dto.orders = Array.isArray(counts[1]) ? counts[1].length : 0;
    dto.plan = null;
  }
  return dto;
}

async function connectionForPro(proUserId: string): Promise<any | null> {
  const rows = await rest("juladirect_store_connections?select=seller_user_id,pro_user_id,status&pro_user_id=eq." + enc(proUserId) + "&status=eq.active&limit=2");
  if (!rows?.length) return null;
  if (rows.length > 1) throw new ApiError("This SquashberryPro account has more than one seller connection. Contact support.", "link_conflict", 409);
  return rows[0];
}

async function proProject(pro: any, siteIdValue: unknown): Promise<any> {
  const siteId = uuid(siteIdValue);
  if (!siteId) throw new ApiError("This SquashberryPro website reference is invalid.", "validation", 400);
  const rows = await restAsUser(PRO_AUTH_URL, pro.apikey, pro.token,
    "pro_site_projects?select=id,owner_user_id,name,doc,status&id=eq." + enc(siteId) + "&owner_user_id=eq." + enc(pro.user.id) + "&limit=1");
  if (!rows?.length || rows[0].owner_user_id !== pro.user.id) {
    throw new ApiError("This website does not belong to the signed-in SquashberryPro account.", "forbidden", 403);
  }
  return rows[0];
}

async function submissionById(idValue: unknown): Promise<any> {
  const id = uuid(idValue);
  if (!id) throw new ApiError("This website submission could not be found.", "not_found", 404);
  const rows = await rest("website_hosting_submissions?select=*&id=eq." + enc(id) + "&limit=1");
  if (!rows?.length) throw new ApiError("This website submission could not be found.", "not_found", 404);
  return rows[0];
}

async function latestVersion(submissionId: string): Promise<any | null> {
  const rows = await rest("website_hosting_versions?select=*&submission_id=eq." + enc(submissionId) + "&order=version.desc&limit=1");
  return rows?.[0] || null;
}

async function eventsFor(submissionId: string): Promise<any[]> {
  return await rest("website_hosting_events?select=created_at,actor_role,action,message&submission_id=eq." + enc(submissionId) + "&order=created_at.asc&limit=200") || [];
}

async function recordEvent(submissionId: string, actorId: string | null, actorRole: "seller" | "admin" | "system", action: string, message: string | null = null) {
  await rest("website_hosting_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ submission_id: submissionId, actor_id: actorId, actor_role: actorRole, action, message })
  });
}

async function audit(actorId: string, action: string, entityId: string, metadata: any) {
  await rest("platform_audit_logs", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ actor_id: actorId, action, entity_type: "website_hosting_submission", entity_id: entityId, metadata })
  });
}

async function assertAdmin(auth: any): Promise<void> {
  const response = await fetch(supabaseUrl() + "/rest/v1/rpc/is_juladirect_admin", {
    method: "POST",
    headers: {
      apikey: serviceKey(),
      Authorization: "Bearer " + auth.token,
      "Content-Type": "application/json"
    },
    body: "{}"
  });
  const data = await readJson(response);
  if (!response.ok || data !== true) throw new ApiError("Administrator access is required.", "forbidden", 403);
}

function dto(row: any, version: any | null = null, seller: any = null): any {
  return {
    id: row.id,
    site_id: row.pro_site_id,
    site_name: row.site_name,
    requested_subdomain: row.requested_subdomain,
    status: row.status,
    version: row.version,
    submitted_at: row.submitted_at,
    reviewed_at: row.reviewed_at,
    updated_at: row.updated_at,
    review_message: row.review_message,
    can_resubmit: row.can_resubmit,
    setup_confirmed: row.setup_confirmed,
    live_domain: row.live_domain,
    published_version: row.published_version,
    published_at: row.published_at,
    description: row.description,
    page_count: version?.page_count ?? null,
    preview_available: false,
    removal_requested: row.removal_requested,
    seller
  };
}

async function checkSubdomain(subdomainValue: unknown, ignoreSubmissionId: string | null = null): Promise<any> {
  const subdomain = validSubdomain(subdomainValue);
  if (!subdomain) throw new ApiError("Use 3–40 lowercase letters, numbers and single hyphens for the website address.", "validation", 400);
  const reserved = await rest("website_hosting_reserved_subdomains?select=name&name=eq." + enc(subdomain) + "&limit=1");
  if (reserved?.length) return { available: false, reason: "That website address is reserved by JulaDirect." };
  let path = "website_hosting_submissions?select=id,status&id=not.is.null&requested_subdomain=eq." + enc(subdomain) + "&status=not.in.(withdrawn,rejected)&limit=10";
  const rows = await rest(path);
  const conflict = (rows || []).some((r: any) => !ignoreSubmissionId || r.id !== ignoreSubmissionId);
  if (conflict) return { available: false, reason: "That website address is already in use." };
  return { available: true };
}

async function signedUpload(path: string): Promise<any> {
  const key = serviceKey();
  const response = await fetch(storageUrl() + "/object/upload/sign/" + BUCKET + "/" + slugPath(path), {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: "{}"
  });
  const data = await readJson(response);
  if (!response.ok || !data?.url) {
    throw new ApiError("Private website files could not be prepared for upload.", "upload_unavailable", 503);
  }
  const url = /^https?:\/\//i.test(data.url) ? data.url : storageUrl() + data.url;
  return { url, method: "PUT", headers: {} };
}

async function downloadPrivateObject(path: string): Promise<{ bytes: ArrayBuffer; type: string }> {
  const key = serviceKey();
  const response = await fetch(storageUrl() + "/object/authenticated/" + BUCKET + "/" + slugPath(path), {
    headers: { apikey: key, Authorization: "Bearer " + key }
  });
  if (!response.ok) throw new ApiError("An uploaded website file is missing or could not be read.", "upload_incomplete", 409);
  return { bytes: await response.arrayBuffer(), type: response.headers.get("content-type") || "application/octet-stream" };
}

function referencedMedia(doc: any): Set<string> {
  // Match the Pro client snapshot builder, which includes the top-level media index.
  const root = { ...(doc || {}) };
  const found = new Set<string>();
  const visit = (value: any) => {
    if (typeof value === "string") {
      if (value.startsWith("media:")) found.add(value);
      return;
    }
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  visit(root);
  return found;
}

async function proContext(input: any): Promise<any> {
  const pro = await authenticatedProUser(input);
  const project = await proProject(pro, input?.site_id);
  const link = await connectionForPro(pro.user.id);
  if (!link) return { pro, project, link: null, seller: null };
  const seller = await sellerProfile(link.seller_user_id);
  return { pro, project, link, seller };
}

async function createProSubmission(input: any): Promise<any> {
  const ctx = await proContext(input);
  if (!ctx.link) throw new ApiError("Connect your JulaDirect seller account first.", "not_connected", 409);
  if (input?.terms_accepted !== true || safeString(input?.terms_version, 32) !== TERMS_VERSION) {
    throw new ApiError("Accept the current JulaDirect hosting terms before continuing.", "terms_required", 400);
  }

  const siteId = ctx.project.id;
  const siteName = safeString(input?.site_name, 120) || safeString(ctx.project.name, 120) || "My Website";
  const subdomain = validSubdomain(input?.requested_subdomain);
  if (!subdomain) throw new ApiError("Choose a valid website address using 3–40 lowercase letters, numbers and hyphens.", "validation", 400);
  if (safeString(input?.description, 400).length > 400) throw new ApiError("The website description is too long.", "validation", 400);
  const pageCount = Number(input?.page_count);
  const documentBytes = Number(input?.document_bytes);
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 100) throw new ApiError("The website page count is invalid.", "validation", 400);
  if (!Number.isInteger(documentBytes) || documentBytes < 2 || documentBytes > 5 * 1024 * 1024) {
    throw new ApiError("The website document exceeds the 5 MB upload limit.", "validation", 413);
  }
  if (!Array.isArray(input?.media) || input.media.length > 120) throw new ApiError("The website media list is invalid.", "validation", 400);

  const media = input.media.map((item: any) => {
    const ref = safeString(item?.ref, 120);
    const name = safeString(item?.name, 120);
    const type = safeString(item?.type, 100).toLowerCase();
    const bytes = Number(item?.bytes);
    if (!/^media:[a-zA-Z0-9_-]{1,100}$/.test(ref) || !name || !mimeExt(type) ||
      !Number.isInteger(bytes) || bytes < 1 || bytes > (type.startsWith("video/") ? 25 : 6) * 1024 * 1024) {
      throw new ApiError("One of the website media files is invalid or exceeds its upload limit.", "validation", 400);
    }
    return { ref, name, type, bytes };
  });
  if (new Set(media.map((item: any) => item.ref)).size !== media.length) {
    throw new ApiError("The website media list contains duplicates.", "validation", 400);
  }
  const totalMediaBytes = media.reduce((sum: number, item: any) => sum + item.bytes, 0);
  if (totalMediaBytes > 100 * 1024 * 1024) throw new ApiError("The website media exceeds the 100 MB total upload limit.", "validation", 413);

  const availability = await checkSubdomain(subdomain);
  if (!availability.available) throw new ApiError(availability.reason, "subdomain_taken", 409);

  const currentRows = await rest("website_hosting_submissions?select=*&seller_id=eq." + enc(ctx.link.seller_user_id) + "&pro_site_id=eq." + enc(siteId) + "&limit=1");
  const current = currentRows?.[0] || null;
  if (current && !["draft", "changes_requested", "withdrawn", "rejected", "published"].includes(current.status)) {
    throw new ApiError("This website already has a submission being reviewed. Open its status in JulaDirect before submitting again.", "invalid_state", 409);
  }
  if (current && ["withdrawn", "rejected"].includes(current.status) && current.can_resubmit === false) {
    throw new ApiError("This website cannot be resubmitted. Contact JulaDirect support.", "invalid_state", 409);
  }

  let submissionId = current?.id || crypto.randomUUID();
  let version = Number(current?.version || 0) + 1;
  const row = {
    seller_id: ctx.link.seller_user_id,
    pro_site_id: siteId,
    site_name: siteName,
    requested_subdomain: subdomain,
    description: safeString(input?.description, 400) || null,
    status: "draft",
    version,
    live_domain: null,
    published_version: null,
    published_at: null,
    setup_confirmed: false,
    can_resubmit: true,
    review_message: null,
    removal_requested: false,
    terms_version: TERMS_VERSION,
    terms_accepted_at: isoNow(),
    submitted_at: null,
    reviewed_at: null,
    reviewed_by: null,
    updated_at: isoNow()
  };
  if (current) {
    await rest("website_hosting_submissions?id=eq." + enc(submissionId), {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row)
    });
  } else {
    await rest("website_hosting_submissions", {
      method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ id: submissionId, ...row })
    });
  }

  const prefix = "uploads/" + submissionId + "/v" + version + "/";
  const documentPath = prefix + "document.json";
  const manifest = media.map((item: any, index: number) => {
    const ext = mimeExt(item.type);
    return {
      ...item,
      path: prefix + "media/" + String(index + 1).padStart(3, "0") + "-" + safeObjectName(item.name) + "." + ext,
      sha256: null
    };
  });
  await rest("website_hosting_versions", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      submission_id: submissionId, version, document_path: documentPath,
      document_bytes: documentBytes, media: manifest, page_count: pageCount
    })
  });
  await recordEvent(submissionId, ctx.link.seller_user_id, "seller", "draft_created", "Version " + version + " prepared in SquashberryPro.");

  const [documentTarget, mediaTargets] = await Promise.all([
    signedUpload(documentPath),
    Promise.all(manifest.map(async (item: any) => ({ ref: item.ref, ...await signedUpload(item.path) })))
  ]);
  const latest = await latestVersion(submissionId);
  return {
    submission: dto(await submissionById(submissionId), latest),
    uploads: { document: documentTarget, media: mediaTargets }
  };
}

async function finalizeProSubmission(input: any): Promise<any> {
  const pro = await authenticatedProUser(input);
  const submission = await submissionById(input?.submission_id);
  const link = await connectionForPro(pro.user.id);
  if (!link || link.seller_user_id !== submission.seller_id) {
    throw new ApiError("This submission does not belong to the connected JulaDirect seller.", "not_found", 404);
  }
  await proProject(pro, submission.pro_site_id);
  if (submission.status !== "draft") throw new ApiError("This submission is no longer waiting for uploads.", "invalid_state", 409);
  const version = await latestVersion(submission.id);
  if (!version || version.version !== submission.version) throw new ApiError("The website upload record is incomplete.", "upload_incomplete", 409);

  const docFile = await downloadPrivateObject(version.document_path);
  if (docFile.bytes.byteLength !== Number(version.document_bytes)) {
    throw new ApiError("The website document upload is incomplete. Please try submitting again.", "upload_incomplete", 409);
  }
  const rawText = new TextDecoder().decode(docFile.bytes);
  let doc: any;
  try { doc = JSON.parse(rawText); } catch { throw new ApiError("The uploaded website document is not valid JSON.", "validation", 400); }
  if (!doc || doc.schema !== 1 || doc.id !== submission.pro_site_id || !Array.isArray(doc.pages) ||
      doc.pages.length !== Number(version.page_count)) {
    throw new ApiError("The uploaded website does not match the selected SquashberryPro website.", "validation", 400);
  }

  const manifest = Array.isArray(version.media) ? version.media : [];
  const referenced = referencedMedia(doc);
  const uploadedRefs = new Set(manifest.map((item: any) => item.ref));
  for (const ref of referenced) {
    if (!uploadedRefs.has(ref)) throw new ApiError("The website references an image or video that was not included in the upload.", "missing_media", 400);
  }
  if (referenced.size !== uploadedRefs.size) {
    throw new ApiError("The media upload list does not match the website document.", "validation", 400);
  }

  const docHash = await sha256(docFile.bytes);
  const verifiedMedia = [];
  for (const item of manifest) {
    const file = await downloadPrivateObject(item.path);
    if (file.bytes.byteLength !== Number(item.bytes)) throw new ApiError("A website image or video upload is incomplete.", "upload_incomplete", 409);
    if (file.type.split(";")[0].trim().toLowerCase() !== String(item.type).toLowerCase()) {
      throw new ApiError("A website media file has an unexpected file type.", "validation", 400);
    }
    verifiedMedia.push({ ...item, sha256: await sha256(file.bytes) });
  }

  await rest("website_hosting_versions?submission_id=eq." + enc(submission.id) + "&version=eq." + enc(version.version), {
    method: "PATCH", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ document_sha256: docHash, media: verifiedMedia })
  });
  const updated = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "submitted", submitted_at: isoNow(), updated_at: isoNow(), review_message: null })
  });
  await recordEvent(submission.id, link.seller_user_id, "seller", "submitted", "Website version " + submission.version + " submitted for review.");
  return { submission: dto(updated?.[0] || await submissionById(submission.id), await latestVersion(submission.id)) };
}

async function sellerSubmissionList(sellerId: string): Promise<any[]> {
  const rows = await rest("website_hosting_submissions?select=*&seller_id=eq." + enc(sellerId) + "&order=updated_at.desc&limit=100");
  const result = [];
  for (const row of rows || []) result.push(dto(row, await latestVersion(row.id)));
  return result;
}

async function sellerAction(auth: any, input: any, action: string): Promise<any> {
  const seller = await sellerProfile(auth.user.id);
  if (action === "seller_overview") {
    const [submissions, links] = await Promise.all([
      sellerSubmissionList(auth.user.id),
      rest("juladirect_store_connections?select=status,pro_user_id,link_expires_at&seller_user_id=eq." + enc(auth.user.id) + "&limit=1")
    ]);
    const link = links?.[0];
    const connection = !link || link.status !== "active" || !link.pro_user_id
      ? (link?.status === "pending" && link?.link_expires_at && new Date(link.link_expires_at).getTime() <= Date.now() ? "expired" : "not_connected")
      : "connected";
    const active = submissions.find((s: any) => !["withdrawn", "rejected"].includes(s.status)) || null;
    return {
      connection,
      seller: {
        business_name: seller.business_name || "JulaDirect seller",
        category: seller.business_category || null,
        location: seller.location || null,
        whatsapp: seller.whatsapp || seller.phone || null,
        verified: ["verified", "approved"].includes(String(seller.verification_status || "").toLowerCase())
      },
      submissions, active,
      builder_url: "https://squashberrypro.pages.dev/builder",
      terms_version: TERMS_VERSION
    };
  }

  if (action === "seller_check_subdomain") {
    const suppliedId = uuid(input?.submission_id);
    if (suppliedId) {
      const own = await submissionById(suppliedId);
      if (own.seller_id !== auth.user.id) throw new ApiError("This website submission could not be found.", "not_found", 404);
    }
    return await checkSubdomain(input?.subdomain, uuid(input?.submission_id) || null);
  }

  const submission = await submissionById(input?.submission_id);
  if (submission.seller_id !== auth.user.id) throw new ApiError("This website submission could not be found.", "not_found", 404);
  const version = await latestVersion(submission.id);

  if (action === "seller_get_submission") {
    const history = await eventsFor(submission.id);
    return {
      submission: dto(submission, version),
      history: history.map((event: any) => ({
        at: event.created_at, actor: event.actor_role === "seller" ? "Seller" : event.actor_role === "admin" ? "JulaDirect" : "System",
        action: event.action, message: event.message || ""
      }))
    };
  }

  if (action === "seller_update_submission") {
    if (!["draft", "changes_requested", "approved"].includes(submission.status)) {
      throw new ApiError("This website can no longer be edited from JulaDirect.", "invalid_state", 409);
    }
    const patch: any = { updated_at: isoNow() };
    if (input?.site_name !== undefined) {
      const name = safeString(input.site_name, 120);
      if (name.length < 2) throw new ApiError("Enter a website name between 2 and 120 characters.", "validation", 400);
      patch.site_name = name;
    }
    if (input?.description !== undefined) patch.description = safeString(input.description, 400) || null;
    if (input?.requested_subdomain !== undefined) {
      const sub = validSubdomain(input.requested_subdomain);
      if (!sub) throw new ApiError("Enter a valid website address.", "validation", 400);
      const available = await checkSubdomain(sub, submission.id);
      if (!available.available) throw new ApiError(available.reason, "subdomain_taken", 409);
      patch.requested_subdomain = sub;
    }
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch)
    });
    await recordEvent(submission.id, auth.user.id, "seller", "updated", "Website application details updated.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), version) };
  }

  if (action === "seller_submit") {
    if (!["draft", "changes_requested"].includes(submission.status)) throw new ApiError("This website cannot be submitted from its current status.", "invalid_state", 409);
    if (input?.terms_accepted !== true || safeString(input?.terms_version, 32) !== TERMS_VERSION) throw new ApiError("Accept the current JulaDirect hosting terms before submitting.", "terms_required", 400);
    if (!version?.document_sha256 || !Array.isArray(version.media)) throw new ApiError("The website files have not been uploaded and verified yet. Submit from SquashberryPro.", "upload_incomplete", 409);
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "submitted", terms_version: TERMS_VERSION, terms_accepted_at: isoNow(), submitted_at: isoNow(), updated_at: isoNow() })
    });
    await recordEvent(submission.id, auth.user.id, "seller", "submitted", "Website submitted for review.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), version) };
  }

  if (action === "seller_withdraw") {
    if (!["submitted", "under_review"].includes(submission.status)) throw new ApiError("Only a submitted website can be withdrawn.", "invalid_state", 409);
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "withdrawn", updated_at: isoNow() })
    });
    await recordEvent(submission.id, auth.user.id, "seller", "withdrawn", "Seller withdrew the website submission.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), version) };
  }

  if (action === "seller_confirm_setup") {
    if (submission.status !== "approved") throw new ApiError("Hosting setup can only be confirmed after approval.", "invalid_state", 409);
    if (input?.terms_accepted !== true || safeString(input?.terms_version, 32) !== TERMS_VERSION) throw new ApiError("Accept the current hosting terms before confirming setup.", "terms_required", 400);
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ setup_confirmed: true, terms_version: TERMS_VERSION, terms_accepted_at: isoNow(), updated_at: isoNow() })
    });
    await recordEvent(submission.id, auth.user.id, "seller", "setup_confirmed", "Seller confirmed the hosting setup and terms.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), version) };
  }

  if (action === "seller_request_removal") {
    if (submission.status !== "published") throw new ApiError("Only a published website can have a removal request.", "invalid_state", 409);
    const reason = safeString(input?.reason, 500);
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ removal_requested: true, updated_at: isoNow() })
    });
    await recordEvent(submission.id, auth.user.id, "seller", "removal_requested", reason || "Seller requested website removal.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), version) };
  }

  if (action === "seller_publish") {
    if (submission.status !== "approved" || submission.setup_confirmed !== true) throw new ApiError("A website must be approved and setup must be confirmed before publishing.", "invalid_state", 409);
    throw new ApiError("The domain-serving layer is not configured yet. The website has not been published or made public.", "delivery_unavailable", 503);
  }

  if (action === "seller_preview") {
    throw new ApiError("Secure website preview is not configured yet. The private website files remain unpublished.", "preview_unavailable", 503);
  }
  throw new ApiError("Unknown seller hosting action.", "validation", 400);
}

async function proAction(input: any, action: string): Promise<any> {
  if (action === "pro_hosting_create_submission") return await createProSubmission(input);

  if (action === "pro_hosting_finalize_submission") return await finalizeProSubmission(input);

  if (action === "pro_hosting_overview" || action === "pro_hosting_check_subdomain") {
    const ctx = await proContext(input);
    if (action === "pro_hosting_check_subdomain") {
      if (!ctx.link) throw new ApiError("Connect your JulaDirect seller account first.", "not_connected", 409);
      return await checkSubdomain(input?.subdomain);
    }
    if (!ctx.link) return { connection: "not_connected", seller: null, submission: null };
    const rows = await rest("website_hosting_submissions?select=*&seller_id=eq." + enc(ctx.link.seller_user_id) + "&pro_site_id=eq." + enc(ctx.project.id) + "&limit=1");
    const row = rows?.[0] || null;
    return {
      connection: "connected",
      seller: {
        business_name: ctx.seller.business_name || "JulaDirect seller",
        category: ctx.seller.business_category || null,
        location: ctx.seller.location || null,
        whatsapp: ctx.seller.whatsapp || ctx.seller.phone || null,
        verified: ["verified", "approved"].includes(String(ctx.seller.verification_status || "").toLowerCase())
      },
      submission: row ? dto(row, await latestVersion(row.id)) : null
    };
  }

  if (action === "pro_hosting_withdraw") {
    const pro = await authenticatedProUser(input);
    const submission = await submissionById(input?.submission_id);
    const link = await connectionForPro(pro.user.id);
    if (!link || link.seller_user_id !== submission.seller_id) throw new ApiError("This submission could not be found.", "not_found", 404);
    if (!["submitted", "under_review"].includes(submission.status)) throw new ApiError("Only a submitted website can be withdrawn.", "invalid_state", 409);
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "withdrawn", updated_at: isoNow() })
    });
    await recordEvent(submission.id, link.seller_user_id, "seller", "withdrawn", "Submission withdrawn from SquashberryPro.");
    return { submission: dto(rows?.[0] || await submissionById(submission.id), await latestVersion(submission.id)) };
  }

  throw new ApiError("Unknown SquashberryPro hosting action.", "validation", 400);
}

function extractText(value: any, out: string[] = []): string[] {
  if (typeof value === "string") {
    if (!value.startsWith("media:") && !/^https?:\/\//i.test(value)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((x) => extractText(x, out));
  else if (value && typeof value === "object") Object.values(value).forEach((x) => extractText(x, out));
  return out;
}

function eligibility(doc: any, seller: any): any {
  const source = extractText(doc).join(" ").toLowerCase();
  const category = String(seller.business_category || "").toLowerCase();
  if (!category || source.length < 20) return { level: "unknown", signals: [], notes: "There is not enough website text to compare with the seller profile." };
  const terms = category.split(/[^a-z0-9]+/).filter((w: string) => w.length >= 4);
  const matches = terms.filter((w: string) => source.includes(w));
  const signals = [
    { label: "Business category appears in website content", ok: matches.length > 0 },
    { label: "Business name appears in website content", ok: source.includes(String(seller.business_name || "").toLowerCase()) && Boolean(seller.business_name) },
    { label: "Seller profile is active", ok: seller.is_active !== false }
  ];
  if (matches.length === terms.length && terms.length) return { level: "match", signals, notes: "The website content contains the seller's business category." };
  if (matches.length) return { level: "partial", signals, notes: "Some, but not all, category terms appear in the website content. Review the site manually." };
  return { level: "unknown", signals, notes: "Automated matching could not establish the website's business category. Review the site manually." };
}

async function adminAction(auth: any, input: any, action: string): Promise<any> {
  await assertAdmin(auth);
  if (action === "admin_list") {
    const status = safeString(input?.status || "pending", 32);
    const search = safeString(input?.search, 100).toLowerCase();
    let rows = await rest("website_hosting_submissions?select=*&order=updated_at.desc&limit=500");
    if (status === "pending") rows = rows.filter((r: any) => ["submitted", "under_review"].includes(r.status));
    else if (status !== "all") rows = rows.filter((r: any) => r.status === status);
    const ids = [...new Set(rows.map((r: any) => r.seller_id))];
    let sellers: any[] = [];
    if (ids.length) sellers = await rest("seller_profiles?select=user_id,business_name,business_category,location,whatsapp,phone,verification_status,is_active&user_id=in.(" + ids.map(enc).join(",") + ")");
    const sellerMap = new Map(sellers.map((s: any) => [s.user_id, s]));
    const items = [];
    for (const row of rows) {
      const seller = sellerMap.get(row.seller_id) || {};
      if (search && !(String(row.site_name).toLowerCase().includes(search) || String(seller.business_name || "").toLowerCase().includes(search) || row.requested_subdomain.includes(search))) continue;
      items.push(dto(row, await latestVersion(row.id), {
        business_name: seller.business_name || "JulaDirect seller",
        category: seller.business_category || null,
        location: seller.location || null,
        whatsapp: seller.whatsapp || seller.phone || null,
        verified: ["verified", "approved"].includes(String(seller.verification_status || "").toLowerCase())
      }));
    }
    const allRows = await rest("website_hosting_submissions?select=status&limit=5000");
    const counts: any = { all: allRows.length, pending: 0 };
    for (const row of allRows) counts[row.status] = (counts[row.status] || 0) + 1;
    counts.pending = (counts.submitted || 0) + (counts.under_review || 0);
    return { items, counts };
  }

  const submission = await submissionById(input?.submission_id);
  const version = await latestVersion(submission.id);
  if (action === "admin_preview") {
    throw new ApiError("Secure website preview is not configured yet. The private website files remain unpublished.", "preview_unavailable", 503);
  }
  if (action === "admin_get") {
    const seller = await sellerProfileDto(submission.seller_id, true);
    let siteDoc: any = null;
    if (version?.document_path && version.document_sha256) {
      try {
        const file = await downloadPrivateObject(version.document_path);
        siteDoc = JSON.parse(new TextDecoder().decode(file.bytes));
      } catch { siteDoc = null; }
    }
    const site = {
      name: siteDoc?.name || submission.site_name,
      description: submission.description,
      page_titles: Array.isArray(siteDoc?.pages) ? siteDoc.pages.map((p: any) => safeString(p?.name, 80)).filter(Boolean).slice(0, 100) : [],
      detected_category: siteDoc?.type || null,
      keywords: siteDoc ? extractText(siteDoc).slice(0, 30) : [],
      page_count: version?.page_count || 0,
      media_count: Array.isArray(version?.media) ? version.media.length : 0
    };
    return {
      submission: dto(submission, version),
      seller,
      site,
      eligibility: eligibility(siteDoc, await sellerProfile(submission.seller_id)),
      history: (await eventsFor(submission.id)).map((event: any) => ({
        at: event.created_at, actor: event.actor_role === "seller" ? "Seller" : event.actor_role === "admin" ? "JulaDirect" : "System",
        action: event.action, message: event.message || ""
      }))
    };
  }

  if (action === "admin_review") {
    const decision = safeString(input?.decision, 32);
    if (!["request_changes", "approve", "reject", "suspend", "restore"].includes(decision)) throw new ApiError("Choose a valid review decision.", "validation", 400);
    if (submission.seller_id === auth.user.id) throw new ApiError("An administrator cannot review their own seller submission.", "forbidden", 403);
    const message = safeString(input?.message, 1000);
    const overrideReason = safeString(input?.override_reason, 1000);
    if (["request_changes", "reject", "suspend"].includes(decision) && message.length < 10) {
      throw new ApiError("Add a review message of at least 10 characters for this decision.", "validation", 400);
    }

    if (decision === "suspend" && submission.published_version != null) {
      throw new ApiError("The site-serving layer must be connected before a published site can be suspended. No status was changed.", "delivery_unavailable", 503);
    }
    if (decision === "restore") {
      throw new ApiError("The site-serving layer must be connected before a site can be restored. No status was changed.", "delivery_unavailable", 503);
    }
    if (decision === "approve") {
      const seller = await sellerProfile(submission.seller_id);
      let doc: any = null;
      if (version?.document_path && version.document_sha256) {
        const file = await downloadPrivateObject(version.document_path);
        doc = JSON.parse(new TextDecoder().decode(file.bytes));
      }
      const check = eligibility(doc, seller);
      if (check.level !== "match" && overrideReason.length < 10) {
        throw new ApiError("This website is not a clear category match. Add an override reason of at least 10 characters before approving.", "override_required", 400);
      }
    }
    const statusMap: any = { request_changes: "changes_requested", approve: "approved", reject: "rejected", suspend: "suspended" };
    const nextStatus = statusMap[decision];
    if (decision === "approve" && !["submitted", "under_review", "changes_requested"].includes(submission.status)) {
      throw new ApiError("This website cannot be approved from its current status.", "invalid_state", 409);
    }
    if (decision === "request_changes" && !["submitted", "under_review"].includes(submission.status)) {
      throw new ApiError("Changes can only be requested for a submitted website under review.", "invalid_state", 409);
    }
    if (decision === "reject" && !["submitted", "under_review", "changes_requested"].includes(submission.status)) {
      throw new ApiError("This website cannot be rejected from its current status.", "invalid_state", 409);
    }

    await audit(auth.user.id, "website_hosting_" + decision, submission.id, {
      from_status: submission.status, to_status: nextStatus,
      message: message || null, override_reason: overrideReason || null
    });
    const rows = await rest("website_hosting_submissions?id=eq." + enc(submission.id), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        status: nextStatus,
        review_message: message || (decision === "approve" ? null : submission.review_message),
        reviewed_at: isoNow(), reviewed_by: auth.user.id,
        can_resubmit: decision === "reject" ? input?.allow_resubmit !== false : submission.can_resubmit,
        updated_at: isoNow()
      })
    });
    await recordEvent(submission.id, auth.user.id, "admin", decision, message || overrideReason || null);
    return {
      submission: dto(rows?.[0] || await submissionById(submission.id), version),
      history: (await eventsFor(submission.id)).map((event: any) => ({
        at: event.created_at, actor: event.actor_role === "seller" ? "Seller" : event.actor_role === "admin" ? "JulaDirect" : "System",
        action: event.action, message: event.message || ""
      }))
    };
  }

  throw new ApiError("Unknown administrator hosting action.", "validation", 400);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed", code: "method_not_allowed" }, 405);
  try {
    const input = await req.json();
    const action = safeString(input?.action, 48);
    if (!action) throw new ApiError("Choose a hosting action.", "validation", 400);
    const authHeader = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    let result: any;

    if (action.startsWith("seller_")) {
      const auth = await authenticatedJulaUser(authHeader);
      result = await sellerAction(auth, input, action);
    } else if (action.startsWith("pro_hosting_")) {
      result = await proAction(input, action);
    } else if (action.startsWith("admin_")) {
      const auth = await authenticatedJulaUser(authHeader);
      result = await adminAction(auth, input, action);
    } else {
      throw new ApiError("Unknown website hosting action.", "validation", 400);
    }
    return json(result, 200);
  } catch (error) {
    const e = error as any;
    const status = e instanceof ApiError ? e.status :
      (/session is invalid|sign in/i.test(String(e?.message || "")) ? 401 : 500);
    const code = e instanceof ApiError ? e.code : "internal_error";
    const message = e instanceof ApiError ? e.message : "JulaDirect could not complete this hosting request.";
    return json({ error: message, code }, status);
  }
});
