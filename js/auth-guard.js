/* =========================================================
    JULADIRECT — AUTHENTICATION & AUTHORIZATION GUARD
    Workspace access is based on active public.user_roles rows.
    ========================================================= */

(() => {
    "use strict";

    const Guard = {

        async getSession() {
            if (!window.supabaseClient) {
                if (window.GamBasketAuth && typeof window.GamBasketAuth.getSession === "function") {
                    return await window.GamBasketAuth.getSession();
                }
                return null;
            }

            try {
                const {
                    data: { session },
                    error
                } = await window.supabaseClient.auth.getSession();

                if (error) {
                    console.error("Session error:", error);
                    return null;
                }

                return session;
            } catch (err) {
                console.error("Guard getSession:", err);
                return null;
            }
        },

        async getUserProfile(userId) {
            if (!userId) return null;
            const client = window.supabaseClient || window.GamBasketAuth?.getClient?.();
            if (!client) return { id: userId };

            try {
                const { data: authResult, error: authError } = await client.auth.getUser();
                if (authError) throw authError;
                const currentUser = authResult?.user;
                if (!currentUser || currentUser.id !== userId) {
                    return { id: userId };
                }
                const { data, error } = await client
                    .from("profiles")
                    .select("*")
                    .eq("id", currentUser.id)
                    .maybeSingle();
                if (error) throw error;
                return data || { id: currentUser.id };
            } catch (err) {
                console.error("Profile lookup error:", err.message);
                return { id: userId };
            }
        },

        normalizeRole(profile) {
            if (!profile) return null;

            return (
                profile.role ||
                profile.user_role ||
                profile.account_role ||
                null
            )?.toLowerCase() || null;
        },

        async getAuthContext() {
            const session = await this.getSession();

            if (!session?.user) {
                return null;
            }

            const profile = await this.getUserProfile(session.user.id);
            const roles = window.GamBasketAuth && typeof window.GamBasketAuth.getUserRoles === "function"
                ? await window.GamBasketAuth.getUserRoles()
                : [];
            const role = roles[0] || null;

            return {
                session,
                user: session.user,
                profile,
                roles,
                role,
                isAdmin: roles.includes("admin")
            };
        },

        roleAllowsWorkspace(role, requiredRole) {
            if (!requiredRole) {
                return true;
            }

            const req = requiredRole.toLowerCase();
            const cur = (role || "").toLowerCase();

            return cur === req;
        },

        async gatePage(requiredRole) {
            const context = await this.getAuthContext();

            if (!context) {
                this.showUnauthorized(requiredRole, true);
                return false;
            }

            if (context.roles.includes(requiredRole) || context.roles.includes("admin")) {
                window.GamBasketAuthContext = context;
                const gate = document.getElementById("authGate");
                const content = document.getElementById("protectedContent") || document.getElementById("sellerProtectedContent");
                if (gate) {
                    gate.hidden = true;
                    gate.style.display = "none";
                }
                if (content) {
                    content.hidden = false;
                    content.style.display = "";
                }
                return true;
            }

            this.showUnauthorized(requiredRole);
            return false;
        },

        redirectToLogin() {
            const current = window.location.pathname + window.location.search;

            const login =
                window.location.pathname.includes("/supplier/") ||
                window.location.pathname.includes("/admin/") ||
                window.location.pathname.includes("/delivery/") ||
                window.location.pathname.includes("/worker/") ||
                window.location.pathname.includes("/restaurant/")
                    ? "../login.html"
                    : "login.html";

            window.location.href = login + "?redirect=" + encodeURIComponent(current);
        },

        showUnauthorized(requiredRole, signedOut) {
            const role = ["restaurant", "seller", "delivery_worker", "marketplace_worker"].includes(requiredRole) ? requiredRole : "";
            const nested = /\/(supplier|restaurant|delivery|worker|admin)\//.test(window.location.pathname);
            const base = nested ? "../" : "";
            const R = {
                seller: { k: "For sellers", t: "Become a Seller on JulaDirect", c: "Open your own store and sell to customers across The Gambia.", cta: "Become a seller", pts: ["Free to list your products", "Orders and delivery managed for you", "Verified badge builds buyer trust"], alt: ["Only selling one item? Try Quick sell", base + "quick-sell.html"] },
                restaurant: { k: "For restaurants", t: "Bring your restaurant to JulaDirect", c: "Publish your menu and receive delivery or pickup orders.", cta: "Apply as a restaurant", pts: ["Your menu, live in minutes", "Delivery and pickup orders", "Accept JulaDirect gift cards"] },
                delivery_worker: { k: "For couriers", t: "Become a JulaDirect courier", c: "Deliver orders around your area on your own schedule.", cta: "Apply as a courier", pts: ["Work when it suits you", "Clear earnings for every delivery", "Manage jobs in the Courier Workspace"] },
                marketplace_worker: { k: "For operations", t: "Work with JulaDirect operations", c: "Help review listings, applications and reports.", cta: "Apply as an operations worker", pts: ["Review listings and sellers", "Handle reports and disputes", "Work in the Operations Workspace"] }
            }[role] || { k: "Join us", t: "Join JulaDirect", c: "Choose a role and apply to work with JulaDirect.", cta: "View opportunities", pts: [] };
            const here = window.location.pathname + window.location.search;
            const target = signedOut ? base + "login.html?redirect=" + encodeURIComponent(here) : base + "worker-apply.html" + (role ? "?role=" + encodeURIComponent(role) : "");
            const cta = signedOut ? "Log in to continue" : R.cta;
            const tick = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
            const existing = document.getElementById("jd-workspace-apply-modal");
            if (existing) existing.remove();
            const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
            const modal = document.createElement("div");
            modal.id = "jd-workspace-apply-modal";
            modal.setAttribute("role", "presentation");
            modal.innerHTML = `<style>
              #jd-workspace-apply-modal{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(7,17,43,.6);backdrop-filter:blur(10px);font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;animation:jdaf .25s ease both}
              #jd-workspace-apply-modal .c{width:min(100%,440px);max-height:calc(100vh - 32px);overflow:auto;background:#fff;border-radius:28px;box-shadow:0 30px 90px rgba(7,17,43,.35);color:#0a1a3f;animation:jdau .45s cubic-bezier(.34,1.4,.5,1) both}
              #jd-workspace-apply-modal .h{position:relative;padding:30px 26px 54px;background:linear-gradient(135deg,#1451e6,#0e3dbd 70%);color:#fff;overflow:hidden}
              #jd-workspace-apply-modal .h::before,#jd-workspace-apply-modal .h::after{content:"";position:absolute;border-radius:50%;background:rgba(255,255,255,.1)}
              #jd-workspace-apply-modal .h::before{width:200px;height:200px;right:-60px;top:-80px}#jd-workspace-apply-modal .h::after{width:120px;height:120px;left:-40px;bottom:-60px}
              #jd-workspace-apply-modal .k{position:relative;display:inline-block;font-size:11.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;background:rgba(255,255,255,.18);padding:5px 12px;border-radius:99px}
              #jd-workspace-apply-modal h2{position:relative;margin:14px 0 8px;font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-.03em}
              #jd-workspace-apply-modal .h p{position:relative;margin:0;font-size:14.5px;line-height:1.55;opacity:.92}
              #jd-workspace-apply-modal .b{position:relative;margin-top:-30px;padding:0 22px 24px}
              #jd-workspace-apply-modal ul{list-style:none;margin:0;padding:16px;background:#fff;border:1px solid #e1e8f5;border-radius:20px;box-shadow:0 10px 26px rgba(10,26,63,.08);display:grid;gap:12px}
              #jd-workspace-apply-modal li{display:flex;align-items:center;gap:12px;font-weight:650;font-size:14.5px}
              #jd-workspace-apply-modal li i{flex:none;width:28px;height:28px;border-radius:50%;background:#e7f6ef;color:#0b7a56;display:grid;place-items:center}
              #jd-workspace-apply-modal .go{display:flex;min-height:52px;margin-top:18px;align-items:center;justify-content:center;border-radius:16px;background:#1451e6;color:#fff;text-decoration:none;font-weight:800;font-size:15.5px;box-shadow:0 12px 24px rgba(20,81,230,.32);transition:transform .25s cubic-bezier(.34,1.56,.5,1),background .2s}
              #jd-workspace-apply-modal .go:hover{background:#0e3dbd;transform:translateY(-2px)}
              #jd-workspace-apply-modal .go:focus-visible,#jd-workspace-apply-modal .l:focus-visible{outline:3px solid #9db8f5;outline-offset:2px}
              #jd-workspace-apply-modal .l{display:block;margin-top:14px;text-align:center;color:#1451e6;font-size:13.5px;font-weight:700;text-decoration:none}
              #jd-workspace-apply-modal .l.m{color:#66759a;font-weight:650;margin-top:8px}
              @keyframes jdaf{from{opacity:0}}@keyframes jdau{from{opacity:0;transform:translateY(24px) scale(.96)}}
              @media(max-width:480px){#jd-workspace-apply-modal{align-items:end;padding:0}#jd-workspace-apply-modal .c{border-radius:28px 28px 0 0;max-height:92vh}#jd-workspace-apply-modal h2{font-size:23px}}
              @media(prefers-reduced-motion:reduce){#jd-workspace-apply-modal,#jd-workspace-apply-modal .c{animation:none}}
            </style><section class="c" role="dialog" aria-modal="true" aria-labelledby="jd-apply-modal-title">
              <div class="h"><span class="k">${esc(R.k)}</span><h2 id="jd-apply-modal-title">${esc(R.t)}</h2><p>${esc(R.c)}</p></div>
              <div class="b">${R.pts.length ? "<ul>" + R.pts.map(x => "<li><i>" + tick + "</i>" + esc(x) + "</li>").join("") + "</ul>" : ""}
              <a class="go" href="${target}">${esc(cta)}</a>
              ${R.alt && !signedOut ? `<a class="l" href="${R.alt[1]}">${esc(R.alt[0])}</a>` : ""}
              <a class="l m" href="${base}index.html">Not now · Back to JulaDirect</a></div>
            </section>`;
            document.body.appendChild(modal);
            const link = modal.querySelector(".go");
            if (link) link.focus();
        },

        requireAuth(actionName, onAuthenticated) {
            this.getAuthContext().then(ctx => {
                if (ctx?.user) {
                    if (typeof onAuthenticated === "function") onAuthenticated(ctx.user);
                } else {
                    this.redirectToLogin();
                }
            });
        },

        navigateProtected(href) {
            this.getAuthContext().then(ctx => {
                if (ctx?.user) {
                    window.location.href = href;
                } else {
                    const login = window.location.pathname.includes("/supplier/") ? "../login.html" : "login.html";
                    window.location.href = login + "?redirect=" + encodeURIComponent(href);
                }
            });
        }
    };

    window.GamBasketGuard = Guard;
    window.navigateProtectedPage = function (destination) {
        if (window.GamBasketGuard) {
            return window.GamBasketGuard.navigateProtected(destination);
        }
        window.location.href = destination;
    };
})();
