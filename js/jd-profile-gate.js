/* Personal-details gate. A signed-in user whose profile lacks real details (first Google sign-in)
   is sent to auth/complete-profile.html once. Completion is recorded in auth user_metadata, so no
   database change is needed; extra fields are also written to `profiles` on a best-effort basis. */
(function () {
  "use strict";
  const DEFAULT = "/explore.html";
  function safeRedirect(raw) {
    let d = String(raw || "").trim(); if (!d) return DEFAULT;
    try { d = decodeURIComponent(d); } catch (e) { return DEFAULT; }
    d = d.replace(/\\/g, "/"); if (d.startsWith("//") || /^(javascript|data|vbscript):/i.test(d)) return DEFAULT;
    try { const u = new URL(d, location.origin + "/"); if (u.origin !== location.origin) return DEFAULT; d = u.pathname + u.search + u.hash; } catch (e) { return DEFAULT; }
    if (d.startsWith("/auth/") && d !== "/auth/callback.html") return DEFAULT; return d;
  }
  // complete = flagged complete, or a classic email signup that already holds a phone and both names
  function isComplete(user, profile) {
    const m = (user && user.user_metadata) || {}, p = profile || {};
    if (m.profile_complete === true) return true;
    const phone = p.phone || m.phone, first = p.first_name || m.first_name, last = p.last_name || m.last_name;
    return Boolean(phone && first && last && (user.app_metadata || {}).provider === "email");
  }
  async function save(user, v) {
    const A = window.GamBasketAuth; await A.ready(); const c = A.getClient();
    if (!c) return { ok: false, message: "We couldn't reach JulaDirect. Check your connection and try again." };
    try {
      const { error } = await c.auth.updateUser({ data: { first_name: v.first, last_name: v.last, full_name: v.first + " " + v.last, phone: v.phone, birth_date: v.birth, marketing_opt_in: v.marketing, terms_accepted_at: new Date().toISOString(), country: "The Gambia", profile_complete: true } });
      if (error) throw error;
    } catch (e) { return { ok: false, message: (window.getAuthErrorMessage ? window.getAuthErrorMessage(e) : "We couldn't save your details. Please try again.") }; }
    // Best effort: the profile row may not have every column yet.
    const rows = [{ first_name: v.first, last_name: v.last, phone: v.phone, country: "The Gambia" }, { birth_date: v.birth, marketing_opt_in: v.marketing, terms_accepted_at: new Date().toISOString() }];
    for (const r of rows) { try { await c.from("profiles").update(r).eq("id", user.id); } catch (e) { } }
    return { ok: true };
  }
  async function needs(user) {
    if (!user) return false; let p = null;
    try { p = await window.GamBasketAuth.fetchUserProfile(); } catch (e) { }
    return !isComplete(user, p);
  }
  window.JDProfileGate = { safeRedirect, isComplete, save, needs };
})();
