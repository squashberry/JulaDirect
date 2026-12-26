/* JulaDirect install-app popup (main marketplace only; the Seller, Courier, Restaurant and other role apps have their own installers).
   Shows only when the browser can really install the site, or on iPhone/iPad Safari where install is manual.
   Never shows: inside the installed app, on sign-in/checkout pages, after "Not now" (14 days) or twice dismissed (60 days). */
(function () {
  "use strict";
  if (window.JDInstall) return;
  var KEY = "jd_install_v1", SESS = "jd_install_pv", WAIT_MS = 18000;
  var path = location.pathname.toLowerCase();
  if (/^\/(supplier|delivery|restaurant|worker|admin|affiliate|ads)(\/|$)/.test(path)) return;
  if (/(login|signup|register|forgot|reset|checkout|payment|pay|auth|callback|verify)/.test(path)) return;

  var standalone = function () { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch (e) { return false; } };
  if (standalone()) return;
  var ua = navigator.userAgent || "";
  var ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var iosSafari = ios && /safari/i.test(ua) && !/crios|fxios|edgios|opios|gsa\//i.test(ua);
  var st = function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
  var save = function (o) { try { localStorage.setItem(KEY, JSON.stringify(Object.assign(st(), o))); } catch (e) { /* private mode: just ask again next visit */ } };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var evt = window.__jdInstallEvt || null, shown = false, timer = 0, views = pageViews();

  function snoozed() { var s = st(); return s.installed || (s.until && Date.now() < s.until); }
  function pageViews() { try { var n = Number(sessionStorage.getItem(SESS) || 0) + 1; sessionStorage.setItem(SESS, String(n)); return n; } catch (e) { return 1; } }

  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); evt = window.__jdInstallEvt = e; schedule(); });
  document.addEventListener("jd:installable", function () { evt = window.__jdInstallEvt; schedule(); });
  window.addEventListener("appinstalled", function () { evt = null; save({ installed: true }); close(true); if (window.JD && JD.toast) JD.toast("JulaDirect is installed on your device", "ok"); });

  function canInstall() { return !!evt || iosSafari; }
  function schedule() {
    if (shown || snoozed() || !canInstall()) return;
    if (views >= 2) return open();                    /* a returning visitor in this session is interested */
    clearTimeout(timer); timer = setTimeout(function () { if (!shown && !snoozed() && canInstall()) open(); }, WAIT_MS);
  }

  function close(done) { var el = document.getElementById("jd-install"); if (el) { el.classList.remove("is-in"); setTimeout(function () { el.remove(); }, 220); } shown = false; document.removeEventListener("keydown", onKey); }
  function dismiss() {
    var s = st(), n = (s.dismissed || 0) + 1;
    save({ dismissed: n, until: Date.now() + (n >= 2 ? 60 : 14) * 864e5 });
    close();
  }
  function onKey(e) { if (e.key === "Escape") dismiss(); }

  async function go() {
    if (evt) {
      var e = evt; evt = null; close();
      try { e.prompt(); var c = await e.userChoice; if (!c || c.outcome !== "accepted") save({ dismissed: (st().dismissed || 0) + 1, until: Date.now() + 14 * 864e5 }); }
      catch (err) { /* prompt already used */ }
      return;
    }
    if (iosSafari) showIosSteps();
  }
  function showIosSteps() {
    var el = document.getElementById("jd-install"); if (!el) return;
    el.querySelector(".jdi__body").innerHTML = '<ol class="jdi__steps"><li>Tap the <b>Share</b> button <span class="jdi__share" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg></span> at the bottom of Safari.</li><li>Scroll down and choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. JulaDirect appears on your home screen.</li></ol>';
    el.querySelector("[data-jdi-go]").hidden = true; el.querySelector("[data-jdi-no]").textContent = "Done";
  }

  function open() {
    if (shown || document.getElementById("jd-install")) return;
    if (document.querySelector("#jd-takeover:not(:empty), .jd-modal.is-open, [role=dialog][aria-modal=true]")) { timer = setTimeout(open, 8000); return; }
    shown = true;
    var el = document.createElement("aside"); el.id = "jd-install"; el.className = "jdi"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Install the JulaDirect app");
    el.innerHTML = '<button type="button" class="jdi__x" data-jdi-x aria-label="Close">' + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<div class="jdi__head"><img class="jdi__logo" src="/assets/logo-mark.png" alt="" width="52" height="52"><div><strong>Get the JulaDirect app</strong><span>Free. No app store needed.</span></div></div>' +
      '<div class="jdi__body"><ul class="jdi__list"><li>Opens from your home screen, like any app</li><li>Faster browsing and checkout</li><li>Keeps your orders and messages one tap away</li></ul></div>' +
      '<div class="jdi__btns"><button type="button" class="jdi__btn jdi__btn--p" data-jdi-go>' + (iosSafari && !evt ? "Show me how" : "Install app") + '</button><button type="button" class="jdi__btn" data-jdi-no>Not now</button></div>';
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add("is-in"); });
    el.addEventListener("click", function (e) {
      if (e.target.closest("[data-jdi-go]")) go();
      else if (e.target.closest("[data-jdi-no],[data-jdi-x]")) dismiss();
    });
    document.addEventListener("keydown", onKey);
  }

  /* Manual entry point for a menu item or settings row: always works when installing is possible. */
  window.JDInstall = { available: canInstall, open: function () { if (standalone() || !canInstall()) return false; open(); return true; } };
  document.addEventListener("click", function (e) { if (e.target.closest("[data-jd-install]")) { e.preventDefault(); if (!window.JDInstall.open() && window.JD && JD.toast) JD.toast("Use your browser menu and choose Install app or Add to Home screen.", "ok"); } });

  if (iosSafari || evt) schedule();
})();
