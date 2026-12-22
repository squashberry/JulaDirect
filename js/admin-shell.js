/* JulaDirect Admin shell for standalone pages.
   A standalone admin page (Finance, Catalogue, Refunds ...) only has to say which page it is:
     <body class="admin-page" data-admin-key="finance" data-admin-title="Finance">
   and load admin.css, admin-ui.css, admin-nav.js and this file. The sidebar, header, mobile menu, theme switch and
   the loading / empty / error look of its status line are then identical to the Admin Console. No iframes. */
(function () {
  "use strict";
  var body = document.body;
  var key = body.getAttribute("data-admin-key") || "";
  var item = window.AdminNav && AdminNav.find(key);
  var title = body.getAttribute("data-admin-title") || (item && item.t) || "Admin";
  if (!document.body.hasAttribute("data-admin-console")) document.documentElement.classList.add("admin-sub");

  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  var svg = function (p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var MOON = svg('<path d="M20 15.2A8.3 8.3 0 0 1 8.8 4a8.3 8.3 0 1 0 11.2 11.2Z"/>');
  var OUT = svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>');
  var MENU = svg('<path d="M4 7h16M4 12h16M4 17h16"/>');

  var CONSOLE = body.hasAttribute("data-admin-console");   /* inside the console the page is mounted by AdminEmbed; only the state helpers are needed */
  var app = null;
  if (!CONSOLE) {
    var app = h("div", "admin-application");
    app.innerHTML =
      '<header class="admin-mobile-header"><button id="adminMenuBtn" class="admin-icon-button" type="button" aria-label="Open navigation">' + MENU + '</button>' +
      '<div class="admin-mobile-brand"><strong>JulaDirect</strong><span>' + title + '</span></div>' +
      '<button id="apThemeMobile" class="admin-icon-button" type="button" aria-label="Toggle dark mode">' + MOON + '</button></header>' +
      '<aside id="adminSidebar" class="admin-sidebar">' +
        '<div class="admin-brand"><a href="../index.html" class="admin-brand-mark" aria-label="JulaDirect"><img src="../assets/logo-mark.png" alt="" width="39" height="39"></a><div><strong>JulaDirect</strong><span>ADMINISTRATION</span></div></div>' +
        '<div class="admin-current-user"><div id="adminAvatar" class="admin-avatar">A</div><div class="admin-current-user-copy"><strong id="adminName">Administrator</strong><span>Full platform access</span></div><i class="admin-online-dot"></i></div>' +
        '<nav id="adminNav" class="admin-nav" aria-label="Administration"></nav>' +
        '<div class="admin-sidebar-bottom"><button id="apTheme" class="admin-sidebar-action" type="button">' + MOON + '<span id="themeLabel">Dark mode</span></button>' +
        '<a href="../me.html" class="admin-sidebar-action">' + OUT + '<span>Return to JulaDirect</span></a></div>' +
      '</aside>' +
      '<div id="adminMobileBackdrop" class="admin-mobile-backdrop" hidden></div>' +
      '<main class="admin-main"><header class="admin-topbar"><div class="admin-breadcrumb"><span>JulaDirect</span><b>/</b><a href="index.html" style="color:inherit;text-decoration:none">Admin</a><b>/</b><strong>' + title + '</strong></div>' +
      '<div class="admin-top-actions"><a class="admin-top-action" href="index.html" aria-label="Back to the console" title="Back to the console" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none">' + svg('<path d="M15 18l-6-6 6-6"/>') + '</a>' +
      '<div class="admin-top-user"><div id="adminTopAvatar" class="admin-avatar">A</div><div><strong id="adminTopName">Administrator</strong><span>Control center</span></div></div></div></header>' +
      '<div class="admin-page-content"><div class="admin-sub-content"><div class="asc" id="adminSub"></div></div></div></main>';
    body.insertBefore(app, body.firstChild);
    AdminNav.render(document.getElementById("adminNav"), key, "page");

    var sidebar = document.getElementById("adminSidebar"), backdrop = document.getElementById("adminMobileBackdrop");
    document.getElementById("adminMenuBtn").addEventListener("click", function () { sidebar.classList.toggle("open"); backdrop.hidden = !sidebar.classList.contains("open"); });
    backdrop.addEventListener("click", function () { sidebar.classList.remove("open"); backdrop.hidden = true; });
    document.getElementById("apThemeMobile").addEventListener("click", function () { if (window.JDTheme) JDTheme.toggle(); });
    function syncLabel() { var l = document.getElementById("themeLabel"); if (l) l.textContent = document.documentElement.classList.contains("dark") ? "Light mode" : "Dark mode"; }
    new MutationObserver(syncLabel).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); syncLabel();
    var active = sidebar.querySelector(".admin-nav-item.active"); if (active && active.scrollIntoView) setTimeout(function () { try { active.scrollIntoView({ block: "center" }); } catch (e) {} }, 50);

    /* the signed-in admin's name (best effort, never blocks the page) */
    try {
      if (window.GamBasketAuth && GamBasketAuth.ready) GamBasketAuth.ready().then(function () { return GamBasketAuth.getSession(); }).then(function (r) {
        var s = r && (r.session || r), u = s && s.user; if (!u) return;
        var n = (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || (u.email || "").split("@")[0] || "Administrator";
        ["adminName", "adminTopName"].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = n; });
        ["adminAvatar", "adminTopAvatar"].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = (n[0] || "A").toUpperCase(); });
      }).catch(function () {});
    } catch (e) {}

  }

  /* ---------- loading / empty / error states ---------- */
  var ICON = {
    loading: svg('<circle cx="12" cy="12" r="9"/>'),
    error: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>'),
    empty: svg('<path d="M4 13l2.5-7h11L20 13v6H4Z"/><path d="M4 13h4.5l1 2h5l1-2H20"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>')
  };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function stateHTML(kind, text, sub, retry) {
    return '<span class="adm-state__ico">' + (ICON[kind] || ICON.info) + '</span><span class="adm-state__txt">' + esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span>" +
      (retry ? '<button class="b g" type="button" data-adm-retry>Try again</button>' : "");
  }
  function classify(t) {
    t = (t || "").trim();
    if (!t) return "";
    if (/^(checking|loading|opening|preparing|saving|working|sending|refreshing|verifying|please wait)/i.test(t)) return "loading";
    if (/not set up|isn.?t set up|apply (the|that)|migration|required|sign in|signed in|please sign|couldn.?t|could not|can.?t |cannot|error|fail|denied|unable|invalid|not allowed|forbidden|unauthori/i.test(t)) return "error";
    if (/^(nothing|no |there (is|are) no|none)/i.test(t)) return "empty";
    return "info";
  }
  function paintState(el) {
    if (el.__adm || (el.__html != null && el.innerHTML === el.__html)) return;   /* our own output: leave it alone */
    var raw = (el.textContent || "").trim();
    if (!raw) { el.className = el.className.replace(/\badm-state\S*/g, "").trim(); el.__html = null; return; }
    var kind = classify(raw); if (!kind) return;
    el.__adm = true;
    el.classList.remove("adm-state--loading", "adm-state--error", "adm-state--empty", "adm-state--info");
    el.classList.add("adm-state", "adm-state--" + kind);
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.innerHTML = stateHTML(kind, raw, "", kind === "error");
    el.__html = el.innerHTML;
    el.__adm = false;
  }
  /* every status line a page owns (#st, #status, form statuses) gets the same state look; wired once the page is parsed */
  function wireStates() {
    Array.prototype.forEach.call(document.querySelectorAll("#st, #status, #jd-announcement-status"), function (st) {
      if (st.__wired) return; st.__wired = true;
      new MutationObserver(function () { paintState(st); }).observe(st, { childList: true, characterData: true, subtree: true });
      st.addEventListener("click", function (e) { if (e.target.closest("[data-adm-retry]")) { if (window.AdminEmbed && AdminEmbed.reload) AdminEmbed.reload(); else location.reload(); } });
      paintState(st);
    });
  }

  /* public helpers for pages that render their own lists */
  window.AdminUI = {
    loading: function (el, text) { el.innerHTML = '<div class="adm-state adm-state--loading" role="status">' + stateHTML("loading", text || "Loading…") + '</div><div class="adm-sk" aria-hidden="true"><i></i><i></i><i></i></div>'; },
    empty: function (el, text, sub) { el.innerHTML = '<div class="adm-state adm-state--empty" role="status">' + stateHTML("empty", text || "Nothing here yet", sub) + "</div>"; },
    error: function (el, text, sub, retry) {
      el.innerHTML = '<div class="adm-state adm-state--error" role="alert">' + stateHTML("error", text || "Something went wrong", sub, !!retry) + "</div>";
      var b = el.querySelector("[data-adm-retry]"); if (b && retry) b.addEventListener("click", retry);
    },
    esc: esc
  };

  /* move the page's own content into the shell once the document is parsed (scripts stay where they are) */
  function adopt() {
    if (CONSOLE) { wireStates(); return; }
    var host = document.getElementById("adminSub"), keep = { SCRIPT: 1, STYLE: 1, LINK: 1, NOSCRIPT: 1 };
    Array.prototype.slice.call(body.childNodes).forEach(function (n) {
      if (n === app) return;
      if (n.nodeType === 1 && (keep[n.tagName] || n.classList.contains("adm-toast") || n.hasAttribute("data-admin-keep"))) return;
      if (n.nodeType === 1 && (n.classList.contains("ap-top") || (n.tagName === "HEADER" && /back to|control center/i.test(n.textContent)))) { n.remove(); return; }
      if (n.nodeType === 3 && !n.textContent.trim()) return;
      host.appendChild(n);
    });
    Array.prototype.forEach.call(host.querySelectorAll(".ap-top"), function (n) { n.remove(); });
    wireStates();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", adopt); else adopt();
  /* toasts, drawers and scrims that a page appends straight to <body> still get the admin look */
  if (!CONSOLE) new MutationObserver(function (list) {
    var host = document.getElementById("adminSub"); if (!host) return;
    list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
      if (n.nodeType !== 1 || n === app || n.parentNode !== body) return;
      if (/^(SCRIPT|STYLE|LINK|DIALOG|NOSCRIPT)$/.test(n.tagName)) return;
      if (n.classList.contains("jd-toast") || n.id === "jd-toast-host" || n.hasAttribute("data-admin-keep")) return;
      host.appendChild(n);
    }); });
  }).observe(body, { childList: true });
})();
