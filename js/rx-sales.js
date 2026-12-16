/* Restaurant Studio extras: Sales report, Settings & help, install, first-visit tour. Uses window.RX from rx-app.js. */
(function () {
  "use strict";
  const R = () => window.RX, esc = s => R().esc(s), money = n => R().money(n), $ = (s, r) => (r || document).querySelector(s);
  const SA = { days: 30, data: null, local: false, busy: false };
  const csvCell = v => { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

  /* ---------- sales ---------- */
  function localReport(days) {
    const S = R().S, since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    const list = S.orders.filter(o => new Date(o.created_at) >= since), live = list.filter(o => o.status !== "cancelled");
    const byDay = {}; live.forEach(o => { const k = new Date(o.created_at).toDateString(); (byDay[k] = byDay[k] || { n: 0, s: 0 }); byDay[k].n++; byDay[k].s += Number(o.total); });
    const dd = []; for (let i = days - 1; i >= 0; i--) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); const v = byDay[d.toDateString()] || { n: 0, s: 0 }; dd.push({ day: d.toISOString(), orders: v.n, sales: v.s }); }
    const top = {}; live.forEach(o => (Array.isArray(o.items) ? o.items : []).forEach(i => { const q = Number(i.quantity || i.qty || 1), k = i.name || "Item"; (top[k] = top[k] || { name: k, qty: 0, sales: 0 }); top[k].qty += q; top[k].sales += q * Number(i.price || 0); }));
    const hrs = [...Array(24)].map((_, h) => ({ h, orders: live.filter(o => new Date(o.created_at).getHours() === h).length }));
    return { days: dd, top: Object.values(top).sort((a, b) => b.qty - a.qty).slice(0, 8), hours: hrs, totals: { orders: live.length, sales: live.reduce((a, o) => a + Number(o.total), 0), cancelled: list.length - live.length, delivery: live.filter(o => o.fulfilment === "delivery").length, pickup: live.filter(o => o.fulfilment === "pickup").length, avg_prep_minutes: null } };
  }
  async function load() {
    if (SA.busy) return; SA.busy = true; const S = R().S; let d = null; SA.local = false;
    try { if (!S.r || R().F.isDemo()) throw new Error("demo"); const c = await R().F.client(), { data, error } = await c.rpc("restaurant_sales_report", { p_restaurant: S.r.id, p_days: SA.days }); if (error || !data) throw error || new Error("none"); d = data; }
    catch (e) { d = localReport(SA.days); SA.local = true; }
    SA.data = d; SA.busy = false; paintBody();
  }
  const dlabel = s => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  function paintBody() {
    const el = $("#rx-sbody"); if (!el || !SA.data) return; const d = SA.data, t = d.totals || {}, days = d.days || [], mx = Math.max(1, ...days.map(x => Number(x.sales))), top = d.top || [], tm = Math.max(1, ...top.map(x => Number(x.qty))), hrs = d.hours || [], hm = Math.max(1, ...hrs.map(x => Number(x.orders)));
    const orders = Number(t.orders) || 0, sales = Number(t.sales) || 0, canc = Number(t.cancelled) || 0, pk = hrs.reduce((a, b) => Number(b.orders) > Number(a.orders) ? b : a, { h: 0, orders: 0 });
    const del = Number(t.delivery) || 0, pu = Number(t.pickup) || 0, tot = Math.max(1, del + pu), F = R().FI;
    el.innerHTML = `${SA.local ? `<div class="rx-banner rx-banner--pending">${F("clock", 22)}<div>Showing your most recent ${R().S.orders.length} orders. The full report switches on after JulaDirect applies the latest update.</div></div>` : ""}
    <div class="rx-kpis"><div class="rx-kpi rx-kpi--hot"><small>Sales</small><b>${money(sales)}</b></div><div class="rx-kpi"><small>Orders</small><b>${orders}</b></div><div class="rx-kpi"><small>Average order</small><b>${orders ? money(sales / orders) : "–"}</b></div><div class="rx-kpi"><small>Declined or cancelled</small><b>${canc}</b><span>${orders + canc ? Math.round(canc / (orders + canc) * 100) + "%" : ""}</span></div></div>
    <div class="rx-card"><h2>Sales per day</h2><div class="rx-bars rx-bars--tall">${days.map((x, k) => `<div title="${esc(dlabel(x.day))}: ${money(x.sales)} · ${x.orders} order${x.orders === 1 ? "" : "s"}"><i style="height:${Math.max(2, Number(x.sales) / mx * 100)}%" class="${k === days.length - 1 ? "now" : ""}"></i></div>`).join("")}</div><div class="rx-axis"><span>${days.length ? dlabel(days[0].day) : ""}</span><span>Today</span></div></div>
    <div class="rx-cols"><div class="rx-card"><h2>Best sellers</h2><p class="sub">Most ordered meals in this period.</p>${top.length ? `<ol class="rx-best">${top.map((x, k) => `<li><span class="n">${k + 1}</span><div><b>${esc(x.name)}</b><div class="rx-meter"><i style="width:${Math.max(4, Number(x.qty) / tm * 100)}%"></i></div></div><span class="v"><b>${Number(x.qty)}</b> sold<small>${money(x.sales)}</small></span></li>`).join("")}</ol>` : R().empty("utensils", "No orders in this period yet.")}</div>
    <div><div class="rx-card"><h2>Busiest hours</h2><p class="sub">${pk.orders ? "Most orders come in around <b>" + String(pk.h).padStart(2, "0") + ":00</b>. Have your kitchen ready." : "No orders yet."}</p><div class="rx-heat">${hrs.map(x => `<i title="${String(x.h).padStart(2, "0")}:00 · ${x.orders} order${x.orders === 1 ? "" : "s"}" style="--a:${Number(x.orders) ? 0.15 + 0.85 * Number(x.orders) / hm : 0}"></i>`).join("")}</div><div class="rx-axis"><span>00:00</span><span>12:00</span><span>23:00</span></div></div>
    <div class="rx-card"><h2>Delivery or pickup</h2><div class="rx-split"><i style="width:${Math.round(del / tot * 100)}%"></i></div><div class="rx-row" style="justify-content:space-between;margin-top:8px"><span><b>${del}</b> delivery</span><span><b>${pu}</b> pickup</span></div>${t.avg_prep_minutes ? `<p class="sub" style="margin:12px 0 0">Average time to get an order ready: <b>${t.avg_prep_minutes} min</b></p>` : ""}</div></div></div>`;
  }
  function sales() {
    return `<div class="rx-row rx-ohead"><div class="rx-chips">${[[7, "7 days"], [30, "30 days"], [90, "90 days"]].map(r => `<button type="button" class="rx-chip" data-range="${r[0]}" aria-pressed="${SA.days === r[0]}">${r[1]}</button>`).join("")}</div><span class="rx-sp"></span><button class="rx-btn rx-btn--soft rx-btn--sm" type="button" data-export>Export orders (CSV)</button></div><div id="rx-sbody"><div class="rx-empty">Loading your sales…</div></div>`;
  }
  function exportCsv() {
    const S = R().S, rows = [["Order", "Date", "Status", "Type", "Customer", "Phone", "Items", "Total"]].concat(S.orders.map(o => [o.code, new Date(o.created_at).toISOString(), o.status, o.fulfilment, o.customer_name, o.customer_phone, (Array.isArray(o.items) ? o.items : []).map(i => (i.quantity || i.qty || 1) + "x " + i.name).join("; "), o.total]));
    const blob = new Blob(["﻿" + rows.map(r => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }), a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "orders-" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); R().toast("Orders exported");
  }

  /* ---------- settings & help ---------- */
  let installEvt = null; window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; });
  const sw = (k, label, sub, on) => `<label class="rx-setrow"><span><b>${label}</b><small>${sub}</small></span><button type="button" class="rx-sw" role="switch" aria-checked="${!!on}" data-rxset="${k}"></button></label>`;
  function more() {
    const r = R(), F = r.FI, S = r.S, dark = document.documentElement.classList.contains("dark"), P = r.pref;
    const link = (href, ic, t, sub) => `<a class="rx-linkrow" href="${href}">${F(ic, 24)}<span><b>${t}</b><small>${sub}</small></span>${F("arrow", 18)}</a>`;
    const inst = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? "" : installEvt ? `<div class="rx-card rx-install"><div><b>Install Restaurant Studio</b><small>Opens full screen like an app and works better on a kitchen tablet.</small></div><button class="rx-btn" type="button" data-rxinstall>Install</button></div>` : /iphone|ipad|ipod/i.test(navigator.userAgent) ? `<div class="rx-card rx-install"><div><b>Add to your home screen</b><small>Tap Share, then "Add to Home Screen" to use this like an app.</small></div></div>` : "";
    return `<div class="rx-card rx-id"><span class="rx-av">${F("chef", 26)}</span><div><h2 style="margin:0">${esc(S.r.name)}</h2><small>${S.r.status === "approved" ? "Approved restaurant" : S.r.status === "suspended" ? "Suspended" : "Waiting for approval"}</small></div></div>
    <div class="rx-card rx-links">${link("#/gifts", "wallet", "Gift cards", "Redeem cards and see what you're owed")}${link("#/profile", "store", "Restaurant profile", "Photos, hours, delivery and prices")}${link("../messages.html?support=restaurants", "chat", "Restaurant Support", "Chat with the JulaDirect team")}${link("../restaurant-gift-cards.html", "spark", "How gift cards work", "A short guide for you and your staff")}${S.r.status === "approved" ? link("../restaurant.html?slug=" + encodeURIComponent(S.r.slug), "bowl", "Your public page", "See what customers see") : ""}</div>
    <div class="rx-card"><h2>Settings</h2>${sw("sound", "Sound for new orders", "A short beep when an order arrives", P.sound())}${sw("ring", "Keep ringing until accepted", "Repeats every few seconds so you never miss one", P.ring())}${sw("dark", "Dark mode", "Easier on the eyes in a dim kitchen", dark)}<div class="rx-setrow"><span><b>How this app works</b><small>Replay the quick tour</small></span><button class="rx-btn rx-btn--soft rx-btn--sm" type="button" data-rxtour>Replay</button></div></div>${inst}
    <div style="text-align:center;padding:4px 0 18px"><a class="rx-btn rx-btn--ghost" href="../index.html">← Back to JulaDirect</a></div>`;
  }

  /* ---------- tour ---------- */
  const STEPS = [
    { scene: "rx_orders", title: "Orders arrive here", text: "A sound plays and the order lights up. Accept it, say how long it will take, and move it along: cooking, ready, handed over. Late orders turn red." },
    { scene: "rx_menu", title: "Keep your menu honest", text: "Switch a meal off the moment it sells out so nobody orders something you can't make. Add photos: they bring more orders." },
    { scene: "ops_ai", title: "Kitchen mode for the pass", text: "On a tablet, tap Kitchen mode for a big, always-on order board. Press Esc to leave it." },
    { scene: "wallet", title: "Gift cards and sales", text: "Redeem JulaDirect Restaurant Gift Cards at your counter, and watch your sales, best sellers and busiest hours in Sales." }
  ];
  const tour = force => { if (window.FWTour) window.FWTour.start("rx", STEPS, { force: !!force }); };
  let toured = false;
  function after(view) {
    if (view === "sales") load();
    if (!toured && view === "overview") { toured = true; setTimeout(() => tour(false), 1000); }
  }

  document.addEventListener("click", async e => {
    const t = e.target, rg = t.closest("[data-range]");
    if (rg) { SA.days = Number(rg.dataset.range); const m = $("#rx-sbody"); if (m) m.innerHTML = '<div class="rx-empty">Loading…</div>'; document.querySelectorAll("[data-range]").forEach(b => b.setAttribute("aria-pressed", b === rg)); return load(); }
    if (t.closest("[data-export]")) return exportCsv();
    if (t.closest("[data-rxtour]") || t.closest("#rx-help")) return tour(true);
    if (t.closest("[data-rxinstall]") && installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (er) { /* dismissed */ } installEvt = null; return R().paint(); }
    const st = t.closest("[data-rxset]"); if (st) {
      const k = st.dataset.rxset, on = st.getAttribute("aria-checked") !== "true"; st.setAttribute("aria-checked", on);
      if (k === "dark") { if (window.JDTheme) window.JDTheme.toggle(); return; }
      R().store.set(k === "sound" ? "jd-rx-sound" : "jd-rx-ring", on ? "1" : "0"); if (k === "sound" && on) R().beep();
    }
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../sw.js").catch(() => {});
  window.RXX = { sales, more, after, tour };
})();
