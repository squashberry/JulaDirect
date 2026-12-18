/* =========================================================
   JulaDirect role apps (Seller Space, Courier Space, Operations Space, Restaurant Space).

   Add to a role page right after js/auth-guard.js:
     <script src="../js/jd-appshell.js" data-app="seller" data-name="Seller Space" data-scope="/supplier/"
             data-tag="..." data-features="A|B|C"></script>

   - In a normal browser tab nothing changes: people move around JulaDirect freely.
   - When the role is installed and opened as an app (display-mode: standalone):
       * if nobody is signed in it shows its own sign-in screen (same JulaDirect account, same backend),
       * links to anywhere outside the role's folder are offered "Open in your browser" instead of
         loading inside the app, so the app stays a separate workspace.
   - JDApp.install() / JDApp.mountInstall(el) give any page an "Install" button.
   ========================================================= */
(function () {
  "use strict";
  if (window.JDApp) return;
  const tag = document.currentScript || document.querySelector("script[data-app]");
  const cfg = { id: (tag && tag.dataset.app) || "app", name: (tag && tag.dataset.name) || "JulaDirect app", scope: (tag && tag.dataset.scope) || "/", tag: (tag && tag.dataset.tag) || "Sign in with your JulaDirect account.", features: ((tag && tag.dataset.features) || "").split("|").filter(Boolean), accent: (tag && tag.dataset.accent) || "#1f6bff" };
  const standalone = () => { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) { return false; } };
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } } };
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = new URL("../css/jd-appshell.css?v=1", tag && tag.src ? tag.src : location.href).href; document.head.appendChild(css);

  /* ---------- install ---------- */
  let evt = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); evt = e; document.dispatchEvent(new Event("jdapp:installable")); });
  window.addEventListener("appinstalled", () => { evt = null; document.dispatchEvent(new Event("jdapp:installed")); });
  async function install() {
    if (standalone()) return "installed";
    if (evt) { evt.prompt(); let c = null; try { c = await evt.userChoice; } catch (e) { /* closed */ } evt = null; return c && c.outcome === "accepted" ? "accepted" : "dismissed"; }
    if (ios) { sheet("Add " + cfg.name + " to your home screen", '<ol class="jda-steps"><li>Tap the <b>Share</b> button in Safari.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Open <b>' + esc(cfg.name) + "</b> from your home screen.</li></ol>", [["Got it", "primary"]]); return "ios"; }
    sheet("Install " + cfg.name, "<p>Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>. If you don't see it, this browser doesn't support installing.</p>", [["Got it", "primary"]]); return "manual";
  }
  function installCard(o) {
    if (standalone()) return "";
    const can = !!evt || ios; if (!can && !(o && o.always)) return "";
    return '<div class="jda-install"><span class="jda-install__ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M12 7v7m-3-3 3 3 3-3"/></svg></span><div><b>Install ' + esc(cfg.name) + '</b><small>Opens full screen like an app, with its own sign-in. It stays separate from the JulaDirect marketplace.</small></div><button type="button" class="jda-btn jda-btn--primary" data-jda-install>Install</button></div>';
  }
  function mountInstall(el) { if (!el) return; const paint = () => { el.innerHTML = installCard(); }; paint(); document.addEventListener("jdapp:installable", paint); document.addEventListener("jdapp:installed", paint); }
  document.addEventListener("click", e => { if (e.target.closest("[data-jda-install]")) install(); });

  /* ---------- small modal ---------- */
  function sheet(title, html, buttons, onPick) {
    const old = $("#jda-sheet"); if (old) old.remove();
    const el = document.createElement("div"); el.id = "jda-sheet"; el.className = "jda-scrim"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title);
    el.innerHTML = '<div class="jda-sheet"><h2>' + esc(title) + "</h2><div class='jda-sheet__b'>" + html + '</div><div class="jda-sheet__f">' + (buttons || []).map((b, i) => '<button type="button" class="jda-btn' + (b[1] === "primary" ? " jda-btn--primary" : "") + '" data-i="' + i + '">' + esc(b[0]) + "</button>").join("") + "</div></div>";
    document.body.appendChild(el);
    el.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) { const keep = onPick ? onPick(Number(b.dataset.i), el) : null; if (keep !== false) el.remove(); } else if (e.target === el) el.remove(); });
    const f = $("[data-i]", el); if (f) f.focus(); return el;
  }

  /* ---------- keep the app separate from the marketplace ---------- */
  const inScope = u => { try { const x = new URL(u, location.href); if (!/^https?:$/.test(x.protocol)) return true; if (x.origin !== location.origin) return false; const p = x.pathname; return p.startsWith(cfg.scope) || p + "/" === cfg.scope || p === "/auth/callback.html" || p === "/sw.js" || /\/manifest\.webmanifest$/.test(p); } catch (e) { return true; } };
  function openOutside(url) {
    const x = new URL(url, location.href);
    if (store.get("jdapp-open-" + cfg.id) === "1") { window.open(x.href, "_blank", "noopener,noreferrer"); return; }
    const host = x.origin === location.origin ? "JulaDirect" : x.hostname;
    sheet("Open in your browser?", "<p>" + esc(x.origin === location.origin ? "That page is part of the JulaDirect marketplace, not " + cfg.name + "." : host + " is outside " + cfg.name + ".") + " We'll open it in your browser so " + esc(cfg.name) + ' stays focused.</p><label class="jda-chk"><input type="checkbox" id="jda-ask"> Don\'t ask me again</label>', [["Open in browser", "primary"], ["Stay here"]], (i, el) => { if (i === 0) { if ($("#jda-ask", el).checked) store.set("jdapp-open-" + cfg.id, "1"); window.open(x.href, "_blank", "noopener,noreferrer"); } });
  }
  let signedOutAt = 0;
  function guardLinks() {
    document.addEventListener("click", e => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
      const h = a.getAttribute("href"); if (!h || h.charAt(0) === "#" || /^(tel:|mailto:|sms:|javascript:|blob:|data:)/i.test(h) || a.hasAttribute("download")) return;
      if (inScope(a.href)) return; e.preventDefault(); e.stopPropagation(); openOutside(a.href);
    }, true);
    if (window.navigation && navigation.addEventListener) navigation.addEventListener("navigate", e => {
      if (!e.cancelable || e.hashChange || e.downloadRequest || !e.destination || inScope(e.destination.url)) return;
      e.preventDefault();
      if (Date.now() - signedOutAt < 4000) { showLogin(); return; }
      openOutside(e.destination.url);
    });
  }

  /* ---------- sign in screen ---------- */
  const ICON = { shield: '<path d="M12 3 5 6v5c0 4.4 2.9 8.3 7 10 4.100-1.700 7-5.600 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>', bolt: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6L13 3Z"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>' };
  const ic = n => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[n] || ICON.bolt) + "</svg>";
  function showLogin(note) {
    if ($("#jda-auth")) return; const A = window.GamBasketAuth;
    const el = document.createElement("div"); el.id = "jda-auth"; el.style.setProperty("--jda-accent", cfg.accent);
    el.innerHTML = '<section class="jda-auth__hero"><div class="jda-auth__brand"><i><img src="/assets/logo-mark-white.png" alt=""></i><div><b>' + esc(cfg.name) + "</b><small>by JulaDirect</small></div></div><h1>" + esc(cfg.tag) + '</h1><p>Use your JulaDirect account. Everything you do here is the same as on the website.</p><ul class="jda-auth__feats">' + cfg.features.map((f, i) => "<li>" + ic(["bolt", "shield", "chart"][i % 3]) + "<span>" + esc(f) + "</span></li>").join("") + "</ul></section>" +
      '<section class="jda-auth__card"><form id="jda-form" novalidate><span class="jda-auth__logo"><i><img src="/assets/logo-mark.png" alt=""></i></span><h2>Welcome back!</h2><p class="jda-sub">Please sign in to continue</p>' + (note ? '<div class="jda-note">' + esc(note) + "</div>" : "") +
      '<label class="jda-f"><span>Email</span><input id="jda-email" type="email" inputmode="email" autocomplete="username" placeholder="you@example.com" required></label><label class="jda-f"><span>Password</span><div class="jda-pw"><input id="jda-pass" type="password" autocomplete="current-password" placeholder="Your password" required><button type="button" id="jda-eye" aria-label="Show password">Show</button></div></label>' +
      '<div class="jda-err" id="jda-err" role="alert"></div><button class="jda-btn jda-btn--primary jda-btn--lg" id="jda-go" type="submit">Log in</button><div class="jda-or"><span>or</span></div><button class="jda-btn jda-btn--lg" id="jda-g" type="button">Continue with Google</button>' +
      '<div class="jda-links"><a href="/forgot-password.html" data-out>Forgot password?</a><a href="/signup.html" data-out>Create an account</a></div></form><p class="jda-foot">' + esc(cfg.name) + " · Powered by JulaDirect</p></section>";
    document.body.appendChild(el); document.documentElement.classList.add("jda-locked");
    const err = m => { $("#jda-err").textContent = m || ""; };
    $("#jda-eye").onclick = () => { const p = $("#jda-pass"), s = p.type === "password"; p.type = s ? "text" : "password"; $("#jda-eye").textContent = s ? "Hide" : "Show"; };
    $$out(el);
    $("#jda-form").onsubmit = async ev => {
      ev.preventDefault(); err(""); const email = $("#jda-email").value.trim(), password = $("#jda-pass").value;
      if (!email || !/.+@.+\..+/.test(email)) return err("Enter the email you signed up with."); if (!password) return err("Enter your password.");
      const b = $("#jda-go"); b.disabled = true; b.textContent = "Signing in…";
      try { const r = await A.signIn({ email, password }); if (r && r.error) throw r.error; location.reload(); }
      catch (e2) { err(window.getAuthErrorMessage ? window.getAuthErrorMessage(e2) : (e2 && e2.message) || "We couldn't sign you in. Check your details and try again."); b.disabled = false; b.textContent = "Log in"; }
    };
    $("#jda-g").onclick = async () => {
      err(""); sheet("Google sign-in opens in your browser", "<p>Sign in there, then come back to " + esc(cfg.name) + ". If it still asks you to sign in, use your email and password here.</p>", [["Continue", "primary"], ["Cancel"]], async i => { if (i === 0) { try { const r = await A.signInWithOAuth("google", location.pathname); if (r && r.error) err(r.error.message); } catch (e3) { err("Couldn't start Google sign-in."); } } });
    };
    const again = async () => { try { const s = await A.getSession(); if (s && s.user) location.reload(); } catch (e) { /* offline */ } };
    document.addEventListener("visibilitychange", () => { if (!document.hidden && $("#jda-auth")) again(); });
    setTimeout(() => { const f = $("#jda-email"); if (f) f.focus(); }, 60);
  }
  function $$out(root) { root.querySelectorAll("[data-out]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); openOutside(a.href); })); }

  /* ---------- wire up ---------- */
  function patch() {
    const G = window.GamBasketGuard, A = window.GamBasketAuth;
    if (G && !G.__jda) {
      G.__jda = true; const redir = G.redirectToLogin, unauth = G.showUnauthorized;
      G.redirectToLogin = function () { showLogin(); };
      G.showUnauthorized = function (role, signedOut) { if (signedOut) return showLogin(); return unauth.apply(G, arguments); };
      G.navigateProtected = function (href) { G.getAuthContext().then(c => { if (c && c.user) location.href = href; else showLogin(); }); };
    }
    if (A && !A.__jda) {
      A.__jda = true; const so = A.signOut;
      A.signOut = async function () { signedOutAt = Date.now(); const r = await so.apply(A, arguments); return r; };
    }
  }
  const API = { id: cfg.id, name: cfg.name, scope: cfg.scope, isApp: standalone, install, installCard, mountInstall, openOutside, showLogin, canInstall: () => !!evt || ios, sheet };
  window.JDApp = API;
  if (standalone()) {
    document.documentElement.classList.add("jda-app");
    patch(); guardLinks();
    const A = window.GamBasketAuth;
    if (A && A.ready) A.ready().then(async () => { patch(); try { const s = await A.getSession(); if (!s || !s.user) showLogin(); } catch (e) { /* the page gate will handle it */ } });
  }
})();
