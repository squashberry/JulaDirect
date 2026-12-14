/* =========================================================
   Worker application: role choice, guided form, private document upload, and a tracker for the
   applicant's own applications. Backed by submit_worker_application, my_worker_applications,
   respond_to_application_info and withdraw_worker_application (20261119100000_field_workforce_v2.sql).
   Sellers still go through the existing submit_verification_request flow.
   ========================================================= */
(function () {
  "use strict";
  const FW = window.FW, $ = FW.$, $$ = FW.$$, esc = FW.esc;
  const DRAFT_KEY = "jd-apply-draft-v2";
  const AREAS = ["Serrekunda", "Banjul", "Kololi", "Brikama", "Bakau", "Kotu", "Kanifing", "Brufut", "Fajara", "Other"];
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], SHIFTS = [["flexible", "Flexible"], ["morning", "Mornings"], ["afternoon", "Afternoons"], ["evening", "Evenings"], ["night", "Nights"]];
  const LANGS = ["English", "Mandinka", "Wolof", "Fula", "Jola", "Other"];
  const VEHICLES = [["motorcycle", "Motorcycle"], ["bicycle", "Bicycle"], ["car", "Car"], ["van", "Van"], ["other", "Other"]];
  const ROLES = {
    delivery_worker: { name: "Courier", an: "a courier", icon: "truck", blurb: "Deliver orders around your area and get paid per delivery.", steps: ["role", "you", "courier", "docs", "review"], workspace: "delivery/index.html" },
    marketplace_worker: { name: "Operations worker", an: "an operations worker", icon: "inbox", blurb: "Review listings, applications and reports. Get paid per decision.", steps: ["role", "you", "ops", "docs", "review"], workspace: "worker/index.html" },
    seller: { name: "Seller", an: "a seller", icon: "bag", blurb: "Sell products on JulaDirect with your own store.", steps: ["role", "you", "seller", "docs", "review"], workspace: "supplier/index.html" },
    restaurant: { name: "Restaurant", an: "a restaurant partner", icon: "bag", blurb: "List your restaurant, publish your menu and receive delivery or pickup orders.", steps: ["role", "you", "restaurant", "docs", "review"], workspace: "restaurant/index.html" }
  };
  const STEP_TITLE = { role: "What would you like to do?", you: "Your details", courier: "Your vehicle and areas", ops: "Your availability", seller: "About your selling", restaurant: "About your restaurant", docs: "Verify your identity", review: "Check and submit" };
  const STEP_SHORT = { role: "Role", you: "Details", courier: "Vehicle", ops: "Availability", seller: "Selling", restaurant: "Restaurant", docs: "Identity", review: "Review" };
  const STATUS = { pending: ["info", "In review"], needs_info: ["warn", "We need more from you"], approved: ["good", "Approved"], rejected: ["bad", "Not accepted"], withdrawn: ["", "Withdrawn"], suspended: ["bad", "Suspended"] };

  const A = { client: null, user: null, roles: [], apps: [], appsOk: true, step: 0, errors: {}, files: {}, previews: {}, busy: false, done: null };
  let F = { role: "", name: "", phone: "", location: "", ecName: "", ecPhone: "", vehicle: "", plate: "", areas: [], days: [], shift: "flexible", experience: "", hours: "", languages: [], sellerCategory: "Individual seller", bio: "", restaurantName: "", restaurantCuisines: [], restaurantArea: "", restaurantDescription: "", acceptGift: "", phoneOk: false, agree: false };

  const saveDraft = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.assign({}, F, { agree: false }))); } catch (e) { /* storage blocked */ } };
  const loadDraft = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); if (d && typeof d === "object") F = Object.assign(F, d); } catch (e) { /* ignore */ } };
  const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ } };
  const steps = () => (F.role && ROLES[F.role] ? (A.pre ? ROLES[F.role].steps.filter(x => x !== "role") : ROLES[F.role].steps) : ["role"]);
  const stepName = () => steps()[Math.min(A.step, steps().length - 1)];
  const phoneRe = /^\+?[0-9][0-9 ()-]{6,19}$/;
  const clean = n => String(n).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "document";

  /* ---------- validation ---------- */
  function validate(name) {
    const e = {};
    if (name === "role" && !F.role) e.role = "Choose one to continue.";
    if (name === "you") {
      if (F.name.trim().length < 3) e.name = "Enter your full name.";
      if (!phoneRe.test(F.phone.trim())) e.phone = "Enter a valid phone number.";
      if (!F.location) e.location = "Choose your area.";
      if (F.role !== "seller" && F.role !== "restaurant") { if (F.ecName.trim().length < 2) e.ecName = "Who should we call in an emergency?"; if (!phoneRe.test(F.ecPhone.trim())) e.ecPhone = "Enter their phone number."; }
    }
    if (name === "courier") {
      if (!F.vehicle) e.vehicle = "Choose your vehicle.";
      if (!F.areas.length) e.areas = "Choose at least one area you can deliver in.";
      if (!F.phoneOk) e.phoneOk = "Couriers need a smartphone with data.";
    }
    if (name === "ops") {
      const h = Number(F.hours); if (!Number.isFinite(h) || h < 1 || h > 60) e.hours = "Enter between 1 and 60 hours.";
      if (!F.languages.length) e.languages = "Choose at least one language.";
    }
    if (name === "restaurant") {
      if (F.restaurantName.trim().length < 2) e.restaurantName = "Enter your restaurant name.";
      if (!F.restaurantCuisines.length) e.restaurantCuisines = "Choose at least one cuisine or food type.";
      if (!F.restaurantArea) e.restaurantArea = "Choose the restaurant's area.";
      if (!F.acceptGift) e.acceptGift = "Choose yes or no. You can change this later.";
      if (F.restaurantDescription.trim().length > 1000) e.restaurantDescription = "Keep the description under 1,000 characters.";
    }
    if (name === "docs") {
      if (!A.files.id) e.id = "Upload your ID document.";
      if (F.role === "delivery_worker" && !A.files.selfie) e.selfie = "A selfie is required for couriers.";
    }
    if (name === "review" && !F.agree) e.agree = "Please confirm before submitting.";
    return e;
  }

  /* ---------- rendering ---------- */
  const field = (id, label, inner, hint) => '<div class="fw-field"><label for="ap-' + id + '">' + esc(label) + "</label>" + inner + (hint ? "<small>" + esc(hint) + "</small>" : "") + '<div class="fw-err" data-err="' + id + '" role="alert">' + esc(A.errors[id] || "") + "</div></div>";
  const input = (id, label, o) => { o = o || {}; return field(id, label, '<input class="fw-input" id="ap-' + id + '" data-f="' + id + '" type="' + (o.type || "text") + '" value="' + esc(F[id]) + '" ' + (o.inputmode ? 'inputmode="' + o.inputmode + '" ' : "") + (o.autocomplete ? 'autocomplete="' + o.autocomplete + '" ' : "") + (o.max ? 'maxlength="' + o.max + '" ' : "") + (o.min != null ? 'min="' + o.min + '" ' : "") + 'placeholder="' + esc(o.placeholder || "") + '"' + (A.errors[id] ? ' aria-invalid="true"' : "") + ">", o.hint); };
  const select = (id, label, opts, hint) => field(id, label, '<select class="fw-select" id="ap-' + id + '" data-f="' + id + '"' + (A.errors[id] ? ' aria-invalid="true"' : "") + '><option value="">Choose…</option>' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (F[id] === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>").join("") + "</select>", hint);
  const chips = (id, label, opts, hint) => field(id, label, '<div class="fw-chips" role="group" aria-label="' + esc(label) + '">' + opts.map(o => '<button class="fw-chip" type="button" data-multi="' + id + '" data-v="' + esc(o[0]) + '" aria-pressed="' + F[id].includes(o[0]) + '">' + esc(o[1]) + "</button>").join("") + "</div>", hint);
  const drop = (id, label, hint, accept) => {
    const f = A.files[id], p = A.previews[id];
    return '<div class="fw-field"><span>' + esc(label) + '</span><label class="ap-drop ' + (f ? "ap-drop--ok" : "") + '">' + (p ? '<img alt="Preview of ' + esc(label) + '" src="' + esc(p) + '">' : '<span class="ap-drop__ico">' + (f ? FW.icon("check") : FW.icon("upload")) + "</span>") + "<strong>" + (f ? esc(f.name) : "Upload a photo or PDF") + "</strong><em>" + (f ? "Tap to replace" : "Tap to choose a file, or take a photo") + '</em><input type="file" data-file="' + id + '" accept="' + accept + '"></label><small>' + esc(hint) + '</small><div class="fw-err" data-err="' + id + '" role="alert">' + esc(A.errors[id] || "") + "</div></div>";
  };

  const giftQ = () => '<div class="fw-field"><span>Do you want to accept JulaDirect gift card payments from customers?</span><div class="ap-yn" role="radiogroup" aria-label="Accept JulaDirect gift cards">' + [["yes", "Yes, accept gift cards"], ["no", "No, not now"]].map(o => '<button type="button" class="ap-yn__o" role="radio" data-gift="' + o[0] + '" aria-checked="' + (F.acceptGift === o[0]) + '">' + esc(o[1]) + "</button>").join("") + '</div><small><button type="button" class="ap-link" data-act="giftinfo">Click here to see how it works</button></small><div class="fw-err" data-err="acceptGift" role="alert">' + esc(A.errors.acceptGift || "") + "</div></div>";
  function giftInfo() {
    const old = document.getElementById("apGiftPop"); if (old) old.remove();
    const m = document.createElement("div"); m.id = "apGiftPop"; m.className = "ap-pop"; m.innerHTML = '<div class="ap-pop__c" role="dialog" aria-modal="true" aria-labelledby="apGiftT"><h3 id="apGiftT">How gift card payments work</h3><ol><li><b>Customers buy a JulaDirect restaurant gift card</b>, printed or digital, and give it to someone or keep it.</li><li><b>They pay you with it.</b> At your restaurant they show the card and type their passcode on your screen. You enter the bill amount.</li><li><b>You get paid.</b> The amount is added to your restaurant balance and JulaDirect pays it out to your payout number.</li></ol><p class="ap-pop__n">It costs nothing to switch on, and you can turn it off at any time from your Restaurant Studio.</p><div class="ap-pop__f"><a class="fw-btn" href="restaurant-gift-cards.html" target="_blank" rel="noopener">Read more</a><button type="button" class="fw-btn fw-btn--primary" data-act="giftclose">Got it</button></div></div>';
    m.addEventListener("click", e => { if (e.target === m) m.remove(); }); document.body.appendChild(m); const b = m.querySelector("[data-act=giftclose]"); if (b) b.focus();
  }
  function stepBody(name) {
    if (name === "role") return '<div class="ap-roles" role="group" aria-label="Choose a role">' + Object.keys(ROLES).map(k => { const r = ROLES[k], has = A.roles.includes(k), rev = !has && openFor(k); return '<button class="ap-role" type="button" data-role="' + k + '" aria-pressed="' + (F.role === k) + '"' + (has || rev ? " disabled" : "") + ">" + FW.icon(r.icon) + "<b>" + r.name + "</b><span>" + (has ? "You are already " + r.an + "." : rev ? (rev.status === "needs_info" ? "We need more information from you." : "Your application is in review.") : r.blurb) + "</span></button>"; }).join("") + '</div><div class="fw-err" data-err="role" role="alert">' + esc(A.errors.role || "") + "</div>";
    if (name === "you") return '<div class="ap-cols">' + input("name", "Full name", { autocomplete: "name", max: 150, hint: "As it appears on your ID." }) + input("phone", "Phone number", { type: "tel", autocomplete: "tel", inputmode: "tel", max: 20, placeholder: "+220 …" }) + "</div>" + select("location", "Area where you live", AREAS.map(a => [a, a])) +
      (F.role !== "seller" && F.role !== "restaurant" ? '<div class="ap-cols">' + input("ecName", "Emergency contact name", { max: 150 }) + input("ecPhone", "Emergency contact phone", { type: "tel", inputmode: "tel", max: 20 }) + "</div>" : "");
    if (name === "courier") return '<div class="ap-cols">' + select("vehicle", "Vehicle", VEHICLES) + input("plate", "Plate number", { max: 30, hint: "Leave empty for a bicycle." }) + "</div>" + chips("areas", "Areas you can deliver in", AREAS.filter(a => a !== "Other").map(a => [a, a])) + chips("days", "Days you usually work", DAYS.map(d => [d, d])) + select("shift", "Best time of day", SHIFTS) + field("experience", "Delivery experience (optional)", '<textarea class="fw-textarea" id="ap-experience" data-f="experience" maxlength="1000" placeholder="Tell us about any delivery or driving experience.">' + esc(F.experience) + "</textarea>") +
      field("phoneOk", "Smartphone", '<label class="ap-check"><input type="checkbox" data-f="phoneOk"' + (F.phoneOk ? " checked" : "") + '><span>I have a smartphone with mobile data to use the Courier Workspace.</span></label>');
    if (name === "ops") return '<div class="ap-cols">' + input("hours", "Hours you can work per week", { type: "number", inputmode: "numeric", min: 1, max: 2, placeholder: "e.g. 20" }) + select("shift", "Best time of day", SHIFTS) + "</div>" + chips("languages", "Languages you speak", LANGS.map(l => [l, l])) + chips("days", "Days you can work", DAYS.map(d => [d, d])) + field("experience", "Relevant experience (optional)", '<textarea class="fw-textarea" id="ap-experience" data-f="experience" maxlength="1000" placeholder="Customer support, moderation, admin work, anything relevant.">' + esc(F.experience) + "</textarea>");
    if (name === "seller") return select("sellerCategory", "What kind of seller are you?", [["Individual seller", "Individual seller"], ["Small business", "Small business"], ["Shop / retailer", "Shop or retailer"], ["Manufacturer / producer", "Manufacturer or producer"]]) + field("bio", "What will you sell? (optional)", '<textarea class="fw-textarea" id="ap-bio" data-f="bio" maxlength="1000" placeholder="A short description of your products.">' + esc(F.bio) + "</textarea>");
    if (name === "restaurant") return input("restaurantName", "Restaurant name", { max: 80, placeholder: "e.g. Kotu Street Kitchen", hint: "This is the name customers will see." }) + chips("restaurantCuisines", "What kind of food does your restaurant offer?", [["Gambian dishes", "Gambian dishes"], ["Grills and BBQ", "Grills and BBQ"], ["Rice and stews", "Rice and stews"], ["Seafood", "Seafood"], ["Fast food", "Fast food"], ["Burgers and sandwiches", "Burgers and sandwiches"], ["Pizza", "Pizza"], ["Bakery and pastries", "Bakery and pastries"], ["Desserts and ice cream", "Desserts and ice cream"], ["Juices and drinks", "Juices and drinks"], ["Chinese", "Chinese"], ["Lebanese", "Lebanese"]], "Pick everything that applies. Customers use this to find you.") + select("restaurantArea", "Restaurant location / area", AREAS.map(a => [a, a])) + field("restaurantDescription", "Tell us about your restaurant (optional)", '<textarea class="fw-textarea" id="ap-restaurantDescription" data-f="restaurantDescription" maxlength="1000" placeholder="What do you serve, and what makes your kitchen special?">' + esc(F.restaurantDescription) + "</textarea>") + giftQ();
    if (name === "docs") return '<div class="fw-note">Your documents are stored privately. Only the operations team reviewing your application can open them, for a few minutes at a time.</div>' + drop("id", "Identity document", "National ID, passport or driving licence. Clear photo or PDF, up to 5 MB.", "image/jpeg,image/png,image/webp,application/pdf") + (F.role !== "seller" && F.role !== "restaurant" ? drop("selfie", "Selfie" + (F.role === "delivery_worker" ? "" : " (optional)"), "A recent photo of your face in good light, up to 5 MB.", "image/jpeg,image/png,image/webp") : "") + (F.role === "restaurant" ? drop("business", "Restaurant or business document (optional)", "Food business licence, registration or other supporting document. Up to 5 MB.", "image/jpeg,image/png,image/webp,application/pdf") : "");
    const r = ROLES[F.role];
    return '<div class="ap-summary"><dl class="fw-kv"><dt>Applying as</dt><dd><b>' + esc(r.name) + "</b></dd><dt>Name</dt><dd>" + esc(F.name) + "</dd><dt>Phone</dt><dd>" + esc(F.phone) + "</dd><dt>Area</dt><dd>" + esc(F.location) + "</dd>" +
      (F.role === "restaurant" ? "<dt>Restaurant</dt><dd>" + esc(F.restaurantName) + "</dd><dt>Cuisine</dt><dd>" + esc(F.restaurantCuisines.join(", ")) + "</dd><dt>Restaurant area</dt><dd>" + esc(F.restaurantArea) + "</dd><dt>Gift cards</dt><dd>" + (F.acceptGift === "yes" ? "Accepted" : "Not accepted") + "</dd>" : "") + (F.role === "delivery_worker" ? "<dt>Vehicle</dt><dd>" + esc(F.vehicle) + (F.plate ? " · " + esc(F.plate) : "") + "</dd><dt>Delivers in</dt><dd>" + esc(F.areas.join(", ")) + "</dd>" : "") + (F.role === "marketplace_worker" ? "<dt>Hours / week</dt><dd>" + esc(F.hours) + "</dd><dt>Languages</dt><dd>" + esc(F.languages.join(", ")) + "</dd>" : "") +
      "<dt>Documents</dt><dd>" + esc([A.files.id && A.files.id.name, A.files.selfie && A.files.selfie.name, A.files.business && A.files.business.name].filter(Boolean).join(", ")) + "</dd></dl>" +
      field("agree", "Confirmation", '<label class="ap-check"><input type="checkbox" data-f="agree"' + (F.agree ? " checked" : "") + '><span>I confirm that everything above is true and I agree to JulaDirect checking my documents. I understand that false information means my application will be rejected.</span></label>') + "</div>";
  }

  const OPEN = ["pending", "needs_info"];
  const openFor = role => A.apps.find(a => a.worker_type === role && OPEN.includes(a.status));
  function blockedCard(role) {
    const a = openFor(role), r = ROLES[role], need = a.status === "needs_info";
    return '<section class="fw-card ap-block"><div class="ap-block__ico">' + FW.icon(need ? "inbox" : "check") + "</div><h2>" + (need ? "We need a bit more from you" : "Your application is in review") + "</h2><p class=\"fw-muted\">" + (need ? "Your " + esc(r.name.toLowerCase()) + " application is waiting on your reply. Answer the team's question in the application above and it goes straight back into review." : "You already sent a " + esc(r.name.toLowerCase()) + " application" + (a.reference_code ? " (<b>" + esc(a.reference_code) + "</b>)" : "") + ". We'll update its status here, usually within two working days. You can't send another one while it's in review.") + '</p><div class="fw-row" style="flex-wrap:wrap;justify-content:center"><button class="fw-btn fw-btn--primary" type="button" data-act="seeapps">View my application</button>' + (A.pre ? '<button class="fw-btn" type="button" data-act="other">Apply for something else</button>' : "") + "</div></section>";
  }
  function wizard() {
    if (F.role && openFor(F.role)) return blockedCard(F.role);
    const list = steps(), n = list.length, name = stepName(), last = A.step >= n - 1;
    return '<section class="fw-card ap-wizard" id="apWizard"><div class="ap-wizard__head"><ol class="ap-stp" style="--n:' + n + ';--p:' + (n > 1 ? A.step / (n - 1) : 0) + '" aria-label="Progress">' + list.map((x, i) => '<li class="' + (i < A.step ? "is-done" : i === A.step ? "is-now" : "") + '"' + (i === A.step ? ' aria-current="step"' : "") + "><b>" + (i < A.step ? "&#10003;" : i + 1) + "</b><span>" + STEP_SHORT[x] + "</span></li>").join("") + '</ol><div class="ap-title"><span>Step ' + (A.step + 1) + " of " + n + "</span><h2>" + STEP_TITLE[name] + '</h2></div></div><div class="ap-wizard__body">' + stepBody(name) + '</div><div class="ap-wizard__foot">' + (A.step > 0 ? '<button class="fw-btn" type="button" data-act="back">Back</button>' : "<span></span>") + '<button class="fw-btn fw-btn--primary" type="button" data-act="' + (last ? "submit" : "next") + '"' + (A.busy ? " disabled" : "") + ">" + (last ? (A.busy ? "Submitting…" : "Submit application") : "Continue") + "</button></div></section>";
  }

  function appCard(a) {
    const st = STATUS[a.status] || ["", FW.label(a.status)], r = ROLES[a.worker_type] || { name: FW.label(a.worker_type), workspace: "" }, open = ["pending", "needs_info"].includes(a.status);
    return '<article class="fw-card ap-app" data-app="' + esc(a.id) + '"><div class="fw-row fw-row--between" style="flex-wrap:wrap"><div><b style="font-size:17px">' + esc(r.name) + '</b><div class="fw-sub">Reference <span class="fw-num">' + esc(a.reference_code) + "</span> · " + esc(FW.ago(a.created_at)) + '</div></div><span class="fw-pill fw-pill--' + st[0] + '">' + st[1] + "</span></div>" +
      (a.status === "needs_info" ? '<div class="fw-note fw-note--warn"><b>The team asks:</b> ' + esc(a.info_request || "Please send more information.") + '</div><label class="fw-field">Your reply<textarea class="fw-textarea" data-reply maxlength="1500" placeholder="Write your answer here"></textarea></label><label class="ap-drop" style="padding:12px">' + FW.icon("upload") + '<span data-newid-label>Attach a new ID photo (optional)</span><input type="file" data-newid accept="image/jpeg,image/png,image/webp,application/pdf"></label><div class="fw-err" data-reply-err role="alert"></div><button class="fw-btn fw-btn--primary" type="button" data-act="reply" data-id="' + esc(a.id) + '">Send reply</button>' : "") +
      (a.status === "approved" ? '<div class="fw-note fw-note--good">You\'re in. ' + (r.workspace ? '<a href="' + esc(r.workspace) + '"><b>Open your workspace →</b></a>' : "") + "</div>" : "") +
      (a.status === "rejected" ? '<div class="fw-note fw-note--bad">' + esc(a.review_notes || "Your application wasn't accepted this time.") + "</div>" : "") +
      '<ol class="fw-tl">' + (a.events || []).map(e => "<li><b>" + esc(FW.label(e.event)) + "</b>" + (e.note ? " — " + esc(e.note) : "") + "<small>" + esc(FW.dayTime(e.created_at)) + "</small></li>").join("") + "</ol>" +
      (open && a.source !== "verification" ? '<div><button class="fw-btn fw-btn--sm" type="button" data-act="withdraw" data-id="' + esc(a.id) + '">Withdraw application</button></div>' : "") + "</article>";
  }

  function render() {
    const main = $("#apMain");
    if (!A.user) { const next = "worker-apply.html" + (F.role ? "?role=" + encodeURIComponent(F.role) : ""); main.innerHTML = '<div class="ap-split">' + hero() + '<div class="ap-form"><section class="fw-card ap-app"><h2>Sign in to apply</h2><p class="fw-muted">You need a JulaDirect account so we can keep your application and documents safe.</p><div class="fw-row" style="flex-wrap:wrap"><a class="fw-btn fw-btn--primary" href="login.html?redirect=' + encodeURIComponent(next) + '">Sign in</a><a class="fw-btn" href="signup.html?redirect=' + encodeURIComponent(next) + '">Create an account</a></div></section></div></div>'; return; }
    if (A.done) { main.innerHTML = '<div class="ap-split">' + hero() + '<div class="ap-form"><section class="fw-card ap-done"><div class="fw-avatar" style="width:56px;height:56px">' + FW.icon("check").replace("<svg", '<svg style="width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:2.4"') + '</div><h2>Application sent</h2><p class="fw-muted">Keep this reference. We\'ll update your status below, usually within two working days.</p><div class="ap-ref">' + esc(A.done.reference_code) + '</div><button class="fw-btn fw-btn--primary" type="button" data-act="again">View my applications</button></section></div></div>'; return; }
    const hasOpenAll = A.apps.some(a => ["pending", "needs_info"].includes(a.status));
    main.innerHTML = '<div class="ap-split">' + hero() + '<div class="ap-form">' + (A.apps.length ? '<div class="fw-stack"><h2 style="font-size:18px">Your applications</h2>' + A.apps.map(appCard).join("") + "</div>" : "") + (A.appsOk ? "" : '<div class="fw-note fw-note--warn">Application tracking needs a database update to be applied. You can still apply.</div>') +
      '<div class="fw-stack">' + (A.apps.length ? '<h2 style="font-size:18px">Start a new application</h2>' : "") + wizard() + "</div></div></div>";
  }
  const HERO = {
    seller: { brand: "Sell on JulaDirect", title: "Become a Seller on JulaDirect", text: "Open your own store, list products for free and sell to customers across The Gambia. It takes a few minutes. Your ID stays private and you can track your application here.", perks: [["Free to list", "Add as many products as you like. No listing fees."], ["Orders and delivery handled", "Couriers collect and deliver. You track every order."], ["Verified badge", "Pass a quick ID check and earn buyers' trust."]] },
    restaurant: { brand: "List your restaurant", title: "Bring your restaurant to JulaDirect", text: "Publish your menu, receive delivery and pickup orders, and accept JulaDirect gift cards. Apply in a few minutes and track your application here.", perks: [["Menu live in minutes", "Build your menu and set your own prices."], ["Delivery and pickup", "Customers order in the app. You prepare, we deliver."], ["Gift cards welcome", "Get paid for every JulaDirect gift card spent with you."]] }
  };
  const WORK = { brand: "Work with us", title: "Work with JulaDirect", text: "Deliver orders or help run the marketplace. Apply in a few minutes, upload your documents privately and track your application here.", perks: [["Paid per task", "Earnings are tracked in your workspace. Request a payout any time you reach the minimum."], ["Work when you want", "Go online or offline whenever it suits you."], ["Private and safe", "Your ID is only seen by the review team."]] };
  const heroFor = () => (F.role && HERO[F.role]) || (A.pre ? null : { brand: "Work with us", title: "Work with JulaDirect", text: "Become a seller, list your restaurant, deliver orders or help run the marketplace. Apply in a few minutes, upload your documents privately and track your application here.", perks: WORK.perks }) || WORK;
  const hero = () => {
    const h = heroFor(), brand = document.querySelector(".ap-brand span"); if (brand) brand.textContent = h.brand; document.title = h.title + " · JulaDirect";
    const perks = h.perks.concat(HERO[F.role] ? [["Private and safe", "Your ID is only seen by the review team."]] : []);
    const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
    return '<aside class="ap-side"><span class="ap-kick">' + esc(h.brand) + '</span><h1>' + esc(h.title) + "</h1><p>" + esc(h.text) + '</p><ul class="ap-pts">' + perks.map(x => "<li><i>" + tick + "</i><div><b>" + esc(x[0]) + "</b><span>" + esc(x[1]) + "</span></div></li>").join("") + '</ul><p class="ap-help">Need help? Email <a href="mailto:juladirect@gmail.com">juladirect@gmail.com</a></p></aside>';
  };

  /* ---------- actions ---------- */
  async function loadApps() {
    try {
      const workerApps = await FW.rpc("my_worker_applications");
      const { data: requests, error } = await A.client.from("verification_requests")
        .select("id,role_type,business_name,status,submitted_at,review_notes")
        .eq("user_id", A.user.id).order("submitted_at", { ascending: false }).limit(30);
      if (error) throw error;
      const businessApps = (requests || []).filter(r => ["seller", "restaurant"].includes(r.role_type)).map(r => ({
        id: r.id, source: "verification", worker_type: r.role_type, reference_code: (r.role_type === "restaurant" ? "REST-" : "SELLER-") + String(r.id).slice(0, 6).toUpperCase(),
        created_at: r.submitted_at, status: r.status, review_notes: r.review_notes, events: []
      }));
      A.apps = [...(workerApps || []), ...businessApps].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      A.appsOk = true;
    } catch (e) { A.apps = []; A.appsOk = !/database update/i.test(FW.errText(e)); if (A.appsOk) console.warn("[apply] tracker:", e); }
  }
  async function upload(file) {
    const path = A.user.id + "/" + Date.now() + "_" + clean(file.name);
    const { error } = await A.client.storage.from("verification-documents").upload(path, file, { upsert: false, contentType: file.type, cacheControl: "3600" });
    if (error) throw error; return path;
  }
  async function submit() {
    const e = validate("review"); A.errors = e; if (Object.keys(e).length) return render();
    try { await loadApps(); } catch (x) { /* keep going with what we have */ }
    if (openFor(F.role)) { FW.toast("You already have an application in review.", "warn"); return render(); }
    A.busy = true; render(); const uploaded = [];
    try {
      const idPath = await upload(A.files.id); uploaded.push(idPath);
      const selfiePath = A.files.selfie ? await upload(A.files.selfie) : null; if (selfiePath) uploaded.push(selfiePath);
      const businessPath = A.files.business ? await upload(A.files.business) : null; if (businessPath) uploaded.push(businessPath);
      let ref;
      if (F.role === "seller" || F.role === "restaurant") {
        const restaurant = F.role === "restaurant";
        const businessName = restaurant ? F.restaurantName.trim() : F.name.trim();
        const businessCategory = restaurant ? F.restaurantCuisines.join(", ") : F.sellerCategory;
        const notes = restaurant
          ? "Owner: " + F.name.trim() + "; contact: " + F.phone + "; restaurant area: " + F.restaurantArea + "; accepts JulaDirect gift cards: " + (F.acceptGift === "yes" ? "YES" : "no") + "; description: " + F.restaurantDescription.trim()
          : F.bio.trim() || ("Contact: " + F.phone + "; area: " + F.location);
        const { data, error } = await A.client.rpc("submit_verification_request", { p_role_type: F.role, p_business_name: businessName, p_business_category: businessCategory, p_identity_document_url: idPath, p_business_document_url: businessPath, p_additional_document_url: null, p_notes: notes });
        if (error) throw error; ref = { reference_code: data && data.id ? (restaurant ? "REST-" : "SELLER-") + String(data.id).slice(0, 6).toUpperCase() : (restaurant ? "REST" : "SELLER") };
      } else {
        ref = await FW.rpc("submit_worker_application", { p_worker_type: F.role, p_full_name: F.name.trim(), p_phone: F.phone.trim(), p_location: F.location, p_areas: F.role === "delivery_worker" ? F.areas : null, p_vehicle_type: F.role === "delivery_worker" ? F.vehicle : null, p_plate: F.plate || null, p_experience: F.experience.trim() || null, p_identity_path: idPath, p_selfie_path: selfiePath, p_emergency_name: F.ecName.trim(), p_emergency_phone: F.ecPhone.trim(), p_availability: { days: F.days, shift: F.shift }, p_languages: F.role === "marketplace_worker" ? F.languages : null, p_weekly_hours: F.role === "marketplace_worker" ? Number(F.hours) : null });
      }
      clearDraft(); A.done = ref; A.files = {}; A.previews = {}; A.step = 0; F.agree = false; A.busy = false; render(); window.scrollTo({ top: 0 });
    } catch (er) {
      A.busy = false; if (uploaded.length) A.client.storage.from("verification-documents").remove(uploaded).catch(() => {});
      FW.toast(FW.errText(er), "bad"); render();
    }
  }
  function pickFile(input) {
    const id = input.getAttribute("data-file"), f = input.files && input.files[0]; if (!f) return;
    const okType = id === "selfie" ? /^image\/(jpeg|png|webp)$/.test(f.type) : /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type);
    if (!okType) { A.errors[id] = "Use a JPG, PNG or WebP photo" + (id === "id" ? " or a PDF." : "."); return render(); }
    if (f.size > 5 * 1024 * 1024) { A.errors[id] = "That file is over 5 MB."; return render(); }
    if (A.previews[id]) URL.revokeObjectURL(A.previews[id]);
    A.files[id] = f; A.previews[id] = f.type.startsWith("image/") ? URL.createObjectURL(f) : ""; delete A.errors[id]; render();
  }

  document.addEventListener("click", async e => {
    const t = e.target.closest("[data-act],[data-role],[data-multi],[data-gift],#apTheme"); if (!t) return;
    if (t.hasAttribute("data-gift")) { F.acceptGift = t.getAttribute("data-gift"); delete A.errors.acceptGift; saveDraft(); document.querySelectorAll("[data-gift]").forEach(b => b.setAttribute("aria-checked", String(b === t))); const ge = document.querySelector('[data-err="acceptGift"]'); if (ge) ge.textContent = ""; return; }
    if (t.id === "apTheme") return FW.theme.toggle();
    if (t.hasAttribute("data-role")) { F.role = t.getAttribute("data-role"); delete A.errors.role; saveDraft(); return render(); }
    if (t.hasAttribute("data-multi")) { const k = t.getAttribute("data-multi"), v = t.getAttribute("data-v"), i = F[k].indexOf(v); if (i < 0) F[k].push(v); else F[k].splice(i, 1); t.setAttribute("aria-pressed", String(i < 0)); delete A.errors[k]; const er = $('[data-err="' + k + '"]'); if (er) er.textContent = ""; return saveDraft(); }
    const act = t.getAttribute("data-act");
    if (act === "seeapps") { const c = document.querySelector(".ap-app"); return c ? c.scrollIntoView({ behavior: "smooth", block: "center" }) : window.scrollTo({ top: 0, behavior: "smooth" }); }
    if (act === "other") { F.role = ""; A.pre = false; A.step = 0; saveDraft(); history.replaceState(null, "", "worker-apply.html"); return render(); }
    if (act === "giftinfo") return giftInfo();
    if (act === "giftclose") { const pop = document.getElementById("apGiftPop"); if (pop) pop.remove(); return; }
    if (act === "next") { const er = validate(stepName()); A.errors = er; if (!Object.keys(er).length) { A.step++; } render(); return window.scrollTo({ top: $("#apWizard") ? $("#apWizard").offsetTop - 80 : 0 }); }
    if (act === "back") { A.step = Math.max(0, A.step - 1); A.errors = {}; return render(); }
    if (act === "submit") { const er = validate("docs"); if (Object.keys(er).length) { A.errors = er; A.step = steps().indexOf("docs"); return render(); } return submit(); }
    if (act === "again") { A.done = null; await loadApps(); return render(); }
    if (act === "withdraw") { const ok = await FW.ask({ title: "Withdraw this application?", body: "You can apply again later.", confirm: "Withdraw", danger: true }); if (!ok) return; try { await FW.rpc("withdraw_worker_application", { p_application_id: t.getAttribute("data-id") }); FW.toast("Application withdrawn"); await loadApps(); render(); } catch (er) { FW.toast(FW.errText(er), "bad"); } return; }
    if (act === "reply") {
      const card = t.closest("[data-app]"), text = $("[data-reply]", card).value.trim(), err = $("[data-reply-err]", card), f = $("[data-newid]", card).files[0];
      if (text.length < 2) { err.textContent = "Write a short reply first."; return; }
      if (f && (f.size > 5 * 1024 * 1024 || !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type))) { err.textContent = "Use a JPG, PNG, WebP or PDF under 5 MB."; return; }
      t.disabled = true; let path = null;
      try { if (f) path = await upload(f); await FW.rpc("respond_to_application_info", { p_application_id: t.getAttribute("data-id"), p_response: text, p_new_identity_path: path }); FW.toast("Reply sent", "good"); await loadApps(); render(); }
      catch (er) { err.textContent = FW.errText(er); t.disabled = false; }
    }
  });
  document.addEventListener("input", e => {
    const k = e.target.getAttribute && e.target.getAttribute("data-f"); if (!k) return;
    F[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; delete A.errors[k]; e.target.removeAttribute("aria-invalid");
    const er = $('[data-err="' + k + '"]'); if (er) er.textContent = ""; if (k !== "agree") saveDraft();
  });
  document.addEventListener("change", e => { if (e.target.matches && e.target.matches("[data-file]")) pickFile(e.target); else if (e.target.matches && e.target.matches("[data-newid]")) { const l = $("[data-newid-label]", e.target.closest("label")); if (l && e.target.files[0]) l.textContent = e.target.files[0].name; } });

  /* ---------- boot ---------- */
  (async function () {
    FW.hydrateIcons(document); loadDraft();
    const requestedRole = new URLSearchParams(location.search).get("role");
    if (requestedRole && ROLES[requestedRole]) { F.role = requestedRole; A.pre = true; A.step = 0; }
    try {
      await window.GamBasketAuth.ready(); A.client = window.GamBasketAuth.getClient(); A.user = await window.GamBasketAuth.getUser();
      FW.state.client = A.client; FW.state.user = A.user;
      if (A.user) {
        const [prof, roles] = await Promise.all([A.client.from("profiles").select("first_name,last_name,phone").eq("id", A.user.id).maybeSingle(), A.client.from("user_roles").select("role_id").eq("user_id", A.user.id).eq("is_active", true)]);
        A.roles = (roles.data || []).map(r => r.role_id);
        const p = prof.data || {}; if (!F.name) F.name = [p.first_name, p.last_name].filter(Boolean).join(" "); if (!F.phone && p.phone) F.phone = p.phone;
        if (F.role && A.roles.includes(F.role)) { F.role = ""; A.pre = false; A.step = 0; }
        await loadApps();
      }
    } catch (e) { console.error("[apply] boot:", e); FW.toast(FW.errText(e), "bad"); }
    render();
  })();
})();
