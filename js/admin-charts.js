/* Small dependency-free SVG charts for the admin console. Colours come from CSS variables, so light and dark both work. */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var N = function (n) { return Number(n) || 0; };
  var short = function (n) { n = N(n); return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k" : String(Math.round(n)); };
  var PAL = ["var(--blue)", "var(--green)", "var(--amber)", "#8a5cf6", "var(--red)", "#0ea5b7", "#d6409f", "var(--mute)"];

  /* Line / area chart. series: [{name, color, values:[n]}], labels: [string] */
  function line(o) {
    var labels = o.labels || [], S = o.series || [];
    if (!labels.length) return "";
    var W = o.width || (window.innerWidth < 600 ? 380 : 720), H = o.height || (window.innerWidth < 600 ? 200 : 220), P = { l: 44, r: 12, t: 12, b: 26 };
    var max = Math.max.apply(null, [1].concat(S.reduce(function (a, s) { return a.concat(s.values.map(N)); }, [])));
    var x = function (i) { return P.l + (labels.length === 1 ? (W - P.l - P.r) / 2 : i * (W - P.l - P.r) / (labels.length - 1)); };
    var y = function (v) { return P.t + (1 - N(v) / max) * (H - P.t - P.b); };
    var grid = [0, .5, 1].map(function (f) { return '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(max * f) + '" y2="' + y(max * f) + '" class="ap-grid"/><text x="' + (P.l - 6) + '" y="' + (y(max * f) + 4) + '" text-anchor="end" class="ap-ax">' + short(max * f) + "</text>"; }).join("");
    var step = Math.ceil(labels.length / 7);
    var ticks = labels.map(function (l, i) { return i % step ? "" : '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="ap-ax">' + esc(String(l).slice(5)) + "</text>"; }).join("");
    var paths = S.map(function (s, k) {
      var c = s.color || PAL[k % PAL.length];
      var d = s.values.map(function (v, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ");
      var area = o.area !== false && k === 0 ? '<path d="' + d + " L" + x(labels.length - 1).toFixed(1) + " " + (H - P.b) + " L" + x(0).toFixed(1) + " " + (H - P.b) + ' Z" fill="' + c + '" opacity=".12"/>' : "";
      return area + '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    }).join("");
    var hits = labels.map(function (l, i) {
      var tip = esc(l) + " · " + S.map(function (s) { return esc(s.name) + ": " + (o.fmt ? o.fmt(s.values[i]) : short(s.values[i])); }).join(" · ");
      return '<rect x="' + (x(i) - (W - P.l - P.r) / labels.length / 2).toFixed(1) + '" y="' + P.t + '" width="' + ((W - P.l - P.r) / labels.length).toFixed(1) + '" height="' + (H - P.t - P.b) + '" fill="transparent"><title>' + tip + "</title></rect>";
    }).join("");
    return '<svg class="ap-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.label || "Trend chart") + '">' + grid + ticks + paths + hits + "</svg>" + legend(S);
  }

  function legend(S) {
    if (S.length < 2) return "";
    return '<div class="ch-leg">' + S.map(function (s, k) { return '<span><i style="background:' + (s.color || PAL[k % PAL.length]) + '"></i>' + esc(s.name) + "</span>"; }).join("") + "</div>";
  }

  /* Horizontal bars. rows: [{k, v, sub}] */
  function bars(rows, fmt) {
    rows = rows || [];
    if (!rows.length) return "";
    var max = Math.max.apply(null, [1].concat(rows.map(function (r) { return N(r.v); })));
    return '<div class="ch-bars">' + rows.map(function (r, i) {
      return '<div class="ch-bar"><div class="ch-bar__top"><span>' + esc(r.k) + "</span><b>" + (fmt ? fmt(r.v) : short(r.v)) + (r.sub ? ' <small>' + esc(r.sub) + "</small>" : "") + '</b></div><div class="ch-bar__track"><i style="width:' + Math.max(2, N(r.v) / max * 100).toFixed(1) + "%;background:" + (r.color || PAL[i % PAL.length]) + '"></i></div></div>';
    }).join("") + "</div>";
  }

  /* Donut with a centre label. rows: [{k, v}] */
  function donut(rows, centre, sub) {
    rows = (rows || []).filter(function (r) { return N(r.v) > 0; });
    var tot = rows.reduce(function (a, r) { return a + N(r.v); }, 0);
    if (!tot) return "";
    var R = 56, C = 2 * Math.PI * R, off = 0;
    var segs = rows.map(function (r, i) {
      var len = N(r.v) / tot * C, el = '<circle cx="70" cy="70" r="' + R + '" fill="none" stroke="' + (r.color || PAL[i % PAL.length]) + '" stroke-width="18" stroke-dasharray="' + len.toFixed(2) + " " + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 70 70)"><title>' + esc(r.k) + ": " + short(r.v) + "</title></circle>";
      off += len; return el;
    }).join("");
    return '<div class="ch-donut"><svg viewBox="0 0 140 140" role="img" aria-label="' + esc(sub || "Breakdown") + '">' + segs +
      '<text x="70" y="68" text-anchor="middle" class="ch-dc">' + esc(centre != null ? centre : short(tot)) + '</text><text x="70" y="86" text-anchor="middle" class="ap-ax">' + esc(sub || "total") + "</text></svg>" +
      '<ul>' + rows.map(function (r, i) { return '<li><i style="background:' + (r.color || PAL[i % PAL.length]) + '"></i><span>' + esc(r.k) + "</span><b>" + short(r.v) + " <small>" + Math.round(N(r.v) / tot * 100) + "%</small></b></li>"; }).join("") + "</ul></div>";
  }

  /* Weekday x hour heatmap. cells: [{dow, hr, n}] */
  function heat(cells) {
    var m = {}, max = 1;
    (cells || []).forEach(function (c) { m[c.dow + "-" + c.hr] = N(c.n); max = Math.max(max, N(c.n)); });
    if (!(cells || []).length) return "";
    var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], out = '<div class="ch-heat" role="img" aria-label="Orders by weekday and hour"><div class="ch-heat__hrs"><span></span>';
    for (var h = 0; h < 24; h++) out += "<span>" + (h % 6 === 0 ? h : "") + "</span>";
    out += "</div>";
    days.forEach(function (d, di) {
      out += '<div class="ch-heat__row"><span>' + d + "</span>";
      for (var h2 = 0; h2 < 24; h2++) { var n = m[di + "-" + h2] || 0; out += '<i style="--a:' + (n ? (0.15 + 0.85 * n / max).toFixed(2) : 0) + '" title="' + d + " " + h2 + ":00 · " + n + ' orders"></i>'; }
      out += "</div>";
    });
    return out + "</div>";
  }

  /* Funnel. steps: [{k, v}] */
  function funnel(steps) {
    var top = Math.max.apply(null, [1].concat(steps.map(function (s) { return N(s.v); })));
    return '<div class="ch-fun">' + steps.map(function (s, i) {
      var prev = i ? N(steps[i - 1].v) : 0, drop = i && prev ? Math.round(N(s.v) / prev * 100) + "% of previous" : "";
      return '<div class="ch-fun__row"><span>' + esc(s.k) + '</span><div><i style="width:' + Math.max(3, N(s.v) / top * 100).toFixed(1) + '%"></i></div><b>' + short(s.v) + (drop ? " <small>" + drop + "</small>" : "") + "</b></div>";
    }).join("") + "</div>";
  }

  window.AdminCharts = { line: line, bars: bars, donut: donut, heat: heat, funnel: funnel, short: short, esc: esc };
})();
