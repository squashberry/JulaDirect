/* JulaDirect Ads: campaign wizard.
   1 What to promote  2 Placement  3 Dates and price  4 Preview  5 Review, pay and submit
   Prices shown here come from the public price table for display only. The server recomputes the amount
   from its own records when the draft is saved, and again when payment starts. */
(function () {
  "use strict";
  var A = window.Ads, App = window.AdsApp, esc = A.esc;
  var KEY = "jdads_wiz", STEPS = ["What to promote", "Placement", "Dates and price", "Preview", "Review and pay"];
  var $ = function (s, r) { return (r || document).querySelector(s); };

  function blank() { return { id: null, source: "product", product: null, name: "", placement: "", scope: "", destination: "", headline: "", creatives: {}, duration: null, start: "", terms: false, step: 1, returnTo: "", device: "desktop", saved: 0 }; }
  function persist(S) { try { sessionStorage.setItem(KEY, JSON.stringify(Object.assign({}, S, { at: Date.now() }))); } catch (e) { /* ignore */ } }
  function restore() { try { var s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s && Date.now() - s.at < 864e5) return Object.assign(blank(), s); } catch (e) { /* ignore */ } return null; }
  function clear() { try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

  async function loadRefs() {
    var c = await A.client(), s = await A.session(), uid = s.user.id;
    var res = await Promise.all([
      c.from("ads_placements").select("id,name,description,scope_type,capacity,needs_product,allows_external,needs_creative,creative_spec,sort_order").order("sort_order"),
      c.from("ads_placement_prices").select("placement_id,duration_days,price").order("duration_days"),
      c.from("products").select("id,title,price,main_image,status,stock").eq("seller_id", uid).not("status", "in", "(rejected,suspended)").order("created_at", { ascending: false }).limit(100),
      c.from("categories").select("id,name").eq("is_active", true).neq("id", "All").order("sort_order")
    ]);
    if (res[0].error) throw res[0].error;
    return { placements: res[0].data || [], prices: res[1].data || [], products: res[2].data || [], categories: res[3].data || [] };
  }

  App.register("/new", "Create campaign", "new", function (el, _p, q, live) { return wizard(el, null, q, live); });
  App.register("/edit/:id", "Edit campaign", "campaigns", function (el, p, q, live) { return wizard(el, p.id, q, live); });

  async function wizard(el, editId, q, live) {
    var refs = await loadRefs(); if (!live()) return;
    var S = blank();

    if (editId) {
      var d = await A.rpc("ads_campaign_detail", { p_campaign_id: editId }); if (!live()) return;
      if (d.status !== "draft") { A.toast("This campaign can't be edited any more.", "bad"); App.go("#/campaigns/" + editId); return; }
      S.id = d.id; S.name = d.name; S.placement = d.placement_id; S.scope = d.scope_key || ""; S.duration = d.duration_days; S.start = d.start_date; S.headline = d.headline || "";
      S.source = d.kind === "product" ? "product" : "external"; S.destination = d.kind === "external" ? d.destination_url : "";
      if (d.product) S.product = { id: d.product.id, title: d.product.title, price: d.product.price, main_image: d.product.image, status: d.product.status };
      (d.creatives || []).forEach(function (cr) { S.creatives[cr.device === "default" ? "desktop" : cr.device] = { url: cr.image_url, width: cr.width, height: cr.height }; });
      S.step = 4;
    } else {
      var prev = !q.get("product") && !q.get("fresh") ? restore() : null; if (prev) S = prev;
    }
    var rt = A.safeNext(q.get("return_to"), ""); if (rt) { S.returnTo = rt; try { sessionStorage.setItem("jdads_return", rt); } catch (e) { /* ignore */ } }
    if (q.get("product") && /^[0-9a-f-]{36}$/i.test(q.get("product"))) {
      var pr = refs.products.filter(function (x) { return x.id === q.get("product"); })[0];
      if (pr) { S.source = "product"; S.product = pr; S.name = S.name || pr.title.slice(0, 120); S.id = null; S.step = 2; S.creatives = {}; }
      else { A.toast("We couldn't find that product on your account.", "bad"); }
      if (q.get("placement")) S.placement = q.get("placement");
      if (q.get("duration")) S.duration = Number(q.get("duration")) || null;
    }
    if (!refs.products.length && S.source === "product" && !S.product) S.source = "external";

    var PL = function (id) { return refs.placements.filter(function (p) { return p.id === id; })[0]; };
    var PRICES = function (id) { return refs.prices.filter(function (p) { return p.placement_id === id; }); };
    var priceFor = function () { var x = PRICES(S.placement).filter(function (p) { return p.duration_days === S.duration; })[0]; return x ? Number(x.price) : null; };
    var minStart = A.addDays(A.today(), 1);
    var avail = null, availKey = "";

    function usable(p) {
      if (!PRICES(p.id).length) return "Pricing isn't available yet";
      if (S.source === "external" && p.needs_product) return "Only for JulaDirect products";
      if (S.source === "product" && !S.product) return "Choose a product first";
      return "";
    }
    function endDate() { return S.start && S.duration ? A.addDays(S.start, S.duration - 1) : ""; }

    /* ---------- save a draft on the server (this is what makes progress survive leaving the page) ---------- */
    async function saveDraft() {
      var pl = PL(S.placement), cr = [];
      if (pl && pl.needs_creative) ["desktop", "mobile"].forEach(function (d) { var x = S.creatives[d]; if (x) cr.push({ device: d, image_url: x.url, width: x.width, height: x.height, alt_text: (S.headline || S.name).slice(0, 160) }); });
      var data = { name: S.name.trim(), placement_id: S.placement, scope_key: S.scope || "", product_id: S.source === "product" && S.product ? S.product.id : "", destination_url: S.source === "external" ? S.destination.trim() : "",
        headline: S.headline.trim(), duration_days: S.duration, start_date: S.start, creatives: pl && pl.needs_creative ? cr : [] };
      var r = await A.rpc("ads_save_draft", { p_campaign_id: S.id, p_data: data });
      S.id = r.id; S.saved = Date.now(); persist(S); return r;
    }

    /* ---------- step validation ---------- */
    function check(step) {
      if (step >= 1) {
        if (S.source === "product" && !S.product) return [1, "Choose the product you want to promote."];
        if (S.name.trim().length < 2) return [1, "Give your campaign a name (at least 2 characters)."];
        if (S.source === "external") {
          if (!/^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/.test(S.destination.trim())) return [1, "Enter the full https:// link where shoppers should land."];
        }
      }
      if (step >= 2) {
        var pl = PL(S.placement); if (!pl) return [2, "Choose a placement."];
        var why = usable(pl); if (why) return [2, why + "."];
        if (pl.scope_type === "category" && !S.scope) return [2, "Choose the category for your banner."];
        if (pl.needs_creative && !S.creatives.desktop) return [2, "Upload the desktop banner image."];
      }
      if (step >= 3) {
        if (!S.duration || priceFor() == null) return [3, "Choose how long the campaign runs."];
        if (!S.start || S.start < minStart) return [3, "Pick a start date from tomorrow onwards."];
        var full = fullDay(); if (full) return [3, "Fully booked on " + A.fmtDate(full) + ". Choose different dates."];
      }
      return null;
    }
    function fullDay() {
      if (!avail || !S.start || !S.duration) return "";
      var e = endDate();
      for (var i = 0; i < avail.length; i++) if (avail[i].day >= S.start && avail[i].day <= e && avail[i].free < 1) return avail[i].day;
      return "";
    }
    async function loadAvail() {
      if (!S.placement) return;
      var k = S.placement + "|" + (S.scope || ""); if (k === availKey && avail) return; availKey = k;
      var r = await A.rpc("ads_availability", { p_placement: S.placement, p_scope: S.scope || "", p_from: minStart, p_to: A.addDays(minStart, 150) });
      avail = r.days || [];
    }

    /* ---------- rendering ---------- */
    function stepsBar() {
      return '<ol class="wzsteps" aria-label="Steps">' + STEPS.map(function (s, i) { return '<li class="' + (i + 1 < S.step ? "is-done" : i + 1 === S.step ? "is-now" : "") + '"' + (i + 1 === S.step ? ' aria-current="step"' : "") + ">" + esc(s) + "</li>"; }).join("") + "</ol>";
    }
    function summary() {
      var pl = PL(S.placement), pr = priceFor(), rows = [];
      rows.push(["Promoting", S.source === "product" ? (S.product ? S.product.title : "—") : (S.destination ? "Your own ad" : "—")]);
      rows.push(["Placement", pl ? pl.name + (S.scope ? " · " + S.scope : "") : "—"]);
      rows.push(["Starts", S.start ? A.fmtDate(S.start) : "—"]); rows.push(["Ends", endDate() ? A.fmtDate(endDate()) : "—"]); rows.push(["Length", S.duration ? S.duration + " days" : "—"]);
      return '<aside class="card sum" aria-label="Campaign summary"><h3>Your campaign</h3><dl class="kv">' + rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + '</dl><div class="total"><span class="muted">Total</span><b class="num">' + (pr == null ? "—" : A.money(pr)) + "</b></div>" +
        '<p class="small muted" style="margin-top:8px">The final price is confirmed by JulaDirect before you pay.</p></aside>';
    }
    function s1() {
      var hasP = refs.products.length;
      var html = '<h2>What do you want to promote?</h2><p class="muted" style="margin:6px 0 16px">Promote a product you sell on JulaDirect, or run your own ad with a link.</p><div class="opts" role="radiogroup" aria-label="What to promote">' +
        '<label class="opt' + (hasP ? "" : " is-off") + '"><input type="radio" name="src" value="product"' + (S.source === "product" ? " checked" : "") + (hasP ? "" : " disabled") + '><span><b>A product I sell on JulaDirect</b><span class="small muted">' + (hasP ? "We fill in the photo, price and link for you." : 'You have no products yet. <a href="https://juladirect.com/worker-apply?role=seller">Start selling</a>.') + "</span></span></label>" +
        '<label class="opt"><input type="radio" name="src" value="external"' + (S.source === "external" ? " checked" : "") + '><span><b>My own ad</b><span class="small muted">Upload your own banner and send shoppers to a link you choose.</span></span></label></div><div style="margin-top:18px">';
      if (S.source === "product") {
        html += '<div class="lbl" style="margin-bottom:8px">Choose a product</div><div class="pgrid" id="pg">' + refs.products.map(function (p) {
          return '<button type="button" class="pick" data-pid="' + p.id + '" aria-pressed="' + (!!S.product && S.product.id === p.id) + '"><i style="background-image:url(&quot;' + esc(p.main_image) + '&quot;)"></i><span>' + esc(p.title) + "<small>" + A.money(p.price) + (p.status !== "approved" ? " · " + esc(String(p.status).replace(/_/g, " ")) : "") + "</small></span></button>"; }).join("") + "</div>";
        if (S.product && S.product.status !== "approved") html += '<div class="note note--warn" style="margin-top:12px">' + A.icon("clock") + "<span>This product isn't approved yet. You can set up and even pay for the campaign, but the ad starts showing only after the product is approved and in stock.</span></div>";
      } else {
        html += '<div class="field"><label for="dest">Where should shoppers land?</label><input class="input" id="dest" inputmode="url" placeholder="https://your-site.com/offer" value="' + esc(S.destination) + '" maxlength="500"><span class="hint">A full https:// link. It is checked during review.</span></div>' +
          '<div class="field"><label for="hl">Headline (optional)</label><input class="input" id="hl" maxlength="90" value="' + esc(S.headline) + '"><span class="hint">Up to 90 characters.</span></div>';
      }
      return html + '</div><div class="field" style="margin-top:18px"><label for="nm">Campaign name</label><input class="input" id="nm" maxlength="120" value="' + esc(S.name) + '"><span class="hint">Only you see this. It helps you tell campaigns apart.</span></div>';
    }
    function s2() {
      var html = '<h2>Where should it appear?</h2><p class="muted" style="margin:6px 0 16px">Pick one placement. You can run more campaigns later.</p><div class="opts" role="radiogroup" aria-label="Placement">';
      refs.placements.forEach(function (p) {
        var why = usable(p), pr = PRICES(p.id), low = pr.length ? Math.min.apply(null, pr.map(function (x) { return Number(x.price); })) : null;
        html += '<label class="opt' + (why ? " is-off" : "") + '"><input type="radio" name="pl" value="' + p.id + '"' + (S.placement === p.id ? " checked" : "") + (why ? " disabled" : "") + '><span><b>' + esc(p.name) + (low != null ? ' <span class="muted" style="font-weight:600">from ' + A.money(low) + "</span>" : "") + '</b><span class="small muted">' + esc(p.description) + "</span>" + (why ? '<span class="small" style="color:var(--warn)">' + esc(why) + "</span>" : "") + "</span></label>";
      });
      html += "</div>";
      var pl = PL(S.placement);
      if (pl && pl.scope_type === "category") html += '<div class="field" style="margin-top:18px"><label for="cat">Category</label><select class="select" id="cat"><option value="">Choose a category</option>' + refs.categories.map(function (c) { return '<option value="' + esc(c.id) + '"' + (S.scope === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + '</select><span class="hint">Shoppers browsing this category will see your banner.</span></div>';
      if (pl && pl.needs_creative) {
        var spec = pl.creative_spec || {};
        html += '<div style="margin-top:18px"><div class="lbl">Banner images</div><p class="hint" style="margin-bottom:10px">WebP, JPG or PNG, under 2 MB. Make sure the words are easy to read on a phone.</p><div class="row2">' + ["desktop", "mobile"].map(function (d) {
          var sp = spec[d], x = S.creatives[d];
          return '<div class="drop" data-dev="' + d + '">' + (x ? '<img src="' + esc(x.url) + '" alt="' + d + ' banner preview"><div class="small muted">' + x.width + " x " + x.height + '</div><button class="btn btn--sm" type="button" data-rm="' + d + '" style="margin-top:8px">Remove</button>'
            : '<div style="color:var(--ink3)">' + A.icon("image") + '</div><b style="display:block;margin:4px 0">' + (d === "desktop" ? "Desktop banner (required)" : "Mobile banner (recommended)") + "</b>" + (sp ? '<div class="small muted">' + sp.width + " x " + sp.height + " px</div>" : "") +
              '<label class="btn btn--sm" style="margin-top:10px;cursor:pointer">Choose image<input type="file" accept="image/webp,image/jpeg,image/png" data-up="' + d + '" class="sr"></label><div class="bar2" hidden><i></i></div><p class="err" role="alert" hidden></p>') + "</div>"; }).join("") + "</div></div>";
      }
      return html;
    }
    function s3() {
      var pr = PRICES(S.placement), html = '<h2>How long, and when?</h2><p class="muted" style="margin:6px 0 16px">Fixed price for a fixed number of days.</p><div class="opts" role="radiogroup" aria-label="Duration">' +
        pr.map(function (x) { return '<label class="opt"><input type="radio" name="du" value="' + x.duration_days + '"' + (S.duration === x.duration_days ? " checked" : "") + "><span><b>" + x.duration_days + ' days <span class="muted num" style="font-weight:600">· ' + A.money(x.price) + "</span></b></span></label>"; }).join("") + "</div>" +
        '<div class="field" style="margin-top:18px"><label for="sd">Start date</label><input class="input" id="sd" type="date" min="' + minStart + '" value="' + esc(S.start) + '"><span class="hint">Earliest start is tomorrow so JulaDirect has time to review.</span></div>';
      if (avail) {
        var days = avail.slice(0, 56), first = A.pDate(days[0].day).getUTCDay(), e = endDate(), pad = (first + 6) % 7;
        html += '<div class="lbl" style="margin-bottom:8px">Availability (next 8 weeks)</div><div class="heat" role="grid" aria-label="Availability by day">' + ["M", "T", "W", "T", "F", "S", "S"].map(function (d) { return '<span class="off" aria-hidden="true" style="aspect-ratio:auto;background:none">' + d + "</span>"; }).join("") + new Array(pad + 1).join('<span class="off" aria-hidden="true" style="background:none"></span>') +
          days.map(function (d) { var cls = d.free < 1 ? "full" : d.free <= 1 && PL(S.placement).capacity > 1 ? "low" : "", sel = S.start && S.duration && d.day >= S.start && d.day <= e;
            return '<span class="' + cls + (sel ? " sel" : "") + '" title="' + esc(A.fmtDate(d.day) + (d.free < 1 ? ": fully booked" : ": " + d.free + " slot" + (d.free === 1 ? "" : "s") + " free")) + '">' + A.pDate(d.day).getUTCDate() + "</span>"; }).join("") + '</div><p class="small muted" style="margin-top:8px">Green: free. Amber: last slot. Red: fully booked.</p>';
        var f = fullDay(); if (f) html += '<div class="note note--bad" style="margin-top:12px">' + A.icon("warn") + "<span>Fully booked on " + A.fmtDate(f) + ". Choose different dates.</span></div>";
        else if (S.start && S.duration) html += '<div class="note note--good" style="margin-top:12px">' + A.icon("check") + "<span>Slot available for " + A.fmtDate(S.start) + " to " + A.fmtDate(e) + ". It is held for you when you submit.</span></div>";
      }
      return html;
    }
    function previewHtml() {
      var pl = PL(S.placement), mob = S.device === "mobile", title = S.source === "product" && S.product ? S.product.title : (S.headline || S.name), cr = S.creatives;
      var img = mob ? (cr.mobile || cr.desktop) : cr.desktop;
      if (S.placement === "sponsored_product") {
        var p = S.product || {}, skel = '<div class="adc" style="opacity:.5"><i></i><div><b>&nbsp;</b><span>&nbsp;</span></div></div>';
        return '<div class="pv ' + (mob ? "pv--m" : "pv--d") + '"><div style="display:grid;grid-template-columns:repeat(' + (mob ? 2 : 3) + ',1fr);gap:10px;width:100%;justify-items:center">' + skel + '<div class="adc"><span class="tag">Sponsored</span><i style="background-image:url(&quot;' + esc(p.main_image || "") + '&quot;)"></i><div><b>' + esc(p.title || "") + "</b><span>" + A.money(p.price) + "</span></div></div>" + (mob ? "" : skel) + skel + "</div></div>";
      }
      var ban = '<div class="adban' + (mob ? " adban--m" : "") + '"><span class="tag">Sponsored</span>' + (img ? '<img src="' + esc(img.url) + '" alt="' + esc(title) + '">' : '<div style="display:grid;place-items:center;height:100%;color:var(--ink3)">No image yet</div>') + "</div>";
      var chrome = S.placement === "category_banner" ? '<div class="small" style="width:100%;margin-bottom:8px"><b>' + esc(S.scope || "Category") + "</b> <span class=\"muted\">· products</span></div>" : "";
      return '<div class="pv ' + (mob ? "pv--m" : "pv--d") + '"><div style="width:100%">' + chrome + ban + '<div style="display:grid;grid-template-columns:repeat(' + (mob ? 2 : 4) + ',1fr);gap:8px;margin-top:10px">' + [1, 2, 3, 4].slice(0, mob ? 2 : 4).map(function () { return '<div class="skel" style="height:64px"></div>'; }).join("") + "</div></div></div>" +
        (mob && !cr.mobile && cr.desktop ? '<div class="note note--warn" style="margin-top:10px">' + A.icon("warn") + "<span>No mobile image. Your desktop banner will be cropped on phones. Add a mobile banner in step 2 for the best result.</span></div>" : "");
    }
    function s4() {
      return '<h2>Preview</h2><p class="muted" style="margin:6px 0 12px">How your ad will look. The real placement uses the live marketplace styling.</p><div class="devs" role="group" aria-label="Preview device"><button type="button" data-dev="desktop" aria-pressed="' + (S.device === "desktop") + '">Desktop</button><button type="button" data-dev="mobile" aria-pressed="' + (S.device === "mobile") + '">Mobile</button></div><div id="pvBox">' + previewHtml() + "</div>";
    }
    function s5() {
      var pl = PL(S.placement), pr = priceFor();
      return '<h2>Review and pay</h2><p class="muted" style="margin:6px 0 16px">Check everything, then pay to submit your campaign for review.</p><div class="card card__b"><dl class="kv"><dt>Campaign</dt><dd>' + esc(S.name) + "</dd><dt>Promoting</dt><dd>" + esc(S.source === "product" ? S.product.title : S.destination) + "</dd><dt>Placement</dt><dd>" + esc(pl.name + (S.scope ? " · " + S.scope : "")) + "</dd><dt>Dates</dt><dd>" + A.fmtDate(S.start) + " to " + A.fmtDate(endDate()) + " (" + S.duration + ' days)</dd><dt>Total to pay</dt><dd class="num" style="font-size:20px">' + A.money(pr) + "</dd></dl></div>" +
        '<div class="note" style="margin-top:14px">' + A.icon("info") + "<div>You pay with your mobile wallet through ModemPay. Your campaign is sent for review only after ModemPay confirms the payment. JulaDirect may reject a campaign that breaks the guidelines. We don't promise a number of views or clicks.</div></div>" +
        '<label class="check" style="margin-top:14px"><input type="checkbox" id="tc"' + (S.terms ? " checked" : "") + '><span>I have read the <a href="#/guidelines" target="_blank" rel="noopener">advertising guidelines</a> and agree to the <a href="https://juladirect.com/terms.html" target="_blank" rel="noopener">JulaDirect terms</a>.</span></label>';
    }
    var BODY = [null, s1, s2, s3, s4, s5];

    var errMsg = "";
    function render() {
      persist(S);
      var last = S.step === 5;
      el.innerHTML = '<div class="wz"><div style="display:grid;gap:16px">' + stepsBar() + '<section class="card"><div class="card__b" id="stepBody">' + BODY[S.step]() + '</div></section>' + (errMsg ? '<p class="note note--bad" role="alert">' + A.icon("warn") + "<span>" + esc(errMsg) + "</span></p>" : "") +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px;flex-wrap:wrap">' + (S.step > 1 ? '<button class="btn" type="button" id="back">Back</button>' : "") + (S.step >= 3 ? '<button class="btn btn--ghost" type="button" id="save">Save and finish later</button>' : "") + "</div>" +
        '<button class="btn btn--primary btn--lg" type="button" id="next">' + (last ? "Pay " + A.money(priceFor()) + " and submit" : "Continue") + "</button></div></div>" + summary() + "</div>";
      wire();
    }
    function fail(m) { errMsg = m; render(); var n = $(".note--bad", el); if (n) n.scrollIntoView({ block: "center", behavior: "smooth" }); }

    async function go(n) {
      errMsg = "";
      if (n > S.step) { var bad = check(S.step); if (bad) return fail(bad[1]); }
      if (n >= 3 && !avail) { try { await loadAvail(); } catch (e) { /* availability is advisory; the server re-checks */ } }
      if (n === 4 && S.step === 3) { try { await saveDraft(); } catch (e) { return fail(A.friendly(e)); } }
      S.step = n; render(); window.scrollTo(0, 0);
    }

    function wire() {
      var body = $("#stepBody", el);
      body.onchange = async function (e) {
        var t = e.target;
        if (t.name === "src") { S.source = t.value; S.placement = S.placement && usable(PL(S.placement) || {}) ? "" : S.placement; render(); }
        else if (t.name === "pl") { S.placement = t.value; S.scope = ""; avail = null; availKey = ""; if (!PL(S.placement).needs_creative) S.creatives = {}; if (S.duration && !PRICES(S.placement).some(function (x) { return x.duration_days === S.duration; })) S.duration = null; render(); }
        else if (t.id === "cat") { S.scope = t.value; avail = null; availKey = ""; persist(S); }
        else if (t.name === "du") { S.duration = Number(t.value); render(); }
        else if (t.id === "sd") { S.start = t.value; try { await loadAvail(); } catch (x) { /* ignore */ } render(); }
        else if (t.id === "tc") { S.terms = t.checked; persist(S); }
        else if (t.dataset && t.dataset.up) { upload(t); }
      };
      body.oninput = function (e) { var t = e.target; if (t.id === "nm") S.name = t.value; else if (t.id === "dest") S.destination = t.value; else if (t.id === "hl") S.headline = t.value; persist(S); };
      body.onclick = function (e) {
        var pk = e.target.closest("[data-pid]"); if (pk) { var p = refs.products.filter(function (x) { return x.id === pk.getAttribute("data-pid"); })[0]; S.product = p; if (!S.name || S.name === (S.product && S.product.title)) S.name = p.title.slice(0, 120); S.name = S.name || p.title.slice(0, 120); render(); return; }
        var rm = e.target.closest("[data-rm]"); if (rm) { delete S.creatives[rm.getAttribute("data-rm")]; render(); return; }
        var dv = e.target.closest("[data-dev]"); if (dv && dv.tagName === "BUTTON") { S.device = dv.getAttribute("data-dev"); render(); }
      };
      var b = $("#back", el); if (b) b.onclick = function () { go(S.step - 1); };
      var sv = $("#save", el); if (sv) sv.onclick = async function () { var bad = check(3); if (bad) return fail(bad[1]); sv.disabled = true; sv.textContent = "Saving…"; try { await saveDraft(); clear(); A.toast("Draft saved. Find it under Campaigns.", "good"); App.go("#/campaigns/" + S.id); } catch (x) { fail(A.friendly(x)); } };
      $("#next", el).onclick = function () { S.step === 5 ? submit() : go(S.step + 1); };
    }

    async function upload(input) {
      var f = input.files && input.files[0], dev = input.dataset.up, box = input.closest(".drop"), err = $(".err", box), bar = $(".bar2", box);
      if (!f) return; err.hidden = true;
      if (!/^image\/(webp|jpeg|png)$/.test(f.type)) { err.textContent = "Use a WebP, JPG or PNG image."; err.hidden = false; return; }
      if (f.size > 2 * 1024 * 1024) { err.textContent = "That file is over 2 MB. Compress it and try again."; err.hidden = false; return; }
      bar.hidden = false;
      try { var r = await A.uploadCreative(f, S.placement, dev, function (p) { bar.firstChild.style.width = Math.round(p * 100) + "%"; }); S.creatives[dev] = { url: r.url, width: r.width, height: r.height }; render(); }
      catch (x) { bar.hidden = true; err.textContent = A.friendly(x); err.hidden = false; input.value = ""; }
    }

    var busy = false;
    async function submit() {
      if (busy) return; errMsg = "";
      var bad = check(3); if (bad) { S.step = bad[0]; return fail(bad[1]); }
      if (!S.terms) return fail("Please accept the advertising guidelines and terms to continue.");
      busy = true; var btn = $("#next", el); btn.disabled = true; btn.textContent = "Preparing payment…";
      try {
        await A.rpc("ads_ensure_advertiser", { p_accept_terms: true });
        await saveDraft();
        await A.rpc("ads_submit_campaign", { p_campaign_id: S.id });
      } catch (e) {
        busy = false; var code = A.codeOf(e); if (code === "SLOT_UNAVAILABLE") { avail = null; availKey = ""; S.step = 3; }
        return fail(A.friendly(e));
      }
      var id = S.id; clear();
      try { var url = await A.startCheckout(id); location.href = url; }
      catch (e) {
        busy = false;
        A.toast("Your campaign is saved and your slot is held for a short time.", "info");
        el.innerHTML = '<div class="card payret"><div class="big big--warn">' + A.icon("warn") + "</div><h2>Payment didn't start</h2><p class=\"muted\" style=\"margin:8px 0 18px\">" + esc(A.friendly(e)) + ' Nothing was charged. Your campaign is saved and waiting for payment.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><a class="btn btn--primary" href="#/campaigns/' + id + '">Go to campaign and try again</a></div></div>';
      }
    }

    render();
    if (S.step >= 3) loadAvail().then(function () { if (live() && S.step === 3) render(); }).catch(function () {});
  }
})();
