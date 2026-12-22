-- JulaDirect backend compatibility layer.
-- Additive only: historical Gambasket tables/functions remain available while
-- application callers and external payment integrations migrate.

DO $migration$
DECLARE
  r record;
  a record;
  v_new_name text;
  v_call_args text;
  v_role text;
  v_sql text;
  v_definition text;
  v_trigger_definition text;
BEGIN
  -- New JulaDirect views retain underlying RLS through security_invoker.
  EXECUTE 'CREATE VIEW public.juladirect_payments WITH (security_invoker = true) AS SELECT * FROM public.gambasket_payments';
  EXECUTE 'CREATE VIEW public.juladirect_payment_events WITH (security_invoker = true) AS SELECT * FROM public.gambasket_payment_events';
  EXECUTE 'CREATE VIEW public.juladirect_finance_settings WITH (security_invoker = true) AS SELECT * FROM public.gambasket_finance_settings';
  EXECUTE 'GRANT SELECT ON public.juladirect_payments TO authenticated, service_role';
  EXECUTE 'GRANT SELECT ON public.juladirect_payment_events TO authenticated, service_role';
  EXECUTE 'GRANT SELECT ON public.juladirect_finance_settings TO authenticated, service_role';

  -- Generate wrappers for all non-trigger routines and preserve exact EXECUTE ACLs.
  FOR r IN
    SELECT p.oid, p.proname, p.proowner, p.proacl, p.prosecdef,
           pg_get_function_arguments(p.oid) AS function_args,
           pg_get_function_identity_arguments(p.oid) AS identity_args,
           pg_get_function_result(p.oid) AS result_type,
           p.pronargs
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname ILIKE '%gambasket%'
      AND pg_get_function_result(p.oid) <> 'trigger'
  LOOP
    v_new_name := replace(r.proname, 'gambasket', 'juladirect');
    SELECT string_agg('$' || g.i::text, ', ' ORDER BY g.i)
      INTO v_call_args
      FROM generate_series(1, r.pronargs) AS g(i);

    v_sql := format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE sql %s SET search_path TO %L AS %L',
      v_new_name,
      r.function_args,
      r.result_type,
      CASE WHEN r.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END,
      '',
      format('SELECT public.%I(%s)', r.proname, coalesce(v_call_args, ''))
    );
    EXECUTE v_sql;

    EXECUTE format(
      'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC',
      v_new_name, r.identity_args
    );

    FOR a IN
      SELECT x.grantee
      FROM aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) AS x
      WHERE x.privilege_type = 'EXECUTE'
        AND x.grantee <> r.proowner
    LOOP
      IF a.grantee = 0 THEN
        v_role := 'PUBLIC';
      ELSE
        v_role := quote_ident(pg_get_userbyid(a.grantee));
      END IF;
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.%I(%s) TO %s',
        v_new_name, r.identity_args, v_role
      );
    END LOOP;
  END LOOP;

  -- Clone trigger routines under JulaDirect names and repoint their triggers.
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname ILIKE '%gambasket%'
      AND pg_get_function_result(p.oid) = 'trigger'
  LOOP
    v_new_name := replace(r.proname, 'gambasket', 'juladirect');
    v_definition := replace(
      pg_get_functiondef(r.oid),
      'FUNCTION public.' || r.proname || '(',
      'FUNCTION public.' || v_new_name || '('
    );
    EXECUTE v_definition;
  END LOOP;

  FOR r IN
    SELECT t.oid, t.tgname, t.tgrelid::regclass AS relation_name,
           p.proname AS function_name
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE NOT t.tgisinternal
      AND n.nspname = 'public'
      AND p.proname ILIKE '%gambasket%'
      AND pg_get_function_result(p.oid) = 'trigger'
  LOOP
    v_new_name := replace(r.function_name, 'gambasket', 'juladirect');
    v_trigger_definition := replace(
      pg_get_triggerdef(r.oid),
      'FUNCTION ' || r.function_name || '(',
      'FUNCTION public.' || v_new_name || '('
    );
    EXECUTE format('DROP TRIGGER %I ON %s', r.tgname, r.relation_name);
    EXECUTE v_trigger_definition;
  END LOOP;

  -- Rename policy labels without changing their predicates or access scope.
  EXECUTE 'ALTER POLICY gambasket_finance_settings_read ON public.gambasket_finance_settings RENAME TO juladirect_finance_settings_read';
  EXECUTE 'ALTER POLICY gambasket_payment_events_admin_read ON public.gambasket_payment_events RENAME TO juladirect_payment_events_admin_read';
  EXECUTE 'ALTER POLICY gambasket_payments_party_read ON public.gambasket_payments RENAME TO juladirect_payments_party_read';
  EXECUTE 'ALTER POLICY gambasket_product_images_owner_delete ON storage.objects RENAME TO juladirect_product_images_owner_delete';
  EXECUTE 'ALTER POLICY gambasket_product_images_owner_insert ON storage.objects RENAME TO juladirect_product_images_owner_insert';
  EXECUTE 'ALTER POLICY gambasket_product_images_owner_update ON storage.objects RENAME TO juladirect_product_images_owner_update';
  EXECUTE 'ALTER POLICY gambasket_product_images_public_read ON storage.objects RENAME TO juladirect_product_images_public_read';

  -- Record the migration in Supabase's migration ledger in this same transaction.
  INSERT INTO supabase_migrations.schema_migrations
    (version, statements, name, created_by, idempotency_key)
  VALUES
    ('20261222230000',
     ARRAY['JulaDirect backend compatibility layer: views, RPC wrappers, trigger aliases and policy names'],
     '20261222230000_juladirect_backend_compatibility',
     current_user,
     'juladirect-20261222230000-backend-compatibility');
END
$migration$;
