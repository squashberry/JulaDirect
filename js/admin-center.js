/* JulaDirect Admin: Command Center (attention queue, search, today strip, tools directory, mobile bar). */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = n => "D " + Math.round(Number(n) || 0).toLocaleString("en-US");
  const OPEN = /^(pending|requested|request|under_review|in_review|review|open|submitted|new|awaiting\w*|pending_\w+|needs_\w+)$/i;
  let C = null;

  /* ---- where things live ---- */
  const PAGES = [
    ["overview", "Overview", "page"], ["users", "Users", "page"], ["sellers", "Sellers", "page"], ["products", "Products & listings", "page"], ["orders", "Orders", "page"], ["deliveries", "Deliveries", "page"],
    ["workers", "Worker applications", "page"], ["moderation", "Moderation / reports", "page"], ["messages", "Messages & support", "page"], ["reviews", "Reviews", "page"], ["earnings", "Earnings & payouts", "page"],
    ["promotions", "Promotions", "page"], ["websites", "Business websites", "page"], ["plans", "Seller plans", "page"], ["categories", "Categories", "page"], ["featured", "Featured", "page"], ["affiliate", "Affiliate center", "page"],
    ["analytics", "Analytics", "page"], ["logs", "Audit logs", "page"], ["settings", "Settings", "page"],
    ["refunds.html", "Refund review", "link"], ["cod-reserves.html", "COD reserves", "link"], ["voice-notes.html", "Voice descriptions", "link"], ["restaurants.html", "Restaurants", "link"], ["giftcards.html", "Gift cards", "link"],
    ["home-sections.html", "Homepage sections", "link"], ["banners.html", "Banners", "link"], ["popups.html", "Popups", "link"], ["announcement.html", "Announcement", "link"]
  ];
  const go = (key, kind) => { if (kind === "link") { location.href = key; return; } const b = $('.admin-nav-item[data-page="' + key + '"]'); if (b) { b.click(); window.scrollTo({ top: 0 }); } };
  const goSearch = (key, text) => { go(key, "page"); setTimeout(() => { const sec = $('.admin-section[data-section="' + key + '"]'); const i = sec && $('input[type="search"],input[placeholder*="earch"]', sec); if (i) { i.value = text; i.dispatchEvent(new Event("input", { bubbles: true })); i.focus(); } }, 120); };

  /* ---- attention queue ---- */
  const Q = [
    { id: "listings", t: "Listings to review", d: "Products waiting for approval", go: ["products", "page"], tone: "high", run: async c => cnt(c, "products", "status", /^pending$/i) },
    { id: "sellers", t: "Seller applications", d: "People who want to sell", go: ["sellers", "page"], tone: "high", run: async c => cnt(c, "seller_applications", "status", OPEN, true) },
    { id: "workers", t: "Worker applications", d: "Couriers, ops, restaurants", go: ["workers", "page"], tone: "high", run: async c => cnt(c, "worker_applications", "status", OPEN, true) },
    { id: "reports", t: "Reports to resolve", d: "Buyer and seller reports", go: ["moderation", "page"], tone: "high", run: async c => cntNot(c, "reports", "status", /^(resolved|closed|dismissed)$/i) },
    { id: "refunds", t: "Refund requests", d: "Check before money moves", go: ["refunds.html", "link"], tone: "money", run: async c => cnt(c, "order_refund_cases", "status", OPEN) },
    { id: "payouts", t: "Payout requests", d: "Sellers waiting to be paid", go: ["earnings", "page"], tone: "money", run: async c => cnt(c, "payout_requests", "status", OPEN) },
    { id: "cod", t: "COD reserve deposits", d: "Seller deposits to confirm", go: ["cod-reserves.html", "link"], tone: "money", run: async c => cnt(c, "seller_cod_reserve_deposit_requests", "status", OPEN) },
    { id: "voice", t: "Voice descriptions", d: "Wolof, Mandinka, Fula to transcribe", go: ["voice-notes.html", "link"], tone: "work", run: async c => { const r = await c.rpc("voice_notes_queue", { p_status: "open" }); if (r.error) throw r.error; return (r.data || []).length; } },
    { id: "support", t: "Support chats waiting", d: "Customers with no reply yet", go: ["messages", "page"], tone: "work", run: async c => { const r = await c.rpc("support_inbox"); if (r.error) throw r.error; return (r.data || []).filter(x => !x.handled || x.unread_from_customer > 0).length; } },
    { id: "restaurants", t: "Restaurants to verify", d: "New restaurant partners", go: ["restaurants.html", "link"], tone: "work", run: async c => cnt(c, "restaurants", "status", /^(pending|submitted|under_review|in_review)$/i) },
    { id: "giftcards", t: "Gift cards to activate", d: "Physical cards waiting", go: ["giftcards.html", "link"], tone: "work", run: async c => cnt(c, "gift_cards", "status", /^pending_activation$/i) }
  ];
  async function cnt(c, table, col, re, nullIsOpen) { const r = await c.from(table).select(col).limit(1000); if (r.error) throw r.error; return (r.data || []).filter(x => (x[col] == null ? !!nullIsOpen : re.test(x[col]))).length; }
  async function cntNot(c, table, col, re) { const r = await c.from(table).select(col).limit(1000); if (r.error) throw r.error; return (r.data || []).filter(x => !re.test(x[col] || "")).length; }

  /* ---- today ---- */
  async function today(c) {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const iso = d0.toISOString(), out = {};
    const [o, u, dl] = await Promise.allSettled([c.from("orders").select("total,order_status").gte("created_at", iso).limit(1000), c.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", iso), c.from("delivery_requests").select("status").limit(1000)]);
    if (o.status === "fulfilled" && !o.value.error) { const L = (o.value.data || []).filter(x => String(x.order_status).toLowerCase() !== "cancelled"); out.orders = L.length; out.gmv = L.reduce((t, x) => t + (Number(x.total) || 0), 0); }
    if (u.status === "fulfilled" && !u.value.error) out.users = u.value.count;
    if (dl.status === "fulfilled" && !dl.value.error) out.live = (dl.value.data || []).filter(x => /^(assigned|picked_up|out_for_delivery|in_transit|accepted)$/i.test(x.status || "")).length;
    return out;
  }

  /* ---- search ---- */
  async function search(c, q) {
    q = q.trim(); const res = []; if (q.length < 2) return res; const like = "%" + q.replace(/[%_,()]/g, " ").trim() + "%";
    const L = PAGES.filter(p => p[1].toLowerCase().includes(q.toLowerCase())).slice(0, 4).map(p => ({ k: "page", t: p[1], d: p[2] === "link" ? "Tool" : "Section", key: p[0], kind: p[2] }));
    const [o, u, p] = await Promise.allSettled([c.from("orders").select("id,order_number,total,order_status,created_at").ilike("order_number", like).limit(5), c.from("profiles").select("id,first_name,last_name,email,phone").or("email.ilike." + like + ",phone.ilike." + like + ",first_name.ilike." + like + ",last_name.ilike." + like).limit(5), c.from("products").select("id,title,status,price").ilike("title", like).limit(5)]);
    if (o.status === "fulfilled" && o.value.data) o.value.data.forEach(x => res.push({ k: "order", t: "Order #" + x.order_number, d: money(x.total) + " · " + String(x.order_status || "").replace(/_/g, " "), key: "orders", q: String(x.order_number) }));
    if (u.status === "fulfilled" && u.value.data) u.value.data.forEach(x => res.push({ k: "user", t: ((x.first_name || "") + " " + (x.last_name || "")).trim() || x.email || "User", d: [x.email, x.phone].filter(Boolean).join(" · "), key: "users", q: x.email || x.phone || x.first_name }));
    if (p.status === "fulfilled" && p.value.data) p.value.data.forEach(x => res.push({ k: "product", t: x.title, d: money(x.price) + " · " + String(x.status || "").replace(/_/g, " "), key: "products", q: x.title }));
    return L.concat(res);
  }
  const ICON = { page: "↗", order: "🧾", user: "👤", product: "📦" };
  function openPalette() {
    if ($("#adcPal")) return; const el = document.createElement("div"); el.id = "adcPal"; el.className = "adc-scrim"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Search the admin console");
    el.innerHTML = '<div class="adc-pal"><div class="adc-pal__in"><span aria-hidden="true">⌕</span><input id="adcQ" type="search" autocomplete="off" placeholder="Search an order number, email, phone, product or page" aria-label="Search"><kbd>Esc</kbd></div><ul id="adcRes" class="adc-res" role="listbox"></ul><p class="adc-hint" id="adcHint">Type at least 2 letters. Use ↑ ↓ and Enter.</p></div>';
    document.body.appendChild(el); const inp = $("#adcQ", el), ul = $("#adcRes", el), hint = $("#adcHint", el); let items = [], at = 0, t;
    const close = () => el.remove(), paint = () => { ul.innerHTML = items.map((x, i) => '<li role="option" aria-selected="' + (i === at) + '" data-i="' + i + '"><i>' + ICON[x.k] + "</i><span><b>" + esc(x.t) + "</b><small>" + esc(x.d) + "</small></span></li>").join(""); };
    const pick = i => { const x = items[i]; if (!x) return; close(); if (x.k === "page") go(x.key, x.kind); else goSearch(x.key, x.q); };
    inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => { hint.textContent = "Searching…"; try { items = await search(C, inp.value); } catch (e) { items = []; } at = 0; paint(); hint.textContent = items.length ? "" : (inp.value.trim().length < 2 ? "Type at least 2 letters. Use ↑ ↓ and Enter." : "Nothing found. Try an order number, email or phone."); }, 220); });
    inp.addEventListener("keydown", e => { if (e.key === "Escape") close(); else if (e.key === "ArrowDown") { e.preventDefault(); at = Math.min(items.length - 1, at + 1); paint(); } else if (e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, at - 1); paint(); } else if (e.key === "Enter") pick(at); });
    ul.addEventListener("click", e => { const li = e.target.closest("[data-i]"); if (li) pick(Number(li.dataset.i)); });
    el.addEventListener("click", e => { if (e.target === el) close(); }); inp.focus();
  }

  /* ---- render ---- */
  function render(root) {
    root.innerHTML = '<section class="adc" aria-label="Command center"><div class="adc-top"><button type="button" class="adc-search" id="adcOpen"><span aria-hidden="true">⌕</span>Search orders, users, products, pages<kbd>Ctrl K</kbd></button><div class="adc-inst" id="adcInst"></div></div>' +
      '<div class="adc-sec"><div class="adc-h"><h2>Needs your attention</h2><button type="button" class="adc-link" id="adcRef">Refresh</button></div><div class="adc-q" id="adcQ2">' + Q.map(q => '<button type="button" class="adc-card" data-q="' + q.id + '" data-tone="' + q.tone + '"><b class="adc-n" id="adcN-' + q.id + '">…</b><span><strong>' + esc(q.t) + "</strong><small>" + esc(q.d) + "</small></span></button>").join("") + '</div><p class="adc-clear" id="adcClear" hidden>All clear. Nothing is waiting on you right now.</p></div>' +
      '<div class="adc-sec"><div class="adc-h"><h2>Today</h2></div><div class="adc-today" id="adcToday"><div><small>Orders</small><b id="tdO">…</b></div><div><small>Sales</small><b id="tdG">…</b></div><div><small>New users</small><b id="tdU">…</b></div><div><small>Deliveries on the road</small><b id="tdL">…</b></div></div></div>' +
      '<div class="adc-sec"><div class="adc-h"><h2>All tools</h2></div><div class="adc-tools">' + [["Review & money", ["products", "sellers", "workers", "moderation", "refunds.html", "earnings", "cod-reserves.html", "voice-notes.html", "restaurants.html", "giftcards.html"]], ["People & orders", ["users", "orders", "deliveries", "messages", "reviews"]], ["Storefront & growth", ["home-sections.html", "banners.html", "popups.html", "announcement.html", "featured", "categories", "promotions", "plans", "websites", "affiliate"]], ["System", ["analytics", "logs", "settings"]]].map(g => '<div class="adc-grp"><h3>' + g[0] + "</h3>" + g[1].map(k => { const p = PAGES.find(x => x[0] === k); return '<button type="button" class="adc-tool" data-go="' + k + '" data-kind="' + p[2] + '">' + esc(p[1]) + "</button>"; }).join("") + "</div>").join("") + "</div></div></section>";
    $("#adcOpen", root).onclick = openPalette; $("#adcRef", root).onclick = load;
    root.addEventListener("click", e => { const q = e.target.closest("[data-q]"), t = e.target.closest("[data-go]"); if (q) { const d = Q.find(x => x.id === q.dataset.q); go(d.go[0], d.go[1]); } else if (t) go(t.dataset.go, t.dataset.kind); });
    if (window.JDApp) window.JDApp.mountInstall($("#adcInst", root));
  }
  const BADGE = { products: "listings", sellers: "sellers", workers: "workers", moderation: "reports", earnings: "payouts", messages: "support" };
  async function load() {
    const res = {}; await Promise.all(Q.map(async q => { const n = $("#adcN-" + q.id); try { res[q.id] = await q.run(C); n.textContent = res[q.id]; n.parentNode.classList.toggle("is-hot", res[q.id] > 0); n.parentNode.classList.toggle("is-zero", res[q.id] === 0); } catch (e) { res[q.id] = null; n.textContent = "–"; n.parentNode.title = "Couldn't load. This area may not be set up yet."; n.parentNode.classList.add("is-na"); } }));
    $("#adcClear").hidden = !Object.values(res).every(v => v === 0 || v === null) || Object.values(res).every(v => v === null);
    const cards = $("#adcQ2"); $$(".adc-card", cards).sort((a, b) => (Number(b.classList.contains("is-hot")) - Number(a.classList.contains("is-hot"))) || 0).forEach(x => cards.appendChild(x));
    Object.keys(BADGE).forEach(page => { const n = res[BADGE[page]], b = $('.admin-nav-item[data-page="' + page + '"]'); if (!b) return; const host = $(".admin-nav-icon", b) || b; let s = $(".adc-badge", b); if (!n) { if (s) s.remove(); return; } if (!s) { s = document.createElement("i"); s.className = "adc-badge"; s.setAttribute("aria-label", "needs attention"); host.appendChild(s); } s.textContent = n > 99 ? "99+" : n; });
    const total = Object.values(res).reduce((t, v) => t + (v || 0), 0), m = $("#adcTabQ"); if (m) { m.dataset.n = total || ""; }
    try { const t = await today(C); $("#tdO").textContent = t.orders == null ? "–" : t.orders; $("#tdG").textContent = t.gmv == null ? "–" : money(t.gmv); $("#tdU").textContent = t.users == null ? "–" : t.users; $("#tdL").textContent = t.live == null ? "–" : t.live; } catch (e) { /* tiles stay blank */ }
  }
  function mobileBar() {
    if ($("#adcTabs")) return; const bar = document.createElement("nav"); bar.id = "adcTabs"; bar.className = "adc-tabs"; bar.setAttribute("aria-label", "Admin");
    bar.innerHTML = [["overview", "Home", "⌂"], ["orders", "Orders", "🧾"], ["queue", "Queue", "✔"], ["users", "Users", "👤"], ["menu", "Menu", "☰"]].map(x => '<button type="button" data-t="' + x[0] + '"' + (x[0] === "queue" ? ' id="adcTabQ"' : "") + '><i aria-hidden="true">' + x[2] + "</i><span>" + x[1] + "</span></button>").join("");
    document.body.appendChild(bar);
    bar.addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; const t = b.dataset.t; if (t === "menu") { const m = $("#mobileMenuBtn"); if (m) m.click(); } else if (t === "queue") { go("overview", "page"); setTimeout(() => { const q = $(".adc-sec"); if (q) q.scrollIntoView({ behavior: "smooth", block: "start" }); }, 80); } else go(t, "page"); });
  }
  document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); } else if (e.key === "/" && !/input|textarea|select/i.test((e.target.tagName || "")) && !e.target.isContentEditable) { e.preventDefault(); openPalette(); } });
  (async function boot() {
    const root = $("#adcRoot"); if (!root || !window.GamBasketAuth) return;
    try { await window.GamBasketAuth.ready(); C = window.GamBasketAuth.getClient(); } catch (e) { return; }
    if (!C) return; render(root); mobileBar(); load(); setInterval(() => { if (!document.hidden) load(); }, 120000);
  })();
})();
