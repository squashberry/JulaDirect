/* JulaDirect Ads: shared core (client, API, helpers). No framework. */
(function () {
  "use strict";
  /* The same files are served from the root of promote.juladirect.com and from /ads/ on juladirect.com. */
  var BASE = /^\/ads(\/|$)/.test(location.pathname) ? "/ads/" : "/";
  var CFG = window.JULADIRECT_CONFIG || {};
  var MARKET = "https://juladirect.com";
  var SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

  var ERR = {
    AUTH_REQUIRED: "Please sign in to continue.",
    FORBIDDEN: "You don't have access to that.",
    ADVERTISER_REQUIRED: "Finish setting up your advertiser profile first.",
    ADVERTISER_SUSPENDED: "Your advertiser account is suspended. Contact support@juladirect.com.",
    NOT_FOUND: "We couldn't find that campaign.",
    NOT_EDITABLE: "This campaign can't be edited in its current state.",
    INVALID_STATE: "That action isn't available for this campaign right now.",
    PLACEMENT_NOT_FOUND: "That placement isn't available.",
    CATEGORY_REQUIRED: "Choose the category your banner should appear in.",
    PRODUCT_REQUIRED: "This placement promotes a JulaDirect product. Choose one.",
    PRODUCT_NOT_FOUND: "We couldn't find that product.",
    NOT_YOUR_PRODUCT: "You can only promote products you sell.",
    PRODUCT_NOT_PROMOTABLE: "This product was rejected or suspended, so it can't be promoted.",
    EXTERNAL_NOT_ALLOWED: "This placement can only promote a JulaDirect product.",
    INVALID_DESTINATION: "Enter a full https:// link for where shoppers should land.",
    NAME_REQUIRED: "Give the campaign a name (at least 2 characters).",
    PRICE_NOT_AVAILABLE: "That duration has no active price right now. Pick another.",
    INVALID_START_DATE: "Pick a start date from tomorrow onwards.",
    INVALID_CREATIVE_URL: "That banner image isn't valid. Upload it again.",
    CREATIVE_REQUIRED: "Upload a banner image before continuing.",
    TERMS_REQUIRED: "Please accept the advertising terms.",
    SLOT_UNAVAILABLE: "Those dates are fully booked for this placement. Choose different dates.",
    PAYMENT_IN_PROGRESS: "A payment for this campaign is still in progress.",
    ALREADY_PAID: "This campaign is already paid.",
    PAUSED_BY_ADMIN: "JulaDirect paused this campaign. Contact support@juladirect.com to resume it.",
    NOT_ENABLED: "Online payment isn't switched on yet. Please try again soon."
  };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function friendly(error) {
    var m = String((error && (error.message || error.error_description)) || error || "");
    var k = Object.keys(ERR);
    for (var i = 0; i < k.length; i++) if (m.indexOf(k[i]) !== -1) return ERR[k[i]];
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "We couldn't reach JulaDirect. Check your connection and try again.";
    if (/function .* does not exist|schema cache|PGRST202/i.test(m)) return "Advertising isn't switched on for this account yet. Please try again soon.";
    return m && m.length < 160 ? m : "Something went wrong. Please try again.";
  }
  function codeOf(error) {
    var m = String((error && error.message) || error || ""), k = Object.keys(ERR);
    for (var i = 0; i < k.length; i++) if (m.indexOf(k[i]) !== -1) return k[i];
    return "";
  }

  /* ---------- formatting ---------- */
  function money(v) {
    var n = Number(v || 0);
    return "D " + n.toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function num(v) { return Number(v || 0).toLocaleString("en-GB"); }
  function pDate(d) { var p = String(d).slice(0, 10).split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function fmtDate(d, withYear) {
    if (!d) return "—";
    var o = { day: "numeric", month: "short", timeZone: "UTC" }; if (withYear !== false) o.year = "numeric";
    return pDate(d).toLocaleDateString("en-GB", o);
  }
  function fmtDateTime(d) {
    return d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function addDays(isoStr, n) { var d = pDate(isoStr); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function today() { return iso(new Date()); }

  var STATUS = {
    draft: ["Draft", "neutral"], pending_payment: ["Awaiting payment", "warn"], pending_review: ["In review", "info"],
    approved: ["Approved", "good"], scheduled: ["Scheduled", "info"], active: ["Active", "good"], paused: ["Paused", "warn"],
    rejected: ["Rejected", "bad"], expired: ["Ended", "neutral"], cancelled: ["Cancelled", "neutral"]
  };
  function pill(status) { var s = STATUS[status] || [status, "neutral"]; return '<span class="pill pill--' + s[1] + '">' + esc(s[0]) + "</span>"; }
  var PAY = { created: ["Not completed", "neutral"], pending: ["Pending", "warn"], succeeded: ["Paid", "good"], failed: ["Failed", "bad"],
    cancelled: ["Cancelled", "neutral"], refunded: ["Refunded", "info"], partially_refunded: ["Part refunded", "info"] };
  function payPill(s) { var x = PAY[s] || [s, "neutral"]; return '<span class="pill pill--' + x[1] + '">' + esc(x[0]) + "</span>"; }

  /* ---------- icons (SVG, no emoji) ---------- */
  var P = {
    home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10", list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
    plus: "M12 5v14M5 12h14", card: "M3 7h18v12H3zM3 11h18", book: "M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11",
    gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
    check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
    pause: "M8 5v14M16 5v14", play: "M7 4l13 8-13 8z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01", link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
    back: "M15 5l-7 7 7 7", out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9", shop: "M4 7h16l-1 4a3 3 0 01-6 0 3 3 0 01-6 0zM5 11v9h14v-9",
    clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2", warn: "M12 4l9 16H3zM12 10v4M12 17h.01", info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01",
    chart: "M4 20V10M10 20V4M16 20v-8M22 20H2", mail: "M3 6h18v12H3zM3 7l9 7 9-7", receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", print: "M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"
  };
  function icon(n, cls) {
    return '<svg class="ic ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' + (P[n] || P.info) + '"/></svg>';
  }

  /* ---------- toast + dialog ---------- */
  function toast(msg, tone) {
    var host = document.getElementById("toasts");
    if (!host) { host = document.createElement("div"); host.id = "toasts"; host.setAttribute("role", "status"); host.setAttribute("aria-live", "polite"); document.body.appendChild(host); }
    var t = document.createElement("div"); t.className = "toast toast--" + (tone || "info"); t.textContent = msg; host.appendChild(t);
    setTimeout(function () { t.classList.add("is-out"); setTimeout(function () { t.remove(); }, 250); }, 4200);
  }
  /* confirm({title, body(html), confirm, danger, run}) -> run() is awaited; the dialog stays open and shows the error if it throws */
  function confirmDialog(o) {
    return new Promise(function (resolve) {
      var prev = document.activeElement, wrap = document.createElement("div");
      wrap.className = "dlg-wrap";
      wrap.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">' + esc(o.title) + "</h2><div class=\"dlg__b\">" + (o.body || "") +
        '</div><p class="dlg__e" role="alert" hidden></p><div class="dlg__a"><button type="button" class="btn" data-x>' + esc(o.cancel || "Cancel") + '</button><button type="button" class="btn ' +
        (o.danger ? "btn--danger" : "btn--primary") + '" data-ok>' + esc(o.confirm || "Confirm") + "</button></div></div>";
      document.body.appendChild(wrap);
      var ok = wrap.querySelector("[data-ok]"), x = wrap.querySelector("[data-x]"), err = wrap.querySelector(".dlg__e");
      function close(v) { document.removeEventListener("keydown", key); wrap.remove(); if (prev && prev.focus) prev.focus(); resolve(v); }
      function key(e) {
        if (e.key === "Escape") return close(false);
        if (e.key !== "Tab") return;
        var f = wrap.querySelectorAll("button,input,select,textarea,a[href]"), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      document.addEventListener("keydown", key);
      x.onclick = function () { close(false); };
      wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) close(false); });
      ok.onclick = async function () {
        if (o.validate) { var bad = o.validate(wrap); if (bad) { err.textContent = bad; err.hidden = false; return; } }
        if (!o.run) return close(true);
        ok.disabled = true; x.disabled = true; var label = ok.textContent; ok.textContent = "Working…"; err.hidden = true;
        try { await o.run(wrap); close(true); } catch (e) { err.textContent = friendly(e); err.hidden = false; ok.disabled = false; x.disabled = false; ok.textContent = label; }
      };
      (o.focus ? wrap.querySelector(o.focus) : ok).focus();
    });
  }

  /* ---------- supabase ---------- */
  var clientP = null;
  function loadLib() {
    return new Promise(function (resolve, reject) {
      if (window.supabase && window.supabase.createClient) return resolve(window.supabase);
      var s = document.createElement("script"); s.src = SUPABASE_CDN; s.async = true;
      s.onload = function () { window.supabase && window.supabase.createClient ? resolve(window.supabase) : reject(new Error("Supabase library missing")); };
      s.onerror = function () { reject(new Error("Failed to fetch the sign-in library")); };
      document.head.appendChild(s);
    });
  }
  function client() {
    if (!clientP) clientP = loadLib().then(async function (lib) {
      for (var w = 0; !window.JDSessionStorage && w < 1000; w += 50) await new Promise(function (r) { setTimeout(r, 50); });
      var auth = { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true };
      if (window.JDSessionStorage) auth.storage = window.JDSessionStorage;
      return lib.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_PUBLISHABLE_KEY, { auth: auth });
    });
    return clientP;
  }
  async function session() { var c = await client(); var r = await c.auth.getSession(); return r.data && r.data.session; }
  async function rpc(name, args) {
    var c = await client(); var r = await c.rpc(name, args || {});
    if (r.error) { var e = new Error(r.error.message || "Request failed"); e.status = r.status; throw e; }
    return r.data;
  }
  async function from(table) { return (await client()).from(table); }

  /* only same-site destinations: a path on this site or https://*.juladirect.com */
  function safeNext(u, fallback) {
    try {
      if (!u) return fallback;
      if (/^\/(?!\/)/.test(u)) return u;
      var x = new URL(u);
      if (x.protocol === "https:" && (x.hostname === "juladirect.com" || /\.juladirect\.com$/.test(x.hostname))) return x.href;
    } catch (e) { /* fall through */ }
    return fallback;
  }
  async function requireAuth() {
    var s = await session();
    if (!s) { location.replace(BASE + "login.html?next=" + encodeURIComponent(location.pathname + location.search + location.hash)); return null; }
    return s;
  }
  async function signOut() { var c = await client(); await c.auth.signOut(); location.href = BASE; }

  async function uploadCreative(file, placement, device, onProgress) {
    var s = await session(); if (!s) throw new Error("AUTH_REQUIRED");
    var fd = new FormData(); fd.append("file", file); fd.append("placement", placement); fd.append("device", device || "default");
    return await new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest(); x.open("POST", "/api/ads-media/upload");
      x.setRequestHeader("Authorization", "Bearer " + s.access_token); x.setRequestHeader("apikey", CFG.SUPABASE_PUBLISHABLE_KEY);
      if (x.upload && onProgress) x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () {
        var body = {}; try { body = JSON.parse(x.responseText); } catch (e) { /* ignore */ }
        if (x.status >= 200 && x.status < 300 && body.url) resolve(body); else reject(new Error(body.error || "The banner could not be uploaded."));
      };
      x.onerror = function () { reject(new Error("We couldn't reach JulaDirect. Check your connection and try again.")); };
      x.send(fd);
    });
  }
  async function startCheckout(campaignId) {
    var s = await session(); if (!s) throw new Error("AUTH_REQUIRED");
    var key = "ads-" + campaignId + "-" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
    var res = await fetch(CFG.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/juladirect-ads-checkout", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + s.access_token, apikey: CFG.SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ campaign_id: campaignId, idempotency_key: key })
    });
    var body = {}; try { body = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || !body.payment_url) {
      var e = new Error(body.code && ERR[body.code] ? body.code : (res.status === 404 ? "Online payment isn't switched on yet. Please try again soon." : body.error || "Payment could not be started."));
      throw e;
    }
    if (!/^https:\/\/([a-z0-9-]+\.)*modempay\.com\//i.test(body.payment_url)) throw new Error("The payment page address was not valid. Nothing was charged.");
    return body.payment_url;
  }

  window.Ads = { CFG: CFG, MARKET: MARKET, esc: esc, friendly: friendly, codeOf: codeOf, money: money, num: num, fmtDate: fmtDate, fmtDateTime: fmtDateTime,
    iso: iso, addDays: addDays, today: today, pDate: pDate, pill: pill, payPill: payPill, STATUS: STATUS, icon: icon, toast: toast, confirm: confirmDialog,
    base: BASE, client: client, session: session, rpc: rpc, from: from, safeNext: safeNext, requireAuth: requireAuth, signOut: signOut, uploadCreative: uploadCreative, startCheckout: startCheckout };
})();
