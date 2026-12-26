/* Queue a single email alert for each newly-created Supabase session. */
(function () {
  "use strict";
  var seen = new Set();
  window.addEventListener("gambasket:auth:change", function (event) {
    var detail = event && event.detail || {};
    var session = detail.session;
    if (detail.event !== "SIGNED_IN" || !session || !session.access_token) return;
    var client = window.GamBasketAuth && window.GamBasketAuth.getClient
      ? window.GamBasketAuth.getClient()
      : window.supabaseClient;
    if (!client || !client.functions) return;
    var token = session.access_token;
    if (seen.has(token)) return;
    seen.add(token);
    client.functions.invoke("juladirect-login-alert", {
      headers: { Authorization: "Bearer " + token }
    }).then(function (result) {
      if (result && result.error) console.warn("[JulaDirect] Login alert could not be queued:", result.error.message || result.error);
    }).catch(function (error) {
      console.warn("[JulaDirect] Login alert could not be queued:", error && error.message);
    });
  });
})();
