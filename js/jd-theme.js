/* JulaDirect theme controller: one place for light/dark on every page.
   - Applies the saved choice (key "gambasket-theme"; no choice = light, always) before first paint.
   - Handles every theme button on the site, whatever its id, The toggle itself lives in Me and Settings.
   - Loads js/jd-dark.js, which derives a dark version of any page's CSS that has no dark styles of its own. */
(function () {
  "use strict";
  if (window.JDTheme) return;
  var KEY = "gambasket-theme", V = "5", root = document.documentElement;
  var BTN = "#themeToggle,#desktopThemeToggle,#sxTheme,#opsThemeTop,#opsTheme,#mobileThemeBtn,#cwTheme,#apTheme,#affiliateThemeButton,#affiliateMobileTheme,#adminThemeBtn,.recovery-theme-button,.theme-toggle,[data-action='toggle-theme'],[data-jd-theme],button[id*='heme'],button[class*='heme']";
  var me = document.currentScript, base = me && me.src ? me.src.replace(/jd-theme\.js(\?.*)?$/, "") : "js/";
  function saved() { try { var t = localStorage.getItem(KEY); return t === "dark" || t === "light" ? t : null; } catch (e) { return null; } }
  function isDark() { var s = saved(); return s === "dark"; }

  var style = document.createElement("style"); style.id = "jd-theme-base";
  style.textContent = "html.dark{color-scheme:dark;background-color:#0b1220}:where(html.dark) :where(body){background-color:#0b1220;color:#e4eaf8}:where(html.dark) :where(input,select,textarea){background-color:#101a30;color:#e4eaf8;border-color:#2b3a5e}:where(html.dark) ::placeholder{color:#7f8db0}html.jd-dark-wait body{opacity:0}";
  (document.head || root).appendChild(style);

  function apply(dark, announce) {
    root.classList.toggle("dark", dark); root.setAttribute("data-theme", dark ? "dark" : "light");
    try { var m = document.querySelector('meta[name="theme-color"]'); if (m) { if (!m.dataset.jdOrig) m.dataset.jdOrig = m.content; m.content = dark ? "#0b1220" : m.dataset.jdOrig; } } catch (e) { }
    if (dark) { loadEngine(); } else if (window.JDDark) window.JDDark.off();
    sync();
    if (announce) window.dispatchEvent(new CustomEvent("gambasket:theme:change", { detail: { isDark: dark } }));
  }
  function set(t) { try { if (t === "dark" || t === "light") localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) { } apply(isDark(), true); }
  function toggle() { set(root.classList.contains("dark") ? "light" : "dark"); }

  /* engine */
  var engineTag = null;
  function loadEngine() {
    if (window.JDDark) return window.JDDark.on();
    if (engineTag) return; engineTag = document.createElement("script"); engineTag.src = base + "jd-dark.js?v=" + V; engineTag.async = true; (document.head || root).appendChild(engineTag);
  }
  try { var c = isDark() && localStorage.getItem("jd-dark:" + V + ":" + location.pathname); if (c) { var cs = document.createElement("style"); cs.id = "jd-dark-css"; cs.textContent = c; (document.head || root).appendChild(cs); } else if (isDark()) root.classList.add("jd-dark-wait"); } catch (e) { }
  setTimeout(function () { root.classList.remove("jd-dark-wait"); }, 1800);

  /* buttons */
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
  function sync() {
    var d = root.classList.contains("dark");
    document.querySelectorAll(BTN).forEach(function (b) { b.setAttribute("aria-pressed", String(d)); if (!b.getAttribute("aria-label") && !b.textContent.trim()) b.setAttribute("aria-label", "Toggle dark mode"); });
  }
  window.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest(BTN); if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation(); toggle();
  }, true);
  window.addEventListener("storage", function (e) { if (e.key === KEY) apply(isDark(), true); });
  function ready() { sync(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready); else ready();
  window.addEventListener("load", function () { setTimeout(sync, 400); });

  window.JDTheme = { get: function () { return root.classList.contains("dark") ? "dark" : "light"; }, set: set, toggle: toggle, isDark: function () { return root.classList.contains("dark"); } };

  /* Any <input type=checkbox data-jd-theme-switch> is a Dark mode switch; keep them all in sync. */
  document.addEventListener("change", function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute("data-jd-theme-switch")) set(t.checked ? "dark" : "light"); });
  function syncSwitches() { var d = root.classList.contains("dark"); var l = document.querySelectorAll("[data-jd-theme-switch]"); for (var k = 0; k < l.length; k++) l[k].checked = d; }
  window.addEventListener("gambasket:theme:change", syncSwitches);
  new MutationObserver(function () { syncSwitches(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });  apply(isDark(), false);
})();
