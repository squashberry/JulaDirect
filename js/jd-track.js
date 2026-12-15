/* Live delivery tracking for customers: JDTrack.open(orderId, orderNumber).
   Reads buyer_track_delivery() (own orders only) every 10 s and draws the courier on the JulaDirect map with an ETA.
   Honest about precision: when the delivery address only has an area, the map shows the area and says so. */
(function () {
  "use strict";
  var M = window.JDMap, JD = window.JD, dlg, mapApi, timer = 0, ctx = {}, lastPos = null, announced = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var STEPS = [["assigned", "Courier assigned"], ["picked_up", "Picked up"], ["out_for_delivery", "On the way"], ["delivered", "Delivered"]];
  var NEAR_EXACT = 0.4, NEAR_AREA = 1.0;

  function build() {
    if (dlg) return dlg;
    dlg = document.createElement("dialog"); dlg.className = "jdt"; dlg.setAttribute("aria-labelledby", "jdt-t");
    dlg.innerHTML = '<div class="jdt__bar"><div><small>Live tracking</small><h2 id="jdt-t"></h2></div><button type="button" class="jdt__x" aria-label="Close tracking">&times;</button></div>' +
      '<div class="jdt__map" id="jdt-map"></div><div class="jdt__card" id="jdt-card" role="status" aria-live="polite"></div>';
    document.body.appendChild(dlg);
    dlg.querySelector(".jdt__x").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("close", stop);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    return dlg;
  }
  function stop() { clearInterval(timer); timer = 0; if (mapApi) { mapApi.destroy(); mapApi = null; } lastPos = null; document.removeEventListener("visibilitychange", onVis); }
  function onVis() { if (!document.hidden && dlg && dlg.open) load(); }

  async function open(orderId, number) {
    build(); ctx = { id: orderId, number: number }; announced = {};
    dlg.querySelector("#jdt-t").textContent = "Order #" + (number || "");
    dlg.querySelector("#jdt-card").innerHTML = '<div class="jdt__skel"></div>';
    if (!dlg.open) dlg.showModal();
    mapApi = M.create(dlg.querySelector("#jdt-map"), { label: "Live map of your delivery", controls: true });
    document.addEventListener("visibilitychange", onVis);
    await load(); clearInterval(timer); timer = setInterval(load, 10000);
  }
  async function load() {
    if (!dlg || !dlg.open) return;
    try {
      var c = await JD.client(), r = await c.rpc("buyer_track_delivery", { p_order_id: ctx.id });
      if (r.error) throw new Error(r.error.message);
      draw(r.data || {});
    } catch (e) { dlg.querySelector("#jdt-card").innerHTML = '<p class="jdt__err">We couldn\'t load tracking just now. We\'ll keep trying.</p>'; }
  }
  function draw(d) {
    var card = dlg.querySelector("#jdt-card");
    if (!d.has_delivery) { card.innerHTML = headline("Not out for delivery yet", "Tracking starts once a courier accepts your order.") + steps(-1); mapApi.set({ pins: [], zones: [] }); return; }
    var st = d.status, name = (d.courier && d.courier.first_name) || "Your courier", dest = M.resolve(d.dropoff_lat, d.dropoff_lng, d.delivery_area || M.areaOf(d.destination));
    var pos = d.courier && d.courier.lat != null ? { lat: Number(d.courier.lat), lng: Number(d.courier.lng) } : null;
    if (pos && lastPos && (lastPos.lat !== pos.lat || lastPos.lng !== pos.lng)) pos.heading = M.bearing(lastPos, pos); else if (pos && lastPos) pos.heading = lastPos.heading;
    if (pos) lastPos = pos;
    var head, sub = "", eta = "", near = false, idx = STEPS.findIndex(function (s) { return s[0] === st; });
    if (st === "delivered") { head = "Delivered"; sub = d.delivered_at ? "Handed over at " + new Date(d.delivered_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + "." : ""; }
    else if (st === "assigned") { head = name + " is collecting your order"; sub = "They are on the way to the seller. You will see them on the map once they set off."; }
    else if (st === "picked_up" || st === "out_for_delivery") {
      if (pos && dest) {
        var rt = M.route(pos, dest), mins = M.eta(rt.km, { speed: 22 }), straight = M.km(pos, dest);
        near = straight < (dest.approx ? NEAR_AREA : NEAR_EXACT);
        head = near ? (dest.approx ? name + " is in your area" : name + " is almost there") : name + " is " + M.fmtEta(mins) + " away";
        eta = near ? "Get ready" : M.fmtKm(rt.km);
        sub = dest.approx ? "Estimate to the centre of " + (dest.area || "your area") + ". Your exact door may be a few minutes more or less." : "Estimate from distance and typical speed. Traffic can change it.";
        if (near && !announced.near) { announced.near = 1; if (JD.toast) JD.toast(name + " is almost there. Have your handoff code ready.", "success"); try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch (e) { /* unsupported */ } }
      } else { head = st === "picked_up" ? name + " has your order" : name + " is on the way"; sub = "Waiting for " + name + "'s live location. This can take a moment."; }
    } else { head = "Finding a courier"; sub = "We'll show them here the moment one accepts your order."; }
    var phone = d.courier && d.courier.phone && st === "out_for_delivery" ? String(d.courier.phone) : "";
    var digits = phone.replace(/[^\d+]/g, "");
    card.innerHTML = '<div class="jdt__top' + (near ? " is-near" : "") + '"><div><h3>' + esc(head) + "</h3><p>" + esc(sub) + "</p></div>" + (eta ? '<div class="jdt__eta">' + esc(eta) + "</div>" : "") + "</div>" + steps(idx) +
      (d.courier ? '<div class="jdt__who"><span class="jdt__av" aria-hidden="true">' + esc(name.charAt(0).toUpperCase()) + "</span><div><b>" + esc(name) + "</b><small>" + esc((d.courier.vehicle ? d.courier.vehicle : "Courier") + (d.courier.rating ? " · " + Number(d.courier.rating).toFixed(1) + " ★" : "")) + "</small></div>" + (digits ? '<a class="jd-btn jd-btn--secondary jd-btn--sm" href="tel:' + esc(digits) + '">Call</a>' : "") + "</div>" : "") +
      (st === "out_for_delivery" ? '<button type="button" class="jd-btn jd-btn--primary jd-btn--block" id="jdt-code">Show my handoff code</button>' : "");
    var b = card.querySelector("#jdt-code"); if (b) b.addEventListener("click", function () { dlg.close(); var btn = document.querySelector('[data-act="code"][data-order="' + ctx.id + '"]'); if (btn) btn.click(); });
    var pins = dest ? [{ id: "d", kind: "drop", lat: dest.lat, lng: dest.lng, label: dest.approx ? "Your area" : "You", approx: dest.approx, focus: true }] : [];
    mapApi.set({ pins: pins, zones: dest && dest.approx ? [{ lat: dest.lat, lng: dest.lng, r: .9 }] : [], courier: pos, route: pos && dest ? M.route(pos, dest).pts : null, fit: "all" });
  }
  function headline(t, s) { return '<div class="jdt__top"><div><h3>' + esc(t) + "</h3><p>" + esc(s) + "</p></div></div>"; }
  function steps(idx) { return '<ol class="jdt__steps" aria-label="Delivery progress">' + STEPS.map(function (s, i) { return '<li class="' + (i <= idx ? "is-done" : "") + (i === idx ? " is-now" : "") + '"><i></i>' + s[1] + "</li>"; }).join("") + "</ol>"; }

  window.JDTrack = { open: open };
})();
