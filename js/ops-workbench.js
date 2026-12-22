/* =========================================================
   Operations listing workbench: completeness check, field-by-field editing and the AI helper UI.
   Used by js/fw-ops.js for product reviews. The AI itself is connected in js/ops-ai.js.
   Saving goes through ops_edit_listing (needs the review hold); approving/rejecting stays in fw-ops.js.
   ========================================================= */
(function () {
  "use strict";
  const FW = window.FW, $ = FW.$, esc = FW.esc;
  const CATS = [["Phones", "Phones & tablets"], ["Electronics", "Electronics & computers"], ["Fashion", "Fashion & clothing"], ["Home", "Home & kitchen"], ["Beauty", "Beauty & personal care"], ["Food", "Food & groceries"], ["Solar", "Solar & energy"], ["Auto", "Vehicles & auto parts"], ["Hardware", "Hardware & tools"], ["Baby", "Baby & kids"], ["Sports", "Sports & fitness"]];
  const CONDS = ["New", "Like New", "Refurbished", "Used - Good", "Used - Fair"];
  const FIELDS = [["title", "Title"], ["description", "Description"], ["category_id", "Category"], ["condition", "Condition"], ["attributes", "Specs"]];
  const W = { id: null, orig: null, cur: null, listing: null, photos: 0, sugg: {}, busy: {}, aiUsed: false, locked: true, cats: CATS, tone: "clear", note: {}, flags: [], insufficient: null, hist: null, voice: [], vbusy: {} };
  const clone = o => JSON.parse(JSON.stringify(o == null ? {} : o));
  const same = (a, b) => JSON.stringify(a == null ? "" : a) === JSON.stringify(b == null ? "" : b);

  const waitingVoice = () => (W.voice || []).some(n => n.status !== "transcribed" && n.status !== "needs_rerecord");

  /* ---------- completeness ---------- */
  function check() {
    const c = W.cur, L = W.listing, a = c.attributes || {}, attrN = Object.values(a).filter(v => String(v).trim()).length, dl = (c.description || "").trim().length;
    const items = [
      { k: "title", label: "Clear title (8+ characters)", pts: 12, ok: (c.title || "").trim().length >= 8, critical: true, ask: "a clearer product title (brand, model, size)" },
      { k: "description", label: "Description (40+ characters)", pts: dl >= 120 ? 20 : 12, max: 20, ok: dl >= 40, critical: true, ask: waitingVoice() && dl < 40 ? "the description (the seller spoke it: listen to the recording first and write it down)" : "a proper description of at least a few sentences", great: dl >= 120 },
      { k: "photos", label: "At least one clear photo", pts: 15, ok: W.photos >= 1, critical: true, ask: "at least one clear photo of the item" },
      { k: "price", label: "Price set", pts: 10, ok: Number(L.price) > 0, critical: true, ask: "a valid price" },
      { k: "category", label: "Category chosen", pts: 8, ok: !!c.category_id, critical: true, ask: "the right category" },
      { k: "condition", label: "Condition stated", pts: 8, ok: !!c.condition, critical: true, ask: "the item's condition" },
      { k: "attributes", label: "Specs filled in (brand, model, size…)", pts: 12, ok: attrN >= 2, critical: false, ask: "specs such as brand, model and size" },
      { k: "stock", label: "Stock quantity", pts: 5, ok: Number(L.stock) > 0, critical: false, ask: "the quantity in stock" },
      { k: "location", label: "Pickup location", pts: 5, ok: !!String(L.location || "").trim(), critical: false, ask: "where the item is located" },
      { k: "photos3", label: "3 or more photos", pts: 5, ok: W.photos >= 3, critical: false, ask: "more photos from different angles" }
    ];
    let score = 0; items.forEach(i => { if (i.ok) score += i.pts; });
    const missing = items.filter(i => !i.ok && i.critical), nice = items.filter(i => !i.ok && !i.critical);
    const txt = ((c.title || "") + " " + (c.description || ""));
    const flags = [];
    if (/(\+?\d[\d\s-]{7,}\d)/.test(c.description || "")) flags.push("The description contains a phone number. Contact details should stay off listings.");
    if (/(whatsapp|call me|dm me|text me)/i.test(txt)) flags.push("The listing asks buyers to contact the seller outside JulaDirect.");
    if (/https?:\/\/|www\./i.test(txt)) flags.push("The listing contains a web link.");
    if ((c.title || "").length > 8 && (c.title || "") === (c.title || "").toUpperCase() && /[A-Z]{6}/.test(c.title)) flags.push("The title is ALL CAPS.");
    return { score, items, missing, nice, flags, excellent: !missing.length && score >= 90 && !flags.length, insufficient: !!missing.length };
  }
  const askText = r => r.missing.concat(r.nice.filter(n => n.k === "attributes")).map(m => m.ask);
  function rejectReason() {
    const r = check(); if (!r.missing.length) return "";
    return "We couldn't approve this listing yet because it is missing: " + r.missing.map(m => m.ask).join("; ") + ". Please edit the listing, add these details and submit it again.";
  }

  /* ---------- word diff ---------- */
  function diff(a, b) {
    const x = String(a || "").split(/(\s+)/), y = String(b || "").split(/(\s+)/), n = x.length, m = y.length;
    if (n * m > 160000) return '<ins>' + esc(b) + "</ins>";
    const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    let i = 0, j = 0, out = "";
    while (i < n && j < m) { if (x[i] === y[j]) { out += esc(x[i]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) { out += "<del>" + esc(x[i]) + "</del>"; i++; } else { out += "<ins>" + esc(y[j]) + "</ins>"; j++; } }
    while (i < n) out += "<del>" + esc(x[i++]) + "</del>"; while (j < m) out += "<ins>" + esc(y[j++]) + "</ins>";
    return out;
  }
  const catName = id => (W.cats.find(c => c[0] === id) || [id, id || "Not set"])[1];
  const show = (f, v) => f === "attributes" ? Object.entries(v || {}).map(e => e[0] + ": " + e[1]).join("\n") : f === "category_id" ? catName(v) : String(v == null ? "" : v);

  /* ---------- html ---------- */
  function ring(score) {
    const r = 26, c = 2 * Math.PI * r, tone = score >= 90 ? "good" : score >= 60 ? "warn" : "bad";
    return '<svg class="wb-ring wb-ring--' + tone + '" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" class="wb-ring__bg"/><circle cx="32" cy="32" r="' + r + '" class="wb-ring__fg" stroke-dasharray="' + (c * score / 100).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle">' + score + "</text></svg>";
  }
  function scoreHtml() {
    const r = check(); W.flags = r.flags;
    const banner = r.insufficient
      ? '<div class="fw-note fw-note--bad wb-banner"><b>Not enough information to approve.</b> The seller is missing: ' + r.missing.map(m => esc(m.ask)).join("; ") + '. AI can\'t fix missing facts, so reject this listing and ask the seller to add them.' + (W.locked ? "" : '<div class="wb-banner__act"><button class="fw-btn fw-btn--danger fw-btn--sm" type="button" data-wb="prefill">Write the rejection for me</button></div>') + "</div>"
      : r.excellent ? '<div class="fw-note fw-note--good wb-banner"><b>The seller did a great job.</b> Everything needed is here and it reads well. You can approve it as submitted, no AI needed.</div>'
        : '<div class="fw-note wb-banner"><b>Good enough to approve.</b> ' + (r.nice.length ? "It would be better with " + r.nice.map(m => esc(m.ask)).join(", ") + "." : "A little polish would help.") + " Use the AI helper or edit by hand.</div>";
    return '<div class="wb-score">' + ring(r.score) + '<div class="wb-score__txt"><b>Listing quality</b><small>' + (r.excellent ? "Excellent" : r.insufficient ? "Incomplete" : r.score >= 75 ? "Good" : "Needs polish") + '</small></div><ul class="wb-checks">' + r.items.map(i => '<li class="' + (i.ok ? "is-ok" : i.critical ? "is-bad" : "is-warn") + '"><i aria-hidden="true">' + (i.ok ? "✓" : i.critical ? "✕" : "!") + "</i>" + esc(i.label) + "</li>").join("") + "</ul></div>" + banner +
      (r.flags.length ? '<div class="fw-note fw-note--warn wb-banner"><b>Policy check</b><ul class="wb-flags">' + r.flags.map(f => "<li>" + esc(f) + "</li>").join("") + "</ul>Fix these by hand or reject with a reason.</div>" : "");
  }
  function fieldInput(f) {
    const v = W.cur[f], d = W.locked ? " disabled" : "";
    if (f === "title") return '<input class="fw-input" data-wbin="title" maxlength="120" value="' + esc(v) + '"' + d + ">";
    if (f === "description") return '<textarea class="fw-textarea wb-desc" data-wbin="description" maxlength="4000"' + d + ">" + esc(v) + "</textarea><small class=\"wb-count\" id=\"wbCount\">" + String(v || "").length + " / 4000</small>";
    if (f === "category_id") return '<select class="fw-select" data-wbin="category_id"' + d + '><option value="">Choose a category</option>' + W.cats.map(c => '<option value="' + esc(c[0]) + '"' + (c[0] === v ? " selected" : "") + ">" + esc(c[1]) + "</option>").join("") + "</select>";
    if (f === "condition") return '<select class="fw-select" data-wbin="condition"' + d + '><option value="">Choose a condition</option>' + CONDS.map(c => '<option' + (c === v ? " selected" : "") + ">" + esc(c) + "</option>").join("") + "</select>";
    const rows = Object.entries(v || {});
    return '<div class="wb-attrs" id="wbAttrs">' + rows.map((e, i) => attrRow(e[0], e[1], i)).join("") + "</div>" + (W.locked ? "" : '<button class="fw-btn fw-btn--sm" type="button" data-wb="addattr">+ Add a spec</button>');
  }
  const attrRow = (k, v, i) => '<div class="wb-attr" data-i="' + i + '"><input class="fw-input" data-wbattr="k" placeholder="Name (e.g. Brand)" value="' + esc(k) + '"' + (W.locked ? " disabled" : "") + '><input class="fw-input" data-wbattr="v" placeholder="Value" value="' + esc(v) + '"' + (W.locked ? " disabled" : "") + ">" + (W.locked ? "" : '<button class="fw-icon-btn" type="button" data-wb="delattr" aria-label="Remove spec">&times;</button>') + "</div>";
  function suggHtml(f) {
    const s = W.sugg[f]; if (!s) return "";
    const before = show(f, W.cur[f]), after = show(f, s.value);
    return '<div class="wb-sugg" data-f="' + f + '"><div class="wb-sugg__h"><svg class="wb-ico" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/></svg><b>AI suggestion</b><small>Review every change before you accept</small></div><div class="wb-sugg__d">' + (same(before, after) ? '<span class="fw-muted">No change suggested. It already reads well.</span>' : diff(before, after)) + "</div>" + (s.notes && s.notes.length ? '<ul class="wb-sugg__n">' + s.notes.map(n => "<li>" + esc(n) + "</li>").join("") + "</ul>" : "") +
      '<div class="wb-sugg__b"><button class="fw-btn fw-btn--primary fw-btn--sm" type="button" data-wb="accept" data-f="' + f + '">Accept</button><button class="fw-btn fw-btn--sm" type="button" data-wb="dismiss" data-f="' + f + '">Dismiss</button></div></div>';
  }
  function fieldCard(f, label) {
    const changed = !same(W.orig[f], W.cur[f]), busy = W.busy[f];
    return '<div class="wb-field' + (changed ? " is-changed" : "") + '" id="wbf-' + f + '" data-f="' + f + '"><div class="wb-field__h"><label>' + esc(label) + (changed ? ' <span class="fw-pill fw-pill--info">Edited</span>' : "") + "</label>" + (W.locked ? "" : '<span class="wb-field__a">' + (changed ? '<button class="fw-btn fw-btn--ghost fw-btn--sm" type="button" data-wb="reset" data-f="' + f + '">Undo</button>' : "") + '<button class="fw-btn fw-btn--sm wb-ai" type="button" data-wb="ai" data-f="' + f + '"' + (busy || W.insufficient || check().insufficient ? " disabled" : "") + ">" + (busy ? '<span class="wb-spin"></span> Working…' : "Improve") + "</button></span>") + "</div>" + fieldInput(f) +
      (W.note[f] ? '<p class="wb-msg">' + esc(W.note[f]) + "</p>" : "") + suggHtml(f) + (changed ? '<details class="wb-orig"><summary>What the seller wrote</summary><div>' + esc(show(f, W.orig[f]) || "(empty)").replace(/\n/g, "<br>") + "</div></details>" : "") + "</div>";
  }
  function html() {
    setTimeout(loadVoiceAudio, 0);
    const r = check(), blocked = r.insufficient;
    return '<div class="ops-sec wb"><h3>Listing workbench</h3><div id="wbScore">' + scoreHtml() + "</div>" +
      (W.locked ? '<div class="fw-note fw-note--warn">You can read this listing, but editing is locked while a teammate holds it.</div>' :
        '<div class="wb-tools"><div class="wb-tools__l"><b>AI helper</b><small>' + (blocked ? "Switched off: the seller didn't give enough to work with." : "Rephrases the seller's own words. It never invents facts, and never touches price, stock or photos.") + '</small></div><label class="wb-tone">Tone <select class="fw-select" id="wbTone"><option value="clear"' + (W.tone === "clear" ? " selected" : "") + '>Clear</option><option value="friendly"' + (W.tone === "friendly" ? " selected" : "") + '>Friendly</option><option value="professional"' + (W.tone === "professional" ? " selected" : "") + '>Professional</option></select></label><button class="fw-btn fw-btn--primary" type="button" data-wb="aiall"' + (blocked || W.busy.all ? " disabled" : "") + ">" + (W.busy.all ? '<span class="wb-spin"></span> Working…' : "Improve everything") + "</button></div>" +
        (blocked ? "" : '<p class="wb-skip fw-sub">Seller\'s info already good? Skip the AI and approve as it is.</p>')) +
      voiceHtml() + '<div class="wb-fields">' + FIELDS.map(f => fieldCard(f[0], f[1])).join("") + "</div>" +
      '<details class="wb-hist" id="wbHist"><summary>Edit history</summary><div id="wbHistBody"><span class="fw-muted">Loading…</span></div></details></div>';
  }


  /* ---------- the seller's voice description ---------- */
  const LANGNAME = { wolof: "Wolof", mandinka: "Mandinka", fula: "Fula" };
  const VSTATE = { submitted: ["Waiting for you", "warn"], in_review: ["In progress", "warn"], transcribed: ["Written down", "good"], needs_rerecord: ["Seller asked to re-record", "bad"] };
  function voiceHtml() {
    const ns = W.voice || []; if (!ns.length) return "";
    return '<div class="ops-sec wb-voice" id="wbVoice"><h3>Seller\'s voice description</h3><p class="fw-sub">This seller described the product by voice instead of typing. Listen, write down what they say, then put it into the description. After that you can use the AI helper to polish the wording.</p>' + ns.map(n => {
      const lang = LANGNAME[n.language] || n.language, done = n.status === "transcribed", redo = n.status === "needs_rerecord", st = VSTATE[n.status] || ["", ""], id = esc(n.id), busy = !!W.vbusy[n.id];
      const dis = W.locked || redo || busy ? " disabled" : "";
      return '<div class="wb-vn" data-vn="' + id + '"><div class="wb-vn__h"><span class="fw-pill fw-pill--accent">' + esc(lang) + '</span><span class="fw-pill fw-pill--' + st[1] + '">' + esc(st[0]) + "</span>" + (n.audio_seconds ? '<small>' + Math.floor(n.audio_seconds / 60) + ":" + String(n.audio_seconds % 60).padStart(2, "0") + "</small>" : "") + "</div>" +
        (n.audio_path ? '<audio controls preload="none" class="wb-vn__audio" data-vnaudio="' + id + '"></audio><p class="fw-sub" data-vnmsg="' + id + '">Loading the recording…</p>' : "") +
        (n.typed_text ? '<div class="fw-note"><b>The seller also typed:</b> ' + esc(n.typed_text) + "</div>" : "") +
        (redo ? '<div class="fw-note fw-note--warn">You asked the seller to record again' + (n.reviewer_note ? ": " + esc(n.reviewer_note) : "") + ". Nothing to do until they send a new one.</div>" :
          '<label class="wb-vn__l">What the seller says, written exactly in ' + esc(lang) + '<textarea class="fw-textarea" data-vntr="' + id + '" maxlength="4000" placeholder="Listen and type it here"' + dis + ">" + esc(n.transcript || n.ai_draft || "") + "</textarea></label>" +
          '<label class="wb-vn__l">The description for buyers, in English <small>(leave empty to use the text above)</small><textarea class="fw-textarea" data-vnen="' + id + '" maxlength="4000" placeholder="Clear English description of the item"' + dis + ">" + esc(n.english_text || "") + "</textarea></label>" +
          '<div class="wb-vn__b"><button class="fw-btn fw-btn--primary" type="button" data-wb="vn-use" data-id="' + id + '"' + dis + '>Put it in the description</button><button class="fw-btn" type="button" data-wb="vn-save" data-id="' + id + '"' + dis + '>Save draft</button>' +
          '<button class="fw-btn" type="button" data-wb="vn-ai" data-id="' + id + '"' + dis + '>AI draft (optional)</button><button class="fw-btn fw-btn--danger" type="button" data-wb="vn-redo" data-id="' + id + '"' + dis + '>Ask to re-record</button></div><small class="fw-sub">An AI draft is only a starting point for Wolof, Mandinka and Fula. Always listen and correct it.</small>') + "</div>";
    }).join("") + "</div>";
  }
  async function loadVoiceAudio() {
    for (const n of W.voice || []) {
      const a = document.querySelector('[data-vnaudio="' + n.id + '"]'); if (!a || !n.audio_path || a.src) continue;
      const msg = document.querySelector('[data-vnmsg="' + n.id + '"]');
      try { const { data, error } = await FW.client().storage.from("voice-notes").createSignedUrl(n.audio_path, 3600); if (error || !data) throw error || new Error("none"); a.src = data.signedUrl; if (msg) msg.remove(); }
      catch (e) { if (msg) msg.textContent = "Couldn't load the recording. Try again in a moment."; }
    }
  }
  const vnVals = id => ({ tr: (document.querySelector('[data-vntr="' + id + '"]') || {}).value || "", en: (document.querySelector('[data-vnen="' + id + '"]') || {}).value || "" });
  async function vnAct(a, id) {
    const n = (W.voice || []).find(x => x.id === id); if (!n || W.vbusy[id]) return; const v = vnVals(id);
    const review = (st, extra) => FW.rpc("voice_note_review", Object.assign({ p_id: id, p_status: st, p_transcript: v.tr, p_english: v.en }, extra || {}));
    const keep = () => { n.transcript = v.tr.trim() || n.transcript; n.english_text = v.en.trim() || null; };
    W.vbusy[id] = true;
    try {
      if (a === "vn-save") { await review("in_review"); keep(); n.status = "in_review"; FW.toast("Draft saved", "good"); }
      else if (a === "vn-use") {
        if (!v.tr.trim() && !v.en.trim()) throw new Error("Listen to the recording and write what is said first.");
        await review("transcribed", { p_transcript: v.tr.trim() || v.en.trim() }); keep(); n.transcript = v.tr.trim() || v.en.trim(); n.status = "transcribed";
        W.cur.description = (v.en.trim() || v.tr.trim()); W.note.description = "Filled in from the seller's voice description. Check it, then use the AI helper to improve the wording if you like.";
        FW.toast("Added to the description. Review it, then approve.", "good");
      }
      else if (a === "vn-ai") {
        const { data, error } = await FW.client().functions.invoke("juladirect-voice-transcribe", { body: { id } });
        if (error || !data) throw new Error("AI isn't connected yet. Listen and type it yourself."); if (data.error) throw new Error(data.error);
        const t = document.querySelector('[data-vntr="' + id + '"]'); if (t) t.value = data.draft || ""; n.ai_draft = data.draft || ""; try { await FW.rpc("voice_note_review", { p_id: id, p_status: "in_review", p_ai_draft: data.draft || "" }); } catch (e) { /* draft still on screen */ }
        FW.toast("AI draft added. Listen and correct it.", "info");
      }
      else if (a === "vn-redo") {
        const r = await FW.ask({ title: "Ask the seller to re-record", fields: [{ name: "note", label: "What should they fix?", type: "textarea", required: true, placeholder: "e.g. Too noisy, please speak slowly and closer to the phone", max: 400 }], confirm: "Send to seller" });
        if (!r || !String(r.note || "").trim()) { W.vbusy[id] = false; return; }
        await FW.rpc("voice_note_review", { p_id: id, p_status: "needs_rerecord", p_note: String(r.note).trim() }); n.status = "needs_rerecord"; n.reviewer_note = String(r.note).trim();
        FW.toast("The seller has been asked to record again", "good");
      }
    } catch (e) { FW.toast(FW.errText(e), "bad"); }
    W.vbusy[id] = false; repaintAll(); repaintScore();
  }

  /* ---------- state helpers ---------- */
  const dirty = () => FIELDS.some(f => !same(W.orig[f[0]], W.cur[f[0]]));
  const repaintScore = () => { const el = $("#wbScore"); if (el) el.innerHTML = scoreHtml(); API.onChange && API.onChange(); };
  function repaintField(f) { const el = $("#wbf-" + f); if (!el) return; const t = document.createElement("div"); t.innerHTML = fieldCard(f, FIELDS.find(x => x[0] === f)[1]); el.replaceWith(t.firstChild); }
  function repaintAll() { const el = $(".wb"); if (!el) return; const t = document.createElement("div"); t.innerHTML = html(); el.replaceWith(t.firstChild); loadHist(); loadVoiceAudio(); API.onChange && API.onChange(); }

  async function prepare(d) {
    const it = d.item;
    let extra = {}; try { extra = (await FW.rpc("ops_listing_extra", { p_product_id: it.id })) || {}; } catch (e) { extra = {}; }
    try { const { data } = await FW.client().from("categories").select("id,name").order("name"); if (data && data.length) W.cats = data.map(c => [c.id, c.name || c.id]); } catch (e) { /* use built-in list */ }
    const attrs = extra.attributes && typeof extra.attributes === "object" && !Array.isArray(extra.attributes) ? extra.attributes : {};
    W.id = it.id; W.listing = { title: it.title, description: it.description, price: it.price, currency: it.currency, stock: it.stock, location: it.location, seller: { name: (d.seller || {}).name, verified: !!(d.seller || {}).store_verified } };
    W.photos = [it.main_image].concat(d.images || []).filter((x, i, a) => FW.safeUrl(x) && a.indexOf(x) === i).length;
    W.orig = { title: it.title || "", description: it.description || "", category_id: extra.category_id || it.category_id || "", condition: it.condition || "", attributes: clone(attrs) };
    try { const vn = await FW.rpc("ops_product_voice_notes", { p_product_id: it.id }); W.voice = Array.isArray(vn) ? vn : []; } catch (e) { W.voice = []; }
    W.vbusy = {};
    W.cur = clone(W.orig); W.sugg = {}; W.busy = {}; W.note = {}; W.aiUsed = false; W.insufficient = null; W.hist = null;
    if (W.orig.category_id && !W.cats.some(c => c[0] === W.orig.category_id)) W.cats = W.cats.concat([[W.orig.category_id, W.orig.category_id]]);
  }
  async function loadHist() {
    const box = $("#wbHistBody"); if (!box || !W.id) return;
    try { const rows = W.hist || (W.hist = await FW.rpc("ops_listing_edit_history", { p_product_id: W.id })); box.innerHTML = rows && rows.length ? '<ol class="fw-tl">' + rows.map(r => "<li><b>" + esc(r.editor || "Reviewer") + (r.ai_assisted ? ' <span class="fw-pill fw-pill--accent">AI-assisted</span>' : "") + "</b> changed " + esc((r.fields || []).join(", ") || "the listing") + (r.note ? " — " + esc(r.note) : "") + "<small>" + esc(FW.dayTime(r.created_at)) + "</small></li>").join("") + "</ol>" : '<span class="fw-muted">No edits yet.</span>'; }
    catch (e) { box.innerHTML = '<span class="fw-muted">History isn\'t available yet.</span>'; }
  }

  /* ---------- AI ---------- */
  const request = (mode, field) => ({ mode, field: field || null, fields: clone(W.cur), listing: Object.assign({ photos: W.photos }, W.listing), language: "en", tone: W.tone, instructions: "" });
  function parseAttr(t) { try { const o = typeof t === "string" ? JSON.parse(t) : t; return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch (e) { return null; } }
  function aiFail(e, f) {
    const msg = e && e.code === "NOT_CONNECTED" ? "AI isn't connected yet. Edit by hand for now." : FW.errText(e);
    if (f) { W.note[f] = msg; repaintField(f); } else FW.toast(msg, e && e.code === "NOT_CONNECTED" ? "warn" : "bad");
  }
  function insufficient(res) {
    W.insufficient = res.missing || []; W.note = {}; FW.toast("The AI says there isn't enough information. Reject and ask the seller.", "warn");
    if (res.missing && res.missing.length) { const el = $("#opsReason"); if (el && !el.value.trim()) el.value = "We couldn't approve this listing yet because it is missing: " + res.missing.join(", ") + ". Please add these details and submit it again."; }
    repaintAll();
  }
  async function ai(f) {
    if (W.busy[f] || check().insufficient) return; W.busy[f] = true; W.note[f] = ""; repaintField(f);
    try {
      const res = await window.JDOpsAI.enhance(request("field", f));
      W.busy[f] = false;
      if (res && res.insufficient) return insufficient(res);
      let val = res && (res.text != null ? res.text : res.value); if (f === "attributes") val = parseAttr(val);
      if (val == null || val === "") { W.note[f] = "The AI had no suggestion for this one."; return repaintField(f); }
      W.sugg[f] = { value: val, notes: res.notes || [] }; repaintField(f);
    } catch (e) { W.busy[f] = false; aiFail(e, f); }
  }
  async function aiAll() {
    if (W.busy.all || check().insufficient) return; W.busy.all = true; repaintAll();
    try {
      const res = await window.JDOpsAI.enhance(request("all"));
      W.busy.all = false;
      if (res && res.insufficient) return insufficient(res);
      const out = (res && res.fields) || {}; let n = 0;
      FIELDS.forEach(f => { let v = out[f[0]]; if (v == null) return; if (f[0] === "attributes") v = parseAttr(v); if (v == null) return; if (!same(show(f[0], v), show(f[0], W.cur[f[0]]))) { W.sugg[f[0]] = { value: v, notes: [] }; n++; } });
      if (res.notes && res.notes.length && n) { const first = Object.keys(W.sugg)[0]; if (first) W.sugg[first].notes = res.notes; }
      repaintAll(); FW.toast(n ? n + " suggestion" + (n === 1 ? "" : "s") + " ready to review" : "Nothing to change. This listing already reads well.", n ? "good" : "info");
    } catch (e) { W.busy.all = false; repaintAll(); aiFail(e); }
  }

  /* ---------- save ---------- */
  async function save(note) {
    if (!dirty()) return false;
    const ch = {}; FIELDS.forEach(f => { if (!same(W.orig[f[0]], W.cur[f[0]])) ch[f[0]] = f[0] === "attributes" ? Object.fromEntries(Object.entries(W.cur.attributes).filter(e => String(e[0]).trim() && String(e[1]).trim())) : W.cur[f[0]]; });
    const res = await FW.rpc("ops_edit_listing", { p_product_id: W.id, p_changes: ch, p_ai_assisted: W.aiUsed, p_note: note || null });
    if (res && (res.success === false || res.error)) throw new Error(res.error || "Couldn't save the changes.");
    W.orig = clone(W.cur); W.aiUsed = false; W.hist = null; repaintAll(); return true;
  }

  /* ---------- events (delegated once) ---------- */
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-wb]"); if (!t || !W.cur) return;
    const a = t.getAttribute("data-wb"), f = t.getAttribute("data-f");
    if (/^vn-/.test(a)) return vnAct(a, t.getAttribute("data-id"));
    if (a === "ai") return ai(f);
    if (a === "aiall") return aiAll();
    if (a === "accept") { const s = W.sugg[f]; if (!s) return; W.cur[f] = f === "attributes" ? clone(s.value) : s.value; delete W.sugg[f]; W.aiUsed = true; W.note[f] = ""; repaintField(f); return repaintScore(); }
    if (a === "dismiss") { delete W.sugg[f]; return repaintField(f); }
    if (a === "reset") { W.cur[f] = clone({ v: W.orig[f] }).v; delete W.sugg[f]; repaintField(f); return repaintScore(); }
    if (a === "addattr") { W.cur.attributes = W.cur.attributes || {}; let k = "New spec", n = 1; while (k in W.cur.attributes) k = "New spec " + (++n); W.cur.attributes[k] = ""; repaintField("attributes"); const ins = document.querySelectorAll('#wbAttrs [data-wbattr="k"]'); if (ins.length) { const l = ins[ins.length - 1]; l.focus(); l.select(); } return; }
    if (a === "delattr") { const row = t.closest(".wb-attr"), key = row.querySelector('[data-wbattr="k"]').value; delete W.cur.attributes[key]; repaintField("attributes"); return repaintScore(); }
    if (a === "prefill") { const el = $("#opsReason"); if (el) { el.value = rejectReason(); el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); } }
  });
  document.addEventListener("input", e => {
    const t = e.target; if (!W.cur) return;
    const f = t.getAttribute && t.getAttribute("data-wbin");
    if (f) { W.cur[f] = t.value; if (f === "description") { const c = $("#wbCount"); if (c) c.textContent = t.value.length + " / 4000"; } clearTimeout(input.t); input.t = setTimeout(() => { repaintScore(); const card = $("#wbf-" + f); if (card) card.classList.toggle("is-changed", !same(W.orig[f], W.cur[f])); }, 250); }
    if (t.getAttribute && t.getAttribute("data-wbattr")) { const o = {}; document.querySelectorAll("#wbAttrs .wb-attr").forEach(r => { const k = r.querySelector('[data-wbattr="k"]').value, v = r.querySelector('[data-wbattr="v"]').value; o[k] = v; }); W.cur.attributes = o; clearTimeout(input.t); input.t = setTimeout(repaintScore, 300); }
  });
  const input = {};
  document.addEventListener("change", e => { if (e.target.id === "wbTone") W.tone = e.target.value; if (e.target.getAttribute && e.target.getAttribute("data-wbin") && /^(category_id|condition)$/.test(e.target.getAttribute("data-wbin"))) { const f = e.target.getAttribute("data-wbin"); repaintField(f); repaintScore(); } });

  const API = {
    prepare, html, save, dirty, check, rejectReason, onChange: null,
    lock(v) { W.locked = !!v; },
    state: W
  };
  window.OpsWB = API;
})();
