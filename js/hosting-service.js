/* JulaDirect website hosting: ONE frontend service layer for the Seller Center and the Admin Console.
   Every operation is a POST to the Supabase edge function `juladirect-hosting` (to be built by the platform owner).
   The full contract (inputs, outputs, error cases) is in docs/website-hosting-contracts.md.

   Rules this file keeps:
   - It never invents a result. If the function is missing or unreachable every call rejects with code "unavailable",
     and the screens show a real "not available yet" state.
   - The signed-in JulaDirect session token is the ONLY identity sent. No seller id, no Pro user id, no role.
     The server decides who the caller is and whether they may do the thing.
   - Statuses on screen are whatever the server last returned. The UI never moves a submission to a new status itself.
   - Demo data exists ONLY on localhost with ?hosting_demo=1, is labelled on screen and never leaves the browser. */
(function () {
  "use strict";
  var FN = "https://iwxcepbwmnnkxocskopx.supabase.co/functions/v1/juladirect-hosting";
  var STORE_BRIDGE = "https://iwxcepbwmnnkxocskopx.supabase.co/functions/v1/juladirect-store-bridge";
  var PUBLIC_KEY = "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z";
  var BUILDER = "https://squashberrypro.pages.dev";
  var DOMAIN = "juladirect.com";
  var DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]hosting_demo=1\b/.test(location.search);

  var STATUS = {
    draft:             { label: "Draft",             tone: "muted", text: "Your application is saved but has not been sent to JulaDirect." },
    submitted:         { label: "Submitted",         tone: "info",  text: "JulaDirect has your website and will review it. Nothing is public yet." },
    under_review:      { label: "Under review",      tone: "info",  text: "A JulaDirect reviewer is checking your website against your seller profile." },
    changes_requested: { label: "Changes requested", tone: "warn",  text: "JulaDirect asked for changes. Edit your website in SquashberryPro, then submit it again." },
    approved:          { label: "Approved",          tone: "good",  text: "JulaDirect approved your website. Confirm your hosting setup to publish it." },
    published:         { label: "Published",         tone: "good",  text: "Your website is live on its JulaDirect address." },
    rejected:          { label: "Rejected",          tone: "bad",   text: "JulaDirect could not host this website. Your original website in SquashberryPro is untouched." },
    suspended:         { label: "Suspended",         tone: "bad",   text: "JulaDirect paused this hosted website. Your original website in SquashberryPro is untouched." },
    withdrawn:         { label: "Withdrawn",         tone: "muted", text: "You withdrew this application. You can submit again from SquashberryPro." }
  };
  var ORDER = ["submitted", "under_review", "approved", "published"];

  function err(message, code, status) { var e = new Error(message); e.code = code || "error"; e.status = status || 0; return e; }
  function unavailable(msg) { return err(msg || "Website hosting is not available yet. Nothing has been changed.", "unavailable", 404); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtDate(iso) { if (!iso) return ""; var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); }
  function ago(iso) { var t = new Date(iso).getTime(); if (!t) return ""; var s = Math.round((Date.now() - t) / 1000); if (s < 60) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " h ago"; if (s < 604800) return Math.round(s / 86400) + " d ago"; return fmtDate(iso); }
  function validHost(h) { return typeof h === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*\.juladirect\.com$/.test(h) ? h : null; }
  function address(sub) { return sub + "." + DOMAIN; }
  function cleanSub(v) { return String(v || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+/, "").slice(0, 40); }
  function subOk(s) { return s.length >= 3 && s.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s); }
  /* A preview address is only used if it is https and on a different origin than this site (so untrusted website code can never touch the admin or seller session). */
  function safePreview(u) { try { var x = new URL(u); return x.protocol === "https:" && x.origin !== location.origin ? x.href : null; } catch (e) { return null; } }
  function builderUrl(siteId) { return BUILDER + "/builder" + (siteId ? "/site/" + encodeURIComponent(siteId) : ""); }

  async function token() {
    var auth = window.GamBasketAuth; if (!auth) throw err("Your JulaDirect session could not be loaded. Refresh this page.", "unauthenticated", 401);
    await auth.ready(); var s = await auth.getSession();
    if (!s || !s.access_token) throw err("Please sign in again.", "unauthenticated", 401);
    return s.access_token;
  }
  async function post(url, action, body, tok) {
    var res;
    try { res = await fetch(url, { method: "POST", headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ action: action }, body || {})) }); }
    catch (e) { throw err("We could not reach JulaDirect. Check your connection and try again.", "network"); }
    if (res.status === 404 || res.status === 502 || res.status === 503) throw unavailable();
    var data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw err((data && data.error) || "JulaDirect could not complete this request.", (data && data.code) || "error", res.status);
    if (!data || typeof data !== "object") throw err("JulaDirect returned an invalid response. Please try again.", "bad_response");
    return data;
  }
  async function call(action, body) { if (DEMO) return Demo.call(action, body || {}); return post(FN, action, body, await token()); }

  /* ---------- seller operations ---------- */
  var seller = {
    /* existing store-bridge: is a SquashberryPro account linked? (unchanged, also lists store-checkout sites) */
    connection: async function () { if (DEMO) return Demo.connection(); return post(STORE_BRIDGE, "seller_status", {}, await token()); },
    startLink: async function (returnTo) { if (DEMO) throw err("Linking is disabled in demo mode.", "demo"); return post(STORE_BRIDGE, "start_link", { return_to: returnTo }, await token()); },
    overview: function () { return call("seller_overview"); },
    get: function (id) { return call("seller_get_submission", { submission_id: id }); },
    checkSubdomain: function (sub, id) { return call("seller_check_subdomain", { subdomain: sub, submission_id: id || null }); },
    update: function (id, patch) { return call("seller_update_submission", Object.assign({ submission_id: id }, patch)); },
    withdraw: function (id) { return call("seller_withdraw", { submission_id: id }); },
    submit: function (id, termsVersion) { return call("seller_submit", { submission_id: id, terms_version: termsVersion, terms_accepted: true }); },
    confirmSetup: function (id, termsVersion) { return call("seller_confirm_setup", { submission_id: id, terms_version: termsVersion, terms_accepted: true }); },
    publish: function (id) { return call("seller_publish", { submission_id: id }); },
    requestRemoval: function (id, reason) { return call("seller_request_removal", { submission_id: id, reason: reason || "" }); },
    preview: function (id) { return call("seller_preview", { submission_id: id }); }
  };
  /* ---------- administrator operations (server checks the admin role on every call) ---------- */
  var admin = {
    list: function (q) { return call("admin_list", q || {}); },
    get: function (id) { return call("admin_get", { submission_id: id }); },
    preview: function (id) { return call("admin_preview", { submission_id: id }); },
    review: function (id, decision, fields) { return call("admin_review", Object.assign({ submission_id: id, decision: decision }, fields || {})); }
  };

  /* ---------- demo fixtures: localhost + ?hosting_demo=1 only ---------- */
  var Demo = (function () {
    if (!DEMO) return {};
    var now = Date.now(), iso = function (d) { return new Date(now - d * 3600e3).toISOString(); };
    var q = new URLSearchParams(location.search), mode = q.get("demo_status") || "under_review";
    var profile = { business_name: "Fashion House Gambia", category: "Fashion & clothing", location: "Serrekunda, Gambia", whatsapp: "+220 700 0000", verified: true, joined_at: iso(24 * 160), products: 38, orders: 124, plan: "Business", owner: "Awa Jallow" };
    var subs = [
      { id: "s1", site_id: "site-1", site_name: "Fashion House", requested_subdomain: "fashionhouse", status: mode, version: 2, submitted_at: iso(30), reviewed_at: mode === "submitted" ? null : iso(6), review_message: mode === "changes_requested" ? "Please add your shop address to the Contact page and replace the placeholder text on the About page." : mode === "rejected" ? "This website does not describe the business on your seller profile." : null, can_resubmit: true, live_domain: mode === "published" ? "fashionhouse.juladirect.com" : null, published_version: mode === "published" ? 2 : null, published_at: mode === "published" ? iso(5) : null, description: "Ready-to-wear fashion and tailoring in Serrekunda.", page_count: 5, preview_available: true, seller: profile, updated_at: iso(6) },
      { id: "s2", site_id: "site-2", site_name: "Sunrise Decor Studio", requested_subdomain: "sunrise-decor", status: "submitted", version: 1, submitted_at: iso(3), reviewed_at: null, review_message: null, can_resubmit: true, live_domain: null, published_version: null, published_at: null, description: "Home decor, curtains and cushions.", page_count: 4, preview_available: true, seller: Object.assign({}, profile, { business_name: "Sunrise Home Decor", category: "Home & living", owner: "Lamin Ceesay", products: 12, orders: 9 }), updated_at: iso(3) },
      { id: "s3", site_id: "site-3", site_name: "Bright Future Academy", requested_subdomain: "brightfuture", status: "under_review", version: 1, submitted_at: iso(20), reviewed_at: null, review_message: null, can_resubmit: true, live_domain: null, published_version: null, published_at: null, description: "A primary school website.", page_count: 6, preview_available: true, seller: Object.assign({}, profile, { business_name: "Sunrise Home Decor", category: "Home & living", owner: "Lamin Ceesay", products: 12, orders: 9 }), updated_at: iso(20) },
      { id: "s4", site_id: "site-4", site_name: "Gambia Fresh Market", requested_subdomain: "gambiafresh", status: "published", version: 3, submitted_at: iso(24 * 9), reviewed_at: iso(24 * 8), review_message: null, can_resubmit: true, live_domain: "gambiafresh.juladirect.com", published_version: 3, published_at: iso(24 * 7), description: "Fresh produce delivery.", page_count: 3, preview_available: true, seller: Object.assign({}, profile, { business_name: "Gambia Fresh Market", category: "Groceries", owner: "Binta Sowe", products: 96, orders: 540 }), updated_at: iso(24 * 7) }
    ];
    var hist = function (s) { return [{ at: s.submitted_at, actor: "Seller", action: "submitted", message: "Version " + s.version + " submitted from SquashberryPro." }].concat(s.reviewed_at ? [{ at: s.reviewed_at, actor: "Reviewer", action: s.status, message: s.review_message || "" }] : []); };
    var wait = function (v) { return new Promise(function (ok) { setTimeout(function () { ok(v); }, 350); }); };
    var find = function (id) { return subs.filter(function (s) { return s.id === id; })[0]; };
    return {
      connection: function () { return wait({ connected: true, seller_name: profile.business_name, published_sites: [] }); },
      call: function (action, b) {
        if (action === "seller_overview") return wait({ connection: "connected", seller: profile, submissions: [subs[0]], active: subs[0], builder_url: builderUrl("site-1"), terms_version: "2026-12" });
        if (action === "seller_get_submission") return wait({ submission: find(b.submission_id), history: hist(find(b.submission_id)) });
        if (action === "seller_check_subdomain") return wait(/^(admin|www|shop)$/.test(b.subdomain) ? { available: false, reason: "That address is reserved.", suggestion: b.subdomain + "-gm" } : { available: true });
        if (action === "seller_update_submission") { var s = find(b.submission_id); Object.assign(s, { site_name: b.site_name || s.site_name, requested_subdomain: b.requested_subdomain || s.requested_subdomain, description: b.description == null ? s.description : b.description }); return wait({ submission: s }); }
        if (action === "seller_preview" || action === "admin_preview") return wait({ preview_url: null, expires_at: null });
        if (action === "admin_list") { var st = b.status; var items = subs.filter(function (s) { return !st || st === "all" || (st === "pending" ? s.status === "submitted" || s.status === "under_review" : s.status === st); }); var counts = { all: subs.length, pending: 0 }; subs.forEach(function (s) { counts[s.status] = (counts[s.status] || 0) + 1; if (s.status === "submitted" || s.status === "under_review") counts.pending++; }); return wait({ items: items, counts: counts }); }
        if (action === "admin_get") {
          var x = find(b.submission_id), mismatch = x.seller.category !== "Fashion & clothing" && x.id === "s3";
          return wait({ submission: x, seller: x.seller, site: { name: x.site_name, description: x.description, page_titles: ["Home", "Shop", "About", "Contact"].slice(0, Math.min(4, x.page_count)), detected_category: mismatch ? "Education" : x.seller.category, keywords: mismatch ? ["school", "classes", "admissions"] : ["clothing", "fashion", "tailoring"], page_count: x.page_count, media_count: 14 },
            eligibility: { level: mismatch ? "mismatch" : "match", signals: [{ label: "Website category matches the seller's category", ok: !mismatch }, { label: "Business name appears on the website", ok: !mismatch }, { label: "Location appears on the website", ok: true }, { label: "Seller has approved products on JulaDirect", ok: true }], notes: mismatch ? "The website looks like a school. The seller sells home decor." : "" },
            history: hist(x) });
        }
        if (action === "admin_review") { var t = find(b.submission_id), map = { request_changes: "changes_requested", approve: "approved", reject: "rejected", suspend: "suspended", restore: "published" }; t.status = map[b.decision] || t.status; t.review_message = b.message || null; t.reviewed_at = new Date().toISOString(); return wait({ submission: t, history: hist(t) }); }
        return Promise.reject(unavailable("This action is not part of the demo."));
      }
    };
  })();

  window.JDHosting = { DEMO: DEMO, STATUS: STATUS, ORDER: ORDER, DOMAIN: DOMAIN, TERMS_VERSION: "2026-12", seller: seller, admin: admin, esc: esc, fmtDate: fmtDate, ago: ago, validHost: validHost, address: address, cleanSub: cleanSub, subOk: subOk, safePreview: safePreview, builderUrl: builderUrl, BUILDER: BUILDER, err: err };
})();
