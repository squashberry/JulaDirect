# JulaDirect pre-launch hardening register

This register is the release gate for the JulaDirect pre-launch rebuild. A source-code change is not considered deployed or verified until the target environment has been tested.

## Confirmed from the migration branch source

- [x] Production frontend configuration is branded JulaDirect.
- [x] Product-photo upload code uses the Cloudflare Pages Function `/api/media/upload` and the `JULADIRECT_MEDIA` R2 binding.
- [x] Product-photo source files are resized/compressed in the browser before upload; the upload endpoint enforces a 2 MB optimized-file limit and checks image signatures.
- [x] The upload endpoint authenticates the user and checks active seller/supplier/admin role membership before accepting a product image.
- [x] The product image read endpoint validates generated object-key format and serves R2 objects with immutable caching and `nosniff`.
- [x] Seller UI no longer fabricates an approved seller profile when the profile lookup fails; seller access now fails closed.
- [x] Obsolete Cloudinary browser configuration and the Cloudinary signing-function source were removed from the migration branch.
- [x] The README now describes the R2 architecture, separates SquashberryPro builder identity from JulaDirect marketplace identity, and labels remaining legacy backend names as migration debt.

## Static audit findings — 22 December 2026

These are source-level findings, not claims about the live Supabase deployment. They are release blockers until resolved and tested.

- [ ] **Legacy Edge Function source still ships beside the JulaDirect copies.** The branch tree contains seven `supabase/functions/gambasket-*` directories and seven `supabase/functions/juladirect-*` directories for the same payment/delivery operations. Determine which slugs are deployed, compare implementations and secrets, then select one canonical set. Do not delete old deployed slugs until provider callbacks and scheduled callers are moved.
- [ ] **The database migration is a compatibility layer, not a physical schema migration.** It creates three JulaDirect views over Gambasket finance tables and wrappers over Gambasket routines. This does not satisfy the requested final-state removal of legacy backend identity.
- [ ] **Migration-ledger handling needs verification before execution.** The new SQL files insert rows directly into `supabase_migrations.schema_migrations`. Confirm the exact migration runner and ledger schema/ownership semantics. Prefer the supported migration deployment mechanism; do not manually mark a migration applied unless its SQL has actually run successfully and the runner explicitly requires that workflow.
- [ ] **Seller plan authorization needs a server-side review.** `js/seller.js` treats `seller.role === "seller"` or `seller.role === "admin"` as sufficient for an active plan, independently of plan status. The browser check is not an authorization boundary; every product, pricing, promotion and seller-management write must enforce the intended approval/plan rules in trusted backend code.
- [ ] **Legacy browser identities remain in runtime code.** The seller module still exports `window.GamBasketSeller` / `window.GamBasketSellerWorkspace`, reads `window.GamBasketAuth` and `window.GamBasketAuthContext`, and reads the `gambasket_seller:promotion` local-storage key. These must be traced across all pages before replacing them, including any persisted test data that should be intentionally invalidated.
- [x] **JulaDirect payment/delivery runtime identifiers are being normalized.** The canonical JulaDirect checkout, webhook, payouts, delivery-proof, config and refunds functions now use JulaDirect-named provider metadata/idempotency identifiers and the `JULADIRECT_CRON_SECRET` / `JULADIRECT_OTP_PEPPER` names. The SquashberryPro store bridge now calls `juladirect-modempay-checkout`. These secrets must be configured in the target Supabase project before deploying these functions; no live secret was changed or verified in this audit.
- [ ] **Checkout still calls a Gambasket-named affiliate global.** The JulaDirect checkout source calls `window.GamBasketAffiliate?.clearReferral()`. Trace and rename the affiliate module/global and any referral persistence keys as one contract change.
- [ ] **The function-wrapper migrations have not been exercised against the live catalog.** Validate overloaded routines, defaults, return types, SECURITY DEFINER ownership/search paths, grants, trigger definitions, and dependencies in a disposable database before considering the generated wrappers safe.

## Not yet verified — mandatory before release

### 1. Live Supabase state
- [ ] Reconcile every repository migration filename with `supabase_migrations.schema_migrations`.
- [ ] Inventory all schemas, tables, views, materialized views, sequences, enums, domains, extensions and foreign keys.
- [ ] Inventory every function/procedure overload, owner, SECURITY DEFINER flag, fixed search path, execute grant and dependency.
- [ ] Inventory all triggers and verify each trigger still points to the intended routine.
- [ ] Inventory RLS enablement, FORCE RLS, policies, grants and default privileges for every exposed relation.
- [ ] Inspect views for correct `security_invoker` behavior and verify underlying RLS is not bypassed.
- [ ] Inventory Storage buckets, object policies, private document access and signed URL behavior.
- [ ] Inspect Auth URL configuration, redirect allow-list, email templates, OAuth providers, session lifetime and password reset flow.
- [ ] Inspect database logs, Edge Function logs, cron schedules, Vault secrets and external webhook configuration.

### 2. Remove legacy Gambasket backend identity
- [ ] Build a complete dependency map for every remaining `gambasket` table, view, function, trigger, policy, storage path, secret, cron job, webhook, RPC call, local-storage key and browser event.
- [ ] Choose final JulaDirect physical table/function names; do not rely indefinitely on compatibility views.
- [ ] Rename/rebuild database objects in dependency order, including foreign keys, indexes, constraints, policies, triggers, grants and function bodies.
- [ ] Update every browser module and every Pages Function to use the final JulaDirect contract.
- [ ] Rename secret and cron-header identifiers only after all deployed consumers and schedules are updated together.
- [ ] Remove temporary aliases and legacy objects only after automated reference scans and live contract tests show zero remaining consumers.
- [ ] Do not drop or rewrite financial history, orders, balances or audit events as part of branding cleanup.

### 3. Authentication and authorization
- [ ] Test fresh sign-up, email confirmation, sign-in, sign-out, refresh, expired session, password reset, account recovery and redirect handling.
- [ ] Verify every protected page and every write endpoint independently checks the authenticated user and role server-side.
- [ ] Verify seller approval, courier assignment, admin privileges, restaurant roles, affiliate roles and workforce roles cannot be granted by browser state.
- [ ] Remove any development-mode fallback that treats missing profiles or failed role lookups as approved access.
- [ ] Test cross-account object access and IDOR attempts for profiles, orders, messages, documents, media and seller records.
- [ ] Decide whether all existing test users/sessions are to be invalidated at cutover; if so, revoke sessions deliberately and test account recovery.

### 4. Commerce and inventory
- [ ] Test listing creation, edit, moderation, approval, rejection, deletion, variants, attributes, image galleries and stock updates.
- [ ] Verify stock reservation and release are atomic under concurrent checkouts.
- [ ] Test cart ownership, coupon validation, delivery eligibility, pickup station selection, tax/fee calculation and order cancellation.
- [ ] Test buyer, seller, courier and admin views against the same order lifecycle.
- [ ] Verify notifications and realtime subscriptions cannot leak another user's data.

### 5. Money, payment and accounting
- [ ] Verify the immutable journal is balanced, append-only, idempotent and the only authority for balances.
- [ ] Verify the 5% commission applies to discounted merchandise only, excluding delivery.
- [ ] Test duplicate callbacks, invalid signatures, replayed events, out-of-order events, timeouts and provider reconciliation.
- [ ] Test payment success/failure/cancellation, partial/full refunds, transfer reversal, payout failure and retry behavior.
- [ ] Ensure provider callbacks cannot mark orders paid without amount, currency, merchant reference and signature validation.
- [ ] Confirm wallet balances, reservations, refund liabilities, commissions and payout totals reconcile.
- [ ] Keep live checkout and payouts disabled until the merchant account and all end-to-end tests are approved.

### 6. Cloudflare and media
- [ ] Verify production Pages project is connected to the intended repository and branch.
- [ ] Verify `JULADIRECT_MEDIA` is bound to the intended R2 bucket in production, preview and local environments as intended.
- [ ] Test browser compression, upload size/type/signature validation, role enforcement, object-key collision resistance, cache headers, failed uploads and orphan cleanup.
- [ ] Verify product image URLs are stable on `juladirect.com` and do not depend on a preview hostname.
- [ ] Verify private files remain in private storage and are never exposed through the public product-media route.
- [ ] Confirm Pages Functions route coverage and deployment smoke tests for `/api/media/*`, dynamic pages, robots and sitemap.
- [ ] Review DNS, TLS, redirects, canonical URLs, security headers, cache rules, rate limits and bot/abuse controls.

### 7. SquashberryPro integration
- [ ] Verify the two Supabase projects remain separate and no JulaDirect credential can access SquashberryPro private data.
- [ ] Verify the bridge validates both users' sessions independently.
- [ ] Verify publication ownership, seller connection, site slug, published status and allowed return URLs.
- [ ] Verify imported products are revalidated against seller ownership, approval, currency, price and stock at checkout.
- [ ] Test checkout-session expiry, one-time use, replay, duplicate order creation and disconnect/revoke behavior.
- [ ] Confirm builder and publisher responsibilities are clearly separated in UI, database and API contracts.

### 8. Release engineering
- [ ] Run JavaScript syntax checks, migration/static security checks, Playwright tests and live read-only contracts.
- [ ] Run authenticated buyer/seller/courier/admin end-to-end tests against a controlled test environment.
- [ ] Run deployed-site smoke tests on `https://juladirect.com`.
- [ ] Test backup restoration, rollback and recovery from a failed migration.
- [ ] Review Supabase Security Advisor, dependency vulnerabilities, CSP, headers, secrets exposure and logging of personal/payment data.
- [ ] Verify support contact, privacy/terms/refund policies, monitoring, alerting and incident response.
- [ ] Require all release gates above to pass before opening registration or enabling live money movement.

## Current execution blockers

- The connected Supabase database and Edge Function inspection tools returned a permissions error during this audit. Live database changes and verification are therefore blocked until access is restored.
- The repository branch contains JulaDirect compatibility views and wrapper functions, but the underlying historical Gambasket schema is not yet proven to be fully renamed.
- The source tree contains historical Gambasket Edge Function directories and legacy identifiers in runtime code. Their deployed status and live consumers must be checked before removal.
- The branch has not been merged into `main`; a migration pull request must remain unmerged until the live backend, tests and deployment are verified.
