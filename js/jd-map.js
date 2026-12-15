/* =========================================================
   JulaDirect Map: a self-contained SVG map of Greater Banjul and the West Coast.
   No tiles, no network, no API key, so it works offline and loads instantly on a phone.
   The coast, river and roads are a simplified drawing built from approximate coordinates (not a survey).
   Pins, couriers and distances use real latitude / longitude. When an address has no coordinates
   the map falls back to the centre of its service area and says so.

   API
     JDMap.AREAS, JDMap.resolve(lat, lng, areaName)  -> {lat,lng,approx} | null
     JDMap.km(a, b), JDMap.route(a, b)               -> {pts:[[lat,lng]..], km}
     JDMap.eta(km, opts)                             -> minutes
     JDMap.fmtKm(km), JDMap.fmtEta(min)
     JDMap.create(host, opts)                        -> map instance
        .set({pins, route, courier, zones, fit, legs})  courier: {lat,lng,heading,acc}
     .setMode('north'|'heading')  heading-up turns the map with the courier's compass heading     pins: [{id,lat,lng,kind,label,sub,fee,selected}]
        .recenter()  .destroy()
   ========================================================= */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const LAT_TOP = 13.52, LNG_LEFT = -16.84, K = 3200, COS = Math.cos(13.36 * Math.PI / 180);
  const W = (16.84 - 16.50) * COS * K, H = (13.52 - 13.20) * K;
  const px = (lng) => (lng - LNG_LEFT) * COS * K;
  const py = (lat) => (LAT_TOP - lat) * K;
  const ok = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));

  /* The six service areas plus a few well known places used for orientation. */
  const AREAS = {
    "Banjul": { lat: 13.4549, lng: -16.5790, r: 1.6 }, "Serrekunda": { lat: 13.4383, lng: -16.6781, r: 2.2 },
    "Bakau": { lat: 13.4780, lng: -16.6817, r: 1.3 }, "Kololi": { lat: 13.4417, lng: -16.7122, r: 1.4 },
    "Fajara": { lat: 13.4650, lng: -16.6930, r: 1.2 }, "Brikama": { lat: 13.2714, lng: -16.6494, r: 2.4 }
  };
  const PLACES = [
    ["Banjul", 13.4549, -16.5790, 1], ["Serrekunda", 13.4383, -16.6781, 1], ["Bakau", 13.4780, -16.6817, 1], ["Fajara", 13.4650, -16.6930, 1],
    ["Kololi", 13.4417, -16.7122, 1], ["Brikama", 13.2714, -16.6494, 1], ["Brufut", 13.3930, -16.7500, 2], ["Airport", 13.3380, -16.6520, 2],
    ["Barra", 13.4833, -16.5500, 2], ["Denton Bridge", 13.4490, -16.6085, 3]
  ];
  /* Land outline, Atlantic coast from the south, round Cape Point, along the river mouth. [lat,lng] */
  const LAND = [[13.18, -16.84], [13.20, -16.765], [13.25, -16.775], [13.28, -16.782], [13.33, -16.792], [13.37, -16.777], [13.395, -16.766], [13.415, -16.736],
    [13.435, -16.722], [13.455, -16.704], [13.468, -16.696], [13.482, -16.686], [13.490, -16.678], [13.487, -16.664], [13.481, -16.644], [13.475, -16.626], [13.470, -16.608],
    [13.468, -16.592], [13.466, -16.578], [13.458, -16.563], [13.446, -16.560], [13.432, -16.553], [13.424, -16.532], [13.426, -16.50], [13.18, -16.50]];
  const BANJUL_CREEK = [[13.466, -16.606], [13.456, -16.612], [13.447, -16.606], [13.441, -16.593]];   /* Oyster Creek / Tanbi */
  const WETLAND = [[13.470, -16.640], [13.468, -16.612], [13.452, -16.614], [13.436, -16.606], [13.432, -16.628], [13.440, -16.652], [13.456, -16.650]];
  const SERREKUNDA = [13.4383, -16.6781], FAJARA = [13.4650, -16.6930], KOLOLI = [13.4417, -16.7122], BAKAU = [13.4780, -16.6817], BANJUL = [13.4549, -16.5790];
  const JUNC = [13.4150, -16.6780];
  const ROADS = [
    { name: "Banjul Highway", major: 1, pts: [BANJUL, [13.4535, -16.5950], [13.4490, -16.6085], [13.4460, -16.6300], [13.4440, -16.6500], [13.4420, -16.6650], SERREKUNDA] },
    { name: "Kairaba Avenue", major: 1, pts: [SERREKUNDA, [13.4480, -16.6850], [13.4600, -16.6900], FAJARA] },
    { name: "Bakau Road", major: 0, pts: [FAJARA, [13.4720, -16.6880], BAKAU] },
    { name: "Senegambia Road", major: 1, pts: [SERREKUNDA, [13.4400, -16.6950], [13.4410, -16.7050], KOLOLI] },
    { name: "Coastal Road", major: 0, pts: [FAJARA, [13.4550, -16.7010], [13.4470, -16.7080], KOLOLI] },
    { name: "Brikama Highway", major: 1, pts: [SERREKUNDA, JUNC, [13.3900, -16.6600], [13.3560, -16.6530], [13.3380, -16.6520], [13.3000, -16.6500], [13.2714, -16.6494]] },
    { name: "Brufut Road", major: 0, pts: [JUNC, [13.4100, -16.7000], [13.4000, -16.7250], [13.3930, -16.7500]] },
    { name: "Kololi to Brufut", major: 0, pts: [KOLOLI, [13.4200, -16.7300], [13.3930, -16.7500]] }
  ];

  /* ---------- geometry ---------- */
  function km(a, b) {
    if (!a || !b) return null;
    const R = 6371, d2r = Math.PI / 180, dLat = (b.lat - a.lat) * d2r, dLng = (b.lng - a.lng) * d2r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b) {
    const d2r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * d2r) * Math.cos(b.lat * d2r);
    const x = Math.cos(a.lat * d2r) * Math.sin(b.lat * d2r) - Math.sin(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.cos((b.lng - a.lng) * d2r);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function resolve(lat, lng, area) {
    if (ok(lat) && ok(lng) && Math.abs(Number(lat)) > 0.001) return { lat: Number(lat), lng: Number(lng), approx: false };
    const key = Object.keys(AREAS).find(k => String(area || "").toLowerCase().indexOf(k.toLowerCase()) > -1);
    return key ? { lat: AREAS[key].lat, lng: AREAS[key].lng, approx: true, area: key } : null;
  }
  function areaOf(text) { const t = String(text || "").toLowerCase(); return Object.keys(AREAS).find(k => t.indexOf(k.toLowerCase()) > -1) || ""; }

  /* ---------- road graph ---------- */
  const NODES = [], EDGES = [], idx = {};
  const nk = (p) => p[0].toFixed(4) + "," + p[1].toFixed(4);
  function node(p) { const k = nk(p); if (idx[k] == null) { idx[k] = NODES.length; NODES.push({ lat: p[0], lng: p[1] }); EDGES.push([]); } return idx[k]; }
  ROADS.forEach(r => { for (let i = 1; i < r.pts.length; i++) { const a = node(r.pts[i - 1]), b = node(r.pts[i]), d = km(NODES[a], NODES[b]); EDGES[a].push([b, d, r.name]); EDGES[b].push([a, d, r.name]); } });
  function nearest(p) { let best = 0, bd = 1e9; NODES.forEach((n, i) => { const d = km(p, n); if (d < bd) { bd = d; best = i; } }); return [best, bd]; }
  function route(a, b) {
    if (!a || !b) return { pts: [], km: 0, steps: [] };
    const direct = km(a, b), [sa, da] = nearest(a), [sb, db] = nearest(b);
    if (direct < 0.35 || (da + db) > direct * 1.4 + 0.8 && direct < 3) return { pts: [[a.lat, a.lng], [b.lat, b.lng]], km: direct * 1.25, steps: [] };
    const dist = NODES.map(() => 1e9), prev = NODES.map(() => -1), pname = NODES.map(() => ""), done = NODES.map(() => false); dist[sa] = 0;
    for (let n = 0; n < NODES.length; n++) {
      let u = -1; for (let i = 0; i < NODES.length; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] >= 1e9) break; done[u] = true;
      EDGES[u].forEach(([v, w, nm]) => { if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; pname[v] = nm; } });
    }
    const path = []; for (let c = sb; c !== -1; c = prev[c]) { path.unshift(c); if (c === sa) break; }
    if (path[0] !== sa) return { pts: [[a.lat, a.lng], [b.lat, b.lng]], km: direct * 1.3, steps: [] };
    const out = [[a.lat, a.lng]].concat(path.map(i => [NODES[i].lat, NODES[i].lng]), [[b.lat, b.lng]]);
    const steps = [];
    for (let i = 1; i < path.length; i++) { const nm = pname[path[i]], seg = km(NODES[path[i - 1]], NODES[path[i]]); if (steps.length && steps[steps.length - 1].road === nm) steps[steps.length - 1].km += seg; else steps.push({ road: nm, km: seg }); }
    return { pts: out, km: da * 1.3 + dist[sb] + db * 1.3, steps };
  }
  function eta(distKm, o) { o = o || {}; const speed = Math.max(8, Math.min(45, o.speed || 24)); return Math.max(1, Math.round(distKm / speed * 60 + (o.buffer || 0))); }
  const fmtKm = (v) => v == null ? "" : v < 1 ? Math.max(10, Math.round(v * 100) * 10) + " m" : (v < 10 ? v.toFixed(1) : Math.round(v)) + " km";
  const fmtEta = (m) => m == null ? "" : m < 1 ? "Arriving" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";

  /* ---------- drawing helpers ---------- */
  const el = (n, a, kids) => { const e = document.createElementNS(NS, n); for (const k in (a || {})) e.setAttribute(k, a[k]); (kids || []).forEach(c => e.appendChild(c)); return e; };
  const pts = (arr) => arr.map(p => px(p[1]).toFixed(1) + "," + py(p[0]).toFixed(1)).join(" ");
  const d = (arr) => "M" + arr.map(p => px(p[1]).toFixed(1) + " " + py(p[0]).toFixed(1)).join("L");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const GLYPH = {
    store: "M-5.5 -30.5h11l1.6 3.4v8.8h-14.2v-8.8zM-4 -30.5v-1.7h8v1.7",
    home: "M0 -33l8 6.6v8.2h-5v-5h-6v5h-5v-8.2z",
    flag: "M-4 -18v-14h9l-2 4 2 4h-7"
  };

  function create(host, o) {
    o = o || {};
    host.classList.add("jdm"); host.innerHTML = "";
    const svg = el("svg", { class: "jdm__svg", role: "img", "aria-label": o.label || "JulaDirect map", preserveAspectRatio: "xMidYMid slice" });
    const defs = el("defs", {}, [el("pattern", { id: "jdmHatch", width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, [el("line", { x1: 0, y1: 0, x2: 0, y2: 8, class: "jdm__hatch" })]),
      el("radialGradient", { id: "jdmCone", cx: "50%", cy: "100%", r: "100%" }, [el("stop", { offset: "0", "stop-color": "#0b6bff", "stop-opacity": ".55" }), el("stop", { offset: "1", "stop-color": "#0b6bff", "stop-opacity": "0" })])]);
    const gRot = el("g"), gBase = el("g"), gZones = el("g"), gRoute = el("g"), gPins = el("g"), gMe = el("g"), gEdge = el("g");
    [gBase, gZones, gRoute].forEach(g => gRot.appendChild(g)); [defs, gRot, gPins, gMe, gEdge].forEach(g => svg.appendChild(g));
    host.appendChild(svg);

    /* static base layer (lives inside the rotating group) */
    gBase.appendChild(el("rect", { class: "jdm__sea", x: -2500, y: -2500, width: W + 5000, height: H + 5000 }));
    gBase.appendChild(el("polygon", { class: "jdm__land", points: pts(LAND) }));
    gBase.appendChild(el("polygon", { class: "jdm__wet", points: pts(WETLAND), fill: "url(#jdmHatch)" }));
    gBase.appendChild(el("path", { class: "jdm__creek", d: d(BANJUL_CREEK), "vector-effect": "non-scaling-stroke" }));
    ROADS.forEach(r => gBase.appendChild(el("path", { class: "jdm__road-c" + (r.major ? " is-major" : ""), d: d(r.pts), "vector-effect": "non-scaling-stroke" })));
    ROADS.forEach(r => gBase.appendChild(el("path", { class: "jdm__road" + (r.major ? " is-major" : ""), d: d(r.pts), "vector-effect": "non-scaling-stroke" })));
    /* labels stay upright: they are outside the rotating group and re-positioned on every frame */
    const labels = PLACES.map(p => { const t = el("text", { class: "jdm__lbl jdm__lbl--" + p[3] }); t.textContent = p[0]; gEdge.parentNode.insertBefore(t, gPins); return { t, lvl: p[3], x: px(p[2]), y: py(p[1]) }; });
    [["Atlantic Ocean", 13.40, -16.815], ["River Gambia", 13.478, -16.535]].forEach(w => { const t = el("text", { class: "jdm__water" }); t.textContent = w[0]; gEdge.parentNode.insertBefore(t, gPins); labels.push({ t, lvl: 0, x: px(w[2]), y: py(w[1]), water: 1 }); });

    /* view: centre + width in world units; rot = bearing that points to the top of the screen */
    let view = { cx: W * 0.52, cy: H * 0.45, w: W * 0.6 }, follow = true, mode = o.mode === "heading" ? "heading" : "north", rot = 0, rotTarget = 0, rraf = 0, raf = 0, cur = null;
    let state = { pins: [], route: null, courier: null, zones: [], fit: "all" }, size = { w: 360, h: 300 };
    const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const kk = () => view.w / size.w;
    const phi = () => -rot * Math.PI / 180;
    function rp(x, y) { const f = phi(), c = Math.cos(f), s = Math.sin(f), dx = x - view.cx, dy = y - view.cy; return [view.cx + dx * c - dy * s, view.cy + dx * s + dy * c]; }
    function insets() { const v = typeof o.insets === "function" ? o.insets() : null; return Object.assign({ top: 0, bottom: 0, left: 0, right: 0 }, v || {}); }

    function apply() {
      const h = view.w * size.h / size.w, k = kk();
      svg.setAttribute("viewBox", (view.cx - view.w / 2).toFixed(1) + " " + (view.cy - h / 2).toFixed(1) + " " + view.w.toFixed(1) + " " + h.toFixed(1));
      gRot.setAttribute("transform", "rotate(" + (-rot).toFixed(2) + " " + view.cx.toFixed(1) + " " + view.cy.toFixed(1) + ")");
      svg.style.setProperty("--jdm-k", k.toFixed(4));
      const zoom = 1 / k;
      labels.forEach(l => {
        const q = rp(l.x, l.y), near = !l.water && nearPin(l, q, k);
        l.t.setAttribute("x", q[0].toFixed(1)); l.t.setAttribute("y", q[1].toFixed(1));
        l.t.style.display = (!near && (l.water || l.lvl === 1 || (l.lvl === 2 && zoom > 0.42) || (l.lvl === 3 && zoom > 0.85))) ? "" : "none";
        l.t.setAttribute("font-size", ((l.water ? 11 : 12.5) * k).toFixed(2)); l.t.setAttribute("stroke-width", (3.5 * k).toFixed(2));
      });
      drawDynamic(); updateUi();
    }
    function nearPin(l, q, k) {
      const lim = 44 * k, list = state.pins.map(p => rp(px(p.lng), py(p.lat))); const c = cur || state.courier; if (c) list.push(rp(px(c.lng), py(c.lat)));
      return list.some(t => Math.abs(t[0] - q[0]) < lim * 1.6 && Math.abs(t[1] - q[1]) < lim);
    }

    /* ---- fitting ---- */
    function fitTo(points, pad) {
      if (!points.length) return;
      let a = 1e9, b = -1e9, c = 1e9, e = -1e9; points.forEach(p => { const x = px(p.lng), y = py(p.lat); a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); e = Math.max(e, y); });
      const pw = Math.max(b - a, 90), ph = Math.max(e - c, 90), padK = pad || 1.5;
      const ins = insets(), vw = Math.max(120, size.w - ins.left - ins.right), vh = Math.max(120, size.h - ins.top - ins.bottom);
      view.w = Math.max(pw * padK * size.w / vw, ph * padK * size.w / vh, 140); view.w = Math.min(view.w, W * 1.1);
      const k = view.w / size.w;
      view.cx = (a + b) / 2 - (ins.left - ins.right) / 2 * k; view.cy = (c + e) / 2 - (ins.top - ins.bottom) / 2 * k;
    }
    /* Navigation view: courier sits low on the screen, the road ahead fills the screen, the map turns with the heading. */
    function navFit() {
      const c = cur || state.courier; if (!c) return false;
      const tgt = state.pins.find(p => p.focus), ins = insets();
      const vw = Math.max(120, size.w - ins.left - ins.right), vh = Math.max(120, size.h - ins.top - ins.bottom);
      const dist = tgt ? Math.hypot(px(tgt.lng) - px(c.lng), py(tgt.lat) - py(c.lat)) : 0;
      if (!o.keepZoom || !view.nav) { view.w = Math.max(105, Math.min(520, dist ? dist * 1.3 * size.w / (vh * 0.62) : 150)); view.nav = true; }
      const k = view.w / size.w, dxPx = ins.left + vw / 2 - size.w / 2, dyPx = ins.top + vh * 0.68 - size.h / 2;
      const f = phi(), cs = Math.cos(-f), sn = Math.sin(-f), wx = (dxPx * cs - dyPx * sn) * k, wy = (dxPx * sn + dyPx * cs) * k;
      view.cx = px(c.lng) - wx; view.cy = py(c.lat) - wy; return true;
    }
    function autoFit() {
      const s = state, P = [];
      if (mode === "heading" && navFit()) return;
      view.nav = false;
      if (s.fit === "courier" && s.courier) { P.push(s.courier); const next = s.pins.find(p => p.focus); if (next) P.push(next); }
      else { s.pins.forEach(p => P.push(p)); if (s.courier) P.push(s.courier); if (s.route && s.route.length) s.route.forEach(r => P.push({ lat: r[0], lng: r[1] })); }
      if (!P.length) { view = { cx: W * 0.5, cy: H * 0.42, w: W * 0.58 }; return; }
      if (P.length === 1) { const ins = insets(), k = Math.min(view.w, 320) / size.w; view.w = Math.min(view.w, 320); view.cx = px(P[0].lng) - (ins.left - ins.right) / 2 * k; view.cy = py(P[0].lat) - (ins.top - ins.bottom) / 2 * k; return; }
      fitTo(P, s.fit === "courier" ? 1.9 : 1.55);
    }
    function animRot() {
      cancelAnimationFrame(rraf);
      if (reduce()) { rot = rotTarget; if (follow) autoFit(); apply(); return; }
      const step = () => {
        const dlt = ((rotTarget - rot + 540) % 360) - 180;
        if (Math.abs(dlt) < 0.35) rot = rotTarget; else rot = (rot + dlt * 0.16 + 360) % 360;
        if (follow) autoFit(); apply();
        if (rot !== rotTarget) rraf = requestAnimationFrame(step);
      };
      rraf = requestAnimationFrame(step);
    }

    /* ---- drawing ---- */
    function pinEl(p, k) {
      const q = rp(px(p.lng), py(p.lat)), g = el("g", { class: "jdm__pin jdm__pin--" + p.kind + (p.selected ? " is-sel" : "") + (p.approx ? " is-approx" : ""), transform: "translate(" + q[0].toFixed(1) + " " + q[1].toFixed(1) + ") scale(" + (k * (p.selected ? 1.18 : 1)).toFixed(4) + ")", "data-id": p.id || "" });
      if (p.kind === "job") {
        const t = p.fee || "Job", w = Math.max(44, t.length * 7.4 + 16);
        g.appendChild(el("rect", { class: "jdm__bubble", x: -w / 2, y: -34, width: w, height: 24, rx: 12 }));
        g.appendChild(el("path", { class: "jdm__bubble-tip", d: "M-5 -11.5h10l-5 8z" }));
        const tx = el("text", { class: "jdm__bubble-t", x: 0, y: -17.4 }); tx.textContent = t; g.appendChild(tx);
      } else {
        g.appendChild(el("ellipse", { class: "jdm__shadow", cx: 0, cy: 1, rx: 8, ry: 3 }));
        g.appendChild(el("path", { class: "jdm__tear", d: "M0 0C-9-12-15-19-15-28a15 15 0 1 1 30 0c0 9-6 16-15 28z" }));
        g.appendChild(el("path", { class: "jdm__glyph", d: GLYPH[p.kind === "drop" ? "home" : p.kind === "store" ? "store" : "flag"] }));
      }
      if (p.label) { const t = el("text", { class: "jdm__plbl", x: 0, y: p.kind === "job" ? 14 : 15 }); t.textContent = p.label; g.appendChild(t); }
      if (o.onPin && p.id) { g.style.cursor = "pointer"; g.addEventListener("click", ev => { ev.stopPropagation(); o.onPin(p); }); }
      return g;
    }
    function edgeArrow(p, k, c) {
      /* a pin that is off screen gets an arrow on the edge of the map pointing to it, with the distance */
      const ins = insets(), q = rp(px(p.lng), py(p.lat)), X = size.w / 2 + (q[0] - view.cx) / k, Y = size.h / 2 + (q[1] - view.cy) / k, m = 26;
      const x0 = ins.left + m, x1 = size.w - ins.right - m, y0 = ins.top + m, y1 = size.h - ins.bottom - m;
      if (X >= x0 && X <= x1 && Y >= y0 && Y <= y1) return null;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, dx = X - cx, dy = Y - cy, t = Math.min(dx ? (dx > 0 ? (x1 - cx) / dx : (x0 - cx) / dx) : 1e9, dy ? (dy > 0 ? (y1 - cy) / dy : (y0 - cy) / dy) : 1e9);
      const ex = cx + dx * t, ey = cy + dy * t, ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      const g = el("g", { class: "jdm__edge", transform: "translate(" + (view.cx + (ex - size.w / 2) * k).toFixed(1) + " " + (view.cy + (ey - size.h / 2) * k).toFixed(1) + ") scale(" + k.toFixed(4) + ")" });
      g.appendChild(el("circle", { r: 19, class: "jdm__edge-c" })); g.appendChild(el("path", { d: "M0 -9l8 12h-16z", class: "jdm__edge-a", transform: "rotate(" + ang.toFixed(0) + ")" }));
      if (c) { const t2 = el("text", { class: "jdm__edge-t", x: 0, y: 34 }); t2.textContent = fmtKm(km(c, p)); g.appendChild(t2); }
      return g;
    }
    function drawDynamic() {
      const k = kk(), c = cur || state.courier;
      gZones.innerHTML = ""; gRoute.innerHTML = ""; gPins.innerHTML = ""; gMe.innerHTML = ""; gEdge.innerHTML = "";
      (state.zones || []).forEach(z => gZones.appendChild(el("circle", { class: "jdm__zone" + (z.tone ? " is-" + z.tone : ""), cx: px(z.lng), cy: py(z.lat), r: (z.r || 0.5) * K / 111.32 })));
      if (state.route && state.route.length > 1) {
        const dd = d(state.route);
        gRoute.appendChild(el("path", { class: "jdm__route-c", d: dd, "vector-effect": "non-scaling-stroke" }));
        gRoute.appendChild(el("path", { class: "jdm__route", d: dd, "vector-effect": "non-scaling-stroke" }));
      }
      (state.legs || []).forEach(l => { if (l && l.length > 1) gRoute.appendChild(el("path", { class: "jdm__leg", d: d(l), "vector-effect": "non-scaling-stroke" })); });
      state.pins.slice().sort((a, b) => (a.selected ? 1 : 0) - (b.selected ? 1 : 0)).forEach(p => gPins.appendChild(pinEl(p, k)));
      state.pins.filter(p => p.focus).forEach(p => { const e = edgeArrow(p, k, c); if (e) gEdge.appendChild(e); });
      if (c) {
        const q = rp(px(c.lng), py(c.lat)), hd = (c.heading || 0) - rot, g = el("g", { class: "jdm__me", transform: "translate(" + q[0].toFixed(1) + " " + q[1].toFixed(1) + ")" });
        if (c.acc && c.acc > 25 && c.acc < 600) g.appendChild(el("circle", { class: "jdm__acc", r: (c.acc / 1000 * K / 111.32).toFixed(1) }));
        const m = el("g", { transform: "scale(" + k.toFixed(4) + ")" });
        m.appendChild(el("path", { class: "jdm__cone", d: "M0 0L-34-62A70 70 0 0 1 34-62z", transform: "rotate(" + hd.toFixed(1) + ")" }));
        m.appendChild(el("circle", { class: "jdm__pulse", r: 18 })); m.appendChild(el("circle", { class: "jdm__me-d", r: 11 }));
        m.appendChild(el("path", { class: "jdm__me-a", d: "M0 -7l5.5 9-5.5-2.6-5.5 2.6z", transform: "rotate(" + hd.toFixed(1) + ")" }));
        g.appendChild(m); gMe.appendChild(g);
      }
    }
    function tween(to) {
      cancelAnimationFrame(raf);
      if (!cur || km(cur, to) > 2 || reduce()) { cur = { lat: to.lat, lng: to.lng, heading: to.heading, acc: to.acc }; return; }
      const from = { lat: cur.lat, lng: cur.lng }, t0 = performance.now(), dur = 1400;
      (function step(t) { const f = Math.min(1, (t - t0) / dur), e = f * (2 - f); cur = { lat: from.lat + (to.lat - from.lat) * e, lng: from.lng + (to.lng - from.lng) * e, heading: to.heading, acc: to.acc }; if (follow && mode === "heading") autoFit(); apply(); if (f < 1) raf = requestAnimationFrame(step); })(t0);
    }

    /* ---- gestures ---- */
    const ptr = new Map(); let lastPinch = 0;
    svg.addEventListener("pointerdown", e => { svg.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    svg.addEventListener("pointermove", e => {
      const p = ptr.get(e.pointerId); if (!p) return;
      if (ptr.size === 1) {
        const k = kk(), dx = e.clientX - p.x, dy = e.clientY - p.y;
        if (Math.abs(dx) + Math.abs(dy) > 1) { follow = false; host.classList.add("is-free"); const f = phi(), c = Math.cos(f), s = Math.sin(f); view.cx -= (dx * c + dy * s) * k; view.cy -= (-dx * s + dy * c) * k; clampView(); apply(); }
      }
      p.x = e.clientX; p.y = e.clientY;
      if (ptr.size === 2) { const [a, b] = [...ptr.values()], dist = Math.hypot(a.x - b.x, a.y - b.y); if (lastPinch) zoomBy(lastPinch / dist); lastPinch = dist; }
    });
    const up = e => { ptr.delete(e.pointerId); lastPinch = 0; };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("wheel", e => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    function clampView() { view.cx = Math.max(-100, Math.min(W + 100, view.cx)); view.cy = Math.max(-100, Math.min(H + 100, view.cy)); }
    function zoomBy(f) { view.w = Math.max(90, Math.min(W * 1.25, view.w * f)); if (mode === "heading" && follow) { view.nav = true; o.keepZoom = true; } else { follow = false; host.classList.add("is-free"); } apply(); }

    /* ---- controls ---- */
    let cmpBtn = null, scaleEl = null;
    if (o.controls !== false) {
      const ctl = document.createElement("div"); ctl.className = "jdm__ctl";
      ctl.innerHTML = (o.compass ? '<button type="button" data-z="mode" class="jdm__cmp" aria-label="Rotate the map with your heading"><svg viewBox="0 0 24 24" aria-hidden="true"><g class="jdm__needle"><path d="M12 3l4 9h-8z" class="n"/><path d="M12 21l-4-9h8z" class="s"/></g></svg></button>' : "") +
        '<button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="out" aria-label="Zoom out">&minus;</button><button type="button" data-z="fit" aria-label="Centre the map" class="jdm__fit"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>';
      ctl.addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (!b) return; const z = b.getAttribute("data-z"); if (z === "in") zoomBy(1 / 1.35); else if (z === "out") zoomBy(1.35); else if (z === "mode") api.setMode(mode === "heading" ? "north" : "heading", true); else recenter(); });
      host.appendChild(ctl); cmpBtn = ctl.querySelector(".jdm__cmp");
    }
    scaleEl = document.createElement("div"); scaleEl.className = "jdm__scale"; scaleEl.innerHTML = "<i></i><b></b>"; host.appendChild(scaleEl);
    const note = document.createElement("div"); note.className = "jdm__note"; note.textContent = "JulaDirect map · simplified"; host.appendChild(note);
    function updateUi() {
      host.style.setProperty("--jdm-ins-b", Math.round(insets().bottom) + "px");   /* keep the buttons above any floating panel */
      if (cmpBtn) { cmpBtn.classList.toggle("is-on", mode === "heading"); cmpBtn.querySelector(".jdm__needle").style.transform = "rotate(" + (-rot).toFixed(1) + "deg)"; cmpBtn.setAttribute("aria-pressed", mode === "heading"); }
      const kmPerPx = kk() * 111.32 / K, nice = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find(v => v / kmPerPx >= 46) || 20, bar = scaleEl.firstChild;
      bar.style.width = (nice / kmPerPx).toFixed(0) + "px"; scaleEl.lastChild.textContent = nice < 1 ? Math.round(nice * 1000) + " m" : nice + " km";
    }

    function measure() { const r = host.getBoundingClientRect(); if (r.width > 20 && r.height > 20) { size = { w: r.width, h: r.height }; if (follow) autoFit(); apply(); } }
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null; if (ro) ro.observe(host); else window.addEventListener("resize", measure);
    function recenter() { follow = true; o.keepZoom = false; host.classList.remove("is-free"); autoFit(); apply(); }

    const api = {
      set(next) {
        const before = state.courier; state = Object.assign({}, state, next);
        if (next.courier && next.courier.lat != null) {
          if (before && next.courier.heading == null) next.courier.heading = bearing(before, next.courier);
          if (mode === "heading" && next.courier.heading != null) rotTarget = (next.courier.heading + 360) % 360;
          tween(state.courier);
        } else if (next.courier === null) { cur = null; if (mode === "heading") { rotTarget = 0; } }
        if (follow) autoFit();
        if (rot !== rotTarget) animRot(); else apply();
      },
      setMode(m, user) {
        mode = m === "heading" ? "heading" : "north"; follow = true; host.classList.remove("is-free"); o.keepZoom = false;
        const c = cur || state.courier; rotTarget = mode === "heading" && c ? ((c.heading || 0) + 360) % 360 : 0;
        host.classList.toggle("is-heading", mode === "heading"); animRot();
        if (o.onMode) o.onMode(mode, !!user);
      },
      recenter, destroy() { cancelAnimationFrame(raf); cancelAnimationFrame(rraf); if (ro) ro.disconnect(); host.innerHTML = ""; host.classList.remove("jdm", "is-free", "is-heading"); },
      get free() { return !follow; }, get mode() { return mode; }, get rotation() { return rot; }
    };
    if (mode === "heading") host.classList.add("is-heading");
    measure(); return api;
  }

  window.JDMap = { AREAS, PLACES, resolve, areaOf, km, bearing, route, eta, fmtKm, fmtEta, create, esc };
})();
