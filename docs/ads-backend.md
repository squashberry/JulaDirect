# JulaDirect Ads: deployment and backend guide

Status: **built and tested locally, not deployed.** Nothing here is live. The SQL migration has not been applied to the production
Supabase project, the edge function has not been deployed, and `ads.juladirect.com` does not exist yet. Follow the steps below in order.

## What was built

| Area | Files |
| --- | --- |
| Database (draft migration) | `supabase/migrations/20261224090000_juladirect_ads.sql` |
| Payment edge function (new) | `supabase/functions/juladirect-ads-checkout/index.ts` |
| Payment webhook (3-line branch added) | `supabase/functions/juladirect-modempay-webhook/index.ts` |
| Banner upload endpoint | `functions/api/ads-media/upload.js`; `functions/api/media/[key].js` also serves `ads-*` keys |
| Advertiser portal (landing, dashboard, wizard) | `ads/` (`index.html`, `login.html`, `app/index.html`, `js/`, `css/`) |
| Build for Cloudflare Pages | `scripts/build-ads.mjs` (output `dist-ads/`) |
| Cross-subdomain sign-in | `js/jd-sso-storage.js`, `js/supabase.js` |
| Marketplace placements | `js/jd-ads.js`, `css/jd-ads.css`, hooks in `index.html`, `js/jd-home.js`, `explore.html`, `js/jd-explore.js` |
| Seller Studio "Promote" | `js/sx-manage.js` (optional card + success screen), `js/sx-app.js` (Promote / View promotion per product) |
| Admin Advertising console | `admin/ads.html`, `js/admin-ads.js`, `css/admin-ads.css`, nav entry in `js/admin-nav.js` |

## How it works

* An advertiser creates a campaign in the wizard: what to promote (a marketplace product, or their own banner and an https destination), placement, dates, preview, then pay.
* Prices come only from `ads_placement_prices`. The browser never sends an amount. The server recomputes it.
* A slot is held for `hold_minutes` (default 30) while the advertiser pays. Capacity is checked per day under an advisory lock, so an exclusive slot cannot be oversold.
* Payment goes through the existing ModemPay account. `juladirect-ads-checkout` creates the payment; ModemPay's signed webhook confirms it. The return page only *polls* the server and never marks anything paid.
* An ad is shown only when **all** are true: the campaign is approved by an admin, payment is confirmed, today is inside its dates, the placement and advertiser are active, and (for products) the product is approved and in stock. Approving an unpaid campaign does not make it run.
* Public delivery is the `ads_get_ads` RPC. It returns render data only: no advertiser, payment or customer data.
* Impressions are counted by the browser after the ad is at least 50% visible for 1 second. `ads_track` de-duplicates per visitor/hour, rejects bots by user agent, requires an impression before a click, and caps events per visitor per hour. Advertisers see aggregates only.
* Refunds are **record-only**: an admin refunds in ModemPay, then records the refund reference in the console. The system does not call a ModemPay refund API.

## Deployment steps

### 1. Database
1. Read `20261224090000_juladirect_ads.sql`. It depends on `is_juladirect_admin()`, `public.products` (with `status`, `stock`, `main_image`, `seller_id`) and `auth.users`.
2. Apply it (Supabase SQL editor or `supabase db push`).
3. **Prices are seeded switched off at 0.** In Admin > Advertising > Placements and prices, set a real price per duration and tick Active. Until then the portal shows a "being finalised" state and nobody can buy.
4. Schedule cleanup hourly (pg_cron): `select public.ads_prune_events();`

### 2. Edge functions
```
supabase functions deploy juladirect-ads-checkout
supabase functions deploy juladirect-modempay-webhook
```
Secrets (the existing ones are reused): `MODEMPAY_API_KEY`, `MODEMPAY_WEBHOOK_SECRET`, `MODEMPAY_CHECKOUT_ENABLED=true`, optional `MODEMPAY_BASE_URL`, plus `SUPABASE_URL` and the service key (`SUPABASE_SERVICE_ROLE_KEY`, or the existing `SUPABASE_SECRET_KEYS`), which the function uses the same way the other JulaDirect functions do.
Confirm in the ModemPay dashboard that the webhook URL already points at `juladirect-modempay-webhook` and that payment events (`charge.*` / `payment.*`) are delivered. The ads payment carries `metadata.ads_payment_id`; the webhook uses that to route it.
**The ModemPay request shape in `juladirect-ads-checkout` follows the existing marketplace checkout code; verify it against a real sandbox payment before going live.**

### 3. Cloudflare Pages: ads project
1. Create a second Pages project from the same repo, production branch `main`.
2. Build command `node scripts/build-ads.mjs`, output directory `dist-ads`.
3. Bindings: R2 bucket `JULADIRECT_MEDIA` (same bucket as the main site, so the main site can serve uploaded banners).
4. Custom domain `ads.juladirect.com`. In Cloudflare DNS add a CNAME `ads` to the project's `*.pages.dev` address (proxied). Cloudflare issues the certificate.
5. The main site's `_headers`/CSP must allow images from `https://juladirect.com` (already the case); the ads site ships its own strict CSP in `ads/_headers`.

### 4. Sign-in across the two sites
* `js/jd-sso-storage.js` stores the Supabase session in a cookie scoped to `.juladirect.com` (Secure, SameSite=Lax) so a seller signed in on `juladirect.com` is signed in on `ads.juladirect.com`. No token ever appears in a URL.
* In Supabase > Authentication > URL configuration add `https://ads.juladirect.com/**` to the redirect allow-list, and add the same origin to the Google OAuth client's authorised origins/redirects.
* Known limitation: both origins refresh the same session, and Supabase rotates refresh tokens. There is no cross-origin lock, so in rare races one site may need a fresh sign-in.
* The cookie holds a session, so it is the same sensitivity as the existing localStorage session. It is not set on any other domain.

### 5. Ship the marketplace changes
Merging to `main` deploys the placements, the Seller Studio Promote entry points and the admin console to `juladirect.com`. All of them hide themselves if the ads tables or RPCs are not there, so the marketplace keeps working before the migration is applied. Bump `sw.js` (done: `jd-v2-67`).

## What was tested (locally)

* **Database** (throwaway PostgreSQL 16 with a stub of the marketplace schema): permissions (non-admins cannot call admin RPCs; no direct table access); tampered prices ignored; slot capacity and overselling; payment amount/currency verification; duplicate and replayed webhooks; approve-without-payment does not run; delivery payload has no private data; out-of-stock stops delivery; pause/resume; tracking de-duplication, bot rejection and rate limits.
* **Browser** (Playwright with a mocked Supabase at 1300px and 390px): landing, dashboard, wizard (all steps, validation, availability), payment return states, banner and sponsored placements (impression only when visible, click tracking, unsafe URLs dropped, failure leaves the page unchanged), Seller Studio Promote entry points (submit still works if ads is unavailable), admin console (review, reject needs a reason, refund dialog, prices, settings, non-admin blocked).
* Banner upload dimension/format parsing against real PNG, JPEG and WebP files; cookie session adapter in Node.

## Not verified / still required

* **Nothing was run against the real Supabase project, ModemPay or R2.** The edge function was reviewed but not executed (no Deno here).
* A real sandbox payment end to end (create, pay, webhook, ad appears) must be done before opening to the public.
* Google sign-in on the ads domain, and the SSO cookie across the two real domains.
* Real prices and the `ads.juladirect.com` DNS/domain.
* The wizard's category and search placements depend on categories existing in the live catalogue.
* Not built: a ModemPay refund API call, search-result and store-page promotions (the placement model supports adding them), invoices beyond the payment receipt, email notifications to advertisers.
