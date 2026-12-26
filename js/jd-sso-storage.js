/* =========================================================
   JulaDirect shared sign-in across juladirect.com and promote.juladirect.com

   Supabase keeps the session in localStorage, which is per-origin. This adapter keeps that
   behaviour and ALSO mirrors the session into a first-party cookie scoped to .juladirect.com so
   a seller who is signed in on juladirect.com is already signed in on promote.juladirect.com.

   - Only active on juladirect.com and its subdomains. Everywhere else it is plain localStorage.
   - Tokens never go in a URL.
   - If both stores hold a session, the one that expires later (the more recently refreshed) wins.
   - The cookie is readable by JavaScript, exactly like the localStorage copy it mirrors, so it
     adds no new exposure to script injection. It is Secure + SameSite=Lax.
   - Signing out clears both copies; the other origin's refresh then fails and it signs out too.
   Pass as: createClient(url, key, { auth: { storage: window.JDSessionStorage } })
   ========================================================= */
(function () {
  "use strict";
  var host = location.hostname;
  var shared = host === "juladirect.com" || /\.juladirect\.com$/.test(host);
  var CHUNK = 3000;
  var MAX_CHUNKS = 6;
  var MAX_AGE = 60 * 60 * 24 * 60; /* refresh tokens outlive the access token; 60 days */

  function ls() { try { return window.localStorage; } catch (e) { return null; } }
  function readCookie(name) {
    var parts = ("; " + document.cookie).split("; " + name + "=");
    return parts.length > 1 ? parts.pop().split(";").shift() : "";
  }
  function writeCookie(name, value, maxAge) {
    document.cookie = name + "=" + value + "; Domain=.juladirect.com; Path=/; Max-Age=" + maxAge + "; Secure; SameSite=Lax";
  }
  function cookieKey(key) { return "jd_" + key.replace(/[^A-Za-z0-9_-]/g, "_"); }

  function readShared(key) {
    if (!shared) return null;
    var base = cookieKey(key), n = parseInt(readCookie(base + "_n") || "0", 10);
    if (!n || n > MAX_CHUNKS) return null;
    var out = "";
    for (var i = 0; i < n; i++) {
      var part = readCookie(base + "_" + i);
      if (!part) return null; /* incomplete: ignore rather than return a corrupt session */
      out += part;
    }
    try { return decodeURIComponent(out); } catch (e) { return null; }
  }
  function writeShared(key, value) {
    if (!shared) return;
    var base = cookieKey(key), enc = encodeURIComponent(value);
    var n = Math.ceil(enc.length / CHUNK);
    if (n > MAX_CHUNKS) return; /* too large for a cookie: stay local only */
    var old = parseInt(readCookie(base + "_n") || "0", 10);
    for (var i = 0; i < n; i++) writeCookie(base + "_" + i, enc.slice(i * CHUNK, (i + 1) * CHUNK), MAX_AGE);
    writeCookie(base + "_n", String(n), MAX_AGE);
    for (var j = n; j < old && j < MAX_CHUNKS; j++) writeCookie(base + "_" + j, "", 0);
  }
  function clearShared(key) {
    if (!shared) return;
    var base = cookieKey(key);
    for (var i = 0; i < MAX_CHUNKS; i++) writeCookie(base + "_" + i, "", 0);
    writeCookie(base + "_n", "", 0);
  }
  function expiry(raw) {
    try { var v = JSON.parse(raw); return Number(v && v.expires_at) || 0; } catch (e) { return 0; }
  }

  window.JDSessionStorage = {
    getItem: function (key) {
      var store = ls(), local = null, remote = null;
      try { local = store ? store.getItem(key) : null; } catch (e) {}
      try { remote = readShared(key); } catch (e) {}
      if (local && remote && local !== remote) {
        if (expiry(remote) > expiry(local)) { try { store.setItem(key, remote); } catch (e) {} return remote; }
        try { writeShared(key, local); } catch (e) {}
        return local;
      }
      if (local) { if (shared && !remote) { try { writeShared(key, local); } catch (e) {} } return local; }
      if (remote) { try { if (store) store.setItem(key, remote); } catch (e) {} return remote; }
      return null;
    },
    setItem: function (key, value) {
      var store = ls();
      try { if (store) store.setItem(key, value); } catch (e) {}
      try { writeShared(key, value); } catch (e) {}
    },
    removeItem: function (key) {
      var store = ls();
      try { if (store) store.removeItem(key); } catch (e) {}
      try { clearShared(key); } catch (e) {}
    }
  };
})();
