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

  async function planKey() {
    try { const { data } = await D.client().from("stores").select("plan_key").eq("seller_id", D.user().id).maybeSingle(); return (data && data.plan_key) || "quick_sell"; }
    catch (e) { return "quick_sell"; }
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
    el.innerHTML = '<div class="sxa-lock"><div class="sxa-lock__hero"><span class="sxa-orb">' + ICON + '</span><h1>Meet JulaAI</h1><p>Your own shop assistant. Ask it about your stock, your orders and your listings, and get answers in seconds.</p>' +
      '<span class="sxa-plan">You are on the ' + esc(PLAN_NAME[plan] || "Quick Sell") + " plan. JulaAI comes with Starter and above.</span></div>" +
      '<div class="sxa-feat">' + [
        ["How much stock is left?", "It checks every product and tells you what to restock first."],
        ["Make my listing better", "Pick a product and it rewrites the title and description so buyers understand it faster."],
        ["Help with an order problem", "Get a polite, clear reply ready to send to a customer."],
        ["Why are my sales slow?", "It looks at your shop and suggests three things to try this week."]
      ].map(f => '<div class="sxa-feat__i"><b>' + f[0] + "</b><span>" + f[1] + "</span></div>").join("") + "</div>" +
      '<div class="sxa-chat sxa-chat--preview" aria-hidden="true"><div class="sxa-m sxa-m--me">How much stock do I have left?</div><div class="sxa-m sxa-m--ai"><b>3 products are running low.</b><br>Ankara dress has 2 left and the phone charger has 1. I would restock these first.</div></div>' +
      '<div class="sxa-cta"><a class="sx-btn sx-btn--primary" href="#/messages?support=sellers">Ask Seller Support about upgrading</a><a class="sx-btn" href="#/overview">Back to overview</a></div></div>';
  }

  /* ---------- chat ---------- */
  const PROMPTS = [
    ["stock", "Check my stock", "How much stock do I have left, and what should I restock first?"],
    ["attention", "What needs attention?", "Which of my products or orders need my attention right now?"],
    ["listing", "Improve a listing", "Please improve the title and description of this product so buyers understand it quickly. Keep every fact true."],
    ["sales", "Why are sales slow?", "Why might my sales be slow? Give me three simple things to try this week."],
    ["orders", "Reply to a customer", "A customer has a problem with their order. Help me write a polite reply. I will tell you what happened."],
    ["pricing", "Help me price", "Help me decide a fair price for this product."]
  ];
  async function chat(el, store, plan) {
    el.innerHTML = U.skel(2);
    const S = await shop(store, plan); let msgs = load(), busy = false, pid = null, intent = "chat";
    const qs = new URLSearchParams(location.hash.split("?")[1] || ""); if (qs.get("product") && S.byId.has(qs.get("product"))) { pid = qs.get("product"); intent = "listing"; }
    const prod = () => pid ? S.byId.get(pid) : null;
    const productCtx = p => p && { id: p.id, title: p.title, description: p.description || "", price: p.price, currency: p.currency || "GMD", stock: p.stock, status: p.status, category_id: p.category_id || null, condition: p.condition || null, sales: p.sales_count || 0, views: p.views_count || 0 };
    const opts = '<option value="">No product selected</option>' + S.products.map(p => '<option value="' + esc(p.id) + '"' + (p.id === pid ? " selected" : "") + ">" + esc(p.title || "Untitled") + "</option>").join("");
    el.innerHTML = '<div class="sxa"><header class="sxa-head"><span class="sxa-orb sxa-orb--s">' + ICON + '</span><div><h1>JulaAI</h1><p>Ask about your stock, orders and listings.</p></div><span class="sxa-plan sxa-plan--ok">' + esc(PLAN_NAME[plan] || "Paid") + ' plan</span></header>' +
      '<div class="sxa-quick" id="sxaQuick">' + PROMPTS.map(p => '<button type="button" class="sx-chip" data-q="' + p[0] + '">' + p[1] + "</button>").join("") + "</div>" +
      '<div class="sxa-ctx"><label for="sxaProd">Talking about</label><select id="sxaProd" class="sx-select">' + opts + '</select><button type="button" class="sx-btn sx-btn--sm" id="sxaClear">New chat</button></div>' +
      '<section class="sxa-chat" id="sxaLog" aria-live="polite"></section>' +
      '<form class="sxa-form" id="sxaForm"><textarea id="sxaIn" class="sx-textarea" rows="1" maxlength="1500" placeholder="Ask JulaAI anything about your shop"></textarea><button class="sx-btn sx-btn--primary" id="sxaSend" type="submit" aria-label="Send">Send</button></form>' +
      '<p class="sx-hint sxa-note">JulaAI can make mistakes. Check important details before you change a price or tell a customer something.</p></div>';
    const log = $("#sxaLog", el), inp = $("#sxaIn", el);
    const bubble = (m, i) => {
      if (m.role === "user") return '<div class="sxa-m sxa-m--me">' + esc(m.content).replace(/\n/g, "<br>") + "</div>";
      let h = '<div class="sxa-m sxa-m--ai' + (m.notice ? " sxa-m--notice" : "") + '">' + fmt(m.content);
      if (m.proposal && m.proposal.fields) {
        const p = S.byId.get(m.proposal.product_id) || prod() || {}, f = m.proposal.fields;
        h += '<div class="sxa-prop"><b>Suggested listing</b>' + ["title", "description"].filter(k => f[k]).map(k => '<div class="sxa-prop__f"><small>' + (k === "title" ? "Title" : "Description") + '</small><p>' + esc(f[k]) + '</p><details><summary>What you wrote</summary><p>' + esc(p[k] || "(empty)") + '</p></details><button type="button" class="sx-btn sx-btn--sm" data-copy="' + i + ":" + k + '">Copy</button></div>').join("") +
          (m.proposal.notes && m.proposal.notes.length ? '<ul class="sxa-prop__n">' + m.proposal.notes.map(n => "<li>" + esc(n) + "</li>").join("") + "</ul>" : "") +
          (p.id ? '<a class="sx-btn sx-btn--primary sx-btn--sm" href="#/add?id=' + encodeURIComponent(p.id) + '">Open the product to paste it in</a>' : "") + "</div>";
      }
      if (m.suggestions && m.suggestions.length && i === msgs.length - 1) h += '<div class="sxa-sug">' + m.suggestions.slice(0, 4).map(s => '<button type="button" class="sx-chip" data-s="' + esc(s) + '">' + esc(s) + "</button>").join("") + "</div>";
      return h + "</div>";
    };
    const paint = () => {
      log.innerHTML = msgs.length ? msgs.map(bubble).join("") + (busy ? '<div class="sxa-m sxa-m--ai sxa-typing" aria-label="JulaAI is typing"><i></i><i></i><i></i></div>' : "") :
        '<div class="sxa-empty"><span class="sxa-orb">' + ICON + "</span><b>How can I help with your shop today?</b><span>Tap a question above, or type your own. To work on one product, choose it in “Talking about”.</span></div>";
      log.scrollTop = log.scrollHeight;
    };
    async function send(text, why) {
      text = String(text || "").trim(); if (!text || busy) return;
      if ((why === "listing" || why === "pricing") && !prod()) { toast("Choose a product in “Talking about” first.", "bad"); return $("#sxaProd", el).focus(); }
      msgs.push({ role: "user", content: text }); inp.value = ""; inp.style.height = ""; busy = true; $("#sxaSend", el).disabled = true; paint();
      try {
        const res = await window.JulaAI.ask({ intent: why || intent || "chat", messages: msgs.slice(-12).map(m => ({ role: m.role, content: m.content })), product: productCtx(prod()), context: S.context, language: "en" });
        msgs.push({ role: "assistant", content: String((res && res.reply) || "I don't have an answer for that yet."), suggestions: res && res.suggestions || [], proposal: res && res.proposal || null });
      } catch (e) {
        const off = e && e.code === "NOT_CONNECTED";
        msgs.push({ role: "assistant", notice: true, content: off ? "**JulaAI isn't switched on yet.**\nYour question is saved here. Once it is connected you can ask again and it will answer from your own shop." : e && e.code === "PLAN" ? "JulaAI is part of the Starter plan and above." : "Sorry, I couldn't answer just now. " + U.errMsg(e) });
      }
      busy = false; $("#sxaSend", el).disabled = false; intent = "chat"; keep(msgs); paint(); inp.focus();
    }
    el.addEventListener("click", e => {
      const q = e.target.closest("[data-q]"), s = e.target.closest("[data-s]"), c = e.target.closest("[data-copy]");
      if (q) { const p = PROMPTS.find(x => x[0] === q.dataset.q); send(p[2], p[0]); }
      else if (s) send(s.dataset.s);
      else if (c) { const [i, k] = c.dataset.copy.split(":"), t = msgs[+i] && msgs[+i].proposal && msgs[+i].proposal.fields[k]; if (t && navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast("Copied", "good"), () => toast("Couldn't copy. Select the text and copy it.", "bad")); }
      else if (e.target.closest("#sxaClear")) { msgs = []; keep(msgs); paint(); }
    });
    $("#sxaProd", el).addEventListener("change", e => { pid = e.target.value || null; });
    $("#sxaForm", el).addEventListener("submit", e => { e.preventDefault(); send(inp.value); });
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(inp.value); } });
    inp.addEventListener("input", () => { inp.style.height = "auto"; inp.style.height = Math.min(inp.scrollHeight, 140) + "px"; });
    paint();
  }

  SX.register("ai", "JulaAI", async function (el) {
    el.innerHTML = U.skel(2);
    const [plan, st] = await Promise.all([planKey(), D.client().from("stores").select("name,is_verified").eq("seller_id", D.user().id).maybeSingle().then(r => r.data).catch(() => null)]);
    if (!PAID[plan]) locked(el, plan); else await chat(el, st, plan);
  });
})();
