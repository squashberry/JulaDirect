/* =========================================================
   JulaDirect Ads: marketplace delivery.

   - Banners (homepage, category) and sponsored product cards. Ads are always labelled "Sponsored".
   - Everything comes from the public delivery function ads_get_ads. It only returns campaigns that are
     paid AND approved AND inside their dates AND (for products) approved and in stock.
   - If anything fails, or no ad is eligible, the slot stays empty and the page is unchanged.
   - An impression is counted only after the ad has been at least half visible for one second.
     A click is counted when the ad is tapped. The server removes repeats and obvious bots.
   ========================================================= */
(function () {
  "use strict";
  const JD = window.JD || (window.JD = {});
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cfg = () => window.JULADIRECT_CONFIG || window.GAMBASKET_CONFIG || {};
  const reduceMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function visitor() {
    try {
      let v = localStorage.getItem("jd_ad_vid");
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(v || "")) {
        const a = new Uint8Array(18); (crypto || window.msCrypto).getRandomValues(a);
        v = Array.from(a, b => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
        localStorage.setItem("jd_ad_vid", v);
      }
      return v;
    } catch (e) { return memory || (memory = "m" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36)); }
  }
  let memory = "";

  async function call(name, args, keepalive) {
    const c = cfg(); if (!c.SUPABASE_URL) throw new Error("not configured");
    const res = await fetch(c.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/" + name, {
      method: "POST", keepalive: !!keepalive,
      headers: { "Content-Type": "application/json", apikey: c.SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + c.SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify(args)
    });
    if (!res.ok) throw new Error("ads " + res.status);
    return res.json();
  }
  async function fetchAds(placement, scope, limit, exclude) {
    try {
      const r = await call("ads_get_ads", { p_placement: placement, p_scope: scope || "", p_limit: limit || 1, p_exclude: exclude || [] });
      return Array.isArray(r) ? r.filter(a => a && /^[0-9a-f-]{36}$/i.test(a.campaign_id)) : [];
    } catch (e) { return []; }
  }
  const sent = new Set();
  function track(id, kind, placement) {
    const key = id + ":" + kind; if (kind === "impression" && sent.has(key)) return; sent.add(key);
    call("ads_track", { p_campaign: id, p_kind: kind, p_visitor: visitor(), p_placement: placement }, true).catch(() => {});
  }

  /* Count an impression once an element has been >=50% visible for 1 second. */
  function watch(el, onSeen) {
    if (!("IntersectionObserver" in window)) return () => {};
    let timer = null, done = false;
    const io = new IntersectionObserver(es => {
      es.forEach(e => {
        if (e.isIntersecting && e.intersectionRatio >= 0.5 && !done && document.visibilityState === "visible") {
          timer = setTimeout(() => { done = true; io.disconnect(); onSeen(); }, 1000);
        } else if (timer) { clearTimeout(timer); timer = null; }
      });
    }, { threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => { if (timer) clearTimeout(timer); io.disconnect(); };
  }

  const safeHref = h => { try { const u = new URL(h, location.href); return u.protocol === "https:" ? u.href : ""; } catch (e) { return ""; } };
  const internal = h => { try { const u = new URL(h); return u.hostname === "juladirect.com" || /\.juladirect\.com$/.test(u.hostname) || u.hostname === location.hostname; } catch (e) { return false; } };
  const safeImg = u => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : ""; } catch (e) { return ""; } };

  /* ---------- banners ---------- */
  const stops = new WeakMap();
  async function banner(host, opts) {
    if (!host) return;
    const old = stops.get(host); if (old) old();
    host.innerHTML = ""; host.hidden = true;
    const placement = opts.placement, scope = opts.scope || "";
    const ads = (await fetchAds(placement, scope, opts.max || 5)).filter(a => safeImg(a.image_desktop) && safeHref(a.href));
    if (!ads.length || host.dataset.adTok !== opts.tok) return;
    const slides = ads.map((a, i) => {
      const href = safeHref(a.href), ext = !internal(href), d = safeImg(a.image_desktop), m = safeImg(a.image_mobile) || d;
      return '<a class="jda-slide' + (i ? "" : " is-on") + '" href="' + esc(href) + '" rel="sponsored nofollow noopener"' + (ext ? ' target="_blank"' : "") + ' data-cid="' + esc(a.campaign_id) + '"' + (i ? ' aria-hidden="true" tabindex="-1"' : "") +
        '><picture><source media="(max-width: 700px)" srcset="' + esc(m) + '"><img src="' + esc(d) + '" alt="' + esc(a.alt || a.headline || a.title || "Sponsored banner") + '" ' + (i ? 'loading="lazy"' : "") + ' decoding="async"></picture></a>';
    }).join("");
    const many = ads.length > 1;
    host.innerHTML = '<aside class="jda-banner" aria-roledescription="carousel" aria-label="Sponsored"><div class="jda-track">' + slides + '</div><span class="jda-tag">Sponsored</span>' +
      (many ? '<div class="jda-ctl"><button type="button" class="jda-nav" data-d="-1" aria-label="Previous banner"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" class="jda-nav" data-d="1" aria-label="Next banner"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div><div class="jda-dots">' + ads.map((_, i) => '<i class="' + (i ? "" : "is-on") + '"></i>').join("") + "</div>" : "") + "</aside>";
    host.hidden = false;
    const root = host.firstElementChild, nodes = [...root.querySelectorAll(".jda-slide")], dots = [...root.querySelectorAll(".jda-dots i")];
    let cur = 0, timer = null, stopWatch = () => {};
    const arm = () => { stopWatch(); const n = nodes[cur]; stopWatch = watch(n, () => track(n.dataset.cid, "impression", placement)); };
    function show(i) {
      cur = (i + nodes.length) % nodes.length;
      nodes.forEach((n, k) => { n.classList.toggle("is-on", k === cur); if (k === cur) { n.removeAttribute("aria-hidden"); n.tabIndex = 0; } else { n.setAttribute("aria-hidden", "true"); n.tabIndex = -1; } });
      dots.forEach((d, k) => d.classList.toggle("is-on", k === cur)); arm();
    }
    const play = () => { if (many && !reduceMotion() && !timer) timer = setInterval(() => show(cur + 1), 6000); };
    const pause = () => { clearInterval(timer); timer = null; };
    root.addEventListener("mouseenter", pause); root.addEventListener("mouseleave", play); root.addEventListener("focusin", pause); root.addEventListener("focusout", play);
    root.addEventListener("click", e => {
      const b = e.target.closest(".jda-nav"); if (b) { show(cur + Number(b.dataset.d)); return; }
      const a = e.target.closest(".jda-slide"); if (a) track(a.dataset.cid, "click", placement);
    });
    arm(); play();
    stops.set(host, () => { pause(); stopWatch(); });
  }
  JD.ads = JD.ads || {};
  JD.ads.slot = function (host, opts) { if (!host) return; host.dataset.adTok = String(Math.random()); return banner(host, Object.assign({}, opts, { tok: host.dataset.adTok })).catch(() => { host.hidden = true; }); };
  JD.ads.clear = function (host) { if (!host) return; host.dataset.adTok = ""; const s = stops.get(host); if (s) s(); host.innerHTML = ""; host.hidden = true; };

  /* ---------- sponsored product cards ---------- */
  JD.ads.sponsor = async function (grid, opts) {
    opts = opts || {};
    if (!grid || typeof JD.productCard !== "function" || !JD.data || !JD.data.byIds) return;
    const signature = () => grid.children.length + ":" + (grid.firstElementChild ? grid.firstElementChild.textContent.length : 0);
    const before = signature(); if (!grid.querySelector(".jd-pcard")) return;
    const present = new Set([...grid.querySelectorAll('a.jd-pcard__title')].map(a => { try { return new URL(a.href, location.href).searchParams.get("id"); } catch (e) { return ""; } }));
    const ads = (await fetchAds("sponsored_product", "", opts.max || 4, [])).filter(a => /^[0-9a-f-]{36}$/i.test(a.product_id || "") && !present.has(a.product_id));
    if (!ads.length) return;
    let rows = []; try { rows = await JD.data.byIds(ads.map(a => a.product_id)); } catch (e) { return; }
    if (signature() !== before) return; /* the grid was re-rendered while we waited */
    const byId = new Map(rows.map(r => [r.id, r]));
    const first = opts.first == null ? 2 : opts.first, every = opts.every || 6;
    let placed = 0;
    ads.forEach(a => {
      const row = byId.get(a.product_id); if (!row) return;
      const t = document.createElement("template"); t.innerHTML = JD.productCard(row).trim();
      const card = t.content.firstElementChild; if (!card) return;
      card.classList.add("jda-sp"); card.dataset.cid = a.campaign_id;
      card.insertAdjacentHTML("afterbegin", '<span class="jda-spbadge">Sponsored</span>');
      const kids = grid.querySelectorAll(":scope > .jd-pcard:not(.jda-sp)");
      const at = Math.min(first + placed * every, kids.length);
      grid.insertBefore(card, kids[at] || null); placed++;
      watch(card, () => track(a.campaign_id, "impression", "sponsored_product"));
      card.addEventListener("click", e => { if (!e.target.closest("[data-wish],[data-compare],[data-add]")) track(a.campaign_id, "click", "sponsored_product"); }, true);
    });
    if (placed) { try { JD.syncWishlist && JD.syncWishlist(grid); JD.syncCompare && JD.syncCompare(); } catch (e) { /* ignore */ } }
  };
})();
