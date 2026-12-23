-- Align JulaDirect compatibility function grants exactly with the legacy
-- routine grants. This prevents project default privileges from widening access.

DO $fix_acl$
DECLARE
  r record;
  a record;
  v_new_name text;
  v_role text;
  v_types text;
BEGIN
  FOR r IN
    SELECT p.proname, p.proowner, p.proacl,
           oidvectortypes(p.proargtypes) AS arg_types
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname ILIKE '%gambasket%'
  LOOP
    v_new_name := replace(r.proname, 'gambasket', 'juladirect');
    v_types := r.arg_types;

    IF to_regprocedure(format('public.%I(%s)', v_new_name, v_types)) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated, service_role',
        v_new_name, v_types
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
          v_new_name, v_types, v_role
        );
      END LOOP;
    END IF;
  END LOOP;

  INSERT INTO supabase_migrations.schema_migrations
    (version, statements, name, created_by, idempotency_key)
  VALUES
    ('20261222233000',
     ARRAY['Align JulaDirect function ACLs exactly with legacy routine ACLs'],
     '20261222233000_juladirect_function_acl_parity',
     current_user,
     'juladirect-20261222233000-function-acl-parity');
END
$fix_acl$;
