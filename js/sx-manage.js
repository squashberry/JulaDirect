/* =========================================================
   Seller Studio: "Manage" pages, built inside the studio so nothing links out to the
   old seller workspace. Messages, Store profile, Business website, Pickup & delivery
   and Settings. Registered through SX.register (js/sx-app.js).
   All user text is escaped; image URLs must be http(s).
   ========================================================= */
(function () {
  "use strict";
  const SX = window.SX;
  if (!SX || !SX.register || !SX.ui) return;
  const U = SX.ui;
  const { D, esc, ago, safeUrl, thumb, hydrate, skel, empty, ask, toast, errMsg, $, $$ } = U;
  const auth = () => window.GamBasketAuth;
  const client = () => D.client();
  const uid = () => D.user().id;

  async function uploadImage(bucket, file) {
    if (!file) return "";
    if (!/^image\//.test(file.type) || file.size > 5 * 1024 * 1024) throw new Error("Choose an image under 5MB.");
    const path = uid() + "/" + (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + "-" + file.name.replace(/[^a-z0-9.]+/gi, "-");
    const { error } = await client().storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("We couldn't upload that image. " + (error.message || ""));
    return client().storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  const field = (lab, inner, hint) => '<label class="sx-field">' + esc(lab) + inner + (hint ? '<small class="sx-hint">' + esc(hint) + "</small>" : "") + "</label>";
  const input = (id, val, o) => { o = o || {}; return '<input class="sx-input" id="' + id + '" type="' + (o.type || "text") + '" value="' + esc(val || "") + '" maxlength="' + (o.max || 160) + '" placeholder="' + esc(o.ph || "") + '"' + (o.req ? " required" : "") + ">"; };
  const val = id => ($("#" + id) || {}).value || "";

  /* =====================================================
     MESSAGES: the buyer chat itself (messages.html markup + js/messages.js), mounted right here in the
     studio: same conversations, product cards, voice notes and quick replies. No iframe.
     ===================================================== */
  const MS = { host: null, started: false, loading: null };
  const msUrl = () => location.origin + "/messages.html?" + (location.hash.split("?")[1] || "");
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load " + src)); document.head.appendChild(s); });
  async function msLoad() {
    if (MS.loading) return MS.loading;
    MS.loading = (async () => {
      window.__MS_INLINE = true; window.__MS_URL = msUrl;
      if (!document.getElementById("msCss")) { const l = document.createElement("link"); l.id = "msCss"; l.rel = "stylesheet"; l.href = "../css/jd-messages.css?v=10"; document.head.appendChild(l); }
      const res = await fetch("../messages.html", { credentials: "same-origin" }); if (!res.ok) throw new Error("messages page " + res.status);
      const doc = new DOMParser().parseFromString(await res.text(), "text/html"), main = doc.getElementById("jd-main"); if (!main) throw new Error("messages markup missing");
      const host = document.createElement("div"); host.className = "ms-page sx-ms"; host.appendChild(document.adoptNode(main)); MS.host = host;
      if (!window.JD) await loadScript("../js/jd-core.js");
      if (!window.JDJelly && !document.querySelector('script[src*="jd-jelly"]')) { try { await loadScript("../js/jd-jelly.js"); } catch (e) { /* motion is optional */ } }
      if (!window.JDMessages) await loadScript("../js/messages.js?v=15");
      window.addEventListener("hashchange", () => { if (MS.started && !/^#\/messages/.test(location.hash)) window.dispatchEvent(new CustomEvent("jd:pane:hide", { detail: { route: "messages" } })); });
    })();
    return MS.loading;
  }
  SX.register("messages", "Messages", async function (el) {
    el.innerHTML = skel(2);
    try { await msLoad(); } catch (e) { el.innerHTML = '<div class="sx-card"><div class="sx-empty"><h3>Messages couldn\'t load</h3><p>' + esc(e.message || "Check your connection and try again.") + "</p></div></div>"; MS.loading = null; return; }
    el.innerHTML = ""; el.appendChild(MS.host);
    if (!MS.started) { MS.started = true; window.JDMessages.start(); }
    else window.dispatchEvent(new CustomEvent("jd:pane:show", { detail: { route: "messages", url: msUrl() } }));
  });

  /* =====================================================
     STORE PROFILE
     ===================================================== */
  const imgPick = (id, lab, url) => '<div class="sm-img"><div class="sm-img__pv" id="' + id + 'Pv" ' + (safeUrl(url) ? 'data-bg="' + esc(safeUrl(url)) + '"' : "") + '></div><div><b>' + esc(lab) + '</b><input type="file" accept="image/*" id="' + id + 'File" class="sx-sr"><label class="sx-btn sx-btn--sm" for="' + id + 'File">Choose image</label></div></div>';

  SX.register("store", "Store profile", async function (el) {
    el.innerHTML = skel(2);
    const { data: s, error } = await client().from("stores").select("id,name,description,category,logo_url,banner_url,location,phone,is_verified,rating").eq("seller_id", uid()).maybeSingle();
    if (error) throw error;
    const st = s || {};
    const files = {};
    el.innerHTML = '<div class="sx-grid sx-grid--split"><form class="sx-card" id="smStore" novalidate><div class="sx-card__head"><h2>Store details</h2>' + (st.is_verified ? '<span class="sx-pill sx-pill--good">Verified</span>' : '<span class="sx-pill">Unverified</span>') + '</div><div class="sx-card__body sm-form">' +
      field("Store name", input("smName", st.name, { req: 1, max: 80, ph: "e.g. Banjul Tech Hub" })) +
      '<div class="sm-two">' + field("Category", input("smCat", st.category, { max: 60, ph: "Electronics, Fashion…" })) + field("Phone / WhatsApp", input("smPhone", st.phone, { type: "tel", max: 30, ph: "+220 700 0000" })) + "</div>" +
      field("Location", input("smLoc", st.location, { max: 120, ph: "e.g. Kairaba Avenue, Serrekunda" })) +
      field("About your store", '<textarea class="sx-textarea" id="smDesc" rows="4" maxlength="600" placeholder="What you sell and why buyers can trust you">' + esc(st.description || "") + "</textarea>") +
      imgPick("smLogo", "Logo", st.logo_url) + imgPick("smBanner", "Cover banner", st.banner_url) +
      '<div class="sm-actions"><button class="sx-btn sx-btn--primary" type="submit" id="smSave">Save changes</button><a class="sx-btn" target="_blank" rel="noopener" href="../seller.html?id=' + esc(uid()) + '">View live store</a></div></div></form>' +
      '<aside class="sx-card"><div class="sx-card__head"><h2>Preview</h2></div><div class="sx-card__body"><div class="sm-pv"><div class="sm-pv__cover" id="pvCover"></div><div class="sm-pv__logo" id="pvLogo"></div><h3 id="pvName"></h3><p id="pvLoc"></p><p id="pvDesc"></p></div></div></aside></div>';
    hydrate(el);
    const paintPv = () => {
      $("#pvName").textContent = val("smName") || "Your store"; $("#pvLoc").textContent = val("smLoc") || "Location"; $("#pvDesc").textContent = val("smDesc") || "Tell buyers about your store.";
      const cov = files.banner ? files.banner.url : safeUrl(st.banner_url), lg = files.logo ? files.logo.url : safeUrl(st.logo_url);
      $("#pvCover").style.backgroundImage = cov ? 'url("' + cov.replace(/"/g, "%22") + '")' : ""; $("#pvLogo").style.backgroundImage = lg ? 'url("' + lg.replace(/"/g, "%22") + '")' : ""; $("#pvLogo").textContent = lg ? "" : (val("smName") || "J").charAt(0).toUpperCase();
    };
    paintPv();
    ["smName", "smLoc", "smDesc"].forEach(i => $("#" + i).addEventListener("input", paintPv));
    [["smLogo", "logo"], ["smBanner", "banner"]].forEach(([id, key]) => $("#" + id + "File").addEventListener("change", ev => {
      const f = ev.target.files[0]; if (!f) return;
      if (!/^image\//.test(f.type) || f.size > 5 * 1024 * 1024) { ev.target.value = ""; return void toast("Choose an image under 5MB.", "bad"); }
      files[key] = { file: f, url: URL.createObjectURL(f) };
      const pv = $("#" + id + "Pv"); pv.style.backgroundImage = 'url("' + files[key].url + '")'; paintPv();
    }));
    $("#smStore").addEventListener("submit", async ev => {
      ev.preventDefault();
      if (!val("smName").trim()) { $("#smName").focus(); return void toast("Enter your store name.", "bad"); }
      const btn = $("#smSave"); btn.disabled = true; btn.textContent = "Saving…";
      try {
        const [logo, banner] = await Promise.all([files.logo ? uploadImage("store-assets", files.logo.file).catch(() => uploadImage("business-sites", files.logo.file)) : "", files.banner ? uploadImage("store-assets", files.banner.file).catch(() => uploadImage("business-sites", files.banner.file)) : ""]);
        const { data, error: e } = await client().rpc("save_my_store", { p_name: val("smName").trim(), p_description: val("smDesc").trim() || null, p_category: val("smCat").trim() || null, p_logo_url: logo || st.logo_url || null, p_banner_url: banner || st.banner_url || null, p_location: val("smLoc").trim() || null, p_phone: val("smPhone").trim() || null });
        if (e) throw e;
        if (data) { st.logo_url = data.logo_url; st.banner_url = data.banner_url; }
        $("#sxStoreName").textContent = data && data.name || val("smName");
        toast("Store profile saved", "good");
      } catch (err) { toast(errMsg(err), "bad"); } finally { btn.disabled = false; btn.textContent = "Save changes"; }
    });
  });

  /* =====================================================
     BUSINESS WEBSITE
     ===================================================== */
  const slugify = v => String(v || "").toLowerCase().trim().replace(/["']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "business";
  const siteUrl = slug => location.origin + "/business.html?site=" + encodeURIComponent(slug);
  const PAL = ["blue", "green", "purple"];

  SX.register("website", "Business website", async function (el) {
    await window.JDHostingSeller.mount(el, { classicHref: "#/website-classic", returnTo: new URLSearchParams(location.search).get("return_to") || "/builder" });
  });
  /* The older one-page JulaDirect website builder (business_websites). Kept as it was, reachable from the hosting dashboard. */
  SX.register("website-classic", "Classic website", async function (el) {
    el.innerHTML = skel(2);
    const { data: sites, error } = await client().from("business_websites").select("*").eq("user_id", uid()).order("created_at", { ascending: false });
    if (error) throw error;
    let editing = null;
    const paintForm = () => {
      const s = editing || {};
      $("#swForm").innerHTML = '<div class="sx-card__head"><h2>' + (editing ? "Edit website" : "Create a website") + "</h2>" + (editing ? '<button type="button" class="sx-btn sx-btn--sm" data-sw="new">New site</button>' : "") + '</div><div class="sx-card__body sm-form">' +
        field("Business name", input("swName", s.business_name, { req: 1, max: 80 })) +
        field("Description", '<textarea class="sx-textarea" id="swDesc" rows="3" maxlength="600">' + esc(s.description || "") + "</textarea>") +
        '<div class="sm-two">' + field("Location", input("swLoc", s.location, { max: 120 })) + field("Opening hours", input("swHours", s.opening_hours, { max: 120, ph: "Mon–Sat, 9am–6pm" })) + "</div>" +
        '<div class="sm-two">' + field("Phone", input("swPhone", s.phone, { type: "tel", max: 30 })) + field("WhatsApp", input("swWa", s.whatsapp, { type: "tel", max: 30 })) + "</div>" +
        field("Colour", '<select class="sx-select" id="swPal">' + PAL.map(p => '<option value="' + p + '"' + ((s.palette || "blue") === p ? " selected" : "") + ">" + p.charAt(0).toUpperCase() + p.slice(1) + "</option>").join("") + "</select>") +
        '<div class="sm-actions"><button class="sx-btn sx-btn--primary" type="submit" id="swSave">' + (editing ? "Save changes" : "Publish website") + "</button></div></div>";
    };
    el.innerHTML = '<div class="sx-grid sx-grid--split"><form class="sx-card" id="swForm" novalidate></form><section class="sx-card"><div class="sx-card__head"><h2>Your websites</h2></div><div class="sx-card__body" id="swList"></div></section></div>';
    const paintList = () => {
      $("#swList").innerHTML = sites.length ? '<div class="sx-rows">' + sites.map(s => '<div class="sx-row" style="grid-template-columns:minmax(0,1fr)"><div><div class="sx-row__t">' + esc(s.business_name) + '</div><div class="sx-row__s"><a class="sx-link" href="' + esc(siteUrl(s.slug)) + '" target="_blank" rel="noopener">' + esc(siteUrl(s.slug).replace(/^https?:\/\//, "")) + '</a></div></div><div class="sm-btns"><button class="sx-btn sx-btn--sm" data-sw="edit" data-id="' + esc(s.id) + '">Edit</button><button class="sx-btn sx-btn--sm" data-sw="copy" data-id="' + esc(s.id) + '">Copy link</button><button class="sx-btn sx-btn--sm sx-btn--danger" data-sw="del" data-id="' + esc(s.id) + '">Delete</button></div></div>').join("") + "</div>" : empty("No website yet", "Fill in the form to publish a free page for your business.");
    };
    paintForm(); paintList();
    el.onclick = async ev => {
      const b = ev.target.closest("[data-sw]"); if (!b) return;
      const a = b.getAttribute("data-sw"), s = sites.find(x => x.id === b.getAttribute("data-id"));
      if (a === "new") { editing = null; paintForm(); }
      else if (a === "edit" && s) { editing = s; paintForm(); $("#swForm").scrollIntoView({ behavior: "smooth", block: "start" }); }
      else if (a === "copy" && s) { try { await navigator.clipboard.writeText(siteUrl(s.slug)); toast("Link copied", "good"); } catch (e) { toast(siteUrl(s.slug)); } }
      else if (a === "del" && s) {
        if (!(await ask({ title: "Delete this website?", body: "The public page stops working. This cannot be undone.", confirm: "Delete", cancel: "Keep it", danger: true }))) return;
        const { error: e } = await client().from("business_websites").delete().eq("id", s.id).eq("user_id", uid());
        if (e) return void toast(errMsg(e), "bad");
        sites.splice(sites.indexOf(s), 1); if (editing === s) editing = null; paintForm(); paintList(); toast("Website deleted");
      }
    };
    $("#swForm").addEventListener("submit", async ev => {
      ev.preventDefault();
      const name = val("swName").trim(); if (!name) { $("#swName").focus(); return void toast("Enter your business name.", "bad"); }
      const btn = $("#swSave"); btn.disabled = true;
      const row = { business_name: name, description: val("swDesc").trim(), location: val("swLoc").trim(), phone: val("swPhone").trim(), whatsapp: val("swWa").trim(), palette: val("swPal"), template: (editing && editing.template) || "aurora", opening_hours: val("swHours").trim(), status: "published", published_at: new Date().toISOString() };
      try {
        let res;
        if (editing) res = await client().from("business_websites").update(row).eq("id", editing.id).eq("user_id", uid()).select().single();
        else res = await client().from("business_websites").insert({ ...row, user_id: uid(), slug: slugify(name) + "-" + Math.random().toString(36).slice(2, 7) }).select().single();
        if (res.error) throw res.error;
        const i = sites.findIndex(x => x.id === res.data.id); if (i >= 0) sites[i] = res.data; else sites.unshift(res.data);
        editing = res.data; paintForm(); paintList(); toast(i >= 0 ? "Website updated" : "Website published", "good");
      } catch (err) { toast(errMsg(err), "bad"); btn.disabled = false; }
    });
  });

  /* =====================================================
     PICKUP LOCATION (delivery is mandatory on every listing)
     ===================================================== */
  SX.register("delivery", "Pickup & delivery", async function (el) {
    el.innerHTML = skel(3);
    const { data: store } = await client().from("stores").select("location").eq("seller_id", uid()).maybeSingle();
    const products = (await D.products(true)).filter(p => p.status !== "archived");
    const home = (store && store.location) || "";
    const modeOf = () => { const c = {}; products.forEach(p => { const k = (p.location || "").trim(); if (k) c[k] = (c[k] || 0) + 1; }); const top = Object.keys(c).sort((x, y) => c[y] - c[x])[0]; return top || home; };
    let def = modeOf();
    const paint = (openList) => {
      const same = products.filter(p => ((p.location || "").trim() || home) === def).length, diff = products.length - same;
      el.innerHTML =
        '<section class="sx-card sxd-hero"><div class="sx-card__body"><div class="sxd-hero__t"><i><svg viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></svg></i><div><h2>Where do couriers collect your orders?</h2><p>JulaDirect couriers deliver every order for you. Set one pickup place for all your products, and change single products below if they are somewhere else.</p></div></div>' +
        '<label class="sx-field">Default pickup location<input class="sx-input" id="dlDef" maxlength="120" value="' + esc(def) + '" placeholder="e.g. Brusubi Phase 2, near the mosque"></label>' +
        '<div class="sm-actions"><button class="sx-btn sx-btn--primary" type="button" id="dlApply"' + (products.length ? "" : " disabled") + '>Use for all ' + products.length + ' listings</button>' + (home && home !== def ? '<button class="sx-btn" type="button" id="dlStore">Use my store address</button>' : "") + '</div>' +
        '<p class="sx-hint" style="margin:10px 0 0">' + (home ? "Your store address is " + esc(home) + ". " : "") + 'Delivery fees and service areas are confirmed at checkout.</p></div></section>' +
        '<div class="sxd-stats"><div><b>' + same + '</b><span>use your default</span></div><div><b>' + diff + '</b><span>have their own place</span></div><div><b>' + products.length + '</b><span>listings, all with delivery</span></div></div>' +
        (products.length
          ? '<details class="sx-card sxd-list"' + (openList || diff ? " open" : "") + '><summary><b>Pickup place per product</b><small>Only change these if a product is stored somewhere else</small></summary><div class="sx-card__body"><div class="sx-rows">' +
            products.map(p => '<div class="sx-row sm-dl"><div class="sm-dl__p">' + thumb(p.main_image, p.title) + '<div><div class="sx-row__t">' + esc(p.title) + '</div><div class="sx-row__s">' + esc(U.label(p.status)) + '</div></div></div><label class="sx-field sm-dl__loc">Pickup location<input class="sx-input" data-dl-loc="' + esc(p.id) + '" value="' + esc(p.location || "") + '" maxlength="120" placeholder="' + esc(def || "Where the courier collects") + '"></label></div>').join("") +
            "</div></div></details>"
          : empty("No listings yet", "Add a product and delivery will be included automatically.", '<p><a class="sx-btn sx-btn--primary" href="#/add">Add a product</a></p>'));
      hydrate(el);
    };
    paint();
    const save = async (id, patch) => {
      const { error } = await client().from("products").update(patch).eq("id", id).eq("seller_id", uid());
      if (error) throw error;
      const p = products.find(x => x.id === id);
      if (p) Object.assign(p, patch);
      D.invalidate();
    };
    el.onchange = async ev => {
      const t = ev.target;
      if (t.id === "dlDef") { def = t.value.trim(); return; }
      if (!t.hasAttribute("data-dl-loc")) return;
      try { await save(t.getAttribute("data-dl-loc"), { location: t.value.trim() || null }); toast("Pickup location saved", "good"); paint(true); }
      catch (err) { toast(errMsg(err), "bad"); paint(true); }
    };
    el.onclick = async ev => {
      if (ev.target.closest("#dlStore")) { def = home; paint(); return; }
      if (!ev.target.closest("#dlApply")) return;
      def = ($("#dlDef").value || "").trim();
      if (!def) return void toast("Type the pickup location first.", "bad");
      const btn = $("#dlApply"); btn.disabled = true; btn.textContent = "Saving…";
      try {
        const { error } = await client().from("products").update({ location: def }).eq("seller_id", uid()).neq("status", "archived");
        if (error) throw error;
        products.forEach(p => { p.location = def; }); D.invalidate(); toast("Pickup location set for all " + products.length + " listings", "good"); paint();
      } catch (err) { toast(errMsg(err), "bad"); paint(); }
    };
  });

  /* =====================================================
     SETTINGS
     ===================================================== */
  const PREF_KEY = "gambasket_seller_settings";
  const NOTIFS = [["newOrder", "New customer orders"], ["buyerMessage", "Buyer messages"], ["lowStock", "Low stock (5 or fewer left)"], ["productApproved", "Listing approved"], ["productRejected", "Listing rejected"], ["payoutUpdate", "Payout updates"]];
  const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; } };

  const NOTIF_HELP = { newOrder: "Get alerted the moment a customer orders.", buyerMessage: "When a buyer or JulaDirect writes to you.", lowStock: "When a product is almost sold out.", productApproved: "When a listing goes live.", productRejected: "When a listing needs changes.", payoutUpdate: "When a withdrawal moves or is paid." };
  SX.register("settings", "Settings", async function (el) {
    const prefs = readPrefs(), n = prefs.notifications || {}, user = D.user();
    const dark = document.documentElement.classList.contains("dark");
    const st = U.state.store || {};
    const row = (t, d, inner) => '<div class="sxs-row"><div><b>' + t + '</b><small>' + d + '</small></div>' + inner + '</div>';
    const sw = (attr, on) => '<label class="jd-switch sxs-sw"><input type="checkbox" ' + attr + (on ? " checked" : "") + '><span class="jd-switch__track" aria-hidden="true"></span></label>';
    el.innerHTML = '<div class="sxs">' +
      '<section class="sx-card"><div class="sx-card__body"><div class="sxs-me"><span class="sxs-av">' + esc((st.name || user.email || "S").trim().charAt(0).toUpperCase()) + '</span><div><b>' + esc(st.name || "Your store") + '</b><small>' + esc(user.email || "") + '</small></div><a class="sx-btn sx-btn--sm" href="#/store">Edit store</a></div></div></section>' +
      '<section class="sx-card"><div class="sx-card__head"><h2>Notifications</h2><span class="sx-hint" style="margin:0">Saved on this device</span></div><div class="sx-card__body sxs-list">' + NOTIFS.map(x => row(esc(x[1]), esc(NOTIF_HELP[x[0]] || ""), sw('data-pref="' + x[0] + '"', n[x[0]] !== false))).join("") + '</div></section>' +
      '<section class="sx-card"><div class="sx-card__head"><h2>Appearance</h2></div><div class="sx-card__body sxs-list">' + row("Dark mode", "Easier on the eyes at night. Light is the default.", sw('data-jd-theme-switch id="stDark"', dark)) + '</div></section>' +
      (SX.settingsExtra ? SX.settingsExtra() : "") +
      '<section class="sx-card"><div class="sx-card__head"><h2>Help</h2></div><div class="sx-card__body sxs-links"><a href="#/messages?support=sellers" class="sxs-link"><b>Message Seller Support</b><small>Talk to the JulaDirect team</small></a><a href="#/help" class="sxs-link"><b>Seller guide</b><small>Answers to common questions</small></a><button type="button" class="sxs-link" data-sxp-replay><b>Replay the how-to tour</b><small>See the animated walkthrough again</small></button></div></section>' +
      '<section class="sx-card"><div class="sx-card__body"><button class="sx-btn sx-btn--danger" id="stOut" type="button">Sign out</button></div></section></div>';
    el.onchange = ev => {
      const t = ev.target;
      if (t.hasAttribute("data-pref")) { const p = readPrefs(); p.notifications = Object.assign({}, p.notifications, { [t.getAttribute("data-pref")]: t.checked }); try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); toast("Saved", "good"); } catch (e) { toast("Couldn't save on this device", "bad"); } }
    };
    const rp = el.querySelector("[data-sxp-replay]"); if (rp) rp.onclick = () => { try { Object.keys(localStorage).filter(k => k.indexOf("jd-sx-tour-v1:") === 0).forEach(k => localStorage.removeItem(k)); } catch (e) { /* ignore */ } if (SX.tour) SX.tour("welcome", true); };
    if (SX.settingsBind) SX.settingsBind(el);
    $("#stOut").onclick = async () => { try { await auth().signOut(); } catch (e) { /* redirect anyway */ } if (window.JDApp && window.JDApp.isApp()) location.reload(); else location.href = "../login.html"; };
  });

  /* =====================================================
     ADD / EDIT PRODUCT
     ===================================================== */
  const CATS = [["Phones", "Phones & tablets"], ["Electronics", "Electronics & computers"], ["Fashion", "Fashion & clothing"], ["Home", "Home & kitchen"], ["Beauty", "Beauty & personal care"], ["Food", "Food & groceries"], ["Solar", "Solar & energy"], ["Auto", "Vehicles & auto parts"], ["Hardware", "Hardware & tools"], ["Baby", "Baby & kids"], ["Sports", "Sports & fitness"]];
  const CONDS = [["New", "New"], ["Like New", "Like new"], ["Refurbished", "Refurbished"], ["Used - Good", "Used — good"], ["Used - Fair", "Used — fair"]];
  const opts = (list, cur) => list.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>").join("");
  const FEE = 5;

  /* ---- Optional promotion (ads.juladirect.com). Never required, never blocks a listing. ---- */
  const ADS_URL = "https://ads.juladirect.com";
  function adsLink(pid, choice) {
    const q = new URLSearchParams({ product: pid, return_to: location.origin + "/supplier/#/products" });
    if (choice && choice.placement) { q.set("placement", choice.placement); if (choice.duration) q.set("duration", String(choice.duration)); }
    return ADS_URL + "/app/#/new?" + q.toString();
  }
  function mountPromo(host) {
    let st = { placement: "", duration: 0, plans: [] };
    const api = { choice: () => (st.placement ? { placement: st.placement, duration: st.duration } : null) };
    (async () => {
      try {
        const c = client();
        const [pl, pr] = await Promise.all([
          c.from("ads_placements").select("id,name,description,needs_product,allows_external,needs_creative,sort_order").order("sort_order"),
          c.from("ads_placement_prices").select("placement_id,duration_days,price").eq("is_active", true).order("duration_days")
        ]);
        if (pl.error || pr.error || !pl.data || !pr.data) return;
        st.plans = pl.data.filter(x => pr.data.some(r => r.placement_id === x.id && Number(r.price) > 0)).map(x => Object.assign({}, x, { prices: pr.data.filter(r => r.placement_id === x.id && Number(r.price) > 0) }));
        if (!st.plans.length) return;   /* promotions are not priced yet: show nothing rather than a dead option */
        paint();
      } catch (e) { /* ads backend not available: the listing form works exactly as before */ }
    })();
    function total() { const pl = st.plans.find(x => x.id === st.placement); const r = pl && pl.prices.find(x => x.duration_days === st.duration); return r ? Number(r.price) : 0; }
    function paint() {
      const pl = st.plans.find(x => x.id === st.placement);
      host.innerHTML = '<details class="sx-promo"' + (st.placement ? " open" : "") + '><summary><b>Promote this product</b> <span class="sx-hint" style="margin:0">Optional, costs extra</span></summary>' +
        '<p class="sx-hint">Promotion is separate from your listing. Your product is published for free after review either way, and you can promote it later from your product list.</p>' +
        '<label class="sx-promo__opt"><input type="radio" name="apPromoPick" value="" ' + (st.placement ? "" : "checked") + '> Continue without promotion</label>' +
        st.plans.map(x => '<label class="sx-promo__opt"><input type="radio" name="apPromoPick" value="' + esc(x.id) + '" ' + (x.id === st.placement ? "checked" : "") + '> <span><b>' + esc(x.name) + '</b>' + (x.description ? '<small style="display:block">' + esc(x.description) + "</small>" : "") + "</span></label>").join("") +
        (pl ? '<div class="sm-two" style="margin-top:10px"><label class="sx-field"><span>Duration</span><select class="sx-select" id="apPromoDur">' + pl.prices.map(r => '<option value="' + r.duration_days + '"' + (r.duration_days === st.duration ? " selected" : "") + ">" + r.duration_days + " days</option>").join("") + '</select></label><div><span class="sx-hint" style="margin:0">Estimated total</span><div style="font-weight:800;font-size:18px">D ' + Number(total()).toLocaleString() + '</div></div></div>' +
          '<p class="sx-hint">Nothing is charged here. After you submit, you will review the campaign and pay on JulaDirect Ads. Promotion does not guarantee a number of views or sales.</p>' : "") + "</details>";
      host.querySelectorAll("input[name=apPromoPick]").forEach(r => r.addEventListener("change", () => { st.placement = r.value; const pl2 = st.plans.find(x => x.id === st.placement); st.duration = pl2 ? pl2.prices[0].duration_days : 0; paint(); }));
      const d = host.querySelector("#apPromoDur"); if (d) d.addEventListener("change", () => { st.duration = +d.value; paint(); });
    }
    return api;
  }
  function showSubmitted(el, pid, title, img, choice) {
    el.innerHTML = '<section class="sx-card" style="max-width:560px;margin:24px auto"><div class="sx-card__body" style="text-align:center;padding:28px 20px">' +
      (img ? '<img src="' + esc(img) + '" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:12px;margin-bottom:12px">' : "") +
      '<h2 style="margin:0 0 6px">Submitted for review</h2><p class="sx-hint" style="margin:0 0 4px"><b>' + esc(title) + '</b> goes live once our team approves it.</p>' +
      '<p class="sx-hint" style="margin:0 0 18px">' + (choice ? "You picked a promotion option. Continue to set it up on JulaDirect Ads. An ad only starts after the product is approved." : "Want more people to see it? You can promote it now or any time later.") + '</p>' +
      '<div class="sm-actions" style="justify-content:center;flex-wrap:wrap"><a class="sx-btn sx-btn--primary" href="' + esc(adsLink(pid, choice)) + '">Promote product</a>' +
      '<a class="sx-btn" href="../product.html?id=' + esc(pid) + '" target="_blank" rel="noopener">View product</a><a class="sx-btn" href="#/products">Return to products</a></div></div></section>';
  }

  SX.register("add", "Add product", async function (el) {
    const qs0 = new URLSearchParams(location.hash.split("?")[1] || ""), copyId = qs0.get("copy"), id = qs0.get("id") || copyId;
    let p = null;
    if (id) { const { data, error } = await client().from("products").select("*").eq("id", id).eq("seller_id", uid()).maybeSingle(); if (error) throw error; p = data; if (!p) return void (el.innerHTML = empty("Product not found", "It may have been removed.", '<p><a class="sx-btn" href="#/products">Back to products</a></p>')); }
    p = p || {};
    const srcId = p.id;   /* when duplicating, photos come from the original but the new product has no id yet */
    if (copyId && p.id) { p = Object.assign({}, p, { id: undefined, title: String(p.title || "") + " (copy)", status: undefined, created_at: undefined }); setTimeout(() => toast("Copied. Check the details, then submit it as a new listing.", "good"), 400); }
    let photos = [];   /* {url, file?} ; first is the main photo */
    if (srcId) {
      const { data: extra } = await client().from("product_images").select("image_url,sort_order").eq("product_id", srcId).order("sort_order");
      photos = [p.main_image, ...(extra || []).map(x => x.image_url)].filter(Boolean).filter((u, i, a) => a.indexOf(u) === i).map(url => ({ url }));
    }
    const attrBox = document.createElement("div");
    el.innerHTML = '<form class="sx-grid sx-grid--split" id="apForm" novalidate><div class="sm-stack" style="max-width:none">' +
      '<section class="sx-card"><div class="sx-card__head"><h2>' + (p.id ? "Edit product" : "Add a product") + '</h2>' + (p.id ? '<span class="sx-pill">' + esc(U.label(p.status)) + "</span>" : "") + '</div><div class="sx-card__body sm-form">' +
      field("Product name", input("apTitle", p.title, { req: 1, max: 100, ph: "e.g. iPhone 13, 128GB, blue" })) +
      '<div class="sm-two">' + field("Category", '<select class="sx-select" id="apCat">' + opts(CATS, p.attributes && p._cat || p.category_id || "Phones") + "</select>") + field("Condition", '<select class="sx-select" id="apCond">' + opts(CONDS, p.condition || "Used - Good") + "</select>") + "</div>" +
      '<div class="sm-two">' + field("Price (GMD)", input("apPrice", p.price, { type: "number", ph: "0" })) + field("Stock", input("apStock", p.stock == null ? 1 : p.stock, { type: "number", ph: "1" })) + "</div>" +
      field("Description", '<textarea class="sx-textarea" id="apDesc" rows="5" maxlength="2000" placeholder="Condition, what is included, anything a buyer should know">' + esc(p.description || "") + '</textarea><small class="sx-hint">Not comfortable writing? Leave this empty and describe the item by voice in the box below. We will write it for you.</small>') +
      field("Pickup location", input("apLoc", p.location || (U.state.store && U.state.store.location), { max: 120, ph: "e.g. Serrekunda" })) +
      '<p class="sx-note sx-note--info">Delivery is required for every JulaDirect listing and is included automatically.</p></div></section>' +
      '<section id="apVoice"></section><section class="sx-card"><div class="sx-card__body" id="apAttrs"></div></section></div>' +
      '<aside class="sm-stack" style="max-width:none"><section class="sx-card"><div class="sx-card__head"><h2>Photos</h2><span class="sx-hint" style="margin:0">Up to 8 · first is the cover</span></div><div class="sx-card__body"><div class="sm-photos" id="apPhotos"></div><input type="file" id="apFile" accept="image/jpeg,image/png,image/webp,image/gif" multiple class="sx-sr"></div></section>' +
      '<section class="sx-card"><div class="sx-card__body"><dl class="sx-kv" style="grid-template-columns:1fr auto"><dt>Price</dt><dd id="apPv">—</dd><dt>Est. fee (' + FEE + '%)</dt><dd id="apFee">—</dd><dt>You receive</dt><dd id="apNet"><b>—</b></dd></dl><p class="sx-hint">Estimate only. New listings and price changes are reviewed before buyers see them.</p>' +
      '<div id="apPromo"></div>' + '<div class="sm-actions"><button class="sx-btn sx-btn--primary" type="submit" id="apSave">' + (p.id ? "Save changes" : "Submit for review") + '</button>' +
      (p.id ? '<button class="sx-btn sx-btn--danger" type="button" id="apDelete">Delete listing</button>' : "") +
      '<a class="sx-btn" href="#/products">Cancel</a></div></div></section></aside></form>';
    const paintPhotos = () => {
      $("#apPhotos").innerHTML = photos.map((x, i) => '<figure class="sm-ph' + (i === 0 ? " is-main" : "") + '"><span style="background-image:url(&quot;' + esc(x.url) + '&quot;)"></span>' + (i ? '<button type="button" data-ph="main" data-i="' + i + '" title="Make cover">★</button>' : '<em>Cover</em>') + '<button type="button" data-ph="del" data-i="' + i + '" aria-label="Remove photo">×</button></figure>').join("") +
        (photos.length < 8 ? '<label class="sm-ph sm-ph--add" for="apFile"><span>+</span>Add photo</label>' : "");
    };
    paintPhotos();
    const promo = p.id ? null : mountPromo($("#apPromo"));
    $("#apPhotos").onclick = ev => { const b = ev.target.closest("[data-ph]"); if (!b) return; const i = +b.getAttribute("data-i"); if (b.getAttribute("data-ph") === "del") photos.splice(i, 1); else photos.unshift(photos.splice(i, 1)[0]); paintPhotos(); };
    $("#apFile").onchange = ev => {
      for (const f of Array.from(ev.target.files)) {
        if (photos.length >= 8) break;
        if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type) || f.size > 5 * 1024 * 1024) { toast("Use JPG, PNG, WEBP or GIF under 5MB.", "bad"); continue; }
        photos.push({ url: URL.createObjectURL(f), file: f });
      }
      ev.target.value = ""; paintPhotos();
    };
    const attrs = window.GamBasketProductAttributes;
    const paintAttrs = () => { const box = $("#apAttrs"); if (attrs && attrs.render) attrs.render(box, val("apCat"), p.attributes || {}); else box.innerHTML = '<p class="sx-hint">No extra details for this category.</p>'; };
    paintAttrs();
    if (window.SXVoice) window.SXVoice.mount($("#apVoice"), p);
    $("#apCat").addEventListener("change", () => { p.attributes = {}; paintAttrs(); });
    const calc = () => { const v = U.num(val("apPrice")); $("#apPv").textContent = v ? U.money(v) : "—"; $("#apFee").textContent = v ? U.money(v * FEE / 100) : "—"; $("#apNet").innerHTML = "<b>" + (v ? U.money(v - v * FEE / 100) : "—") + "</b>"; };
    $("#apPrice").addEventListener("input", calc); calc();

    if (p.id) {
      $("#apDelete")?.addEventListener("click", async () => {
        if (!window.confirm("Delete this listing? It will disappear from JulaDirect. This cannot be undone.")) return;
        const button = $("#apDelete");
        button.disabled = true;
        button.textContent = "Deleting…";
        try {
          const { error } = await client().rpc("seller_delete_product", { p_product_id: p.id });
          if (error) throw error;
          D.invalidate();
          toast("Product deleted", "good");
          location.hash = "#/products";
        } catch (err) {
          toast(errMsg(err), "bad");
          button.disabled = false;
          button.textContent = "Delete listing";
        }
      });
    }

    $("#apForm").addEventListener("submit", async ev => {
      ev.preventDefault();
      const title = val("apTitle").trim(), price = U.num(val("apPrice")), stock = Math.max(0, Math.floor(U.num(val("apStock")))), desc = val("apDesc").trim(), loc = val("apLoc").trim();
      if (!title) { $("#apTitle").focus(); return void toast("Give your product a name.", "bad"); }
      if (!(price > 0)) { $("#apPrice").focus(); return void toast("Enter a price above zero.", "bad"); }
      if (!desc && !(window.SXVoice && window.SXVoice.hasAudio())) { $("#apDesc").focus(); return void toast("Add a short description, or record a voice description instead.", "bad"); }
      if (!photos.length) return void toast("Add at least one photo.", "bad");
      if (!loc) { $("#apLoc").focus(); return void toast("Add a pickup location.", "bad"); }
      const btn = $("#apSave"), label = btn.textContent; btn.disabled = true; btn.textContent = "Saving…";
      try {
        const urls = [];
        for (const x of photos) urls.push(x.file ? await auth().uploadImage(x.file, "products") : x.url);
        const attributes = attrs && attrs.read ? attrs.read($("#apAttrs")) : (p.attributes || {});
        const row = { title, price, currency: "GMD", category_id: val("apCat"), attributes, description: desc, condition: val("apCond"), stock, location: loc, delivery_available: true, main_image: urls[0] };
        let pid = p.id;
        if (pid) { const { error } = await client().from("products").update(row).eq("id", pid).eq("seller_id", uid()); if (error) throw error; await client().from("product_images").delete().eq("product_id", pid); }
        else { const { data, error } = await client().from("products").insert({ ...row, status: "pending_review", seller_id: uid() }).select("id").single(); if (error) throw error; pid = data.id; }
        if (urls.length > 1) { const { error } = await client().from("product_images").insert(urls.slice(1).map((image_url, i) => ({ product_id: pid, image_url, sort_order: i + 1 }))); if (error) throw new Error("Saved, but the extra photos could not be attached: " + error.message); }
        let vmsg = "";
        if (window.SXVoice) { const vr = await window.SXVoice.save(pid); if (vr.failed.length) vmsg = " But the " + vr.failed.join(" / ") + " voice note could not be sent. Open the product and try again."; }
        D.invalidate();
        if (!p.id) { toast(vmsg ? "Submitted for review." + vmsg : "Submitted for review.", vmsg ? "bad" : "good"); return void showSubmitted(el, pid, title, urls[0], promo && promo.choice()); }
        toast("Product updated" + vmsg, vmsg ? "bad" : "good"); location.hash = "#/products";
      } catch (err) {
        const m = errMsg(err); toast(/seller or supplier|row-level security/i.test(m) ? "Your account isn't enabled to sell yet. Complete seller verification first." : m, "bad");
        btn.disabled = false; btn.textContent = label;
      }
    });
  });

  /* =====================================================
     PAYOUTS (wallet, payout methods, withdrawals)
     ===================================================== */
  document.addEventListener("click", ev => { if (window.__poOpen) window.__poOpen(ev); });
  const NETS = { wave: "Wave", afrimoney: "Afrimoney" };
  SX.register("payouts", "Money & payouts", async function (el) {
    el.innerHTML = skel(3);
    const c = client();
    const [w, m, r, pf] = await Promise.all([c.rpc("seller_get_wallet_summary"), c.from("seller_payout_methods").select("id,network,account_number,beneficiary_name,verification_status,is_primary,created_at").order("created_at", { ascending: false }), c.from("seller_payout_requests").select("id,amount,status,requested_at").order("requested_at", { ascending: false }).limit(20), c.from("seller_wallet_preferences").select("auto_payout_enabled,auto_payout_threshold,payout_method_id").maybeSingle()]);
    for (const x of [w, m, r, pf]) if (x.error) throw new Error(/function|does not exist|schema cache/i.test(x.error.message || "") ? "Payouts need the wallet database update to be applied." : x.error.message);
    const sum = (Array.isArray(w.data) ? w.data[0] : w.data) || {}, methods = m.data || [], reqs = r.data || [], pref = pf.data || {};
    const active = methods.filter(x => x.verification_status === "active");
    const mask = n => "••••" + String(n).slice(-3);
    const tone = { active: "good", pending_verification: "warn", rejected: "bad", disabled: "bad" };
    const canPay = active.length > 0;
    const REQ_TONE = { paid: "good", completed: "good", succeeded: "good", failed: "bad", rejected: "bad", cancelled: "", reversed: "bad", processing: "info", requested: "warn", pending: "warn" };
    const act = active.find(x => x.is_primary) || active[0];
    const mState = act ? { t: (NETS[act.network] || act.network) + " " + mask(act.account_number), d: act.beneficiary_name, tone: "good", pill: "Approved" }
      : methods.length ? { t: "Waiting for approval", d: "A JulaDirect admin is checking your number. Usually under a day.", tone: "warn", pill: "In review" }
      : { t: "No payout method yet", d: "Add the Wave or Afrimoney number you want to be paid on.", tone: "bad", pill: "Needed" };
    const flow = [["Customer pays", "The order is confirmed."], ["Held safely", "Shown as Pending until delivery."], ["Available", "Moves here after delivery."], ["You withdraw", "To Wave or Afrimoney."]];
    el.innerHTML =
      '<section class="sxm-hero"><div class="sxm-hero__main"><span class="sxm-hero__k">Available to withdraw</span><div class="sxm-hero__v">' + U.money(sum.available_balance) + '</div>' +
        '<div class="sxm-hero__act"><button class="sx-btn sxm-btn-w" type="button" data-po="withdraw">' + (canPay ? "Withdraw money" : methods.length ? "Waiting for approval" : "Add payout method") + '</button><button class="sx-btn sxm-btn-g" type="button" data-po="auto">' + (pref.auto_payout_enabled ? "Auto payout: On" : "Auto payout: Off") + '</button></div></div>' +
        '<div class="sxm-hero__chips"><div><span>Pending</span><b>' + U.money(sum.pending_balance) + '</b><small>Released after delivery</small></div><div><span>In transit</span><b>' + U.money(sum.payout_in_transit) + '</b><small>Being paid out</small></div><div><span>Withdrawn</span><b>' + U.money(sum.withdrawn_total) + '</b><small>All time</small></div></div></section>' +
      '<section class="sx-card sxm-method"><div class="sx-card__body"><div class="sxm-method__row"><i class="sxm-method__i sxm-method__i--' + mState.tone + '"><svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg></i><div><b>' + esc(mState.t) + '</b><small>' + esc(mState.d) + '</small></div><span class="sx-pill sx-pill--' + mState.tone + '">' + mState.pill + '</span><button class="sx-btn sx-btn--sm" type="button" data-po="method">' + (methods.length ? "Manage" : "Add") + '</button></div></div></section>' +
      '<ol class="sxm-flow">' + flow.map((f, i) => '<li><span>' + (i + 1) + '</span><div><b>' + f[0] + '</b><small>' + f[1] + '</small></div></li>').join("") + '</ol>' +
      '<div class="sx-grid sx-grid--split sxm-cols"><section class="sx-card"><div class="sx-card__head"><h2>Money in</h2><div class="sx-chips" id="moDays">' + [7, 30, 90].map(d => '<button class="sx-chip" type="button" data-mod="' + d + '" aria-pressed="' + (d === 30) + '">' + d + 'd</button>').join("") + '</div></div><div class="sx-card__body" id="moPeriod"><div class="sx-skel" style="height:190px"></div></div></section>' +
      '<section class="sx-card"><div class="sx-card__head"><h2>Payouts</h2><button class="sx-btn sx-btn--sm" type="button" id="moExport">Export CSV</button></div><div class="sx-card__body">' + (reqs.length ? '<ol class="sxm-tl">' + reqs.map(x => '<li><i class="sxm-tl__d sxm-tl__d--' + (REQ_TONE[x.status] || "") + '"></i><div><b>' + U.money(x.amount) + '</b><small>' + esc(U.dayTime(x.requested_at)) + '</small></div><span class="sx-pill sx-pill--' + (REQ_TONE[x.status] || "info") + '">' + esc(U.label(x.status)) + '</span></li>').join("") + '</ol>' : empty("No payouts yet", "When you withdraw, each payout shows here with its status.")) + '</div></section></div>';
    let moDays = 30;
    const moPaint = async d => {
      const box = $("#moPeriod"); if (!box) return; moDays = d;
      $$("[data-mod]", el).forEach(b => b.setAttribute("aria-pressed", String(+b.getAttribute("data-mod") === d)));
      box.innerHTML = '<div class="sx-skel" style="height:190px"></div>';
      try {
        const [s, ser] = await Promise.all([D.summary(d), D.series(d)]);
        const rev = U.num(s && s.revenue), fee = U.num(s && s.est_fees), max = Math.max(1, ...ser.map(x => x.revenue));
        box.innerHTML = '<div class="sxm-bars" role="img" aria-label="Daily sales for the last ' + d + ' days">' + ser.map(x => '<i style="height:' + Math.max(3, Math.round(x.revenue / max * 100)) + '%" title="' + esc(x.day + ": " + U.money(x.revenue)) + '"></i>').join("") + '</div>' +
          '<dl class="sx-kv sxm-kv" style="grid-template-columns:1fr auto"><dt>Sales</dt><dd class="sx-num">' + U.money(rev) + '</dd><dt>JulaDirect fee (' + esc(U.num(s && s.fee_rate)) + '%)</dt><dd class="sx-num">− ' + U.money(fee) + '</dd><dt><b>You keep (estimate)</b></dt><dd class="sx-num"><b>' + U.money(rev - fee) + '</b></dd></dl><p class="sx-hint" style="margin:8px 0 0">Estimate only. Your wallet above is the source of truth; fees are settled when each order completes.</p>';
      } catch (e) { box.innerHTML = empty("Sales figures aren't available right now", "Your wallet above is still accurate."); }
    };
    $("#moDays").onclick = ev => { const b = ev.target.closest("[data-mod]"); if (b) moPaint(+b.getAttribute("data-mod")); };
    moPaint(30);
    $("#moExport").onclick = () => U.csv("juladirect-payouts", [["Requested", "Amount (GMD)", "Status"]].concat(reqs.map(x => [x.requested_at, x.amount, x.status])));

    const fail = e => toast(/INSUFFICIENT/.test(e.message || "") ? "That is more than your available balance." : errMsg(e), "bad");
    const refresh = () => (SX.reload ? SX.reload() : location.reload());
    const methodsHtml = () => methods.length ? '<div class="sx-rows">' + methods.map(x => '<div class="sx-row" style="grid-template-columns:1fr auto"><div><div class="sx-row__t">' + esc(NETS[x.network] || x.network) + " " + esc(mask(x.account_number)) + '</div><div class="sx-row__s">' + esc(x.beneficiary_name) + '</div></div><span class="sx-pill sx-pill--' + (tone[x.verification_status] || "") + '">' + esc(U.label(x.verification_status)) + "</span></div>").join("") + "</div>" : "";

    function openWithdraw() {
      const body = canPay ? '<form class="sm-wd" id="poReq"><div class="sm-wd__bal"><span>Available to withdraw</span><b>' + U.money(sum.available_balance) + "</b></div>" + field("Amount (GMD)", input("poAmt", "", { type: "number", ph: "0" })) + '<div class="sm-quick"><button type="button" class="sx-chip" data-po-fill="all">All</button><button type="button" class="sx-chip" data-po-fill="half">Half</button></div>' + field("Send to", '<select class="sx-select" id="poMethod">' + active.map(x => '<option value="' + esc(x.id) + '">' + esc(NETS[x.network] || x.network) + " " + esc(mask(x.account_number)) + " · " + esc(x.beneficiary_name) + "</option>").join("") + "</select>") + '<button class="sx-btn sx-btn--primary" id="poGo" type="submit">Request payout</button><p class="sx-hint" style="margin:0">The amount is reserved from your balance right away. Payouts usually arrive within a day.</p></form>'
        : '<div class="sm-wd"><p style="margin:0;color:var(--sx-ink-2)">' + (methods.length ? "Your payout method is waiting for approval. You can withdraw as soon as it is active." : "Add a Wave or Afrimoney number first, then you can withdraw.") + '</p><button class="sx-btn sx-btn--primary" type="button" data-po="method">' + (methods.length ? "View payout methods" : "Add payout method") + "</button></div>";
      U.openDrawer("Withdraw", body, "");
      const f = $("#poReq"); if (!f) return;
      $$("[data-po-fill]", f).forEach(b => b.onclick = () => { const a = U.num(sum.available_balance); $("#poAmt").value = b.getAttribute("data-po-fill") === "all" ? a : Math.floor(a / 2); });
      f.addEventListener("submit", async ev => {
        ev.preventDefault(); const amt = U.num(val("poAmt")); if (!(amt > 0)) return void toast("Enter an amount.", "bad");
        const btn = $("#poGo"); btn.disabled = true; btn.textContent = "Requesting…";
        const { error } = await c.rpc("seller_request_payout", { p_amount: amt, p_payout_method_id: val("poMethod"), p_idempotency_key: "web-" + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)) });
        if (error) { btn.disabled = false; btn.textContent = "Request payout"; return void fail(error); }
        U.closeDrawer(); toast("Payout requested", "good"); refresh();
      });
    }
    function openMethods() {
      U.openDrawer("Payout methods", '<div class="sm-wd">' + methodsHtml() + '<form class="sm-form" id="poAdd"><b>Add a method</b><div class="sm-two">' + field("Network", '<select class="sx-select" id="poNet"><option value="wave">Wave</option><option value="afrimoney">Afrimoney</option></select>') + field("Mobile number", input("poNum", "", { type: "tel", max: 20, ph: "+2207000000" })) + "</div>" + field("Account holder name", input("poName", "", { max: 120 })) + '<button class="sx-btn sx-btn--primary" type="submit" id="poAddGo">Add payout method</button><p class="sx-hint" style="margin:0">New methods are reviewed by JulaDirect before you can withdraw to them.</p></form></div>', "");
      $("#poAdd").addEventListener("submit", async ev => {
        ev.preventDefault(); const btn = $("#poAddGo"); btn.disabled = true;
        const { error } = await c.rpc("seller_add_payout_method", { p_network: val("poNet"), p_account_number: val("poNum"), p_beneficiary_name: val("poName") });
        if (error) { btn.disabled = false; return void toast(/valid|Enter|Unsupported/.test(error.message) ? error.message : errMsg(error), "bad"); }
        U.closeDrawer(); toast("Payout method added. It's awaiting approval.", "good"); refresh();
      });
    }
    function openAuto() {
      U.openDrawer("Automatic payouts", '<div class="sm-form"><label class="sm-switch"><input type="checkbox" id="poAuto"' + (pref.auto_payout_enabled ? " checked" : "") + "><span>Pay out automatically</span></label>" + field("When available balance reaches (GMD)", input("poThr", pref.auto_payout_threshold || "", { type: "number" })) + (canPay ? "" : '<p class="sx-hint" style="margin:0">You need an approved payout method first.</p>') + '<button class="sx-btn sx-btn--primary" id="poPref" type="button">Save</button></div>', "");
      $("#poPref").onclick = async () => {
        const { error } = await c.rpc("seller_update_wallet_preferences", { p_auto_payout_enabled: $("#poAuto").checked, p_auto_payout_threshold: U.num(val("poThr")) || null, p_payout_method_id: (active.find(x => x.is_primary) || active[0] || {}).id || null });
        if (error) return void fail(error); U.closeDrawer(); toast("Automatic payout settings saved", "good");
      };
    }
    el.onclick = ev => { const b = ev.target.closest("[data-po]"); if (b) ({ withdraw: openWithdraw, method: openMethods, auto: openAuto })[b.getAttribute("data-po")](); };
    window.__poOpen = ev => { const b = ev.target.closest("[data-po]"); if (b && b.closest("#sxDrawer")) ({ method: openMethods })[b.getAttribute("data-po")](); };
  });

  /* Earnings now live in Money & payouts (one place for balance, sales and withdrawals). */
  SX.register("earnings", "Money & payouts", async function () { location.replace("#/payouts"); });
  /* =====================================================
     HELP
     ===================================================== */
  const FAQ = [
    ["Getting started", [
      ["How do I start selling?", "Open Add product, add clear photos, set a fair price and honest condition, then press Submit for review. A JulaDirect reviewer checks it, and it goes live once approved. The checklist on Overview shows what is left."],
      ["Can I describe a product in Wolof, Mandinka or Fula?", "Yes. In Add product, find “Describe it in your own language”. Record your voice (or upload audio, or type), choose the language, and submit. A reviewer writes it down and checks it before buyers see it."],
      ["Why was my product rejected?", "Open Products and filter by Rejected. The reason is shown under the product. Fix it with Edit and submit again."]]],
    ["Orders & delivery", [
      ["What do I do when an order arrives?", "Open it from Orders, check the items and press Confirm when you can fulfil it. Pack it and mark it ready. A JulaDirect courier collects it. You can follow every step in the order timeline."],
      ["Who delivers my orders?", "JulaDirect couriers deliver every order. Set where they should collect from in Pickup & delivery."],
      ["A buyer wants to cancel or I'm out of stock. What now?", "Open the order and use Cancel order with a short reason. The buyer is told and your stock is returned. Keep stock accurate in Products so this happens less."]]],
    ["Money & payouts", [
      ["When do I get paid?", "Sale money shows as Pending until the order is delivered, then moves to Available. Withdraw it any time from Money & payouts once you have an approved Wave or Afrimoney number."],
      ["Why can't I withdraw yet?", "You need an approved payout method. Add your number in Money & payouts. A JulaDirect admin approves it once, and the Withdraw button then works."],
      ["What does JulaDirect charge?", "A fee is taken from each completed sale. Money & payouts shows your fee rate and an estimate of what you keep for any period."]]],
    ["Your account & trust", [
      ["How do I look more trustworthy to buyers?", "Complete your store profile with a logo and location, reply to every review and message quickly, and keep your photos honest. Verified sellers get a blue badge."],
      ["How do I contact JulaDirect?", "Use the Seller Support chat in Messages, or email juladirect@gmail.com."]]]
  ];
  SX.register("help", "Seller guide", async function (el) {
    el.innerHTML = '<div class="sxh"><section class="sxh-hero"><h2>How can we help?</h2><label class="sxh-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="sxhQ" placeholder="Search: payout, photos, delivery…" autocomplete="off"></label></section>' +
      '<div id="sxhList">' + FAQ.map(g => '<section class="sxh-grp"><h3>' + esc(g[0]) + '</h3>' + g[1].map(q => '<details class="sxh-q"><summary>' + esc(q[0]) + '</summary><p>' + esc(q[1]) + '</p></details>').join("") + '</section>').join("") + '</div><p class="sxh-none" id="sxhNone" hidden>No answer matches that. Ask Seller Support below.</p>' +
      '<section class="sx-card sxh-cta"><div class="sx-card__body"><div><b>Still stuck?</b><small>Message the JulaDirect Seller Support team. We reply in Messages.</small></div><a class="sx-btn sx-btn--primary" href="#/messages?support=sellers">Message Seller Support</a></div></section></div>';
    const q = $("#sxhQ");
    q.oninput = () => {
      const t = q.value.trim().toLowerCase(); let any = false;
      el.querySelectorAll(".sxh-q").forEach(d => { const hit = !t || d.textContent.toLowerCase().includes(t); d.hidden = !hit; if (hit && t) d.open = true; if (!t) d.open = false; any = any || hit; });
      el.querySelectorAll(".sxh-grp").forEach(g => { g.hidden = ![...g.querySelectorAll(".sxh-q")].some(d => !d.hidden); });
      $("#sxhNone").hidden = any;
    };
  });

  /* unread badge on the rail */
  (async function () { try { const t0 = Date.now(); while (!(D.user && D.user()) && Date.now() - t0 < 15000) await new Promise(r => setTimeout(r, 300)); const r = await auth().getConversations(); const n = (r.items || []).reduce((a, c) => a + (c.unread_count || 0), 0); const a = $('#sxNav a[data-route="messages"]'); if (a && n) a.insertAdjacentHTML("beforeend", '<span class="sx-badge">' + n + "</span>"); } catch (e) { /* badge is optional */ } })();
})();
