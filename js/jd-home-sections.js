/* JulaDirect homepage sections. Renders every section in js/jd-home-registry.js, merged with the
   optional `home_sections` table (admin switches, order, curated products, dates). Sections load
   lazily as they near the screen and hide themselves when they have nothing to show. */
(function () {
  "use strict";
  const JD = window.JD, reg = window.JD_HOME_SECTIONS;
  if (!JD || !reg) return;
  const host = document.getElementById("hm-dyn");
  if (!host) return;
  const esc = JD.esc, reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const safeHref = u => { const v = String(u || "").trim(); return /^https:\/\/[^\s"<>]+$/.test(v) || /^[A-Za-z0-9_.\/?=&#%+,-]+$/.test(v) ? v : "explore.html"; };
  const own = u => (typeof u === "string" && u.trim()) ? JD.safeUrl(u) : "";
  const ICO = n => JD.icon(n, 26);
  let timers = [];

  /* ---- config: registry defaults + admin overrides ---- */
  async function loadConfig() {
    let rows = Array.isArray(window.JD_HOME_CONFIG) ? window.JD_HOME_CONFIG : [];
    if (!rows.length) {
      try { const c = await JD.client(); if (c) { const { data, error } = await c.from("home_sections").select("*"); if (!error && Array.isArray(data)) rows = data; } } catch (e) { /* table may not exist yet */ }
    }
    const byId = new Map(rows.map(r => [r.id, r])), now = Date.now(), out = [];
    reg.forEach(d => {
      const r = byId.get(d.id) || {}; byId.delete(d.id);
      const s = Object.assign({}, d);
      if (typeof r.enabled === "boolean") s.enabled = r.enabled;
      if (Number.isFinite(Number(r.sort)) && r.sort !== null) s.sort = Number(r.sort);
      if (r.title) s.title = r.title; if (r.subtitle != null && r.subtitle !== "") s.sub = r.subtitle; if (r.link) s.link = r.link;
      if (Array.isArray(r.product_ids) && r.product_ids.length && r.mode !== "auto") s.ids = r.product_ids;
      if (Array.isArray(r.items) && r.items.length) s.items = r.items;
      s.startsAt = r.starts_at ? Date.parse(r.starts_at) : 0; s.endsAt = r.ends_at ? Date.parse(r.ends_at) : 0;
      if (s.startsAt && s.startsAt > now) s.enabled = false; if (s.endsAt && s.endsAt < now) s.enabled = false;
      out.push(s);
    });
    // extra rows an admin created from scratch (rails only)
    byId.forEach(r => { if (r.enabled && Array.isArray(r.product_ids) && r.product_ids.length) out.push({ id: r.id, kind: "rail", group: "lower", sort: Number(r.sort) || 500, enabled: true, title: r.title || "Picked for you", sub: r.subtitle || "", ids: r.product_ids, link: r.link || "", f: {} }); });
    return out.filter(s => s.enabled).sort((a, b) => a.sort - b.sort);
  }

  /* ---- data ---- */
  const uniq = rows => { const seen = new Set(); return rows.filter(r => r && !seen.has(r.id) && seen.add(r.id)); };
  async function productsFor(s) {
    if (s.ids) return (await JD.data.byIds(s.ids)).slice(0, 12);
    const f = s.f || {};
    if (s.special === "recommended") {
      const ids = (JD.recent && JD.recent.ids && JD.recent.ids()) || [];
      try { const r = await JD.data.recommendations({ recentIds: ids, recentQueries: [], excludeIds: [] }); if (r && r.rows && r.rows.length >= 3) return r.rows.slice(0, 12); } catch (e) { }
      return (await JD.data.list("popular", 12));
    }
    if (s.special === "sold") return (await JD.data.list("popular", 12)).filter(p => Number(p.sales_count || 0) > 0);
    if (s.special === "faves") { const r = await JD.data.search({ sort: "popular", stock: true, page: 2 }); return r.rows.length >= 4 ? r.rows.slice(0, 12) : (await JD.data.search({ sort: "popular", stock: true, page: 1 })).rows.slice(0, 12); }
    const base = Object.assign({}, f, { page: 1 }); delete base.terms;
    const jobs = [];
    if (Array.isArray(f.terms)) f.terms.forEach(t => jobs.push(Object.assign({}, base, { q: t })));
    else if (Array.isArray(f.condition)) f.condition.forEach(c => jobs.push(Object.assign({}, base, { condition: c })));
    else jobs.push(base);
    const res = await Promise.all(jobs.map(j => JD.data.search(j).then(r => r.rows).catch(() => [])));
    const merged = uniq([].concat.apply([], res));
    if (res.length > 1) merged.sort((a, b) => Number(b.sales_count || 0) - Number(a.sales_count || 0) || String(b.created_at).localeCompare(String(a.created_at)));
    return merged.slice(0, 12);
  }

  /* ---- markup ---- */
  const head = (s, extra) => '<div class="hm-head hx-head"><div><h2>' + esc(s.title) + (s.badge ? ' <span class="hx-badge">' + esc(s.badge) + "</span>" : "") + "</h2>" + (s.sub ? "<p>" + esc(s.sub) + "</p>" : "") + "</div>" + (extra || "") +
    (s.link ? '<a class="jd-link" href="' + esc(safeHref(s.link)) + '">See all <span class="hm-arrow"></span></a>' : "") + "</div>";
  const arrows = id => '<div class="hm-railbtns hx-arrows"><button type="button" data-hx-prev="' + esc(id) + '" aria-label="Scroll left"></button><button type="button" data-hx-next="' + esc(id) + '" aria-label="Scroll right"></button></div>';
  function shell(s) {
    const sec = document.createElement("section"); sec.className = "hm-sec hx hx--" + s.kind; sec.dataset.hx = s.id; sec.hidden = false; sec.setAttribute("aria-label", s.title);
    if (s.kind === "rail" || s.kind === "flash") sec.innerHTML = head(s, "") + '<div class="hx-rail jd-skelrow" tabindex="0" aria-label="' + esc(s.title) + '">' + JD.skeletonCards(5) + "</div>";
    else if (s.kind === "tiles") sec.innerHTML = head(s) + '<div class="hx-tiles">' + Array.from({ length: 12 }, () => '<div class="jd-skel" style="aspect-ratio:1;border-radius:20px"></div>').join("") + "</div>";
    else if (s.kind === "brands") sec.innerHTML = head(s) + '<div class="hx-brands" id="hxb-' + esc(s.id) + '"></div>';
    else sec.innerHTML = head(s) + '<div class="hx-stores"></div>';
    return sec;
  }
  function paintRail(sec, s, rows) {
    const r = sec.querySelector(".hx-rail"); r.classList.remove("jd-skelrow");
    r.innerHTML = rows.map(JD.productCard).join("");
    const hd = sec.querySelector(".hm-head"); if (!hd.querySelector(".hx-arrows")) { const lk = hd.querySelector(".jd-link"); if (lk) lk.insertAdjacentHTML("beforebegin", arrows(s.id)); else hd.insertAdjacentHTML("beforeend", arrows(s.id)); }
    JD.syncWishlist(r); JD.syncCompare();
  }
  function countdown(sec, s) {
    const end = s.endsAt || (function () { const d = new Date(); d.setHours(23, 59, 59, 0); return d.getTime(); })();
    const box = document.createElement("div"); box.className = "hx-timer"; box.setAttribute("role", "timer"); box.innerHTML = "<span>Ends in</span><b data-u=h>00</b><i>:</i><b data-u=m>00</b><i>:</i><b data-u=s>00</b>";
    const hd = sec.querySelector(".hm-head > div"); hd.appendChild(box);
    const tick = () => { let t = Math.max(0, Math.floor((end - Date.now()) / 1000)); if (!t) { sec.hidden = true; return false; } const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = t % 60; box.querySelector("[data-u=h]").textContent = String(h).padStart(2, "0"); box.querySelector("[data-u=m]").textContent = String(m).padStart(2, "0"); box.querySelector("[data-u=s]").textContent = String(x).padStart(2, "0"); return true; };
    if (tick()) timers.push(setInterval(() => { if (!tick()) { clearInterval(timers[timers.length - 1]); } }, 1000));
  }
  let catImgs = null;
  async function paintTiles(sec, s) {
    if (!catImgs) { try { catImgs = await JD.data.categoryImages(); } catch (e) { catImgs = {}; } }
    sec.querySelector(".hx-tiles").innerHTML = s.items.map(t => {
      const href = t.href ? safeHref(t.href) : t.cat ? "explore.html?category=" + encodeURIComponent(t.cat) : "explore.html?q=" + encodeURIComponent(t.q || t.label), im = own(t.image) || (t.cat && own(catImgs[t.cat])) || "";
      return '<a class="hx-tile" href="' + esc(href) + '" style="--t:' + esc(/^#[0-9a-f]{3,8}$/i.test(t.tone || "") ? t.tone : "#1451e6") + '">' + (im ? '<img src="' + esc(im) + '" alt="" loading="lazy">' : "") + '<span class="hx-tile__ico">' + ICO(t.icon || "bag") + "</span><strong>" + esc(t.label) + "</strong></a>";
    }).join("");
  }
  function paintBrands(sec, s) {
    sec.querySelector(".hx-brands").innerHTML = s.items.map(b => { const im = own(b.image); return '<a class="hx-brand" href="' + esc(safeHref(b.href || "explore.html?q=" + encodeURIComponent(b.label))) + '">' + (im ? '<img src="' + esc(im) + '" alt="" loading="lazy">' : "<em>" + esc(String(b.label || "?").trim()[0] || "?") + "</em>") + "<span>" + esc(b.label) + "</span></a>"; }).join("");
  }
  async function paintStores(sec, s) {
    let items = s.items;
    if (!items.length) { try { items = (await JD.data.verifiedSellers(8)).map(x => ({ name: x.business_name, image: x.avatar_url, href: "explore.html?seller=" + encodeURIComponent(x.id), tagline: x.region || "Verified seller" })); } catch (e) { items = []; } }
    if (!items.length) { sec.hidden = true; return; }
    sec.querySelector(".hx-stores").innerHTML = items.slice(0, 8).map(x => { const im = own(x.image), bn = own(x.banner); return '<a class="hx-store" href="' + esc(safeHref(x.href)) + '">' + (bn ? '<img class="hx-store__bn" src="' + esc(bn) + '" alt="" loading="lazy">' : '<span class="hx-store__bn"></span>') + '<span class="hx-store__logo">' + (im ? '<img src="' + esc(im) + '" alt="" loading="lazy">' : esc(String(x.name || "S")[0].toUpperCase())) + "</span><strong>" + esc(x.name || "JulaDirect store") + "</strong><small>" + esc(x.tagline || "Official store") + "</small></a>"; }).join("");
  }
  async function fill(sec, s) {
    try {
      if (s.kind === "tiles") { if (few) { sec.hidden = true; return; } return await paintTiles(sec, s); }
      if (s.kind === "brands") return paintBrands(sec, s);
      if (s.kind === "stores") return await paintStores(sec, s);
      if (s.kind === "flash") countdown(sec, s);
      if (sec.hidden) return;
      const rows = await productsFor(s);
      /* With only a few products every rail would repeat the same cards, so a rail shows only what no section above it has shown. */
      if (few) rows = rows.filter(r => !shown.has(r.id));
      if (!rows.length) { sec.hidden = true; return; }   /* empty catalogue list: hide it. It appears by itself once products match. */
      rows.forEach(r => shown.add(r.id));
      paintRail(sec, s, rows);
    } catch (e) { console.warn("[JulaDirect] home section", s.id, e && e.message); sec.hidden = true; }
  }

  /* ---- boot ---- */
  let few = false; const shown = new Set();
  async function boot() {
    const market = await (window.JD_HOME_MARKET || Promise.resolve({ mode: "many" }));
    if (market.mode === "empty") { host.hidden = true; return; }   /* nothing listed: the homepage shows its "be the first to sell" state */
    few = market.mode === "few";
    if (few && window.JD_HOME_SHOWN_P) (await window.JD_HOME_SHOWN_P).forEach(id => shown.add(id));
    const list = await loadConfig();
    host.innerHTML = ""; timers.forEach(clearInterval); timers = [];
    const io = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); fill(e.target, e.target._s); }), { rootMargin: "500px 0px" }) : null;
    list.forEach(s => {
      const sec = shell(s); sec._s = s;
      if (s.kind === "brands") { host.appendChild(sec); if (few) sec.hidden = true; else fill(sec, s); return; }   /* brand shortcuts are searches, pointless on a tiny catalogue */
      host.appendChild(sec); if (io) io.observe(sec); else fill(sec, s);
    });
  }
  host.addEventListener("click", e => {
    const b = e.target.closest("[data-hx-prev],[data-hx-next]"); if (!b) return;
    const id = b.dataset.hxPrev || b.dataset.hxNext, r = host.querySelector('[data-hx="' + id + '"] .hx-rail');
    if (r) r.scrollBy({ left: (b.dataset.hxPrev ? -1 : 1) * Math.max(280, r.clientWidth * .85), behavior: reduce ? "auto" : "smooth" });
  });
  boot();
})();
