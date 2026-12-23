/* =========================================================
   JulaDirect Courier: a map-first delivery app.
   Routes: #/home, #/jobs, #/run, #/earnings, #/history, #/profile.
   Data: courier_* RPCs (20261119100000_field_workforce_v2.sql), claim_delivery_job, update_delivery_job_status,
   the juladirect-delivery-proof edge function. Maps: js/jd-map.js (offline SVG map, road-snapped routes, ETA).
   ========================================================= */
(function () {
  "use strict";
  const FW = window.FW, $ = FW.$, $$ = FW.$$, esc = FW.esc, money = FW.money, num = FW.num, M = window.JDMap;

  const S = { dash: null, board: { online: false, jobs: [] }, active: null, me: null, speed: 0, sort: "area", sel: null, hidden: new Set(), watch: null, lastPing: 0, boardKey: "", timer: null,
    hist: [], histDone: false, router: null, checks: {}, map: null, arrived: {}, wake: null, install: null, sound: true, eta: null, compass: null, gpsHead: null, mapMode: "heading" };
  try { S.sound = localStorage.getItem("jd-cw-sound") !== "0"; S.mapMode = localStorage.getItem("jd-cw-mapmode") === "north" ? "north" : "heading"; } catch (e) { /* storage blocked */ }
  const STAGES = [["assigned", "Claimed"], ["picked_up", "Picked up"], ["out_for_delivery", "On the way"], ["delivered", "Delivered"]];
  const NEXT = { assigned: ["picked_up", "Slide to confirm pickup"], picked_up: ["out_for_delivery", "Slide to start delivery"], out_for_delivery: ["delivered", "Slide to confirm delivery"] };
  const KINDS = [["customer_unreachable", "Customer isn't answering"], ["wrong_address", "Address is wrong or can't be found"], ["seller_not_ready", "Seller isn't ready"], ["item_problem", "Problem with the item"], ["vehicle_problem", "My vehicle broke down"], ["safety", "I don't feel safe"], ["other", "Something else"]];
  const isOnline = () => !!(S.dash && ["available", "delivering"].includes(S.dash.profile.status));
  const digits = p => String(p || "").replace(/[^\d]/g, "");
  const checkOk = d => { if (d && (d.success === false || d.error)) throw new Error(d.error || "That didn't work. Please try again."); return d; };
  const ARRIVE_KM = 0.15;

  /* ---------- data ---------- */
  async function loadDash() { S.dash = await FW.rpc("courier_dashboard"); chrome(); return S.dash; }
  async function loadBoard() { S.board = await FW.rpc("courier_job_board"); return S.board; }
  async function loadActive() { S.active = await FW.rpc("courier_active_job"); chrome(); return S.active; }

  function chrome() {
    const d = S.dash; if (!d) return;
    const on = isOnline(), run = !!d.active_request_id || !!S.active, txt = d.profile.status === "delivering" ? "On a run" : on ? "Online" : "Offline";
    $("#cwState").textContent = txt;
    $("#cwTopState").className = "fw-pill " + (on ? "fw-pill--good" : "");
    $("#cwTopState").innerHTML = '<i class="fw-dot' + (on ? " fw-dot--on" : "") + '"></i> ' + txt;
    ["cwRunDot", "cwRunDotM"].forEach(id => { $("#" + id).hidden = !run; });
    const n = S.board.jobs.length;
    ["cwJobsBadge", "cwJobsBadgeM"].forEach(id => { const b = $("#" + id); b.hidden = !(on && n && !run); b.textContent = n; });
  }

  /* ---------- heading: GPS course while moving, phone compass when slow or stopped ---------- */
  const angDiff = (a, b) => ((a - b + 540) % 360) - 180;
  const smooth = (prev, next, f) => prev == null ? next : (prev + angDiff(next, prev) * f + 360) % 360;
  function bestHeading() {
    if (S.speed > 6 && S.gpsHead != null) return S.gpsHead;     /* moving: the direction of travel is the truth */
    if (S.compass != null) return S.compass;                    /* slow or stopped: where the phone points */
    return S.gpsHead != null ? S.gpsHead : (S.me && S.me.heading) || 0;
  }
  let compassOn = false;
  function onOrient(e) {
    let h = null;
    if (Number.isFinite(e.webkitCompassHeading)) h = e.webkitCompassHeading;              /* iOS: already degrees from north */
    else if (e.absolute && Number.isFinite(e.alpha)) h = (360 - e.alpha) % 360;           /* Android: absolute orientation */
    if (h == null) return;
    const a = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    S.compass = smooth(S.compass, (h + a + 360) % 360, 0.25);
    if (S.me && Date.now() - (S.lastHeadDraw || 0) > 120 && S.speed <= 6) { S.lastHeadDraw = Date.now(); live(); }
  }
  async function startCompass() {
    if (compassOn || !window.DeviceOrientationEvent) return compassOn;
    try { if (typeof DeviceOrientationEvent.requestPermission === "function") { const r = await DeviceOrientationEvent.requestPermission(); if (r !== "granted") return false; } } catch (e) { return false; }
    compassOn = true;
    window.addEventListener("deviceorientationabsolute", onOrient, true); window.addEventListener("deviceorientation", onOrient, true);
    return true;
  }
  function courierPoint() { return S.me ? { lat: S.me.lat, lng: S.me.lng, heading: bestHeading(), acc: S.me.acc } : null; }

  /* ---------- location, speed, keep-awake ---------- */
  function startWatch() {
    if (S.watch != null || !navigator.geolocation) return;
    S.watch = navigator.geolocation.watchPosition(p => {
      const c = p.coords, prev = S.me;
      const now = { lat: c.latitude, lng: c.longitude }, course = Number.isFinite(c.heading) ? c.heading : (prev && M.km(prev, now) > 0.01 ? M.bearing(prev, now) : null);
      if (course != null) S.gpsHead = smooth(S.gpsHead, course, 0.5);
      S.me = { lat: c.latitude, lng: c.longitude, heading: S.gpsHead, acc: c.accuracy };
      const kmh = Number.isFinite(c.speed) ? c.speed * 3.6 : 0; if (kmh > 3) S.speed = S.speed ? S.speed * 0.7 + kmh * 0.3 : kmh;
      const every = S.active ? 8000 : 30000;
      if (Date.now() - S.lastPing > every) { S.lastPing = Date.now(); FW.rpc("courier_ping", { p_lat: S.me.lat, p_lng: S.me.lng }).catch(() => {}); }
      live();
    }, () => { S.locDenied = true; live(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function stopWatch() { if (S.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(S.watch); S.watch = null; }
  function oneShot() {
    return new Promise(res => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p => { S.me = { lat: p.coords.latitude, lng: p.coords.longitude, heading: 0 }; S.locDenied = false; res(S.me); }, () => { S.locDenied = true; res(null); }, { timeout: 10000, maximumAge: 30000 }); });
  }
  async function keepAwake(on) {
    try {
      if (on && "wakeLock" in navigator && !S.wake) { S.wake = await navigator.wakeLock.request("screen"); S.wake.addEventListener("release", () => { S.wake = null; }); }
      else if (!on && S.wake) { await S.wake.release(); S.wake = null; }
    } catch (e) { /* not allowed right now */ }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.active) keepAwake(true); });
  function beep() {
    if (!S.sound) return;
    try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const ctx = S.ac || (S.ac = new C()), t = ctx.currentTime;
      [[880, 0], [1175, .16]].forEach(([f, d]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o.type = "sine"; g.gain.setValueAtTime(.0001, t + d); g.gain.exponentialRampToValueAtTime(.25, t + d + .02); g.gain.exponentialRampToValueAtTime(.0001, t + d + .22); o.connect(g); g.connect(ctx.destination); o.start(t + d); o.stop(t + d + .25); });
    } catch (e) { /* audio blocked */ }
  }
  const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* unsupported */ } };

  async function setOnline(on) {
    try {
      const pos = on ? await oneShot() : null;
      await FW.rpc("courier_set_availability", { p_online: on, p_lat: pos ? pos.lat : null, p_lng: pos ? pos.lng : null });
      if (on) { startWatch(); beep(); FW.toast(pos ? "You're online. Jobs near you will show up." : "You're online. Turn on location to see distances.", "good"); } else { stopWatch(); FW.toast("You're offline. Nice work today."); }
      await Promise.all([loadDash(), on ? loadBoard() : Promise.resolve(S.board = { online: false, jobs: [] })]);
      chrome(); S.router.reload();
    } catch (e) { FW.toast(FW.errText(e), "bad"); S.router.reload(); }
  }

  /* ---------- places and trips (map + ETA) ---------- */
  const pickupOf = o => M.resolve(o.pickup_lat, o.pickup_lng, M.areaOf(o.pickup_location) || M.areaOf(o.seller && o.seller.store));
  const dropOf = o => M.resolve(o.dropoff_lat, o.dropoff_lng, o.delivery_area || M.areaOf(o.delivery_destination));
  const speed = () => S.speed > 6 ? Math.min(45, S.speed) : 22;
  function trip(o) {
    const P = pickupOf(o), D = dropOf(o); if (!P || !D) return { P, D, km: null, min: null };
    const r = M.route(P, D); return { P, D, km: r.km, min: M.eta(r.km, { speed: speed(), buffer: 3 }), pts: r.pts };
  }
  const km = M.fmtKm, mins = M.fmtEta;

  /* ---------- shell: map + floating panel ---------- */
  const skel = n => '<div class="fw-stack">' + Array.from({ length: n }, () => '<div class="fw-skel" style="height:96px"></div>').join("") + "</div>";
  const stat = (l, v, m) => '<section class="fw-card fw-kpi"><div class="fw-kpi__l">' + l + '</div><div class="fw-kpi__v fw-num">' + esc(v) + '</div><div class="fw-kpi__m">' + m + "</div></section>";
  function shell(el, o) {
    if (S.map) { S.map.destroy(); S.map = null; }
    $$(".fw-view").forEach(v => { if (v !== el && v.querySelector(".cwm")) v.innerHTML = ""; });   /* one map view at a time: ids must be unique */
    el.innerHTML = '<div class="cwm' + (o.cls ? " " + o.cls : "") + '"><div class="cwm__map" id="cwMap"></div>' + (o.top || "") +
      '<section class="cwm__panel" id="cwPanel" aria-label="' + esc(o.label || "Details") + '"><button class="cwm__grab" type="button" data-act="panel" aria-label="Show or hide details"><i></i></button><div class="cwm__body" id="cwBody">' + o.body + "</div></section></div>";
    S.map = M.create($("#cwMap"), { label: o.mapLabel || "Map of your delivery area", onPin: o.onPin, insets: mapInsets, compass: !!o.compass, mode: o.compass ? S.mapMode : "north", onMode: (m, user) => { S.mapMode = m; if (user) { try { localStorage.setItem("jd-cw-mapmode", m); } catch (e) { /* storage blocked */ } startCompass(); } } });
    return S.map;
  }
  /* Keep pins clear of the floating panel (phones) and the status card. */
  function mapInsets() {
    const host = $("#cwMap"), panel = $("#cwPanel"), top = $(".cwm__top"); if (!host) return null;
    const h = host.getBoundingClientRect(), out = { top: top ? top.getBoundingClientRect().bottom - h.top + 8 : 12, bottom: 0, left: 0, right: 0 };
    if (panel && matchMedia("(max-width: 900px)").matches) out.bottom = Math.max(0, h.bottom - panel.getBoundingClientRect().top + 6);
    return out;
  }
  function navUrl(p, text) {
    const dest = p && !p.approx ? p.lat + "," + p.lng : text || "";
    return dest ? "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(dest) : "";
  }
  const linkBtn = (href, icon, text, cls) => href ? '<a class="fw-btn ' + (cls || "") + '" href="' + esc(href) + '" target="_blank" rel="noopener">' + FW.icon(icon) + esc(text) + "</a>" : "";
  const telBtn = (phone, text) => digits(phone) ? '<a class="fw-btn" href="tel:' + (String(phone).trim().startsWith("+") ? "+" : "") + digits(phone) + '">' + FW.icon("phone") + esc(text) + "</a>" : "";
  const waBtn = (phone, text) => digits(phone).length >= 7 ? '<a class="fw-btn" href="https://wa.me/' + digits(phone) + '" target="_blank" rel="noopener">' + esc(text) + "</a>" : "";
  function installCard() {
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return "";
    if (S.install) return '<section class="fw-card cw-install"><div><b>Install JulaDirect Courier</b><small>Opens full screen like an app and keeps you signed in.</small></div><button class="fw-btn fw-btn--primary fw-btn--sm" type="button" data-act="install">Install</button></section>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return '<section class="fw-card cw-install"><div><b>Add to your home screen</b><small>Tap Share, then "Add to Home Screen" to use this like an app.</small></div></section>';
    return "";
  }
  const note = (tone, html) => '<div class="fw-note' + (tone ? " fw-note--" + tone : "") + '">' + html + "</div>";

  /* ---------- jobs: cards ---------- */
  function jobMetrics(j) {
    const t = trip(j), toPickup = S.me && t.P ? M.km(S.me, t.P) * 1.3 : null;
    const perKm = t.km && num(j.fee) ? num(j.fee) / Math.max(1, t.km) : null;
    return { t, toPickup, perKm, total: t.min != null ? t.min + (toPickup != null ? M.eta(toPickup, { speed: speed() }) : 0) : null };
  }
  function jobCard(j, full) {
    const m = jobMetrics(j), sel = S.sel === j.id, cod = /cash/.test(j.payment_method || "");
    return '<article class="cw-job' + (sel ? " is-sel" : "") + '" data-act="pick" data-id="' + esc(j.id) + '" tabindex="0"><div class="cw-job__top"><div><div class="cw-meta">' + (j.in_my_area ? '<span class="fw-pill fw-pill--good">In your area</span>' : '<span class="fw-pill">' + esc(j.delivery_area || "Other area") + "</span>") + (cod ? '<span class="fw-pill fw-pill--warn">Cash</span>' : "") + "</div>" +
      '<h3>' + esc(j.order_number) + '</h3></div><div class="cw-fee fw-num">' + esc(money(j.fee)) + "</div></div>" +
      '<div class="cw-route"><div><small>Pickup' + (m.toPickup != null ? " · " + esc(km(m.toPickup)) + " from you" : "") + "</small>" + esc(j.pickup_location || "Seller location") + "</div><div><small>Drop-off" + (m.t.km != null ? " · " + esc(km(m.t.km)) + " trip" : "") + "</small>" + esc(j.delivery_destination || j.delivery_area || "Customer address") + "</div></div>" +
      '<div class="cw-meta">' + (m.total != null ? '<span class="fw-pill fw-pill--accent">~' + esc(mins(m.total)) + " total</span>" : "") + (m.perKm ? '<span class="fw-pill">' + esc(money(Math.round(m.perKm))) + "/km</span>" : "") + '<span class="fw-pill">' + j.items + " item" + (j.items === 1 ? "" : "s") + '</span><span class="fw-pill">Waiting ' + esc(FW.mins(j.waiting_minutes)) + "</span></div>" +
      (full ? '<div class="cw-actions"><button class="fw-btn fw-btn--primary fw-btn--lg" type="button" data-act="claim" data-id="' + esc(j.id) + '">Claim this run · ' + esc(money(j.fee)) + '</button><button class="fw-btn" type="button" data-act="hide" data-id="' + esc(j.id) + '">Not for me</button></div>' : "") + "</article>";
  }
  function sorted(jobs) {
    const arr = jobs.filter(j => !S.hidden.has(j.id));
    const dist = j => { const t = pickupOf(j); return S.me && t ? M.km(S.me, t) : 1e9; };
    if (S.sort === "pay") arr.sort((a, b) => num(b.fee) - num(a.fee));
    else if (S.sort === "near") arr.sort((a, b) => dist(a) - dist(b));
    else if (S.sort === "old") arr.sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
    else arr.sort((a, b) => (b.in_my_area - a.in_my_area) || (num(b.fee) - num(a.fee)));
    return arr;
  }
  function jobPins(jobs) {
    return jobs.map(j => { const P = pickupOf(j); return P ? { id: j.id, kind: "job", lat: P.lat, lng: P.lng, fee: money(j.fee), selected: S.sel === j.id } : null; }).filter(Boolean);
  }
  function drawJobs(jobs, focus) {
    if (!S.map) return;
    const pins = jobPins(jobs), sel = jobs.find(j => j.id === S.sel);
    let route = null, extra = [];
    if (sel) {
      const t = trip(sel); route = t.pts || null;
      if (t.D) extra.push({ id: "d", kind: "drop", lat: t.D.lat, lng: t.D.lng, label: "Drop-off" + (t.D.approx ? " (area)" : ""), approx: t.D.approx });
    }
    S.map.set({ pins: pins.concat(extra), route, zones: sel && dropOf(sel) && dropOf(sel).approx ? [{ lat: dropOf(sel).lat, lng: dropOf(sel).lng, r: .8 }] : [], courier: courierPoint(), fit: "all" });
    if (focus) S.map.recenter();
  }

  /* ---------- HOME ---------- */
  async function viewHome(el) {
    el.innerHTML = skel(2);
    const d = await loadDash();
    await Promise.all([isOnline() ? loadBoard() : Promise.resolve(), loadActive()]);
    chrome();
    const on = isOnline(), a = S.active, since = d.profile.online_since, jobs = sorted(S.board.jobs);
    const stateTxt = d.profile.status === "delivering" ? "You're on a run" : on ? "You're online" : "You're offline";
    const top = '<div class="cwm__top"><div class="cw-status' + (on ? " is-on" : "") + '"><div><b>' + stateTxt + '</b><small>' + (on ? "On shift <span id=\"cwTimer\">" + esc(since ? FW.mins((Date.now() - +new Date(since)) / 60000) : "0 min") + "</span>" : "Go online to get requests") + '</small></div><button class="fw-switch" id="cwSwitch" type="button" role="switch" aria-checked="' + on + '" aria-label="Online status"' + (!d.profile.verified || d.profile.status === "delivering" ? " disabled" : "") + "></button></div></div>";
    let body = "";
    if (!d.profile.verified) body += note("warn", "<b>Your courier account is waiting for verification.</b> You can go online as soon as the operations team confirms your documents.");
    if (a) {
      const t = trip(a);
      body += '<a class="cw-runcard" href="#/run"><span class="fw-pill fw-pill--accent">Current run</span><b>' + esc(a.order_number) + " · " + esc(FW.label(a.status)) + "</b><small>" + (t.km != null ? esc(km(t.km)) + " trip · ~" + esc(mins(t.min)) : esc(a.delivery_destination || a.delivery_area || "")) + '</small><span class="cw-runcard__go">Open ' + FW.icon("arrow") + "</span></a>";
    } else if (on) {
      body += '<div class="cw-sec"><b>' + (jobs.length ? jobs.length + " request" + (jobs.length === 1 ? "" : "s") + " near you" : "Waiting for requests") + '</b>' + (jobs.length > 3 ? '<a href="#/jobs">See all</a>' : "") + "</div>" +
        (jobs.length ? '<div class="fw-stack">' + jobs.slice(0, 3).map(j => jobCard(j, false)).join("") + (jobs.length ? '<a class="fw-btn fw-btn--block" href="#/jobs">Open job map</a>' : "") + "</div>" : '<div class="cw-wait"><i></i><p>New jobs appear here the moment a seller marks an order ready. Keep this screen open.</p></div>');
    } else {
      body += '<div class="cw-offline-card"><h2>Ready to earn?</h2><p>Go online and delivery requests near you appear on the map.</p><button class="fw-btn fw-btn--primary fw-btn--lg fw-btn--block" type="button" data-act="online"' + (!d.profile.verified ? " disabled" : "") + ">Go online</button></div>";
    }
    body += '<div class="fw-grid fw-grid--kpi cw-kpis">' + stat("Today", money(d.today.earned), d.today.deliveries + (d.today.deliveries === 1 ? " delivery" : " deliveries")) + stat("This week", money(d.week.earned), d.week.deliveries + " deliveries") + "</div>" +
      (d.open_issues ? note("warn", "You have " + d.open_issues + " open problem report" + (d.open_issues === 1 ? "" : "s") + ". Operations will reply in Messages.") : "") + installCard();
    shell(el, { top, body, label: "Your status", cls: "cwm--home" });
    if (S.map) {
      if (a) { const t = trip(a), tgt = a.status === "assigned" ? t.P : t.D; S.map.set({ pins: [t.P && { id: "p", kind: "store", lat: t.P.lat, lng: t.P.lng, label: a.seller.store || "Pickup" }, t.D && { id: "d", kind: "drop", lat: t.D.lat, lng: t.D.lng, label: "Drop-off", approx: t.D.approx }].filter(Boolean), route: t.pts || null, courier: courierPoint(), fit: "all" }); }
      else drawJobs(on ? jobs : [], true);
    }
    clearInterval(S.timer);
    if (on && since && $("#cwTimer")) S.timer = setInterval(() => { const t = $("#cwTimer"); if (t) t.textContent = FW.mins((Date.now() - +new Date(since)) / 60000); }, 30000);
    if (on && !S.me && !S.locDenied) oneShot().then(p => { if (p) { startWatch(); live(); } });
  }

  /* ---------- JOBS ---------- */
  async function viewJobs(el) {
    el.innerHTML = skel(2);
    await loadDash(); await loadActive();
    if (!isOnline()) { shell(el, { body: '<div class="cw-offline-card"><h2>You\'re offline</h2><p>Go online to see delivery requests on the map.</p><button class="fw-btn fw-btn--primary fw-btn--lg fw-btn--block" type="button" data-act="online">Go online</button></div>' }); return; }
    if (S.active) { shell(el, { body: '<div class="cw-offline-card"><h2>Finish your current run first</h2><p>You can claim another job once ' + esc(S.active.order_number) + ' is delivered.</p><a class="fw-btn fw-btn--primary fw-btn--lg fw-btn--block" href="#/run">Open current run</a></div>' }); return; }
    await loadBoard(); S.boardKey = S.board.jobs.map(j => j.id).join(); chrome();
    renderJobs(el, true);
    if (!S.me && !S.locDenied) oneShot().then(p => { if (p) { startWatch(); renderJobs(el, false); } });
  }
  function renderJobs(el, first) {
    const jobs = sorted(S.board.jobs);
    if (S.sel && !jobs.find(j => j.id === S.sel)) S.sel = null;
    const hid = S.hidden.size;
    const list = (S.me || S.locDenied ? "" : "") + (!S.me ? note("", "Allow location to see how far each pickup is. <button class=\"fw-btn fw-btn--sm\" data-act=\"locate\" type=\"button\">Share location</button>") : "") +
      (jobs.length ? '<div class="fw-stack">' + jobs.map(j => jobCard(j, S.sel === j.id)).join("") + "</div>" : '<div class="cw-wait"><i></i><p>No requests right now. New jobs appear here the moment a seller marks an order ready.</p></div>') +
      (hid ? '<p class="cw-hidden">' + hid + ' hidden · <button type="button" class="cw-link" data-act="unhide">Show them again</button></p>' : "");
    const head = '<div class="cw-toolbar"><div><b>' + jobs.length + "</b> open " + (jobs.length === 1 ? "request" : "requests") + '</div><div class="fw-seg" role="group" aria-label="Sort jobs">' + [["area", "Best fit"], ["pay", "Pay"], ["near", "Nearest"], ["old", "Oldest"]].map(s => '<button type="button" data-act="sort" data-v="' + s[0] + '" aria-pressed="' + (S.sort === s[0]) + '">' + s[1] + "</button>").join("") + "</div></div>";
    if (first || !$("#cwMap")) shell(el, { body: head + '<div id="cwJobs">' + list + "</div>", label: "Delivery requests", cls: "cwm--jobs", onPin: p => { if (p.kind === "job") { S.sel = p.id; renderJobs($("#v-jobs"), false); const c = $('.cw-job[data-id="' + CSS.escape(p.id) + '"]'); if (c) c.scrollIntoView({ block: "nearest", behavior: "smooth" }); } } });
    else { $("#cwBody").innerHTML = head + '<div id="cwJobs">' + list + "</div>"; }
    drawJobs(jobs, first);
  }
  async function claim(id) {
    const j = S.board.jobs.find(x => x.id === id); if (!j) return;
    const m = jobMetrics(j);
    const ok = await FW.ask({ title: "Claim " + j.order_number + "?", body: "Collect from " + (j.pickup_location || "the seller") + " and deliver to " + (j.delivery_destination || j.delivery_area || "the customer") + " for " + money(j.fee) + (m.t.km != null ? ". About " + km(m.t.km) + " and " + mins(m.total != null ? m.total : m.t.min) + " in total." : "."), confirm: "Claim run" });
    if (!ok) return;
    const btn = $('[data-act="claim"][data-id="' + CSS.escape(id) + '"]'); if (btn) { btn.disabled = true; btn.textContent = "Claiming…"; }
    try { checkOk(await FW.rpc("claim_delivery_job", { p_request_id: id })); buzz(80); FW.toast("It's yours. Head to the pickup.", "good"); S.sel = null; await Promise.all([loadDash(), loadActive()]); location.hash = "#/run"; }
    catch (e) { FW.toast(FW.errText(e), "bad"); if (btn) { btn.disabled = false; btn.textContent = "Claim this run"; } S.router.reload(); }
  }

  /* ---------- RUN (live navigation) ---------- */
  function etaBlock(a) {
    const t = trip(a), atPickup = a.status === "assigned", tgt = atPickup ? t.P : t.D;
    const stage = atPickup ? "pickup" : "customer";
    if (!tgt) return { html: '<div class="cw-eta__main"><b>Location not on the map</b><small>Use Navigate to open the address in your maps app.</small></div>', km: null };
    if (!S.me) return { html: '<div class="cw-eta__main"><b>' + (t.km != null ? "Trip ~" + esc(mins(t.min)) : "Turn on location") + "</b><small>" + (S.locDenied ? "Location is blocked. Allow it in your browser settings for live ETA." : "Share your location for live distance and arrival time.") + '</small></div><button class="fw-btn fw-btn--sm fw-btn--primary" type="button" data-act="locate">Share</button>', km: null };
    const r = M.route(S.me, tgt), minutes = M.eta(r.km, { speed: speed() }), near = M.km(S.me, tgt) < ARRIVE_KM;
    const after = atPickup && t.km != null ? " · then " + km(t.km) + " to customer" : "";
    const via = r.steps && r.steps.length ? "Via " + r.steps[0].road + (r.steps[1] ? ", then " + r.steps[1].road : "") : "";
    return { km: M.km(S.me, tgt), near, route: r.pts, html: near
      ? '<div class="cw-eta__main is-near"><b>You\'ve arrived at the ' + stage + '</b><small>Confirm below when you\'re ready.</small></div>'
      : '<div class="cw-eta__big fw-num">' + esc(mins(minutes)) + '</div><div class="cw-eta__main"><b>' + esc(km(r.km)) + " to " + stage + "</b><small>" + (tgt.approx ? "Approx. " + esc(tgt.area || "area") + " centre" : "Live position") + esc(after) + "</small>" + (via ? '<small class="cw-via">' + esc(via) + "</small>" : "") + "</div>" };
  }
  function drawRun() {
    const a = S.active; if (!a || !S.map) return;
    const t = trip(a), e = etaBlock(a), atPickup = a.status === "assigned";
    const pins = [];
    if (t.P && atPickup) pins.push({ id: "p", kind: "store", lat: t.P.lat, lng: t.P.lng, label: a.seller.store || "Pickup", focus: true });
    if (t.D) pins.push({ id: "d", kind: "drop", lat: t.D.lat, lng: t.D.lng, label: t.D.approx ? "Customer (area)" : "Customer", approx: t.D.approx, focus: !atPickup });
    S.map.set({ pins, route: S.me ? (e.route || null) : (t.pts || null), legs: atPickup && S.me && t.pts ? [t.pts] : [], zones: t.D && t.D.approx ? [{ lat: t.D.lat, lng: t.D.lng, r: .8 }] : [], courier: courierPoint(), fit: "all" });
    const box = $("#cwEta"); if (box) { box.innerHTML = e.html; box.classList.toggle("is-near", !!e.near); }
    const key = a.id + a.status;
    if (e.near && !S.arrived[key]) { S.arrived[key] = 1; buzz([120, 80, 120]); beep(); FW.toast("You've arrived", "good"); }
    const sl = $("#cwSlide"); if (sl) sl.classList.toggle("is-ready", !!e.near);
  }
  function live() {
    if (S.router && S.router.current() === "run" && S.active) drawRun();
    else if (S.map && S.router && ["home", "jobs"].includes(S.router.current())) { S.map.set({ courier: courierPoint() }); }
  }
  async function viewRun(el) {
    el.innerHTML = skel(2);
    await loadDash(); const a = await loadActive();
    if (!a) { keepAwake(false); shell(el, { body: '<div class="cw-offline-card"><h2>No active run</h2><p>Claim a request to start earning.</p><a class="fw-btn fw-btn--primary fw-btn--lg fw-btn--block" href="#/jobs">Find jobs</a></div>' }); return; }
    keepAwake(true); startWatch();
    const idx = STAGES.findIndex(s => s[0] === a.status), next = NEXT[a.status], atPickup = a.status === "assigned";
    const checks = S.checks[a.id] || (S.checks[a.id] = {}), t = trip(a);
    const dest = atPickup ? navUrl(t.P, a.pickup_location) : navUrl(t.D, a.delivery_destination || a.delivery_area);
    const cod = String(a.payment_method || "").includes("cash") && a.payment_status !== "paid";
    const top = '<div class="cwm__top"><div class="cw-eta" id="cwEta" role="status" aria-live="polite"></div></div>';
    const body = '<div class="cw-head"><div><span class="fw-pill fw-pill--accent">' + esc(FW.label(a.status)) + "</span><h2>" + esc(a.order_number) + '</h2></div><div class="cw-fee fw-num">' + esc(money(a.fee)) + "</div></div>" +
      '<div class="fw-steps" aria-label="Progress">' + STAGES.map((s, i) => '<i class="' + (i <= idx ? "is-done" : "") + '"></i>').join("") + '</div><div class="cw-stages">' + STAGES.map((s, i) => "<span" + (i === idx ? ' class="is-now"' : "") + ">" + s[1] + "</span>").join("") + "</div>" +
      '<div class="cw-route cw-route--run"><div class="' + (atPickup ? "is-next" : "") + '"><small>Pickup · ' + esc(a.seller.store || "Seller") + "</small>" + esc(a.pickup_location || "—") + '</div><div class="' + (atPickup ? "" : "is-next") + '"><small>Drop-off' + (t.D && t.D.approx ? " · map shows the area" : "") + "</small>" + esc(a.delivery_destination || a.delivery_area || "—") + "</div></div>" +
      '<div class="cw-actions">' + linkBtn(dest, "nav", "Navigate", "fw-btn--primary") + (atPickup ? telBtn(a.seller.phone, "Call seller") : telBtn(a.customer.phone, "Call customer") + waBtn(a.customer.phone, "WhatsApp")) + "</div>" +
      (a.customer.instructions ? note("", "<b>Customer note:</b> " + esc(a.customer.instructions)) : "") +
      (cod ? note("warn", "<b>Collect " + esc(money(a.order_total)) + " in cash.</b> Cash on delivery: follow the cash rules from the seller agreement.") : "") +
      (atPickup ? '<div class="cw-card2"><h3>Check the items</h3>' + a.items.map((it, i) => '<label class="cw-check"><input type="checkbox" data-check="' + i + '"' + (checks[i] ? " checked" : "") + "><span>" + esc(it.quantity) + " × " + esc(it.title) + "</span></label>").join("") + "</div>" : '<div class="cw-card2"><h3>Items</h3>' + a.items.map(it => '<div class="fw-li"><span>' + esc(it.title) + "</span><b>× " + esc(it.quantity) + "</b></div>").join("") + "</div>") +
      (a.status === "out_for_delivery" ? '<div class="cw-card2"><h3>Hand over</h3><p class="fw-muted">Ask the customer for their six-digit handoff code. Never hand the item over without it.</p><input class="fw-input cw-otp" id="cwOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" aria-label="Six-digit handoff code"><div class="fw-err" id="cwOtpErr" role="alert"></div></div>' : "") +
      (next ? '<div class="cw-slide" id="cwSlide" data-to="' + next[0] + '" role="button" tabindex="0" aria-label="' + esc(next[1]) + '"><span class="cw-slide__t">' + esc(next[1]) + '</span><i class="cw-slide__k" id="cwKnob">' + FW.icon("arrow") + "</i></div>" : "") +
      '<div class="cw-more"><button class="fw-btn fw-btn--sm" type="button" data-act="report">' + FW.icon("flag") + 'Report a problem</button><a class="fw-btn fw-btn--sm" href="../messages.html?support=workers">Worker Care</a></div>' +
      (a.issues.length ? '<div class="cw-card2"><h3>Reported problems</h3>' + a.issues.map(i => '<div class="fw-li"><div><b>' + esc((KINDS.find(k => k[0] === i.kind) || [0, FW.label(i.kind)])[1]) + "</b><small>" + esc(FW.dayTime(i.created_at)) + "</small></div><span class=\"fw-pill fw-pill--" + (i.status === "resolved" ? "good" : "warn") + '">' + esc(FW.label(i.status)) + "</span></div>").join("") + "</div>" : "") +
      '<details class="cw-card2 cw-tl"><summary>Timeline</summary><ol class="fw-tl">' + (a.timeline.length ? a.timeline.map(x => "<li><b>" + esc(FW.label(x.status)) + "</b><small>" + esc(FW.dayTime(x.created_at)) + "</small></li>").join("") : "<li><b>Claimed</b><small>" + esc(FW.dayTime(a.assigned_at)) + "</small></li>") + "</ol></details>";
    shell(el, { top, body, label: "Current run", cls: "cwm--run", compass: true });
    drawRun(); wireSlide();
    if (typeof DeviceOrientationEvent === "undefined" || typeof DeviceOrientationEvent.requestPermission !== "function") startCompass();   /* iOS asks on the compass button instead */
    if (!S.me && !S.locDenied) oneShot().then(p => { if (p) { startWatch(); drawRun(); } });
  }
  function wireSlide() {
    const tr = $("#cwSlide"), k = $("#cwKnob"); if (!tr || !k) return;
    let drag = false, x0 = 0, max = 0;
    const set = v => { k.style.transform = "translateX(" + v + "px)"; tr.style.setProperty("--p", max ? (v / max).toFixed(3) : 0); };
    k.addEventListener("pointerdown", e => { drag = true; x0 = e.clientX; max = tr.clientWidth - k.offsetWidth - 8; k.setPointerCapture(e.pointerId); tr.classList.add("is-drag"); });
    k.addEventListener("pointermove", e => { if (drag) set(Math.max(0, Math.min(max, e.clientX - x0))); });
    const end = e => { if (!drag) return; drag = false; tr.classList.remove("is-drag"); const v = Math.max(0, Math.min(max, e.clientX - x0)); if (v >= max * .86) { set(max); buzz(40); advance(tr.getAttribute("data-to")); } else set(0); };
    k.addEventListener("pointerup", end); k.addEventListener("pointercancel", end);
    tr.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); advance(tr.getAttribute("data-to")); } });
    tr.addEventListener("click", e => { if (e.target === k || k.contains(e.target)) return; FW.toast("Slide the arrow to confirm"); });
  }
  function resetSlide() { const k = $("#cwKnob"), tr = $("#cwSlide"); if (k) k.style.transform = ""; if (tr) { tr.style.setProperty("--p", 0); tr.classList.remove("is-busy"); } }
  async function advance(to) {
    const a = S.active; if (!a) return; const tr = $("#cwSlide"); if (tr.classList.contains("is-busy")) return; tr.classList.add("is-busy");
    try {
      if (to === "delivered") {
        const otp = ($("#cwOtp").value || "").trim();
        if (!/^\d{6}$/.test(otp)) { $("#cwOtpErr").textContent = "Enter the six-digit code the customer gives you."; $("#cwOtp").focus(); resetSlide(); return; }
        const { data, error } = await FW.client().functions.invoke("juladirect-delivery-proof", { body: { action: "confirm", order_id: a.order_id, otp } });
        if (error || !data || !data.success) throw new Error((data && data.error) || (error && error.message) || "That code wasn't accepted.");
        buzz([80, 60, 160]); FW.toast("Delivered. Your earnings are on the way.", "good"); S.active = null; keepAwake(false); await loadDash(); location.hash = "#/earnings"; return;
      }
      checkOk(await FW.rpc("update_delivery_job_status", { p_request_id: a.id, p_status: to }));
      FW.toast("Status updated", "good"); S.arrived[a.id + to] = 0; S.router.reload();
    } catch (e) { FW.toast(FW.errText(e), "bad"); resetSlide(); if ($("#cwOtpErr")) $("#cwOtpErr").textContent = FW.errText(e); }
  }
  function reportSheet() {
    const a = S.active; if (!a) return;
    FW.sheet.open({ title: "Report a problem", body: '<p class="fw-muted">Operations is notified straight away and will reply here.</p><div class="cw-kinds">' + KINDS.map((k, i) => '<label><input type="radio" name="cwKind" value="' + k[0] + '"' + (i === 0 ? " checked" : "") + "><span>" + esc(k[1]) + "</span></label>").join("") + '</div><label class="fw-field">Add a note (optional)<textarea class="fw-textarea" id="cwIssueNote" maxlength="500" placeholder="What happened?"></textarea></label><div class="fw-err" id="cwIssueErr" role="alert"></div>',
      foot: '<button class="fw-btn" type="button" id="cwIssueCancel">Cancel</button><button class="fw-btn fw-btn--primary" type="button" id="cwIssueSend">Send report</button>' });
    $("#cwIssueCancel").addEventListener("click", () => FW.sheet.close());
    $("#cwIssueSend").addEventListener("click", async e => {
      const kind = ($('input[name="cwKind"]:checked') || {}).value, noteText = $("#cwIssueNote").value.trim();
      if (kind === "other" && noteText.length < 3) { $("#cwIssueErr").textContent = "Describe the problem so we can help."; return; }
      e.currentTarget.disabled = true;
      try { await FW.rpc("courier_report_issue", { p_request_id: a.id, p_kind: kind, p_note: noteText || null }); FW.sheet.close(); FW.toast("Operations has been told", "good"); S.router.reload(); }
      catch (er) { $("#cwIssueErr").textContent = FW.errText(er); e.currentTarget.disabled = false; }
    });
  }

  /* ---------- EARNINGS / HISTORY / PROFILE ---------- */
  async function viewEarnings(el) {
    el.innerHTML = '<div class="fw-stack cw-page"><div class="fw-grid fw-grid--kpi" id="cwEK"></div><section class="fw-card"><div class="fw-card__head"><h2>Last 14 days</h2></div><div class="fw-card__body" id="cwSeries">' + skel(1) + '</div></section><div id="cwWallet"></div></div>';
    const [d, series] = await Promise.all([loadDash(), FW.rpc("courier_earnings_series", { p_days: 14 }), FW.wallet($("#cwWallet"), "delivery_worker")]).then(r => [r[0], r[1]]);
    $("#cwEK").innerHTML = stat("Today", money(d.today.earned), d.today.deliveries + " deliveries") + stat("This week", money(d.week.earned), d.week.deliveries + " deliveries") + stat("This month", money(d.month.earned), d.month.deliveries + " deliveries") + stat("Average trip", d.avg_minutes ? FW.mins(d.avg_minutes) : "—", "door to door");
    $("#cwSeries").innerHTML = FW.bars(series.map(s => ({ label: FW.day(s.day).split(" ")[0], value: num(s.earned) })), money);
  }
  async function viewHistory(el) { el.innerHTML = skel(3); S.hist = []; S.histDone = false; await moreHistory(el); }
  async function moreHistory(el) {
    const rows = await FW.rpc("courier_history", { p_limit: 30, p_offset: S.hist.length });
    S.hist = S.hist.concat(rows); if (rows.length < 30) S.histDone = true;
    const total = S.hist.reduce((s, h) => s + num(h.fee), 0);
    el.innerHTML = S.hist.length ? '<div class="cw-page"><section class="fw-card"><div class="fw-card__head"><h2>Completed runs</h2><span class="fw-pill fw-pill--good">' + esc(money(total)) + " · " + S.hist.length + (S.histDone ? "" : "+") + '</span></div><div class="fw-card__body"><div class="fw-list">' + S.hist.map(h => '<div class="fw-li"><div><b>' + esc(h.order_number) + "</b><small>" + esc(h.delivery_destination || h.delivery_area || "") + " · " + esc(FW.dayTime(h.delivered_at)) + (h.minutes != null ? " · " + esc(FW.mins(h.minutes)) : "") + '</small></div><b class="fw-num">' + esc(money(h.fee)) + "</b></div>").join("") + "</div>" + (S.histDone ? "" : '<p style="margin-top:12px"><button class="fw-btn fw-btn--block" data-act="more-history" type="button">Load more</button></p>') + "</div></section></div>" : '<div class="fw-card"><div class="fw-empty"><h3>No deliveries yet</h3><p>Finished runs are listed here.</p></div></div>';
  }
  async function viewProfile(el) {
    const d = await loadDash(), p = d.profile, notes = await FW.notifications(20), dark = document.documentElement.classList.contains("dark");
    el.innerHTML = '<div class="cw-page fw-grid fw-grid--2"><div class="fw-stack"><section class="fw-card cw-me"><div class="fw-avatar cw-me__av">' + esc(FW.initials(FW.displayName())) + '</div><div><h2>' + esc(FW.displayName()) + "</h2><p>" + (p.verified ? '<span class="fw-pill fw-pill--good">Verified courier</span>' : '<span class="fw-pill fw-pill--warn">Awaiting verification</span>') + '</p></div></section>' +
      '<div class="fw-grid fw-grid--kpi">' + stat("Rating", p.rating ? Number(p.rating).toFixed(1) + " ★" : "New", "from customers") + stat("Deliveries", String(p.completed || 0), "completed") + "</div>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Your details</h2></div><div class="fw-card__body fw-stack"><dl class="fw-kv"><dt>Vehicle</dt><dd>' + esc(p.vehicle || "—") + (p.plate ? " · " + esc(p.plate) : "") + "</dd><dt>Phone</dt><dd>" + esc(p.phone || "—") + "</dd><dt>Areas</dt><dd>" + (p.areas.length ? p.areas.map(a => '<span class="fw-pill">' + esc(a) + "</span>").join(" ") : "—") + "</dd></dl><p class=\"fw-muted\">To change your vehicle, plate or areas, message Worker Care so we can re-verify them.</p></div></section>" +
      installCard() +
      '<section class="fw-card"><div class="fw-card__head"><h2>App settings</h2></div><div class="fw-card__body"><label class="cw-set"><span><b>Dark mode</b><small>Easier on the eyes at night.</small></span><input class="fw-toggle" type="checkbox" data-jd-theme-switch' + (dark ? " checked" : "") + '></label><label class="cw-set"><span><b>Sound alerts</b><small>A short beep when a new request arrives.</small></span><input class="fw-toggle" type="checkbox" id="cwSound"' + (S.sound ? " checked" : "") + '></label></div></section>' +
      '<section class="fw-card"><div class="fw-card__body cw-actions"><a class="fw-btn fw-btn--primary" href="../messages.html?support=workers">Message Worker Care</a><button class="fw-btn" type="button" id="cwTourBtn">Replay the tour</button><a class="fw-btn" href="../me.html">My account</a><button class="fw-btn" type="button" data-act="signout">Sign out</button></div></section></div>' +
      '<section class="fw-card"><div class="fw-card__head"><h2>Notifications</h2></div><div class="fw-card__body"><div class="fw-list">' + (notes.length ? notes.map(n => '<div class="fw-li" style="align-items:flex-start"><div><b>' + esc(n.title) + "</b><small>" + esc(n.message) + "</small></div><small>" + esc(FW.ago(n.created_at)) + "</small></div>").join("") : '<div class="fw-empty"><h3>All quiet</h3></div>') + "</div></div></section></div>";
    const snd = $("#cwSound"); if (snd) snd.addEventListener("change", () => { S.sound = snd.checked; try { localStorage.setItem("jd-cw-sound", S.sound ? "1" : "0"); } catch (e) { /* storage blocked */ } if (S.sound) beep(); });
    const tb = $("#cwTourBtn"); if (tb) tb.addEventListener("click", () => tour(true));
  }

  /* ---------- tour ---------- */
  const TOUR = [
    { scene: "online", title: "Go online to get jobs", text: "Flip the switch on Home. Requests from sellers near you appear on the map as fee bubbles." },
    { scene: "jobs", title: "Pick the best job", text: "Tap a bubble or a card to see the route, distance, time and pay per km. Claim it when you're happy." },
    { scene: "route", title: "Follow the route", text: "The map shows you, the pickup and the customer, with live distance and arrival time. Tap Navigate for turn-by-turn in your maps app." },
    { scene: "slide", title: "Slide to confirm each step", text: "Slide to confirm pickup and to start the delivery. At the door, enter the customer's six-digit code and slide to finish." },
    { scene: "wallet", title: "Get paid", text: "Every delivery adds to your balance in Earnings. Request a payout any time you reach the minimum." }
  ];
  function tour(force) { if (window.FWTour) window.FWTour.start("courier", TOUR, { force: !!force }); }

  /* ---------- background refresh ---------- */
  const poll = FW.poll(async () => {
    if (!S.dash) return;
    await loadDash();
    if (!isOnline()) return;
    const before = S.boardKey; await Promise.all([loadBoard(), loadActive()]);
    const key = S.board.jobs.map(j => j.id).join(), fresh = S.board.jobs.filter(j => !before.split(",").includes(j.id));
    chrome();
    if (before !== key) {
      S.boardKey = key;
      if (fresh.length && !S.active) { beep(); FW.toast(fresh.length + " new delivery request" + (fresh.length > 1 ? "s" : "")); buzz(120); }
      const cur = S.router.current();
      if (cur === "jobs") renderJobs($("#v-jobs"), false); else if (cur === "home" && !S.active) S.router.reload();
    }
  }, 15000);

  /* ---------- events ---------- */
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-act],#cwSwitch,#cwTheme,#cwHelp"); if (!t) return;
    if (t.id === "cwTheme") return FW.theme.toggle();
    if (t.id === "cwHelp") return tour(true);
    if (t.id === "cwSwitch") return void setOnline(t.getAttribute("aria-checked") !== "true");
    const act = t.getAttribute("data-act");
    if (act === "online") setOnline(true);
    else if (act === "sort") { S.sort = t.getAttribute("data-v"); renderJobs($("#v-jobs"), false); }
    else if (act === "locate") oneShot().then(p => { if (p) { startWatch(); live(); if (S.router.current() === "jobs") renderJobs($("#v-jobs"), false); } else FW.toast("Location is blocked. Allow it in your browser settings.", "bad"); });
    else if (act === "pick") { if (e.target.closest("button,a")) return; const id = t.getAttribute("data-id"); if (S.router.current() === "jobs") { S.sel = S.sel === id ? null : id; renderJobs($("#v-jobs"), false); } else { S.sel = id; location.hash = "#/jobs"; } }
    else if (act === "hide") { S.hidden.add(t.getAttribute("data-id")); S.sel = null; renderJobs($("#v-jobs"), false); }
    else if (act === "unhide") { S.hidden.clear(); renderJobs($("#v-jobs"), false); }
    else if (act === "claim") claim(t.getAttribute("data-id"));
    else if (act === "report") reportSheet();
    else if (act === "panel") { const p = $("#cwPanel"); if (p) p.classList.toggle("is-min"); if (S.map) setTimeout(() => S.map.recenter(), 280); }
    else if (act === "install" && S.install) { S.install.prompt(); S.install.userChoice.finally(() => { S.install = null; S.router.reload(); }); }
    else if (act === "signout") { Promise.resolve(window.GamBasketAuth && window.GamBasketAuth.signOut ? window.GamBasketAuth.signOut() : null).finally(() => { if (window.JDApp && window.JDApp.isApp()) location.reload(); else location.href = "../login.html"; }); }
    else if (act === "more-history") { t.disabled = true; moreHistory($("#v-history")).catch(er => FW.toast(FW.errText(er), "bad")); }
  });
  document.addEventListener("keydown", e => { if (e.key === "Enter") { const c = e.target.closest && e.target.closest(".cw-job[data-act=pick]"); if (c && e.target === c) c.click(); } });
  document.addEventListener("change", e => { const c = e.target.closest("[data-check]"); if (c && S.active) (S.checks[S.active.id] = S.checks[S.active.id] || {})[c.getAttribute("data-check")] = c.checked; });
  document.addEventListener("input", e => { if (e.target.id === "cwOtp") { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); $("#cwOtpErr").textContent = ""; } });
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); S.install = e; });
  const offline = () => { const b = $("#cwOffline"); if (b) b.hidden = navigator.onLine; };
  window.addEventListener("online", () => { offline(); if (S.router) S.router.reload(); }); window.addEventListener("offline", offline);

  /* ---------- boot ---------- */
  (async function () {
    if (!(await FW.boot("delivery_worker"))) return;
    $("#fwGate").remove(); $("#protectedContent").hidden = false; FW.hydrateIcons(document);
    $("#cwName").textContent = FW.displayName(); $("#cwAvatar").textContent = FW.initials(FW.displayName());
    try { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); } catch (e) { /* unsupported */ }
    offline();
    S.router = FW.router({ home: viewHome, jobs: viewJobs, run: viewRun, earnings: viewEarnings, history: viewHistory, profile: viewProfile },
      { fallback: "home", brand: "Courier", titles: { home: "Home", jobs: "Delivery requests", run: "Current run", earnings: "Earnings", history: "History", profile: "Profile" },
        after: n => { if (n !== "home") clearInterval(S.timer); document.body.classList.toggle("cw-full", ["home", "jobs", "run"].includes(n)); if (n !== "run" && !S.active) keepAwake(false); } });
    try { await loadDash(); if (isOnline()) { try { const q = navigator.permissions && await navigator.permissions.query({ name: "geolocation" }); if (q && q.state === "granted") startWatch(); } catch (e) { /* unsupported */ } poll.start(); } } catch (e) { /* the view will show the error */ }
    S.router.go(false); poll.start();
    setTimeout(() => tour(false), 900);
  })();
})();
