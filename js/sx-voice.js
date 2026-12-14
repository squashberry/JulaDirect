/* =========================================================
   Seller Studio: local-language voice descriptions (Wolof, Mandinka, Fula).
   The seller records or uploads a spoken description (and/or types it). A JulaDirect reviewer
   transcribes it, optionally starting from an AI draft, and the verified text is shown on the product page.
   Audio is private (bucket "voice-notes"). Mounted from the Add/Edit product page via SXVoice.mount / SXVoice.save.
   ========================================================= */
(function () {
  "use strict";
  const SX = window.SX;
  if (!SX || !SX.ui) return;
  const U = SX.ui, esc = U.esc, $ = U.$, $$ = U.$$, D = U.D;
  const LANGS = [["wolof", "Wolof", "Wolof"], ["mandinka", "Mandinka", "Mandinka"], ["fula", "Fula", "Pulaar"]];
  const MAX_SECONDS = 180, MAX_BYTES = 10 * 1024 * 1024;
  const STATUS = {
    submitted: ["Waiting for a reviewer", "warn"], in_review: ["A reviewer is working on it", "warn"],
    transcribed: ["Transcribed and verified", "good"], needs_rerecord: ["Please record again", "bad"]
  };
  const client = () => D.client(), uid = () => D.user().id;
  let host = null, product = null, active = "wolof", S = {}, rec = null;

  const pickMime = () => {
    if (!window.MediaRecorder) return "";
    return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || "";
  };
  const extOf = t => /mp4|m4a|aac/.test(t) ? "m4a" : /ogg/.test(t) ? "ogg" : /mpeg|mp3/.test(t) ? "mp3" : /wav/.test(t) ? "wav" : "webm";
  const mmss = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const st = l => (S[l] = S[l] || { blob: null, url: "", secs: 0, text: "", method: "ai", existing: null, dirty: false });

  function render() {
    const s = st(active), ex = s.existing;
    const tabs = LANGS.map(l => { const x = S[l[0]]; const has = x && (x.blob || x.existing || x.text); return '<button type="button" class="sxv-tab' + (l[0] === active ? " is-on" : "") + '" data-l="' + l[0] + '" aria-pressed="' + (l[0] === active) + '">' + esc(l[1]) + (has ? '<i class="sxv-dot"></i>' : "") + "</button>"; }).join("");
    const meta = LANGS.find(l => l[0] === active);
    const stBadge = ex && STATUS[ex.status] ? '<div class="sxv-status sxv-status--' + STATUS[ex.status][1] + '"><b>' + esc(STATUS[ex.status][0]) + "</b>" + (ex.status === "needs_rerecord" && ex.reviewer_note ? "<span>" + esc(ex.reviewer_note) + "</span>" : "") + (ex.status === "transcribed" && ex.transcript ? '<blockquote>' + esc(ex.transcript) + "</blockquote>" : "") + "</div>" : "";
    const hasAudio = !!(s.blob || (ex && ex.audio_path));
    const recording = !!rec;
    host.innerHTML = '<div class="sx-card__head"><div><h2>Describe it in your own language</h2><span class="sx-hint" style="margin:0">Speak it instead of typing. Optional.</span></div></div>' +
      '<div class="sx-card__body sxv">' +
      '<p class="sxv-lead">Buyers across The Gambia can read your product in <b>Wolof</b>, <b>Mandinka</b> or <b>Fula</b>. Record yourself describing it. A JulaDirect reviewer listens, writes it down and checks it before it is shown.</p>' +
      '<div class="sxv-tabs" role="group" aria-label="Language">' + tabs + "</div>" + stBadge +
      '<div class="sxv-rec' + (recording ? " is-rec" : "") + '">' +
        '<button type="button" class="sxv-mic" data-a="rec" aria-label="' + (recording ? "Stop recording" : "Record in " + meta[1]) + '"><svg viewBox="0 0 24 24">' + (recording ? '<rect x="7" y="7" width="10" height="10" rx="2"/>' : '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7"/>') + "</svg></button>" +
        '<div class="sxv-rec__txt"><b>' + (recording ? "Recording… <span id=\"sxvT\">0:00</span>" : s.blob ? "Recorded " + mmss(s.secs) : ex && ex.audio_path ? "A recording is saved" : "Tap to record in " + esc(meta[1])) + "</b><small>" + (recording ? "Tap the square to stop. Up to 3 minutes." : "Tell buyers what it is, its size or quantity, condition, and anything special.") + '</small>' +
        '<div class="sxv-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div></div>' +
      (s.url ? '<audio class="sxv-audio" controls src="' + esc(s.url) + '"></audio>' : "") +
      '<div class="sxv-row">' + (hasAudio && !recording ? '<button type="button" class="sx-btn sx-btn--sm" data-a="clear">Remove recording</button>' : "") +
        '<label class="sx-btn sx-btn--sm sxv-file">Upload an audio file<input type="file" accept="audio/*" id="sxvFile" hidden></label></div>' +
      '<label class="sx-field"><span>Or type it in ' + esc(meta[1]) + ' <small class="sx-hint" style="display:inline;margin:0">(optional)</small></span><textarea class="sx-textarea" id="sxvText" rows="3" maxlength="3000" placeholder="Write the description in ' + esc(meta[1]) + '">' + esc(s.text) + "</textarea></label>" +
      '<div class="sxv-method" role="radiogroup" aria-label="How should we transcribe it?">' +
        '<label class="' + (s.method === "ai" ? "is-on" : "") + '"><input type="radio" name="sxvM" value="ai"' + (s.method === "ai" ? " checked" : "") + '><span><b>AI draft, then a person checks</b><small>Faster. The reviewer corrects the draft. AI can make mistakes in these languages, so a person always has the last word.</small></span></label>' +
        '<label class="' + (s.method === "manual" ? "is-on" : "") + '"><input type="radio" name="sxvM" value="manual"' + (s.method === "manual" ? " checked" : "") + '><span><b>A person writes it from scratch</b><small>Slower, no AI involved.</small></span></label></div>' +
      '<p class="sx-hint sxv-priv">Your recording is private. Only JulaDirect reviewers can hear it. It is sent when you press <b>Submit for review</b>.</p></div>';
  }

  function stopTracks() { if (rec && rec.stream) rec.stream.getTracks().forEach(t => t.stop()); }
  async function toggleRec() {
    if (rec) { rec.mr.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return void U.toast("Recording isn't supported on this browser. Use “Upload an audio file” instead.", "bad");
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return void U.toast("We couldn't use the microphone. Allow microphone access, or upload an audio file instead.", "bad"); }
    const mime = pickMime(), mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), chunks = [], t0 = Date.now(), lang = active;
    rec = { mr, stream, t0 };
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      clearInterval(rec && rec.timer); stopTracks();
      const secs = Math.max(1, Math.round((Date.now() - t0) / 1000)), blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
      rec = null; const s = st(lang);
      if (blob.size > MAX_BYTES) { U.toast("That recording is too large. Keep it under 3 minutes.", "bad"); }
      else { if (s.url) URL.revokeObjectURL(s.url); s.blob = blob; s.secs = Math.min(secs, 300); s.url = URL.createObjectURL(blob); s.dirty = true; }
      render();
    };
    mr.start(); render();
    rec.timer = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000), el = $("#sxvT", host); if (el) el.textContent = mmss(sec); if (sec >= MAX_SECONDS && rec) rec.mr.stop(); }, 250);
  }

  function bind() {
    host.addEventListener("click", e => {
      const tab = e.target.closest("[data-l]"); if (tab) { if (rec) return void U.toast("Stop the recording first.", "bad"); st(active).text = ($("#sxvText", host) || {}).value || st(active).text; active = tab.getAttribute("data-l"); return void render(); }
      const a = e.target.closest("[data-a]"); if (!a) return;
      if (a.getAttribute("data-a") === "rec") toggleRec();
      if (a.getAttribute("data-a") === "clear") { const s = st(active); if (s.url) URL.revokeObjectURL(s.url); s.blob = null; s.url = ""; s.secs = 0; if (s.existing) { s.existing.audio_path = null; s.removeAudio = true; } s.dirty = true; render(); }
    });
    host.addEventListener("input", e => { if (e.target.id === "sxvText") { const s = st(active); s.text = e.target.value; s.dirty = true; } });
    host.addEventListener("change", e => {
      if (e.target.name === "sxvM") { st(active).method = e.target.value; st(active).dirty = true; $$(".sxv-method label", host).forEach(l => l.classList.toggle("is-on", l.querySelector("input").checked)); }
      if (e.target.id === "sxvFile") {
        const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
        if (!/^audio\//.test(f.type) && !/\.(m4a|mp3|wav|ogg|aac|webm|opus)$/i.test(f.name)) return void U.toast("Choose an audio file.", "bad");
        if (f.size > MAX_BYTES) return void U.toast("That audio file is over 10MB.", "bad");
        const s = st(active); if (s.url) URL.revokeObjectURL(s.url); s.blob = f; s.url = URL.createObjectURL(f); s.dirty = true;
        const a = new Audio(s.url); a.onloadedmetadata = () => { s.secs = Math.max(1, Math.min(300, Math.round(a.duration || 1))); render(); }; s.secs = 1; render();
      }
    });
  }

  async function mount(el, p) {
    host = el; product = p || {}; S = {}; active = "wolof"; rec = null;
    el.classList.add("sx-card", "sxv-card");
    if (product.id) {
      try {
        const { data } = await client().from("product_voice_notes").select("id,language,audio_path,audio_seconds,typed_text,method,status,transcript,reviewer_note").eq("product_id", product.id);
        (data || []).forEach(r => { const s = st(r.language); s.existing = r; s.text = r.typed_text || ""; s.method = r.method || "ai"; s.secs = r.audio_seconds || 0; });
        const first = LANGS.find(l => S[l[0]] && S[l[0]].existing); if (first) active = first[0];
      } catch (e) { /* table not created yet: the card still works for typing, saving will explain */ }
    }
    render(); bind();
  }

  /* Called after the product row exists. Returns {failed:[lang,...]} so the page can tell the seller. */
  async function save(pid) {
    const failed = []; if (!host) return { failed };
    const cur = $("#sxvText", host); if (cur) st(active).text = cur.value;
    if (rec) { try { rec.mr.stop(); } catch (e) { /* ignore */ } }
    for (const l of LANGS) {
      const s = S[l[0]]; if (!s || !s.dirty) continue;
      const text = (s.text || "").trim();
      if (s.existing && !s.blob && !text && s.removeAudio) { try { await client().rpc("seller_delete_voice_note", { p_id: s.existing.id }); } catch (e) { failed.push(l[1]); } continue; }
      if (!s.blob && !text && !(s.existing && s.existing.audio_path)) continue;
      try {
        let path = null;
        if (s.blob) {
          path = uid() + "/" + pid + "-" + l[0] + "-" + Date.now() + "." + extOf(s.blob.type || "");
          const up = await client().storage.from("voice-notes").upload(path, s.blob, { contentType: (s.blob.type || "audio/webm").split(";")[0], upsert: false });
          if (up.error) throw up.error;
        }
        const r = await client().rpc("seller_submit_voice_note", { p_product_id: pid, p_language: l[0], p_audio_path: path, p_seconds: path ? s.secs || null : null, p_typed_text: text || null, p_method: s.method });
        if (r.error) throw r.error;
      } catch (e) { console.warn("[Seller Studio] voice note:", l[0], e); failed.push(l[1]); }
    }
    return { failed };
  }
  const dirty = () => Object.values(S).some(s => s && s.dirty && (s.blob || (s.text || "").trim()));
  window.SXVoice = { mount, save, hasNew: dirty };
})();
