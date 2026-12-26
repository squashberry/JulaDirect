"use strict";

(() => {

    let users = [];
    let products = [];
    let orders = [];
    let workers = [];
    let reports = [];
    let sellerApplications = [];
    let sellerApplicationsError = null;
    let workerApplicationsError = null;
    let reportsLoadError = null;
    let reviewsLoadError = null;
    let stores = [];
    let websites = [];
    let messages = [];
    let reviews = [];
    let categories = [];
    let featured = [];
    let logs = [];
    let deliveryRequests = [];
    let inspectedDeliveryId = null;
    const tableErrors = new Map();

    let selectedUser = null;


    const $ = selector =>
        document.querySelector(selector);


    const $$ = selector =>
        [...document.querySelectorAll(selector)];


    function escapeHtml(value) {

        return String(value ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;")
            .replaceAll("'", "&#039;");
    }


    function money(value) {

        return `D ${Number(value || 0).toLocaleString()}`;
    }


    function date(value) {

        if (!value) {
            return "—";
        }

        return new Date(value)
            .toLocaleDateString(
                undefined,
                {
                    day:"2-digit",
                    month:"short",
                    year:"numeric"
                }
            );
    }


    async function session() {

        if (!window.GamBasketAuth) {
            throw new Error("Authentication unavailable.");
        }

        await window.GamBasketAuth.ready();

        const value =
            await window.GamBasketAuth.getSession();

        if (!value?.access_token) {
            throw new Error("Administrative session unavailable.");
        }

        return value;
    }


    // Admin data must use the singleton created in js/supabase.js.  In
    // particular, do not derive a REST URL from the current page or config.
    async function getAdminClient() {

        await session();

        const client =
            window.GamBasketAuth
                ?.getClient();

        if (!client) {
            throw new Error("Supabase client unavailable.");
        }

        return client;
    }


    function applyFilters(
        builder,
        query
    ) {

        const reserved = new Set([
            "select",
            "order",
            "limit",
            "offset",
            "on_conflict"
        ]);


        return Object.entries(query)
            .reduce(
                (
                    current,
                    [column, condition]
                ) => {

                    if (
                        reserved.has(column) ||
                        condition === undefined ||
                        condition === null
                    ) {
                        return current;
                    }


                    const value =
                        String(condition);

                    const dot =
                        value.indexOf(".");


                    if (dot < 1) {
                        return current.eq(
                            column,
                            condition
                        );
                    }


                    return current.filter(
                        column,
                        value.slice(0, dot),
                        value.slice(dot + 1)
                    );
                },
                builder
            );
    }


    function applyReadOptions(
        builder,
        query
    ) {

        let current =
            applyFilters(
                builder,
                query
            );


        if (query.order) {

            String(query.order)
                .split(",")
                .forEach(
                    item => {

                        const [column, direction] =
                            item.trim()
                                .split(".");


                        if (column) {
                            current =
                                current.order(
                                    column,
                                    {
                                        ascending:
                                            direction !== "desc"
                                    }
                                );
                        }
                    }
                );
        }


        if (
            query.limit !== undefined &&
            query.limit !== null
        ) {
            current =
                current.limit(
                    Number(query.limit)
                );
        }


        if (
            query.offset !== undefined &&
            query.offset !== null
        ) {
            const offset =
                Number(query.offset);

            const limit =
                Number(query.limit || 1000);

            current =
                current.range(
                    offset,
                    offset + limit - 1
                );
        }


        return current;
    }


    async function request(
        table,
        {
            method = "GET",
            query = {},
            body,
            prefer = "return=representation"
        } = {}
    ) {

        const client =
            await getAdminClient();

        const normalizedMethod =
            String(method)
                .toUpperCase();

        const returnRepresentation =
            !String(prefer)
                .includes("return=minimal");

        let operation;


        if (normalizedMethod === "GET") {

            operation =
                applyReadOptions(
                    client
                        .from(table)
                        .select(
                            query.select || "*"
                        ),
                    query
                );

        } else if (normalizedMethod === "POST") {

            operation =
                query.on_conflict
                    ? client
                        .from(table)
                        .upsert(
                            body,
                            {
                                onConflict:
                                    query.on_conflict
                            }
                        )
                    : client
                        .from(table)
                        .insert(body);

            if (returnRepresentation) {
                operation =
                    operation.select();
            }

        } else if (normalizedMethod === "PATCH") {

            operation =
                applyFilters(
                    client
                        .from(table)
                        .update(body),
                    query
                );

            if (returnRepresentation) {
                operation =
                    operation.select();
            }

        } else if (normalizedMethod === "DELETE") {

            operation =
                applyFilters(
                    client
                        .from(table)
                        .delete(),
                    query
                );

            if (returnRepresentation) {
                operation =
                    operation.select();
            }

        } else {
            throw new Error(
                `Unsupported database method: ${normalizedMethod}`
            );
        }


        const {
            data,
            error
        } = await operation;


        if (error) {

            tableErrors.set(
                table,
                error
            );

            console.error(
                "[JulaDirect Admin]",
                table,
                error
            );

            throw new Error(
                error.message ||
                error.hint ||
                "Database request failed."
            );
        }


        tableErrors.delete(table);


        return data;
    }


    async function rpc(
        functionName,
        parameters = {}
    ) {

        const client =
            await getAdminClient();

        const {
            data,
            error
        } = await client.rpc(
            functionName,
            parameters
        );


        if (error) {

            console.error(
                "[JulaDirect Admin RPC]",
                functionName,
                error
            );

            throw new Error(
                error.message ||
                error.hint ||
                "Administrative operation failed."
            );
        }


        return data;
    }


    function empty(
        text
    ) {

        return `
            <div class="admin-empty">
                ${escapeHtml(text)}
            </div>
        `;
    }


    function clearSectionError(section) {

        document
            .querySelector(
                `[data-admin-section-error="${section}"]`
            )
            ?.remove();
    }


    function showSectionError(
        section,
        error
    ) {

        console.error(
            `[JulaDirect Admin] ${section} section failed`,
            error
        );

        clearSectionError(section);

        const root =
            document.querySelector(
                `.admin-section[data-section="${section}"]`
            );

        if (!root) {
            return;
        }

        const notice =
            document.createElement("div");

        notice.className =
            "adm-state adm-state--error admin-section-error";

        notice.setAttribute("role", "alert");

        notice.dataset.adminSectionError =
            section;

        const msg = String(error?.message || "The database request failed.");

        notice.innerHTML =
            '<span class="adm-state__ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/></svg></span>' +
            '<span class="adm-state__txt">This section could not load<small></small></span>' +
            '<button class="adm-state__btn" type="button">Try again</button>';

        notice.querySelector("small").textContent = msg;

        notice.querySelector("button").addEventListener("click", () => {

            const job = sectionJobs.get(section);

            if (!job) { window.location.reload(); return; }

            notice.querySelector("button").disabled = true;
            notice.querySelector("button").textContent = "Loading…";

            loadAdminSection(section, job.loader, job.tables);
        });

        root.prepend(notice);
    }


    const sectionJobs = new Map();

    async function loadAdminSection(
        section,
        loader,
        tables = []
    ) {

        sectionJobs.set(section, { loader, tables });

        try {

            await loader();

            const tableError =
                tables
                    .map(table => tableErrors.get(table))
                    .find(Boolean);

            if (tableError) {
                showSectionError(section, tableError);
            } else {
                clearSectionError(section);
            }

        } catch (error) {

            showSectionError(section, error);
        }
    }


    function renderAdminSection(
        section,
        renderer
    ) {

        try {
            renderer();
        } catch (error) {
            showSectionError(section, error);
        }
    }


    /* ========================================================
       BOOT
    ======================================================== */

    async function boot() {

        const text =
            $("#adminLoaderText");

        const bar =
            $("#adminLoaderBar");


        try {

            const step = (label, progress) => { text.textContent = label; bar.style.width = progress + "%"; };

            step("Verifying administrator authorization", 18);

            const allowed =
                await window.GamBasketGuard
                    .gatePage("admin");


            if (!allowed) {
                return;
            }

            step("Loading accounts, marketplace and sellers", 55);

            await loadEverything();

            step("Preparing your workspace", 100);


            $("#adminLoader").hidden =
                true;

            $("#adminApplication").hidden =
                false;


            openPage(getInitialAdminPage());

        } catch (error) {

            console.error(
                "[JulaDirect Admin Boot]",
                error
            );

            text.textContent =
                "Unable to initialize the administration center.";

            bar.style.width =
                "100%";
        }
    }


    /* ========================================================
       NAVIGATION
    ======================================================== */

    const pageTitles = {

        overview:"Overview",
        "business-trust":"Trust & Safety",
        "business-growth":"Growth tools",
        users:"Users",
        sellers:"Sellers",
        products:"Products",
        orders:"Orders",
        deliveries:"Deliveries",
        workers:"Worker Applications",
        moderation:"Moderation",
        messages:"Messages",
        reviews:"Reviews",
        earnings:"Earnings",
        treasury:"Treasury & Backups",
        promotions:"Promotions",
        websites:"Business Websites",
        plans:"Seller Plans",
        categories:"Categories",
        featured:"Featured Products",
        analytics:"Analytics",
        logs:"Audit Logs",
        settings:"Settings",
        affiliate:"Affiliate Center"
    };


    const MOVED = { analytics: "embed:analytics", affiliate: "embed:affiliates" };

    function getInitialAdminPage() {
        const params = new URLSearchParams(window.location.search);
        const requested = (
            params.get("page") ||
            params.get("tab") ||
            window.location.hash.replace(/^#/, "") ||
            "overview"
        ).trim().toLowerCase();

        // Keep legacy admin URLs useful while the central console remains
        // the single source of truth for workspace data and permissions.
        const aliases = {
            reports: "moderation",
            suppliers: "sellers",
            quote: "messages",
            quotes: "messages"
        };
        const page = aliases[requested] || requested;
        if (MOVED[page]) return MOVED[page];
        const tool = window.AdminNav && AdminNav.find(page);
        if (tool && tool.href && !tool.full) return "embed:" + tool.k;
        const exists = Object.prototype.hasOwnProperty.call(pageTitles, page) &&
            $$(".admin-section").some(section => section.dataset.section === page);

        return exists ? page : "overview";
    }


    /* pages that became standalone: any old link or tile that asks for them goes to the real page */
    /* the old in-console Analytics / Affiliate sections were replaced by the full tools */

    function openPage(
        page,
        query
    ) {

        if (MOVED[page]) page = MOVED[page];
        const isEmbed = window.AdminEmbed && AdminEmbed.isEmbed(page);
        const embedItem = isEmbed ? AdminNav.find(AdminEmbed.key(page)) : null;
        if (isEmbed && !embedItem) page = "overview";

        $$(".admin-section")
            .forEach(
                section =>
                    section.classList.toggle(
                        "active",
                        section.dataset.section === (isEmbed && embedItem ? "embed" : page)
                    )
            );

        if (!isEmbed && window.AdminEmbed) AdminEmbed.close();


        $$(".admin-nav-item")
            .forEach(
                button =>
                    button.classList.toggle(
                        "active",
                        button.dataset.page === page
                    )
            );


        $("#pageTitle")
            .textContent =
            (embedItem && embedItem.t) ||
            pageTitles[page] ||
            "Overview";


        if (
            window.innerWidth <= 1100
        ) {

            $("#adminSidebar")
                .classList.remove(
                    "open"
                );

            $("#adminMobileBackdrop")
                .hidden = true;
        }


        window.scrollTo({
            top:0,
            behavior:"smooth"
        });


        if (embedItem) { AdminEmbed.open(embedItem.k, query); return; }
        if (window.AdminBusiness && window.AdminBusiness[page]) window.AdminBusiness[page]();
        try { if (!isEmbed) history.replaceState(null, "", page === "overview" ? location.pathname : "?page=" + page); } catch (e) {}

        switch (page) {

            case "users":
                renderUsers();
                break;

            case "sellers":
                renderSellers();
                break;

            case "products":
                renderProducts();
                break;

            case "orders":
                renderOrders();
                break;

            case "deliveries":
                renderDeliveries();
                break;

            case "workers":
                renderWorkers();
                break;

            case "moderation":
                renderReports();
                break;

            case "messages":
                renderMessages();
                break;

            case "reviews":
                renderReviews();
                break;

            case "websites":
                renderWebsites();
                break;

            case "plans":
                renderPlans();
                break;

            case "categories":
                renderCategories();
                break;

            case "featured":
                renderFeatured();
                break;

            case "analytics":
                renderAnalytics();
                break;

            case "logs":
                renderLogs();
                break;

            case "settings":
                loadSettings();
                break;
        }
    }


    $$(".admin-nav-item[data-page]")
        .forEach(
            button =>
                button.addEventListener(
                    "click",
                    () =>
                        openPage(
                            button.dataset.page
                        )
                )
        );


    $$("[data-open-section]")
        .forEach(
            button =>
                button.addEventListener(
                    "click",
                    () =>
                        openPage(
                            button.dataset.openSection
                        )
                )
        );


    $("#mobileMenuBtn")
        ?.addEventListener(
            "click",
            () => {

                $("#adminSidebar")
                    .classList.toggle("open");

                $("#adminMobileBackdrop")
                    .hidden =
                    !$("#adminSidebar")
                        .classList.contains("open");
            }
        );


    $("#adminMobileBackdrop")
        ?.addEventListener(
            "click",
            () => {

                $("#adminSidebar")
                    .classList.remove(
                        "open"
                    );

                $("#adminMobileBackdrop")
                    .hidden = true;

            }
        );


    /* ========================================================
       THEME
    ======================================================== */

    function syncTheme() {

        const dark =
            document.documentElement
                .classList
                .contains("dark");

        $("#themeLabel")
            .textContent =
            dark
                ? "Light mode"
                : "Dark mode";
    }


    function toggleTheme() {

        const dark =
            document.documentElement
                .classList
                .toggle("dark");


        try {

            localStorage.setItem(
                "gambasket-theme",
                dark
                    ? "dark"
                    : "light"
            );

        } catch (_) {}


        syncTheme();
    }


    $("#adminThemeBtn")
        ?.addEventListener(
            "click",
            toggleTheme
        );

    $("#mobileThemeBtn")
        ?.addEventListener(
            "click",
            toggleTheme
        );

    syncTheme();


    /* ========================================================
       USERS
    ======================================================== */

    async function loadUsers() {

        const allUsers = await rpc("admin_list_users") || [];
        users = allUsers;

        $("#countUsers")
            .textContent =
            users.length;

        $("#statUsers")
            .textContent =
            users.length;
    }


    function filteredUsers() {

        const query =
            (
                $("#userSearch")
                    ?.value ||
                ""
            )
                .trim()
                .toLowerCase();


        const role =
            $("#userRoleFilter")
                ?.value ||
            "all";


        return users.filter(
            user => {

                const name =
                    `${user.first_name || ""} ${user.last_name || ""}`
                        .toLowerCase();

                const email =
                    String(
                        user.email ||
                        ""
                    ).toLowerCase();

                const phone =
                    String(
                        user.phone ||
                        ""
                    ).toLowerCase();


                const matchesText =
                    !query ||
                    name.includes(query) ||
                    email.includes(query) ||
                    phone.includes(query);


                if (!matchesText) {
                    return false;
                }


                if (
                    role ===
                    "banned"
                ) {

                    return Boolean(
                        user.is_banned
                    );
                }


                if (
                    role ===
                    "all"
                ) {

                    return true;
                }


                return (
                    user.roles ||
                    []
                )
                .includes(
                    role
                );
            }
        );
    }


    function renderUsers() {

        const list =
            filteredUsers();


        const container =
            $("#usersTable");


        if (!list.length) {

            container.innerHTML =
                empty(
                    "No users match your current filters."
                );

            return;
        }


        container.innerHTML = `
            <table class="admin-table">

                <thead>

                    <tr>
                        <th>User</th>
                        <th>Roles</th>
                        <th>Products</th>
                        <th>Orders</th>
                        <th>Status</th>
                        <th>Joined</th>
                        <th></th>
                    </tr>

                </thead>

                <tbody>

                    ${list
                        .map(
                            user => {

                                const name =
                                    `${user.first_name || ""} ${user.last_name || ""}`
                                        .trim() ||
                                    "User";


                                const initial =
                                    name[0]
                                        ?.toUpperCase() ||
                                    "U";


                                return `
                                    <tr>

                                        <td>

                                            <div class="admin-user-cell">

                                                <div class="admin-avatar">
                                                    ${escapeHtml(initial)}
                                                </div>

                                                <div>

                                                    <strong>
                                                        ${escapeHtml(name)}
                                                    </strong>

                                                    <div
                                                        style="
                                                            color:var(--text-secondary);
                                                            font-size:7px;
                                                            margin-top:3px;
                                                        "
                                                    >
                                                        ${escapeHtml(
                                                            user.email ||
                                                            "No email"
                                                        )}
                                                    </div>

                                                </div>

                                            </div>

                                        </td>


                                        <td>

                                            <div class="admin-role-pills">

                                                ${
                                                    (
                                                        user.roles ||
                                                        []
                                                    )
                                                    .map(
                                                        role =>
                                                            `
                                                                <span class="admin-role-pill">
                                                                    ${escapeHtml(role)}
                                                                </span>
                                                            `
                                                    )
                                                    .join("")
                                                }

                                            </div>

                                        </td>


                                        <td>
                                            ${user.product_count || 0}
                                        </td>


                                        <td>
                                            ${user.order_count || 0}
                                        </td>


                                        <td>

                                            ${
                                                user.is_banned
                                                    ? `
                                                        <span class="admin-ban-pill">
                                                            BANNED
                                                        </span>
                                                    `
                                                    : `
                                                        <span
                                                            style="
                                                                color:#16a34a;
                                                                font-size:7px;
                                                                font-weight:850;
                                                            "
                                                        >
                                                            ACTIVE
                                                        </span>
                                                    `
                                            }

                                        </td>


                                        <td>
                                            ${date(
                                                user.created_at
                                            )}
                                        </td>


                                        <td>

                                            <button
                                                class="admin-small-button"
                                                data-user-id="${escapeHtml(
                                                    user.id
                                                )}"
                                                type="button"
                                            >
                                                Inspect
                                            </button>

                                        </td>

                                    </tr>
                                `;
                            }
                        )
                        .join("")
                    }

                </tbody>

            </table>
        `;


        $$("[data-user-id]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () =>
                            openUser(
                                button.dataset.userId
                            )
                    )
            );
    }


    $("#userSearch")
        ?.addEventListener(
            "input",
            renderUsers
        );


    $("#userRoleFilter")
        ?.addEventListener(
            "change",
            renderUsers
        );


    /* ========================================================
       USER DRAWER
    ======================================================== */

    async function openUser(
        userId
    ) {

        $("#userDrawer")
            .classList.add("open");

        $("#userDrawer")
            .setAttribute(
                "aria-hidden",
                "false"
            );


        $("#userDrawerContent")
            .innerHTML =
            empty(
                "Loading complete user profile..."
            );


        const bundle =
            await rpc(
                "admin_get_user_bundle",
                {
                    p_user_id:
                        userId
                }
            );


        selectedUser = {
            id:userId,
            ...bundle
        };


        renderUserDrawer();
    }


    function closeUser() {

        $("#userDrawer")
            .classList.remove(
                "open"
            );

        $("#userDrawer")
            .setAttribute(
                "aria-hidden",
                "true"
            );

        selectedUser = null;
    }


    $("#closeUserDrawer")
        ?.addEventListener(
            "click",
            closeUser
        );


    $("#userDrawerBackdrop")
        ?.addEventListener(
            "click",
            closeUser
        );


    function renderUserDrawer() {

        const profile =
            selectedUser?.profile;


        if (!profile) {
            return;
        }


        const name =
            `${profile.first_name || ""} ${profile.last_name || ""}`
                .trim() ||
            "User";


        const roleObjects = selectedUser.roles || [];
        // NULL legacy flags are treated as active, matching database helpers.
        const activeRoleIds = new Set(roleObjects.filter(role => role.is_active !== false).map(role => role.role_id));
        // Buyer is the default account type, not an optional permission.
        // Seller access is governed by the seller application/verification lifecycle.
        const roleGroups = [
            { title: "Business access", roles: [{ id: "supplier", label: "Supplier" }, { id: "restaurant", label: "Restaurant" }] },
            { title: "Operations access", roles: [{ id: "delivery_worker", label: "Delivery worker" }, { id: "marketplace_worker", label: "Marketplace worker" }] },
            { title: "Growth access", roles: [{ id: "affiliate", label: "Affiliate" }] }
        ];


        $("#drawerUserName")
            .textContent =
            name;


        $("#userDrawerContent")
            .innerHTML = `

                <div class="admin-drawer-hero">

                    <div class="admin-avatar">
                        ${escapeHtml(
                            name[0]
                                ?.toUpperCase() ||
                            "U"
                        )}
                    </div>

                    <div>

                        <strong
                            style="
                                display:block;
                                color:var(--text);
                                font-size:13px;
                            "
                        >
                            ${escapeHtml(name)}
                        </strong>

                        <span
                            style="
                                display:block;
                                margin-top:3px;
                                color:var(--text-secondary);
                                font-size:8px;
                            "
                        >
                            ${escapeHtml(
                                profile.email ||
                                ""
                            )}
                        </span>

                        <span
                            style="
                                display:block;
                                margin-top:3px;
                                color:var(--text-secondary);
                                font-size:7px;
                            "
                        >
                            ${escapeHtml(
                                profile.phone ||
                                "No phone number"
                            )}
                        </span>

                    </div>

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Account overview
                    </h3>

                    <div class="admin-drawer-grid">

                        <div class="admin-drawer-stat">
                            <span>Products</span>
                            <strong>
                                ${(selectedUser.products || []).length}
                            </strong>
                        </div>

                        <div class="admin-drawer-stat">
                            <span>Orders</span>
                            <strong>
                                ${(selectedUser.orders || []).length}
                            </strong>
                        </div>

                        <div class="admin-drawer-stat">
                            <span>Stores</span>
                            <strong>
                                ${(selectedUser.stores || []).length}
                            </strong>
                        </div>

                        <div class="admin-drawer-stat">
                            <span>Websites</span>
                            <strong>
                                ${(selectedUser.websites || []).length}
                            </strong>
                        </div>

                        <div class="admin-drawer-stat">
                            <span>Applications</span>
                            <strong>
                                ${
                                    (
                                        selectedUser.worker_applications ||
                                        []
                                    ).length +
                                    (
                                        selectedUser.seller_applications ||
                                        []
                                    ).length
                                }
                            </strong>
                        </div>

                        <div class="admin-drawer-stat">
                            <span>Worker earnings</span>
                            <strong>
                                ${money(
                                    (
                                        selectedUser.earnings ||
                                        []
                                    )
                                    .reduce(
                                        (
                                            total,
                                            record
                                        ) =>
                                            total +
                                            Number(
                                                record.amount ||
                                                0
                                            ),
                                        0
                                    )
                                )}
                            </strong>
                        </div>

                    </div>

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Account access
                    </h3>

                    <div class="admin-role-control" style="margin-bottom:12px;">
                        <span><strong>Buyer account</strong><small style="display:block;color:var(--text-secondary);font-size:9px;margin-top:3px;">Default access for every registered customer. This is not an assignable or removable role.</small></span>
                        <span class="admin-status-badge">Standard</span>
                    </div>

                    <div class="admin-role-control" style="margin-bottom:12px;">
                        <span><strong>Seller access</strong><small style="display:block;color:var(--text-secondary);font-size:9px;margin-top:3px;">${activeRoleIds.has("seller") ? "Seller role is active." : "No active seller role."} Managed through seller applications and verification, not this role inspector.</small></span>
                        <span class="admin-status-badge">${activeRoleIds.has("seller") ? "Seller" : "Buyer only"}</span>
                    </div>

                    <h4 style="margin:14px 0 8px;color:var(--text-secondary);font-size:10px;text-transform:uppercase;letter-spacing:.08em;">Additional permissions</h4>
                    <div class="admin-role-controls">
                        ${roleGroups.map(group => `
                            <section class="admin-role-group" style="width:100%;margin:0 0 14px;">
                                <h4 style="margin:0 0 7px;color:var(--text-secondary);font-size:9px;text-transform:uppercase;letter-spacing:.08em;">${escapeHtml(group.title)}</h4>
                                ${group.roles.map(item => {
                                    const active = activeRoleIds.has(item.id);
                                    return `
                                        <div class="admin-role-control">
                                            <span>${escapeHtml(item.label)} <small style="display:block;color:var(--text-secondary);font-size:9px;margin-top:3px;">${active ? "Currently assigned" : "Not assigned"}</small></span>
                                            <button class="${active ? "admin-small-button red" : "admin-small-button"}" data-role-action="${active ? "remove" : "assign"}" data-role-id="${escapeHtml(item.id)}" type="button">${active ? "Remove role" : "Assign role"}</button>
                                        </div>
                                    `;
                                }).join("")}
                            </section>
                        `).join("")}
                    </div>

                    <section class="admin-role-group admin-admin-access" style="width:100%;margin-top:18px;padding:13px;border:1px solid var(--border,#ddd);border-radius:10px;">
                        <h4 style="margin:0 0 5px;font-size:11px;">Administrator access</h4>
                        <p style="margin:0 0 10px;color:var(--text-secondary);font-size:10px;line-height:1.5;">Platform-wide control of users, settings, payments and marketplace operations. Only grant this access to trusted administrators.</p>
                        <div class="admin-role-control">
                            <span><strong>Administrator</strong><small style="display:block;color:var(--text-secondary);font-size:9px;margin-top:3px;">${activeRoleIds.has("admin") ? "Administrator access is assigned" : "No administrator access"}</small></span>
                            ${activeRoleIds.has("admin")
                                ? '<button class="admin-small-button red" data-role-action="remove" data-role-id="admin" type="button">Revoke admin access</button>'
                                : '<button class="admin-small-button" data-role-action="assign" data-role-id="admin" type="button">Grant admin access</button>'}
                        </div>
                    </section>

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Seller stores
                    </h3>

                    ${
                        selectedUser.stores?.length
                            ? selectedUser.stores
                                .map(
                                    store => `
                                        <div
                                            class="admin-drawer-stat"
                                            style="margin-bottom:7px;"
                                        >

                                            <span>
                                                Store
                                            </span>

                                            <strong
                                                style="
                                                    font-size:11px;
                                                "
                                            >
                                                ${escapeHtml(
                                                    store.name ||
                                                    "Unnamed store"
                                                )}
                                            </strong>

                                            <span
                                                style="
                                                    margin-top:4px;
                                                "
                                            >
                                                Plan:
                                                ${escapeHtml(
                                                    store.plan_key ||
                                                    "quick_sell"
                                                )}
                                            </span>

                                        </div>
                                    `
                                )
                                .join("")
                            : empty(
                                "This account has no seller store."
                            )
                    }

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Business websites
                    </h3>

                    ${
                        selectedUser.websites?.length
                            ? selectedUser.websites
                                .map(
                                    website => `

                                        <div
                                            class="admin-drawer-stat"
                                            style="margin-bottom:7px;"
                                        >

                                            <span>
                                                ${escapeHtml(
                                                    website.template_key ||
                                                    "Website"
                                                )}
                                            </span>

                                            <strong
                                                style="
                                                    font-size:11px;
                                                "
                                            >
                                                ${escapeHtml(
                                                    website.business_name
                                                )}
                                            </strong>

                                            <a
                                                href="#"
                                                data-view-site="${escapeHtml(
                                                    website.id
                                                )}"
                                                style="
                                                    display:inline-block;
                                                    margin-top:5px;
                                                    color:#2563eb;
                                                    font-size:7px;
                                                "
                                            >
                                                ${
                                                    escapeHtml(
                                                        website.subdomain ||
                                                        ""
                                                    )
                                                }
                                            </a>

                                        </div>

                                    `
                                )
                                .join("")
                            : empty(
                                "No business websites."
                            )
                    }

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Products
                    </h3>

                    ${
                        selectedUser.products?.length
                            ? selectedUser.products
                                .slice(0,12)
                                .map(
                                    product => `

                                        <div
                                            style="
                                                display:flex;
                                                align-items:center;
                                                justify-content:space-between;
                                                gap:10px;
                                                padding:9px 0;
                                                border-bottom:1px solid var(--border);
                                            "
                                        >

                                            <span
                                                style="
                                                    color:var(--text);
                                                    font-size:8px;
                                                "
                                            >
                                                ${escapeHtml(
                                                    product.title
                                                )}
                                            </span>

                                            <strong
                                                style="
                                                    color:#2563eb;
                                                    font-size:8px;
                                                "
                                            >
                                                ${money(
                                                    product.price
                                                )}
                                            </strong>

                                        </div>

                                    `
                                )
                                .join("")
                            : empty(
                                "No products."
                            )
                    }

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Applications
                    </h3>

                    ${
                        [
                            ...(selectedUser.seller_applications || []),
                            ...(selectedUser.worker_applications || [])
                        ].length
                            ? [
                                ...(selectedUser.seller_applications || []),
                                ...(selectedUser.worker_applications || [])
                            ]
                                .map(
                                    application => `

                                        <div
                                            class="admin-drawer-stat"
                                            style="margin-bottom:7px;"
                                        >

                                            <span>
                                                Application
                                            </span>

                                            <strong
                                                style="
                                                    font-size:10px;
                                                "
                                            >
                                                ${
                                                    escapeHtml(
                                                        application.worker_type ||
                                                        application.application_type ||
                                                        "Application"
                                                    )
                                                }
                                            </strong>

                                            <span>
                                                Status:
                                                ${
                                                    escapeHtml(
                                                        application.status ||
                                                        "pending"
                                                    )
                                                }
                                            </span>

                                        </div>

                                    `
                                )
                                .join("")
                            : empty(
                                "No worker or seller applications."
                            )
                    }

                </div>


                <div class="admin-drawer-section">

                    <h3>
                        Account controls
                    </h3>

                    <div class="admin-user-action-grid">

                        <button
                            id="drawerBanUser"
                            class="admin-small-button red"
                            type="button"
                        >
                            ${
                                profile.is_banned
                                    ? "Unban account"
                                    : "Ban account"
                            }
                        </button>

                        <button
                            id="drawerDeleteUser"
                            class="admin-small-button red"
                            type="button"
                        >Delete account</button>

                        <button
                            id="drawerRefreshUser"
                            class="admin-small-button"
                            type="button"
                        >
                            Refresh profile
                        </button>

                    </div>

                </div>

            `;


        $("[data-role-action]").forEach(button => {
            button.addEventListener("click", async () => {
                const role = button.dataset.roleId;
                const enable = button.dataset.roleAction === "assign";
                if (role === "buyer" || role === "seller") {
                    alert(role === "buyer"
                        ? "Buyer is the default account type and cannot be assigned or removed."
                        : "Seller access is managed through seller applications and verification, not manual role toggles.");
                    return;
                }
                const isAdminRole = role === "admin";
                const actionLabel = isAdminRole
                    ? (enable ? "grant administrator access" : "revoke administrator access")
                    : (enable ? "assign this role" : "remove this role");
                const warning = isAdminRole
                    ? "\\n\\nAdministrator access gives this account platform-wide privileges."
                    : role === "seller" && enable
                        ? "\\n\\nThis creates/reactivates a seller profile in pending verification status. It does not approve the seller."
                        : "";
                if (!window.confirm(`Are you sure you want to ${actionLabel} for ${name}?${warning}`)) return;
                button.disabled = true;
                try {
                    const result = await rpc("admin_set_user_role", { p_user_id: profile.id, p_role_id: role, p_enabled: enable });
                    if (result === false) throw new Error("The role change was not confirmed by the server.");
                    await refreshUserDrawer(profile.id);
                    await loadUsers();
                    renderUsers();
                    const current = await window.GamBasketAuth?.getUser?.();
                    if (current?.id === profile.id) {
                        const freshRoles = await window.GamBasketAuth.getUserRoles();
                        window.dispatchEvent(new CustomEvent("gambasket:auth:change", { detail: { event: "ROLE_UPDATED", user: current, roles: freshRoles } }));
                    }
                } catch (error) {
                    alert(error?.message || "Could not update this role. No change has been confirmed.");
                    button.disabled = false;
                }
            });
        });


        $("#drawerBanUser")
            ?.addEventListener(
                "click",
                async () => {

                    const ban =
                        !profile.is_banned;


                    let reason = null;


                    if (ban) {

                        reason =
                            prompt(
                                "Reason for banning this account:"
                            );


                        if (
                            reason === null
                        ) {
                            return;
                        }
                    }


                    await rpc(
                        "admin_set_user_ban",
                        {
                            p_user_id:
                                profile.id,

                            p_banned:
                                ban,

                            p_reason:
                                reason
                        }
                    );


                    await refreshUserDrawer(
                        profile.id
                    );

                    await loadUsers();

                    renderUsers();
                }
            );


        $("#drawerDeleteUser")?.addEventListener("click", async (event) => {
            const button = event.currentTarget;
            const email = String(profile.email || "").trim();
            if (!email) { alert("Account email unavailable."); return; }
            const confirmation = prompt("Permanently delete this account? Type its email to confirm: " + email);
            if (confirmation !== email) return;
            button.disabled = true;
            try {
                await rpc("admin_delete_user", { p_user_id: profile.id, p_confirmation: confirmation });
                await loadUsers();
                renderUsers();
                closeUser();
                alert("Account deleted.");
            } catch (error) {
                alert(error.message || "Deletion failed. Account may have retained records.");
            } finally { button.disabled = false; }
        });

        $("#drawerRefreshUser")
            ?.addEventListener(
                "click",
                () =>
                    refreshUserDrawer(
                        profile.id
                    )
            );
    }


    async function refreshUserDrawer(
        userId
    ) {

        const bundle =
            await rpc(
                "admin_get_user_bundle",
                {
                    p_user_id:
                        userId
                }
            );


        selectedUser = {
            id:userId,
            ...bundle
        };


        renderUserDrawer();
    }


    /* ========================================================
       PRODUCTS
    ======================================================== */

    async function loadProducts() {

        try {

            products =
                await request(
                    "products",
                    {
                        query:{
                            select:
                                "id,seller_id,title,price,currency,main_image,status,created_at",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {

            console.error(error);

            products = [];
        }


        $("#countProducts")
            .textContent =
            products.length;

        $("#statProducts")
            .textContent =
            products.length;

        $("#productTotal")
            .textContent =
            products.length;

        $("#productPending")
            .textContent =
            products.filter(
                product =>
                    ["pending", "pending_review"].includes(product.status)
            ).length;

        $("#productApproved")
            .textContent =
            products.filter(
                product =>
                    [
                        "approved",
                        "active"
                    ]
                    .includes(
                        product.status
                    )
            ).length;

        $("#productRejected")
            .textContent =
            products.filter(
                product =>
                    product.status ===
                    "rejected"
            ).length;
    }


    function renderProducts() {

        const pending =
            products.filter(
                product =>
                    ["pending", "pending_review"].includes(product.status)
            );


        if (!pending.length) {

            $("#productsList")
                .innerHTML =
                empty(
                    "No products are currently waiting for moderation."
                );

            return;
        }


        $("#productsList")
            .innerHTML =
            pending
                .map(
                    product => `

                        <article class="admin-product-card">

                            <div
                                class="admin-product-image"
                                style="${
                                    product.main_image
                                        ? `background-image:url("${escapeHtml(
                                            product.main_image
                                        )}")`
                                        : ""
                                }"
                            ></div>

                            <div class="admin-product-copy">

                                <strong>
                                    ${escapeHtml(
                                        product.title
                                    )}
                                </strong>

                                <span>
                                    ${money(
                                        product.price
                                    )}
                                </span>

                                <div class="admin-product-actions">

                                    <button
                                        class="admin-small-button green"
                                        data-approve-product="${escapeHtml(
                                            product.id
                                        )}"
                                        type="button"
                                    >
                                        Approve
                                    </button>

                                    <button
                                        class="admin-small-button red"
                                        data-reject-product="${escapeHtml(
                                            product.id
                                        )}"
                                        type="button"
                                    >
                                        Reject
                                    </button>

                                </div>

                            </div>

                        </article>
                    `
                )
                .join("");


        $$("[data-approve-product]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () =>
                            moderateProduct(
                                button.dataset.approveProduct,
                                "approved"
                            )
                    )
            );


        $$("[data-reject-product]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () =>
                            moderateProduct(
                                button.dataset.rejectProduct,
                                "rejected"
                            )
                    )
            );
    }


    async function moderateProduct(
        productId,
        status
    ) {

        let reason = null;


        if (
            status === "rejected"
        ) {

            reason =
                prompt(
                    "Reason for rejection:"
                );


            if (
                reason === null
            ) {
                return;
            }
        }


        try {
            // Use the audited marketplace moderation RPC. A direct products
            // PATCH skips the moderation activity log and can drift from
            // the pending_review workflow used by current seller listings.
            await rpc("moderate_product_listing", {
                p_product_id: productId,
                p_status: status,
                p_reason: reason
            });

            await loadProducts();
            renderProducts();
        } catch (error) {
            console.error("[JulaDirect Admin] Product moderation failed:", error);
            alert(error.message || "Could not update this product. Please try again.");
        }
    }


    /* ========================================================
       ORDERS
    ======================================================== */

    async function loadOrders() {

        try {

            orders =
                await request(
                    "orders",
                    {
                        query:{
                            select:
                                "id,order_number,total,currency,order_status,buyer_id,seller_id,created_at",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {

            console.error(error);

            orders = [];
        }


        $("#countOrders")
            .textContent =
            orders.length;

        $("#statOrders")
            .textContent =
            orders.length;

        $("#ordersTotal")
            .textContent =
            orders.length;

        $("#ordersPending")
            .textContent =
            orders.filter(
                order =>
                    order.order_status ===
                    "pending"
            ).length;

        $("#ordersProcessing")
            .textContent =
            orders.filter(
                order =>
                    order.order_status ===
                    "processing"
            ).length;

        $("#ordersCompleted")
            .textContent =
            orders.filter(
                order =>
                    [
                        "delivered",
                        "completed"
                    ]
                    .includes(
                        order.order_status
                    )
            ).length;


        $("#statGMV")
            .textContent =
            money(
                orders.reduce(
                    (
                        total,
                        order
                    ) =>
                        total +
                        Number(
                            order.total ||
                            0
                        ),
                    0
                )
            );
    }


    function renderOrders() {

        if (!orders.length) {

            $("#ordersList")
                .innerHTML =
                empty(
                    "No orders have been recorded yet."
                );

            return;
        }


        $("#ordersList")
            .innerHTML = `
                <table class="admin-table">

                    <thead>
                        <tr>
                            <th>Order</th>
                            <th>Value</th>
                            <th>Status</th>
                            <th>Buyer</th>
                            <th>Seller</th>
                            <th>Date</th>
                        </tr>
                    </thead>

                    <tbody>

                        ${orders
                            .map(
                                order => `

                                    <tr>

                                        <td>
                                            #${escapeHtml(
                                                String(
                                                    order.id
                                                )
                                                .slice(
                                                    0,
                                                    8
                                                )
                                            )}
                                        </td>

                                        <td>
                                            ${money(
                                                order.total
                                            )}
                                        </td>

                                        <td>

                                            <span class="admin-role-pill">
                                                ${escapeHtml(
                                                    order.order_status ||
                                                    "pending"
                                                )}
                                            </span>

                                        </td>

                                        <td>
                                            ${escapeHtml(
                                                String(
                                                    order.buyer_id ||
                                                    ""
                                                )
                                                .slice(
                                                    0,
                                                    8
                                                )
                                            )}
                                        </td>

                                        <td>
                                            ${escapeHtml(
                                                String(
                                                    order.seller_id ||
                                                    ""
                                                )
                                                .slice(
                                                    0,
                                                    8
                                                )
                                            )}
                                        </td>

                                        <td>
                                            ${date(
                                                order.created_at
                                            )}
                                        </td>

                                    </tr>
                                `
                            )
                            .join("")
                        }

                    </tbody>

                </table>
            `;
    }


    /* ========================================================
       SELLERS
    ======================================================== */

    async function loadSellers() {
        sellerApplicationsError = null;
        try {

            sellerApplications =
                await request(
                    "seller_applications",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {
            sellerApplications = [];
            sellerApplicationsError = error?.message || "Database request failed.";
        }
        if (!sellerApplicationsError) sellerApplicationsError = null;


        try {

            stores =
                await request(
                    "stores",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (_) {

            stores = [];
        }


        $("#sellerApplicationsCount")
            .textContent =
            sellerApplications.filter(
                application =>
                    application.status ===
                    "pending" ||
                    !application.status
            ).length;


        $("#approvedSellerCount")
            .textContent =
            users.filter(
                user =>
                    user.roles?.includes(
                        "seller"
                    )
            ).length;


        $("#storesCount")
            .textContent =
            stores.length;
    }


    function renderSellers() {
        if (sellerApplicationsError) {
            $("#sellerApplicationsList").innerHTML = empty("Seller applications could not be loaded: " + sellerApplicationsError);
            return;
        }

        if (
            !sellerApplications.length
        ) {

            $("#sellerApplicationsList")
                .innerHTML =
                empty(
                    "There are no seller applications to review."
                );

            return;
        }


        $("#sellerApplicationsList")
            .innerHTML =
            sellerApplications
                .map(
                    application => `

                        <div class="admin-list-item">
                            <div class="admin-list-icon">S</div>
                            <div class="admin-list-copy">
                                <strong>${escapeHtml(application.business_name || application.full_name || "Seller application")}</strong>
                                <span>${escapeHtml(application.full_name || "Applicant")} · ${escapeHtml(application.business_category || "Business")} · ${escapeHtml(application.status || "pending")}</span>
                                <span>${escapeHtml(application.phone || "")} · ${escapeHtml(application.store_location || "")}</span>
                                ${application.review_notes ? `<span>Review note: ${escapeHtml(application.review_notes)}</span>` : ""}
                            </div>
                            <div class="admin-list-actions">
                                ${(application.status || "pending") === "pending" ? `
                                    <button class="admin-small-button green" data-approve-seller="${escapeHtml(application.id)}" type="button">Approve</button>
                                    <button class="admin-small-button red" data-reject-seller="${escapeHtml(application.id)}" type="button">Reject</button>
                                ` : ""}
                            </div>
                        </div>
                    `
                )
                .join("");


        $$("[data-approve-seller]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () =>
                            updateSellerApplication(
                                button.dataset.approveSeller,
                                true
                            )
                    )
            );


        $$("[data-reject-seller]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () =>
                            updateSellerApplication(
                                button.dataset.rejectSeller,
                                false
                            )
                    )
            );
    }


    async function updateSellerApplication(
        id,
        approved
    ) {

        const application =
            sellerApplications.find(
                item =>
                    String(item.id) ===
                    String(id)
            );


        if (!application) {
            return;
        }


        let notes = null;
        if (!approved) {
            notes = prompt("Reason for rejecting this seller application:");
            if (notes === null) return;
            if (!notes.trim()) {
                alert("Please enter a rejection reason.");
                return;
            }
        }
        try {
            await rpc("admin_review_seller_application", {
                p_application_id: id,
                p_decision: approved ? "approved" : "rejected",
                p_notes: notes
            });
            await loadUsers();
            await loadSellers();
            renderSellers();
            renderUsers();
            alert(approved ? "Seller approved and seller access granted." : "Seller application rejected.");
        } catch (error) {
            console.error("[Seller application review]", error);
            alert("Could not update this application: " + (error.message || "Unknown error"));
        }
    }


    /* ========================================================
       WORKERS
    ======================================================== */

    async function loadWorkers() {
        workerApplicationsError = null;
        try {

            workers =
                await request(
                    "worker_applications",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {
            workers = [];
            workerApplicationsError = error?.message || "Database request failed.";
        }
        if (workers.length || !workerApplicationsError) workerApplicationsError = null;


        $("#countWorkers")
            .textContent =
            workers.filter(
                item =>
                    item.status ===
                    "pending" ||
                    !item.status
            ).length;
    }


    function renderWorkers() {
        if (workerApplicationsError) {
            $("#workersList").innerHTML = empty("Worker applications could not be loaded: " + workerApplicationsError);
            return;
        }

        if (!workers.length) {

            $("#workersList")
                .innerHTML =
                empty(
                    "No worker applications have been submitted."
                );

            return;
        }


        $("#workersList")
            .innerHTML =
            workers
                .map(
                    item => `

                        <div class="admin-list-item">
                            <div class="admin-list-icon">W</div>
                            <div class="admin-list-copy">
                                <strong>${escapeHtml(item.full_name || item.worker_type || "Worker applicant")}</strong>
                                <span>${escapeHtml(item.worker_type || "Worker")} · ${escapeHtml(item.status || "pending")} · ${date(item.created_at)}</span>
                                <span>${escapeHtml(item.phone || "")} · ${escapeHtml(item.location || "")}</span>
                                <span>Vehicle: ${escapeHtml(item.vehicle_type || "Not supplied")} · Plate: ${escapeHtml(item.plate_number || "Not supplied")}</span>
                                <span>Experience: ${escapeHtml(item.experience_notes || "Not supplied")}</span>
                                <span>Identity document: ${item.identity_document_path ? "Submitted" : "Missing"} · Selfie: ${item.selfie_path ? "Submitted" : "Missing"}</span>
                                <div class="admin-list-actions">
                                    ${item.identity_document_path ? `<button class="admin-small-button" type="button" data-worker-document="${escapeHtml(item.identity_document_path)}">View ID</button>` : ""}
                                    ${item.selfie_path ? `<button class="admin-small-button" type="button" data-worker-document="${escapeHtml(item.selfie_path)}">View selfie</button>` : ""}
                                </div>
                                ${item.review_notes ? `<span>Review note: ${escapeHtml(item.review_notes)}</span>` : ""}
                            </div>
                            <div class="admin-list-actions">
                                ${item.status !== "withdrawn" ? `<button class="admin-small-button" type="button" data-review-worker="${escapeHtml(item.id)}">Review</button>` : ""}
                            </div>
                        </div>
                    `
                )
                .join("");


        $("[data-worker-document]").forEach(button => {
            button.addEventListener("click", async () => {
                const path = button.dataset.workerDocument;
                if (!path || path.startsWith("/") || path.includes("..")) {
                    alert("Invalid private document reference.");
                    return;
                }
                button.disabled = true;
                try {
                    const client = await getAdminClient();
                    const { data, error } = await client.storage.from("verification-documents").createSignedUrl(path, 300);
                    if (error) throw error;
                    if (!data?.signedUrl) throw new Error("A secure document link could not be created.");
                    const link = document.createElement("a");
                    link.href = data.signedUrl;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.click();
                } catch (error) {
                    alert("Could not open the private document: " + (error.message || "Access denied"));
                } finally {
                    button.disabled = false;
                }
            });
        });
        $("[data-review-worker]").forEach(button => {
            button.addEventListener("click", async () => {
                const item = workers.find(row => String(row.id) === String(button.dataset.reviewWorker));
                if (!item) return;
                const decision = prompt("Review worker application:\n1 = Request more information\n2 = Approve\n3 = Reject\n4 = Suspend\n\nEnter 1, 2, 3 or 4:");
                if (decision === null) return;
                const decisions = {"1":"needs_info","2":"approved","3":"rejected","4":"suspended"};
                if (!decisions[decision.trim()]) { alert("Choose 1, 2, 3 or 4."); return; }
                const notes = prompt("Review notes / reason (required for more information, rejection or suspension):");
                if (notes === null) return;
                if (decisions[decision.trim()] !== "approved" && !notes.trim()) {
                    alert("Please enter a note explaining this decision.");
                    return;
                }
                try {
                    await rpc("admin_review_worker_application", {
                        p_application_id: item.id,
                        p_decision: decisions[decision.trim()],
                        p_notes: notes
                    });
                    await loadWorkers();
                    renderWorkers();
                    await loadUsers();
                    renderUsers();
                    alert(decisions[decision.trim()] === "approved" ? "Worker approved and access granted." : "Worker application updated.");
                } catch (error) {
                    console.error("[Worker application review]", error);
                    alert("Could not update this application: " + (error.message || "Unknown error"));
                }
            });
        });
    }


    /* ========================================================
       DELIVERY
    ======================================================== */

    async function loadDeliveries() {

        let requests = [];


        try {

            requests =
                await request(
                    "delivery_requests",
                    {
                        query:{
                            select:"id,order_id,pickup_location,delivery_destination,delivery_area,estimated_fee,status,assigned_worker_id,assigned_at,picked_up_at,delivered_at,created_at,updated_at,assigned_worker:profiles(id,first_name,last_name,email,phone),order:orders(id,order_number,buyer_id,seller_id,total,currency,order_status)",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {

            console.error(
                "[Deliveries]",
                error
            );
        }


        deliveryRequests = requests;


        const courierCount =
            users.filter(
                user =>
                    user.roles?.includes(
                        "delivery_worker"
                    )
            ).length;


        const open =
            requests.filter(
                request =>
                    [
                        "open",
                        "pending"
                    ].includes(
                        request.status
                    )
            );


        const active =
            requests.filter(
                request =>
                    [
                        "accepted",
                        "picked_up",
                        "out_for_delivery"
                    ].includes(
                        request.status
                    )
            );


        const completed =
            requests.filter(
                request =>
                    [
                        "delivered",
                        "completed"
                    ].includes(
                        request.status
                    )
            );


        $("#deliveryWorkersCount")
            .textContent =
            courierCount;

        $("#deliveryOpenCount")
            .textContent =
            open.length;

        $("#deliveryActiveCount")
            .textContent =
            active.length;

        $("#deliveryCompletedCount")
            .textContent =
            completed.length;


        $("#statDeliveries")
            .textContent =
            open.length;


        if (!requests.length) {

            $("#deliveryList")
                .innerHTML =
                empty(
                    "There are no delivery requests yet."
                );

            return;
        }


        $("#deliveryList")
            .innerHTML =
            requests
                .map(
                    request => `

                        <div class="admin-list-item">

                            <div class="admin-list-icon">
                                D
                            </div>

                            <div class="admin-list-copy">

                                <strong>
                                    Delivery #${escapeHtml(
                                        String(
                                            request.id
                                        )
                                        .slice(
                                            0,
                                            8
                                        )
                                    )}
                                </strong>

                                <span>
                                    ${escapeHtml(
                                        request.status ||
                                        "pending"
                                    )}
                                </span>

                            </div>

                            <strong
                                style="
                                    color:#2563eb;
                                    font-size:8px;
                                "
                            >
                                ${money(
                                    request.delivery_fee ||
                                    request.worker_fee ||
                                    0
                                )}
                            </strong>

                        </div>
                    `
                )
                .join("");
    }


    function renderDeliveries() {

        const list =
            $("#deliveryList");

        if (!list) {
            return;
        }


        const pending =
            deliveryRequests.filter(
                delivery =>
                    delivery.status === "pending" &&
                    !delivery.assigned_worker_id
            );

        const assigned =
            deliveryRequests.filter(
                delivery =>
                    delivery.status === "assigned" ||
                    (
                        Boolean(delivery.assigned_worker_id) &&
                        delivery.status === "pending"
                    )
            );

        const active =
            deliveryRequests.filter(
                delivery =>
                    [
                        "picked_up",
                        "out_for_delivery"
                    ].includes(delivery.status)
            );

        const completed =
            deliveryRequests.filter(
                delivery =>
                    [
                        "delivered",
                        "completed"
                    ].includes(delivery.status)
            );

        const setCount =
            (selector, value) => {
                const node = $(selector);
                if (node) {
                    node.textContent = value;
                }
            };


        setCount("#deliveryWorkersCount", users.filter(user => user.roles?.includes("delivery_worker")).length);
        setCount("#deliveryOpenCount", pending.length);
        setCount("#deliveryActiveCount", assigned.length + active.length);
        setCount("#deliveryCompletedCount", completed.length);
        setCount("#statDeliveries", pending.length);


        if (!deliveryRequests.length) {
            list.innerHTML =
                empty(
                    "There are no delivery requests yet."
                );
            return;
        }


        const selected =
            deliveryRequests.find(
                delivery =>
                    delivery.id === inspectedDeliveryId
            );

        const workerName =
            delivery => {
                const worker = delivery.assigned_worker;
                if (worker) {
                    return `${worker.first_name || ""} ${worker.last_name || ""}`.trim() || worker.email || "Assigned courier";
                }
                return delivery.assigned_worker_id || "Unassigned";
            };

        const timestamp =
            value =>
                value
                    ? new Date(value).toLocaleString()
                    : "—";

        const inspection =
            selected
                ? `
                    <section class="admin-drawer-section" style="margin-bottom:14px;">
                        <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;">
                            <h3 style="margin:0;">Delivery inspection</h3>
                            <button class="admin-small-button" data-close-delivery-inspection type="button">Close</button>
                        </div>
                        <div class="admin-drawer-grid" style="margin-top:12px;">
                            <div class="admin-drawer-stat"><span>Order</span><strong>${escapeHtml(selected.order?.order_number || selected.order_id || "—")}</strong></div>
                            <div class="admin-drawer-stat"><span>Status</span><strong>${escapeHtml(selected.status || "pending")}</strong></div>
                            <div class="admin-drawer-stat"><span>Courier</span><strong>${escapeHtml(workerName(selected))}</strong></div>
                            <div class="admin-drawer-stat"><span>Assigned / claimed</span><strong>${escapeHtml(timestamp(selected.assigned_at))}</strong></div>
                            <div class="admin-drawer-stat"><span>Picked up</span><strong>${escapeHtml(timestamp(selected.picked_up_at))}</strong></div>
                            <div class="admin-drawer-stat"><span>Delivered</span><strong>${escapeHtml(timestamp(selected.delivered_at))}</strong></div>
                        </div>
                        <div class="admin-drawer-stat" style="margin-top:10px;"><span>Pickup</span><strong>${escapeHtml(selected.pickup_location || "—")}</strong></div>
                        <div class="admin-drawer-stat" style="margin-top:10px;"><span>Destination</span><strong>${escapeHtml(selected.delivery_destination || "—")}</strong></div>
                    </section>
                `
                : "";


        list.innerHTML = `
            ${inspection}
            <div class="admin-list-item" style="margin-bottom:10px;">
                <div class="admin-list-copy">
                    <strong>${pending.length} pending · ${assigned.length} assigned · ${active.length} active · ${completed.length} completed</strong>
                    <span>Delivery requests are ordered by newest first.</span>
                </div>
            </div>
            ${deliveryRequests.map(delivery => `
                <div class="admin-list-item">
                    <div class="admin-list-icon">D</div>
                    <div class="admin-list-copy">
                        <strong>Order ${escapeHtml(delivery.order?.order_number || String(delivery.order_id || delivery.id).slice(0, 8))}</strong>
                        <span>${escapeHtml(delivery.status || "pending")} · Courier: ${escapeHtml(workerName(delivery))}</span>
                        <span>Pickup: ${escapeHtml(delivery.pickup_location || "—")} → ${escapeHtml(delivery.delivery_destination || "—")}</span>
                        <span>Created: ${escapeHtml(timestamp(delivery.created_at))}</span>
                    </div>
                    <div style="display:grid;justify-items:end;gap:7px;">
                        <strong style="color:#2563eb;font-size:8px;">${money(delivery.estimated_fee || 0)}</strong>
                        <button class="admin-small-button" data-inspect-delivery="${escapeHtml(delivery.id)}" type="button">Inspect</button>
                    </div>
                </div>
            `).join("")}
        `;


        $$('[data-inspect-delivery]')
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        () => {
                            inspectedDeliveryId = button.dataset.inspectDelivery;
                            renderDeliveries();
                        }
                    )
            );

        $("[data-close-delivery-inspection]")
            ?.addEventListener(
                "click",
                () => {
                    inspectedDeliveryId = null;
                    renderDeliveries();
                }
            );
    }


    /* ========================================================
       MODERATION
    ======================================================== */

    async function loadReports() {
        reportsLoadError = null;
        try {

            reports =
                await request(
                    "reports",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (error) {
            reports = [];
            reportsLoadError = error?.message || "Database request failed.";
        }
        if (reports.length || !reportsLoadError) reportsLoadError = null;


        $("#countReports")
            .textContent =
            reports.filter(
                report =>
                    ![
                        "resolved",
                        "closed"
                    ]
                    .includes(
                        report.status
                    )
            ).length;
    }


    function renderReports() {
        if (reportsLoadError) {
            $("#reportsList").innerHTML = empty("Marketplace reports could not be loaded: " + reportsLoadError);
            return;
        }

        if (!reports.length) {

            $("#reportsList")
                .innerHTML =
                empty(
                    "No reports are currently recorded."
                );

            return;
        }


        $("#reportsList")
            .innerHTML =
            reports
                .map(
                    report => `

                        <div class="admin-list-item">

                            <div class="admin-list-icon">
                                !
                            </div>

                            <div class="admin-list-copy">

                                <strong>
                                    ${escapeHtml(
                                        report.reason ||
                                        "Marketplace report"
                                    )}
                                </strong>

                                <span>Status: ${escapeHtml(report.status || "pending")} · Target: ${escapeHtml(report.target_type || "—")} / ${escapeHtml(report.target_id || "—")}</span>
                                <span>Reporter: ${escapeHtml(report.reporter_id || "—")} · ${date(report.created_at)}</span>
                                <span>${escapeHtml(report.description || "No additional description supplied.")}</span>
                                ${report.resolution ? `<span>Resolution: ${escapeHtml(report.resolution)}</span>` : ""}

                            </div>

                            <button class="admin-small-button" type="button" data-review-report="${escapeHtml(report.id)}">Review</button>

                        </div>
                    `
                )
                .join("");

        $("[data-review-report]").forEach(button => {
            button.addEventListener("click", async () => {
                const report = reports.find(row => String(row.id) === String(button.dataset.reviewReport));
                if (!report) return;
                const decision = prompt("Report action:\n1 = Investigating\n2 = Resolve\n3 = Dismiss\n\nEnter 1, 2 or 3:");
                if (decision === null) return;
                const decisions = {"1":"investigating","2":"resolved","3":"dismissed"};
                if (!decisions[decision.trim()]) { alert("Choose 1, 2 or 3."); return; }
                const resolution = prompt("Add review notes / resolution:");
                if (resolution === null) return;
                if (decisions[decision.trim()] !== "investigating" && !resolution.trim()) {
                    alert("Enter a resolution before closing or dismissing this report.");
                    return;
                }
                try {
                    await rpc("admin_review_marketplace_report", {
                        p_report_id: report.id,
                        p_decision: decisions[decision.trim()],
                        p_resolution: resolution
                    });
                    await loadReports();
                    renderReports();
                    alert("Report updated.");
                } catch (error) {
                    console.error("[Report moderation]", error);
                    alert("Could not update this report: " + (error.message || "Unknown error"));
                }
            });
        });
    }


    /* ========================================================
       MESSAGES
    ======================================================== */

    let supportInbox = [];
    async function loadSupportInbox() {
        try {
            const client = await getAdminClient();
            const { data, error } = await client.rpc("support_inbox");
            if (error) throw error;
            supportInbox = data || [];
        } catch (_) { supportInbox = null; }
    }
    function renderSupportInbox() {
        const box = $("#supportInboxList"); if (!box) return;
        if (supportInbox === null) { box.innerHTML = empty("Customer care inbox is not set up yet. Apply the customer care migration."); return; }
        if (!supportInbox.length) { box.innerHTML = empty("No customer care chats yet."); return; }
        box.innerHTML = supportInbox.map(c => `
            <div class="admin-list-item">
                <div class="admin-list-icon">C</div>
                <div class="admin-list-copy">
                    <strong>${escapeHtml(c.customer_name || "Customer")} · ${escapeHtml(({care:"Customer Care",international:"International",payments:"Payments",safety:"Trust & Safety",sellers:"Sellers",restaurants:"Restaurants",workers:"Workers"})[c.channel] || "Customer Care")}${c.unread_from_customer ? ` · ${Number(c.unread_from_customer)} new` : ""}${c.handled ? "" : " · waiting for a reply"}</strong>
                    <span>${escapeHtml(String(c.last_message || "No messages yet").slice(0, 110))}</span>
                </div>
                <a class="admin-btn" style="text-decoration:none" href="../messages.html?conversation=${encodeURIComponent(c.conversation_id)}&join=1">Open chat</a>
            </div>`).join("");
    }

    async function loadMessages() {
        await loadSupportInbox();

        try {

            messages =
                await request(
                    "messages",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc",
                            limit:"50"
                        }
                    }
                ) || [];

        } catch (_) {

            messages = [];
        }
    }


    function renderMessages() {
        renderSupportInbox();

        if (!messages.length) {

            $("#messagesList")
                .innerHTML =
                empty(
                    "No message records available."
                );

            return;
        }


        $("#messagesList")
            .innerHTML =
            messages.map(
                message => `

                    <div class="admin-list-item">

                        <div class="admin-list-icon">
                            M
                        </div>

                        <div class="admin-list-copy">

                            <strong>
                                Conversation message
                            </strong>

                            <span>
                                ${escapeHtml(
                                    String(
                                        message.body ||
                                        message.content ||
                                        ""
                                    )
                                    .slice(
                                        0,
                                        110
                                    )
                                )}
                            </span>

                        </div>

                        <span
                            style="
                                color:var(--text-secondary);
                                font-size:7px;
                            "
                        >
                            ${date(
                                message.created_at
                            )}
                        </span>

                    </div>
                `
            )
            .join("");
    }


    /* ========================================================
       REVIEWS
    ======================================================== */

    async function loadReviews() {
        reviewsLoadError = null;
        try {

            reviews =
                await request(
                    "reviews",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc",
                            limit:"100"
                        }
                    }
                ) || [];

        } catch (error) {
            reviews = [];
            reviewsLoadError = error?.message || "Database request failed.";
        }
        if (reviews.length || !reviewsLoadError) reviewsLoadError = null;
    }


    function renderReviews() {
        if (reviewsLoadError) {
            $("#reviewsList").innerHTML = empty("Reviews could not be loaded: " + reviewsLoadError);
            return;
        }

        if (!reviews.length) {

            $("#reviewsList")
                .innerHTML =
                empty(
                    "No reviews have been recorded yet."
                );

            return;
        }


        $("#reviewsList")
            .innerHTML =
            reviews
                .map(
                    review => `

                        <div class="admin-list-item">

                            <div class="admin-list-icon">
                                R
                            </div>

                            <div class="admin-list-copy">
                                <strong>Rating: ${escapeHtml(review.rating || "—")} · ${review.is_hidden ? "Hidden" : "Public"}</strong>
                                <span>${escapeHtml(review.comment || review.body || "No comment")}</span>
                                ${review.moderation_reason ? `<span>Moderation note: ${escapeHtml(review.moderation_reason)}</span>` : ""}
                                <span>Product: ${escapeHtml(review.product_id || "—")} · ${date(review.created_at)}</span>
                            </div>
                            <div class="admin-list-actions">
                                <button class="admin-small-button ${review.is_hidden ? "green" : "red"}" type="button" data-moderate-review="${escapeHtml(review.id)}" data-hide-review="${review.is_hidden ? "false" : "true"}">${review.is_hidden ? "Restore" : "Hide"}</button>
                            </div>

                        </div>
                    `
                )
                .join("");

        $("[data-moderate-review]").forEach(button => {
            button.addEventListener("click", async () => {
                const hide = button.dataset.hideReview === "true";
                const reason = hide ? prompt("Reason for hiding this review:") : "Restored by administrator";
                if (reason === null) return;
                if (hide && !reason.trim()) { alert("Enter a reason before hiding a review."); return; }
                try {
                    await rpc("admin_moderate_review", {
                        p_review_id: button.dataset.moderateReview,
                        p_hide: hide,
                        p_reason: reason
                    });
                    await loadReviews();
                    renderReviews();
                    alert(hide ? "Review hidden from public view." : "Review restored.");
                } catch (error) {
                    console.error("[Review moderation]", error);
                    alert("Could not moderate this review: " + (error.message || "Unknown error"));
                }
            });
        });
    }


    /* ========================================================
       WEBSITES
    ======================================================== */

    async function loadWebsites() {

        try {

            websites =
                await request(
                    "business_websites",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (_) {

            websites = [];
        }


        $("#countWebsites")
            .textContent =
            websites.length;

        $("#websiteTotal")
            .textContent =
            websites.length;

        $("#websiteActive")
            .textContent =
            websites.filter(
                site =>
                    site.status ===
                    "active"
            ).length;

        $("#websiteDraft")
            .textContent =
            websites.filter(
                site =>
                    site.status ===
                    "draft"
            ).length;

        $("#websiteSuspended")
            .textContent =
            websites.filter(
                site =>
                    site.status ===
                    "suspended"
            ).length;


        $("#sellerWebsitesCount")
            .textContent =
            websites.length;
    }


    function renderWebsites() {

        if (!websites.length) {

            $("#websitesList")
                .innerHTML =
                empty(
                    "No business websites have been created yet."
                );

            return;
        }


        $("#websitesList")
            .innerHTML =
            websites
                .map(
                    site => `

                        <article class="admin-website-card">

                            <strong>
                                ${escapeHtml(
                                    site.business_name
                                )}
                            </strong>

                            <span class="admin-website-domain">
                                ${escapeHtml(
                                    site.subdomain ||
                                    "No subdomain"
                                )}
                            </span>

                            <div class="admin-website-meta">

                                <span>
                                    ${escapeHtml(
                                        site.template_key ||
                                        "modern"
                                    )}
                                </span>

                                <span>
                                    ${escapeHtml(
                                        site.palette_key ||
                                        "ocean"
                                    )}
                                </span>

                                <span>
                                    ${escapeHtml(
                                        site.status ||
                                        "active"
                                    )}
                                </span>

                            </div>

                            <div
                                style="
                                    display:flex;
                                    gap:6px;
                                    margin-top:11px;
                                "
                            >

                                <button
                                    class="admin-small-button"
                                    data-website-view="${escapeHtml(
                                        site.id
                                    )}"
                                    type="button"
                                >
                                    Inspect
                                </button>

                                <button
                                    class="admin-small-button red"
                                    data-website-delete="${escapeHtml(
                                        site.id
                                    )}"
                                    type="button"
                                >
                                    Delete
                                </button>

                            </div>

                        </article>
                    `
                )
                .join("");


        $$("[data-website-delete]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        async () => {

                            if (
                                !confirm(
                                    "Delete this business website?"
                                )
                            ) {
                                return;
                            }


                            await request(
                                "business_websites",
                                {
                                    method:"DELETE",

                                    query:{
                                        id:
                                            `eq.${button.dataset.websiteDelete}`
                                    },

                                    prefer:
                                        "return=minimal"
                                }
                            );


                            await loadWebsites();

                            renderWebsites();

                        }
                    )
            );
    }


    /* ========================================================
       PLANS
    ======================================================== */

    let plans = [];


    async function loadPlans() {

        try {

            plans =
                await request(
                    "seller_plans",
                    {
                        query:{
                            select:"*",
                            order:
                                "monthly_fee.asc"
                        }
                    }
                ) || [];

        } catch (_) {

            plans = [];
        }
    }


    function renderPlans() {

        if (!plans.length) {

            $("#plansGrid")
                .innerHTML =
                empty(
                    "No seller plans are configured."
                );

            return;
        }


        $("#plansGrid")
            .innerHTML =
            plans
                .map(
                    plan => `

                        <article
                            class="
                                admin-plan-card
                                ${
                                    plan.plan_key ===
                                    "business"
                                        ? "featured"
                                        : ""
                                }
                            "
                        >

                            <span>
                                ${escapeHtml(
                                    plan.name
                                ).toUpperCase()}
                            </span>

                            <h2>
                                ${money(
                                    plan.monthly_fee
                                )}
                            </h2>

                            <small>
                                monthly subscription
                            </small>


                            <div class="admin-plan-field">

                                <span>
                                    Commission rate
                                </span>

                                <input
                                    type="number"
                                    step="0.1"
                                    value="${Number(
                                        plan.commission_rate
                                    )}"
                                    data-plan-commission="${escapeHtml(
                                        plan.plan_key
                                    )}"
                                >

                            </div>


                            <div class="admin-plan-field">

                                <span>
                                    Active listing limit
                                </span>

                                <input
                                    type="number"
                                    value="${Number(
                                        plan.active_listing_limit
                                    )}"
                                    data-plan-limit="${escapeHtml(
                                        plan.plan_key
                                    )}"
                                >

                            </div>


                            <button
                                class="admin-primary-button"
                                style="
                                    width:100%;
                                    margin-top:14px;
                                "
                                data-save-plan="${escapeHtml(
                                    plan.plan_key
                                )}"
                                type="button"
                            >
                                Save plan
                            </button>

                        </article>
                    `
                )
                .join("");


        $$("[data-save-plan]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        async () => {

                            const key =
                                button.dataset.savePlan;


                            const commission =
                                document.querySelector(
                                    `[data-plan-commission="${CSS.escape(key)}"]`
                                );


                            const limit =
                                document.querySelector(
                                    `[data-plan-limit="${CSS.escape(key)}"]`
                                );


                            await request(
                                "seller_plans",
                                {
                                    method:"PATCH",

                                    query:{
                                        plan_key:
                                            `eq.${key}`
                                    },

                                    body:{
                                        commission_rate:
                                            Number(
                                                commission.value
                                            ),

                                        active_listing_limit:
                                            Number(
                                                limit.value
                                            ),

                                        updated_at:
                                            new Date()
                                                .toISOString()
                                    }
                                }
                            );


                            alert(
                                "Seller plan updated."
                            );

                        }
                    )
            );
    }


    /* ========================================================
       CATEGORIES
    ======================================================== */

    async function loadCategories() {

        try {

            categories =
                await request(
                    "categories",
                    {
                        query:{
                            select:"*",
                            order:
                                "name.asc"
                        }
                    }
                ) || [];

        } catch (_) {

            categories = [];
        }
    }


    function renderCategories() {

        if (!categories.length) {

            $("#categoriesList")
                .innerHTML =
                empty(
                    "No categories exist yet."
                );

            return;
        }


        $("#categoriesList")
            .innerHTML =
            categories
                .map(
                    category => `

                        <div class="admin-category-item">

                            <div class="admin-category-icon">

                                <svg
                                    viewBox="0 0 24 24"
                                >
                                    <rect
                                        x="4"
                                        y="4"
                                        width="6"
                                        height="6"
                                        rx="1"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="1.6"
                                    />

                                    <rect
                                        x="14"
                                        y="4"
                                        width="6"
                                        height="6"
                                        rx="1"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="1.6"
                                    />

                                    <rect
                                        x="4"
                                        y="14"
                                        width="6"
                                        height="6"
                                        rx="1"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="1.6"
                                    />

                                    <rect
                                        x="14"
                                        y="14"
                                        width="6"
                                        height="6"
                                        rx="1"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="1.6"
                                    />
                                </svg>

                            </div>


                            <div class="admin-category-copy">

                                <strong>
                                    ${escapeHtml(
                                        category.name
                                    )}
                                </strong>

                                <span>
                                    ${escapeHtml(
                                        category.description ||
                                        "No description"
                                    )}
                                </span>

                            </div>


                            <button
                                class="admin-small-button"
                                type="button"
                                data-delete-category="${escapeHtml(
                                    category.id
                                )}"
                            >
                                Delete
                            </button>

                        </div>
                    `
                )
                .join("");


        $$("[data-delete-category]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        async () => {

                            if (
                                !confirm(
                                    "Delete this category?"
                                )
                            ) {
                                return;
                            }


                            await request(
                                "categories",
                                {
                                    method:"DELETE",

                                    query:{
                                        id:
                                            `eq.${button.dataset.deleteCategory}`
                                    },

                                    prefer:
                                        "return=minimal"
                                }
                            );


                            await loadCategories();

                            renderCategories();

                        }
                    )
            );
    }


    $("#addCategoryBtn")
        ?.addEventListener(
            "click",
            async () => {

                const name =
                    prompt(
                        "Category name:"
                    );


                if (!name?.trim()) {
                    return;
                }


                const description =
                    prompt(
                        "Category description:"
                    ) ||
                    "";


                await request(
                    "categories",
                    {
                        method:"POST",

                        body:{
                            name:
                                name.trim(),

                            description:
                                description.trim()
                        }
                    }
                );


                await loadCategories();

                renderCategories();

            }
        );


    /* ========================================================
       FEATURED
    ======================================================== */

    async function loadFeatured() {

        try {

            featured =
                products.filter(
                    product =>
                        product.is_featured ===
                        true
                );

        } catch (_) {

            featured = [];
        }
    }


    function renderFeatured() {

        if (!featured.length) {

            $("#featuredList")
                .innerHTML =
                empty(
                    "No featured products are currently configured."
                );

            return;
        }


        $("#featuredList")
            .innerHTML =
            featured
                .map(
                    product => `

                        <article class="admin-product-card">

                            <div
                                class="admin-product-image"
                                style="${
                                    product.main_image
                                        ? `background-image:url("${escapeHtml(
                                            product.main_image
                                        )}")`
                                        : ""
                                }"
                            ></div>

                            <div class="admin-product-copy">

                                <strong>
                                    ${escapeHtml(
                                        product.title
                                    )}
                                </strong>

                                <span>
                                    ${money(
                                        product.price
                                    )}
                                </span>

                                <div class="admin-product-actions">

                                    <button
                                        class="admin-small-button red"
                                        data-remove-featured="${escapeHtml(
                                            product.id
                                        )}"
                                        type="button"
                                    >
                                        Remove
                                    </button>

                                </div>

                            </div>

                        </article>
                    `
                )
                .join("");


        $$("[data-remove-featured]")
            .forEach(
                button =>
                    button.addEventListener(
                        "click",
                        async () => {

                            await request(
                                "products",
                                {
                                    method:"PATCH",

                                    query:{
                                        id:
                                            `eq.${button.dataset.removeFeatured}`
                                    },

                                    body:{
                                        is_featured:
                                            false
                                    }
                                }
                            );


                            await loadProducts();

                            await loadFeatured();

                            renderFeatured();

                        }
                    )
            );
    }


    /* ========================================================
       EARNINGS
    ======================================================== */

    async function loadEarnings() {

        let earningRows = [];

        let payoutRows = [];


        try {

            earningRows =
                await request(
                    "earning_transactions",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (_) {}


        try {

            payoutRows =
                await request(
                    "payout_requests",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (_) {}


        const total =
            earningRows.reduce(
                (
                    sum,
                    row
                ) =>
                    sum +
                    Number(
                        row.amount ||
                        0
                    ),
                0
            );


        $("#wagesTotal")
            .textContent =
            money(total);


        $("#deliveryWages")
            .textContent =
            money(
                earningRows
                    .filter(
                        row =>
                            String(
                                row.type ||
                                row.category ||
                                ""
                            )
                            .toLowerCase()
                            .includes(
                                "deliver"
                            )
                    )
                    .reduce(
                        (
                            sum,
                            row
                        ) =>
                            sum +
                            Number(
                                row.amount ||
                                0
                            ),
                        0
                    )
            );


        $("#moderationWages")
            .textContent =
            money(
                earningRows
                    .filter(
                        row =>
                            String(
                                row.type ||
                                row.category ||
                                ""
                            )
                            .toLowerCase()
                            .includes(
                                "moder"
                            )
                    )
                    .reduce(
                        (
                            sum,
                            row
                        ) =>
                            sum +
                            Number(
                                row.amount ||
                                0
                            ),
                        0
                    )
            );


        $("#payoutRequests")
            .textContent =
            payoutRows.length;
    }


    /* ========================================================
       PROMOTIONS
    ======================================================== */

    let promotions = [];


    async function loadPromotions() {

        try {

            promotions =
                await request(
                    "promotions",
                    {
                        query:{
                            select:"*",
                            order:
                                "created_at.desc"
                        }
                    }
                ) || [];

        } catch (_) {

            promotions = [];
        }
    }


    function renderPromotions() {

        if (!promotions.length) {

            $("#promotionsList")
                .innerHTML =
                empty(
                    "No promotional campaigns have been created."
                );

            return;
        }


        $("#promotionsList")
            .innerHTML =
            promotions
                .map(
                    promo => `

                        <div class="admin-list-item">

                            <div class="admin-list-icon">
                                P
                            </div>

                            <div class="admin-list-copy">

                                <strong>
                                    ${escapeHtml(
                                        promo.title ||
                                        "Promotion"
                                    )}
                                </strong>

                                <span>
                                    ${escapeHtml(
                                        promo.description ||
                                        promo.message ||
                                        ""
                                    )}
                                </span>

                            </div>

                            <span class="admin-role-pill">
                                ${
                                    promo.enabled
                                        ? "ACTIVE"
                                        : "OFF"
                                }
                            </span>

                        </div>
                    `
                )
                .join("");
    }


    $("#createPromotion")
        ?.addEventListener(
            "click",
            async () => {

                const title =
                    $("#popupTitle")
                        .value
                        .trim();


                const message =
                    $("#popupMessage")
                        .value
                        .trim();


                if (
                    !title ||
                    !message
                ) {

                    alert(
                        "Enter a campaign title and message."
                    );

                    return;
                }


                await request(
                    "promotions",
                    {
                        method:"POST",

                        body:{
                            title,

                            description:
                                message,

                            enabled:
                                true,

                            target_audience:
                                $("#popupAudience")
                                    .value,

                            frequency:
                                $("#popupFrequency")
                                    .value,

                            primary_button_text:
                                $("#popupButtonText")
                                    .value
                                    .trim(),

                            primary_action:
                                $("#popupAction")
                                    .value
                                    .trim()
                        }
                    }
                );


                $("#popupTitle").value =
                    "";

                $("#popupMessage").value =
                    "";

                $("#popupButtonText").value =
                    "";

                $("#popupAction").value =
                    "";


                await loadPromotions();

                renderPromotions();

            }
        );


    /* ========================================================
       LOGS
    ======================================================== */

    async function loadLogs() {
        const results = await Promise.allSettled([
            request("activity_logs", {
                query: { select: "*", order: "created_at.desc", limit: "100" }
            }),
            request("platform_audit_logs", {
                query: { select: "*", order: "created_at.desc", limit: "100" }
            })
        ]);
        const activity = results[0].status === "fulfilled" ? (results[0].value || []).map(row => ({ ...row, audit_source: "activity" })) : [];
        const platform = results[1].status === "fulfilled" ? (results[1].value || []).map(row => ({
            ...row,
            user_id: row.actor_id,
            event: row.action,
            audit_source: "platform",
            detail: [row.entity_type, row.entity_id, row.metadata ? JSON.stringify(row.metadata) : ""].filter(Boolean).join(" · ")
        })) : [];
        logs = [...activity, ...platform]
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
            .slice(0, 150);
        if (results.every(result => result.status === "rejected")) {
            throw new Error("Neither activity nor platform audit logs could be loaded.");
        }
    }


    function renderLogs() {

        if (!logs.length) {

            $("#logsList")
                .innerHTML =
                empty(
                    "No audit activity has been recorded."
                );

            return;
        }


        $("#logsList")
            .innerHTML =
            logs
                .map(
                    log => `

                        <div class="admin-log-item">

                            <span>
                                ${date(
                                    log.created_at
                                )}
                            </span>

                            <strong>
                                ${escapeHtml(
                                    log.action ||
                                    log.event ||
                                    "Administrative event"
                                )}
                            </strong>

                            <span>
                                ${escapeHtml(log.user_id || "System")}
                                ${log.detail ? ` · ${escapeHtml(log.detail)}` : ""}
                            </span>

                        </div>
                    `
                )
                .join("");


        $("#activityFeed")
            .innerHTML =
            logs
                .slice(
                    0,
                    7
                )
                .map(
                    log => `

                        <div class="admin-activity-item">

                            <div class="admin-activity-avatar">
                                A
                            </div>

                            <div class="admin-activity-copy">

                                <strong>
                                    ${escapeHtml(
                                        log.action ||
                                        log.event ||
                                        "Administrative activity"
                                    )}
                                </strong>

                                <span>
                                    ${date(
                                        log.created_at
                                    )}
                                </span>

                            </div>

                        </div>
                    `
                )
                .join("");
    }


    /* ========================================================
       SETTINGS
    ======================================================== */

    async function loadSettings() {

        let records = [];


        try {

            records =
                await request(
                    "admin_settings",
                    {
                        query:{
                            select:"key,value"
                        }
                    }
                ) || [];

        } catch (_) {

            records = [];
        }


        const map =
            Object.fromEntries(
                records.map(
                    record => [
                        record.key,
                        record.value
                    ]
                )
            );


        const platform =
            map.platform ||
            {};

        const delivery =
            map.delivery ||
            {};


        $("#settingFreeSellerPromotion").checked = platform.free_seller_promotion === true;

        $("#settingSignups")
            .checked =
            platform.allow_new_signups !== false;


        $("#settingSellers")
            .checked =
            platform.allow_seller_applications !== false;


        $("#settingWorkers")
            .checked =
            platform.allow_worker_applications !== false;


        $("#settingMaintenance")
            .checked =
            platform.maintenance_mode === true;


        $("#settingAutoMatching")
            .checked =
            delivery.auto_matching !== false;
    }


    $("#savePlatformSettings")
        ?.addEventListener(
            "click",
            async () => {

                const platform = {

                    free_seller_promotion: $("#settingFreeSellerPromotion").checked,
                    maintenance_mode:
                        $("#settingMaintenance")
                            .checked,

                    allow_new_signups:
                        $("#settingSignups")
                            .checked,

                    allow_seller_applications:
                        $("#settingSellers")
                            .checked,

                    allow_worker_applications:
                        $("#settingWorkers")
                            .checked
                };


                const delivery = {

                    auto_matching:
                        $("#settingAutoMatching")
                            .checked
                };


                const button = $("#savePlatformSettings");
                if (button) {
                    button.disabled = true;
                    button.textContent = "Saving…";
                }
                try {
                    await request("admin_settings", {
                        method: "POST",
                        query: { on_conflict: "key" },
                        body: [
                            { key: "platform", value: platform, updated_at: new Date().toISOString() },
                            { key: "delivery", value: delivery, updated_at: new Date().toISOString() }
                        ],
                        prefer: "resolution=merge-duplicates,return=representation"
                    });
                    await loadSettings();
                    alert("Platform and delivery settings saved and reloaded.");
                } catch (error) {
                    console.error("[Admin settings save]", error);
                    alert("Settings were not saved: " + (error.message || "Unknown database error"));
                } finally {
                    if (button) {
                        button.disabled = false;
                        button.textContent = "Save platform settings";
                    }
                }
            }
        );


    /* ========================================================
       ANALYTICS
    ======================================================== */

    function renderAnalytics() {

        const userBars = [
            17,28,35,31,47,58,66,72,68,82
        ];

        const orderBars = [
            12,25,22,38,45,52,61,57,74,86
        ];


        $("#userChart")
            .innerHTML =
            userBars
                .map(
                    value => `
                        <span
                            style="
                                height:${value}%;
                            "
                        ></span>
                    `
                )
                .join("");


        $("#orderChart")
            .innerHTML =
            orderBars
                .map(
                    value => `
                        <span
                            style="
                                height:${value}%;
                            "
                        ></span>
                    `
                )
                .join("");
    }


    /* The overview chart, KPIs and money panel are drawn from real data by admin-overview.js. */
    function renderOverviewChart() {}


    /* ========================================================
       GLOBAL SEARCH
    ======================================================== */

    function openGlobalSearch() {

        $("#searchBackdrop")
            .hidden = false;

        $("#globalSearch")
            .hidden = false;

        $("#globalSearchInput")
            .focus();


        renderSearchResults("");
    }


    function closeGlobalSearch() {

        $("#searchBackdrop")
            .hidden = true;

        $("#globalSearch")
            .hidden = true;

        $("#globalSearchInput")
            .value =
            "";
    }


    $("#globalSearchBtn")
        ?.addEventListener(
            "click",
            openGlobalSearch
        );


    $("#closeSearch")
        ?.addEventListener(
            "click",
            closeGlobalSearch
        );


    $("#searchBackdrop")
        ?.addEventListener(
            "click",
            closeGlobalSearch
        );


    $("#globalSearchInput")
        ?.addEventListener(
            "input",
            event =>
                renderSearchResults(
                    event.target.value
                )
        );


    function renderSearchResults(
        rawQuery
    ) {

        const query =
            String(
                rawQuery ||
                ""
            )
            .toLowerCase()
            .trim();


        const result = [];


        users
            .filter(
                user => {

                    const value =
                        `
                            ${user.first_name || ""}
                            ${user.last_name || ""}
                            ${user.email || ""}
                            ${user.phone || ""}
                        `
                        .toLowerCase();

                    return (
                        !query ||
                        value.includes(
                            query
                        )
                    );
                }
            )
            .slice(
                0,
                8
            )
            .forEach(
                user => {

                    const name =
                        `${user.first_name || ""} ${user.last_name || ""}`
                            .trim() ||
                        "User";


                    result.push({
                        type:"User",
                        label:name,
                        detail:
                            user.email ||
                            "",
                        action:
                            () =>
                                openUser(
                                    user.id
                                )
                    });
                }
            );


        products
            .filter(
                product =>
                    !query ||
                    String(
                        product.title ||
                        ""
                    )
                    .toLowerCase()
                    .includes(
                        query
                    )
            )
            .slice(
                0,
                8
            )
            .forEach(
                product => {

                    result.push({
                        type:"Product",
                        label:
                            product.title,
                        detail:
                            money(
                                product.price
                            ),
                        action:
                            () =>
                                openPage(
                                    "products"
                                )
                    });
                }
            );


        websites
            .filter(
                site =>
                    !query ||
                    String(
                        site.business_name ||
                        ""
                    )
                    .toLowerCase()
                    .includes(
                        query
                    )
            )
            .slice(
                0,
                8
            )
            .forEach(
                site => {

                    result.push({
                        type:"Website",
                        label:
                            site.business_name,
                        detail:
                            site.subdomain ||
                            "",
                        action:
                            () =>
                                openPage(
                                    "websites"
                                )
                    });
                }
            );


        if (!result.length) {

            $("#globalSearchResults")
                .innerHTML =
                empty(
                    "Nothing matched your search."
                );

            return;
        }


        $("#globalSearchResults")
            .innerHTML =
            result
                .map(
                    (item,index) => `

                        <div
                            class="admin-search-result"
                            data-search-index="${index}"
                        >

                            <div>

                                <strong>
                                    ${escapeHtml(
                                        item.label
                                    )}
                                </strong>

                                <span>
                                    ${escapeHtml(
                                        item.detail
                                    )}
                                </span>

                            </div>

                            <span
                                style="
                                    margin-left:auto;
                                    color:#2563eb;
                                    font-size:7px;
                                    font-weight:800;
                                "
                            >
                                ${escapeHtml(
                                    item.type
                                )}
                            </span>

                        </div>
                    `
                )
                .join("");


        $$("[data-search-index]")
            .forEach(
                node =>
                    node.addEventListener(
                        "click",
                        () => {

                            const item =
                                result[
                                    Number(
                                        node.dataset.searchIndex
                                    )
                                ];


                            closeGlobalSearch();

                            item.action();
                        }
                    )
            );
    }


    document.addEventListener(
        "keydown",
        event => {

            if (
                event.key === "/" &&
                ![
                    "INPUT",
                    "TEXTAREA",
                    "SELECT"
                ]
                .includes(
                    document.activeElement?.tagName
                )
            ) {

                event.preventDefault();

                openGlobalSearch();
            }


            if (
                event.key === "Escape"
            ) {

                closeGlobalSearch();

                closeUser();

                $("#adminSidebar")
                    ?.classList.remove(
                        "open"
                    );

                $("#adminMobileBackdrop")
                    && (
                        $("#adminMobileBackdrop")
                            .hidden = true
                    );

            }

        }
    );


    /* ========================================================
       REFRESH
    ======================================================== */

    $("#refreshAll")
        ?.addEventListener(
            "click",
            async () => {

                const button =
                    $("#refreshAll");


                button.disabled =
                    true;

                button.textContent =
                    "Refreshing...";


                try {

                    await loadEverything();

                    openPage(
                        "overview"
                    );

                } finally {

                    button.disabled =
                        false;

                    button.textContent =
                        "Refresh data";
                }
            }
        );


    $("#refreshProducts")
        ?.addEventListener(
            "click",
            async () => {

                await loadProducts();

                renderProducts();

            }
        );


    /* ========================================================
       MASTER LOAD
    ======================================================== */

    async function loadEverything() {

        await Promise.all([
            loadAdminSection("users", loadUsers),
            loadAdminSection("products", loadProducts, ["products"]),
            loadAdminSection("orders", loadOrders, ["orders"]),
            loadAdminSection("sellers", loadSellers, ["seller_applications", "stores"]),
            loadAdminSection("workers", loadWorkers, ["worker_applications"]),
            loadAdminSection("moderation", loadReports, ["reports"]),
            loadAdminSection("deliveries", loadDeliveries, ["delivery_requests"]),
            loadAdminSection("messages", loadMessages, ["messages"]),
            loadAdminSection("reviews", loadReviews, ["reviews"]),
            loadAdminSection("earnings", loadEarnings, ["earning_transactions", "payout_requests"]),
            loadAdminSection("promotions", loadPromotions, ["promotions"]),
            loadAdminSection("websites", loadWebsites, ["business_websites"]),
            loadAdminSection("plans", loadPlans, ["seller_plans"]),
            loadAdminSection("categories", loadCategories, ["categories"]),
            loadAdminSection("logs", loadLogs, ["activity_logs"])
        ]);


        await loadAdminSection(
            "featured",
            loadFeatured
        );


        $("#statAttention")
            .textContent =
            (
                products.filter(
                    product =>
                        product.status ===
                        "pending"
                ).length
                +
                workers.filter(
                    worker =>
                        worker.status ===
                        "pending" ||
                        !worker.status
                ).length
                +
                reports.filter(
                    report =>
                        ![
                            "resolved",
                            "closed"
                        ].includes(
                            report.status
                        )
                ).length
            );


        renderAdminSection("overview", renderOverviewChart);
        renderAdminSection("analytics", renderAnalytics);

        renderAdminSection("users", renderUsers);
        renderAdminSection("sellers", renderSellers);
        renderAdminSection("products", renderProducts);
        renderAdminSection("orders", renderOrders);
        renderAdminSection("deliveries", renderDeliveries);
        renderAdminSection("workers", renderWorkers);
        renderAdminSection("moderation", renderReports);
        renderAdminSection("messages", renderMessages);
        renderAdminSection("reviews", renderReviews);
        renderAdminSection("promotions", renderPromotions);
        renderAdminSection("websites", renderWebsites);
        renderAdminSection("plans", renderPlans);
        renderAdminSection("categories", renderCategories);
        renderAdminSection("featured", renderFeatured);
        renderAdminSection("logs", renderLogs);

    }


    /* ========================================================
       START
    ======================================================== */

    boot();

})();
