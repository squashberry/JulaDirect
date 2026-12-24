/* Seller Center: Business Website hosting dashboard.
   mount(host, {classicHref}) draws the whole experience into `host`: connection, hosting overview, application / setup,
   review status, published-website management and the existing store-checkout sites.
   It only shows what JulaDirect (the server) reports. See docs/website-hosting-contracts.md. */
(function () {
  "use strict";
  var H = window.JDHosting, U = window.JDHostingUI, esc = H.esc;
  var EDITABLE = { draft: 1, approved: 1, changes_requested: 1 };

  function row(label, value, mono) { return '<div><dt>' + esc(label) + '</dt><dd' + (mono ? ' class="hst-mono"' : "") + ">" + (value || '<span class="hst-dim">Not set</span>') + "</dd></div>"; }

  async function mount(host, opts) {
    opts = opts || {}; host.classList.add("hst");
    var S = { conn: null, ov: null, ovErr: null, sel: null, detail: null, history: [], tab: null };
    var root = U.el("div", "hst-wrap"); host.innerHTML = ""; host.appendChild(root);

    async function load(keepSel) {
      U.state(root, "loading", "Loading your website hosting", "");
      var r = await Promise.allSettled([H.seller.connection(), H.seller.overview()]);
      if (r[0].status === "rejected") return U.failure(root, r[0].reason, function () { load(keepSel); });
      S.conn = r[0].value; S.ov = r[1].status === "fulfilled" ? r[1].value : null; S.ovErr = r[1].status === "rejected" ? r[1].reason : null;
      var subs = (S.ov && S.ov.submissions) || [];
      if (!keepSel || !subs.some(function (s) { return s.id === S.sel; })) S.sel = (S.ov && S.ov.active && S.ov.active.id) || (subs[0] && subs[0].id) || null;
      await loadDetail(); paint();
    }
    async function loadDetail() {
      S.detail = null; S.history = [];
      var cur = current(); if (!cur) return;
      try { var d = await H.seller.get(cur.id); S.detail = d.submission || cur; S.history = d.history || []; } catch (e) { S.detail = cur; }
    }
    function subs() { return (S.ov && S.ov.submissions) || []; }
    function current() { return subs().filter(function (s) { return s.id === S.sel; })[0] || null; }
    function sub() { return S.detail || current(); }
    var seller = function () { return (S.ov && S.ov.seller) || {}; };
    var connected = function () { return !!(S.conn && S.conn.connected); };

    /* ---------- primary action, chosen from the real state ---------- */
    function primary() {
      var s = sub(); var b = s ? H.builderUrl(s.site_id) : H.builderUrl();
      if (!connected()) return { label: "Connect SquashberryPro", act: "connect" };
      if (!s) return { label: "Open Website Builder", href: H.builderUrl() };
      return ({
        draft: { label: "Continue setup", jump: "setup" }, submitted: { label: "View submission", jump: "status" }, under_review: { label: "View submission", jump: "status" },
        changes_requested: { label: "Review requested changes", jump: "status" }, approved: { label: "Publish approved website", jump: "setup" },
        published: { label: "Manage published website", jump: "live" }, rejected: { label: "View the decision", jump: "status" }, suspended: { label: "View the decision", jump: "status" }, withdrawn: { label: "Open Website Builder", href: b }
      })[s.status] || { label: "Open Website Builder", href: b };
    }
    function actionBtn(a, cls) {
      if (a.href) return '<a class="hst-btn ' + (cls || "hst-primary") + '" href="' + esc(a.href) + '" target="_blank" rel="noopener noreferrer">' + esc(a.label) + " " + U.svg("out", 14) + "</a>";
      return '<button type="button" class="hst-btn ' + (cls || "hst-primary") + '" data-act="' + (a.act || "jump") + '"' + (a.jump ? ' data-jump="' + a.jump + '"' : "") + ">" + esc(a.label) + "</button>";
    }

    function paint() {
      var s = sub(), p = seller(), a = primary(), list = subs();
      var host_ = s && s.status === "published" ? H.validHost(s.live_domain) : null;
      var h = U.demoBanner();
      h += '<section class="hst-hero"><div><span class="hst-eyebrow">Business website</span><h2>Build your business website with SquashberryPro.</h2><p>JulaDirect will review and host eligible websites on your own branded domain.</p><div class="hst-row">' + actionBtn(a) + (s ? "" : '<a class="hst-btn hst-ghost-w" href="#how">How it works</a>') + '</div></div><div class="hst-hero-art" aria-hidden="true">' + U.svg("globe", 56) + "</div></section>";

      h += '<section class="hst-card" aria-labelledby="hstOv"><div class="hst-card-h"><h3 id="hstOv">Hosting overview</h3>' + (s ? U.pill(s.status) : "") + "</div>";
      if (S.ovErr) h += U.note(S.ovErr.code === "unavailable" ? "info" : "bad", S.ovErr.code === "unavailable" ? "<b>Website hosting is not available yet.</b> You can still connect your account and build your website. JulaDirect will switch hosting on soon." : esc(S.ovErr.message));
      h += '<dl class="hst-facts">' +
        row("Connection", connected() ? '<span class="hst-dot ok"></span>Connected' : '<span class="hst-dot"></span>Not connected') +
        row("SquashberryPro account", connected() ? esc((S.conn.pro_email) || "Linked to this seller account") : "") +
        row("Business name", esc(p.business_name || S.conn.seller_name || "")) +
        row("Hosting status", s ? esc(H.STATUS[s.status].label) : (connected() ? "No website submitted yet" : "")) +
        row("Website name", esc(s && s.site_name)) + row("Requested address", s ? esc(H.address(s.requested_subdomain)) : "", true) +
        row("Published address", host_ ? '<a href="https://' + esc(host_) + '" target="_blank" rel="noopener noreferrer">' + esc(host_) + "</a>" : (s ? "Not published yet" : ""), !!host_) +
        row("Last update", s && s.updated_at ? esc(H.fmtDate(s.updated_at)) : "") + row("Review", s ? esc(H.STATUS[s.status].label) + (s.reviewed_at ? ", " + esc(H.ago(s.reviewed_at)) : "") : "") + "</dl>";
      if (list.length > 1) h += '<div class="hst-tabs" role="tablist" aria-label="Your websites">' + list.map(function (x) { return '<button type="button" role="tab" aria-selected="' + (x.id === S.sel) + '" data-sel="' + esc(x.id) + '">' + esc(x.site_name) + "</button>"; }).join("") + "</div>";
      h += "</section>";

      if (!connected()) {
        h += '<section class="hst-card" id="connectCard"><div class="hst-card-h"><h3>Connect your SquashberryPro account</h3></div><p class="hst-p">Securely link this seller account to SquashberryPro. It lets the builder use your JulaDirect profile and lets you submit websites for hosting. Your passwords are never shared.</p><div class="hst-row"><button type="button" class="hst-btn hst-primary" data-act="connect">Connect account</button></div></section>';
      } else if (!s && !S.ovErr) {
        h += '<section class="hst-card" id="how"><div class="hst-card-h"><h3>Create your first website</h3></div><ol class="hst-steps"><li><b>1</b><div><strong>Build it in SquashberryPro</strong><span>Open the Website Builder, pick a template and add your pages, products and photos.</span></div></li><li><b>2</b><div><strong>Submit it to JulaDirect</strong><span>Choose Publish, then Host on JulaDirect, and request your address, for example <span class="hst-mono">fashionhouse.' + H.DOMAIN + '</span>.</span></div></li><li><b>3</b><div><strong>JulaDirect reviews and hosts it</strong><span>We check it against your seller profile. Once approved you confirm setup and publish.</span></div></li></ol><div class="hst-row"><a class="hst-btn hst-primary" href="' + esc(H.builderUrl()) + '" target="_blank" rel="noopener noreferrer">Open Website Builder ' + U.svg("out", 14) + '</a></div><p class="hst-help">Prefer not to use JulaDirect hosting? Publish directly on SquashberryPro from the builder.</p></section>';
      }

      if (s) h += statusSection(s) + (host_ ? liveSection(s, host_) : "") + (EDITABLE[s.status] && s.status !== "changes_requested" ? setupSection(s, p) : (s.status === "changes_requested" ? setupSection(s, p) : "")) + historySection();
      h += storeSites();
      if (opts.classicHref) h += '<p class="hst-foot">Looking for the older one-page JulaDirect website? <a href="' + esc(opts.classicHref) + '">Open the classic website builder</a>.</p>';
      root.innerHTML = h; wire();
    }

    function statusSection(s) {
      var c = H.STATUS[s.status], h = '<section class="hst-card" id="status" aria-labelledby="hstSt"><div class="hst-card-h"><h3 id="hstSt">Review status</h3>' + U.pill(s.status) + "</div>" + U.track(s.status) + '<p class="hst-p">' + esc(c.text) + "</p>";
      if (s.review_message) h += '<div class="hst-msg hst-m-' + c.tone + '"><b>Message from JulaDirect</b><p>' + esc(s.review_message) + "</p></div>";
      if (s.status === "rejected") h += U.note("info", s.can_resubmit ? "You can fix the problem in SquashberryPro and submit again." : "JulaDirect does not allow another submission for this website.");
      var actions = [];
      if (["changes_requested", "rejected", "suspended", "withdrawn"].indexOf(s.status) > -1 && (s.status === "changes_requested" || s.can_resubmit || s.status === "withdrawn")) actions.push('<a class="hst-btn hst-primary" href="' + esc(H.builderUrl(s.site_id)) + '" target="_blank" rel="noopener noreferrer">Edit website in SquashberryPro ' + U.svg("out", 14) + "</a>");
      if (s.status === "submitted" || s.status === "under_review") actions.push('<button type="button" class="hst-btn hst-danger-o" data-act="withdraw">Withdraw application</button>');
      if (actions.length) h += '<div class="hst-row">' + actions.join("") + "</div>";
      return h + "</section>";
    }

    function liveSection(s, domain) {
      return '<section class="hst-card" id="live" aria-labelledby="hstLv"><div class="hst-card-h"><h3 id="hstLv">Your published website</h3><span class="hst-pill hst-good"><i class="hst-live"></i>Live</span></div>' +
        '<div class="hst-url"><span class="hst-mono">https://' + esc(domain) + '</span><button type="button" class="hst-btn hst-sm" data-act="copy" data-v="https://' + esc(domain) + '">' + U.svg("copy", 14) + ' Copy address</button><a class="hst-btn hst-sm hst-primary" href="https://' + esc(domain) + '" target="_blank" rel="noopener noreferrer">Open website ' + U.svg("out", 13) + "</a></div>" +
        '<dl class="hst-facts">' + row("Website name", esc(s.site_name)) + row("Hosting status", esc(H.STATUS[s.status].label)) + row("Last published version", s.published_version != null ? "Version " + esc(s.published_version) + (s.published_at ? ", " + esc(H.fmtDate(s.published_at)) : "") : "") + row("Last updated", esc(H.fmtDate(s.updated_at))) + "</dl>" +
        (s.removal_requested ? U.note("info", "You asked JulaDirect to remove this website. It stays live until JulaDirect confirms.") : "") +
        '<div class="hst-row"><a class="hst-btn" href="' + esc(H.builderUrl(s.site_id)) + '" target="_blank" rel="noopener noreferrer">' + U.svg("edit", 15) + ' Edit website in SquashberryPro</a><a class="hst-btn" href="' + esc(H.builderUrl(s.site_id)) + '" target="_blank" rel="noopener noreferrer">Submit updates</a>' + (s.removal_requested ? "" : '<button type="button" class="hst-btn hst-danger-o" data-act="remove">Request removal</button>') + '</div><p class="hst-help">To send changes live: edit in SquashberryPro, choose Publish, then Host on JulaDirect, then Submit updated version. JulaDirect reviews updates before they replace the live website.</p></section>';
    }

    function setupSection(s, p) {
      var ro = s.status === "changes_requested";
      var title = s.status === "approved" ? "Confirm hosting setup" : s.status === "changes_requested" ? "Application details" : "Hosting application";
      var h = '<section class="hst-card" id="setup" aria-labelledby="hstSu"><div class="hst-card-h"><h3 id="hstSu">' + title + "</h3></div>";
      h += '<p class="hst-p">' + (s.status === "approved" ? "JulaDirect approved your website. Check these details, accept the hosting terms and publish." : "These details go to the JulaDirect reviewer. Your JulaDirect seller profile is used to check that the website fits your business.") + "</p>";
      h += '<form class="hst-form" id="setupForm" novalidate><div class="hst-grid2"><div><label class="hst-lab" for="fName">Website name</label><input class="hst-input" id="fName" value="' + esc(s.site_name) + '" maxlength="120" required></div>' +
        '<div><label class="hst-lab" for="fSub">Requested address</label><div class="hst-addr"><input class="hst-input" id="fSub" value="' + esc(s.requested_subdomain) + '" maxlength="40" inputmode="url" autocapitalize="off" spellcheck="false" aria-describedby="fSubMsg"><span>.' + H.DOMAIN + '</span></div><p class="hst-avail" id="fSubMsg" role="status">You are requesting <b>' + esc(H.address(s.requested_subdomain)) + "</b>. JulaDirect confirms it when it reviews your website.</p></div></div>" +
        '<label class="hst-lab" for="fDesc">Website description</label><textarea class="hst-input" id="fDesc" rows="3" maxlength="400">' + esc(s.description || "") + "</textarea>" +
        '<div class="hst-profile"><div class="hst-profile-h"><b>Your seller profile</b><a href="settings.html">Edit profile</a></div><dl class="hst-facts hst-facts-s">' + row("Business name", esc(p.business_name)) + row("Category", esc(p.category)) + row("Location", esc(p.location)) + "</dl><small class=\"hst-help\">JulaDirect compares your website with this profile. A mismatch is reviewed by a person, not rejected automatically.</small></div>" +
        '<div class="hst-row"><button type="button" class="hst-btn" data-act="preview">' + U.svg("desktop", 15) + ' Preview website</button><a class="hst-btn" href="' + esc(H.builderUrl(s.site_id)) + '" target="_blank" rel="noopener noreferrer">Edit in SquashberryPro ' + U.svg("out", 13) + "</a></div><div id=\"previewHost\" hidden></div>";
      if (!ro) h += '<label class="hst-check"><input type="checkbox" id="fTerms"><span>I agree that JulaDirect may review, host, suspend or remove this website under the <a href="../terms.html" target="_blank" rel="noopener noreferrer">JulaDirect terms</a> and seller rules, and that the final address is confirmed by JulaDirect.</span></label>';
      h += '<div class="hst-summary"><b>Summary</b><span>' + esc(s.site_name) + '</span><span class="hst-mono">' + esc(H.address(s.requested_subdomain)) + "</span><span>" + esc(s.page_count || 0) + " pages</span></div><p class=\"hst-err\" id=\"setupErr\" role=\"alert\" hidden></p>";
      h += '<div class="hst-row"><button type="submit" class="hst-btn" data-act="save">Save details</button>';
      if (s.status === "draft") h += '<button type="button" class="hst-btn hst-primary" data-act="submit" disabled>Submit for review</button>';
      if (s.status === "approved" && !s.setup_confirmed) h += '<button type="button" class="hst-btn hst-primary" data-act="confirm" disabled>Confirm hosting setup</button>';
      if (s.status === "approved" && s.setup_confirmed) h += '<button type="button" class="hst-btn hst-primary" data-act="publish">Publish website</button>';
      return h + "</div></form></section>";
    }

    function historySection() {
      if (!S.history.length) return "";
      return '<section class="hst-card" aria-labelledby="hstHi"><div class="hst-card-h"><h3 id="hstHi">Activity</h3></div><ol class="hst-hist">' + S.history.slice().reverse().map(function (e) { return "<li><i></i><div><b>" + esc(e.actor || "JulaDirect") + "</b> <span class=\"hst-dim\">" + esc(H.ago(e.at)) + "</span><p>" + esc(e.message || e.action || "") + "</p></div></li>"; }).join("") + "</ol></section>";
    }

    function storeSites() {
      var sites = (S.conn && (S.conn.published_sites || (S.conn.published_site ? [S.conn.published_site] : []))) || [];
      if (!connected()) return "";
      var h = '<section class="hst-card" aria-labelledby="hstSS"><div class="hst-card-h"><h3 id="hstSS">Store checkout websites</h3></div><p class="hst-p">SquashberryPro websites that sell your JulaDirect products with JulaDirect checkout. These are published on SquashberryPro and are separate from JulaDirect hosting.</p>';
      var ok = sites.filter(function (x) { return x && x.site_id; });
      if (!ok.length) h += '<p class="hst-dim">No published store website yet.</p>';
      else h += '<div class="hst-sites">' + ok.map(function (x) { var live = ""; try { var u = new URL(x.public_url); if (u.origin === "https://squashberrypro.pages.dev") live = '<a class="hst-btn hst-sm" href="' + esc(u.href) + '" target="_blank" rel="noopener noreferrer">View live site ' + U.svg("out", 12) + "</a>"; } catch (e) {} return '<div class="hst-site"><div><strong>' + esc(x.site_name || "Store website") + "</strong><small>" + (x.site_slug ? "squashberrypro.pages.dev/" + esc(x.site_slug) : "Published on SquashberryPro") + '</small></div><div class="hst-row"><a class="hst-btn hst-sm" href="' + esc(H.builderUrl(x.site_id)) + '" target="_blank" rel="noopener noreferrer">Manage</a>' + live + "</div></div>"; }).join("") + "</div>";
      return h + '<p class="hst-row"><a class="hst-link" href="' + H.BUILDER + '/integrations/juladirect?sync_sites=1" target="_blank" rel="noopener noreferrer">Sync existing SquashberryPro websites ' + U.svg("out", 12) + "</a></p></section>";
    }

    /* ---------- behaviour ---------- */
    function wire() {
      var s = sub();
      root.querySelectorAll("[data-sel]").forEach(function (b) { b.onclick = async function () { S.sel = b.dataset.sel; await loadDetail(); paint(); }; });
      root.querySelectorAll("[data-act]").forEach(function (b) { b.onclick = function (ev) { if (b.dataset.act === "save") return; ev.preventDefault(); act(b.dataset.act, b); }; });
      root.querySelectorAll("[data-jump]").forEach(function (b) { b.onclick = function () { var t = root.querySelector("#" + b.dataset.jump) || root.querySelector("#status"); if (t) { t.scrollIntoView({ behavior: "smooth", block: "start" }); t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); } }; });
      var form = root.querySelector("#setupForm"); if (!form || !s) return;
      var sub_ = form.querySelector("#fSub"), msg = form.querySelector("#fSubMsg"), terms = form.querySelector("#fTerms"), t = null, taken = false;
      var gate = function () { form.querySelectorAll('[data-act="submit"],[data-act="confirm"]').forEach(function (b) { b.disabled = !(terms ? terms.checked : true) || taken || !H.subOk(sub_.value); }); };
      if (terms) terms.addEventListener("change", gate); gate();
      sub_.addEventListener("input", function () {
        sub_.value = H.cleanSub(sub_.value); clearTimeout(t); taken = false; var v = sub_.value;
        if (!H.subOk(v)) { msg.className = "hst-avail"; msg.textContent = "Use 3 to 40 letters, numbers or single hyphens."; gate(); return; }
        if (v === s.requested_subdomain) { msg.className = "hst-avail"; msg.innerHTML = "You are requesting <b>" + esc(H.address(v)) + "</b>."; gate(); return; }
        msg.className = "hst-avail"; msg.textContent = "Checking availability…";
        t = setTimeout(function () {
          H.seller.checkSubdomain(v, s.id).then(function (r) { if (sub_.value !== v) return; taken = !r.available; msg.className = "hst-avail " + (r.available ? "ok" : "bad"); msg.innerHTML = r.available ? "<b>" + esc(H.address(v)) + "</b> is available right now. JulaDirect confirms it at review." : esc(r.reason || "That address is taken.") + (r.suggestion ? ' <button type="button" class="hst-link" data-use="' + esc(r.suggestion) + '">Use ' + esc(r.suggestion) + "</button>" : ""); gate(); })
            .catch(function () { msg.className = "hst-avail"; msg.textContent = "We could not check this address. JulaDirect confirms it when it reviews your website."; gate(); });
        }, 550); gate();
      });
      msg.addEventListener("click", function (e) { var u = e.target.closest("[data-use]"); if (u) { sub_.value = u.dataset.use; sub_.dispatchEvent(new Event("input")); } });
      form.addEventListener("submit", function (e) { e.preventDefault(); save(form, false); });
    }
    function formValues(form) { return { site_name: form.querySelector("#fName").value.trim(), requested_subdomain: form.querySelector("#fSub").value, description: form.querySelector("#fDesc").value.trim() }; }
    async function save(form, quiet) {
      var s = sub(), v = formValues(form), er = form.querySelector("#setupErr"); er.hidden = true;
      if (v.site_name.length < 2) { er.textContent = "Give your website a name."; er.hidden = false; return false; }
      if (!H.subOk(v.requested_subdomain)) { er.textContent = "Choose a valid address: 3 to 40 letters, numbers or single hyphens."; er.hidden = false; return false; }
      var btn = form.querySelector('[data-act="save"]'); btn.disabled = true; btn.textContent = "Saving…";
      try { var r = await H.seller.update(s.id, v); S.detail = r.submission || Object.assign({}, s, v); U.toast("Details saved", "good"); return true; }
      catch (e) { er.textContent = e.message; er.hidden = false; return false; }
      finally { btn.disabled = false; btn.textContent = "Save details"; }
    }
    async function act(a, btn) {
      var s = sub(), form = root.querySelector("#setupForm");
      if (a === "connect") { btn.disabled = true; btn.textContent = "Preparing secure connection…"; try { var r = await H.seller.startLink(opts.returnTo || "/builder"); window.location.assign(r.connect_url); } catch (e) { U.toast(e.message, "bad"); btn.disabled = false; btn.textContent = "Connect account"; } return; }
      if (a === "copy") { try { await navigator.clipboard.writeText(btn.dataset.v); U.toast("Address copied", "good"); } catch (e) { U.toast("Copy is not available here. Select the address and copy it.", "bad"); } return; }
      if (a === "preview") { var ph = root.querySelector("#previewHost"); ph.hidden = !ph.hidden; if (!ph.hidden && !ph.dataset.on) { ph.dataset.on = "1"; U.preview(ph, function () { return H.seller.preview(s.id); }); } return; }
      var run = async function (fn, ok) { btn.disabled = true; try { var r = await fn(); S.detail = r.submission || S.detail; var i = subs().findIndex(function (x) { return x.id === s.id; }); if (i > -1 && r.submission) S.ov.submissions[i] = r.submission; if (r.submission && S.ov.active && S.ov.active.id === s.id) S.ov.active = r.submission; await loadDetail(); paint(); U.toast(ok, "good"); } catch (e) { btn.disabled = false; var er = form && form.querySelector("#setupErr"); if (er) { er.textContent = e.message; er.hidden = false; } else U.toast(e.message, "bad"); } };
      if (a === "submit") { if (!(await save(form, true))) return; return run(function () { return H.seller.submit(s.id, H.TERMS_VERSION); }, "Submitted for review"); }
      if (a === "confirm") { if (!(await save(form, true))) return; return run(function () { return H.seller.confirmSetup(s.id, H.TERMS_VERSION); }, "Hosting setup confirmed"); }
      if (a === "publish") { var okp = await U.confirm({ title: "Publish this website?", body: "<p>JulaDirect will make <b>" + esc(H.address(s.requested_subdomain)) + "</b> public. You will see it as Published once JulaDirect confirms.</p>", confirm: "Publish website", working: "Publishing…", run: async function () { var r = await H.seller.publish(s.id); S.detail = r.submission || S.detail; if (r.submission) { var i = subs().findIndex(function (x) { return x.id === s.id; }); if (i > -1) S.ov.submissions[i] = r.submission; } } }); if (okp) { await loadDetail(); paint(); U.toast("Publish request confirmed by JulaDirect", "good"); } return; }
      if (a === "withdraw") { var okw = await U.confirm({ title: "Withdraw this application?", body: "<p>JulaDirect will stop reviewing it. Your website in SquashberryPro is not affected and you can submit it again later.</p>", confirm: "Withdraw", tone: "danger", working: "Withdrawing…", run: async function () { var r = await H.seller.withdraw(s.id); S.detail = r.submission || S.detail; } }); if (okw) { await load(true); U.toast("Application withdrawn", "good"); } return; }
      if (a === "remove") { var okr = await U.confirm({ title: "Request removal of this website?", body: "<p>JulaDirect will take the website offline after it confirms your request. Your original website in SquashberryPro is kept.</p>", reasonLabel: "Why do you want it removed?", confirm: "Request removal", tone: "danger", working: "Sending…", run: async function (v) { await H.seller.requestRemoval(s.id, v.reason); } }); if (okr) { await load(true); U.toast("Removal requested", "good"); } }
    }
    await load(false);
  }
  window.JDHostingSeller = { mount: mount };
})();
