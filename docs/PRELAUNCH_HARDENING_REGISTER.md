# JulaDirect pre-launch hardening register

## Final merge and live routine cutover — 23 December 2026

- [x] PR #10, the obsolete standalone COD-reserve feature PR, was closed; its `feat/cod-commission-reserve` branch was deleted. The already-applied COD-reserve migration and existing database objects were preserved, not replayed or removed.
- [x] PR #37 was squash-merged into `main` as `75fbefbf70f6c18c6f96331edf82850221473e64`. GitHub reports no open JulaDirect PRs.
- [x] The only migration from merged PR #37 that was not yet in the live ledger, `20261222247000_juladirect_routine_cutover.sql`, was applied successfully through the Supabase migration runner and recorded as live version `20261223010919`. The live ledger now contains 81 entries; no migration from the merged PR remains unapplied.
- [x] Post-cutover live scans report zero Gambasket-named public routines or Gambasket references in public routine definitions, RLS policy names/expressions, public columns, or user trigger names/functions. The physical finance/payment tables are JulaDirect-named tables, not compatibility views.
- [x] All 16 `juladirect_core_*` internal routines are `SECURITY DEFINER`, pinned to an empty `search_path`, and executable only by `service_role`; eight public JulaDirect wrapper/admin RPCs resolve to the renamed core routines.
- [x] Financial data remained unchanged: 9 orders, 12 payment rows, 0 payment events, 0 seller-wallet ledger batches, 0 ledger entries and 0 COD-reservation rows before and after routine cutover. Existing COD order triggers remain attached to JulaDirect trigger functions.
- [x] Cloudflare Pages deployed merge commit `75fbefb` to production successfully; `juladirect.com` is active and the `JULADIRECT_MEDIA` binding remains attached to the `juladirect-media` R2 bucket. Main-branch validation, Chromium smoke and Pages deployment checks passed.
- [ ] This is a backend/source cutover, not launch approval. Payment/refund/payout flags remain disabled, the payout cron remains inactive, chat-media uploads remain disabled, and the remaining release gates below are still mandatory.


This register is the release gate for the JulaDirect pre-launch rebuild. A source-code change is not considered deployed or verified until the target environment has been tested.

## Confirmed from the migration branch source

- [x] Production frontend configuration is branded JulaDirect.
- [x] Product-photo upload code uses the Cloudflare Pages Function `/api/media/upload` and the `JULADIRECT_MEDIA` R2 binding.
- [x] Product-photo source files are resized/compressed in the browser before upload; the upload endpoint enforces a 2 MB optimized-file limit and checks image signatures.
- [x] The upload endpoint authenticates the user and checks active seller/supplier/admin role membership before accepting a product image.
- [x] The product image read endpoint validates generated object-key format and serves R2 objects with immutable caching and `nosniff`.
- [x] Seller UI no longer fabricates an approved seller profile when the profile lookup fails; seller access now fails closed.
- [x] Obsolete Cloudinary browser configuration, signing-function source, and remaining static Open Graph/profile fallback URLs were removed from the JulaDirect runtime. Social previews now use a JulaDirect-owned repository asset; the product upload path uses Cloudflare R2.
- [x] The README now describes the R2 architecture, separates SquashberryPro builder identity from JulaDirect marketplace identity, and labels remaining legacy backend names as migration debt.

## Product gallery authorization follow-up — 23 December 2026

- [x] **Gallery writes now use the same verified/active business-profile gate as the product row and R2 upload route.** The live tracked migration `20261223020000_juladirect_product_gallery_approval_gate` updates `product_images_owner_insert`, `product_images_owner_update` and `product_images_owner_delete`. Seller-owned gallery changes now require `juladirect_is_approved_business_user()`; admin access and the public gallery-read policy remain unchanged. The HTTPS image URL check remains in place.
- [x] The seller product edit UI was confirmed to read and write the `product_images` gallery relation directly, so this closes a separate path that otherwise could add arbitrary HTTPS image URLs even when the main seller profile was no longer verified/active. No gallery rows or product rows were changed.
- [x] Added `tests/product-gallery-approval-contract.mjs` and wired it into CI. The corrected contract passed on the merged main-branch validation run.

## Public affiliate click-tracking abuse finding — 23 December 2026

- [ ] **Public affiliate click tracking currently lacks server-side abuse controls.** The live `affiliate_settings.enabled` flag is `true`, and anon can execute `record_affiliate_click`. The function validates that the affiliate is active and any supplied product/link belongs to the affiliate, but it has no server-side rate limit, visitor-token length bound, or duplicate-click suppression. The frontend's sessionStorage check is not an authorization or abuse boundary; the visitor token is client-controlled localStorage and can be rotated. Do not treat affiliate click totals/conversions as fraud-resistant analytics until the endpoint is protected by server-side throttling/deduplication (preferably at an edge endpoint with a trustworthy request-IP signal), input caps, and replay/rotation tests.
- [x] The remaining public SECURITY DEFINER RPCs were reviewed individually. `gift_public_view` uses the 48-hex-character share token generated from 24 cryptographically random bytes; `public_product_voice_notes` exposes only transcribed notes attached to approved products; `public_store_website` exposes only published SquashberryPro URLs; `has_role`, `has_permission` and `is_juladirect_admin` return false for unauthenticated callers or cross-user checks without admin authorization; `seller_follow_summary` exposes aggregate count/follow state only; `food_enabled` supports public restaurant RLS. These grants were not blindly revoked because they support public product and policy flows.

## Live authorization hardening — 23 December 2026

- [x] **Product creation and seller-owned edits now require a verified, active business profile at the database layer.** The tracked migration `20261223000000_juladirect_verified_seller_product_writes` creates a current-user-only approval helper and updates both the `products` INSERT/UPDATE RLS policies and the `guard_product_write()` trigger. Seller accounts require an active `seller` role plus `seller_profiles.verification_status='verified'` and `is_active=true`; supplier accounts require an active `supplier` role plus `supplier_profiles.is_verified=true` and `is_active=true`.
- [x] The migration preserves administrator and marketplace-worker update paths, listing moderation defaults, stock invariants, product ownership protections and existing product data. The live policy and trigger definitions were read back after migration; the helper is not executable by `anon` and is executable by `authenticated`.
- [x] Live profile/role inspection found two active seller-role assignments without a verified, active seller profile. This was a real policy gap, not merely a UI concern. No seller accounts or product rows were changed by the migration.
- [x] The only remaining SQL Advisor finding for an unpinned function path was removed by setting `public.gift_block_mutation()` to an empty `search_path` in the same migration.
- [x] Added `tests/seller-profile-approval-contract.mjs` and wired it into the validation workflow. The merged main-branch validation run passed.
- [x] **Remaining public SECURITY DEFINER search-paths and unnecessary anonymous execution grants were hardened live.** The tracked migration `20261223010000_juladirect_definer_acl_and_path_hardening` pins the remaining 23 functions to an empty `search_path`, removes anon/public execution from six trigger-only entrypoints, restricts four gift-card RLS helpers to authenticated users, restricts the authenticated food-order RPC, and keeps the compatibility admin shim authenticated-only.
- [x] Post-migration catalog checks report **zero** public SECURITY DEFINER functions with `search_path=public`; the intended trigger-only and authenticated-only helpers have `anon_execute=false`, while authenticated execution remains enabled where needed.
- [x] After the routine cutover, Supabase SQL Advisor reports 206 findings (9 INFO, 197 WARN): the mutable-search-path finding remains absent; the 9 anonymous SECURITY DEFINER warnings are public-feature/RLS helper functions that were individually reviewed, and 188 authenticated SECURITY DEFINER warnings remain for a broader per-function authorization audit. Nine INFO findings concern RLS-enabled tables with no direct policies (including intentional service-role-only tables); review them by table contract rather than adding blanket policies.
- [ ] A controlled authenticated buyer/seller/supplier/admin runtime test is still required. The live database verification read back the authorization function, grants, trigger and RLS policies, but did not impersonate application sessions for end-to-end transaction flows.

## Static audit findings — 22 December 2026

- [x] **Refund finalization now requires a terminal provider status.** A generic API `success: true` acknowledgement no longer causes the ledger to reverse seller funds; only `completed`, `succeeded` or `refunded` does. Unknown/pending statuses remain in provider reconciliation.

- [x] **ModemPay webhook event deduplication corrected.** It uses `ModemPay-Event-Id` or the envelope's top-level `id` when present; for standard account webhooks it hashes the exact signed raw body. It no longer uses `payload.id`, which identifies a charge and is reused across different event types.

- [ ] **ModemPay webhook secret provenance must be verified.** The deployed standard-account webhook verifies HMAC-SHA-512 and both active webhook slugs share identical canonical JulaDirect handler code, but provider-dashboard confirmation of the exact account/mode endpoint secret and callback URL is still required.

- [x] **ModemPay metadata contract mismatch corrected (temporary adapter).** Checkout/payout requests now send `juladirect_payment_id` / `juladirect_payout_id`; a JulaDirect RPC adapter maps those fields into the historical ledger routine's expected keys so signed webhooks can still reconcile the correct payment/payout. The adapter still calls the legacy ledger function and must be replaced when the physical finance schema/functions are renamed.

- [x] **JWT metadata authorization review (source-level).** The tracked migrations do not use `raw_user_meta_data` / `user_metadata` claims for authorization; the only match seeds profile fields on signup. Role checks use the `user_roles` / permission tables and security-definer helpers. Live RLS still requires verification.

- [x] **SECURITY DEFINER search-path hardening applied live.** The tracked migration `20261222240000_juladirect_security_definer_path_hardening` was applied through Supabase's migration runner. All six live admin banner/popup SECURITY DEFINER RPCs now have an empty `search_path`. The four older SECURITY DEFINER functions in the bootstrap schema snapshot are also pinned in source.

- [x] **Authentication now fails closed.** Signup and login no longer fabricate `dev-user` identities when Supabase is missing or misconfigured; a dedicated contract test enforces this behavior.

These findings combine source-level review and live verification. Any remaining unchecked item is still a release blocker.

- [ ] **Legacy Edge Function source still ships beside the JulaDirect copies.** The branch tree contains seven `supabase/functions/gambasket-*` directories and seven `supabase/functions/juladirect-*` directories for the same payment/delivery operations. Determine which slugs are deployed, compare implementations and secrets, then select one canonical set. Do not delete old deployed slugs until provider callbacks and scheduled callers are moved.
- [x] **Physical finance and routine cutover completed.** The finance/payment objects are physical JulaDirect tables (not compatibility views). The tracked routine-cutover migration was applied; live scans now find zero public Gambasket-named routine names/bodies, policy expressions/names, column names, or trigger names/functions. The public `is_gambasket_admin` shim was also removed.
- [x] **Migration-ledger mechanism verified.** All migrations required by merged PR #37 are recorded through the supported Supabase migration runner. The final routine cutover is recorded as `juladirect_routine_cutover_20261222247000` (live version `20261223010919`). The live ledger now has 81 entries; the repository has 80 SQL migration files. Historical one-off seed entries and older recorded version/name aliases still need a documentary one-to-one reconciliation, but no migration from the merged PR remains unapplied.
- [ ] **Seller plan authorization needs a server-side review.** `js/seller.js` treats `seller.role === "seller"` or `seller.role === "admin"` as sufficient for an active plan, independently of plan status. The browser check is not an authorization boundary; every product, pricing, promotion and seller-management write must enforce the intended approval/plan rules in trusted backend code.
- [ ] **Legacy browser identities remain in runtime code.** Multiple modules still depend on `window.GamBasketAuth`, `window.GamBasketGuard`, `window.GamBasketSeller` and Gambasket local-storage/event names. The config file still exports temporary Gambasket aliases. These must be migrated together across JS, HTML and CSS; do not remove the aliases until every page and inline script uses the JulaDirect contract.
- [x] **JulaDirect payment/delivery runtime identifiers are being normalized.** The canonical JulaDirect functions and SquashberryPro store bridge use JulaDirect-named routes and metadata. `JULADIRECT_CRON_SECRET` and `JULADIRECT_OTP_PEPPER` still need to be provisioned before enabling the new cron/OTP flows; existing Gambasket-named secrets have not been rotated or deleted.
- [ ] **Checkout and affiliate modules still use Gambasket-named browser globals and persistence keys.** The checkout source calls `window.GamBasketAffiliate`; the affiliate module uses `gambasket_affiliate_*` storage keys. Rename the affiliate API and storage contract across all callers before removing compatibility aliases.
- [x] **The final routine-cutover migration was applied and verified against the live catalog.** Sixteen internal `juladirect_core_*` routines are pinned to an empty `search_path` and executable only by `service_role`; eight public JulaDirect wrapper/admin RPCs resolve to the renamed core routines. The post-migration scan found zero residual Gambasket routine names or body references. [ ] Authenticated end-to-end order, delivery, refund and payout tests remain required.

## Live backend inventory — post-cutover verification completed 23 December 2026

The connected JulaDirect Supabase project was successfully inspected through the active Supabase connection. This supersedes the earlier blocker note that said all Supabase inspection was unavailable.

- [x] Final post-cutover scans cover the public relation, routine, policy, column and trigger catalogs. No public Gambasket-named finance/payment objects, routine definitions, RLS policy expressions/names, columns, or trigger names/functions remain. The three finance/payment objects are physical JulaDirect tables.
- [x] The three physical finance tables are `public.juladirect_finance_settings`, `public.juladirect_payments` and `public.juladirect_payment_events`; the temporary compatibility views were removed by the physical rename migration. The base tables retain RLS and their intended owner/service grants.
- [x] The finance-settings table currently exposes only the commission rate, seller release window, refund provider window and timestamps; the all-authenticated read policy does not expose provider credentials in this table.
- [x] The live migration ledger contains 81 records. It includes the earlier JulaDirect backend, analytics, voice-note, refund, chat-media, storage, admin-policy and physical finance migrations, plus seller-profile, definer/ACL, gallery-approval and final routine-cutover migrations. The last entry is `juladirect_routine_cutover_20261222247000` / `20261223010919`.
- [x] The final routine-cutover migration renamed the 16 remaining legacy business/internal implementations to `juladirect_core_*`, normalized stored routine call sites and policy references, and removed 12 unused legacy helpers. Final catalog verification reports zero public routine names or definitions containing Gambasket identifiers.
- [x] The admin-helper cutover and final routine cutover removed `is_gambasket_admin()`. Live verification reports no function by that name and zero RLS policy expressions or public routine definitions containing Gambasket admin references.
- [x] The final post-cutover public routine-definition scan reports zero functions containing Gambasket identifiers. The migration used routine-definition scans in addition to catalog dependency checks.
- [ ] Legacy Supabase Edge Function slugs remain deployed beside the canonical JulaDirect slugs. Both webhook slugs are ACTIVE, `verify_jwt=false`, and run identical canonical JulaDirect webhook source; scheduled/other legacy endpoints still require caller, Vault-secret and provider-callback reconciliation before retirement.
- [x] Revalidated the live JulaDirect and legacy ModemPay webhook deployments: both are ACTIVE with `verify_jwt=false`; both validate the raw body using HMAC-SHA-512 in code. The public webhook must not require Supabase JWT because ModemPay signs the callback.
- [ ] Confirm the configured `MODEMPAY_WEBHOOK_SECRET` belongs to the exact provider webhook endpoint. If this is a platform endpoint, confirm the platform webhook signing secret rather than assuming the business webhook secret.
- [x] The deployed `juladirect-cloudinary-signature` endpoint was replaced with a JWT-protected HTTP 410 retirement response. JulaDirect's active media path is R2; this old signing endpoint must not be used.
- [x] The deployed `juladirect-demo-seed` endpoint already returns HTTP 410 and does not seed demo data.

### Remaining live cutover work
- [x] Live RLS policy-name/expression scan: zero Gambasket references remain.
- [x] Live public routine-name/definition scan: zero Gambasket references remain; 16 internal JulaDirect core routines are service-role-only and eight public JulaDirect wrappers point to those canonical core routines.
- [x] Rebuilt the physical finance-table names in place. Post-migration checks confirm 1 finance-settings row, 12 payment rows and 0 payment-event rows, with all three foreign keys to payments intact, all 170 RLS policies present, and no remaining stored-routine or policy reference to the old finance-table names.
- [ ] Reconcile the live Edge Function inventory: 7 legacy Gambasket slugs and 11 JulaDirect slugs are ACTIVE. The two ModemPay webhook slugs share the same canonical signed handler with `verify_jwt=false`; other old endpoints, provider callback URLs and scheduled callers still require source/secret parity checks before retirement. Supabase Edge Functions are not deployed merely by merging the GitHub PR.
- [x] Removed the empty legacy `product-images` bucket (zero objects and no product references). The live bucket inventory now includes private `chat-media`, `verification-documents` and `voice-notes`, plus public `food-media`, `gift-media` and `site-banners`. [ ] Continue the bucket-specific policy and access audit before launch.
- [ ] Inspect and deliberately rotate/revoke test sessions at the final cutover; do not invalidate sessions until the new Auth URLs, recovery flow and account setup have been tested.

### Additional media privacy finding — 22 December 2026

- [x] Found that the `chat-media` Supabase Storage bucket was configured as public and had a SELECT policy that allowed anyone to read every object in the bucket.
- [x] Confirmed 14 existing objects and 10 existing messages that reference old public chat-media URLs. No objects or messages were deleted; those media links remain unavailable until private conversation-scoped delivery is implemented.
- [x] Changed the bucket to private, removed the public-read policy, replaced it with an authenticated owner-folder-only SELECT policy, and dropped direct client INSERT permission.
- [x] Disabled new browser chat photo/voice uploads until a conversation-scoped private media delivery service is implemented. The old public-URL flow must not be restored.
- [x] Added a CI contract preventing the old public chat-media upload flow from returning.
- [ ] Implement private attachment delivery that authorizes the requesting user against the conversation participants (not merely the sender's folder), then migrate/serve the preserved objects securely. Until then, chat photo and voice attachments are intentionally unavailable.

### Cloudflare production/preview inventory — 23 December 2026

- [x] Confirmed the Pages project `juladirect` is connected to `squashberry/JulaDirect`; its configured production branch is `main`.
- [x] Confirmed the custom domain `juladirect.com` is active and verified in Pages.
- [x] Confirmed both production and preview deployment configurations bind `JULADIRECT_MEDIA` to the same R2 bucket `juladirect-media`.
- [x] Confirmed the merge commit `75fbefb` deployed successfully to the production environment and the active custom domain `juladirect.com`; the preview and production environments both retain the `JULADIRECT_MEDIA` R2 binding.
- [ ] Production `/api/media/*` upload/retrieval must still be tested with an authorized verified seller; the existing successful route smoke test was against preview only.
- [ ] Independently verify production/preview security-header, cache, rate-limit and abuse-control parity before launch.

### Cloudflare Pages media route finding — 22 December 2026

- [x] A live preview smoke test showed that `/api/media/*` was missing from the Pages `_routes.json` include list. The R2 upload and image-delivery handlers were therefore not being invoked by the deployed Pages Functions router.
- [x] Added `/api/media/*` to the route include list and added a CI assertion so the media endpoints cannot silently fall outside Pages Functions routing again.
- [x] Preview smoke test confirms `/api/media/*` reaches Pages Functions: invalid media GET returns the controlled `404 Not found`, unauthenticated upload POST returns `403` JSON, and the preview home page returns `200`.
- [ ] Complete a verified-seller upload and public retrieval test with an authorized test seller; do not use a real customer account.

### Live financial lockdown and data baseline — 22 December 2026

- [x] Paused the live five-minute financial cron job (job ID 1); it remains inactive. **Do not reactivate it:** the stored command still calls the old `gambasket_payouts_worker_url` and `x-gambasket-cron-secret`. A new JulaDirect worker URL/secret and schedule must be configured and verified first.
- [x] Created the ModemPay checkout, payout and refund feature-disable secrets with value `false`. Canonical checkout, payout and refund Edge Functions check these flags and fail closed.
- [x] Renamed the three physical finance tables and all table-local constraints/indexes to JulaDirect names. The three compatibility views were removed; the physical tables retained RLS, owner and base-table grants.
- [x] Baseline counts remain: 9 orders, 12 payment rows (7 failed, 5 pending), 0 payment-event rows, 0 seller-wallet ledger batches and 0 seller-wallet ledger entries. The pending payment rows date from 23 and 25 November 2026; they must be reconciled before any cleanup. No payment/order/ledger data was changed by the physical rename.
- [x] Applied and recorded four previously missing tracked migrations: `20261221090000_admin_analytics`, `20261222090000_voice_description_listing_flow`, `20261222240000_juladirect_security_definer_path_hardening` and `20261222241000_juladirect_modempay_metadata_contract`.
- [x] Verified `admin_analytics_report(integer)` and `ops_product_voice_notes(uuid)` now exist in the live catalog.
- [x] Verified the six banner/popup admin RPCs now have an empty `search_path`.
- [x] Verified the live JulaDirect ModemPay charge and payout adapter definitions translate `juladirect_payment_id` / `juladirect_payout_id` into the historical ledger's expected metadata keys. These remain temporary adapters over legacy finance routines.
- [x] The standard business webhook's `charge.refunded` event is recorded in `public.juladirect_payment_events` and returned as manual-review-required; the handler deliberately changes no payment status or seller-wallet ledger entry. Refund amounts/cases still require manual reconciliation.
- [ ] Automated refund settlement still needs a provider refund identifier/case mapping and partial-refund reconciliation. `chargeback.created` is a platform-webhook event and is outside the current standard account webhook integration.
- [x] Verified all three payment kill-switch secret names exist in the live Edge Function environment; values were not exposed during verification.
- [x] Verified both canonical and legacy ModemPay webhook slugs remain ACTIVE with JWT verification disabled and the same canonical handler deployed. Both reject unsigned test requests with HTTP 401. Do not retire the legacy webhook until the provider callback URL and pending payment reconciliation are confirmed.
- [x] Cloudflare Pages production now tracks `main` and deployed merge commit `75fbefbf70f6c18c6f96331edf82850221473e64` successfully on 23 December 2026. The active `juladirect.com` domain and `JULADIRECT_MEDIA` → `juladirect-media` R2 binding were confirmed.
- [ ] The ModemPay webhook secret's provenance still needs confirmation against the exact endpoint configured in the provider dashboard. Do not rename or rotate it until provider-side coordination is complete.

## Not yet verified — mandatory before release

- [ ] **Automated refund reconciliation remains incomplete.** Standard `charge.refunded` notifications are now durably recorded for manual review, but they do not yet map each provider refund to an approved refund case or safely reconcile partial amounts. Refunds remain disabled. If JulaDirect later moves to ModemPay Platforms, implement the separate `refund.created` and `chargeback.created` platform events as a distinct integration.

### 1. Live Supabase state
- [x] No unapplied migration from merged PR #37 remains. The live migration ledger contains 81 entries after applying the routine cutover; `main` contains 80 SQL migration files. Historical one-off seed and recorded-version aliases remain a documentation/reconciliation item; the superseded COD-only checkout source migration must not be replayed.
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
- [x] JavaScript syntax, critical static contracts, 12 canonical JulaDirect Edge Function type checks, route checks, and security contracts passed on the merged `main` commit.
- [x] Main-branch Chromium browser smoke test and Cloudflare Pages production deployment checks passed after merge.
- [ ] Run authenticated buyer/seller/supplier/courier/admin end-to-end transaction tests.
- [ ] Run authenticated buyer/seller/courier/admin end-to-end tests against a controlled test environment.
- [ ] Run deployed-site smoke tests on `https://juladirect.com`.
- [ ] Test backup restoration, rollback and recovery from a failed migration.
- [ ] Review Supabase Security Advisor, dependency vulnerabilities, CSP, headers, secrets exposure and logging of personal/payment data.
- [ ] Verify support contact, privacy/terms/refund policies, monitoring, alerting and incident response.
- [ ] Require all release gates above to pass before opening registration or enabling live money movement.

## Current execution blockers

- [x] **Live Supabase access and tracked migration execution verified.** The final pending routine-cutover migration was applied successfully and recorded as `20261223010919`; the live ledger now contains 81 entries.
- [x] **Physical finance and public routine cutover verified.** Public relation, routine, policy, column and trigger scans show no Gambasket-named database objects or routine-body references. All 16 `juladirect_core_*` routines are service-role-only with an empty `search_path`.
- [x] **Merge and production deployment verified.** PR #37 is merged into `main` (`75fbefb`); PR #10 is closed and its `feat/cod-commission-reserve` branch deleted. Cloudflare production and main-branch CI/browser smoke checks passed.
- [ ] **Legacy Edge Function cleanup remains open.** Old slugs still coexist with canonical JulaDirect slugs; confirm provider callback URLs, cron consumers and secrets before retiring them.
- [ ] **Browser identity cleanup remains open.** Legacy `GamBasket*` globals, affiliate storage keys and related event names still require a coordinated frontend migration.
- [ ] **Financial worker remains paused.** Cron job 1 still references the old Gambasket URL/header/secret; provision and verify the JulaDirect worker secrets and endpoint before replacing the schedule.
- [ ] **Other release blockers remain.** Reconcile the 12 payment rows, verify ModemPay endpoint-secret provenance and refund/partial-refund behavior, implement server-side affiliate click abuse protection, implement participant-authorized private chat-media delivery, run authenticated transaction tests, and prove backup/restore and rollback.
