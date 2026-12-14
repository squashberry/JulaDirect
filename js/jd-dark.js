/* JulaDirect dark engine. For stylesheets that have no dark styles of their own, it reads the
   page's CSS rules and writes a matching dark override: light backgrounds become deep navy, dark
   text becomes light, light borders become dim. Everything is prefixed with `html.dark`, so it is
   inert in light mode. The result is cached per page so later visits paint dark immediately. */
(function () {
  "use strict";
  if (window.JDDark) return;
  var V = "5", root = document.documentElement, TAG = "jd-dark-css", HUE = 222;
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };

  /* ---- colour helpers ---- */
  function parse(tok) {
    tok = tok.trim().toLowerCase(); var m;
    if (tok === "white") return { r: 255, g: 255, b: 255, a: 1 }; if (tok === "black") return { r: 0, g: 0, b: 0, a: 1 };
    if (tok[0] === "#") { var h = tok.slice(1); if (h.length === 3 || h.length === 4) h = h.split("").map(function (c) { return c + c; }).join(""); if (h.length !== 6 && h.length !== 8) return null; return { r: parseInt(h.substr(0, 2), 16), g: parseInt(h.substr(2, 2), 16), b: parseInt(h.substr(4, 2), 16), a: h.length === 8 ? parseInt(h.substr(6, 2), 16) / 255 : 1 }; }
    if ((m = /^rgba?\(([^)]+)\)$/.exec(tok))) { var p = m[1].split(/[\s,\/]+/).filter(Boolean); if (p.length < 3) return null; var v = p.slice(0, 3).map(function (x) { return x.indexOf("%") > -1 ? parseFloat(x) * 2.55 : parseFloat(x); }); var a = p[3] != null ? (p[3].indexOf("%") > -1 ? parseFloat(p[3]) / 100 : parseFloat(p[3])) : 1; if (v.some(isNaN) || isNaN(a)) return null; return { r: v[0], g: v[1], b: v[2], a: a }; }
    if ((m = /^hsla?\(([^)]+)\)$/.exec(tok))) { var q = m[1].split(/[\s,\/]+/).filter(Boolean); if (q.length < 3) return null; var rgb = hsl2rgb(parseFloat(q[0]), parseFloat(q[1]) / 100, parseFloat(q[2]) / 100); var al = q[3] != null ? (q[3].indexOf("%") > -1 ? parseFloat(q[3]) / 100 : parseFloat(q[3])) : 1; if (isNaN(rgb.r) || isNaN(al)) return null; rgb.a = al; return rgb; }
    return null;
  }
  function rgb2hsl(c) { var r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn; if (d) { s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h: h, s: s, l: l }; }
  function hsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360; var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0; if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; } return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 }; }
  function out(h, s, l, a) { var c = hsl2rgb(h, clamp(s, 0, 1), clamp(l, 0, 1)); var R = Math.round(c.r), G = Math.round(c.g), B = Math.round(c.b); return a < 1 ? "rgba(" + R + "," + G + "," + B + "," + (+a.toFixed(3)) + ")" : "#" + [R, G, B].map(function (n) { return (n < 16 ? "0" : "") + n.toString(16); }).join(""); }

  var MAP = {
    bg: function (c) { var t = rgb2hsl(c); if (t.l < .78 || c.a < .55) return null; var s = t.s < .12 ? .32 : Math.min(t.s * .5, .5), h = t.s < .12 ? HUE : t.h; return out(h, s, clamp(.075 + (1 - t.l) * 1.1, .07, .3), c.a); },
    fg: function (c) { var t = rgb2hsl(c); if (t.l > .58 || c.a < .3) return null; var s = t.s < .12 ? .3 : Math.min(t.s, .85), h = t.s < .12 ? HUE : t.h; return out(h, s, clamp(.97 - .62 * t.l, .6, .95), c.a); },
    border: function (c) { var t = rgb2hsl(c); if (t.l < .7 || c.a < .4) return null; var s = t.s < .12 ? .25 : Math.min(t.s * .4, .4), h = t.s < .12 ? HUE : t.h; return out(h, s, clamp(.16 + (1 - t.l) * .9, .15, .34), c.a); }
  };
  var PROP = { "background": "bg", "background-color": "bg", "background-image": "bg", "color": "fg", "fill": "fg", "stroke": "fg", "caret-color": "fg", "text-decoration-color": "fg", "-webkit-text-fill-color": "fg", "border": "border", "border-top": "border", "border-right": "border", "border-bottom": "border", "border-left": "border", "border-color": "border", "border-top-color": "border", "border-right-color": "border", "border-bottom-color": "border", "border-left-color": "border", "outline": "border", "outline-color": "border", "box-shadow": "border", "column-rule": "border" };
  var TOKEN = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:white|black)\b/g;

  var rootVars = null;
  function varsFor(names) { var cs = getComputedStyle(root), r = {}; names.forEach(function (n) { var v = cs.getPropertyValue(n).trim(); if (v) r[n] = v; }); return r; }
  function resolve(v) {
    if (v.indexOf("var(") < 0) return v;
    for (var i = 0; i < 4 && v.indexOf("var(") > -1; i++) v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, function (m, n, fb) { var val = getComputedStyle(root).getPropertyValue(n).trim(); return val || (fb != null ? fb.trim() : m); });
    return v;
  }
  function mapValue(prop, value) {
    var cls = PROP[prop]; if (!cls) return null; var v = resolve(value); if (v.indexOf("var(") > -1) return null;
    var parts = v.split(/(url\([^)]*\))/), changed = false, fn = MAP[cls];
    for (var i = 0; i < parts.length; i++) {
      if (/^url\(/.test(parts[i])) continue;
      parts[i] = parts[i].replace(TOKEN, function (tok) { var c = parse(tok); if (!c) return tok; if (prop === "box-shadow" && c.a < .6) return tok; var n = fn(c); if (n == null) return tok; changed = true; return n; });
    }
    return changed ? parts.join("") : null;
  }

  /* ---- sheet walking ---- */
  function splitSel(s) { var out = [], d = 0, cur = ""; for (var i = 0; i < s.length; i++) { var ch = s[i]; if (ch === "(" || ch === "[") d++; else if (ch === ")" || ch === "]") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; } if (cur.trim()) out.push(cur); return out.map(function (x) { return x.trim(); }); }
  function prefix(sel) {
    if (/\.dark\b/.test(sel) || /^\*/.test(sel) || sel === "") return null;
    if (/^:root\b/.test(sel)) return "html.dark" + sel.slice(5);
    if (/^html\b/.test(sel)) return "html.dark" + sel.slice(4);
    return "html.dark " + sel;
  }
  var NATIVE = {};
  function norm(sel) { return sel.replace(/^(html|:root|body)?\.dark\b\s*/, "").replace(/^(html|:root)?\[data-theme=["']?dark["']?\]\s*/, "").trim(); }
  function collectNative(rules) { for (var i = 0; i < rules.length; i++) { var r = rules[i]; if (r.selectorText) { if (/\.dark\b|\[data-theme=["']?dark/.test(r.selectorText)) splitSel(r.selectorText).forEach(function (x) { if (/\.dark\b|\[data-theme/.test(x)) { var n = norm(x); if (n) NATIVE[n] = 1; } }); } else if (r.cssRules) collectNative(r.cssRules); } }
  function ruleCss(rule) {
    var t = rule.type;
    if (t === 1) {
      var decl = [], seen = {}, st = rule.style, clip = (st.getPropertyValue("-webkit-background-clip") || st.getPropertyValue("background-clip")) === "text";
      for (var i = 0; i < st.length; i++) { var p = st[i]; if (!PROP[p]) continue; var raw = st.getPropertyValue(p); if (!raw) { var sh = /^background-/.test(p) ? "background" : /^border-/.test(p) ? "border" : /^outline-/.test(p) ? "outline" : null; if (!sh || seen[sh]) continue; seen[sh] = 1; var shv = st.getPropertyValue(sh); if (!shv || shv.indexOf("var(") < 0) continue; var nv2 = mapValue(clip && sh === "background" ? "color" : sh, shv); if (nv2 != null) decl.push(sh + ":" + nv2); continue; } var nv = mapValue(clip && PROP[p] === "bg" ? "color" : p, raw); if (nv != null) decl.push(p + ":" + nv + (st.getPropertyPriority(p) ? " !important" : "")); }
      /* shorthands the browser expanded: longhands appear individually, so the above covers them */
      if (!decl.length) return "";
      var sels = splitSel(rule.selectorText).filter(function (x) { return !NATIVE[x]; }).map(prefix).filter(Boolean); if (!sels.length) return "";
      return sels.join(",") + "{" + decl.join(";") + "}";
    }
    if (t === 4 || t === 12) { var inner = ""; for (var k = 0; k < rule.cssRules.length; k++) inner += ruleCss(rule.cssRules[k]); if (!inner) return ""; return (t === 4 ? "@media " + rule.conditionText : "@supports " + rule.conditionText) + "{" + inner + "}"; }
    return "";
  }
  function build() {
    var css = ""; NATIVE = {};
    Array.prototype.forEach.call(document.styleSheets, function (sh) { try { collectNative(sh.cssRules); } catch (e) { } });
    Array.prototype.forEach.call(document.styleSheets, function (sh) {
      if (sh.ownerNode && sh.ownerNode.id === TAG) return; if (sh.ownerNode && sh.ownerNode.id === "jd-theme-base") return;
      var rules; try { rules = sh.cssRules; } catch (e) { return; } if (!rules) return;
      for (var i = 0; i < rules.length; i++) { try { css += ruleCss(rules[i]); } catch (e) { } }
    });
    return css;
  }

  /* ---- inline style attributes (server markup and JS-rendered markup) ---- */
  var seen = new WeakMap();
  function inline(el) {
    if (!el || el.nodeType !== 1 || !el.getAttribute || !el.hasAttribute("style")) return;
    var st = el.style, orig = {};
    ["background", "background-color", "color", "border", "border-color", "border-top", "border-bottom", "border-left", "border-right"].forEach(function (p) {
      var v = st.getPropertyValue(p); if (!v) return; var nv = mapValue(p, v); if (nv != null) { orig[p] = v; st.setProperty(p, nv, st.getPropertyPriority(p)); }
    });
    if (Object.keys(orig).length) seen.set(el, orig);
  }
  function inlineAll() { document.querySelectorAll("[style]").forEach(inline); }
  function inlineRestore() { document.querySelectorAll("[style]").forEach(function (el) { var o = seen.get(el); if (!o) return; Object.keys(o).forEach(function (p) { el.style.setProperty(p, o[p]); }); seen.delete(el); }); }
  var mo = null;
  function watch() { if (mo || !window.MutationObserver) return; mo = new MutationObserver(function (list) { if (!root.classList.contains("dark")) return; list.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType !== 1) return; inline(n); if (n.querySelectorAll) n.querySelectorAll("[style]").forEach(inline); }); }); }); mo.observe(document.documentElement, { childList: true, subtree: true }); }

  /* ---- lifecycle ---- */
  var tag = null, done = false;
  function sheetsReady() { return Array.prototype.every.call(document.querySelectorAll('link[rel~="stylesheet"]'), function (l) { return l.sheet || l.disabled || !l.href || l.media === "print"; }); }
  function run() {
    if (!root.classList.contains("dark")) return;
    var css = build(); tag = document.getElementById(TAG);
    if (!tag) { tag = document.createElement("style"); tag.id = TAG; document.head.appendChild(tag); }
    if (tag.textContent !== css) tag.textContent = css;
    try { localStorage.setItem("jd-dark:" + V + ":" + location.pathname, css); } catch (e) { }
    inlineAll(); watch(); done = true; root.classList.remove("jd-dark-wait");
  }
  function start(tries) {
    if (document.readyState === "loading") return document.addEventListener("DOMContentLoaded", function () { start(0); }, { once: true });
    if (!sheetsReady() && tries < 60) return setTimeout(function () { start(tries + 1); }, 40);
    run();
  }
  window.JDDark = {
    on: function () { if (done) { var t = document.getElementById(TAG); if (!t) { run(); } else { t.disabled = false; } inlineAll(); } else start(0); },
    off: function () { var t = document.getElementById(TAG); if (t) t.disabled = true; inlineRestore(); }
  };
  if (root.classList.contains("dark")) start(0);
})();
