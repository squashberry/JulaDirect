/* Mounts the new JulaDirect shell (header, footer, floating navigation) on pages
   that still run on the legacy stylesheet, and follows the site theme. */
(function () {
  "use strict";
  var JD = window.JD;
  if (!JD || !JD.mountShell) return;
  var file = location.pathname.split("/").pop().replace(/\.html$/, "");
  var account = ["me", "orders", "messages", "settings", "security", "saved-searches"];
  JD.mountShell({ active: account.indexOf(file) > -1 ? "account" : "", noBodyClass: true });
  document.body.classList.add("jd-legacy");
})();
