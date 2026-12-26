/* =========================================================
   JULADIRECT — PRODUCTION APPLICATION CONFIGURATION
   (Safe Public Frontend Configuration for The Gambia)
========================================================= */

(function () {
    "use strict";

    window.JULADIRECT_CONFIG = {
        // Production Supabase Project Configuration
        SUPABASE_URL: "https://iwxcepbwmnnkxocskopx.supabase.co",
        
        // Supabase Client Key (CURRENT sb_publishable key from Supabase Settings → API Keys)
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_LYlQsw2QbUqUTPcrYiTAtg_6hwDQ92Z",

        // Product images are uploaded through the Cloudflare Pages Function to the
        // JULADIRECT_MEDIA R2 binding.
        SITE_POPUPS_ENABLED: true,


        // App Metadata
        APP_NAME: "JulaDirect",
        TAGLINE: "The Digital Marketplace of The Gambia",
        COUNTRY: "The Gambia",
        CURRENCY_CODE: "GMD",
        CURRENCY_SYMBOL: "D",
        DEFAULT_DELIVERY_FEE: 100, // D 100 standard delivery fee in Greater Banjul
        
        // Configuration check
        isConfigured: function () {
            return Boolean(
                this.SUPABASE_URL && 
                this.SUPABASE_URL.startsWith("https://") && 
                this.SUPABASE_PUBLISHABLE_KEY && 
                this.SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_")
            );
        }
    };
    // Legacy internal modules still consume this global. Remove only after the
    // application-wide auth/config namespace migration is complete.
    window.GamBasketConfig = window.JULADIRECT_CONFIG;
    window.GAMBASKET_CONFIG = window.JULADIRECT_CONFIG;

    // Send one server-verified security alert for each newly created Supabase session.
    window.addEventListener("gambasket:auth:change", function (event) {
        const detail = event && event.detail || {};
        const session = detail.session;
        if (detail.event !== "SIGNED_IN" || !session || !session.access_token) return;
        const client = window.GamBasketAuth && window.GamBasketAuth.getClient
            ? window.GamBasketAuth.getClient()
            : null;
        if (!client || !client.functions) return;
        client.functions.invoke("juladirect-login-alert", {
            headers: { Authorization: "Bearer " + session.access_token }
        }).then(function (result) {
            if (result && result.error) console.warn("[JulaDirect] Login alert could not be queued:", result.error.message || result.error);
        }).catch(function (error) {
            console.warn("[JulaDirect] Login alert could not be queued:", error && error.message);
        });
    });
})();
