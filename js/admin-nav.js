/* JulaDirect Admin: ONE definition of the sidebar, used by the Admin Console and by every standalone admin page.
   Items with `page` open inside the console (admin/index.html?page=...), items with `href` are their own page.
   Both kinds look and behave the same everywhere: same groups, same icons, same order. */
(function () {
  "use strict";
  var I = {
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
    chart: '<path d="M4 19V9M10 19V5M16 19v-8M22 19V3"/>',
    wallet: '<path d="M4 7a2 2 0 0 1 2-2h12v4"/><path d="M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="14" r="1.2"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.7.6 2.8 2.2 3 4.6"/>',
    store: '<path d="M4 9 5.5 4h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M5 12v8h14v-8M10 20v-5h4v5"/>',
    box: '<path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9Z"/><path d="m3.5 7.5 8.5 4.5 8.5-4.5M12 12v9"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3Z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
    truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    food: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10"/><path d="M17 3c-2 2-3 4.5-3 7h3v11"/>',
    tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8Z"/><circle cx="8" cy="9" r="1.3"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.9Z"/>',
    comment: '<path d="M4 5h16v11H9l-5 4Z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    brief: '<rect x="3.5" y="7" width="17" height="12" rx="2"/><path d="M9 7V5h6v2M3.5 12.5h17"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 0 12"/>',
    shield: '<path d="M12 3 5 6v6c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6Z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-2.5 0-4-1-4-2.5S9.5 3 12 8c2.5-5 4-3.5 4-2s-1.5 2.5-4 2.5Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5M3 17.5 12 22l9-4.5"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.2"/><circle cx="17" cy="17" r="2.2"/>',
    layout: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 10h17M10 10v10"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4.5 4"/>',
    mega: '<path d="M4 10v4h3l8 4V6L7 10Z"/><path d="M18.5 9.5a4 4 0 0 1 0 5"/>',
    popup: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9h17M7 7h.01M10 7h.01"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.6 5.7 3.6 9S14.6 18.4 12 21c-2.6-2.6-3.6-5.7-3.6-9S9.4 5.6 12 3Z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.4 7.4l2 1.2M17.6 15.4l2 1.2M4.4 16.6l2-1.2M17.6 8.6l2-1.2"/>',
    coins: '<ellipse cx="9" cy="7" rx="5.5" ry="2.8"/><path d="M3.5 7v5c0 1.5 2.5 2.8 5.5 2.8s5.5-1.3 5.5-2.8V7"/><path d="M14.5 10.5c3 0 6 1 6 2.5v4c0 1.5-2.5 2.8-5.5 2.8-2 0-3.8-.6-4.8-1.5"/>'
  };

  /* title, icon, and either page (inside the console) or href (its own page) */
  /* the console fills these small count badges in (admin.js writes to them by id) */
  var COUNTS = { users: "countUsers", products: "countProducts", orders: "countOrders", workers: "countWorkers", moderation: "countReports", websites: "countWebsites" };
  var GROUPS = [
    { t: "Overview", items: [
      { k: "overview", t: "Overview", i: "grid", page: "overview" },
      { k: "analytics", t: "Analytics", i: "chart", href: "analytics.html" },
      { k: "finance", t: "Finance", i: "wallet", href: "finance.html" }
    ] },
    { t: "Marketplace", items: [
      { k: "users", t: "Users", i: "users", page: "users" },
      { k: "sellers", t: "Sellers", i: "store", page: "sellers" },
      { k: "products", t: "Products", i: "box", page: "products" },
      { k: "catalogue", t: "Catalogue editor", i: "book", href: "catalogue.html" },
      { k: "orders", t: "Orders", i: "receipt", page: "orders" },
      { k: "deliveries", t: "Deliveries", i: "truck", page: "deliveries" },
      { k: "restaurants", t: "Restaurants", i: "food", href: "restaurants.html" },
      { k: "categories", t: "Categories", i: "tag", page: "categories" },
      { k: "featured", t: "Featured products", i: "star", page: "featured" }
    ] },
    { t: "Trust & support", items: [
      { k: "workers", t: "Worker applications", i: "brief", page: "workers" },
      { k: "moderation", t: "Moderation", i: "flag", page: "moderation" },
      { k: "business-trust", t: "Trust & Safety", i: "shield", page: "business-trust" },
      { k: "messages", t: "Messages", i: "comment", page: "messages" },
      { k: "reviews", t: "Reviews", i: "star", page: "reviews" },
      { k: "voice-notes", t: "Voice descriptions", i: "mic", href: "voice-notes.html" }
    ] },
    { t: "Money", items: [
      { k: "earnings", t: "Earnings & payouts", i: "coins", page: "earnings" },
      { k: "treasury", t: "Treasury & backups", i: "wallet", href: "treasury.html" },
      { k: "refunds", t: "Refunds", i: "undo", href: "refunds.html" },
      { k: "cod-reserves", t: "COD reserves", i: "shield", href: "cod-reserves.html" },
      { k: "giftcards", t: "Gift cards", i: "gift", href: "giftcards.html" },
      { k: "plans", t: "Seller plans", i: "layers", page: "plans" }
    ] },
    { t: "Growth", items: [
      { k: "promotions", t: "Promotions", i: "percent", page: "promotions" },
      { k: "home-sections", t: "Homepage sections", i: "layout", href: "home-sections.html" },
      { k: "banners", t: "Banners", i: "image", href: "banners.html", full: true },
      { k: "announcement", t: "Announcement strip", i: "mega", href: "announcement.html", full: true },
      { k: "popups", t: "Popups & promos", i: "popup", href: "popups.html", full: true },
      { k: "business-growth", t: "Growth tools", i: "chart", page: "business-growth" },
      { k: "websites", t: "Business websites", i: "globe", page: "websites" },
      { k: "hosting", t: "Website hosting", i: "globe", href: "hosting.html" },
      { k: "ads", t: "Advertising", i: "mega", href: "ads.html" },
      { k: "affiliates", t: "Affiliate programme", i: "link", href: "affiliates.html" }
    ] },
    { t: "System", items: [
      { k: "logs", t: "Audit logs", i: "clock", page: "logs" },
      { k: "settings", t: "Settings", i: "gear", page: "settings" }
    ] }
  ];

  var flat = [];
  GROUPS.forEach(function (g) { g.items.forEach(function (x) { x.g = g.t; flat.push(x); }); });
  function find(k) { for (var i = 0; i < flat.length; i++) if (flat[i].k === k) return flat[i]; return null; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function icon(n) { return '<span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[n] || I.grid) + '</svg></span>'; }

  /* ctx "console": in-console pages are buttons (the console switches sections without reloading).
     ctx "page": every item is a link, because a standalone page has to navigate. */
  function html(active, ctx) {
    return GROUPS.map(function (g) {
      return '<div class="admin-nav-label">' + esc(g.t) + '</div>' + g.items.map(function (x) {
        var on = x.k === active, cls = "admin-nav-item" + (on ? " active" : "");
        if (x.page && ctx === "console") return '<button class="' + cls + '" data-page="' + x.page + '" type="button">' + icon(x.i) + '<span>' + esc(x.t) + '</span>' + (COUNTS[x.k] ? '<em id="' + COUNTS[x.k] + '">0</em>' : "") + '</button>';
        /* tools that live on their own page are mounted inside the console (no reload); the three that need the storefront scripts stay full pages */
        if (x.href && !x.full && ctx === "console") return '<button class="' + cls + '" data-page="embed:' + x.k + '" type="button">' + icon(x.i) + '<span>' + esc(x.t) + '</span></button>';
        var href = x.page || (x.href && !x.full) ? "index.html?page=" + (x.page || x.k) : x.href;
        return '<a class="' + cls + ' admin-nav-link" href="' + href + '"' + (on ? ' aria-current="page"' : "") + '>' + icon(x.i) + '<span>' + esc(x.t) + '</span></a>';
      }).join("");
    }).join("");
  }
  function render(el, active, ctx) { if (el) el.innerHTML = html(active, ctx); }

  window.AdminNav = { GROUPS: GROUPS, find: find, html: html, render: render, icon: function (n) { return I[n] || I.grid; } };
})();
