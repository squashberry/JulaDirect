/* JulaDirect Affiliate Space: onboarding + terms, review states, 30-day performance panel, share kit. */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const D = n => "D " + Math.round(Number(n) || 0).toLocaleString("en-US"), N = n => Number(n) || 0;
  const IC = { check: '<path d="m5 12 4.500 4.500L19 7"/>', link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>', wa: '<path d="M4 20l1.300-4.200A8 8 0 1 1 8.300 19z"/><path d="M9 9.500c0 3 2.500 5.500 5.500 5.500l1-1.500-2-1-.8.800c-1-.4-1.800-1.200-2.200-2.200l.8-.8-1-2z"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', share: '<circle cx="18" cy="5" r="2.500"/><circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="19" r="2.500"/><path d="m8.200 10.800 7.600-4.400M8.200 13.200l7.600 4.400"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/>', shield: '<path d="M12 3 5 6v5c0 4.400 2.900 8.300 7 10 4.100-1.700 7-5.600 7-10V6l-7-3Z"/>', bolt: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6L13 3Z"/>' };
  const svg = (n, sz) => '<svg viewBox="0 0 24 24" width="' + (sz || 20) + '" height="' + (sz || 20) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + "</svg>";
  const CH = [["whatsapp", "WhatsApp"], ["facebook", "Facebook"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"], ["x", "X / Twitter"], ["website", "My website"], ["friends", "Friends & family"], ["other", "Somewhere else"]];
  let C = null, ST = null;
  const toast = m => { const t = document.createElement("div"); t.className = "afr-toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };
  const rpc = async (n, a) => { const r = await C.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };

  /* ---------- full-screen role screens ---------- */
  function screen(inner, tone) {
    let el = $("#afrScreen"); if (!el) { el = document.createElement("div"); el.id = "afrScreen"; document.body.appendChild(el); }
    el.dataset.tone = tone || ""; el.innerHTML = inner; document.documentElement.classList.add("afr-lock"); return el;
  }
  const closeScreen = () => { const el = $("#afrScreen"); if (el) el.remove(); document.documentElement.classList.remove("afr-lock"); };
  const hero = () => '<section class="afr-hero"><div class="afr-brand"><i><img src="../assets/logo-mark-white.png" alt=""></i><div><b>Affiliate Space</b><small>by JulaDirect</small></div></div><h1>Earn when your friends shop.</h1><p>Share JulaDirect with your people. When someone you referred buys something, you earn a commission.</p><ul class="afr-feats"><li>' + svg("cash") + "<span>" + (ST.default_rate ? esc(ST.default_rate) + "% commission on each referred sale" : "Commission on each referred sale") + "</span></li><li>" + svg("clock") + "<span>Your referral is remembered for " + esc(ST.attribution_days || 30) + " days</span></li><li>" + svg("bolt") + "<span>Paid to Wave, QMoney or Afrimoney" + (ST.minimum_payout ? " from D " + esc(ST.minimum_payout) : "") + "</span></li></ul></section>";
  function terms() {
    return '<ul class="afr-rules"><li>No buying through your own link. Self-referrals earn nothing.</li><li>Do not spam, mislead people or promise things JulaDirect does not offer.</li><li>Commission is confirmed after the order is paid and delivered. If an order is cancelled or refunded, its commission is cancelled too.</li><li>JulaDirect can pause or remove an affiliate who breaks these rules.</li></ul>';
  }
  function onboarding() {
    const el = screen(hero() + '<section class="afr-card"><form id="afrForm" novalidate><h2>' + (ST.require_application ? "Apply to join" : "Join the programme") + '</h2><p class="afr-sub">' + (ST.require_application ? "Tell us how you will share. We review every application." : "It takes a minute. You can start sharing right away.") + '</p>' +
      '<fieldset class="afr-f"><legend>Where will you share?</legend><div class="afr-chips">' + CH.map(c => '<label class="afr-chip"><input type="checkbox" value="' + c[0] + '"><span>' + c[1] + "</span></label>").join("") + "</div></fieldset>" +
      '<label class="afr-f"><span>About how many people can you reach? <em>(optional)</em></span><input id="afrAud" maxlength="120" placeholder="For example: 800 WhatsApp contacts"></label>' +
      '<label class="afr-f"><span>How will you promote JulaDirect? <em>(optional)</em></span><textarea id="afrAbout" maxlength="600" rows="3" placeholder="A few words about you and your audience"></textarea></label>' +
      '<div class="afr-row"><label class="afr-f"><span>Get paid with <em>(optional)</em></span><select id="afrPM"><option value="">Choose later</option><option value="wave">Wave</option><option value="qmoney">QMoney</option><option value="afrimoney">Afrimoney</option><option value="bank_transfer">Bank transfer</option></select></label><label class="afr-f"><span>Number or account</span><input id="afrPA" maxlength="120" inputmode="tel" placeholder="Phone or account"></label></div>' +
      terms() + '<label class="afr-chk"><input type="checkbox" id="afrOk"><span>I have read and agree to the <a href="../affiliate-terms.html" target="_blank" rel="noopener">affiliate terms</a>.</span></label><div class="afr-err" id="afrErr" role="alert"></div><button class="afr-btn afr-btn--p" id="afrGo" type="submit">' + (ST.require_application ? "Send application" : "Join and start earning") + '</button><a class="afr-link" href="../index.html">Back to JulaDirect</a></form></section>');
    $("#afrForm", el).onsubmit = async e => {
      e.preventDefault(); const err = $("#afrErr", el); err.textContent = "";
      if (!$("#afrOk", el).checked) { err.textContent = "Please tick the box to accept the terms."; return; }
      const pa = $("#afrPA", el).value.trim(), pm = $("#afrPM", el).value; if (pa && !pm) { err.textContent = "Choose how you want to be paid, or clear the account."; return; }
      const b = $("#afrGo", el); b.disabled = true; b.textContent = "Sending…";
      try { const r = await rpc("affiliate_apply", { p_channels: [...el.querySelectorAll(".afr-chip input:checked")].map(x => x.value), p_audience: $("#afrAud", el).value, p_about: $("#afrAbout", el).value, p_payout_method: pm || null, p_payout_account: pa || null, p_accept: true });
        if (r.status === "active") { location.reload(); } else { ST.status = "pending"; ST.applied = true; ST.terms_accepted = true; state(); } }
      catch (x) { err.textContent = window.getAuthErrorMessage ? (x.message || "Something went wrong.") : (x.message || "Something went wrong."); b.disabled = false; b.textContent = ST.require_application ? "Send application" : "Join and start earning"; }
    };
  }
  function notice(title, body, tone, extra) {
    screen(hero() + '<section class="afr-card"><div class="afr-state"><div class="afr-state__i">' + svg(tone === "bad" ? "shield" : "clock", 28) + "</div><h2>" + esc(title) + "</h2><p>" + body + "</p>" + (extra || "") + '<a class="afr-btn" href="../index.html">Back to JulaDirect</a><a class="afr-link" href="mailto:juladirect@gmail.com">Need help? juladirect@gmail.com</a></div></section>', tone);
  }
  function state() {
    if (!ST.enabled) return notice("The affiliate programme is paused", "New referrals are not being tracked right now. Please check back soon.", "bad");
    if (ST.status === "rejected") return notice("Your application was not approved", ST.note ? esc(ST.note) : "We could not approve this application right now.", "bad");
    if (ST.status === "suspended" || ST.status === "disabled") return notice("Your affiliate account is paused", ST.note ? esc(ST.note) : "Please contact JulaDirect support to find out why.", "bad");
    if (!ST.terms_accepted) return onboarding();
    if (ST.status === "pending") return notice("Your application is in review", "Thank you. We usually reply within a couple of days. You will see your dashboard here as soon as you are approved.", "wait");
    closeScreen(); panel();
  }

  /* ---------- performance panel ---------- */
  const chg = (a, b) => b ? (a >= b ? "up " : "down ") + Math.abs(Math.round((a - b) / b * 100)) + "% vs earlier" : "";
  function chart(s) { if (!s.length) return ""; const W = 640, H = 200, P = { l: 40, r: 10, t: 10, b: 24 }, m = Math.max(1, ...s.map(x => N(x.commission))), x = i => P.l + (s.length === 1 ? (W - P.l - P.r) / 2 : i * (W - P.l - P.r) / (s.length - 1)), y = v => P.t + (H - P.t - P.b) * (1 - v / m); const path = s.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(N(d.commission)).toFixed(1)).join(" "), step = Math.ceil(s.length / 6);
    return '<svg viewBox="0 0 ' + W + " " + H + '" class="afr-svg" role="img" aria-label="Commission by day">' + [0, .5, 1].map(f => '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(m * f) + '" y2="' + y(m * f) + '" class="afr-g"/><text x="' + (P.l - 6) + '" y="' + (y(m * f) + 4) + '" text-anchor="end" class="afr-ax">' + Math.round(m * f) + "</text>").join("") + '<path d="' + path + " L" + x(s.length - 1) + " " + (H - P.b) + " L" + x(0) + " " + (H - P.b) + 'Z" class="afr-a"/><path d="' + path + '" class="afr-l"/>' + s.map((d, i) => i % step === 0 ? '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle" class="afr-ax">' + esc(d.d.slice(5)) + "</text>" : "").join("") + "</svg>"; }
  const SHARE = code => { const url = location.origin + "/?ref=" + encodeURIComponent(code); return { url, msgs: [["Short and friendly", "I shop on JulaDirect for phones, fashion and more, delivered in The Gambia. Have a look: " + url], ["For a post", "Looking for good prices on phones, TVs, fashion and home items? JulaDirect has verified sellers and delivery across The Gambia. Start here: " + url], ["For a group", "Tip for this group: JulaDirect is where I find good deals. Pay when you are ready and track your order. " + url]] }; };
  async function panel() {
    const host = $('[data-section="overview"] .affiliate-hero'); if (!host || $("#afrPanel")) return; let days = 30, O = null;
    const sec = document.createElement("section"); sec.id = "afrPanel"; sec.className = "afr-panel"; host.after(sec);
    const share = SHARE(ST.code || ""), esel = n => n;
    const draw = () => {
      if (!O) { sec.innerHTML = '<div class="afr-load">Loading your performance…</div>'; return; }
      const cr = O.clicks ? (O.orders / O.clicks * 100) : 0;
      sec.innerHTML = '<div class="afr-bar"><h2>Your performance</h2><div class="afr-seg" role="group" aria-label="Period">' + [7, 30, 90].map(d => '<button type="button" data-d="' + d + '" aria-pressed="' + (d === days) + '">' + d + " days</button>").join("") + "</div></div>" +
        '<div class="afr-kpis"><div class="afr-kpi"><small>Link clicks</small><b>' + N(O.clicks).toLocaleString() + "</b><em>" + chg(N(O.clicks), N(O.prev_clicks)) + '</em></div><div class="afr-kpi"><small>Referred orders</small><b>' + N(O.orders) + "</b><em>" + (O.clicks ? cr.toFixed(1) + "% of clicks bought" : "") + '</em></div><div class="afr-kpi"><small>Commission earned</small><b>' + D(O.commission) + "</b><em>" + chg(N(O.commission), N(O.prev_commission)) + '</em></div><div class="afr-kpi"><small>Ready to withdraw</small><b>' + D(O.approved) + "</b><em>" + D(O.pending) + " still being confirmed</em></div></div>" +
        '<div class="afr-two"><div class="afr-box"><h3>Commission by day</h3>' + (N(O.commission) ? chart(O.series) : '<p class="afr-none">No commission yet. Share your link below to get your first sale.</p>') + '</div><div class="afr-box"><h3>Best products</h3>' + (O.top_products.length ? '<ol class="afr-top">' + O.top_products.map(p => "<li><span><b>" + esc(p.title) + "</b><small>" + p.orders + " order" + (p.orders === 1 ? "" : "s") + "</small></span><em>" + D(p.commission) + "</em></li>").join("") + "</ol>" : '<p class="afr-none">Your best-selling links will show up here.</p>') + "</div></div>" +
        '<div class="afr-box afr-share"><h3>Share kit</h3><p class="afr-sub">Your general link takes people to JulaDirect and credits you for ' + esc(ST.attribution_days || 30) + ' days. For one product, copy its link from the Products tab.</p><div class="afr-link-row"><input id="afrUrl" readonly value="' + esc(share.url) + '" aria-label="Your referral link"><button type="button" class="afr-btn afr-btn--p" id="afrCopy">' + svg("copy", 18) + 'Copy link</button></div><div class="afr-msgs">' + share.msgs.map((m, i) => '<div class="afr-msg"><b>' + esc(m[0]) + "</b><p>" + esc(m[1]) + '</p><div><a class="afr-btn" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(m[1]) + '">' + svg("wa", 18) + 'WhatsApp</a><button type="button" class="afr-btn" data-copy="' + i + '">' + svg("copy", 18) + 'Copy text</button></div></div>').join("") + "</div>" + (navigator.share ? '<button type="button" class="afr-btn" id="afrNative">' + svg("share", 18) + "More ways to share</button>" : "") + "</div>" +
        '<div class="afr-box"><h3>This month\'s top affiliates</h3>' + (O.leaderboard.length ? '<ol class="afr-lb">' + O.leaderboard.map(r => '<li class="' + (r.me ? "me" : "") + '"><span class="n">' + r.rank + "</span><span>" + esc(r.me ? "You" : r.name) + "</span><em>" + r.orders + " order" + (r.orders === 1 ? "" : "s") + "</em></li>").join("") + "</ol>" + (O.my_rank && !O.leaderboard.some(r => r.me) ? '<p class="afr-sub">You are number ' + O.my_rank + " of " + O.ranked_affiliates + " this month.</p>" : "") : '<p class="afr-none">Be the first this month. Orders count, not earnings, so everyone has a fair shot.</p>') + "</div>";
      sec.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { days = +b.dataset.d; load(); });
      const cp = (t) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Copied"), () => toast("Press and hold to copy"));
      $("#afrCopy", sec).onclick = () => cp(share.url); sec.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => cp(share.msgs[+b.dataset.copy][1]));
      const nat = $("#afrNative", sec); if (nat) nat.onclick = () => navigator.share({ title: "JulaDirect", text: share.msgs[0][1], url: share.url }).catch(() => {});
    };
    const load = async () => { O = null; draw(); try { O = await rpc("affiliate_overview", { p_days: days }); draw(); } catch (e) { sec.innerHTML = '<div class="afr-load">Performance is not available yet.</div>'; } };
    load();
  }

  (async function boot() {
    if (!window.GamBasketAuth) return;
    try { await window.GamBasketAuth.ready(); const s = await window.GamBasketAuth.getSession(); if (!s || !s.user) return; C = window.GamBasketAuth.getClient(); ST = await rpc("affiliate_my_status"); }
    catch (e) { return; /* migration not applied yet: the old page keeps working */ }
    if (document.readyState === "loading") await new Promise(r => document.addEventListener("DOMContentLoaded", r));
    state();
  })();
})();
