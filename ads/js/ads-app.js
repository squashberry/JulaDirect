/* JulaDirect Ads dashboard: router + boot. Views register themselves in ads-views.js / ads-wizard.js. */
(function () {
  "use strict";
  var A = window.Ads, $ = function (id) { return document.getElementById(id); };
  var App = window.AdsApp = { routes: [], adv: null };

  App.register = function (pattern, title, nav, fn) {
    var keys = [], re = new RegExp("^" + pattern.replace(/:([a-z]+)/g, function (_, k) { keys.push(k); return "([^/]+)"; }) + "$");
    App.routes.push({ re: re, keys: keys, title: title, nav: nav, fn: fn });
  };
  App.parse = function () {
    var h = location.hash.replace(/^#/, "") || "/overview", i = h.indexOf("?");
    return { path: i < 0 ? h : h.slice(0, i), q: new URLSearchParams(i < 0 ? "" : h.slice(i + 1)) };
  };
  App.go = function (hash) { if (location.hash === hash) route(); else location.hash = hash; };
  App.skel = function (n) { var o = ""; for (var i = 0; i < (n || 3); i++) o += '<div class="skel" style="height:' + (i ? 120 : 90) + 'px"></div>'; return o; };
  App.error = function (el, err, retry) {
    el.innerHTML = '<div class="card"><div class="empty"><h3>We couldn\'t load this</h3><p>' + A.esc(A.friendly(err)) + '</p><button class="btn btn--primary" type="button" id="retry">Try again</button></div></div>';
    $("retry").onclick = retry;
  };

  var NAV = [["nOv", "home", "Overview"], ["nCa", "list", "Campaigns"], ["nNe", "plus", "Create campaign"], ["nBi", "card", "Billing"], ["nGu", "book", "Guidelines"], ["nSe", "gear", "Settings"]];
  function paintNav() {
    NAV.forEach(function (n) { $(n[0]).innerHTML = A.icon(n[1]) + "<span>" + n[2] + "</span>"; });
    $("nBk").innerHTML = A.icon("shop") + "<span>JulaDirect marketplace</span>";
    $("out").innerHTML = A.icon("out") + "<span>Sign out</span>";
    var b = [["#/overview", "home", "Overview", "overview"], ["#/campaigns", "list", "Campaigns", "campaigns"], ["#/new", "plus", "Create", "new"], ["#/billing", "card", "Billing", "billing"], ["#/settings", "gear", "Settings", "settings"]];
    $("bnav").innerHTML = b.map(function (x) { return '<a href="' + x[0] + '" data-r="' + x[3] + '">' + A.icon(x[1]) + "<span>" + x[2] + "</span></a>"; }).join("");
    $("out").onclick = function () { A.signOut(); };
  }
  var token = 0;
  async function route() {
    var p = App.parse(), view = $("view"), match = null, params = {};
    for (var i = 0; i < App.routes.length; i++) { var m = App.routes[i].re.exec(p.path); if (m) { match = App.routes[i]; match.keys.forEach(function (k, j) { params[k] = decodeURIComponent(m[j + 1]); }); break; } }
    if (!match) { location.replace("#/overview"); return; }
    var mine = ++token;
    document.querySelectorAll("[data-r]").forEach(function (a) { if (a.getAttribute("data-r") === match.nav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $("pageT").textContent = match.title; document.title = match.title + " | JulaDirect Ads";
    $("barNew").hidden = match.nav === "new";
    view.innerHTML = '<div style="display:grid;gap:14px">' + App.skel(3) + "</div>";
    try { await match.fn(view, params, p.q, function () { return mine === token; }); }
    catch (e) { if (mine === token) App.error(view, e, route); }
    if (mine === token && !p.q.get("keepscroll")) { window.scrollTo(0, 0); }
  }

  async function boot() {
    var s = await A.requireAuth(); if (!s) return;
    paintNav();
    try { App.adv = await A.rpc("ads_ensure_advertiser"); }
    catch (e) {
      $("boot").hidden = true; $("shell").hidden = false;
      App.error($("view"), e, function () { location.reload(); }); return;
    }
    $("who").textContent = App.adv && App.adv.display_name || ""; $("boot").hidden = true; $("shell").hidden = false;
    window.addEventListener("hashchange", route); route();
  }
  A.client().then(function (c) { c.auth.onAuthStateChange(function (ev) { if (ev === "SIGNED_OUT") location.replace(A.base + "login.html"); }); }).catch(function () {});
  // Views register themselves in scripts loaded after this one, so start routing only once everything has loaded.
  if (document.readyState === "complete") boot(); else window.addEventListener("load", boot);
})();
