/* Seller Studio: JulaAI, the shop assistant (paid plans). This file is the screen; js/jula-ai.js is the connection point. */
(function () {
  "use strict";
  const SX = window.SX; if (!SX || !SX.ui) return;
  const U = SX.ui, D = U.D, esc = U.esc, num = U.num, toast = U.toast, $ = U.$;
  const PAID = { starter: "Starter", business: "Business", professional: "Professional", premium: "Premium", pro: "Pro" };
  const PLAN_NAME = Object.assign({ quick_sell: "Quick Sell" }, PAID);
  const KEY = () => "jd-sx-ai-v1:" + (D.user() ? D.user().id : "x");
  const load = () => { try { const a = JSON.parse(localStorage.getItem(KEY()) || "[]"); return Array.isArray(a) ? a.slice(-40) : []; } catch (e) { return []; } };
  const keep = m => { try { localStorage.setItem(KEY(), JSON.stringify(m.slice(-40))); } catch (e) { /* private window */ } };
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

  // The current JulaDirect schema has no seller-level plan assignment column/table.
  // Do not issue a query for the nonexistent stores.plan_key column or infer a paid entitlement.
  // Keep the safe Quick Sell default until subscription assignments are implemented server-side.
  async function planKey() {
    return "quick_sell";
  }
  const fmt = t => {
    const safe = esc(t || "").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    const out = []; let list = false;
    safe.split("\n").forEach(l => {
      const m = l.match(/^\s*[-•]\s+(.*)$/);
      if (m) { if (!list) { out.push("<ul>"); list = true; } out.push("<li>" + m[1] + "</li>"); }
      else { if (list) { out.push("</ul>"); list = false; } out.push(l.trim() ? "<p>" + l + "</p>" : ""); }
    });
    if (list) out.push("</ul>"); return out.join("");
  };

  /* ---------- what the assistant is allowed to know about the shop ---------- */
  async function shop(store, plan) {
    const [orders, products] = await Promise.all([D.orders().catch(() => []), D.products().catch(() => [])]);
    const since = Date.now() - 30 * 864e5, live = o => String(o.order_status || "").toLowerCase() !== "cancelled";
    const sold = new Map(); let rev = 0;
    orders.filter(o => live(o) && +new Date(o.created_at) >= since).forEach(o => { rev += num(o.total); (o.order_items || []).forEach(i => { const r = sold.get(i.product_id) || { id: i.product_id, title: i.title, units: 0, revenue: 0 }; r.units += num(i.quantity); r.revenue += num(i.subtotal); sold.set(i.product_id, r); }); });
    const appr = products.filter(p => p.status === "approved");
    return {
      products, byId: new Map(products.map(p => [p.id, p])),
      context: {
        store: { name: (store && store.name) || "", verified: !!(store && store.is_verified), plan },
        totals: { products: products.length, live: appr.length, in_review: products.filter(p => /pending|review/.test(p.status || "")).length, rejected: products.filter(p => p.status === "rejected").length, out_of_stock: appr.filter(p => p.stock === 0).length, low_stock: appr.filter(p => p.stock >= 1 && p.stock <= 3).length, orders: orders.length, pending_orders: orders.filter(o => /pending|processing|confirmed/.test(String(o.order_status || "").toLowerCase())).length, revenue_30d: rev },
        lowStock: appr.filter(p => p.stock >= 1 && p.stock <= 3).slice(0, 12).map(p => ({ id: p.id, title: p.title, stock: p.stock })),
        outOfStock: appr.filter(p => p.stock === 0).slice(0, 12).map(p => ({ id: p.id, title: p.title })),
        topProducts: [...sold.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6),
        recentOrders: orders.slice().sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 8).map(o => ({ number: o.order_number, status: o.order_status, total: num(o.total), created_at: o.created_at }))
      }
    };
  }

  /* ---------- locked screen for the free plan ---------- */
  function locked(el, plan) {
    ensureCss(); el.innerHTML = '<div class="sxa-lock"><div class="sxa-lock__hero"><span class="sxa-orb">' + ICON + '</span><h1>Meet JulaAI</h1><p>Your own shop assistant. Ask it about your stock, your orders and your listings, and get answers in seconds.</p>' +
      '<span class="sxa-plan">You are on the ' + esc(PLAN_NAME[plan] || "Quick Sell") + " plan. JulaAI comes with Starter and above.</span></div>" +
      '<div class="sxa-feat">' + [
        ["How much stock is left?", "It checks every product and tells you what to restock first."],
        ["Make my listing better", "Pick a product and it rewrites the title and description so buyers understand it faster."],
        ["Help with an order problem", "Get a polite, clear reply ready to send to a customer."],
        ["Why are my sales slow?", "It looks at your shop and suggests three things to try this week."]
      ].map(f => '<div class="sxa-feat__i"><b>' + f[0] + "</b><span>" + f[1] + "</span></div>").join("") + "</div>" +
      '<div class="ms-page sxa-prev" aria-hidden="true"><div class="ms-m out is-first is-last"><div class="ms-m__col"><div class="ms-b">How much stock do I have left?</div></div><span class="ms-sp"></span></div><div class="ms-m in is-first is-last"><div class="ms-av ms-av--ai">' + ICON + '</div><div class="ms-m__col"><div class="ms-b"><b>3 products are running low.</b><br>Ankara dress has 2 left and the phone charger has 1. I would restock these first.</div></div></div></div>' +
      '<div class="sxa-cta"><a class="sx-btn sx-btn--primary" href="#/messages?support=sellers">Ask Seller Support about upgrading</a><a class="sx-btn" href="#/overview">Back to overview</a></div></div>';
  }

  /* ---------- chat: the same chat design as Messages (css/jd-messages.css), so it feels like the rest of the site ---------- */
  const PROMPTS = [
    ["stock", "Check my stock", "How much stock do I have left, and what should I restock first?"],
    ["attention", "What needs attention?", "Which of my products or orders need my attention right now?"],
    ["listing", "Improve a listing", "Please improve the title and description of this product so buyers understand it quickly. Keep every fact true."],
    ["sales", "Why are sales slow?", "Why might my sales be slow? Give me three simple things to try this week."],
    ["orders", "Reply to a customer", "A customer has a problem with their order. Help me write a polite reply. I will tell you what happened."],
    ["pricing", "Help me price", "Help me decide a fair price for this product."]
  ];
  const SVG = {
    send: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4l17.5-8.4a1 1 0 000-1.8L3.4 1.8a1 1 0 00-1.4 1.2L4 10l9 2-9 2-2 7.2a1 1 0 001.4 1.2z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    fresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v6h6"/><path d="M5.6 15a8 8 0 100-6L4 10"/></svg>',
    go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };
  const hhmm = t => { try { return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
  /* The assistant may only send links that stay on JulaDirect (studio routes, or pages of this site). Anything else is dropped. */
  function safeLink(h) {
    h = String(h || "").trim(); if (!h) return null; if (/^#\/[a-z0-9_\-/?=&%.]*$/i.test(h)) return h;
    try {
      const u = new URL(h, location.origin + "/"), own = u.origin === location.origin || /(^|\.)juladirect\.(pages\.dev|com|gm)$/i.test(u.hostname);
      return own && /^https?:$/.test(u.protocol) ? u.href : null;
    } catch (e) { return null; }
  }
  function ensureCss() { if (!document.getElementById("msCss")) { const l = document.createElement("link"); l.id = "msCss"; l.rel = "stylesheet"; l.href = "../css/jd-messages.css?v=10"; document.head.appendChild(l); } }

  async function chat(el, store, plan) {
    ensureCss(); el.innerHTML = U.skel(2);
    const S = await shop(store, plan); let msgs = load(), busy = false, pid = null, attach = null;
    const qs = new URLSearchParams(location.hash.split("?")[1] || ""); if (qs.get("product") && S.byId.has(qs.get("product"))) { pid = attach = qs.get("product"); }
    const prod = () => pid ? S.byId.get(pid) : null;
    const productCtx = p => p && { id: p.id, title: p.title, description: p.description || "", price: p.price, currency: p.currency || "GMD", stock: p.stock, status: p.status, category_id: p.category_id || null, condition: p.condition || null, sales: p.sales_count || 0, views: p.views_count || 0 };
    const card = (p, mine) => '<div class="sxa-lc"><div class="sxa-lc__img">' + U.thumb(p.main_image, p.title) + '</div><div class="sxa-lc__t"><strong>' + esc(p.title || "Untitled") + "</strong><b>" + U.money(p.price) + "</b><small" + (p.stock === 0 ? ' class="bad"' : "") + ">" + (p.stock === 0 ? "Out of stock" : p.stock + " in stock") + "</small></div>" +
      '<div class="sxa-lc__b"><a href="#/add?id=' + encodeURIComponent(p.id) + '">Edit</a>' + (p.status === "approved" ? '<a href="../product.html?id=' + encodeURIComponent(p.id) + '" target="_blank" rel="noopener">View on site</a>' : "") + "</div></div>";
    const bubble = (m, i, isLast) => {
      const out = m.role === "user", col = [];
      if (out && m.listing && S.byId.get(m.listing)) col.push(card(S.byId.get(m.listing)));
      if (m.content) col.push('<div class="ms-b">' + fmt(m.content) + "</div>");
      if (!out) {
        (m.listings || []).map(id => S.byId.get(id)).filter(Boolean).slice(0, 4).forEach(p => col.push(card(p)));
        const links = (m.links || []).map(l => ({ label: String(l && l.label || "").slice(0, 60), href: safeLink(l && l.href) })).filter(l => l.label && l.href).slice(0, 5);
        if (links.length) col.push('<div class="sxa-links">' + links.map(l => '<a class="sxa-ln" href="' + esc(l.href) + '"' + (/^#/.test(l.href) ? "" : ' target="_blank" rel="noopener"') + "><span>" + esc(l.label) + "</span>" + SVG.go + "</a>").join("") + "</div>");
        if (m.proposal && m.proposal.fields) {
          const p = S.byId.get(m.proposal.product_id) || prod() || {}, f = m.proposal.fields;
          col.push('<div class="sxa-prop"><b>Suggested listing</b>' + ["title", "description"].filter(k => f[k]).map(k => '<div class="sxa-prop__f"><small>' + (k === "title" ? "Title" : "Description") + "</small><p>" + esc(f[k]) + "</p><details><summary>What you wrote</summary><p>" + esc(p[k] || "(empty)") + '</p></details><button type="button" class="sxa-mini" data-copy="' + i + ":" + k + '">Copy ' + k + "</button></div>").join("") +
            (m.proposal.notes && m.proposal.notes.length ? '<ul class="sxa-prop__n">' + m.proposal.notes.map(n => "<li>" + esc(n) + "</li>").join("") + "</ul>" : "") +
            (p.id ? '<a class="sxa-mini sxa-mini--go" href="#/add?id=' + encodeURIComponent(p.id) + '">Open the product to paste it in</a>' : "") + "</div>");
        }
        if (isLast && m.suggestions && m.suggestions.length) col.push('<div class="sxa-sug">' + m.suggestions.slice(0, 4).map(x => '<button type="button" data-s="' + esc(x) + '">' + esc(x) + "</button>").join("") + "</div>");
      }
      const side = out ? '<span class="ms-sp"></span>' : '<div class="ms-av ms-av--ai">' + ICON + "</div>";
      const body = '<div class="ms-m__col' + (m.notice ? " sxa-notice" : "") + '">' + col.join("") + '<div class="ms-t">' + (m.t ? hhmm(m.t) : "") + "</div></div>";
      return '<div class="ms-m ' + (out ? "out" : "in") + ' is-first is-last">' + (out ? body + side : side + body) + "</div>";
    };
    el.innerHTML = '<div class="ms-page sxa-ms"><div class="ms-shell sxa-shell"><section class="ms-chat"><div class="ms-active">' +
      '<header class="ms-bar"><div class="ms-av ms-av--ai">' + ICON + '</div><div class="ms-who"><strong class="ms-who__n"><span>JulaAI</span></strong><span class="ms-who__s"><i></i>Shop assistant · ' + esc(PLAN_NAME[plan] || "Paid") + ' plan</span></div><div class="ms-bar__acts"><button class="ms-ib" id="sxaClear" type="button" aria-label="Start a new chat" title="New chat">' + SVG.fresh + "</button></div></header>" +
      '<div class="ms-area" id="sxaArea"><div class="ms-flow" id="sxaFlow" aria-live="polite"></div></div>' +
      '<div class="sxa-quickrow" id="sxaQuick">' + PROMPTS.map(p => '<button type="button" data-q="' + p[0] + '">' + p[1] + "</button>").join("") + "</div>" +
      '<div class="sxa-pick" id="sxaPick" hidden></div>' +
      '<form class="ms-comp" id="sxaForm" autocomplete="off"><div class="sxa-tray" id="sxaTray" hidden></div>' +
      '<button class="ms-sq" id="sxaAttach" type="button" aria-label="Send JulaAI one of your listings" aria-expanded="false" title="Send a listing">' + SVG.plus + "</button>" +
      '<div class="ms-field"><textarea id="sxaIn" rows="1" maxlength="1500" placeholder="Ask JulaAI about your shop" aria-label="Message JulaAI"></textarea></div>' +
      '<button class="ms-send" id="sxaSend" type="submit" aria-label="Send">' + SVG.send + "</button></form>" +
      '<p class="sxa-note">JulaAI can make mistakes. Check important details before you change a price or tell a customer something.</p></div></section></div></div>';
    const flow = $("#sxaFlow", el), area = $("#sxaArea", el), inp = $("#sxaIn", el), tray = $("#sxaTray", el), pick = $("#sxaPick", el);
    const paintTray = () => { const p = attach && S.byId.get(attach); tray.hidden = !p; tray.innerHTML = p ? card(p) + '<button type="button" class="sxa-tray__x" id="sxaDetach" aria-label="Remove listing">' + SVG.x + "</button>" : ""; U.hydrate(tray); };
    const paint = () => {
      flow.innerHTML = msgs.length ? '<div class="ms-day">Today</div>' + msgs.map((m, i) => bubble(m, i, i === msgs.length - 1)).join("") + (busy ? '<div class="ms-m in is-first is-last"><div class="ms-av ms-av--ai">' + ICON + '</div><div class="ms-m__col"><div class="ms-b ms-typing" aria-label="JulaAI is typing"><i></i><i></i><i></i></div></div></div>' : "") :
        '<div class="ms-start"><div class="ms-empty__logo sxa-logo">' + ICON + "</div><strong>How can I help with your shop today?</strong><span>Ask about stock, orders or a listing. Tap + to send me one of your products, and I can send listings and links back to you.</span></div>";
      U.hydrate(flow); area.scrollTop = area.scrollHeight;
    };
    async function send(text, why) {
      text = String(text || "").trim(); if (!text || busy) return;
      if ((why === "listing" || why === "pricing") && !prod()) { openPick("Which product is this about?"); return; }
      const m = { role: "user", content: text, t: Date.now() }; if (attach && S.byId.get(attach)) m.listing = attach;
      pid = attach || pid; msgs.push(m); inp.value = ""; inp.style.height = ""; attach = null; busy = true; $("#sxaSend", el).disabled = true; paintTray(); paint();
      try {
        const res = await window.JulaAI.ask({ intent: why || "chat", messages: msgs.slice(-12).map(x => ({ role: x.role, content: x.content, listing_id: x.listing || null })), product: productCtx(prod()), context: S.context, language: "en" });
        msgs.push({ role: "assistant", t: Date.now(), content: String((res && res.reply) || ""), suggestions: res && res.suggestions || [], proposal: res && res.proposal || null, listings: res && res.listings || [], links: res && res.links || [] });
        if (!msgs[msgs.length - 1].content && !msgs[msgs.length - 1].listings.length && !msgs[msgs.length - 1].links.length && !msgs[msgs.length - 1].proposal) msgs[msgs.length - 1].content = "I don't have an answer for that yet.";
      } catch (e) {
        const off = e && e.code === "NOT_CONNECTED";
        msgs.push({ role: "assistant", notice: true, t: Date.now(), content: off ? "**JulaAI isn't switched on yet.**\nYour question is saved here. Once it is connected you can ask again and it will answer from your own shop." : e && e.code === "PLAN" ? "JulaAI is part of the Starter plan and above." : "Sorry, I couldn't answer just now. " + U.errMsg(e) });
      }
      busy = false; $("#sxaSend", el).disabled = false; keep(msgs); paint(); inp.focus();
    }
    function openPick(title) {
      const items = S.products.slice(0, 60);
      pick.innerHTML = '<div class="sxa-pick__h"><b>' + esc(title || "Send a listing to JulaAI") + '</b><button type="button" id="sxaPickX" aria-label="Close">' + SVG.x + "</button></div>" +
        (items.length ? items.map(p => '<button type="button" class="sxa-pick__i" data-pick="' + esc(p.id) + '"><span class="sxa-pick__img">' + U.thumb(p.main_image, p.title) + "</span><span><b>" + esc(p.title || "Untitled") + "</b><small>" + U.money(p.price) + " · " + (p.stock === 0 ? "out of stock" : p.stock + " in stock") + "</small></span></button>").join("") : '<p class="sxa-pick__e">You have no products yet. Add one first and JulaAI can help with it.</p>');
      pick.hidden = false; U.hydrate(pick); $("#sxaAttach", el).setAttribute("aria-expanded", "true");
    }
    const closePick = () => { pick.hidden = true; $("#sxaAttach", el).setAttribute("aria-expanded", "false"); };
    el.addEventListener("click", e => {
      const q = e.target.closest("[data-q]"), s = e.target.closest("[data-s]"), c = e.target.closest("[data-copy]"), pk = e.target.closest("[data-pick]");
      if (q) { const p = PROMPTS.find(x => x[0] === q.dataset.q); send(p[2], p[0]); }
      else if (s) send(s.dataset.s);
      else if (pk) { attach = pk.dataset.pick; pid = attach; closePick(); paintTray(); const g = $("#sxaIn", el); if (!g.value.trim()) g.placeholder = "Say what you want to do with it"; g.focus(); }
      else if (c) { const [i, k] = c.dataset.copy.split(":"), t = msgs[+i] && msgs[+i].proposal && msgs[+i].proposal.fields[k]; if (t && navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast("Copied", "good"), () => toast("Couldn't copy. Select the text and copy it.", "bad")); }
      else if (e.target.closest("#sxaDetach")) { attach = null; paintTray(); }
      else if (e.target.closest("#sxaAttach")) { pick.hidden ? openPick() : closePick(); }
      else if (e.target.closest("#sxaPickX")) closePick();
      else if (e.target.closest("#sxaClear")) { msgs = []; attach = null; pid = null; keep(msgs); paintTray(); paint(); }
    });
    $("#sxaForm", el).addEventListener("submit", e => { e.preventDefault(); send(inp.value || (attach ? "Please look at this listing." : "")); });
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#sxaForm", el).requestSubmit(); } });
    inp.addEventListener("input", () => { inp.style.height = "auto"; inp.style.height = Math.min(inp.scrollHeight, 100) + "px"; });
    paintTray(); paint();
  }

  SX.register("ai", "JulaAI", async function (el) {
    el.innerHTML = U.skel(2);
    const [plan, st] = await Promise.all([planKey(), D.client().from("stores").select("name,is_verified").eq("seller_id", D.user().id).maybeSingle().then(r => r.data).catch(() => null)]);
    if (!PAID[plan]) locked(el, plan); else await chat(el, st, plan);
  });
})();
