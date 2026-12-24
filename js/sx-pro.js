/* =========================================================
   Seller Studio "pro" layer (loaded after sx-app.js / sx-manage.js):
   - animated how-to popups: once per page on a seller's first visit, replayable from the ? button
   - getting-started checklist on Overview
   - clear 3-step guide on Payouts
   - mobile: floating "Add product" button and a friendlier More page
   Everything here is additive; if it fails the studio still works.
   ========================================================= */
(function () {
  "use strict";
  const SX = window.SX;
  if (!SX || !SX.ui || !SX.register) return;
  const U = SX.ui, D = U.D, esc = U.esc, $ = U.$, $$ = U.$$;
  const KEY = "jd-sx-tour-v1:";
  const seen = r => { try { return localStorage.getItem(KEY + r) === "1"; } catch (e) { return true; } };
  const mark = r => { try { localStorage.setItem(KEY + r, "1"); } catch (e) { /* ignore */ } };
  const unmarkAll = () => { try { Object.keys(localStorage).filter(k => k.indexOf(KEY) === 0).forEach(k => localStorage.removeItem(k)); } catch (e) { /* ignore */ } };

  /* ---------- tour content ---------- */
  const T = {
    welcome: [
      ["store", "Welcome to your Seller Studio", "This is your shop's control room. Everything you need to sell on JulaDirect is here, and nothing is hidden. This 30-second tour shows you around."],
      ["camera", "1. List your first product", "Tap Add product, take clear photos, set a price and submit. A JulaDirect reviewer checks it and it goes live."],
      ["bell", "2. Orders arrive here", "When a buyer orders and pays, you get an alert. Confirm the order, pack it, and a courier collects it. Delivery is included."],
      ["coins", "3. Get paid", "Your earnings build up in Payouts. Add a Wave or Afrimoney number once, then withdraw any time you reach the minimum."],
      ["help", "Stuck? Tap the ? button", "The ? button at the top replays the how-to for whichever page you are on. You can also message JulaDirect Seller Support."]
    ],
    overview: [
      ["chart", "Your shop at a glance", "Sales, orders and your monthly goal live here. Use 7d, 30d or 90d to change the period."],
      ["bell", "Things to do", "The list under your greeting is what needs you today: orders to confirm, low stock, reviews to answer."]
    ],
    products: [
      ["tag", "Your listings", "Each product shows a status. In review means a person is checking it. Live means buyers can see it. Rejected shows what to fix."],
      ["edit", "Change stock and price fast", "Type straight into the stock or price box. A Save bar appears at the bottom. Nothing changes until you press Save."],
      ["check", "Select many at once", "Tick several products to pause, restock or delete them together."]
    ],
    add: [
      ["camera", "Start with photos", "Add up to 8 photos. The first one is the cover. Bright light and a clean background sell faster."],
      ["tag", "Name, price and stock", "Use a clear name like \"iPhone 13, 128GB, blue\". The box on the right shows exactly what you will receive after JulaDirect's fee."],
      ["mic", "Describe it in your own language", "Not comfortable typing? Record your description in Wolof, Mandinka or Fula. A JulaDirect reviewer transcribes it for you, with AI help when available, and checks it before it is shown."],
      ["check", "Submit for review", "Press Submit for review. You will see the status in Products, and we tell you when it is live."]
    ],
    orders: [
      ["bell", "New orders", "Paid orders appear at the top. Open one to see the buyer, items and delivery details."],
      ["check", "Confirm, then pack", "Press Confirm when you can fulfil the order. Pack it and mark it ready. Unpaid orders wait for the buyer's payment."],
      ["truck", "Delivery is handled", "A JulaDirect courier collects the order. You track every step from here."]
    ],
    customers: [["people", "Your customers", "People who have bought from you. Tap a customer to message them."]],
    reviews: [["star", "Reviews", "Reply to every review. Fast, polite replies build trust and bring repeat buyers."]],
    payouts: [
      ["phone", "1. Add your Wave or Afrimoney number", "Open Payout methods and add the number you want to be paid on. Use the name registered on that number."],
      ["shield", "2. We approve it", "A JulaDirect admin checks the number once. After that it stays active."],
      ["coins", "3. Withdraw", "Press Withdraw money, choose an amount up to your available balance and confirm. Below you can see your sales, fees and every payout."]
    ],
    messages: [["chat", "Messages", "Chat with buyers about their orders. Answer quickly. Buyers who get replies within a few hours order more."]],
    store: [["store", "Store profile", "Your name, logo and location appear on every listing. A complete profile earns more trust."]],
    website: [["globe", "Business website", "Build a website in SquashberryPro. JulaDirect reviews it and hosts it on your own juladirect.com address."]],
    delivery: [["truck", "Pickup & delivery", "Set where couriers collect from and how buyers can receive their order."]],
    settings: [["gear", "Settings", "Notifications, your account details and security."]]
  };
  const ICONS = {
    store: '<path d="M4 9l1.5-5h13L20 9M4 9v10h16V9M4 9h16M9 19v-5h6v5"/>',
    camera: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8 7l1.4-2.4h5.2L16 7"/><circle cx="12" cy="13.5" r="3.5"/>',
    bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.6 2H4.4L6 16zM10 20.5a2 2 0 004 0"/>',
    coins: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.7-1.5 1.1-1.5 2.2M12 17h.01"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-7"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9.5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7"/>',
    truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 2.8-5 6-5s5.4 1.7 6 5M16 5.2a3 3 0 010 5.6M18 14.4c1.8.6 2.6 2.2 3 4.6"/>',
    star: '<path d="M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9z"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    chat: '<path d="M21 11.5a8.5 8.5 0 01-12.4 7.5L3 20.5l1.6-5A8.5 8.5 0 1121 11.5z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>'
  };
  const scene = k => '<div class="sxp-scene sxp-scene--' + k + '" aria-hidden="true"><svg viewBox="0 0 24 24">' + (ICONS[k] || ICONS.help) + "</svg><i></i><i></i><i></i><i></i></div>";

  /* ---------- tour engine ---------- */
  let open = null;
  function close() { if (!open) return; const o = open; open = null; o.el.classList.remove("is-on"); setTimeout(() => o.el.remove(), 220); document.removeEventListener("keydown", o.key); try { o.prev && o.prev.focus && o.prev.focus(); } catch (e) { /* ignore */ } }
  function tour(route, force) {
    const steps = T[route]; if (!steps) return;
    if (!force && seen(route)) return;
    close();
    let i = 0;
    const el = document.createElement("div");
    el.className = "sxp-tour"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "How this page works");
    const prev = document.activeElement;
    const paint = () => {
      const s = steps[i], last = i === steps.length - 1;
      el.innerHTML = '<div class="sxp-tour__card"><button class="sxp-tour__x" type="button" data-t="skip" aria-label="Close">×</button>' + '<div class="sxp-tour__stage" key="' + i + '">' + scene(s[0]) + "</div>" +
        '<h3>' + esc(s[1]) + "</h3><p>" + esc(s[2]) + "</p>" +
        '<div class="sxp-tour__dots">' + steps.map((_, n) => '<b class="' + (n === i ? "is-on" : n < i ? "is-done" : "") + '"></b>').join("") + "</div>" +
        '<div class="sxp-tour__act">' + (i ? '<button class="sx-btn" type="button" data-t="back">Back</button>' : '<button class="sx-btn" type="button" data-t="skip">' + (steps.length > 1 ? "Skip" : "Close") + "</button>") +
        '<button class="sx-btn sx-btn--primary" type="button" data-t="next">' + (last ? "Got it" : "Next") + "</button></div></div>";
      const b = $("[data-t='next']", el); if (b) b.focus();
    };
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-t]"); if (!b) { if (e.target === el) { mark(route); close(); } return; }
      const a = b.getAttribute("data-t");
      if (a === "next") { if (i === steps.length - 1) { mark(route); close(); } else { i++; paint(); } }
      else if (a === "back") { i = Math.max(0, i - 1); paint(); }
      else { mark(route); close(); }
    });
    const key = e => { if (e.key === "Escape") { mark(route); close(); } else if (e.key === "ArrowRight") { $("[data-t='next']", el) && $("[data-t='next']", el).click(); } else if (e.key === "ArrowLeft" && i) { i--; paint(); } };
    document.addEventListener("keydown", key);
    open = { el, key, prev };
    paint(); document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("is-on"));
  }
  SX.tour = tour;

  /* ---------- ? button ---------- */
  function mountHelp() {
    const top = $(".sx-top"); if (!top || $("#sxpHelp")) return;
    const b = document.createElement("button"); b.id = "sxpHelp"; b.type = "button"; b.className = "sx-icon-btn sxp-help"; b.setAttribute("aria-label", "How this page works"); b.title = "How this page works";
    b.innerHTML = '<svg viewBox="0 0 24 24">' + ICONS.help + "</svg>";
    b.onclick = () => tour(U.state.route, true);
    const th = $("#sxTheme"); if (th) top.insertBefore(b, th); else top.appendChild(b);
  }

  /* ---------- floating add (mobile) ---------- */
  function mountFab() {
    if ($("#sxpFab")) return;
    const a = document.createElement("a"); a.id = "sxpFab"; a.className = "sxp-fab"; a.href = "#/add"; a.setAttribute("aria-label", "Add a product");
    a.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Add product</span>';
    document.body.appendChild(a);
  }
  const fabRoutes = { overview: 1, products: 1, orders: 1 };

  /* ---------- getting started (Overview) ---------- */
  async function checklist(host) {
    if ($(".sxp-start", host)) return;
    let n = { products: 0, methods: 0 };
    try {
      const [pr, me] = await Promise.all([D.products(), D.client().from("seller_payout_methods").select("id", { count: "exact", head: false }).limit(1)]);
      n.products = (pr || []).length; n.live = (pr || []).filter(p => p.status === "approved").length; n.methods = (me.data || []).length;
    } catch (e) { return; }
    const st = U.state.store || {};
    const steps = [
      ["Set up your store", "Add your shop name, logo and location.", !!(st.name && st.logo_url && st.location), "#/store", "Open store profile"],
      ["Add your first product", "Photos, price and a short description. You can speak it in Wolof, Mandinka or Fula.", n.products > 0, "#/add", "Add a product"],
      ["Get approved and go live", "A JulaDirect reviewer checks every listing. We tell you the moment it is live.", n.live > 0, n.products ? "#/products" : "#/add", n.products ? "See my listings" : "Add a product first"],
      ["Add a payout method", "Wave or Afrimoney, so you can withdraw your earnings.", n.methods > 0, "#/payouts", "Add payout method"]
    ];
    const done = steps.filter(s => s[2]).length;
    if (done === steps.length) { try { localStorage.setItem("jd-sx-start-done", "1"); } catch (e) { /* ignore */ } return; }
    const pct = Math.round(done / steps.length * 100);
    const c = document.createElement("section"); c.className = "sx-card sxp-start";
    c.innerHTML = '<div class="sx-card__body"><div class="sxp-start__head"><div class="sxp-ring" style="--p:' + pct + '"><b>' + done + "/" + steps.length + '</b></div><div><h2>Finish setting up your shop</h2><p>' + (done ? "Nice progress. " : "") + "Complete these steps to start selling and get paid.</p></div></div>" +
      '<ol class="sxp-start__list">' + steps.map((s, k) => '<li class="' + (s[2] ? "is-done" : (steps.findIndex(x => !x[2]) === k ? "is-next" : "")) + '"><span class="sxp-start__n">' + (s[2] ? "✓" : k + 1) + '</span><div><b>' + esc(s[0]) + "</b><small>" + esc(s[1]) + "</small></div>" + (s[2] ? "" : '<a class="sx-btn' + (steps.findIndex(x => !x[2]) === k ? " sx-btn--primary" : "") + ' sx-btn--sm" href="' + s[3] + '">' + esc(s[4]) + "</a>") + "</li>").join("") + "</ol></div>";
    const hero = $(".sx-hero", host);
    if (hero && hero.nextSibling) host.insertBefore(c, hero.nextSibling); else host.prepend(c);
  }

  /* ---------- payouts guide ---------- */
  async function payoutGuide(host) {
    if ($(".sxp-pay", host)) return;
    let methods = [];
    try { const r = await D.client().from("seller_payout_methods").select("id,verification_status").limit(20); methods = r.data || []; } catch (e) { return; }
    const has = methods.length > 0, active = methods.some(m => m.verification_status === "active");
    const step = (n, t, d, state) => '<li class="' + state + '"><span>' + (state === "is-done" ? "✓" : n) + "</span><div><b>" + t + "</b><small>" + d + "</small></div></li>";
    const c = document.createElement("section"); c.className = "sx-card sxp-pay";
    c.innerHTML = '<div class="sx-card__body"><ol class="sxp-steps">' +
      step(1, "Add your number", has ? "Done" : "Wave or Afrimoney", has ? "is-done" : "is-next") +
      step(2, "We approve it", active ? "Approved" : has ? "Waiting for a JulaDirect admin" : "Happens after step 1", active ? "is-done" : has ? "is-next" : "") +
      step(3, "Withdraw", active ? "You can withdraw now" : "Unlocks after approval", active ? "is-next" : "") + "</ol>" +
      '<div class="sxp-pay__act">' + (!has ? '<button class="sx-btn sx-btn--primary" type="button" data-sxp="method">Add Wave or Afrimoney</button>' : active ? '<button class="sx-btn sx-btn--primary" type="button" data-sxp="withdraw">Withdraw money</button>' : '<span class="sx-pill">Approval usually takes under a day</span>') + "</div></div>";
    host.prepend(c);
    c.onclick = e => { const b = e.target.closest("[data-sxp]"); if (!b) return; const t = host.querySelector('[data-po="' + b.getAttribute("data-sxp") + '"]'); if (t) t.click(); };
  }

  /* ---------- friendlier More page (phone) ---------- */
  const MORE = [
    ["Sell", [["Add a product", "Photos, price, voice description", "#/add", "tag"], ["Customers", "People who bought from you", "#/customers", "people"], ["Messages", "Chat with buyers and JulaDirect support", "#/messages", "chat"]]],
    ["Money", [["Money & payouts", "Balance, withdraw, Wave / Afrimoney", "#/payouts", "coins"], ["Reports", "Sales, top products, receipts", "#/reports", "chart"]]],
    ["My shop", [["Store profile", "Name, logo and location", "#/store", "store"], ["Pickup & delivery", "How buyers get their order", "#/delivery", "truck"], ["Business website", "Your shareable store page", "#/website", "globe"], ["Settings", "Notifications and account", "#/settings", "gear"]]],
    ["Help", [["Seller guide", "Answers to common questions", "#/help", "help"]]]
  ];
  SX.register("more", "More", async function (el) {
    el.innerHTML = '<div class="sxp-more">' + MORE.map(g => '<section><h3>' + g[0] + '</h3><div class="sxp-more__grid">' + g[1].map(l => '<a href="' + l[2] + '"><i><svg viewBox="0 0 24 24">' + (ICONS[l[3]] || "") + "</svg></i><span><b>" + esc(l[0]) + "</b><small>" + esc(l[1]) + "</small></span></a>").join("") + "</div></section>").join("") +
      '<section><div class="sxp-more__grid"><button type="button" data-sxp-replay><i><svg viewBox="0 0 24 24">' + ICONS.help + '</svg></i><span><b>Replay the how-to tour</b><small>Show the quick tour again on every page</small></span></button><a href="../index.html"><i><svg viewBox="0 0 24 24">' + ICONS.store + '</svg></i><span><b>Back to JulaDirect</b><small>Browse the marketplace as a buyer</small></span></a></div></section></div>';
    const r = el.querySelector("[data-sxp-replay]"); if (r) r.onclick = () => { unmarkAll(); tour("welcome", true); };
  });

  /* ---------- sticky submit on the add-product form (phones) ---------- */
  let io = null;
  function submitBar(on) {
    const old = $("#sxpSubmit"); if (old) old.remove(); if (io) { io.disconnect(); io = null; }
    const save = $("#apSave"); if (!on || !save) return;
    const bar = document.createElement("div"); bar.id = "sxpSubmit"; bar.className = "sxp-submit";
    bar.innerHTML = '<button type="button" class="sx-btn sx-btn--primary">' + esc(save.textContent) + "</button>";
    bar.firstChild.onclick = () => { const f = $("#apForm"); if (f && f.requestSubmit) f.requestSubmit(); else save.click(); };
    document.body.appendChild(bar);
    io = new IntersectionObserver(en => { bar.hidden = en[0].isIntersecting; }, { threshold: .6 }); io.observe(save);
  }

  /* ---------- things a seller expects: export, share, duplicate ---------- */
  const base = () => location.origin + location.pathname.replace(/\/supplier\/.*$/, "/");
  async function share(title, url) {
    const text = title + " on JulaDirect";
    try {
      const shareTarget = new URL(url, location.href);
      const sharePath = shareTarget.pathname.replace(/\\.html$/i, "");
      if (shareTarget.origin === location.origin &&
          ["/product", "/seller", "/supplier-profile"].includes(sharePath) &&
          shareTarget.searchParams.has("id")) {
        shareTarget.pathname = sharePath;
        shareTarget.searchParams.set("jdshare", "preview-v2");
        url = shareTarget.href;
      }
    } catch (e) { /* keep existing link */ }
    try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    window.open("https://wa.me/?text=" + encodeURIComponent(text + "\n" + url), "_blank", "noopener");
  }
  const exportBtn = k => '<button class="sx-btn sx-btn--sm" type="button" data-sxp-export="' + k + '">Export CSV</button>';
  async function doExport(kind) {
    try {
      if (kind === "orders") {
        const o = await D.orders();
        U.csv("juladirect-orders", [["Order", "Date", "Customer", "Items", "Total (GMD)", "Payment", "Status"]].concat(o.map(x => [x.order_number, x.created_at, D.buyer(x.buyer_id).name, (x.order_items || []).map(i => i.quantity + " x " + i.title).join("; "), x.total, x.payment_status, x.order_status])));
      } else if (kind === "products") {
        const p = await D.products();
        U.csv("juladirect-products", [["Title", "Category", "Price (GMD)", "Stock", "Status", "Views", "Sold"]].concat(p.map(x => [x.title, x.category_id, x.price, x.stock, x.status, x.views_count || x.views || 0, x.sold_count || x.sold || 0])));
      } else if (kind === "customers") {
        const c = await D.customers();
        U.csv("juladirect-customers", [["Customer", "Orders", "Total spent (GMD)", "First order", "Last order"]].concat(c.map(x => [x.display_name, x.orders, x.spent, x.first_order_at, x.last_order_at])));
      }
    } catch (e) { U.toast("Couldn't export right now.", "bad"); }
  }
  function decorate(name, host) {
    if (!host) return;
    const tb = $(".sx-toolbar", host);
    if (tb && !$("[data-sxp-export]", host) && { orders: 1, products: 1, customers: 1 }[name]) { const sp = $(".sx-toolbar__space", tb); const w = document.createElement("span"); w.innerHTML = exportBtn(name); if (sp) sp.after(w.firstChild); else tb.appendChild(w.firstChild); }
    if (name === "products") $$("tr[data-pid]", host).forEach(tr => {
      if ($(".sxp-rowact", tr)) return; const cell = tr.lastElementChild; if (!cell) return;
      const id = tr.getAttribute("data-pid"), t = ($("b", tr) || {}).textContent || "Product";
      const d = document.createElement("div"); d.className = "sxp-rowact";
      d.innerHTML = '<a class="sx-btn sx-btn--sm" href="#/add?copy=' + encodeURIComponent(id) + '">Duplicate</a><button type="button" class="sx-btn sx-btn--sm" data-sxp-share="' + esc(id) + '" data-t="' + esc(t) + '">Share</button>';
      cell.appendChild(d);
    });
    if (name === "overview" && !$("[data-sxp-store]", host)) { const chips = $(".sx-hero .sx-chips", host); if (chips) { const b = document.createElement("button"); b.type = "button"; b.className = "sx-btn sx-btn--sm"; b.setAttribute("data-sxp-store", "1"); b.textContent = "Share my store"; chips.appendChild(b); } }
  }
  let mo = null;
  function watch(name, host) { if (mo) mo.disconnect(); if (!host || !{ products: 1, orders: 1, customers: 1 }[name]) return; mo = new MutationObserver(() => { mo.disconnect(); decorate(name, host); mo.observe(host, { childList: true, subtree: true }); }); mo.observe(host, { childList: true, subtree: true }); }
  document.addEventListener("click", e => {
    const x = e.target.closest("[data-sxp-export]"); if (x) return void doExport(x.getAttribute("data-sxp-export"));
    const sh = e.target.closest("[data-sxp-share]"); if (sh) { e.preventDefault(); return void share(sh.getAttribute("data-t"), base() + "product.html?id=" + encodeURIComponent(sh.getAttribute("data-sxp-share"))); }
    if (e.target.closest("[data-sxp-store]")) { const st = U.state.store || {}; share(st.name || "My store", base() + "seller.html?id=" + encodeURIComponent(D.user().id)); }
  });

  /* ---------- wiring ---------- */
  document.addEventListener("sx:view", e => {
    const name = e.detail.name, host = e.detail.host;
    if (name === "earnings") return;   /* redirects to Money & payouts */
    mountHelp(); mountFab();
    const fab = $("#sxpFab"); if (fab) fab.hidden = !fabRoutes[name];
    submitBar(name === "add"); decorate(name, host); watch(name, host);
    if (name === "overview") checklist(host);
    if (e.detail.force) return;
    let key = name;
    if (name === "overview" && !seen("welcome")) key = "welcome";
    if (key === "welcome") { if (!seen("welcome")) { tour("welcome", false); mark("overview"); } return; }
    setTimeout(() => tour(key, false), 450);
  });
  document.addEventListener("click", e => { const b = e.target.closest("[data-sxp-tour]"); if (b) tour(b.getAttribute("data-sxp-tour"), true); });
})();
