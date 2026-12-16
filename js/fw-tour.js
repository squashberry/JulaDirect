/* Guided tour for the field-workforce apps (courier, operations). FWTour.start(role, steps, {force}).
   Shown once per device and role (localStorage), replayable from the ? button. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SCENES = {
    online: '<rect x="62" y="46" width="76" height="40" rx="20" class="s-trk"/><circle class="s-knob s-knob--slide" cx="82" cy="66" r="15"/><circle class="s-ring" cx="150" cy="38" r="6"/><circle cx="150" cy="38" r="6" class="s-dot"/><text x="100" y="108" text-anchor="middle" class="s-t">You\'re online</text>',
    jobs: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><path d="M30 90 C70 60 100 80 170 30" class="s-road"/><g class="s-b s-b1"><rect x="26" y="26" width="46" height="22" rx="11"/><text x="49" y="41" text-anchor="middle">D 90</text></g><g class="s-b s-b2"><rect x="92" y="54" width="52" height="24" rx="12"/><text x="118" y="70" text-anchor="middle">D 140</text></g><g class="s-b s-b3"><rect x="130" y="22" width="46" height="22" rx="11"/><text x="153" y="37" text-anchor="middle">D 70</text></g>',
    route: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><path id="fwtp" d="M34 88 C70 88 80 40 120 52 S160 36 168 30" class="s-route"/><circle r="6" class="s-me"><animateMotion dur="3.2s" repeatCount="indefinite" path="M34 88 C70 88 80 40 120 52 S160 36 168 30"/></circle><path d="M168 30 m0 0 c-6-8-9-12-9-17a9 9 0 1 1 18 0c0 5-3 9-9 17z" class="s-pin"/><text x="40" y="104" class="s-t s-t--sm">12 min · 4.2 km</text>',
    slide: '<rect x="22" y="48" width="156" height="42" rx="21" class="s-trk"/><text x="104" y="74" text-anchor="middle" class="s-t s-t--sm s-fade">Slide to confirm</text><circle class="s-knob s-knob--long" cx="44" cy="69" r="17"/><path class="s-check" d="M92 20 l8 9 16 -18" />',
    ops_inbox: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><g class="s-b s-b1"><rect x="26" y="26" width="86" height="22" rx="11"/><text x="69" y="41" text-anchor="middle">Listing · 4 min</text></g><g class="s-b s-b2"><rect x="60" y="54" width="100" height="24" rx="12"/><text x="110" y="70" text-anchor="middle">Application · 1 h</text></g><g class="s-b s-b3"><rect x="38" y="84" width="82" height="18" rx="9"/><text x="79" y="97" text-anchor="middle">Report · 2 h</text></g>',
    ops_ai: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><rect x="28" y="30" width="144" height="12" rx="6" class="s-trk"/><rect x="28" y="52" width="110" height="12" rx="6" class="s-trk"/><g class="s-b s-b2"><rect x="58" y="76" width="84" height="24" rx="12"/><text x="100" y="92" text-anchor="middle">Improve</text></g><circle class="s-ring" cx="150" cy="38" r="6"/>',
    ops_orders: '<rect x="22" y="30" width="156" height="34" rx="17" class="s-trk"/><text x="46" y="52" class="s-t s-t--sm s-fade">JD-10482</text><g class="s-b s-b1"><rect x="40" y="76" width="120" height="24" rx="12"/><text x="100" y="92" text-anchor="middle">Out for delivery</text></g>',
    rx_orders: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><g class="s-b s-b1"><rect x="24" y="24" width="96" height="22" rx="11"/><text x="72" y="39" text-anchor="middle">New order · 1 min</text></g><g class="s-b s-b2"><rect x="56" y="54" width="108" height="24" rx="12"/><text x="110" y="70" text-anchor="middle">Cooking · 12 / 20 min</text></g><g class="s-b s-b3"><rect x="36" y="84" width="84" height="18" rx="9"/><text x="78" y="97" text-anchor="middle">Ready</text></g>',
    rx_menu: '<rect x="14" y="14" width="172" height="92" rx="14" class="s-map"/><rect x="28" y="28" width="104" height="12" rx="6" class="s-trk"/><rect x="28" y="52" width="104" height="12" rx="6" class="s-trk"/><rect x="28" y="76" width="104" height="12" rx="6" class="s-trk"/><g class="s-b s-b1"><rect x="140" y="24" width="38" height="20" rx="10"/><text x="159" y="38" text-anchor="middle">On</text></g><g class="s-b s-b3"><rect x="140" y="72" width="38" height="20" rx="10"/><text x="159" y="86" text-anchor="middle">Off</text></g>',
    wallet: '<rect x="30" y="64" width="26" height="40" rx="5" class="s-bar s-bar1"/><rect x="66" y="48" width="26" height="56" rx="5" class="s-bar s-bar2"/><rect x="102" y="30" width="26" height="74" rx="5" class="s-bar s-bar3"/><circle cx="154" cy="40" r="18" class="s-coin"/><text x="154" y="46" text-anchor="middle" class="s-coin-t">D</text>'
  };
  let root = null;
  function close(role) { if (root) { root.remove(); root = null; document.body.style.overflow = ""; } try { localStorage.setItem("jd-fw-tour-" + role + "-v1", "1"); } catch (e) { /* storage blocked */ } }
  function start(role, steps, o) {
    o = o || {};
    try { if (!o.force && localStorage.getItem("jd-fw-tour-" + role + "-v1")) return; } catch (e) { /* storage blocked */ }
    if (root || !steps || !steps.length) return;
    let i = 0;
    root = document.createElement("div"); root.className = "fwt"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "How to use this app");
    document.body.appendChild(root); document.body.style.overflow = "hidden";
    function draw() {
      const s = steps[i], last = i === steps.length - 1;
      root.innerHTML = '<div class="fwt__card"><button class="fwt__x" type="button" aria-label="Close tour" data-t="x">&times;</button><div class="fwt__scene" aria-hidden="true"><svg viewBox="0 0 200 120" class="fwt__svg fwt__svg--' + esc(s.scene) + '">' + (SCENES[s.scene] || "") + '</svg></div>' +
        '<div class="fwt__dots">' + steps.map((_, n) => "<i" + (n === i ? ' class="is-on"' : "") + "></i>").join("") + '</div><h2>' + esc(s.title) + "</h2><p>" + esc(s.text) + '</p><div class="fwt__foot">' +
        (i ? '<button class="fw-btn" type="button" data-t="back">Back</button>' : '<button class="fw-btn fw-btn--ghost" type="button" data-t="x">Skip</button>') +
        '<button class="fw-btn fw-btn--primary" type="button" data-t="next">' + (last ? "Got it" : "Next") + "</button></div></div>";
      const b = root.querySelector('[data-t="next"]'); if (b) b.focus();
    }
    root.addEventListener("click", e => { const t = e.target.closest("[data-t]"); if (!t) return; const a = t.getAttribute("data-t"); if (a === "x") close(role); else if (a === "back") { i = Math.max(0, i - 1); draw(); } else if (a === "next") { if (i >= steps.length - 1) close(role); else { i++; draw(); } } });
    root.addEventListener("keydown", e => { if (e.key === "Escape") close(role); });
    draw();
  }
  window.FWTour = { start, close };
})();
