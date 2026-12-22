/* Admin Overview: greeting, period KPIs with change vs the previous period, real sales chart, money watch.
   Data comes from the admin_analytics_report RPC (the same one the Analytics page uses). */
(function () {
  "use strict";
  var C = window.AdminCharts, $ = function (id) { return document.getElementById(id); };
  var N = function (n) { return Number(n) || 0; }, D = function (n) { return "D " + Math.round(N(n)).toLocaleString("en-US"); }, I = function (n) { return N(n).toLocaleString("en-US"); };
  var esc = C ? C.esc : function (s) { return String(s == null ? "" : s); };
  var days = 30, busy = false, client = null;
  try { var saved = parseInt(localStorage.getItem("jd-admin-ov-days"), 10); if ([7, 30, 90].indexOf(saved) > -1) days = saved; } catch (e) {}

  function hello() {
    var h = new Date().getHours(), part = h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    var el = $("ovHello"); if (el) el.textContent = part;
    var d = $("ovDate"); if (d) d.textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    try { GamBasketAuth.getSession().then(function (r) {
      var u = r && ((r.session && r.session.user) || r.user); if (!u) return;
      var n = ((u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || (u.email || "").split("@")[0] || "").split(" ")[0];
      if (n && el) el.textContent = part + ", " + n[0].toUpperCase() + n.slice(1);
    }); } catch (e) {}
  }
  function seg() {
    var host = $("ovPer"); if (!host) return;
    host.innerHTML = [[7, "7 days"], [30, "30 days"], [90, "90 days"]].map(function (p) { return '<button type="button" data-d="' + p[0] + '" aria-pressed="' + (p[0] === days) + '">' + p[1] + "</button>"; }).join("");
  }
  function delta(a, b) {
    if (!b) return a ? '<span class="ov-d ov-d--new">New activity</span>' : '<span class="ov-d">No earlier period</span>';
    var p = Math.round((a - b) / b * 100);
    return '<span class="ov-d ' + (p > 0 ? "ov-d--up" : p < 0 ? "ov-d--down" : "") + '">' + (p > 0 ? "▲ " : p < 0 ? "▼ " : "") + Math.abs(p) + '% vs previous ' + days + ' days</span>';
  }
  function put(id, v, d) { var e = $(id); if (e) e.textContent = v; var x = $(id + "D"); if (x) x.innerHTML = d || ""; }
  function skeleton() { ["ovGross", "ovOrders", "ovUsers", "ovBuyers"].forEach(function (i) { var e = $(i); if (e) { e.textContent = "–"; var d = $(i + "D"); if (d) d.innerHTML = "&nbsp;"; } }); var c = $("mainChart"); if (c) c.innerHTML = '<div class="ov-sk"></div>'; var m = $("ovMoney"); if (m) m.innerHTML = '<div class="ov-sk ov-sk--s"></div>'; }
  function fail(msg) {
    var c = $("mainChart"); if (c) c.innerHTML = '<div class="ov-empty"><b>Sales chart unavailable</b><span>' + esc(msg) + '</span><button class="ov-btn" type="button" id="ovRetry">Try again</button></div>';
    var m = $("ovMoney"); if (m) m.innerHTML = '<div class="ov-empty"><span>Not available right now.</span></div>';
    var r = $("ovRetry"); if (r) r.onclick = load;
  }
  function money(py, gc, s) {
    var rows = [["Payouts waiting", I(py && py.pending_count) + " requests", D(py && py.pending_amount)], ["Paid out this period", "", D(py && py.paid_amount)], ["Refunded orders", I(s.refunded) + " orders", s.orders ? Math.round(N(s.refunded) / N(s.orders) * 100) + "% of orders" : "–"]];
    if (gc && !gc.error) rows.push(["Unspent gift cards", I(gc.active) + " active", D(gc.outstanding)]);
    return '<ul class="ov-list">' + rows.map(function (r) { return "<li><span>" + esc(r[0]) + (r[1] ? "<small>" + esc(r[1]) + "</small>" : "") + "</span><b>" + esc(r[2]) + "</b></li>"; }).join("") + "</ul>";
  }
  async function load() {
    if (busy || !client) return; busy = true; skeleton();
    try {
      var r = await client.rpc("admin_analytics_report", { p_days: days });
      if (r.error) throw r.error; var R = r.data || {}, s = R.summary || {}, u = R.users || {};
      if (s.error) throw new Error(s.error);
      put("ovGross", D(s.gross), delta(N(s.gross), N(s.gross_prev)));
      put("ovOrders", I(s.orders), delta(N(s.orders), N(s.orders_prev)));
      put("ovUsers", I(u.new), delta(N(u.new), N(u.new_prev)));
      put("ovBuyers", I(s.buyers), delta(N(s.buyers), N(s.buyers_prev)));
      var se = Array.isArray(R.series) ? R.series : [], ch = $("mainChart"), sub = $("ovChartSub"); if (sub) sub.textContent = "Last " + days + " days";
      if (ch) ch.innerHTML = se.some(function (d) { return N(d.orders) || N(d.gross); }) && C
        ? C.line({ labels: se.map(function (d) { return d.d; }), series: [{ name: "Sales (D)", values: se.map(function (d) { return N(d.gross); }) }], fmt: D, height: window.innerWidth < 600 ? 240 : 330, label: "Daily sales" }) +
          '<div class="ov-chart__foot"><span>' + I(s.paid) + " paid orders</span><span>Average order " + D(s.paid ? N(s.gross) / N(s.paid) : 0) + "</span><span>" + I(s.cancelled) + " cancelled</span></div>"
        : '<div class="ov-empty"><b>No sales in this period yet</b><span>Paid orders will appear here as they come in.</span></div>';
      var m = $("ovMoney"); if (m) m.innerHTML = money(R.payouts, R.giftcards, s);
    } catch (e) {
      var msg = String(e && e.message || e);
      fail(/Could not find the function|does not exist/i.test(msg) ? "Run the analytics migration (20261221090000) to switch this on." : /Admin access/i.test(msg) ? "This needs an administrator account." : msg.slice(0, 120));
    } finally { busy = false; }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("#ovPer [data-d]");
    if (b) { days = +b.dataset.d; try { localStorage.setItem("jd-admin-ov-days", days); } catch (x) {} seg(); load(); return; }
    if (e.target.closest("#refreshAll")) setTimeout(load, 50);
  });
  hello(); seg();
  (async function () { try { await GamBasketAuth.ready(); client = GamBasketAuth.getClient(); } catch (e) { return; } if (client) load(); })();
})();
