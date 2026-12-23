/* JulaDirect share sheet: copy link, WhatsApp, Facebook, X, Telegram, SMS, email and the phone's own share menu.
   JDShare.open({ title, text, url })  */
(function () {
  "use strict";
  if (window.JDShare) return;
  var P = {
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.500"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    check: '<path d="m5 12 4.500 4.500L19 7"/>',
    wa: '<path d="M4 20l1.300-4.200A8 8 0 1 1 8.300 19z"/><path d="M9 9.500c0 3 2.500 5.500 5.500 5.500l1-1.500-2-1-.8.800c-1-.4-1.800-1.200-2.200-2.200l.8-.8-1-2z"/>',
    fb: '<path d="M14 8h2.500V5H14a3.500 3.500 0 0 0-3.500 3.500V11H8v3h2.500v6h3v-6H16l.5-3h-3V8.500A.5.500 0 0 1 14 8Z"/>',
    x: '<path d="M5 5l14 14M19 5 5 19"/>',
    tg: '<path d="M20.500 4.500 3.500 11l5 2 2 6 3-4 4.500 3.500 2.500-14Z"/><path d="m8.500 13 8-5-5.500 7"/>',
    sms: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    more: '<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>'
  };
  var svg = function (n, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 22) + '" height="' + (s || 22) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[n] + "</svg>"; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var css = ".jdsh{position:fixed;inset:0;z-index:100000;display:grid;align-items:end;justify-items:center;background:rgba(7,17,43,.5);font-family:inherit}" +
    ".jdsh__card{width:100%;max-width:440px;background:#fff;color:#0a1a3f;border-radius:22px 22px 0 0;padding:10px 18px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(7,17,43,.25);animation:jdshIn .18s ease-out}" +
    "@keyframes jdshIn{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}" +
    ".jdsh__grab{width:42px;height:5px;border-radius:9px;background:#d7deeb;margin:0 auto 10px}" +
    ".jdsh__top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px}.jdsh__top h2{margin:0;font-size:18px}" +
    ".jdsh__x{width:40px;height:40px;border-radius:50%;border:0;background:#eef2f9;color:#0a1a3f;display:grid;place-items:center;cursor:pointer}" +
    ".jdsh__item{margin:0 0 14px;color:#5f6e86;font-size:14px;line-height:1.35;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}" +
    ".jdsh__link{display:flex;gap:8px;margin-bottom:16px}.jdsh__link input{flex:1;min-width:0;height:48px;border:1px solid #e1e7f2;border-radius:12px;padding:0 12px;background:#f6f8fc;color:#0a1a3f;font-size:14px}" +
    ".jdsh__copy{height:48px;padding:0 16px;border:0;border-radius:12px;background:#1f5bff;color:#fff;font:600 15px inherit;display:inline-flex;align-items:center;gap:8px;cursor:pointer}.jdsh__copy.ok{background:#0f9d58}" +
    ".jdsh__grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px 6px}.jdsh__a{display:grid;justify-items:center;gap:6px;padding:8px 2px;border:0;background:none;color:#0a1a3f;font:500 12.500px inherit;text-decoration:none;cursor:pointer;border-radius:12px}" +
    ".jdsh__a:hover,.jdsh__a:focus-visible{background:#f2f5fb;outline:0}.jdsh__a i{width:50px;height:50px;border-radius:50%;display:grid;place-items:center;color:#fff}" +
    "@media(min-width:640px){.jdsh{align-items:center}.jdsh__card{border-radius:20px;padding-top:18px}.jdsh__grab{display:none}}" +
    "html.dark .jdsh__card{background:#121c31;color:#e8edf7}html.dark .jdsh__x{background:#1d2a45;color:#e8edf7}html.dark .jdsh__link input{background:#0c1424;border-color:#25324d;color:#e8edf7}html.dark .jdsh__a{color:#e8edf7}html.dark .jdsh__a:hover{background:#1d2a45}html.dark .jdsh__item{color:#9aa8c2}";
  function openWin(u) { window.open(u, "_blank", "noopener,noreferrer"); }
  function open(o) {
    o = o || {}; var url = window.JD && window.JD.shareUrl ? window.JD.shareUrl(o.url || location.href) : (o.url || location.href), title = o.title || document.title, text = o.text || title;
    var msg = text + " " + url, enc = encodeURIComponent, last = document.activeElement;
    if (!document.getElementById("jdsh-css")) { var st = document.createElement("style"); st.id = "jdsh-css"; st.textContent = css; document.head.appendChild(st); }
    var old = document.getElementById("jdsh"); if (old) old.remove();
    var els = [
      ["WhatsApp", "wa", "#25a244", "https://wa.me/?text=" + enc(msg)],
      ["Facebook", "fb", "#1877f2", "https://www.facebook.com/sharer/sharer.php?u=" + enc(url)],
      ["X", "x", "#111827", "https://twitter.com/intent/tweet?text=" + enc(text) + "&url=" + enc(url)],
      ["Telegram", "tg", "#229ed9", "https://t.me/share/url?url=" + enc(url) + "&text=" + enc(text)],
      ["Message", "sms", "#16a34a", "sms:?&body=" + enc(msg)],
      ["Email", "mail", "#64748b", "mailto:?subject=" + enc(title) + "&body=" + enc(msg)]
    ];
    var root = document.createElement("div"); root.id = "jdsh"; root.className = "jdsh"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Share");
    root.innerHTML = '<div class="jdsh__card"><div class="jdsh__grab"></div><div class="jdsh__top"><h2>Share</h2><button type="button" class="jdsh__x" aria-label="Close">' + svg("close", 20) + "</button></div>" +
      '<p class="jdsh__item">' + esc(title) + '</p><div class="jdsh__link"><input readonly value="' + esc(url) + '" aria-label="Link"><button type="button" class="jdsh__copy">' + svg("copy", 18) + "<span>Copy</span></button></div>" +
      '<div class="jdsh__grid">' + els.map(function (e) { return '<a class="jdsh__a" target="_blank" rel="noopener noreferrer" href="' + esc(e[3]) + '"><i style="background:' + e[2] + '">' + svg(e[1], 24) + "</i>" + e[0] + "</a>"; }).join("") +
      (navigator.share ? '<button type="button" class="jdsh__a" data-more><i style="background:#475569">' + svg("more", 24) + "</i>More</button>" : "") + "</div></div>";
    document.body.appendChild(root);
    var close = function () { root.remove(); document.removeEventListener("keydown", key); try { last && last.focus(); } catch (e) {} };
    var key = function (e) { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", key);
    root.addEventListener("click", function (e) { if (e.target === root || e.target.closest(".jdsh__x")) close(); });
    var inp = root.querySelector("input"), cb = root.querySelector(".jdsh__copy");
    cb.onclick = function () {
      var done = function () { cb.classList.add("ok"); cb.querySelector("span").textContent = "Copied"; cb.querySelector("svg").outerHTML = svg("check", 18); setTimeout(close, 900); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { inp.select(); try { document.execCommand("copy"); done(); } catch (e) {} });
      else { inp.select(); try { document.execCommand("copy"); done(); } catch (e) {} }
    };
    var more = root.querySelector("[data-more]"); if (more) more.onclick = function () { navigator.share({ title: title, text: text, url: url }).then(close, function () {}); };
    root.querySelectorAll("a.jdsh__a").forEach(function (a) { a.addEventListener("click", function () { setTimeout(close, 200); }); });
    cb.focus();
  }
  window.JDShare = { open: open };
})();
