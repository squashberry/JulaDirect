/* Admin Console: Advertising.
   Review queue, placements and prices, payments, advertisers, performance and settings.
   Every action is a server call (ads_admin_*). The screen only changes after the server confirms it.
   Refunds here only RECORD a refund that was already made in ModemPay. No money moves from this page. */
(function () {
  "use strict";
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var money = function (n) { return "D " + Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }); };
  var num = function (n) { return Number(n || 0).toLocaleString(); };
  var day = function (d) { return d ? new Date(String(d).length === 10 ? d + "T00:00:00" : d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "-"; };
  var when = function (d) { return d ? new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-"; };
  var ctr = function (i, c) { return i > 0 ? (c / i * 100).toFixed(2) + "%" : "-"; };
  var safeUrl = function (u) { try { var x = new URL(u); return x.protocol === "https:" ? x.href : ""; } catch (e) { return ""; } };
  var STATUS = { draft: ["Draft", ""], pending_payment: ["Awaiting payment", "warn"], pending_review: ["Needs review", "info"], approved: ["Approved", "good"], scheduled: ["Scheduled", "info"], active: ["Active", "good"], paused: ["Paused", "warn"], rejected: ["Rejected", "bad"], expired: ["Ended", ""], cancelled: ["Cancelled", ""] };
  var PAY = { pending: ["Pending", "warn"], succeeded: ["Paid", "good"], failed: ["Failed", "bad"], refunded: ["Refunded", ""], partially_refunded: ["Part refunded", "warn"], cancelled: ["Cancelled", ""] };
  var ERR = {
    NOT_ADMIN: "Administrator access is required.", NOT_FOUND: "That record no longer exists.", INVALID_STATE: "That is not possible in the campaign's current state. Refresh and try again.",
    REASON_REQUIRED: "Please give a reason of at least 5 characters. The advertiser will see it.", PRICE_MUST_BE_POSITIVE: "An active price must be above zero.",
    REFUND_DETAILS_REQUIRED: "Enter the refunded amount and the ModemPay reference.", REFUND_EXCEEDS_PAYMENT: "That is more than was paid.", PAUSED_BY_ADVERTISER: "The advertiser paused this campaign."
  };
  function msg(e) { var m = (e && (e.message || e.details)) || String(e || ""); for (var k in ERR) if (m.indexOf(k) > -1) return ERR[k]; return /fetch|network/i.test(m) ? "Could not reach the server. Check your connection." : /does not exist|schema cache/i.test(m) ? "The advertising backend is not installed yet. Apply the ads migration first." : "Something went wrong. " + m.slice(0, 140); }
  function pill(map, s) { var x = map[s] || [s, ""]; return '<span class="aa-pill ' + x[1] + '">' + esc(x[0]) + "</span>"; }
  function state(h, t, p) { h.innerHTML = '<div class="aa-state"><h3>' + esc(t) + "</h3>" + (p ? "<p>" + esc(p) + "</p>" : "") + "</div>"; }
  function failure(h, e, retry) { h.innerHTML = '<div class="aa-state"><h3>Could not load this</h3><p>' + esc(msg(e)) + '</p><p><button type="button" class="aa-btn" data-retry>Try again</button></p></div>'; var b = h.querySelector("[data-retry]"); if (b) b.onclick = retry; }
  function toast(t, bad) { var d = document.createElement("div"); d.setAttribute("role", "status"); d.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9100;padding:11px 16px;border-radius:12px;font-weight:700;color:#fff;max-width:90vw;background:" + (bad ? "#d92d20" : "#067647"); d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 3600); }

  /* A small accessible dialog. fields: [{k,label,type,help,req,value}]. onOk(values) may throw; the dialog stays open and shows the error. */
  function dialog(o) {
    return new Promise(function (resolve) {
      var back = document.createElement("div"); back.className = "aa-back";
      var f = (o.fields || []).map(function (x) { return '<label class="aa-f">' + esc(x.label) + (x.type === "textarea" ? '<textarea class="aa-in" data-k="' + x.k + '" maxlength="500"></textarea>' : '<input class="aa-in" data-k="' + x.k + '" type="' + (x.type || "text") + '"' + (x.step ? ' step="' + x.step + '"' : "") + ' value="' + esc(x.value == null ? "" : x.value) + '">') + (x.help ? "<small>" + esc(x.help) + "</small>" : "") + "</label>"; }).join("");
      back.innerHTML = '<div class="aa-dlg" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '"><h3>' + esc(o.title) + "</h3>" + (o.body ? '<p class="aa-help">' + o.body + "</p>" : "") + f + '<p class="aa-note" role="alert" hidden></p><div class="aa-row" style="justify-content:flex-end"><button type="button" class="aa-btn" data-x>Cancel</button><button type="button" class="aa-btn ' + (o.danger ? "d" : "p") + '" data-ok>' + esc(o.ok || "Confirm") + "</button></div></div>";
      document.body.appendChild(back);
      var ok = back.querySelector("[data-ok]"), er = back.querySelector(".aa-note"), prev = document.activeElement;
      function close(v) { document.removeEventListener("keydown", key); back.remove(); if (prev && prev.focus) prev.focus(); resolve(v); }
      function key(e) { if (e.key === "Escape") close(false); }
      document.addEventListener("keydown", key);
      back.querySelector("[data-x]").onclick = function () { close(false); };
      back.addEventListener("mousedown", function (e) { if (e.target === back) close(false); });
      ok.onclick = async function () {
        var v = {}; back.querySelectorAll("[data-k]").forEach(function (i) { v[i.getAttribute("data-k")] = i.value.trim(); });
        ok.disabled = true; er.hidden = true;
        try { await o.onOk(v); close(true); } catch (e) { er.textContent = msg(e); er.hidden = false; ok.disabled = false; }
      };
      var first = back.querySelector("[data-k]") || ok; first.focus();
    });
  }

  async function mount(host) {
    var st = host.querySelector("#st"), C;
    try {
      await GamBasketAuth.ready(); var s = await GamBasketAuth.getSession();
      if (!s || !s.user) { st.textContent = "Please sign in with an administrator account."; return; }
      C = GamBasketAuth.getClient();
      var r = await C.rpc("is_juladirect_admin");
      if (r.error || !r.data) { st.textContent = "Administrator access is required."; return; }
    } catch (e) { st.textContent = "Could not verify administrator access."; return; }
    async function rpc(n, a) { var r = await C.rpc(n, a || {}); if (r.error) throw r.error; return r.data; }

    var TABS = [["review", "Review queue"], ["placements", "Placements and prices"], ["payments", "Payments"], ["advertisers", "Advertisers"], ["performance", "Performance"], ["settings", "Settings"]];
    var S = { tab: "review", filter: "pending_review", counts: {}, q: "", sel: null, badge: 0 };
    host.innerHTML = '<div class="aa-head"><div><h2>Advertising</h2><p>Review campaigns, set prices and slots, check payments and see what ads earn.</p></div></div><div class="aa-tabs" role="tablist" id="tabs"></div><div id="pane"></div>';
    var tabs = host.querySelector("#tabs"), pane = host.querySelector("#pane");
    function paintTabs() {
      tabs.innerHTML = TABS.map(function (t) { var n = t[0] === "review" ? S.counts.pending_review : t[0] === "payments" ? S.badge : 0; return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '">' + t[1] + (n ? '<span class="aa-n" aria-label="' + n + ' waiting">' + n + "</span>" : "") + "</button>"; }).join("");
    }
    tabs.addEventListener("click", function (e) { var b = e.target.closest("[data-t]"); if (!b) return; S.tab = b.dataset.t; go(); });
    function go() { paintTabs(); ({ review: viewReview, placements: viewPlacements, payments: viewPayments, advertisers: viewAdvertisers, performance: viewPerf, settings: viewSettings })[S.tab](); }
    rpc("ads_admin_overview").then(function (o) { S.badge = Number(o.payments_needing_review) || 0; paintTabs(); }).catch(function () {});

    /* ---------------- review queue ---------------- */
    var FILTERS = [["pending_review", "Needs review"], ["pending_payment", "Awaiting payment"], ["active", "Active"], ["scheduled", "Scheduled"], ["paused", "Paused"], ["rejected", "Rejected"], ["expired", "Ended"], ["cancelled", "Cancelled"], ["", "All"]];
    async function viewReview() {
      pane.innerHTML = '<div class="aa-chips" id="rf" role="group" aria-label="Filter campaigns"></div><div class="aa-split" id="sp"><section class="aa-q" id="rq" aria-label="Campaigns"></section><section class="aa-d" id="rd" aria-live="polite"></section></div>';
      var rq = pane.querySelector("#rq"), rd = pane.querySelector("#rd"), sp = pane.querySelector("#sp"), rf = pane.querySelector("#rf");
      function chips() { rf.innerHTML = FILTERS.map(function (f) { var n = f[0] ? S.counts[f[0]] : Object.keys(S.counts).reduce(function (a, k) { return a + S.counts[k]; }, 0); return '<button type="button" class="aa-chip" data-f="' + f[0] + '" aria-pressed="' + (S.filter === f[0]) + '">' + f[1] + (n != null ? "<b>" + n + "</b>" : "") + "</button>"; }).join(""); }
      rf.addEventListener("click", function (e) { var b = e.target.closest("[data-f]"); if (!b) return; S.filter = b.dataset.f; S.sel = null; sp.classList.remove("show-d"); load(); });
      async function load(keep) {
        chips(); state(rq, "Loading campaigns"); if (!keep) rd.innerHTML = "";
        try {
          var r = await rpc("ads_admin_list", { p_status: S.filter || null, p_search: S.q || null, p_limit: 100, p_offset: 0 }); S.counts = r.counts || {}; chips(); paintTabs();
          var items = r.items || [];
          rq.innerHTML = '<input class="aa-in" id="rs" type="search" aria-label="Search campaigns or advertisers" placeholder="Search campaign or advertiser" value="' + esc(S.q) + '">' +
            (items.length ? items.map(function (c) { return '<button type="button" class="aa-qi' + (c.id === S.sel ? " on" : "") + '" data-id="' + esc(c.id) + '"><span class="r"><b>' + esc(c.name) + "</b>" + pill(STATUS, c.display_status) + "</span><small>" + esc(c.placement_name) + " · " + esc((c.advertiser || {}).display_name) + "</small><small>" + day(c.start_date) + " to " + day(c.end_date) + " · " + money(c.amount_due) + (c.payment_needs_review ? " · payment needs a look" : "") + "</small></button>"; }).join("") : '<div class="aa-state"><h3>Nothing here</h3><p>' + (S.q ? "No campaign matches your search." : "No campaigns in this view.") + "</p></div>");
          var si = rq.querySelector("#rs"), t; si.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { S.q = si.value.trim(); load(true).then(function () { var n = rq.querySelector("#rs"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 300); });
          if (!keep && !S.sel && items.length && window.innerWidth > 900) open(items[0].id);
        } catch (e) { failure(rq, e, function () { load(keep); }); }
      }
      rq.addEventListener("click", function (e) { var b = e.target.closest("[data-id]"); if (b) open(b.dataset.id); });
      async function open(id) {
        S.sel = id; sp.classList.add("show-d"); rq.querySelectorAll(".aa-qi").forEach(function (b) { b.classList.toggle("on", b.dataset.id === id); });
        state(rd, "Loading campaign");
        try { paint(await rpc("ads_admin_get", { p_campaign_id: id })); } catch (e) { failure(rd, e, function () { open(id); }); }
      }
      function act(c, kind) {
        var map = {
          approve: { title: "Approve this campaign?", body: c.paid_at ? "It is paid, so it will run on its start date." : "It is not paid yet. Approval does not make it run: it only starts after payment is confirmed by ModemPay.", ok: "Approve", fn: function () { return rpc("ads_admin_review", { p_campaign_id: c.id, p_decision: "approve" }); } },
          reject: { title: "Reject this campaign", body: "The advertiser sees this reason." + (c.paid_at ? " It is already paid, so the payment will be flagged for a refund decision." : ""), ok: "Reject", danger: true, reason: 1, fn: function (v) { return rpc("ads_admin_review", { p_campaign_id: c.id, p_decision: "reject", p_reason: v.reason }); } },
          pause: { title: "Pause this campaign", body: "It stops showing right away. The advertiser cannot resume it.", ok: "Pause", danger: true, reason: 1, fn: function (v) { return rpc("ads_admin_set_state", { p_campaign_id: c.id, p_action: "pause", p_reason: v.reason }); } },
          resume: { title: "Resume this campaign?", body: "It shows again if it is paid, approved and inside its dates.", ok: "Resume", fn: function () { return rpc("ads_admin_set_state", { p_campaign_id: c.id, p_action: "resume" }); } },
          remove: { title: "Remove this campaign", body: "It stops for good and its slot is released." + (c.paid_at ? " The payment is flagged so you can decide on a refund." : ""), ok: "Remove", danger: true, reason: 1, fn: function (v) { return rpc("ads_admin_set_state", { p_campaign_id: c.id, p_action: "remove", p_reason: v.reason }); } }
        }[kind];
        dialog({ title: map.title, body: map.body, ok: map.ok, danger: map.danger, fields: map.reason ? [{ k: "reason", label: "Reason", type: "textarea", help: "At least 5 characters." }] : [], onOk: map.fn }).then(function (done) { if (done) { toast("Done."); load(true); open(c.id); } });
      }
      var ACTS = { pending_review: ["approve", "reject", "remove"], pending_payment: ["approve", "reject", "remove"], approved: ["pause", "remove"], paused: ["resume", "remove"], draft: [], rejected: [], cancelled: [] };
      var AL = { approve: "Approve", reject: "Reject", pause: "Pause", resume: "Resume", remove: "Remove" };
      function paint(c) {
        var a = c.advertiser || {}, acts = ACTS[c.status] || [], pr = c.product, dest = safeUrl(c.destination_url);
        var notes = "";
        if (c.review_decision === "approved" && !c.paid_at) notes += '<p class="aa-note">Approved but not paid. It will not run until payment is confirmed.</p>';
        if (c.product_blocked) notes += '<p class="aa-note">This product is not approved or is out of stock, so the ad is not being shown.</p>';
        if (c.cancellation_requested) notes += '<p class="aa-note">The advertiser asked to cancel this campaign. Decide on removal and any refund.</p>';
        if (c.paused_by) notes += '<p class="aa-note i">Paused by ' + esc(c.paused_by) + ".</p>";
        var cap = c.placement_capacity ? '<div class="aa-sp" role="img" aria-label="Slot use"><i style="width:' + Math.min(100, Math.round((c.availability_peak || 0) / c.placement_capacity * 100)) + '%"></i></div><p class="aa-help">Busiest day in this window: ' + (c.availability_peak || 0) + " of " + c.placement_capacity + " slots booked (including this one).</p>" : "";
        var series = c.series || [], mx = Math.max.apply(null, series.map(function (x) { return x.impressions; }).concat([1]));
        rd.innerHTML = '<button type="button" class="aa-btn aa-back-l" data-back>Back to list</button><div class="aa-card"><div class="aa-row" style="justify-content:space-between"><div><h3>' + esc(c.name) + '</h3><p class="aa-help">' + esc(c.placement_name) + (c.scope_key ? " · " + esc(c.scope_key) : "") + " · " + day(c.start_date) + " to " + day(c.end_date) + " (" + c.duration_days + ' days)</p></div>' + pill(STATUS, c.display_status) + "</div>" + notes +
          (c.rejection_reason ? '<p class="aa-note">Rejection reason: ' + esc(c.rejection_reason) + "</p>" : "") +
          '<div class="aa-row" role="group" aria-label="Actions">' + (acts.length ? acts.map(function (k) { return '<button type="button" class="aa-btn ' + (k === "approve" || k === "resume" ? "p" : k === "reject" || k === "remove" || k === "pause" ? "d" : "") + '" data-act="' + k + '">' + AL[k] + "</button>"; }).join("") : '<span class="aa-help">No action is available in this state.</span>') + "</div></div>" +
          '<div class="aa-card"><h3>What the advertiser submitted</h3><dl class="aa-kv"><div><dt>Amount</dt><dd>' + money(c.amount_due) + (c.paid_at ? " · paid " + when(c.paid_at) : " · unpaid") + "</dd></div><div><dt>Submitted</dt><dd>" + when(c.submitted_at) + "</dd></div><div><dt>Headline</dt><dd>" + esc(c.headline || "-") + "</dd></div><div><dt>Destination</dt><dd>" + (dest ? '<a href="' + esc(dest) + '" target="_blank" rel="noopener noreferrer">' + esc(dest) + "</a>" : esc(c.destination_url || (pr ? "The product page" : "-"))) + "</dd></div></dl>" +
          (pr ? '<div class="aa-row"><img alt="" src="' + esc(safeUrl(pr.image)) + '" width="56" height="56" style="border-radius:10px;object-fit:cover"><div><b>' + esc(pr.title) + '</b><div class="aa-help">' + money(pr.price) + " · stock " + esc(pr.stock) + " · product " + esc(pr.status) + "</div></div></div>" : "") +
          ((c.creatives || []).length ? '<div class="aa-pv">' + c.creatives.map(function (x) { return '<figure><img alt="' + esc(x.alt_text || "Advertiser banner") + '" src="' + esc(safeUrl(x.image_url)) + '"><figcaption>' + esc(x.device) + " · " + esc(x.width) + "x" + esc(x.height) + "</figcaption></figure>"; }).join("") + "</div>" : "") + cap + "</div>" +
          '<div class="aa-card"><h3>Advertiser</h3><dl class="aa-kv"><div><dt>Name</dt><dd>' + esc(a.display_name) + (a.business_name ? " · " + esc(a.business_name) : "") + "</dd></div><div><dt>Type</dt><dd>" + esc(a.kind) + "</dd></div><div><dt>Contact</dt><dd>" + esc(a.contact_email || "-") + (a.phone ? " · " + esc(a.phone) : "") + "</dd></div><div><dt>History</dt><dd>" + esc(a.campaign_count) + " campaigns · " + money(a.total_paid) + " paid</dd></div><div><dt>Account</dt><dd>" + pill({ active: ["Active", "good"], suspended: ["Suspended", "bad"] }, a.status) + "</dd></div></dl>" +
          '<div class="aa-row"><button type="button" class="aa-btn sm ' + (a.status === "active" ? "d" : "") + '" data-adv="' + (a.status === "active" ? "suspended" : "active") + '">' + (a.status === "active" ? "Suspend advertiser" : "Reactivate advertiser") + "</button></div></div>" +
          '<div class="aa-card"><h3>Payments</h3>' + ((c.payments || []).length ? '<div class="aa-tw"><table><thead><tr><th>Receipt</th><th class="n">Amount</th><th>Status</th><th>Paid</th><th></th></tr></thead><tbody>' + c.payments.map(function (p) { return "<tr><td>" + esc(p.receipt_number || "-") + '</td><td class="n">' + money(p.amount) + (p.refunded_amount > 0 ? '<br><small class="aa-dim">refunded ' + money(p.refunded_amount) + "</small>" : "") + "</td><td>" + pill(PAY, p.status) + (p.needs_review ? ' <span class="aa-pill bad">Needs a look</span>' : "") + "</td><td>" + when(p.paid_at) + "</td><td>" + (p.status === "succeeded" || p.status === "partially_refunded" ? '<button type="button" class="aa-btn sm" data-refund="' + esc(p.id) + '" data-amt="' + (p.amount - p.refunded_amount) + '">Record refund</button>' : "") + "</td></tr>" + (p.review_note ? '<tr><td colspan="5"><small class="aa-dim">' + esc(p.review_note) + "</small></td></tr>" : ""); }).join("") + "</tbody></table></div>" : '<p class="aa-help">No payment attempts yet.</p>') + "</div>" +
          '<div class="aa-card"><h3>Performance</h3><dl class="aa-kv"><div><dt>Impressions</dt><dd>' + num(c.impressions) + "</dd></div><div><dt>Clicks</dt><dd>" + num(c.clicks) + "</dd></div><div><dt>Click rate</dt><dd>" + ctr(c.impressions, c.clicks) + "</dd></div></dl>" + (series.length ? '<div class="aa-bars" role="img" aria-label="Daily impressions">' + series.map(function (x) { return '<i title="' + esc(x.day) + ": " + x.impressions + ' impressions" style="height:' + Math.max(3, Math.round(x.impressions / mx * 100)) + '%"></i>'; }).join("") + "</div>" : '<p class="aa-help">No views recorded yet.</p>') + "</div>" +
          '<div class="aa-card"><h3>Activity log</h3>' + ((c.events || []).length ? '<ol style="margin:0;padding-left:18px;display:grid;gap:6px">' + c.events.map(function (e) { var d = e.detail && (e.detail.reason || e.detail.note); return "<li><b>" + esc(String(e.action).replace(/_/g, " ")) + '</b> <span class="aa-dim">by ' + esc(e.actor_role) + " · " + when(e.created_at) + "</span>" + (d ? "<br><small>" + esc(d) + "</small>" : "") + "</li>"; }).join("") + "</ol>" : '<p class="aa-help">Nothing yet.</p>') + "</div>";
        rd.querySelector("[data-back]").onclick = function () { sp.classList.remove("show-d"); };
        rd.querySelectorAll("[data-act]").forEach(function (b) { b.onclick = function () { act(c, b.dataset.act); }; });
        rd.querySelectorAll("[data-refund]").forEach(function (b) { b.onclick = function () { refund(b.dataset.refund, Number(b.dataset.amt), function () { open(c.id); load(true); }); }; });
        var ab = rd.querySelector("[data-adv]"); if (ab) ab.onclick = function () { setAdv(a.id, a.display_name, ab.dataset.adv, function () { open(c.id); }); };
      }
      load();
    }
    function refund(id, max, done) {
      dialog({ title: "Record a refund", body: "This only <b>records</b> a refund you have already made in ModemPay. No money moves from this page.", ok: "Record refund", fields: [{ k: "amount", label: "Amount refunded (GMD)", type: "number", step: "0.01", value: max, help: "Up to " + money(max) }, { k: "reference", label: "ModemPay refund reference" }, { k: "note", label: "Note (optional)", type: "textarea" }],
        onOk: function (v) { return rpc("ads_admin_record_refund", { p_payment_id: id, p_amount: Number(v.amount), p_reference: v.reference, p_note: v.note || null }); } }).then(function (ok) { if (ok) { toast("Refund recorded."); done(); } });
    }
    function setAdv(id, name, status, done) {
      dialog({ title: (status === "suspended" ? "Suspend " : "Reactivate ") + name + "?", body: status === "suspended" ? "Their campaigns stop showing and they cannot create new ones." : "They can advertise again.", ok: status === "suspended" ? "Suspend" : "Reactivate", danger: status === "suspended", fields: [{ k: "reason", label: "Reason (optional)", type: "textarea" }],
        onOk: function (v) { return rpc("ads_admin_set_advertiser_status", { p_advertiser_id: id, p_status: status, p_reason: v.reason || null }); } }).then(function (ok) { if (ok) { toast("Updated."); done(); } });
    }

    /* ---------------- placements and prices ---------------- */
    async function viewPlacements() {
      state(pane, "Loading placements");
      try {
        var list = await rpc("ads_admin_placements");
        var anyInactive = list.some(function (p) { return !(p.prices || []).some(function (x) { return x.is_active; }); });
        pane.innerHTML = (anyInactive ? '<p class="aa-note">Some placements have no active price, so advertisers cannot buy them yet. Prices start switched off. Set a real price, tick Active, then Save.</p>' : "") +
          list.map(function (p) {
            return '<section class="aa-card" data-pl="' + esc(p.id) + '"><div class="aa-row" style="justify-content:space-between"><h3>' + esc(p.name) + '</h3><label class="aa-row"><input type="checkbox" data-f="is_active"' + (p.is_active ? " checked" : "") + '> Visible and bookable</label></div>' +
              '<div class="aa-pv"><label class="aa-f">Name<input class="aa-in" data-f="name" value="' + esc(p.name) + '"></label><label class="aa-f">Slots at the same time<input class="aa-in" type="number" min="1" max="50" data-f="capacity" value="' + esc(p.capacity) + '"><small>How many ads can run on one day. Prevents overselling.</small></label><label class="aa-f">Order<input class="aa-in" type="number" data-f="sort_order" value="' + esc(p.sort_order) + '"></label></div>' +
              '<label class="aa-f">Description shown to advertisers<input class="aa-in" data-f="description" value="' + esc(p.description || "") + '"></label><div><button type="button" class="aa-btn sm p" data-save-pl>Save placement</button></div>' +
              '<div class="aa-tw"><table><thead><tr><th>Duration</th><th class="n">Price (GMD)</th><th>Active</th><th></th></tr></thead><tbody>' + (p.prices || []).map(function (x) { return '<tr data-d="' + x.duration_days + '"><td>' + x.duration_days + ' days</td><td class="n"><input class="aa-in" style="max-width:130px;text-align:right" type="number" min="0" step="0.01" value="' + esc(x.price) + '" data-pr></td><td><input type="checkbox" data-pa' + (x.is_active ? " checked" : "") + '></td><td><button type="button" class="aa-btn sm" data-save-pr>Save price</button></td></tr>'; }).join("") +
              '<tr data-new="1"><td><input class="aa-in" style="max-width:90px" type="number" min="1" max="90" placeholder="days" data-nd></td><td class="n"><input class="aa-in" style="max-width:130px;text-align:right" type="number" min="0" step="0.01" placeholder="price" data-pr></td><td><input type="checkbox" data-pa></td><td><button type="button" class="aa-btn sm" data-save-pr>Add duration</button></td></tr></tbody></table></div></section>';
          }).join("");
        pane.onclick = async function (e) {
          var card = e.target.closest("[data-pl]"); if (!card) return; var id = card.dataset.pl, b = e.target.closest("button"); if (!b) return;
          b.disabled = true;
          try {
            if (b.hasAttribute("data-save-pl")) {
              var d = {}; card.querySelectorAll("[data-f]").forEach(function (i) { d[i.dataset.f] = i.type === "checkbox" ? String(i.checked) : i.value; });
              await rpc("ads_admin_upsert_placement", { p_id: id, p_data: d }); toast("Placement saved.");
            } else if (b.hasAttribute("data-save-pr")) {
              var tr = b.closest("tr"), dur = tr.dataset.new ? Number(tr.querySelector("[data-nd]").value) : Number(tr.dataset.d), pr = Number(tr.querySelector("[data-pr]").value), act = tr.querySelector("[data-pa]").checked;
              if (!(dur >= 1 && dur <= 90)) throw new Error("Enter a duration from 1 to 90 days.");
              if (act && !(pr > 0)) throw new Error("PRICE_MUST_BE_POSITIVE");
              await rpc("ads_admin_upsert_price", { p_placement: id, p_duration: dur, p_price: pr, p_active: act }); toast("Price saved."); if (tr.dataset.new) viewPlacements();
            }
          } catch (er) { toast(msg(er), true); } finally { b.disabled = false; }
        };
      } catch (e) { failure(pane, e, viewPlacements); }
    }

    /* ---------------- payments ---------------- */
    var PF = [["", "All"], ["needs_review", "Needs a look"], ["succeeded", "Paid"], ["pending", "Pending"], ["failed", "Failed"], ["partially_refunded", "Part refunded"], ["refunded", "Refunded"]];
    async function viewPayments() {
      S.pf = S.pf || "needs_review";
      pane.innerHTML = '<div class="aa-chips" role="group" aria-label="Filter payments">' + PF.map(function (f) { return '<button type="button" class="aa-chip" data-f="' + f[0] + '" aria-pressed="' + (S.pf === f[0]) + '">' + f[1] + "</button>"; }).join("") + '</div><div class="aa-card"><div class="aa-tw" id="pt"></div></div><p class="aa-help">Payments are confirmed by ModemPay through a signed webhook, never by the browser. A payment marked "Needs a look" had a mismatched amount, was a duplicate, or belongs to a rejected or removed campaign.</p>';
      pane.querySelector(".aa-chips").onclick = function (e) { var b = e.target.closest("[data-f]"); if (b) { S.pf = b.dataset.f; viewPayments(); } };
      var pt = pane.querySelector("#pt"); state(pt, "Loading payments");
      try {
        var rows = await rpc("ads_admin_payments", { p_filter: S.pf || null, p_limit: 200 });
        S.badge = S.pf === "needs_review" ? rows.length : S.badge; paintTabs();
        if (!rows.length) return state(pt, "No payments here", S.pf === "needs_review" ? "Nothing needs a decision." : "");
        pt.innerHTML = "<table><thead><tr><th>Date</th><th>Campaign</th><th>Advertiser</th><th class=\"n\">Amount</th><th>Status</th><th>Receipt</th><th></th></tr></thead><tbody>" + rows.map(function (p) { return "<tr><td>" + when(p.paid_at || p.created_at) + '</td><td><a href="#" data-c="' + esc(p.campaign_id) + '">' + esc(p.campaign_name) + "</a></td><td>" + esc(p.advertiser) + '</td><td class="n">' + money(p.amount) + (p.refunded_amount > 0 ? '<br><small class="aa-dim">refunded ' + money(p.refunded_amount) + "</small>" : "") + "</td><td>" + pill(PAY, p.status) + (p.needs_review ? ' <span class="aa-pill bad">Needs a look</span>' : "") + "</td><td>" + esc(p.receipt_number || "-") + "</td><td>" + (p.status === "succeeded" || p.status === "partially_refunded" ? '<button type="button" class="aa-btn sm" data-refund="' + esc(p.id) + '" data-amt="' + (p.amount - p.refunded_amount) + '">Record refund</button>' : "") + "</td></tr>" + (p.review_note ? '<tr><td colspan="7"><small class="aa-dim">' + esc(p.review_note) + "</small></td></tr>" : ""); }).join("") + "</tbody></table>";
        pt.onclick = function (e) {
          var r = e.target.closest("[data-refund]"); if (r) return refund(r.dataset.refund, Number(r.dataset.amt), viewPayments);
          var c = e.target.closest("[data-c]"); if (c) { e.preventDefault(); S.tab = "review"; S.filter = ""; S.sel = null; go(); }
        };
      } catch (e) { failure(pt, e, viewPayments); }
    }

    /* ---------------- advertisers ---------------- */
    async function viewAdvertisers() {
      pane.innerHTML = '<div class="aa-card"><input class="aa-in" id="as" type="search" aria-label="Search advertisers" placeholder="Search name, business or email" value="' + esc(S.aq || "") + '"><div class="aa-tw" id="at"></div></div>';
      var at = pane.querySelector("#at"), as = pane.querySelector("#as"), t;
      async function load() {
        state(at, "Loading advertisers");
        try {
          var rows = await rpc("ads_admin_advertisers", { p_search: S.aq || null, p_limit: 200 });
          if (!rows.length) return state(at, "No advertisers", S.aq ? "No one matches your search." : "Advertisers appear here when they set up an account on JulaDirect Ads.");
          at.innerHTML = '<table><thead><tr><th>Advertiser</th><th>Type</th><th>Contact</th><th class="n">Campaigns</th><th class="n">Paid</th><th>Account</th><th></th></tr></thead><tbody>' + rows.map(function (a) { return "<tr><td><b>" + esc(a.display_name) + "</b>" + (a.business_name ? "<br><small class=\"aa-dim\">" + esc(a.business_name) + "</small>" : "") + "</td><td>" + esc(a.kind) + "</td><td>" + esc(a.contact_email || "-") + (a.phone ? "<br><small class=\"aa-dim\">" + esc(a.phone) + "</small>" : "") + '</td><td class="n">' + a.campaigns + '</td><td class="n">' + money(a.total_paid) + "</td><td>" + pill({ active: ["Active", "good"], suspended: ["Suspended", "bad"] }, a.status) + '</td><td><button type="button" class="aa-btn sm ' + (a.status === "active" ? "d" : "") + '" data-adv="' + esc(a.id) + '" data-name="' + esc(a.display_name) + '" data-to="' + (a.status === "active" ? "suspended" : "active") + '">' + (a.status === "active" ? "Suspend" : "Reactivate") + "</button></td></tr>"; }).join("") + "</tbody></table>";
          at.onclick = function (e) { var b = e.target.closest("[data-adv]"); if (b) setAdv(b.dataset.adv, b.dataset.name, b.dataset.to, load); };
        } catch (e) { failure(at, e, load); }
      }
      as.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { S.aq = as.value.trim(); load(); }, 300); });
      load();
    }

    /* ---------------- performance ---------------- */
    async function viewPerf() {
      var iso = function (d) { return d.toISOString().slice(0, 10); }, now = new Date();
      S.from = S.from || iso(new Date(now.getTime() - 29 * 864e5)); S.to = S.to || iso(now);
      pane.innerHTML = '<div class="aa-card"><div class="aa-row"><label class="aa-f">From<input class="aa-in" type="date" id="pf" value="' + S.from + '"></label><label class="aa-f">To<input class="aa-in" type="date" id="pt2" value="' + S.to + '"></label><button type="button" class="aa-btn p" id="pgo" style="align-self:end">Apply</button></div></div><div id="po"></div>';
      var po = pane.querySelector("#po");
      async function load() {
        state(po, "Loading performance");
        try {
          var o = await rpc("ads_admin_overview", { p_from: S.from, p_to: S.to });
          var ser = o.series || [], mx = Math.max.apply(null, ser.map(function (x) { return x.impressions; }).concat([1]));
          po.innerHTML = '<div class="aa-tiles"><div class="aa-tile"><span>Net revenue</span><b>' + money(o.revenue) + '</b></div><div class="aa-tile"><span>Gross paid</span><b>' + money(o.gross) + '</b></div><div class="aa-tile"><span>Refunded</span><b>' + money(o.refunded) + '</b></div><div class="aa-tile"><span>Impressions</span><b>' + num(o.impressions) + '</b></div><div class="aa-tile"><span>Clicks</span><b>' + num(o.clicks) + '</b></div><div class="aa-tile"><span>Click rate</span><b>' + ctr(o.impressions, o.clicks) + '</b></div><div class="aa-tile"><span>Running now</span><b>' + num(o.active) + '</b></div><div class="aa-tile"><span>Waiting for review</span><b>' + num(o.pending_review) + '</b></div><div class="aa-tile"><span>Payments to check</span><b>' + num(o.payments_needing_review) + '</b></div><div class="aa-tile"><span>Advertisers</span><b>' + num(o.advertisers) + "</b></div></div>" +
            '<div class="aa-card" style="margin-top:12px"><h3>Impressions per day</h3>' + (ser.length ? '<div class="aa-bars" role="img" aria-label="Daily impressions from ' + esc(o.from) + " to " + esc(o.to) + '">' + ser.map(function (x) { return '<i title="' + esc(x.day) + ": " + x.impressions + " impressions, " + x.clicks + ' clicks" style="height:' + Math.max(3, Math.round(x.impressions / mx * 100)) + '%"></i>'; }).join("") + "</div>" : '<p class="aa-help">No views recorded in this period.</p>') + "</div>" +
            '<div class="aa-card" style="margin-top:12px"><h3>By placement</h3><div class="aa-tw"><table><thead><tr><th>Placement</th><th class="n">Impressions</th><th class="n">Clicks</th><th class="n">Click rate</th><th class="n">Revenue</th></tr></thead><tbody>' + (o.by_placement || []).map(function (p) { return "<tr><td>" + esc(p.name) + '</td><td class="n">' + num(p.impressions) + '</td><td class="n">' + num(p.clicks) + '</td><td class="n">' + ctr(p.impressions, p.clicks) + '</td><td class="n">' + money(p.revenue) + "</td></tr>"; }).join("") + "</tbody></table></div></div>" +
            '<p class="aa-help" style="margin-top:8px">Views are counted when an ad is on screen, with repeat views and obvious bots filtered out. Figures cover ' + day(o.from) + " to " + day(o.to) + ".</p>";
        } catch (e) { failure(po, e, load); }
      }
      pane.querySelector("#pgo").onclick = function () { var f = pane.querySelector("#pf").value, t = pane.querySelector("#pt2").value; if (!f || !t || f > t) return toast("Choose a start date that is before the end date.", true); S.from = f; S.to = t; load(); };
      load();
    }

    /* ---------------- settings ---------------- */
    var SET = [["hold_minutes", "Slot hold (minutes)", "How long a slot is held while the advertiser pays.", 5, 240], ["min_lead_days", "Earliest start (days from today)", "Gives you time to review before an ad starts.", 0, 30], ["max_days_ahead", "Furthest start (days ahead)", "How far in advance a campaign can be booked.", 1, 365], ["sponsored_max_per_view", "Sponsored products per page", "Upper limit of sponsored cards shown among organic results.", 0, 12]];
    async function viewSettings() {
      state(pane, "Loading settings");
      try {
        var cur = await rpc("ads_admin_settings");
        pane.innerHTML = '<section class="aa-card"><h3>Advertising settings</h3>' + SET.map(function (x) { return '<div class="aa-row" style="align-items:end"><label class="aa-f" style="flex:1;min-width:220px">' + x[1] + '<input class="aa-in" type="number" min="' + x[3] + '" max="' + x[4] + '" data-k="' + x[0] + '" value="' + esc(cur[x[0]]) + '"><small>' + x[2] + '</small></label><button type="button" class="aa-btn sm p" data-s="' + x[0] + '">Save</button></div>'; }).join("") + "</section>";
        pane.onclick = async function (e) {
          var b = e.target.closest("[data-s]"); if (!b) return; var k = b.dataset.s, i = pane.querySelector('[data-k="' + k + '"]'), v = Number(i.value), spec = SET.filter(function (x) { return x[0] === k; })[0];
          if (!Number.isFinite(v) || v < spec[3] || v > spec[4]) return toast("Enter a number from " + spec[3] + " to " + spec[4] + ".", true);
          b.disabled = true; try { await rpc("ads_admin_set_setting", { p_key: k, p_value: Math.round(v) }); toast("Saved."); } catch (er) { toast(msg(er), true); } finally { b.disabled = false; }
        };
      } catch (e) { failure(pane, e, viewSettings); }
    }
    go();
  }
  window.JDAdsAdmin = { mount: mount };
})();
