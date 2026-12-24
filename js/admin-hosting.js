/* Admin Console: website hosting review workspace.
   Queue of submissions, seller-profile vs website comparison, a safe preview, and review actions with confirmation.
   Every decision is performed and confirmed by the server (admin_review). The screen only changes after the server answers. */
(function () {
  "use strict";
  var H = window.JDHosting, U = window.JDHostingUI, esc = H.esc;
  var FILTERS = [["pending", "Pending"], ["changes_requested", "Changes requested"], ["approved", "Approved"], ["published", "Published"], ["rejected", "Rejected"], ["suspended", "Suspended"], ["all", "All"]];
  var LEVEL = { match: ["good", "Looks relevant"], partial: ["warn", "Partly relevant"], mismatch: ["bad", "Does not match"], unknown: ["muted", "Not assessed"] };
  /* which decisions make sense from each status (the server enforces the real rules) */
  var ACTIONS = {
    submitted: ["request_changes", "reject", "approve"], under_review: ["request_changes", "reject", "approve"], changes_requested: ["reject", "approve"],
    approved: ["request_changes", "reject"], published: ["suspend"], suspended: ["restore", "reject"], rejected: ["approve"], draft: [], withdrawn: []
  };
  var AL = { request_changes: "Request changes", approve: "Approve", reject: "Reject", suspend: "Suspend", restore: "Restore" };

  async function mount(host) {
    var st = host.querySelector("#st");
    try {
      if (!H.DEMO) {
        await GamBasketAuth.ready(); var s = await GamBasketAuth.getSession();
        if (!s || !s.user) { st.textContent = "Please sign in with an administrator account."; return; }
        var r = await GamBasketAuth.getClient().rpc("is_juladirect_admin");
        if (r.error || !r.data) { st.textContent = "Administrator access is required."; return; }
      }
    } catch (e) { st.textContent = "Could not verify administrator access."; return; }
    var S = { filter: "pending", items: [], counts: {}, sel: null, detail: null, tab: "review", q: "" };
    host.innerHTML = '<div class="hst-ah"><div><h2>Website hosting</h2><p class="hst-p">Review websites that sellers want JulaDirect to host.</p></div></div>' + U.demoBanner() +
      '<div class="hst-chips" id="hf" role="tablist" aria-label="Filter submissions"></div><div class="hst-split"><section class="hst-q" id="hq" aria-label="Submissions"></section><section class="hst-d" id="hd" aria-live="polite"></section></div>';
    var hf = host.querySelector("#hf"), hq = host.querySelector("#hq"), hd = host.querySelector("#hd"), split = host.querySelector(".hst-split");

    function chips() { hf.innerHTML = FILTERS.map(function (f) { var n = S.counts[f[0]]; return '<button type="button" role="tab" aria-selected="' + (S.filter === f[0]) + '" data-f="' + f[0] + '">' + f[1] + (n != null ? ' <i>' + n + "</i>" : "") + "</button>"; }).join(""); }
    async function loadList(keep) {
      chips(); U.state(hq, "loading", "Loading submissions", "");
      try {
        var r = await H.admin.list({ status: S.filter, search: S.q || undefined }); S.items = r.items || []; S.counts = r.counts || S.counts; chips();
        if (!S.items.length) { hq.innerHTML = '<div class="hst-state"><h3>Nothing here</h3><p>' + (S.q ? "No submission matches your search." : "No submissions in this view.") + "</p></div>"; if (!keep) { S.sel = null; empty(); } return; }
        hq.innerHTML = '<label class="hst-sr" for="hs">Search submissions</label><input id="hs" class="hst-input" type="search" placeholder="Search website, seller or address" value="' + esc(S.q) + '">' + S.items.map(function (x) {
          return '<button type="button" class="hst-qi' + (x.id === S.sel ? " on" : "") + '" data-id="' + esc(x.id) + '"><span class="hst-qi-t"><b>' + esc(x.site_name) + "</b>" + U.pill(x.status) + '</span><span class="hst-qi-s hst-mono">' + esc(H.address(x.requested_subdomain)) + '</span><span class="hst-qi-s">' + esc((x.seller && x.seller.business_name) || "") + " · " + esc(H.ago(x.submitted_at || x.updated_at)) + "</span></button>"; }).join("");
        var si = hq.querySelector("#hs"); if (si) { var t; si.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { S.q = si.value.trim(); loadList(false).then(function () { var n = hq.querySelector("#hs"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 400); }); }
        if (!keep && !S.sel && window.innerWidth > 900) open(S.items[0].id);
      } catch (e) { U.failure(hq, e, function () { loadList(keep); }); }
    }
    function empty() { hd.innerHTML = '<div class="hst-state"><span class="hst-state-ico" aria-hidden="true">' + U.svg("globe", 24) + "</span><h3>Select a submission</h3><p>Choose one from the list to compare it with the seller's profile and review it.</p></div>"; }
    async function open(id) {
      S.sel = id; S.tab = "review"; split.classList.add("show-d"); hq.querySelectorAll(".hst-qi").forEach(function (b) { b.classList.toggle("on", b.dataset.id === id); });
      U.state(hd, "loading", "Loading submission", "");
      try { S.detail = await H.admin.get(id); paintDetail(); } catch (e) { U.failure(hd, e, function () { open(id); }); }
    }

    function compareRow(label, seller, site, ok) { return "<tr><th scope=\"row\">" + esc(label) + "</th><td>" + (seller ? esc(seller) : '<span class="hst-dim">Not set</span>') + "</td><td>" + (site ? esc(site) : '<span class="hst-dim">Not found</span>') + '</td><td class="hst-cmp-r">' + (ok === true ? '<span class="hst-pill hst-good">Matches</span>' : ok === false ? '<span class="hst-pill hst-bad">Differs</span>' : '<span class="hst-pill">Check</span>') + "</td></tr>"; }
    function paintDetail() {
      var d = S.detail, s = d.submission, sl = d.seller || s.seller || {}, site = d.site || {}, el = d.eligibility, lv = el ? LEVEL[el.level] || LEVEL.unknown : LEVEL.unknown;
      var acts = (ACTIONS[s.status] || []).map(function (a) { return '<button type="button" class="hst-btn ' + (a === "approve" || a === "restore" ? "hst-primary" : a === "reject" || a === "suspend" ? "hst-danger-o" : "") + '" data-a="' + a + '">' + AL[a] + "</button>"; }).join("");
      var live = s.status === "published" ? H.validHost(s.live_domain) : null;
      var h = '<button type="button" class="hst-back-l" data-back>' + "Back to list</button>" +
        '<div class="hst-dh"><div><h3>' + esc(s.site_name) + '</h3><p class="hst-mono hst-dim">' + esc(H.address(s.requested_subdomain)) + " · version " + esc(s.version) + "</p></div>" + U.pill(s.status) + "</div>" +
        (live ? '<p class="hst-p">Live at <a href="https://' + esc(live) + '" target="_blank" rel="noopener noreferrer">' + esc(live) + "</a></p>" : "") +
        (s.review_message ? '<div class="hst-msg hst-m-' + H.STATUS[s.status].tone + '"><b>Last message to the seller</b><p>' + esc(s.review_message) + "</p></div>" : "") +
        '<div class="hst-row hst-acts" role="group" aria-label="Review actions">' + (acts || '<span class="hst-dim">No review action is available for this status.</span>') + "</div>" +
        '<div class="hst-tabs" role="tablist"><button type="button" role="tab" data-t="review" aria-selected="' + (S.tab === "review") + '">Compare</button><button type="button" role="tab" data-t="preview" aria-selected="' + (S.tab === "preview") + '">Website preview</button><button type="button" role="tab" data-t="history" aria-selected="' + (S.tab === "history") + '">History</button></div><div id="dt"></div>';
      hd.innerHTML = h;
      var dt = hd.querySelector("#dt");
      if (S.tab === "review") {
        dt.innerHTML = '<div class="hst-card"><div class="hst-card-h"><h3>Does the website fit this seller?</h3><span class="hst-pill hst-' + lv[0] + '">' + lv[1] + "</span></div>" +
          (el ? '<ul class="hst-sig">' + (el.signals || []).map(function (g) { return '<li class="' + (g.ok ? "ok" : "no") + '"><span aria-hidden="true">' + (g.ok ? U.svg("check", 13) : U.svg("x", 13)) + "</span>" + esc(g.label) + "</li>"; }).join("") + "</ul>" + (el.notes ? U.note(el.level === "match" ? "info" : "warn", esc(el.notes)) : "") + '<p class="hst-help">This is a guide computed by JulaDirect. You decide. A mismatch can be approved with a written reason.</p>' : U.note("info", "No automatic comparison is available for this submission. Compare the two sides below yourself.")) + "</div>" +
          '<div class="hst-card"><div class="hst-card-h"><h3>Seller profile and website, side by side</h3></div><div class="hst-tw"><table class="hst-cmp"><thead><tr><th></th><th>Seller profile</th><th>Submitted website</th><th></th></tr></thead><tbody>' +
          compareRow("Name", sl.business_name, site.name || s.site_name, null) + compareRow("Category", sl.category, site.detected_category, sl.category && site.detected_category ? sl.category === site.detected_category : null) +
          compareRow("Location", sl.location, (site.keywords || []).indexOf((sl.location || "").split(",")[0].toLowerCase()) > -1 ? sl.location : "", null) + compareRow("Offers", (sl.products != null ? sl.products + " products on JulaDirect" : ""), (site.keywords || []).join(", "), null) + "</tbody></table></div></div>" +
          '<div class="hst-grid2"><div class="hst-card"><div class="hst-card-h"><h3>Seller</h3>' + (sl.verified ? '<span class="hst-pill hst-good">Verified</span>' : '<span class="hst-pill">Not verified</span>') + '</div><dl class="hst-facts hst-one">' + f("Business", sl.business_name) + f("Owner", sl.owner) + f("Category", sl.category) + f("Location", sl.location) + f("WhatsApp", sl.whatsapp) + f("Plan", sl.plan) + f("On JulaDirect since", sl.joined_at && H.fmtDate(sl.joined_at)) + f("Products", sl.products) + f("Orders", sl.orders) + "</dl></div>" +
          '<div class="hst-card"><div class="hst-card-h"><h3>Submitted website</h3></div><dl class="hst-facts hst-one">' + f("Name", site.name || s.site_name) + f("Requested address", H.address(s.requested_subdomain)) + f("Description", s.description || site.description) + f("Pages", (site.page_titles || []).join(", ") + (site.page_count ? " (" + site.page_count + ")" : "")) + f("Images and media", site.media_count) + f("Submitted", s.submitted_at && H.fmtDate(s.submitted_at)) + "</dl></div></div>";
      } else if (S.tab === "preview") {
        dt.innerHTML = '<div class="hst-card"><div class="hst-card-h"><h3>Submitted website</h3></div><p class="hst-help">This is the actual submitted website, shown from a private, short-lived address. It is not public and it cannot reach your admin session.</p><div id="pv"></div></div>';
        if (s.preview_available === false) U.state(dt.querySelector("#pv"), "info", "No preview for this version", "JulaDirect has no preview stored for this version."); else U.preview(dt.querySelector("#pv"), function () { return H.admin.preview(s.id); });
      } else {
        var hist = d.history || [];
        dt.innerHTML = '<div class="hst-card"><div class="hst-card-h"><h3>Submission and moderation history</h3></div>' + (hist.length ? '<ol class="hst-hist">' + hist.slice().reverse().map(function (e) { return "<li><i></i><div><b>" + esc(e.actor || "System") + "</b> <span class=\"hst-dim\">" + esc(H.fmtDate(e.at)) + "</span> " + (e.action ? U.pill(e.action) : "") + "<p>" + esc(e.message || "") + "</p></div></li>"; }).join("") + "</ol>" : '<p class="hst-dim">No history yet.</p>') + "</div>";
      }
    }
    function f(l, v) { return "<div><dt>" + esc(l) + "</dt><dd>" + (v != null && v !== "" ? esc(v) : '<span class="hst-dim">Not set</span>') + "</dd></div>"; }

    /* ---------- decisions: confirm, send to the server, and only then update the screen ---------- */
    async function decide(a) {
      var d = S.detail, s = d.submission, el = d.eligibility, risky = !el || el.level === "mismatch" || el.level === "partial" || el.level === "unknown";
      var base = { request_changes: { title: "Request changes from the seller?", body: "<p>The seller sees your message, and can edit the website in SquashberryPro and submit it again.</p>", reasonLabel: "What should the seller change?", reasonRequired: true, minReason: 10, confirm: "Send request" },
        approve: { title: risky ? "Approve despite a mismatch?" : "Approve this website?", body: risky ? "<p>" + (el ? "The website does not clearly match this seller's profile." : "There is no automatic comparison for this submission.") + " You can still approve it, but you must record why. The reason is saved in the history.</p>" : "<p><b>" + esc(H.address(s.requested_subdomain)) + "</b> will be approved. The seller then confirms setup and publishes it.</p>", reasonLabel: risky ? "Reason for the override" : "Note for the seller", reasonRequired: risky, minReason: 10, confirm: risky ? "Approve with override" : "Approve" },
        reject: { title: "Reject this website?", body: "<p>The seller is told why. Their original website in SquashberryPro is not touched.</p>", reasonLabel: "Reason shown to the seller", reasonRequired: true, minReason: 10, confirm: "Reject", tone: "danger", checkbox: { label: "The seller may fix the problem and submit again" } },
        suspend: { title: "Suspend this hosted website?", body: "<p><b>" + esc(H.address(s.requested_subdomain)) + "</b> goes offline once the server confirms. The seller keeps their original website.</p>", reasonLabel: "Reason shown to the seller", reasonRequired: true, minReason: 10, confirm: "Suspend website", tone: "danger" },
        restore: { title: "Restore this website?", body: "<p>The hosted website goes back online once the server confirms.</p>", reasonLabel: "Note", reasonRequired: false, confirm: "Restore website" } }[a];
      var done = await U.confirm(Object.assign({ working: "Waiting for the server…", run: async function (v) {
        var r = await H.admin.review(s.id, a, { message: v.reason || undefined, override_reason: a === "approve" && risky ? v.reason : undefined, allow_resubmit: a === "reject" ? v.checked : undefined });
        S.detail = Object.assign({}, S.detail, { submission: r.submission, history: r.history || S.detail.history });
      } }, base));
      if (done) { U.toast("Confirmed by the server: " + H.STATUS[S.detail.submission.status].label, "good"); paintDetail(); loadList(true); }
    }

    host.addEventListener("click", function (e) {
      var c = e.target.closest("[data-f]"); if (c) { S.filter = c.dataset.f; S.sel = null; empty(); split.classList.remove("show-d"); return loadList(false); }
      var q = e.target.closest("[data-id]"); if (q) return open(q.dataset.id);
      var t = e.target.closest("[data-t]"); if (t) { S.tab = t.dataset.t; return paintDetail(); }
      var a = e.target.closest("[data-a]"); if (a) return decide(a.dataset.a);
      if (e.target.closest("[data-back]")) split.classList.remove("show-d");
    });
    empty(); loadList(false);
  }
  window.JDHostingAdmin = { mount: mount };
})();
