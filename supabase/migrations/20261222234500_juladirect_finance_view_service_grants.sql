-- Permit trusted service-role Edge Functions to preserve the existing payment
-- lifecycle through the new updatable JulaDirect compatibility views.
GRANT SELECT, INSERT, UPDATE ON public.juladirect_payments TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.juladirect_payment_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.juladirect_finance_settings TO service_role;

INSERT INTO supabase_migrations.schema_migrations
  (version, statements, name, created_by, idempotency_key)
VALUES
  ('20261222234500',
   ARRAY['Grant service_role access through JulaDirect financial compatibility views'],
   '20261222234500_juladirect_finance_view_service_grants',
   current_user,
   'juladirect-20261222234500-finance-view-service-grants');
