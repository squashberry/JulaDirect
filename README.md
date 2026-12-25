# JulaDirect — Trade. Shop. Connect.

JulaDirect is a digital marketplace for The Gambia where people can trade, shop, and connect with local sellers and buyers.

**Production domain:** https://juladirect.com/  
**Pages preview:** https://juladirect.pages.dev/  
**Source repository:** https://github.com/squashberry/JulaDirect

## Key marketplace routes

- [Explore marketplace](https://juladirect.com/explore.html)
- [Compare products](https://juladirect.com/compare.html)
- [Saved searches and price alerts](https://juladirect.com/saved-searches.html)
- [Seller earnings](https://juladirect.com/supplier/earnings.html)

## Seller handover and buyer receiving logistics

Seller handover and buyer receiving are two independent decisions. A seller configures how each listing will be handed over; at checkout, the buyer independently chooses a JulaDirect Station for collection or a delivery address.

### Seller handover options

- **Drop off at a JulaDirect Station:** The seller selects an available station where they will hand the order to JulaDirect. JulaDirect then coordinates the onward leg.
- **Deliver directly:** The seller handles the handover themselves. If the buyer chooses home delivery, the seller delivers to the buyer's address. If the buyer chooses station collection, the seller takes the order to the buyer's selected station.

### Buyer receiving options and routing

- **Station collection:** The buyer may choose any available station, not necessarily the seller's drop-off station. If the seller drops at a different station, JulaDirect arranges an inter-station transfer before collection.
- **Home delivery:** The buyer provides a delivery address. If the seller hands the order to JulaDirect at a station, JulaDirect arranges last-mile delivery. If the seller selected direct delivery, the seller delivers to the buyer.

The seller's selected station is the seller-to-JulaDirect handover point; it is not automatically the buyer's collection station. Never assume the two stations are the same. Delivery and transfer charges must be determined from the actual route and responsible delivery leg, separately from the 5% merchandise commission.

### Who pays for delivery

Each seller listing has a delivery payment responsibility setting:

- **Seller covers delivery:** the buyer sees **Free delivery** at checkout. The actual route-based delivery cost is charged against the seller's proceeds/settlement.
- **Buyer pays delivery:** checkout displays one consolidated delivery fee. The fee is calculated from the actual route; internal base, transfer, handling and last-mile components are never shown as separate buyer charges.
- **Minimum station delivery fee:** when the seller uses direct handover and takes the order to the buyer's selected JulaDirect Station, the buyer-paid delivery fee must be at least **D50**.
- **Remote/no suitable station:** when no suitable station is available or stations are too far away and the seller is assigned direct delivery to the buyer's address, the delivery amount is settled to the seller. The seller must be clearly notified of the amount and settlement before accepting the order.

The product editor stores the seller's preference in `products.delivery_payment_responsibility` (`seller` or `buyer`). The live order-creation routine must snapshot that preference and the selected route, calculate the final fee server-side, and record the seller delivery compensation in the financial journal. Do not trust a browser-supplied delivery amount or settle seller compensation from a client-side calculation.

## Platform architecture

- **Frontend and application APIs:** Cloudflare Pages and Pages Functions.
- **Database and identity:** Supabase project `iwxcepbwmnnkxocskopx`.
- **Product image storage:** Cloudflare R2 through the `JULADIRECT_MEDIA` Pages binding. Product images are optimized in the browser, uploaded through `/api/media/upload`, and served through `/api/media/:key`.
- **Other private user uploads:** authenticated Supabase Storage buckets, with their own access policies.
- **Seller website builder:** SquashberryPro is the builder. JulaDirect is the marketplace and publishing/hosting integration. These are separate products and authentication systems.
- **Payments:** ModemPay integration through Supabase Edge Functions. Wave, QMoney and Afrimoney availability must be confirmed against the merchant account before launch.

Cloudinary is not the product-image storage provider for the current JulaDirect upload flow. Do not reintroduce Cloudinary upload configuration or secrets unless the architecture is deliberately changed.

## Marketplace payment and seller wallet policy

- **Seller commission:** 5% of the discounted merchandise amount. Delivery is accounted for separately and is excluded from the commission base.
- **Payment collection:** JulaDirect verifies the signed server callback, payment reference, amount and currency before marking an order as paid. A browser redirect is never proof of payment.
- **Seller funds:** proceeds remain pending while the order is fulfilled. After courier delivery confirmation and buyer OTP confirmation, a 24-hour dispute window begins. A refund case or active dispute blocks release.
- **Seller withdrawals:** manual withdrawal requests and opt-in automatic payouts are supported by policy. Automatic payout requires an approved payout method and a seller-selected threshold.
- **Payout destinations:** Wave and Afrimoney are planned, subject to confirmation that they are enabled for the JulaDirect merchant account.
- **Refunds:** full and partial refunds require an audited case and provider confirmation. The provider's published refund window and any exception process must be verified before launch.
- **Accounting:** money movement must use an immutable, balanced, idempotent journal. The browser must never write balances, commissions, payment status, refund status or payout outcomes directly.

The design keeps collection in the JulaDirect merchant flow and releases seller proceeds later. Do not describe this as regulated escrow or use immediate split settlement unless ModemPay has approved that arrangement in writing.

## Financial implementation and migration status

The financial foundation began under legacy Gambasket object names. Those names are still present in historical migration filenames and in the underlying database objects. The current branch adds JulaDirect compatibility views and function wrappers; this is an intermediate migration state, not proof that every database object has been physically renamed.

The first financial foundation migrations are:

- `20261114090000_gambasket_finance_ledger.sql` — commission setting, ModemPay payment/event records, balanced journal batches and append-only ledger entries.
- `20261114091000_gambasket_seller_wallet_payouts.sql` — seller payout destinations, wallet preferences, withdrawal requests, idempotent fund reservation and wallet summary RPC.
- `20261114092000_gambasket_refunds_delivery_proof.sql` — refund case/event records and private delivery OTP proof storage.
- `20261114093000_admin_payout_method_review.sql` — admin approval/rejection of seller payout destinations.
- `20261114094000_persist_order_discounts.sql` — persist checkout discounts for accurate post-discount commission calculations.

The repository's existing release notes report that the original financial foundation migrations were applied to the JulaDirect Supabase project and that RLS was enabled on the financial tables. Live schema, migration history, policies, triggers, function grants, secrets, and deployed Edge Functions must be re-queried and independently verified before the JulaDirect backend migration is considered complete.

Online collection and payouts must remain disabled until provider credentials, webhook delivery, reconciliation, and real merchant test transactions have passed. A pending payment state is not evidence that a transfer was initiated or confirmed.

## ModemPay integration

The current JulaDirect function names in this branch are:

- `juladirect-modempay-config`
- `juladirect-modempay-health`
- `juladirect-modempay-checkout`
- `juladirect-modempay-webhook`
- `juladirect-modempay-refunds`
- `juladirect-modempay-payouts`
- `juladirect-delivery-proof`

The intended global webhook endpoint is:

`https://iwxcepbwmnnkxocskopx.supabase.co/functions/v1/juladirect-modempay-webhook`

Subscribe to `charge.succeeded`, `charge.failed`, `charge.cancelled`, `transfer.succeeded`, `transfer.failed`, `transfer.reversed` and `transfer.flagged`. The raw request body must be verified against the provider signature before any financial action. A provider timeout must remain pending for reconciliation rather than being blindly retried.

### Edge Function secrets and deployment gates

The current Edge Function source still reads some historical secret names, including `GAMBASKET_OTP_PEPPER`, and historical header names remain in CORS allow-lists. These are migration debt, not the desired final public naming. Do not rotate or rename them until every deployed function, scheduled job and provider integration has been updated together.

Keep these gates disabled until verified:

- `MODEMPAY_CHECKOUT_ENABLED=false`
- `MODEMPAY_PAYOUTS_ENABLED=false`

Required provider credentials:

- `MODEMPAY_API_KEY`
- `MODEMPAY_WEBHOOK_SECRET`
- `MODEMPAY_BASE_URL` (optional; source default is `https://api.modempay.com`)

Do not put service-role keys, provider secrets, webhook secrets, R2 credentials or cron secrets in browser code, Git history, public build artifacts or workflow logs.

## Development checks

- `npm install --no-audit --no-fund`
- `npm run test:e2e` — Playwright browser tests with mocked backend responses.
- `node tests/live-supabase-contract.mjs` — read-only public-key contracts against the configured Supabase Data API.
- `JULADIRECT_SITE_URL=https://juladirect.com/ node tests/deployed-site-smoke.mjs` — verifies deployed pages and assets.

See [docs/TESTING_AND_RELEASE.md](docs/TESTING_AND_RELEASE.md) for test limitations and the pre-launch release checklist.
