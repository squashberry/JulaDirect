/* =========================================================
   JulaDirect Operations: AI adapter (UI only, you connect the model).

   The workbench calls ONE function:  JDOpsAI.enhance(request)  ->  Promise<result>

   request = {
     mode:     "field" | "all",             // one field, or every field at once
     field:    "title" | "description" | "category" | "condition" | "attributes",   // when mode = "field"
     fields:   { title, description, category_id, condition, attributes },           // current text values
     listing:  { title, description, price, currency, stock, location, photos:[url], seller:{name,verified} },
     language: "en",
     tone:     "clear" | "friendly" | "professional",
     instructions: "optional free text from the worker"
   }
   result (mode "field") = { text: "...", notes: ["what changed"] }   // attributes: text = JSON string of an object
   result (mode "all")   = { fields: { title:"...", description:"...", condition:"New", category_id:"Phones", attributes:{...} }, notes:[...] }
   To say the seller did not give enough to work with, return { insufficient: true, missing: ["brand","photos"] }.

   How it is connected: by default this calls a Supabase edge function named "juladirect-listing-ai" with the request as the body.
   Replace JDOpsAI.provider with your own function to use any other model or endpoint.
   Until something is connected the workbench shows "AI isn't connected yet" and everything else works by hand.
   ========================================================= */
(function () {
  "use strict";
  const API = {
    provider: null,
    async enhance(req) {
      if (typeof API.provider === "function") return API.provider(req);
      const c = window.FW && window.FW.client && window.FW.client();
      if (!c || !c.functions) throw Object.assign(new Error("AI isn't connected yet."), { code: "NOT_CONNECTED" });
      const { data, error } = await c.functions.invoke("juladirect-listing-ai", { body: req });
      if (error) {
        const m = String(error.message || error);
        if (/not found|404|failed to send|fetch/i.test(m)) throw Object.assign(new Error("AI isn't connected yet."), { code: "NOT_CONNECTED" });
        throw new Error(m);
      }
      if (!data) throw new Error("The AI returned nothing. Try again.");
      if (data.error) throw new Error(data.error);
      return data;
    }
  };
  window.JDOpsAI = API;
})();
