/* =========================================================
   JulaAI for sellers: connection point (UI only, you connect the model).

   Seller Studio calls ONE function:   JulaAI.ask(request)  ->  Promise<result>

   request = {
     intent:   "stock" | "attention" | "listing" | "sales" | "orders" | "pricing" | "chat",
     messages: [{ role: "user" | "assistant", content: "..." }],      // the last 12 messages, newest last
     product:  null | { id, title, description, price, currency, stock, status, category_id, condition, sales, views },
     context:  {
       store:    { name, verified, plan },                           // plan = "starter" | "business" | "professional" ...
       totals:   { products, live, in_review, rejected, out_of_stock, low_stock, orders, pending_orders, revenue_30d },
       lowStock: [{ id, title, stock }],                             // 3 or fewer left
       outOfStock: [{ id, title }],
       topProducts: [{ id, title, units, revenue }],                 // last 30 days
       recentOrders: [{ number, status, total, created_at }]
     },
     language: "en"
   }
   result = {
     reply:       "Plain text. **bold** and lines starting with - are shown nicely.",
     suggestions: ["optional follow-up question", "another one"],    // shown as tappable chips
     proposal:    { product_id, fields: { title?, description? }, notes: ["what changed"] },  // optional: a rewritten listing the seller can copy
     listings:    ["product_id", ...],     // optional: forward the seller's own listings back as cards (max 4). Ids must belong to the seller.
     links:       [{ label: "Open orders", href: "#/orders" }, { label: "Pricing plans", href: "/pricing.html" }]
                  // optional: buttons that take the seller somewhere. ONLY JulaDirect links are shown: studio routes (#/orders, #/add?id=ID,
                  // #/messages?support=sellers, ...) or pages of this site. Any other address is silently dropped by the screen.
   }
   The seller can also forward a listing to JulaAI with the + button: that message has listing_id set in messages[], and "product" is filled in.

   How it is connected: by default this calls a Supabase edge function named "jula-ai-seller" with the request as the body.
   The function should check that the caller is a seller on a paid plan, because this page only hides the screen for free plans.
   Set JulaAI.provider = async (request) => result  to use any other model or endpoint.
   Until something is connected the chat tells the seller "JulaAI isn't switched on yet" and the rest of the studio works as normal.
   ========================================================= */
(function () {
  "use strict";
  const API = {
    provider: null,
    async ask(req) {
      if (typeof API.provider === "function") return API.provider(req);
      const c = window.SX && SX.ui && SX.ui.D && SX.ui.D.client && SX.ui.D.client();
      if (!c || !c.functions) throw Object.assign(new Error("JulaAI isn't switched on yet."), { code: "NOT_CONNECTED" });
      const { data, error } = await c.functions.invoke("jula-ai-seller", { body: req });
      if (error) {
        const m = String(error.message || error);
        if (/not found|404|failed to send|fetch/i.test(m)) throw Object.assign(new Error("JulaAI isn't switched on yet."), { code: "NOT_CONNECTED" });
        if (/403|forbidden|plan/i.test(m)) throw Object.assign(new Error("JulaAI is part of paid plans."), { code: "PLAN" });
        throw new Error(m);
      }
      if (!data) throw new Error("JulaAI sent nothing back. Please try again.");
      if (data.error) throw new Error(data.error);
      return data;
    }
  };
  window.JulaAI = API;
})();
