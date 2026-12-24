(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const fail = (message) => { const el = $("sellerPageError"); if (!el) return; el.textContent = message; el.hidden = false; };
  async function init() {
    const auth = window.GamBasketAuth;
    if (!auth) throw new Error("Your JulaDirect session could not be loaded. Refresh this page.");
    await auth.ready();
    const session = await auth.getSession();
    if (!session?.user) {
      window.location.replace("../login.html?redirect=" + encodeURIComponent("supplier/website.html" + window.location.search));
      return;
    }
    const roles = await auth.getUserRoles();
    if (!roles.includes("seller") && !roles.includes("admin")) throw new Error("This page is available to active JulaDirect sellers.");
    $("sellerLoading").hidden = true;
    $("sellerProtectedContent").hidden = false;
    // The linking flow (SquashberryPro sends sellers back here with ?return_to=...) is handled by the hosting dashboard.
    const returnTo = new URLSearchParams(window.location.search).get("return_to") || "/builder";
    await window.JDHostingSeller.mount($("hostingRoot"), { returnTo });
    $("desktopThemeToggle")?.addEventListener("click", () => {
      const dark = document.documentElement.classList.toggle("dark");
      localStorage.setItem("gambasket-theme", dark ? "dark" : "light");
    });
  }
  document.addEventListener("DOMContentLoaded", () => {
    init().catch((error) => {
      const message = error instanceof Error ? error.message : "Unable to load Seller Center.";
      $("sellerLoading").textContent = message;
      fail(message);
    });
  });
})();
