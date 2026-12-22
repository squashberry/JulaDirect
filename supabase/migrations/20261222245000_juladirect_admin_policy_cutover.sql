-- Canonicalize admin authorization under JulaDirect without changing
-- role membership or policy semantics. Keep the old helper as a temporary
-- forwarding shim until all non-database callers have been removed.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_juladirect_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = (SELECT auth.uid())
      AND ur.role_id = 'admin'
      AND COALESCE(ur.is_active, true) = true
  );
$function$;

CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role character varying)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_user_id IS NULL THEN false
    WHEN p_user_id <> auth.uid() AND NOT public.is_juladirect_admin() THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = p_user_id
        AND ur.role_id = p_role
        AND COALESCE(ur.is_active, true) = true
    )
  END;
$function$;

-- Replace calls in stored routines while preserving signatures, defaults,
-- ownership, SECURITY DEFINER attributes and existing ACLs.
DO $$
DECLARE
  r record;
  v_definition text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND p.proname NOT IN ('is_gambasket_admin', 'is_juladirect_admin', 'has_role')
      AND pg_get_functiondef(p.oid) ~* 'is_gambasket_admin\\s*\\('
  LOOP
    v_definition := pg_get_functiondef(r.oid);
    v_definition := regexp_replace(
      v_definition,
      'public\.is_gambasket_admin\(\)',
      'public.is_juladirect_admin()',
      'gi'
    );
    v_definition := regexp_replace(
      v_definition,
      'is_gambasket_admin\(\)',
      'is_juladirect_admin()',
      'gi'
    );
    EXECUTE v_definition;
  END LOOP;
END;
$$;

-- Rebuild only the USING / WITH CHECK expressions; retain each policy's
-- table, name, command, roles and permissive/restrictive mode.
DO $$
DECLARE
  r record;
  v_using text;
  v_check text;
  v_statement text;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE (COALESCE(qual, '') || ' ' || COALESCE(with_check, ''))
      ~* 'is_gambasket_admin\\s*\\('
  LOOP
    v_using := CASE WHEN r.qual IS NULL THEN NULL ELSE
      regexp_replace(r.qual, 'public\.is_gambasket_admin\(\)', 'public.is_juladirect_admin()', 'gi')
    END;
    v_check := CASE WHEN r.with_check IS NULL THEN NULL ELSE
      regexp_replace(r.with_check, 'public\.is_gambasket_admin\(\)', 'public.is_juladirect_admin()', 'gi')
    END;
    v_using := CASE WHEN v_using IS NULL THEN NULL ELSE
      regexp_replace(v_using, 'is_gambasket_admin\(\)', 'is_juladirect_admin()', 'gi')
    END;
    v_check := CASE WHEN v_check IS NULL THEN NULL ELSE
      regexp_replace(v_check, 'is_gambasket_admin\(\)', 'is_juladirect_admin()', 'gi')
    END;

    v_statement := format(
      'ALTER POLICY %I ON %I.%I',
      r.policyname, r.schemaname, r.tablename
    );
    IF v_using IS NOT NULL THEN
      v_statement := v_statement || format(' USING (%s)', v_using);
    END IF;
    IF v_check IS NOT NULL THEN
      v_statement := v_statement || format(' WITH CHECK (%s)', v_check);
    END IF;
    EXECUTE v_statement;
  END LOOP;
END;
$$;

-- Leave a compatibility shim, but no policy or application routine should
-- continue to call the old helper after this migration.
CREATE OR REPLACE FUNCTION public.is_gambasket_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.is_juladirect_admin();
$function$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE (COALESCE(qual, '') || ' ' || COALESCE(with_check, ''))
      ~* 'is_gambasket_admin\\s*\\('
  ) THEN
    RAISE EXCEPTION 'Legacy admin helper remains in an RLS policy';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND p.proname <> 'is_gambasket_admin'
      AND pg_get_functiondef(p.oid) ~* 'is_gambasket_admin\\s*\\('
  ) THEN
    RAISE EXCEPTION 'Legacy admin helper remains in a stored routine';
  END IF;
END;
$$;

COMMIT;
