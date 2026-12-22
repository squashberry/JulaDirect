/* Mounts a standalone admin tool (Finance, Analytics, Catalogue ...) inside the Admin Console without leaving it.
   The tool's own page is fetched once, its content and scripts are placed in the console's "embed" section, so
   switching is instant, the sidebar never reloads, and the page behaves like any other console section.
   No iframes. Direct links to the standalone pages keep working (they use the same markup and the same shell). */
(function () {
  "use strict";
  var cache = {}, current = null, token = 0, loaded = {};
  var SKIP_SRC = /(config|supabase|auth-errors|auth-guard|admin-nav|admin-shell|admin-embed|jd-theme|jd-jelly|jd-appshell|admin\.js|admin-center)/;
  var SKIP_ID = { "jd-header": 1, "jd-footer": 1, "jd-bottomnav": 1 };
  function host() { return document.getElementById("adminEmbed"); }
  function abs(u) { return new URL(u, document.baseURI).href; }

  function loadScript(src) {
    var href = abs(src).replace(/\?.*$/, "");
    if (loaded[href] || document.querySelector('script[src^="' + src.replace(/\?.*$/, "") + '"]')) return Promise.resolve();
    return new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = src; s.onload = function () { loaded[href] = 1; ok(); }; s.onerror = function () { no(new Error("Could not load " + src)); };
      document.body.appendChild(s);
    });
  }
  function ensureStyle(href) {
    var base = href.replace(/\?.*$/, "");
    if (/admin\.css|admin-ui\.css|admin-center\.css/.test(base)) return;
    if (document.querySelector('link[rel="stylesheet"][href^="' + base + '"]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l);
  }
  function state(h, kind, msg, retry) {
    if (window.AdminUI) { var box = document.createElement("div"); h.innerHTML = ""; h.appendChild(box); AdminUI[kind](box, msg, "", retry); }
    else h.textContent = msg;
  }
  function loading(h) {
    h.innerHTML = '<div class="adm-state adm-state--loading" role="status"><span class="adm-state__ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg></span><span class="adm-state__txt">Opening…</span></div><div class="adm-sk" aria-hidden="true"><i></i><i></i><i></i></div>';
  }

  async function open(key, query) {
    var item = window.AdminNav && AdminNav.find(key), h = host();
    if (!item || !item.href || !h) return false;
    var my = ++token; current = { key: key, query: query || "" };
    loading(h);
    try { history.replaceState(null, "", "?page=" + encodeURIComponent(key) + (query ? "&" + query.replace(/^[?&]/, "") : "")); } catch (e) {}
    var text = cache[item.href];
    try {
      if (!text) { var r = await fetch(item.href, { credentials: "same-origin" }); if (!r.ok) throw new Error("This tool could not be opened (" + r.status + ")."); text = cache[item.href] = await r.text(); }
    } catch (e) { if (my === token) state(h, "error", e.message || "This tool could not be opened.", function () { open(key, query); }); return false; }
    if (my !== token) return false;

    var doc = new DOMParser().parseFromString(text, "text/html");
    Array.prototype.forEach.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (l) { ensureStyle(l.getAttribute("href")); });
    h.innerHTML = "";
    h.setAttribute("data-admin-key", key);
    if (h.parentNode) h.parentNode.setAttribute("data-admin-key", key);   /* page-specific rules are written as [data-admin-key=x] .asc */
    var scripts = [];
    Array.prototype.forEach.call(doc.head.querySelectorAll("style"), function (st) { h.appendChild(document.importNode(st, true)); });
    Array.prototype.forEach.call(doc.body.childNodes, function (n) {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1) return;
      if (n.tagName === "SCRIPT") { scripts.push(n); return; }
      if (n.tagName === "LINK") return;
      if (SKIP_ID[n.id] || n.classList.contains("ap-top") || n.classList.contains("jd-breadcrumb")) return;
      if (n.tagName === "HEADER" && /back to|control center/i.test(n.textContent)) return;
      Array.prototype.forEach.call(n.querySelectorAll("script"), function (s) { scripts.push(s); s.remove(); });
      h.appendChild(document.importNode(n, true));
    });
    /* the page may ask for ?tab=… etc. while it runs */
    try { for (var i = 0; i < scripts.length; i++) {
      if (my !== token) return false;
      var sc = scripts[i], src = sc.getAttribute("src");
      if (src) { if (!SKIP_SRC.test(src)) await loadScript(src); continue; }
      var code = sc.textContent; if (!code.trim()) continue;
      var run = document.createElement("script"); run.textContent = "{\n" + code + "\n}"; document.body.appendChild(run); run.remove();
    } } catch (e) { if (my === token) state(h, "error", "This tool hit a problem while opening.", function () { open(key, query); }); try { console.error(e); } catch (x) {} }
    return true;
  }

  function close() { token++; current = null; var h = host(); if (h) { h.innerHTML = ""; h.removeAttribute("data-admin-key"); if (h.parentNode) h.parentNode.removeAttribute("data-admin-key"); } }
  function reload() { if (current) open(current.key, current.query); }

  /* toasts, drawers and scrims a tool appends to <body> belong inside the tool's own styling scope */
  new MutationObserver(function (list) {
    var h = host(); if (!h || !current) return;
    list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
      if (n.nodeType === 1 && n.parentNode === document.body && /(^|\s)ap-/.test(n.className || "")) h.appendChild(n);
    }); });
  }).observe(document.body, { childList: true });

  window.AdminEmbed = { open: open, close: close, reload: reload, isEmbed: function (page) { return /^embed:/.test(page || ""); }, key: function (page) { return String(page).replace(/^embed:/, ""); } };
})();
