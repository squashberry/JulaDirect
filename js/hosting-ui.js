/* Shared building blocks for the hosting screens (Seller Center + Admin Console): status pill, progress track, notes,
   state boxes, confirmation dialogs and the website preview pane. Plain DOM, no dependencies, no emoji. */
(function () {
  "use strict";
  var H = window.JDHosting, esc = H.esc;
  var I = {
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.6 5.7 3.6 9S14.6 18.4 12 21c-2.6-2.6-3.6-5.7-3.6-9S9.4 5.6 12 3Z"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', alert: '<path d="M12 3 2.5 20h19Z"/><path d="M12 10v4.5M12 17.5h.01"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', store: '<path d="M4 9 5.5 4h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M5 12v8h14v-8"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13 7 4 4"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>'
  };
  function svg(n, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 18) + '" height="' + (s || 18) + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + I[n] + "</svg>"; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function pill(status) { var c = H.STATUS[status] || { label: status, tone: "muted" }; return '<span class="hst-pill hst-' + c.tone + '">' + esc(c.label) + "</span>"; }
  function track(status) {
    var rank = { submitted: 0, under_review: 1, changes_requested: 1, approved: 2, published: 3, rejected: 1, suspended: 3 }[status];
    var stop = ["rejected", "suspended", "changes_requested", "withdrawn", "draft"].indexOf(status) > -1;
    return '<ol class="hst-track" aria-label="Review progress">' + H.ORDER.map(function (id, i) {
      var cls = rank === undefined ? "" : i < rank ? "done" : i === rank ? (stop ? "stop" : "now") : "";
      return '<li class="' + cls + '"' + (cls === "now" ? ' aria-current="step"' : "") + "><b>" + (cls === "done" ? svg("check", 12) : i + 1) + "</b><span>" + esc(H.STATUS[id].label) + "</span></li>";
    }).join("") + "</ol>";
  }
  function note(tone, html) { return '<p class="hst-note hst-n-' + tone + '" role="' + (tone === "bad" || tone === "warn" ? "alert" : "status") + '"><span aria-hidden="true">' + svg(tone === "ok" ? "check" : tone === "info" ? "info" : "alert", 16) + "</span><span>" + html + "</span></p>"; }
  function state(host, kind, title, msg, retryLabel, retry) {
    host.innerHTML = '<div class="hst-state hst-s-' + kind + '" role="' + (kind === "error" ? "alert" : "status") + '"><span class="hst-state-ico" aria-hidden="true">' + (kind === "loading" ? '<i class="hst-spin"></i>' : svg(kind === "error" ? "alert" : "globe", 24)) + "</span><h3>" + esc(title) + "</h3>" + (msg ? "<p>" + esc(msg) + "</p>" : "") + (retry ? '<button type="button" class="hst-btn" data-retry>' + esc(retryLabel || "Try again") + "</button>" : "") + "</div>";
    if (retry) host.querySelector("[data-retry]").onclick = retry;
  }
  function failure(host, e, retry) {
    if (e && e.code === "unavailable") state(host, "info", "Website hosting is not available yet", "JulaDirect is still switching this feature on. Your website and your seller account are not affected.", "Check again", retry);
    else state(host, "error", "We could not load this", (e && e.message) || "Something went wrong.", "Try again", retry);
  }
  function toast(msg, tone) {
    var t = el("div", "hst-toast " + (tone || ""), esc(msg)); t.setAttribute("role", "status"); document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("on"); }); setTimeout(function () { t.classList.remove("on"); setTimeout(function () { t.remove(); }, 250); }, 3200);
  }
  function demoBanner() { return H.DEMO ? note("warn", "<b>Demo data.</b> This screen is showing sample information on your computer. Nothing here is real and nothing is sent to JulaDirect.") : ""; }

  /* Confirmation dialog. opts: {title, body(html), confirm, tone:"danger"|"primary", reasonLabel, reasonRequired, reasonHelp, checkbox:{label}}. Resolves {reason, checked} or null. */
  function confirmDialog(opts) {
    return new Promise(function (done) {
      var prev = document.activeElement, id = "hstd" + Math.random().toString(36).slice(2, 7);
      var back = el("div", "hst-back"); back.setAttribute("role", "presentation");
      var d = el("div", "hst-dialog"); d.setAttribute("role", "alertdialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", id + "t"); d.tabIndex = -1;
      d.innerHTML = '<h3 id="' + id + 't">' + esc(opts.title) + "</h3><div class=\"hst-dbody\">" + (opts.body || "") + "</div>" +
        (opts.reasonLabel ? '<label class="hst-lab" for="' + id + 'r">' + esc(opts.reasonLabel) + (opts.reasonRequired ? "" : ' <span class="hst-opt">Optional</span>') + '</label><textarea id="' + id + 'r" class="hst-input" rows="3" maxlength="1000"></textarea>' + (opts.reasonHelp ? '<small class="hst-help">' + esc(opts.reasonHelp) + "</small>" : "") : "") +
        (opts.checkbox ? '<label class="hst-check"><input type="checkbox" id="' + id + 'c"><span>' + esc(opts.checkbox.label) + "</span></label>" : "") +
        '<p class="hst-derr" role="alert" hidden></p><div class="hst-dbtns"><button type="button" class="hst-btn" data-x>Cancel</button><button type="button" class="hst-btn ' + (opts.tone === "danger" ? "hst-danger" : "hst-primary") + '" data-ok>' + esc(opts.confirm || "Confirm") + "</button></div>";
      back.appendChild(d); document.body.appendChild(back); document.body.classList.add("hst-lock");
      var ok = d.querySelector("[data-ok]"), r = d.querySelector("#" + id + "r"), c = d.querySelector("#" + id + "c"), er = d.querySelector(".hst-derr");
      var sync = function () { ok.disabled = (opts.reasonRequired && r && r.value.trim().length < (opts.minReason || 3)) || (opts.checkbox && opts.checkbox.required && c && !c.checked); };
      if (r) r.addEventListener("input", sync); if (c) c.addEventListener("change", sync); sync();
      function close(v) { document.removeEventListener("keydown", key, true); back.remove(); document.body.classList.remove("hst-lock"); if (prev && prev.focus) prev.focus(); done(v); }
      function key(e) { if (e.key === "Escape") { e.preventDefault(); close(null); } else if (e.key === "Tab") { var f = d.querySelectorAll("button:not([disabled]),textarea,input,a[href]"); if (!f.length) return; var a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } }
      document.addEventListener("keydown", key, true);
      back.addEventListener("mousedown", function (e) { if (e.target === back) close(null); });
      d.querySelector("[data-x]").onclick = function () { close(null); };
      /* opts.run lets the dialog stay open and show the server's error instead of closing on failure */
      ok.onclick = async function () {
        var v = { reason: r ? r.value.trim() : "", checked: c ? c.checked : false };
        if (!opts.run) return close(v);
        ok.disabled = true; ok.textContent = opts.working || "Working…"; er.hidden = true;
        try { await opts.run(v); close(v); } catch (e) { er.textContent = (e && e.message) || "That did not work."; er.hidden = false; ok.textContent = opts.confirm || "Confirm"; sync(); }
      };
      (r || d.querySelector("[data-x]")).focus();
    });
  }

  /* Website preview pane with desktop and mobile widths. The backend gives a short-lived https address on a SEPARATE origin.
     The page runs sandboxed (no same-origin, no top navigation) so untrusted website code can never reach the admin or seller session. */
  function preview(host, load) {
    host.className = (host.className || "") + " hst-prev"; var mode = "desktop";
    host.innerHTML = '<div class="hst-prev-bar"><div class="hst-seg" role="group" aria-label="Preview size"><button type="button" data-m="desktop" aria-pressed="true">' + svg("desktop", 16) + ' <span>Desktop</span></button><button type="button" data-m="mobile" aria-pressed="false">' + svg("phone", 16) + ' <span>Mobile</span></button></div><a class="hst-btn hst-sm" data-new hidden target="_blank" rel="noopener noreferrer">Open in a new tab ' + svg("out", 13) + '</a></div><div class="hst-prev-stage" data-stage></div>';
    var stage = host.querySelector("[data-stage]"), nw = host.querySelector("[data-new]");
    host.querySelectorAll("[data-m]").forEach(function (b) { b.onclick = function () { mode = b.dataset.m; host.querySelectorAll("[data-m]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); stage.setAttribute("data-mode", mode); }; });
    stage.setAttribute("data-mode", mode);
    function run() {
      state(stage, "loading", "Loading the website preview", "");
      load().then(function (r) {
        var u = r && H.safePreview(r.preview_url);
        if (!u) { state(stage, "info", "No preview available", "The preview for this website is not ready. Try again in a moment.", "Try again", run); nw.hidden = true; return; }
        stage.innerHTML = '<div class="hst-frame"><iframe title="Website preview" src="' + esc(u) + '" sandbox="allow-scripts allow-forms allow-popups" referrerpolicy="no-referrer" loading="lazy"></iframe></div>';
        nw.href = u; nw.hidden = false;
      }).catch(function (e) { nw.hidden = true; failure(stage, e, run); });
    }
    run();
  }
  window.JDHostingUI = { svg: svg, el: el, pill: pill, track: track, note: note, state: state, failure: failure, toast: toast, demoBanner: demoBanner, confirm: confirmDialog, preview: preview };
})();
