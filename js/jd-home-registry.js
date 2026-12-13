/* JulaDirect homepage section registry (shared by the homepage and admin/home-sections.html).

   mode "auto"  -> filled automatically from live marketplace data. On by default.
   mode "admin" -> needs an admin to curate it (pick products/stores, set dates). Off until switched on.

   An admin row in the `home_sections` table (see docs/home-sections.md) can override, per id:
   enabled, sort, title, subtitle, link, mode ("auto"|"manual"), product_ids, items, starts_at, ends_at.
   Nothing here is required to exist in the database: with no rows the defaults below apply. */
(function () {
  "use strict";
  const rail = (id, sort, title, sub, f, extra) => Object.assign({ id, kind: "rail", group: "lower", sort, enabled: true, adminOnly: false, title, sub: sub || "", f: f || {}, link: "" }, extra || {});
  const S = [
    // brand shortcuts
    { id: "brands", kind: "brands", group: "brands", sort: 10, enabled: true, adminOnly: false, title: "Shop by brand", sub: "",
      items: [["Apple", "iPhone"], ["Samsung", "Samsung"], ["Tecno", "Tecno"], ["Infinix", "Infinix"], ["Itel", "Itel"], ["Xiaomi", "Xiaomi"], ["Hisense", "Hisense"], ["LG", "LG"], ["Nivea", "Nivea"], ["Toyota", "Toyota"], ["Nike", "Nike"], ["Adidas", "Adidas"]].map(([label, q]) => ({ label, href: "explore.html?q=" + encodeURIComponent(q) })) },
    // promotional & campaign
    { id: "flash", kind: "flash", group: "promo", sort: 20, enabled: false, adminOnly: true, title: "Flash sales", sub: "Limited time. Grab them before the clock runs out.", f: { sort: "price_asc", stock: true }, link: "explore.html?sort=price_asc&stock=1" },
    rail("recommended", 30, "Recommended for you", "Based on what you looked at recently.", { sort: "popular" }, { group: "promo", special: "recommended", link: "explore.html" }),
    rail("topsellers", 40, "Top sellers", "Ranked by completed sales.", { sort: "popular" }, { group: "promo", special: "sold", link: "explore.html?sort=popular" }),
    rail("sponsored", 50, "Sponsored products", "", { sort: "popular" }, { group: "promo", enabled: false, adminOnly: true, badge: "Sponsored" }),
    { id: "essentials", kind: "tiles", group: "essentials", sort: 60, enabled: true, adminOnly: false, title: "All your essentials in one place", sub: "Jump straight to what you need.",
      items: [
        { label: "Phones & Tablets", cat: "Phones", icon: "phone", tone: "#1451e6" }, { label: "Appliances deals", q: "fridge", icon: "bolt", tone: "#0b7a56" },
        { label: "Fashion deals", cat: "Fashion", icon: "tag", tone: "#c2185b" }, { label: "Kids, Baby & more", cat: "Baby", icon: "heart", tone: "#e07a00" },
        { label: "Sneakers deals", q: "sneaker", icon: "bag", tone: "#5b3fd1" }, { label: "Toys & Games", q: "toy", icon: "star", tone: "#d6336c" },
        { label: "Television deals", q: "tv", icon: "grid", tone: "#0a1a3f" }, { label: "Home & Office", cat: "Home", icon: "home", tone: "#2b8a3e" },
        { label: "Beauty must-haves", cat: "Beauty", icon: "heart", tone: "#d6336c" }, { label: "Supermarket deals", cat: "Food", icon: "bag", tone: "#e8590c" },
        { label: "Mobile accessories", q: "charger", icon: "phone", tone: "#1c7ed6" }, { label: "Computing deals", q: "laptop", icon: "settings", tone: "#364fc7" }] },
    rail("holiday", 70, "Holiday sales deals", "Seasonal picks chosen by our team.", { sort: "popular", stock: true }, { group: "promo", enabled: false, adminOnly: true, link: "explore.html?sort=popular&stock=1" }),
    rail("faves", 80, "Customer faves", "Loved by shoppers across The Gambia.", { sort: "popular", stock: true }, { group: "promo", special: "faves", link: "explore.html?sort=popular" }),
    rail("hot", 90, "Hot deals right now", "Great prices on items people are buying.", { sort: "popular", max: 1500, stock: true }, { group: "promo", link: "explore.html?max=1500&sort=popular&stock=1" }),
    rail("second", 100, "Second chance", "Like new and refurbished, with a lot of life left.", { condition: ["Like New", "Refurbished"], sort: "newest", stock: true }, { group: "promo", link: "explore.html?condition=Like%20New" }),
    { id: "stores", kind: "stores", group: "lower", sort: 110, enabled: false, adminOnly: true, title: "Official stores", sub: "Brands and shops verified by the JulaDirect team.", items: [] },
    // category / store sections (auto)
    rail("phones", 120, "Smartphones deals", "", { terms: ["phone", "iphone", "samsung", "tecno", "infinix"], stock: true }, { link: "explore.html?category=Phones" }),
    rail("tvs", 130, "Smart televisions", "", { terms: ["tv", "television"], stock: true }, { link: "explore.html?q=tv" }),
    rail("fridges", 140, "Fridges & freezers", "", { terms: ["fridge", "freezer", "refrigerator"], stock: true }, { link: "explore.html?q=fridge" }),
    rail("computing", 150, "Computing deals", "", { terms: ["laptop", "computer", "macbook", "monitor"], stock: true }, { link: "explore.html?q=laptop" }),
    rail("accessories", 160, "Mobile accessories deals", "", { terms: ["charger", "earphone", "earbuds", "cable", "power bank", "case"], stock: true }, { link: "explore.html?q=charger" }),
    rail("bags", 170, "Women's accessories & bags", "", { terms: ["bag", "handbag", "purse", "jewel"], stock: true }, { link: "explore.html?q=bag" }),
    rail("beauty", 180, "Beauty & personal care", "", { category: "Beauty", stock: true }, { link: "explore.html?category=Beauty" }),
    rail("oral", 190, "Oral care deals", "", { terms: ["toothpaste", "toothbrush", "mouthwash", "oral"], stock: true }, { link: "explore.html?q=toothpaste" }),
    rail("toys", 200, "Kids' toys", "", { terms: ["toy", "kids", "doll", "lego"], stock: true }, { link: "explore.html?q=toy" }),
    rail("outdoor", 210, "Outdoor & garden", "", { terms: ["garden", "outdoor", "solar light", "tent", "grill"], stock: true }, { link: "explore.html?q=garden" }),
    rail("home", 220, "Home & office", "", { category: "Home", stock: true }, { link: "explore.html?category=Home" }),
    rail("solar", 230, "Solar & power", "", { category: "Solar", stock: true }, { link: "explore.html?category=Solar" }),
    rail("fashion", 240, "Fashion picks", "", { category: "Fashion", stock: true }, { link: "explore.html?category=Fashion" }),
    rail("sneakers", 250, "Sneakers deals", "", { terms: ["sneaker", "nike", "adidas", "shoe"], stock: true }, { link: "explore.html?q=sneaker" }),
    rail("auto", 260, "Auto parts & accessories", "", { category: "Auto", stock: true }, { link: "explore.html?category=Auto" }),
    rail("supermarket", 270, "Supermarket deals", "", { category: "Food", stock: true }, { link: "explore.html?category=Food" }),
    rail("newin", 280, "New this week", "", { sort: "newest", stock: true }, { link: "explore.html?sort=newest" }),
    rail("delivery", 290, "Delivery ready", "Ready to ship across Greater Banjul.", { delivery: true, sort: "newest", stock: true }, { link: "explore.html?delivery=1&stock=1" })
  ];
  window.JD_HOME_SECTIONS = S;
})();
