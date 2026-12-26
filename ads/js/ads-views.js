/* JulaDirect Ads dashboard views. Everything shown comes from the database; nothing is invented. */
(function () {
  "use strict";
  var A = window.Ads, App = window.AdsApp, esc = A.esc, $ = function (s, r) { return (r || document).querySelector(s); };
  var T = function (id) { return document.getElementById(id); };

  /* ---------- helpers ---------- */
  function thumb(c) {
    var img = (c.product && c.product.image) || (c.creatives && c.creatives[0] && c.creatives[0].image_url) || "";
    var wide = !c.product && c.creatives && c.creatives.length;
    return '<span class="thumb' + (wide ? " thumb--wide" : "") + '"' + (img ? ' style="background-image:url(&quot;' + esc(img) + '&quot;)"' : "") + ">" + (img ? "" : "") + "</span>";
  }
  function ctr(i, c) { i = Number(i || 0); return i > 0 ? (Number(c || 0) * 100 / i).toFixed(2) + "%" : "—"; }
  function bars(series, key, label, color) {
    if (!series || !series.length) return "";
    var W = 640, H = 170, pad = 26, max = Math.max.apply(null, series.map(function (s) { return Number(s[key] || 0); })), n = series.length, bw = Math.max(2, (W - pad) / n - 3);
    if (!max) return "";
    var out = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + ' per day"><line x1="' + pad + '" y1="' + (H - 22) + '" x2="' + W + '" y2="' + (H - 22) + '" stroke="#e1e8f5"/>';
    series.forEach(function (s, i) {
      var v = Number(s[key] || 0), h = Math.max(2, (v / max) * (H - 44)), x = pad + i * ((W - pad) / n) + 1.5;
      out += '<rect x="' + x.toFixed(1) + '" y="' + (H - 22 - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="' + color + '"><title>' + esc(A.fmtDate(s.day, false)) + ": " + A.num(v) + "</title></rect>";
    });
    out += '<text x="2" y="12" font-size="11" fill="#66759a">' + A.num(max) + '</text><text x="' + pad + '" y="' + (H - 6) + '" font-size="11" fill="#66759a">' + esc(A.fmtDate(series[0].day, false)) + '</text><text x="' + W + '" y="' + (H - 6) + '" font-size="11" text-anchor="end" fill="#66759a">' + esc(A.fmtDate(series[n - 1].day, false)) + "</text></svg>";
    return out;
  }
  function chips(id, opts, cur) { return '<div class="chips" id="' + id + '" role="group">' + opts.map(function (o) { return '<button class="chip" type="button" data-v="' + o[0] + '" aria-pressed="' + (String(o[0]) === String(cur)) + '">' + esc(o[1]) + "</button>"; }).join("") + "</div>"; }
  function canPause(c) { return c.status === "approved" && c.paid_at; }
  function canResume(c) { return c.status === "paused" && c.paused_by !== "admin"; }
  async function setPaused(c, paused) {
    var ok = await A.confirm({ title: paused ? "Pause this campaign?" : "Resume this campaign?", confirm: paused ? "Pause" : "Resume",
      body: paused ? "Your ad stops showing right away. Your dates and payment stay as they are, so paused days are not refunded or extended." : "Your ad starts showing again straight away, if its dates are still running.",
      run: function () { return A.rpc("ads_set_paused", { p_campaign_id: c.id, p_paused: paused }); } });
    if (ok) { A.toast(paused ? "Campaign paused" : "Campaign resumed", "good"); return true; }
  }

  /* ---------- overview ---------- */
  App.register("/overview", "Overview", "overview", async function (el, _p, _q, live) {
    var days = Number(sessionStorage.getItem("jdads_days") || 30);
    async function paint() {
      var to = A.today(), from = A.addDays(to, -(days - 1));
      var o = await A.rpc("ads_my_overview", { p_from: from, p_to: to });
      var list = await A.rpc("ads_my_campaigns", { p_limit: 5 });
      if (!live()) return;
      if (!o.total_campaigns) {
        el.innerHTML = '<div class="card"><div class="empty"><h3>No campaigns yet</h3><p>Promote a product or your business on JulaDirect. You choose the placement and dates, and you see the exact price before you pay.</p><a class="btn btn--primary btn--lg" href="#/new">Create your first campaign</a></div></div>' +
          '<div class="note">' + A.icon("info") + "<span>Selling on JulaDirect? You can also start from any product with the Promote button in your Seller Studio.</span></div>"; return;
      }
      var tiles = [["Total impressions", A.num(o.impressions), "Times your ads were seen"], ["Total clicks", A.num(o.clicks), "Visits to your product or link"], ["Click-through rate", o.ctr == null ? "—" : o.ctr + "%", "Clicks divided by impressions"],
        ["Advertising spend", A.money(o.spend), "Paid, after any refunds"], ["Active campaigns", A.num(o.active_campaigns), "Showing right now"], ["Pending campaigns", A.num(o.pending_campaigns), "Awaiting payment or review"]];
      var hasSeries = o.series && o.series.length;
      el.innerHTML = '<div class="toolbar"><h2 style="font-size:16px">Last ' + days + " days</h2>" + chips("rng", [[7, "7 days"], [30, "30 days"], [90, "90 days"]], days) + "</div>" +
        '<div class="tiles">' + tiles.map(function (t) { return '<div class="card tile"><small>' + t[0] + "</small><b class=\"num\">" + t[1] + "</b><em>" + t[2] + "</em></div>"; }).join("") + "</div>" +
        (hasSeries ? '<div class="split"><section class="card"><div class="card__h"><h2>Impressions per day</h2></div><div class="card__b">' + bars(o.series, "impressions", "Impressions", "#2f6bff") + '</div></section><section class="card"><div class="card__h"><h2>Clicks per day</h2></div><div class="card__b">' + bars(o.series, "clicks", "Clicks", "#f59e0b") + "</div></section></div>"
          : '<div class="card"><div class="empty"><h3>No impressions yet in this period</h3><p>Numbers appear here once a paid, approved campaign starts running.</p></div></div>') +
        (o.by_placement && o.by_placement.length ? '<section class="card"><div class="card__h"><h2>Performance by placement</h2></div><table class="tbl resp"><thead><tr><th>Placement</th><th>Impressions</th><th>Clicks</th><th>CTR</th></tr></thead><tbody>' +
          o.by_placement.map(function (p) { return '<tr><td class="first" data-l="Placement"><b>' + esc(p.name) + '</b></td><td data-l="Impressions" class="num">' + A.num(p.impressions) + '</td><td data-l="Clicks" class="num">' + A.num(p.clicks) + '</td><td data-l="CTR" class="num">' + ctr(p.impressions, p.clicks) + "</td></tr>"; }).join("") + "</tbody></table></section>" : "") +
        '<section class="card"><div class="card__h"><h2>Recent campaigns</h2><a href="#/campaigns">View all</a></div>' + campaignTable(list) + "</section>";
      T("rng").onclick = function (e) { var b = e.target.closest("[data-v]"); if (!b) return; days = Number(b.getAttribute("data-v")); sessionStorage.setItem("jdads_days", days); paint().catch(function (x) { App.error(el, x, paint); }); };
      wireRows(el, paint);
    }
    await paint();
  });

  /* ---------- campaigns ---------- */
  function campaignTable(list) {
    if (!list.length) return '<div class="empty"><p>Nothing here.</p></div>';
    return '<table class="tbl resp"><thead><tr><th>Campaign</th><th>Placement</th><th>Dates</th><th>Paid</th><th>Impressions</th><th>Clicks</th><th>Status</th><th></th></tr></thead><tbody>' + list.map(function (c) {
      var paid = c.paid_at ? A.money(c.amount_due) : "Not paid";
      return '<tr><td class="first"><a class="cellp" href="#/campaigns/' + c.id + '" style="text-decoration:none;color:inherit">' + thumb(c) + "<div><b>" + esc(c.name) + '</b><span class="small muted">' + esc(c.product ? c.product.title : "Your own ad") + "</span></div></a></td>" +
        '<td data-l="Placement">' + esc(c.placement_name) + (c.scope_key ? '<span class="small muted"> · ' + esc(c.scope_key) + "</span>" : "") + '</td><td data-l="Dates" class="num">' + A.fmtDate(c.start_date, false) + " to " + A.fmtDate(c.end_date, false) + "</td>" +
        '<td data-l="Paid" class="num">' + paid + '</td><td data-l="Impressions" class="num">' + A.num(c.impressions) + '</td><td data-l="Clicks" class="num">' + A.num(c.clicks) + '</td><td data-l="Status">' + A.pill(c.display_status) + "</td>" +
        '<td><div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap"><a class="btn btn--sm" href="#/campaigns/' + c.id + '">' + (c.status === "draft" ? "Continue" : "View details") + "</a>" +
        (canPause(c) ? '<button class="btn btn--sm" type="button" data-pause="' + c.id + '">Pause</button>' : "") + (canResume(c) ? '<button class="btn btn--sm" type="button" data-resume="' + c.id + '">Resume</button>' : "") + "</div></td></tr>";
    }).join("") + "</tbody></table>";
  }
  function wireRows(root, refresh) {
    root.addEventListener("click", async function (e) {
      var p = e.target.closest("[data-pause],[data-resume]"); if (!p) return;
      var id = p.getAttribute("data-pause") || p.getAttribute("data-resume");
      if (await setPaused({ id: id }, !!p.getAttribute("data-pause"))) refresh();
    });
  }
  App.register("/campaigns", "Campaigns", "campaigns", async function (el, _p, _q, live) {
    var all = await A.rpc("ads_my_campaigns", { p_limit: 200 }); if (!live()) return;
    var filter = "all", term = "";
    function paint() {
      var counts = {}; all.forEach(function (c) { counts[c.display_status] = (counts[c.display_status] || 0) + 1; });
      var order = ["active", "scheduled", "pending_review", "pending_payment", "draft", "paused", "rejected", "expired", "cancelled"];
      var opts = [["all", "All (" + all.length + ")"]].concat(order.filter(function (s) { return counts[s]; }).map(function (s) { return [s, (A.STATUS[s] || [s])[0] + " (" + counts[s] + ")"]; }));
      var rows = all.filter(function (c) { return (filter === "all" || c.display_status === filter) && (!term || (c.name + " " + (c.product ? c.product.title : "")).toLowerCase().indexOf(term) >= 0); });
      el.innerHTML = '<div class="toolbar">' + chips("flt", opts, filter) + '<input class="input" id="srch" type="search" placeholder="Search campaigns" aria-label="Search campaigns" value="' + esc(term) + '"></div>' +
        '<section class="card">' + (all.length ? (rows.length ? campaignTable(rows) : '<div class="empty"><h3>No matches</h3><p>Try another filter or search.</p></div>')
          : '<div class="empty"><h3>No campaigns yet</h3><p>When you create a campaign it will appear here with its status, dates and results.</p><a class="btn btn--primary" href="#/new">Create campaign</a></div>') + "</section>";
      var f = T("flt"); if (f) f.onclick = function (e) { var b = e.target.closest("[data-v]"); if (b) { filter = b.getAttribute("data-v"); paint(); } };
      var s = T("srch"); if (s) s.oninput = function () { term = s.value.trim().toLowerCase(); var pos = s.selectionStart; paint(); var n = T("srch"); n.focus(); n.setSelectionRange(pos, pos); };
    }
    paint();
    el.onclick = async function (e) {
      var p = e.target.closest("[data-pause],[data-resume]"); if (!p) return;
      var id = p.getAttribute("data-pause") || p.getAttribute("data-resume");
      if (await setPaused({ id: id }, !!p.getAttribute("data-pause"))) { all = await A.rpc("ads_my_campaigns", { p_limit: 200 }); paint(); }
    };
  });

  /* ---------- campaign detail ---------- */
  var NEXT = {
    draft: ["info", "This campaign is a draft. Finish it to pay and send it for review."],
    pending_payment: ["warn", "Waiting for payment. The campaign is only sent for review after your payment is confirmed."],
    pending_review: ["info", "Payment received. JulaDirect is reviewing your campaign. You will see the result here."],
    approved: ["good", "Approved and paid."], scheduled: ["info", "Approved and paid. It starts on your start date."], active: ["good", "Your campaign is live."],
    paused: ["warn", "Paused. Your ad is not showing."], rejected: ["bad", "This campaign was rejected."], expired: ["info", "This campaign has ended."], cancelled: ["info", "This campaign was cancelled."]
  };
  App.register("/campaigns/:id", "Campaign", "campaigns", async function (el, p, _q, live) {
    var range = "all";
    async function paint() {
      var to = A.today(), from = range === "7" ? A.addDays(to, -6) : range === "30" ? A.addDays(to, -29) : null;
      var c = await A.rpc("ads_campaign_detail", { p_campaign_id: p.id, p_from: from, p_to: range === "all" ? null : to }); if (!live()) return;
      var ds = c.display_status, nx = NEXT[ds] || ["info", ""], imp = 0, clk = 0;
      (c.series || []).forEach(function (s) { imp += s.impressions; clk += s.clicks; });
      var holdLeft = c.hold_expires_at ? new Date(c.hold_expires_at) - Date.now() : 0;
      var next = '<div class="note note--' + (nx[0] === "info" ? "" : nx[0]) + '">' + A.icon(nx[0] === "bad" ? "warn" : nx[0] === "good" ? "check" : nx[0] === "warn" ? "clock" : "info") + "<div><b>" + esc((A.STATUS[ds] || [ds])[0]) + ".</b> " + esc(nx[1]) +
        (ds === "rejected" && c.rejection_reason ? "<br>Reason: " + esc(c.rejection_reason) : "") + (c.product_blocked && c.product ? "<br>Your ad will not show until the product is approved and in stock." : "") +
        (ds === "pending_payment" && holdLeft > 0 ? "<br>Your slot is held until " + new Date(c.hold_expires_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + "." : "") +
        (c.cancellation_requested ? "<br>You asked to cancel this campaign. JulaDirect will review it." : "") + "</div></div>";
      var pay = (c.payments || []);
      el.innerHTML = '<div><a href="#/campaigns" class="small">' + A.icon("back") + " All campaigns</a></div>" +
        '<div class="card"><div class="card__b" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">' + thumb(c) + '<div style="flex:1;min-width:200px"><h2 style="font-size:20px">' + esc(c.name) + '</h2><p class="muted small">' + esc(c.placement_name) + (c.scope_key ? " · " + esc(c.scope_key) : "") + " · " + A.fmtDate(c.start_date) + " to " + A.fmtDate(c.end_date) + "</p></div>" + A.pill(ds) + "</div></div>" + next +
        '<div style="display:flex;gap:10px;flex-wrap:wrap" id="acts">' +
        (c.status === "draft" ? '<a class="btn btn--primary" href="#/edit/' + c.id + '">Continue setup</a><button class="btn btn--danger" type="button" data-a="delete">Delete draft</button>' : "") +
        (c.status === "pending_payment" && !c.paid_at ? '<button class="btn btn--primary" type="button" data-a="pay">Pay ' + A.money(c.amount_due) + '</button><button class="btn" type="button" data-a="reopen">Change details</button><button class="btn" type="button" data-a="cancel">Cancel campaign</button>' : "") +
        (canPause(c) ? '<button class="btn" type="button" data-a="pause">Pause</button>' : "") + (canResume(c) ? '<button class="btn" type="button" data-a="resume">Resume</button>' : "") +
        (c.paid_at && !c.cancellation_requested && ["approved", "paused", "pending_review"].indexOf(c.status) >= 0 && ds !== "expired" ? '<button class="btn" type="button" data-a="cancelpaid">Request cancellation</button>' : "") +
        (c.product ? '<a class="btn" href="' + esc(c.destination_url) + '" target="_blank" rel="noopener">View product page</a>' : "") + "</div>" +
        '<div class="toolbar"><h2 style="font-size:16px">Results</h2>' + chips("rng", [["all", "Whole campaign"], ["30", "Last 30 days"], ["7", "Last 7 days"]], range) + "</div>" +
        '<div class="tiles"><div class="card tile"><small>Impressions</small><b class="num">' + A.num(imp) + '</b></div><div class="card tile"><small>Clicks</small><b class="num">' + A.num(clk) + '</b></div><div class="card tile"><small>Click-through rate</small><b class="num">' + ctr(imp, clk) + "</b></div></div>" +
        ((c.series || []).length ? '<div class="split"><section class="card"><div class="card__h"><h2>Impressions per day</h2></div><div class="card__b">' + bars(c.series, "impressions", "Impressions", "#2f6bff") + '</div></section><section class="card"><div class="card__h"><h2>Clicks per day</h2></div><div class="card__b">' + bars(c.series, "clicks", "Clicks", "#f59e0b") + "</div></section></div>"
          : '<div class="card"><div class="empty"><p>No results yet. They appear once the campaign is paid, approved and running.</p></div></div>') +
        '<div class="split"><section class="card"><div class="card__h"><h2>Details</h2></div><div class="card__b"><dl class="kv"><dt>Promoting</dt><dd>' + esc(c.product ? c.product.title : "Your own ad") + "</dd><dt>Placement</dt><dd>" + esc(c.placement_name) + "</dd><dt>Dates</dt><dd>" + A.fmtDate(c.start_date) + " to " + A.fmtDate(c.end_date) +
        "</dd><dt>Length</dt><dd>" + c.duration_days + " days</dd><dt>Price</dt><dd>" + A.money(c.amount_due) + "</dd><dt>Link</dt><dd style=\"word-break:break-all\">" + esc(c.destination_url) + "</dd></dl></div></section>" +
        '<section class="card"><div class="card__h"><h2>Payments</h2></div><div class="card__b">' + (pay.length ? pay.map(function (x) {
          return '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:6px 0"><div><b class="num">' + A.money(x.amount) + "</b><br><span class=\"small muted\">" + A.fmtDateTime(x.paid_at || x.created_at) + "</span></div><div style=\"text-align:right\">" + A.payPill(x.status) + (x.receipt_number ? '<br><button class="btn btn--sm btn--ghost" type="button" data-receipt="' + esc(x.id) + '">Receipt</button>' : "") + "</div></div>";
        }).join("") : '<p class="muted small">No payments yet.</p>') + "</div></section></div>" +
        '<section class="card"><div class="card__h"><h2>Activity</h2></div><div class="card__b"><ul class="tl">' + ((c.events || []).map(function (ev) {
          return "<li><div>" + esc(String(ev.action).replace(/_/g, " ")) + "<small>" + A.fmtDateTime(ev.created_at) + (ev.reason ? " · " + esc(ev.reason) : "") + "</small></div></li>"; }).join("") || '<li><div>Nothing yet</div></li>') + "</ul></div></section>";
      T("rng").onclick = function (e) { var b = e.target.closest("[data-v]"); if (b) { range = b.getAttribute("data-v"); paint().catch(function (x) { App.error(el, x, paint); }); } };
      el.querySelectorAll("[data-receipt]").forEach(function (b) { b.onclick = function () { receipt(c, pay.filter(function (x) { return x.id === b.getAttribute("data-receipt"); })[0]); }; });
      T("acts").onclick = async function (e) {
        var b = e.target.closest("[data-a]"); if (!b) return; var a = b.getAttribute("data-a");
        try {
          if (a === "pay") { b.disabled = true; b.textContent = "Opening payment…"; location.href = await A.startCheckout(c.id); return; }
          if (a === "pause" || a === "resume") { if (await setPaused(c, a === "pause")) paint(); return; }
          if (a === "reopen") { if (await A.confirm({ title: "Change details?", body: "This releases your held slot so you can edit the campaign. You will submit it again afterwards.", confirm: "Change details", run: function () { return A.rpc("ads_reopen_draft", { p_campaign_id: c.id }); } })) App.go("#/edit/" + c.id); return; }
          if (a === "delete") { if (await A.confirm({ title: "Delete this draft?", body: "The draft is removed permanently. Nothing has been charged.", confirm: "Delete draft", danger: true, run: function () { return A.rpc("ads_delete_draft", { p_campaign_id: c.id }); } })) { A.toast("Draft deleted", "good"); App.go("#/campaigns"); } return; }
          if (a === "cancel") { if (await A.confirm({ title: "Cancel this campaign?", body: "Nothing has been charged. Your held slot is released.", confirm: "Cancel campaign", danger: true, run: function () { return A.rpc("ads_cancel_campaign", { p_campaign_id: c.id }); } })) { A.toast("Campaign cancelled", "good"); paint(); } return; }
          if (a === "cancelpaid") { if (await A.confirm({ title: "Request cancellation?", body: '<p>This campaign is paid, so JulaDirect reviews cancellation requests and decides about any refund. Your campaign keeps running until then.</p><div class="field" style="margin-top:12px"><label for="why">Reason (optional)</label><textarea class="textarea" id="why" maxlength="400"></textarea></div>', confirm: "Send request",
            run: function (w) { return A.rpc("ads_cancel_campaign", { p_campaign_id: c.id, p_note: $("#why", w).value }); } })) { A.toast("Request sent to JulaDirect", "good"); paint(); } }
        } catch (err) { A.toast(A.friendly(err), "bad"); b.disabled = false; paint().catch(function () {}); }
      };
    }
    await paint();
  });

  function receipt(c, p) {
    if (!p) return;
    A.confirm({ title: "Payment receipt", confirm: "Print", cancel: "Close", body: '<dl class="kv"><dt>Receipt</dt><dd>' + esc(p.receipt_number) + "</dd><dt>Paid on</dt><dd>" + A.fmtDateTime(p.paid_at) + "</dd><dt>Campaign</dt><dd>" + esc(c.name || p.campaign_name) + "</dd><dt>Amount</dt><dd>" + A.money(p.amount) + "</dd><dt>Status</dt><dd>" + esc(A.payPill(p.status).replace(/<[^>]+>/g, "")) +
      "</dd>" + (Number(p.refunded_amount) ? "<dt>Refunded</dt><dd>" + A.money(p.refunded_amount) + "</dd>" : "") + '</dl><p class="small muted" style="margin-top:12px">Paid through ModemPay. Questions: support@juladirect.com</p>', run: function () { window.print(); return Promise.reject(new Error("")); } }).catch(function () {});
  }

  /* ---------- billing ---------- */
  App.register("/billing", "Billing and payments", "billing", async function (el, _p, _q, live) {
    var list = await A.rpc("ads_my_payments", { p_limit: 200 }); if (!live()) return;
    var paid = list.filter(function (x) { return x.status === "succeeded" || x.status === "partially_refunded"; }).reduce(function (s, x) { return s + Number(x.amount) - Number(x.refunded_amount); }, 0);
    el.innerHTML = '<div class="tiles"><div class="card tile"><small>Total paid</small><b class="num">' + A.money(paid) + "</b><em>After refunds</em></div><div class=\"card tile\"><small>Payments</small><b class=\"num\">" + list.length + "</b></div></div>" +
      '<section class="card"><div class="card__h"><h2>Payment history</h2></div>' + (list.length ? '<table class="tbl resp"><thead><tr><th>Date</th><th>Campaign</th><th>Amount</th><th>Status</th><th>Receipt</th></tr></thead><tbody>' + list.map(function (x) {
        return '<tr><td class="first" data-l="Date">' + A.fmtDateTime(x.paid_at || x.created_at) + '</td><td data-l="Campaign"><a href="#/campaigns/' + x.campaign_id + '">' + esc(x.campaign_name) + '</a></td><td data-l="Amount" class="num">' + A.money(x.amount) + (Number(x.refunded_amount) ? '<span class="small muted"> (refunded ' + A.money(x.refunded_amount) + ")</span>" : "") +
          '</td><td data-l="Status">' + A.payPill(x.status) + '</td><td data-l="Receipt">' + (x.receipt_number ? '<button class="btn btn--sm" type="button" data-r="' + esc(x.id) + '">' + esc(x.receipt_number) + "</button>" : "—") + "</td></tr>"; }).join("") + "</tbody></table>"
        : '<div class="empty"><h3>No payments yet</h3><p>Payments for your campaigns and their receipts appear here.</p></div>') + "</section>" +
      '<div class="note">' + A.icon("info") + "<span>Payments are made through ModemPay. A payment counts only after ModemPay confirms it to JulaDirect. Need help? <a href=\"mailto:support@juladirect.com\">support@juladirect.com</a></span></div>";
    el.querySelectorAll("[data-r]").forEach(function (b) { b.onclick = function () { receipt({}, list.filter(function (x) { return x.id === b.getAttribute("data-r"); })[0]); }; });
  });

  /* ---------- guidelines ---------- */
  App.register("/guidelines", "Advertising guidelines", "guidelines", async function (el) {
    el.innerHTML = '<article class="card card__b prose"><h2>What you can advertise</h2><ul><li>Products and services that are legal in The Gambia and that you can really deliver.</li><li>Your own products on JulaDirect, or your own business or event with an honest link.</li></ul>' +
      "<h2>What is not allowed</h2><ul><li>Illegal, dangerous, stolen or counterfeit goods.</li><li>Misleading claims, fake discounts or hidden costs.</li><li>Adult, hateful, violent or deceptive content.</li><li>Images you do not own or have permission to use.</li><li>Links to sites that ask for passwords or payment details under false pretences.</li></ul>" +
      "<h2>Creative requirements</h2><ul><li>Banners must be WebP, JPG or PNG, under 2 MB, at the shape shown in the campaign steps.</li><li>Use clear, readable images. Text should be easy to read on a phone.</li><li>Ads are always labelled Sponsored. Do not imitate JulaDirect buttons or warnings.</li></ul>" +
      "<h2>Review</h2><ul><li>Every campaign is reviewed by JulaDirect after payment. Approval and payment are separate: an ad only runs when it is both approved and paid.</li><li>Product ads only show while the product is approved and in stock.</li><li>JulaDirect may pause or remove an ad that breaks these rules.</li></ul>" +
      "<h2>Results</h2><ul><li>An impression is counted when your ad is actually visible on a shopper's screen. A click is a tap on your ad. Repeat views from the same device in a short time are counted once.</li><li>We do not promise a number of impressions or clicks.</li></ul>" +
      '<h2>Questions</h2><p class="muted">Email <a href="mailto:support@juladirect.com">support@juladirect.com</a>.</p></article>';
  });

  /* ---------- settings ---------- */
  App.register("/settings", "Account settings", "settings", async function (el, _p, _q, live) {
    var a = await A.rpc("ads_ensure_advertiser"); App.adv = a; if (!live()) return;
    var s = await A.session(); var email = s && s.user && s.user.email || a.contact_email || "";
    el.innerHTML = '<section class="card"><div class="card__h"><h2>Advertiser profile</h2></div><div class="card__b"><form id="pf" novalidate><div class="row2"><div class="field"><label for="dn">Your name</label><input class="input" id="dn" maxlength="120" value="' + esc(a.display_name) + '"></div>' +
      '<div class="field"><label for="bn">Business name</label><input class="input" id="bn" maxlength="160" value="' + esc(a.business_name || "") + '"></div></div><div class="row2"><div class="field"><label for="ph">Phone</label><input class="input" id="ph" inputmode="tel" maxlength="40" value="' + esc(a.phone || "") + '"></div>' +
      '<div class="field"><label for="ws">Website</label><input class="input" id="ws" inputmode="url" placeholder="https://" value="' + esc(a.website || "") + '"><span class="hint">Must start with https://</span></div></div><p class="err" id="pe" role="alert" hidden></p><button class="btn btn--primary" id="ps" type="submit">Save changes</button></form></div></section>' +
      '<section class="card"><div class="card__h"><h2>Account</h2></div><div class="card__b"><dl class="kv"><dt>Signed in as</dt><dd>' + esc(email) + "</dd><dt>Account type</dt><dd>" + (a.kind === "seller" ? "JulaDirect seller" : "Outside advertiser") + "</dd><dt>Advertising terms</dt><dd>" + (a.terms_accepted ? "Accepted (" + esc(a.terms_version) + ")" : "Not accepted yet. You accept them when you submit a campaign.") + "</dd></dl>" +
      '<p class="small muted" style="margin-top:12px">You use the same account as JulaDirect. Change your password or email on <a href="https://juladirect.com/settings.html">JulaDirect settings</a>.</p></div></section>';
    T("pf").onsubmit = async function (e) {
      e.preventDefault(); var pe = T("pe"); pe.hidden = true; var ws = T("ws").value.trim();
      if (T("dn").value.trim().length < 2) { pe.textContent = "Enter your name."; pe.hidden = false; return; }
      if (ws && !/^https:\/\/\S+\.\S+/.test(ws)) { pe.textContent = "The website must start with https://"; pe.hidden = false; return; }
      var b = T("ps"); b.disabled = true; b.textContent = "Saving…";
      try { App.adv = await A.rpc("ads_ensure_advertiser", { p_display_name: T("dn").value, p_business_name: T("bn").value, p_phone: T("ph").value, p_website: ws, p_accept_terms: false }); T("who").textContent = App.adv.display_name; A.toast("Profile saved", "good"); }
      catch (x) { pe.textContent = A.friendly(x); pe.hidden = false; }
      b.disabled = false; b.textContent = "Save changes";
    };
  });

  /* ---------- payment return (never trusts the URL: it only asks the server) ---------- */
  App.register("/pay/return", "Payment", "campaigns", async function (el, _p, q, live) {
    var id = q.get("campaign"); if (!/^[0-9a-f-]{36}$/i.test(id || "")) { App.go("#/campaigns"); return; }
    var tries = 0;
    function view(kind, title, body, actions) {
      var tone = kind === "paid" ? "good" : kind === "bad" ? "bad" : "warn", ic = kind === "paid" ? "check" : kind === "bad" ? "warn" : "clock";
      el.innerHTML = '<div class="card payret"><div class="big big--' + tone + '">' + (kind === "wait" ? '<span class="spin"></span>' : A.icon(ic)) + "</div><h2>" + esc(title) + '</h2><p class="muted" style="margin:8px 0 18px">' + body + '</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' + actions + "</div></div>";
    }
    async function poll() {
      if (!live()) return;
      var s; try { s = await A.rpc("ads_payment_status", { p_campaign_id: id }); } catch (e) { return App.error(el, e, poll); }
      if (!live()) return;
      if (s.paid) {
        var done = s.needs_review ? ["warn", "Payment received. We are checking it.", "Your payment arrived but needs a quick manual check by JulaDirect because the slot or details changed. We will contact you. Quote receipt " + esc(s.receipt_number || "") + " to support@juladirect.com."]
          : ["paid", "Payment confirmed", "Thank you. " + (s.campaign_status === "pending_review" ? "Your campaign is now in review. JulaDirect will approve it before it runs." : "Your campaign is " + esc((A.STATUS[s.campaign_status] || [s.campaign_status])[0].toLowerCase()) + ".") + (s.receipt_number ? " Receipt " + esc(s.receipt_number) + "." : "")];
        return view(done[0], done[1], done[2], '<a class="btn btn--primary" href="#/campaigns/' + id + '">View campaign</a><a class="btn" href="#/billing">Billing</a>');
      }
      if (s.payment_status === "failed" || s.payment_status === "cancelled") return view("bad", "Payment not completed", "No money was taken for this attempt. You can try again from the campaign page.", '<a class="btn btn--primary" href="#/campaigns/' + id + '">Back to campaign</a>');
      if (++tries > 40) return view("wait", "Still waiting for ModemPay", "We have not received confirmation yet. Do not pay again. If money left your wallet it will show here once ModemPay confirms it, usually within minutes. Contact support@juladirect.com if it does not.", '<button class="btn btn--primary" type="button" id="again">Check again</button><a class="btn" href="#/campaigns/' + id + '">Back to campaign</a>');
      view("wait", "Confirming your payment", "We are waiting for ModemPay to confirm. This can take a minute. Please do not pay again or close this page.", "");
      setTimeout(poll, 3000);
    }
    el.addEventListener("click", function (e) { if (e.target.id === "again") { tries = 0; poll(); } });
    await poll();
  });
})();
