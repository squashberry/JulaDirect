# JulaDirect transactional email

This is a backend outbox implementation. It does not change order, payment, refund, payout, or balance calculations.

## Provider roles

- Brevo is primary for transactional email.
- Resend is reserve only. A row switches to Resend only after Brevo returns a definitive rejection. Network timeouts and server errors are marked `uncertain` and are not sent through a second provider.
- Supabase Auth continues to generate and verify OTPs. Supabase Auth delivers OTP and recovery messages through the configured Brevo SMTP relay.

## Runtime secrets

Add these as Supabase Edge Function secrets (never commit them):

- `BREVO_API_KEY`: the JulaDirect Brevo API key (not the SMTP key).
- `RESEND_API_KEY`: a JulaDirect-scoped Resend API key for reserve delivery.
- `JULADIRECT_EMAIL_CRON_SECRET`: a long random secret used by the dispatcher endpoint.

The function also uses Supabase-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

## Dispatch

Deploy `supabase/functions/juladirect-email-dispatch`. It authenticates scheduled POST requests with the high-entropy `x-juladirect-cron-secret` header; JWT verification is disabled only for this endpoint because the function performs its own secret check. Store the same secret in Supabase Edge Function Secrets and Supabase Vault. Schedule it every minute with pg_cron/pg_net. It claims at most 25 due rows per run.

## Events currently queued

- Order created: buyer.
- Payment confirmed: buyer and seller, only after the order's payment status becomes `paid`.
- Delivery status: buyer when delivery history records a shipped/in-transit/out-for-delivery or delivered/completed status.
- Refund confirmed: buyer, only when the refund case reaches `succeeded`.
- Seller payout confirmed: seller, only when the payout request reaches `succeeded`.
- Seller application submitted: admins.
- New customer sign-in: the signed-in user, keyed by the Supabase session ID.
- New customer message in a support conversation: `support@juladirect.com`.
- Important platform announcement: selected audience (`all`, `buyers` or `sellers`) through the admin-only `juladirect_queue_platform_announcement` RPC; user email preferences are respected.

Supabase Auth's own templates handle signup confirmation, OTP/magic link, password recovery and supported security-change notifications. A verified sign-in event also queues a new-login alert through the dedicated Edge Function.

## Safety and preferences

The outbox uses a unique event/recipient idempotency key, provider message IDs, retry limits and an `uncertain` state for ambiguous provider outcomes. The same event is not intentionally sent through both providers. The outbox is service-role only.

Users can manage their own email preferences from the account settings page. Order updates, seller updates and platform-announcement preferences default on; marketing consent defaults off. Supabase Auth security-change emails remain enabled independently of ordinary notification preferences. Platform announcement emails are deliberately separate from announcement banners. Admins can queue a one-off announcement with a stable idempotency key and select `all`, `buyers` or `sellers`; the same key cannot be queued twice. A dedicated admin UI for this RPC is still pending.

## Not yet activated

The migration is not applied, the Edge Function is not deployed, provider API keys are not stored in Supabase, and no scheduler is configured. Do not enable dispatch until all three secrets are set and the migration/function are deployed and tested.
