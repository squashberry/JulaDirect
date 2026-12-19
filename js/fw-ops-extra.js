/* =========================================================
   Operations app extras: Home, Orders desk, Support, voice review, live dispatch map, More,
   new-item alerts, install card and the first-visit tour. Registers on window.OPS (see js/fw-ops.js).
   ========================================================= */
(function () {
  "use strict";
  const O = window.OPS; if (!O) return;
  const FW = O.FW, S = O.S, $ = FW.$, $$ = FW.$$, esc = FW.esc, num = FW.num, skel = O.skel, kpi = O.kpi, kv = O.kv, sec = O.sec;
  const tel = p => String(p || "").replace(/[^\d+]/g, "");
  const callBtn = (p, label) => p ? '<a class="fw-btn fw-btn--sm" href="tel:' + esc(tel(p)) + '">' + FW.icon("phone") + " " + esc(label || "Call") + "</a>" : "";
  const waBtn = p => p ? '<a class="fw-btn fw-btn--sm" target="_blank" rel="noopener" href="https://wa.me/' + esc(tel(p).replace(/^\+/, "")) + '">WhatsApp</a>' : "";
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } } };
  const prefs = { sound: () => store.get("jd-ops-sound", "1") === "1", target: () => Math.max(1, num(store.get("jd-ops-target", "20")) || 20) };
  const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
  const setBadge = () => { const n = O.totalOpen(); ["opsBadge", "opsTabBadge"].forEach(id => { const b = $("#" + id); if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : n; } }); };
  const loadVoice = async () => { try { const v = await FW.rpc("voice_notes_queue", { p_status: "open" }); S.voice = Array.isArray(v) ? v : []; } catch (e) { S.voice = S.voice || []; } setBadge(); };

  /* ============================ HOME ============================ */
  function ring(done, goal) {
    const r = 34, c = 2 * Math.PI * r, p = Math.min(1, done / goal);
    return '<svg class="oh-ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="' + r + '" class="oh-ring__bg"/><circle cx="40" cy="40" r="' + r + '" class="oh-ring__fg" stroke-dasharray="' + (c * p).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 40 40)"/><text x="40" y="38" text-anchor="middle" class="oh-ring__n">' + done + '</text><text x="40" y="52" text-anchor="middle" class="oh-ring__s">of ' + goal + "</text></svg>";
  }
  async function home(el) {
    el.innerHTML = skel(3);
    const [d] = await Promise.all([O.loadDash(), loadVoice()]);
    const q = d.queues, ov = d.overdue, total = O.totalOpen(), me = num(d.me.today), goal = prefs.target();
    const tiles = [["product", "Listings to review", num(q.products), num(ov.products), "bag"], ["application", "Applications", num(q.applications), num(ov.applications), "user"], ["voice", "Voice descriptions", (S.voice || []).length, 0, "mic"], ["report", "Reports", num(q.reports), num(ov.reports), "flag"], ["issue", "Delivery issues", num(q.issues), num(ov.issues), "truck"]];
    const mine = (S.queue || []).filter(i => i.claimed_by_me);
    const series = d.series.map(s => ({ label: FW.day(s.day).split(" ")[0], value: num(s.decisions) }));
    const overdue = Object.values(ov).reduce((a, b) => a + num(b), 0);
    el.innerHTML = '<div class="fw-stack oh">' +
      '<section class="fw-card oh-hero"><div class="oh-hero__t"><small>' + esc(greeting()) + "</small><h2>" + esc(FW.displayName().split(" ")[0]) + ", " + (total ? total + " item" + (total === 1 ? "" : "s") + " need" + (total === 1 ? "s" : "") + " the team" : "the queue is clear") + "</h2><p>" +
      (total ? "Oldest has waited " + esc(O.ageText(d.oldest_hours)) + "." : "Nice work. New items show up here and a sound plays when they arrive.") + (overdue ? ' <b class="ops-late">' + overdue + " overdue.</b>" : "") + '</p><div class="oh-hero__a">' + (total ? '<a class="fw-btn fw-btn--primary fw-btn--lg" href="#/inbox" data-act="start">Start reviewing ' + FW.icon("arrow") + "</a>" : "") + '<a class="fw-btn fw-btn--lg" href="#/orders">' + FW.icon("search") + ' Find an order</a></div></div><div class="oh-hero__r">' + ring(me, goal) + '<small>Your decisions today</small><button class="fw-btn fw-btn--ghost fw-btn--sm" type="button" data-ox="target">Change goal</button></div></section>' +
      (mine.length ? '<section class="fw-card"><div class="fw-card__head"><h2>Continue where you left off</h2></div><div class="fw-card__body fw-list">' + mine.map(i => '<a class="fw-li" href="#/inbox" data-ox="open" data-kind="' + i.kind + '" data-id="' + esc(i.id) + '"><div><b>' + esc(i.title) + "</b><small>" + esc(i.subtitle) + '</small></div><span class="fw-pill fw-pill--good">You hold this</span></a>').join("") + "</div></section>" : "") +
      '<div class="oh-tiles">' + tiles.map(t => '<a class="fw-card oh-tile" href="#/inbox" data-ox="filter" data-f="' + t[0] + '"><span class="oh-tile__ic">' + FW.icon(t[4]) + '</span><span class="oh-tile__n fw-num">' + t[2] + "</span><b>" + t[1] + "</b><small>" + (t[3] ? '<span class="ops-late">' + t[3] + " overdue</span>" : t[2] ? "waiting" : "all clear") + "</small></a>").join("") + "</div>" +
      '<div class="fw-grid fw-grid--kpi">' + kpi("This week", num(d.me.week), "your decisions") + kpi("Team today", num(d.team_today), "decisions made") + kpi("Listing turnaround", d.avg_product_turnaround_hours == null ? "–" : O.ageText(num(d.avg_product_turnaround_hours)), "submitted to decision") + kpi("Dispatch", num(d.dispatch.active) + " active", num(d.dispatch.unassigned) + " unassigned · " + num(d.dispatch.couriers_online) + " couriers online") + "</div>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Team decisions, last 7 days</h2></div><div class="fw-card__body">' + FW.bars(series, v => v + " decisions") + "</div></section>" +
      '<section class="fw-card oh-tip"><span class="oh-tip__ic">' + FW.icon("spark") + '</span><div><b>New: the listing workbench</b><p>Every listing now shows a quality score, lets you edit each field and, once AI is connected, rewrite the seller\'s words. Listings with missing facts can\'t be approved, so reject them and tell the seller what to add.</p></div></section></div>';
  }

  /* ============================ ORDERS DESK ============================ */
  const ST = s => /deliver(ed|y_completed)|completed/.test(s || "") ? "good" : /cancel|fail|refund|reject/.test(s || "") ? "bad" : /pending|assigned|picked|out_for|processing|paid|confirmed/.test(s || "") ? "info" : "";
  const pill = s => s ? '<span class="fw-pill' + (ST(s) ? " fw-pill--" + ST(s) : "") + '">' + esc(FW.label(s)) + "</span>" : "";
  function orderCard(o) {
    const late = num(o.minutes_in_status) > 45 && /assigned|picked|out_for/.test(o.delivery_status || "");
    return '<article class="fw-card od"><div class="od__h"><div><b class="od__no">' + esc(o.order_number) + '</b><small>' + esc(FW.dayTime(o.created_at)) + '</small></div><div class="od__p">' + pill(o.order_status) + pill(o.payment_status) + '</div><b class="fw-num od__t">' + esc(FW.money(o.total)) + "</b></div>" +
      '<div class="od__g"><div><small>Customer</small><b>' + esc(o.customer || "Guest") + "</b><span>" + esc(o.customer_phone || "No phone") + '</span><div class="od__b">' + callBtn(o.customer_phone) + waBtn(o.customer_phone) + "</div></div>" +
      '<div><small>Delivery</small>' + (o.delivery_status ? "<b>" + pill(o.delivery_status) + '</b><span class="' + (late ? "ops-late" : "") + '">' + esc(FW.mins(num(o.minutes_in_status))) + " in this status" + (late ? " · slow" : "") + "</span><span>" + esc(o.delivery_area || "") + (o.destination ? " · " + esc(o.destination) : "") + "</span>" : '<span class="fw-muted">No delivery request (pickup or not yet booked).</span>') + "</div>" +
      '<div><small>Courier</small>' + (o.courier ? "<b>" + esc(o.courier) + "</b><span>" + esc(o.courier_phone || "") + '</span><div class="od__b">' + callBtn(o.courier_phone) + "</div>" : '<span class="fw-muted">' + (o.delivery_status ? "Not assigned yet" : "—") + "</span>") + "</div></div>" +
      '<div class="od__f"><button class="fw-btn fw-btn--ghost fw-btn--sm" type="button" data-ox="copy" data-v="' + esc(o.order_number) + '">Copy order number</button>' + (o.pickup ? '<span class="fw-sub">Pickup: ' + esc(o.pickup) + "</span>" : "") + "</div></article>";
  }
  function orders(el) {
    const recent = (() => { try { return JSON.parse(store.get("jd-ops-recent", "[]")); } catch (e) { return []; } })();
    el.innerHTML = '<div class="fw-stack"><section class="fw-card od-search"><label class="fw-field">Find an order<input class="fw-input fw-input--lg" id="odQ" type="search" inputmode="search" autocomplete="off" placeholder="Order number, customer phone or email" aria-label="Find an order"></label><p class="fw-sub">Type at least 3 characters. Handy when a customer or courier calls.</p>' +
      (recent.length ? '<div class="fw-chips">' + recent.map(r => '<button class="fw-chip" type="button" data-ox="recent" data-v="' + esc(r) + '">' + esc(r) + "</button>").join("") + "</div>" : "") + '</section><div id="odOut"><div class="fw-empty"><h3>Search for an order</h3><p>You\'ll see payment, delivery and courier in one place, with call buttons.</p></div></div></div>';
    const q = $("#odQ"); if (q) q.focus();
  }
  let odT = 0, odSeq = 0;
  async function runSearch(v) {
    const out = $("#odOut"); if (!out) return; v = String(v || "").trim();
    if (v.length < 3) { out.innerHTML = '<div class="fw-empty"><h3>Search for an order</h3><p>Type at least 3 characters.</p></div>'; return; }
    const my = ++odSeq; out.innerHTML = skel(2);
    try {
      const rows = await FW.rpc("ops_find_order", { p_q: v }); if (my !== odSeq) return;
      out.innerHTML = rows && rows.length ? '<div class="fw-stack">' + rows.map(orderCard).join("") + "</div>" : '<div class="fw-empty"><h3>No orders found</h3><p>Check the number or phone and try again.</p></div>';
      let r = []; try { r = JSON.parse(store.get("jd-ops-recent", "[]")); } catch (e) { r = []; } if (rows && rows.length) { r = [v].concat(r.filter(x => x !== v)).slice(0, 5); store.set("jd-ops-recent", JSON.stringify(r)); }
    } catch (e) { if (my === odSeq) out.innerHTML = '<div class="fw-empty"><h3>Couldn\'t search</h3><p>' + esc(/ops_find_order|function/i.test(String(e.message)) ? "The orders desk isn't switched on yet. Ask the team to apply the latest database update." : FW.errText(e)) + "</p></div>"; }
  }

  /* ============================ SUPPORT ============================ */
  const CH = { care: "Customer Care", international: "International", payments: "Payments", safety: "Trust & Safety", sellers: "Sellers", restaurants: "Restaurants", workers: "Workers" };
  const SUP = { rows: null, tab: "wait", open: null, msgs: [], chan: null, me: null, timer: null, busy: false };
  const QUICK = ["Thanks for contacting JulaDirect. I'm looking into this now.", "Could you send me your order number?", "Sorry about that. We're sorting it out and will update you here.", "Is there anything else I can help with?"];
  const SI = { send: '<path d="M21 3 3 10.500l7 2.500 2.500 7L21 3Z" fill="currentColor" stroke="none"/>', back: '<path d="m15 6-6 6 6 6"/>', bolt: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6L13 3Z"/>' };
  const sico = (n, z) => '<svg viewBox="0 0 24 24" width="' + (z || 22) + '" height="' + (z || 22) + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SI[n] + "</svg>";
  const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
  const hhmm = d => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const dayLbl = d => { const x = new Date(d), t = new Date(); return x.toDateString() === t.toDateString() ? "Today" : new Date(t - 864e5).toDateString() === x.toDateString() ? "Yesterday" : x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  const auth = () => window.GamBasketAuth;
  async function support(el) {
    if (!$("#spList")) el.innerHTML = '<div class="sc" id="scRoot"><aside class="sc-list"><div class="fw-chips" id="spTabs"></div><div class="sc-rows" id="spList">' + skel(2) + '</div></aside><section class="sc-chat" id="scChat"></section></div>';
    paintThread();
    try { SUP.rows = await FW.rpc("support_inbox"); } catch (e) { SUP.rows = null; $("#spList").innerHTML = '<div class="fw-empty"><h3>Support chats aren\'t switched on yet</h3><p>Ask the team to apply the support channels database update.</p></div>'; return; }
    paintSupport();
  }
  function paintSupport() {
    const rows = SUP.rows || [], wait = rows.filter(r => !r.handled || num(r.unread_from_customer) > 0);
    $("#spTabs").innerHTML = [["wait", "Needs a reply", wait.length], ["all", "All chats", rows.length]].map(t => '<button class="fw-chip" type="button" data-ox="sptab" data-t="' + t[0] + '" aria-pressed="' + (SUP.tab === t[0]) + '">' + t[1] + " <b>" + t[2] + "</b></button>").join("");
    const list = SUP.tab === "wait" ? wait : rows;
    $("#spList").innerHTML = list.length ? list.map(r => { const un = num(r.unread_from_customer), act = SUP.open && SUP.open.conversation_id === r.conversation_id;
      return '<button type="button" class="sc-row' + (act ? " is-active" : "") + (un ? " is-unread" : "") + '" data-ox="spopen" data-id="' + esc(r.conversation_id) + '"><span class="sc-av">' + esc(initials(r.customer_name)) + '</span><span class="sc-row__m"><span class="sc-row__n"><b>' + esc(r.customer_name || "Customer") + "</b><time>" + esc(FW.ago(r.last_message_at)) + '</time></span><span class="sc-row__c">' + esc(CH[r.channel] || FW.label(r.channel)) + '</span><span class="sc-row__p">' + esc(String(r.last_message || "No messages yet").slice(0, 90)) + "</span></span>" + (un ? '<span class="fw-badge">' + un + "</span>" : r.handled ? "" : '<i class="sc-dot" title="Waiting for a reply"></i>') + "</button>"; }).join("") : '<div class="fw-empty"><h3>' + (SUP.tab === "wait" ? "All caught up" : "No chats yet") + "</h3><p>Customer questions appear here.</p></div>";
    $("#scRoot") && $("#scRoot").classList.toggle("has-open", !!SUP.open);
  }
  function paintThread() {
    const host = $("#scChat"); if (!host) return;
    if (!SUP.open) { host.innerHTML = '<div class="sc-empty"><div>' + FW.icon("chat") + "</div><h3>Pick a chat</h3><p>Choose a conversation on the left to read it and reply.</p></div>"; return; }
    const r = SUP.open;
    host.innerHTML = '<header class="sc-head"><button type="button" class="sc-back" data-ox="spback" aria-label="Back to chats">' + sico("back") + '</button><span class="sc-av">' + esc(initials(r.customer_name)) + '</span><div class="sc-head__t"><b>' + esc(r.customer_name || "Customer") + '</b><small>' + esc(CH[r.channel] || FW.label(r.channel)) + ' &middot; customer</small></div><a class="fw-btn fw-btn--sm" href="#/orders">' + FW.icon("box") + " Find their order</a></header>" +
      '<div class="sc-flow" id="scFlow" aria-live="polite"></div><div class="sc-quick" id="scQuick">' + QUICK.map((q, i) => '<button type="button" data-ox="spquick" data-i="' + i + '">' + esc(q.length > 38 ? q.slice(0, 36) + "…" : q) + "</button>").join("") + '</div>' +
      '<form class="sc-comp" id="scForm"><textarea id="scTxt" rows="1" maxlength="4000" placeholder="Write a reply…" aria-label="Reply"></textarea><button class="sc-send" type="submit" aria-label="Send" disabled>' + sico("send", 22) + "</button></form>";
    const t = $("#scTxt"), b = $("#scForm .sc-send");
    t.oninput = () => { t.style.height = "auto"; t.style.height = Math.min(120, t.scrollHeight) + "px"; b.disabled = !t.value.trim(); };
    t.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (t.value.trim()) $("#scForm").requestSubmit(); } };
    $("#scForm").onsubmit = e => { e.preventDefault(); sendReply(t.value); };
    paintMsgs();
  }
  function paintMsgs() {
    const flow = $("#scFlow"); if (!flow) return; let last = "", h = "";
    if (!SUP.msgs.length) h = '<div class="sc-none">No messages yet. Say hello to start.</div>';
    SUP.msgs.forEach((m, i) => { const k = new Date(m.created_at).toDateString(); if (k !== last) { h += '<div class="sc-day">' + esc(dayLbl(m.created_at)) + "</div>"; last = k; }
      const out = String(m.sender_id) !== String(SUP.open.customer_id), nx = SUP.msgs[i + 1], end = !nx || String(nx.sender_id) !== String(m.sender_id);
      h += '<div class="sc-m ' + (out ? "out" : "in") + '"><div class="sc-b' + (m.pending ? " is-pending" : "") + '">' + esc(m.message_text || m.content).replace(/\n/g, "<br>") + "</div>" + (end ? "<time>" + esc(hhmm(m.created_at)) + (m.failed ? " &middot; not sent" : "") + "</time>" : "") + "</div>"; });
    const near = flow.scrollHeight - flow.scrollTop - flow.clientHeight < 140; flow.innerHTML = h; if (near || !flow.dataset.f) { flow.scrollTop = flow.scrollHeight; flow.dataset.f = "1"; }
  }
  async function openChat(id) {
    const row = (SUP.rows || []).find(r => r.conversation_id === id); if (!row) return;
    SUP.open = row; SUP.msgs = []; paintSupport(); paintThread();
    try {
      await FW.rpc("support_join", { p_conversation_id: id });
      const A = auth(), res = await A.getConversationMessages(id); if (!SUP.open || SUP.open.conversation_id !== id) return;
      SUP.msgs = res.messages || []; paintMsgs();
      try { await A.markConversationRead(id); row.unread_from_customer = 0; row.handled = true; paintSupport(); setBadge(); } catch (e) { /* read receipt is best effort */ }
      if (SUP.chan) { try { FW.client().removeChannel(SUP.chan); } catch (e) { /* closed */ } SUP.chan = null; }
      SUP.chan = A.subscribeToConversation(id, m => { if (!SUP.open || SUP.open.conversation_id !== id || SUP.msgs.some(x => x.id === m.id)) return; SUP.msgs = SUP.msgs.filter(x => !(x.pending && x.message_text === m.message_text && String(x.sender_id) === String(m.sender_id))).concat(m); paintMsgs(); if (String(m.sender_id) === String(row.customer_id)) { try { A.markConversationRead(id); } catch (e) { /* ignore */ } } }, () => {});
    } catch (e) { const f = $("#scFlow"); if (f) f.innerHTML = '<div class="sc-none">Couldn\'t open this chat. ' + esc(FW.errText(e)) + "</div>"; }
  }
  async function sendReply(text) {
    text = String(text || "").trim(); if (!text || !SUP.open || SUP.busy) return; const id = SUP.open.conversation_id, A = auth();
    const sess = await A.getSession(), me = sess && sess.user ? sess.user.id : "me", tmp = { id: "tmp-" + Date.now(), sender_id: me, message_text: text, created_at: new Date().toISOString(), pending: true };
    SUP.msgs.push(tmp); paintMsgs(); const t = $("#scTxt"); if (t) { t.value = ""; t.style.height = "auto"; t.focus(); const b = $("#scForm .sc-send"); if (b) b.disabled = true; }
    try { const r = await A.sendMessage(id, text); const i = SUP.msgs.indexOf(tmp); if (i > -1) SUP.msgs[i] = r.message; if (SUP.open) { SUP.open.last_message = text; SUP.open.handled = true; } paintMsgs(); paintSupport(); }
    catch (e) { tmp.pending = false; tmp.failed = true; paintMsgs(); FW.toast("Message not sent. Check your connection and try again.", "bad"); }
  }

  /* ============================ VOICE REVIEW ============================ */
  const voice = {
    html(n) {
      const typed = n.method === "typed";
      return sec("Product", "<h2>" + esc(n.product_title) + "</h2>" + kv([["Seller", esc(n.seller_name)], ["Language", '<span class="fw-pill fw-pill--accent">' + esc(FW.label(n.language)) + "</span>"], ["Submitted", esc(FW.dayTime(n.created_at))], ["How", typed ? "Typed by the seller" : "Voice recording" + (n.audio_seconds ? " · " + n.audio_seconds + " s" : "")], ["Status", pill(n.status)]])) +
        (n.reviewer_note ? '<div class="fw-note fw-note--warn">Earlier note to the seller: ' + esc(n.reviewer_note) + "</div>" : "") +
        (typed ? sec("What the seller typed", '<div class="fw-note">' + esc(n.typed_text) + "</div>") : sec("Listen", '<audio id="vnAudio" controls preload="none" style="width:100%"></audio><p class="fw-sub" id="vnAudioMsg">Loading the recording…</p>')) +
        sec("Written text in " + FW.label(n.language), '<textarea class="fw-textarea" id="vnTr" style="min-height:120px" maxlength="4000" placeholder="Type exactly what is said, in ' + esc(FW.label(n.language)) + '">' + esc(n.transcript || n.ai_draft || n.typed_text || "") + "</textarea>" + (n.ai_draft && !n.transcript ? '<p class="fw-sub">Filled from the AI draft. Listen and correct it. General AI is weak at Wolof, Mandinka and Fula.</p>' : "")) +
        sec("English meaning (shown to buyers who don't read it)", '<textarea class="fw-textarea" id="vnEn" style="min-height:90px" maxlength="4000" placeholder="Short English version (optional)">' + esc(n.english_text || "") + "</textarea>") +
        '<div class="ops-decide"><div class="fw-err" id="opsErr" role="alert"></div><div class="ops-decide__row">' + (typed ? "" : '<button class="fw-btn" type="button" data-act="vn-ai">' + FW.icon("spark") + " AI draft</button>") + '<button class="fw-btn" type="button" data-act="vn-save">Save draft</button><button class="fw-btn fw-btn--primary" type="button" data-act="vn-ok">Approve text</button><button class="fw-btn fw-btn--danger" type="button" data-act="vn-redo">Ask to re-record</button><button class="fw-btn" type="button" data-act="skip">Skip</button></div></div>';
    },
    async load(n) {
      const a = $("#vnAudio"); if (!a || !n.audio_path) return;
      try { const { data, error } = await FW.client().storage.from("voice-notes").createSignedUrl(n.audio_path, 3600); if (error || !data) throw error || new Error("none"); a.src = data.signedUrl; const m = $("#vnAudioMsg"); if (m) m.remove(); }
      catch (e) { const m = $("#vnAudioMsg"); if (m) m.textContent = "Couldn't load the recording. Try again in a moment."; }
    },
    async act(act, btn) {
      const n = S.detail && S.detail.item; if (!n || S.busy) return; const tr = $("#vnTr"), en = $("#vnEn"), err = $("#opsErr"); err.textContent = ""; btn.disabled = true;
      const review = (st, extra) => FW.rpc("voice_note_review", Object.assign({ p_id: n.id, p_status: st, p_transcript: tr ? tr.value : null, p_english: en ? en.value : null }, extra || {}));
      try {
        if (act === "vn-ai") { const { data, error } = await FW.client().functions.invoke("juladirect-voice-transcribe", { body: { id: n.id } }); if (error || !data) throw new Error("AI isn't connected yet. Type the text yourself."); if (data.error) throw new Error(data.error); tr.value = data.draft || ""; await FW.rpc("voice_note_review", { p_id: n.id, p_status: "in_review", p_ai_draft: data.draft }); FW.toast("Draft added. Listen and correct it before approving.", "info"); }
        else if (act === "vn-save") { await review("in_review"); FW.toast("Saved", "good"); }
        else if (act === "vn-ok") { if (!tr.value.trim()) throw new Error("Write the text first."); await review("transcribed"); await O.afterDecision("Voice description approved"); }
        else if (act === "vn-redo") { const v = await FW.ask({ title: "Ask the seller to re-record", fields: [{ name: "note", label: "What should they fix?", type: "textarea", required: true, placeholder: "e.g. Too noisy, please speak slowly and closer to the phone", max: 400 }], confirm: "Send to seller" }); if (!v || !String(v.note || "").trim()) { btn.disabled = false; return; } await FW.rpc("voice_note_review", { p_id: n.id, p_status: "needs_rerecord", p_note: v.note.trim() }); await O.afterDecision("Seller asked to re-record"); }
      } catch (e) { err.textContent = FW.errText(e); }
      btn.disabled = false;
    }
  };
  O.voice = voice;

  /* ============================ DISPATCH + MAP ============================ */
  const DM = { map: null, host: null };
  const jit = (a, i, n) => { const c = window.JDMap.AREAS[a] || window.JDMap.AREAS.Serrekunda, ang = (i / Math.max(1, n)) * 6.283 + 0.6, r = 0.0055 + (i % 3) * 0.0022; return { lat: c.lat + Math.sin(ang) * r, lng: c.lng + Math.cos(ang) * r }; };
  const areaKey = t => window.JDMap.areaOf(t) || "Serrekunda";
  function mapData(b) {
    const pins = [], by = {};
    b.unassigned.forEach(u => { const a = areaKey(u.area); (by[a] = by[a] || []).push(u); });
    Object.keys(by).forEach(a => { const c = window.JDMap.AREAS[a]; pins.push({ id: "w-" + a, lat: c.lat, lng: c.lng, kind: "job", fee: by[a].length + " waiting" }); });
    const cnt = {}; b.active.forEach((x, i) => { const a = areaKey(x.area); cnt[a] = (cnt[a] || 0) + 1; const p = jit(a, cnt[a], 6); pins.push({ id: "a-" + i, lat: p.lat, lng: p.lng, kind: "drop", label: String(x.order_number || "").replace(/^[A-Za-z]+-?/, ""), approx: true }); });
    const cc = {}; b.couriers.forEach((c, i) => { const a = areaKey((c.areas || [])[0]); cc[a] = (cc[a] || 0) + 1; const p = jit(a, cc[a] + 3, 7); pins.push({ id: "c-" + i, lat: p.lat, lng: p.lng, kind: "store", label: String(c.name || "").split(" ")[0], approx: true }); });
    return { pins, zones: Object.keys(window.JDMap.AREAS).map(a => ({ lat: window.JDMap.AREAS[a].lat, lng: window.JDMap.AREAS[a].lng, r: window.JDMap.AREAS[a].r * 0.5, tone: by[a] ? "hot" : "" })) };
  }
  const phoneLink = p => p ? '<a href="tel:' + esc(tel(p)) + '">' + esc(p) + "</a>" : "";
  function dispatchLists(b) {
    const stuck = b.active.filter(a => a.stuck).length;
    return '<div class="fw-grid fw-grid--kpi">' + kpi("Unassigned", b.unassigned.length, "ready for a courier", b.unassigned.some(u => u.waiting_minutes > 30) ? "ops-late" : "") + kpi("On the road", b.active.length, stuck ? '<span class="fw-pill fw-pill--bad">' + stuck + " stuck</span>" : "all moving") + kpi("Couriers online", b.couriers.length, b.couriers.filter(c => c.status === "available").length + " free") + "</div>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Waiting for a courier</h2></div><div class="fw-card__body ops-table-wrap">' + (b.unassigned.length ? '<table class="ops-table"><thead><tr><th>Order</th><th>Area</th><th>Fee</th><th>Waiting</th></tr></thead><tbody>' + b.unassigned.map(u => "<tr><td><b>" + esc(u.order_number) + "</b></td><td>" + esc(u.area || "—") + '</td><td class="fw-num">' + esc(FW.money(u.fee)) + '</td><td class="' + (u.waiting_minutes > 30 ? "ops-late" : u.waiting_minutes > 15 ? "ops-warm" : "") + '">' + esc(FW.mins(u.waiting_minutes)) + "</td></tr>").join("") + "</tbody></table>" : '<div class="fw-empty"><h3>Nothing waiting</h3><p>Every ready order has a courier.</p></div>') + "</div></section>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Active deliveries</h2></div><div class="fw-card__body ops-table-wrap">' + (b.active.length ? '<table class="ops-table"><thead><tr><th>Order</th><th>Courier</th><th>Status</th><th>Time in status</th><th></th></tr></thead><tbody>' + b.active.map(a => "<tr><td><b>" + esc(a.order_number) + '</b><small class="fw-sub">' + esc(a.area || "") + "</small></td><td>" + esc(a.courier || "—") + (a.courier_phone ? '<small class="fw-sub">' + phoneLink(a.courier_phone) + "</small>" : "") + '</td><td><span class="fw-pill">' + esc(FW.label(a.status)) + '</span></td><td class="' + (a.stuck ? "ops-late" : "") + '">' + esc(FW.mins(a.minutes_in_status)) + "</td><td>" + (a.stuck ? '<span class="fw-pill fw-pill--bad">Stuck</span> ' : "") + (num(a.open_issues) ? '<a class="fw-pill fw-pill--warn" href="#/inbox" data-ox="filter" data-f="issue">' + a.open_issues + " issue</a>" : "") + "</td></tr>").join("") + "</tbody></table>" : '<div class="fw-empty"><h3>No active runs</h3></div>') + "</div></section>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Couriers online</h2></div><div class="fw-card__body"><div class="fw-list">' + (b.couriers.length ? b.couriers.map(c => '<div class="fw-li"><div><b>' + esc(c.name) + "</b><small>" + esc(c.vehicle || "") + " · " + esc((c.areas || []).join(", ")) + (c.last_seen_at ? " · seen " + esc(FW.ago(c.last_seen_at)) : "") + '</small></div><span class="fw-pill fw-pill--' + (c.status === "available" ? "good" : "info") + '">' + (c.status === "available" ? "Free" : "On a run") + "</span></div>").join("") : '<div class="fw-empty"><h3>No couriers online</h3><p>Orders will wait until one goes online.</p></div>') + "</div></div></section>";
  }
  async function dispatch(el) {
    const first = !$("#opsMap");
    if (first) { if (DM.map) { try { DM.map.destroy(); } catch (e) { /* gone */ } DM.map = null; } el.innerHTML = '<div class="fw-stack"><section class="fw-card od-map"><div class="od-map__legend"><span><i class="lg lg--job"></i>Waiting</span><span><i class="lg lg--drop"></i>On a run</span><span><i class="lg lg--store"></i>Courier</span></div><div id="opsMap" class="od-map__host"></div><p class="fw-sub od-map__note">Positions are placed by delivery area, not GPS. Zones glow where orders are waiting.</p></section><div id="opsDispLists">' + skel(2) + "</div></div>"; }
    const b = await FW.rpc("ops_dispatch_board");
    $("#opsDispLists").innerHTML = dispatchLists(b);
    if (window.JDMap) {
      if (!DM.map) DM.map = window.JDMap.create($("#opsMap"), { controls: true, compass: false, mode: "north", label: "Greater Banjul delivery map" });
      const m = mapData(b), st = { pins: m.pins, zones: m.zones }; if (first) st.fit = "all"; DM.map.set(st);
    }
  }

  /* ============================ MORE ============================ */
  const NEWSTEPS = [
    { scene: "ops_inbox", title: "Your inbox is the queue", text: "Listings, applications, reports, delivery issues and voice descriptions all land here. Opening one holds it for you for 20 minutes so nobody double-reviews." },
    { scene: "ops_ai", title: "Review listings with the workbench", text: "See a quality score, fix any field, and use the AI helper to rephrase the seller's words. If key facts are missing, you can't approve: reject and tell the seller what to add." },
    { scene: "ops_orders", title: "Find any order fast", text: "Search by order number, phone or email to see payment, delivery and courier, with one-tap call buttons." },
    { scene: "jobs", title: "Watch dispatch on the map", text: "Dispatch shows where orders are waiting and where couriers are, so you can spot a stuck run early." },
    { scene: "wallet", title: "Get paid", text: "Every decision adds to your balance in Earnings. Request a payout when you reach the minimum." }
  ];
  const tour = force => { if (window.FWTour) window.FWTour.start("ops", NEWSTEPS, { force: !!force }); };
  let installEvt = null; window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; });
  function me(el) {
    const d = S.dash, name = FW.displayName(), dark = document.documentElement.classList.contains("dark");
    el.innerHTML = '<div class="fw-stack"><section class="fw-card om-id"><span class="fw-avatar om-av">' + esc(FW.initials(name)) + '</span><div><h2>' + esc(name) + "</h2><small>" + (O.isAdmin() ? "Administrator" : "Operations worker") + (d ? " · " + num(d.me.today) + " today · " + num(d.me.week) + " this week" : "") + "</small></div></section>" +
      '<section class="fw-card"><div class="om-links"><a href="#/support">' + FW.icon("chat") + "<b>Support chats</b><small>Customer and worker questions</small></a><a href=\"#/earnings\">" + FW.icon("wallet") + "<b>Earnings</b><small>Balance and payouts</small></a><a href=\"#/activity\">" + FW.icon("clock") + "<b>My activity</b><small>Everything you've decided</small></a><a href=\"../messages.html?support=workers\">" + FW.icon("shield") + "<b>Worker Care</b><small>Get help from the JulaDirect team</small></a></div></section>" +
      '<section class="fw-card"><div class="fw-card__head"><h2>Settings</h2></div><div class="fw-card__body om-set"><label class="om-row"><span><b>Sound for new items</b><small>A short beep and a notice when something arrives</small></span><input type="checkbox" class="om-sw" data-ox="sound"' + (prefs.sound() ? " checked" : "") + '></label><label class="om-row"><span><b>Dark mode</b><small>Easier on the eyes at night</small></span><input type="checkbox" class="om-sw" data-ox="dark"' + (dark ? " checked" : "") + '></label><div class="om-row"><span><b>Daily goal</b><small>' + prefs.target() + ' decisions a day</small></span><button class="fw-btn fw-btn--sm" type="button" data-ox="target">Change</button></div><div class="om-row"><span><b>How this app works</b><small>Replay the quick tour</small></span><button class="fw-btn fw-btn--sm" type="button" data-ox="tour">Replay</button></div><div class="om-row"><span><b>Keyboard shortcuts</b><small>J / K to move, A approve, R reject, S skip</small></span><button class="fw-btn fw-btn--sm" type="button" data-ox="keys">View</button></div></div></section>' + installCard() +
      '<div class="om-foot"><a class="fw-btn" href="../me.html">← Leave workspace</a></div></div>';
  }
  function installCard() {
    if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "";
    if (installEvt) return '<section class="fw-card om-install"><div><b>Install JulaDirect Operations</b><small>Opens full screen like an app and keeps you signed in.</small></div><button class="fw-btn fw-btn--primary" type="button" data-ox="install">Install</button></section>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return '<section class="fw-card om-install"><div><b>Add to your home screen</b><small>Tap Share, then "Add to Home Screen" to use this like an app.</small></div></section>';
    return "";
  }

  /* ============================ ALERTS ============================ */
  let ac = null;
  function beep() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.4); o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.42); if (navigator.vibrate) navigator.vibrate(120); } catch (e) { /* audio blocked */ } }
  let prevTotal = null;
  O.onPoll = async route => {
    await loadVoice(); const n = O.totalOpen();
    if (prevTotal != null && n > prevTotal) { FW.toast((n - prevTotal) + " new item" + (n - prevTotal === 1 ? "" : "s") + " in the inbox", "info"); if (prefs.sound()) beep(); }
    prevTotal = n;
    if (route === "support") support($("#v-support"));
  };

  /* ============================ EVENTS ============================ */
  document.addEventListener("click", async e => {
    const t = e.target.closest("[data-ox]"); if (!t) return; const a = t.getAttribute("data-ox");
    if (a === "filter") { S.filter = t.getAttribute("data-f"); S.q = ""; return; }
    if (a === "open") { S.pendingOpen = { kind: t.getAttribute("data-kind"), id: t.getAttribute("data-id") }; return; }
    if (a === "tour") return tour(true);
    if (a === "keys") return $("#opsHelp") && $("#opsHelp").click();
    if (a === "copy") { try { await navigator.clipboard.writeText(t.getAttribute("data-v")); FW.toast("Copied", "good"); } catch (er) { FW.toast("Couldn't copy", "bad"); } return; }
    if (a === "recent") { const q = $("#odQ"); if (q) { q.value = t.getAttribute("data-v"); runSearch(q.value); } return; }
    if (a === "sptab") { SUP.tab = t.getAttribute("data-t"); return paintSupport(); }
    if (a === "spopen") return openChat(t.getAttribute("data-id"));
    if (a === "spback") { SUP.open = null; paintSupport(); return paintThread(); }
    if (a === "spquick") { const x = $("#scTxt"); if (x) { x.value = QUICK[+t.getAttribute("data-i")]; x.dispatchEvent(new Event("input")); x.focus(); } return; }
    if (a === "install" && installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (er) { /* dismissed */ } installEvt = null; return me($("#v-me")); }
    if (a === "target") { const v = await FW.ask({ title: "Daily goal", fields: [{ name: "n", label: "Decisions per day", type: "number", value: String(prefs.target()), min: 1, max: 500, required: true }], confirm: "Save" }); if (v && num(v.n) > 0) { store.set("jd-ops-target", String(Math.round(num(v.n)))); if (S.router) { const r = S.router.current(); if (r === "overview") home($("#v-overview")); else if (r === "me") me($("#v-me")); } } return; }
  });
  document.addEventListener("change", e => {
    const t = e.target.closest("[data-ox]"); if (!t) return; const a = t.getAttribute("data-ox");
    if (a === "sound") { store.set("jd-ops-sound", t.checked ? "1" : "0"); if (t.checked) beep(); }
    if (a === "dark") FW.theme.toggle();
  });
  document.addEventListener("input", e => { if (e.target.id === "odQ") { clearTimeout(odT); const v = e.target.value; odT = setTimeout(() => runSearch(v), 350); } });

  O.views.overview = home; O.views.orders = orders; O.views.support = support; O.views.dispatch = dispatch; O.views.me = me;
  O.boot = () => {
    const net = () => { const b = $("#opsOffline"); if (b) b.hidden = navigator.onLine; }; window.addEventListener("online", net); window.addEventListener("offline", net); net();
    const h = $("#opsTourBtn"); if (h) h.addEventListener("click", () => tour(true));
    setTimeout(() => tour(false), 900);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../sw.js").catch(() => {});
  };
})();
