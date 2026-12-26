/* Landing: placements and prices come from the database (public tables), never hardcoded. */
(function () {
  "use strict";
  var A = window.Ads, esc = A.esc;
  var PREVIEW = {
    homepage_banner: '<div class="mk"><div class="mk__bar"><i></i><i></i><i></i></div><div class="mk__banner">Your banner<span class="mk__tag">Sponsored</span></div><div class="mk__grid"><div class="mk__c"><i></i><b></b></div><div class="mk__c"><i></i><b></b></div><div class="mk__c"><i></i><b></b></div></div></div>',
    sponsored_product: '<div class="mk"><div class="mk__bar"><i></i><i></i><i></i></div><div class="mk__grid"><div class="mk__c"><i></i><b></b><b></b></div><div class="mk__c mk__c--ad"><i></i><b></b><b></b></div><div class="mk__c"><i></i><b></b><b></b></div><div class="mk__c"><i></i><b></b><b></b></div><div class="mk__c"><i></i><b></b><b></b></div><div class="mk__c"><i></i><b></b><b></b></div></div></div>',
    category_banner: '<div class="mk"><div class="mk__bar"><i></i><i></i><i></i></div><div class="mk__chips"><span></span><span class="on"></span><span></span><span></span></div><div class="mk__banner" style="height:56px">Category banner<span class="mk__tag">Sponsored</span></div><div class="mk__grid"><div class="mk__c"><i></i><b></b></div><div class="mk__c"><i></i><b></b></div><div class="mk__c"><i></i><b></b></div></div></div>'
  };
  var WHAT = {
    homepage_banner: ["Seen first on the homepage", "Wide banner with separate desktop and mobile images", "Banners rotate if more than one is booked"],
    sponsored_product: ["Looks like a normal product card", "Labelled Sponsored", "For products you sell on JulaDirect"],
    category_banner: ["Shown on one category page", "Reaches shoppers already browsing that category", "Desktop and mobile images"]
  };
  function card(p, prices) {
    var chips = prices.length ? prices.map(function (x) { return '<div class="price-chip"><span class="muted">' + x.duration_days + ' days</span><b class="num">' + A.money(x.price) + "</b></div>"; }).join("")
      : '<p class="small muted">Pricing for this format is being finalised.</p>';
    var spec = p.creative_spec && p.creative_spec.desktop ? '<p class="small muted">Banner size: ' + p.creative_spec.desktop.width + " x " + p.creative_spec.desktop.height + " desktop, " + (p.creative_spec.mobile ? p.creative_spec.mobile.width + " x " + p.creative_spec.mobile.height + " mobile" : "") + "</p>" : "";
    return '<article class="card place"><div class="place__v">' + (PREVIEW[p.id] || "") + '</div><div class="place__b"><h3>' + esc(p.name) + '</h3><p class="muted small">' + esc(p.description) + "</p><ul>" +
      (WHAT[p.id] || []).map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>" + spec + '<div class="price-row">' + chips + "</div></div></article>";
  }
  async function load() {
    var grid = document.getElementById("placeGrid");
    try {
      var c = await A.client();
      var pl = await c.from("ads_placements").select("id,name,description,creative_spec,sort_order").order("sort_order");
      var pr = await c.from("ads_placement_prices").select("placement_id,duration_days,price").order("duration_days");
      if (pl.error) throw pl.error;
      var prices = pr.data || [];
      if (!pl.data || !pl.data.length) throw new Error("none");
      grid.innerHTML = pl.data.map(function (p) { return card(p, prices.filter(function (x) { return x.placement_id === p.id; })); }).join("");
    } catch (e) {
      grid.innerHTML = '<div class="card card__b" style="grid-column:1/-1"><div class="empty"><h3>Formats and prices will appear here</h3><p>We could not load the live price list just now. You can still start a campaign and see the exact price before you pay.</p><a class="btn btn--primary" href="app/#/new">Create campaign</a></div></div>';
    }
  }
  load();
  A.session().then(function (s) { if (s) { var b = document.getElementById("signin"); b.textContent = "Dashboard"; b.href = A.base + "app/"; } }).catch(function () {});
})();
