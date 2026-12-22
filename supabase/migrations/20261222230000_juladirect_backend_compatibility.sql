-- JulaDirect backend compatibility layer.
-- This migration introduces first-party JulaDirect names without deleting or
-- rewriting historical Gambasket objects. Legacy objects remain callable until
-- all application and provider integrations have moved and are verified.

begin;

-- 1) Add JulaDirect views over the existing financial tables.
-- security_invoker preserves the underlying table's RLS policies.
create or replace view public.juladirect_payments
with (security_invoker = true)
as select * from public.gambasket_payments;

create or replace view public.juladirect_payment_events
with (security_invoker = true)
as select * from public.gambasket_payment_events;

create or replace view public.juladirect_finance_settings
with (security_invoker = true)
as select * from public.gambasket_finance_settings;

grant select on public.juladirect_payments to authenticated, service_role;
grant select on public.juladirect_payment_events to authenticated, service_role;
grant select on public.juladirect_finance_settings to authenticated, service_role;

-- 2) Create JulaDirect-named RPC wrappers for every non-trigger Gambasket
-- routine. Preserve the original EXECUTE grants; do not broaden access.
do $migration$
declare
  r record;
  a record;
  v_new_name text;
  v_call_args text;
  v_role text;
  v_sql text;
begin
  for r in
    select p.oid, p.proname, p.proowner, p.proacl, p.prosecdef,
           pg_get_function_arguments(p.oid) as function_args,
           pg_get_function_identity_arguments(p.oid) as identity_args,
           pg_get_function_result(p.oid) as result_type,
           p.pronargs
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.proname ilike '%gambasket%'
      and pg_get_function_result(p.oid) <> 'trigger'
  loop
    v_new_name := replace(r.proname, 'gambasket', 'juladirect');
    select string_agg('$' || g.i::text, ', ' order by g.i)
      into v_call_args
      from generate_series(1, r.pronargs) as g(i);

    v_sql := format(
      'create or replace function public.%I(%s) returns %s language sql %s set search_path to %L as %L',
      v_new_name,
      r.function_args,
      r.result_type,
      case when r.prosecdef then 'security definer' else 'security invoker' end,
      '',
      format(
        'select public.%I(%s)',
        r.proname,
        coalesce(v_call_args, '')
      )
    );
    execute v_sql;

    execute format(
      'revoke all on function public.%I(%s) from public',
      v_new_name,
      r.identity_args
    );

    for a in
      select x.grantee
      from aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) as x
      where x.privilege_type = 'EXECUTE'
        and x.grantee <> r.proowner
    loop
      if a.grantee = 0 then
        v_role := 'public';
      else
        v_role := quote_ident(pg_get_userbyid(a.grantee));
      end if;
      execute format(
        'grant execute on function public.%I(%s) to %s',
        v_new_name,
        r.identity_args,
        v_role
      );
    end loop;
  end loop;
end
$migration$;

-- 3) Clone trigger functions under JulaDirect names and repoint the existing
-- triggers. The legacy trigger functions remain during the compatibility period.
do $migration$
declare
  r record;
  v_new_name text;
  v_definition text;
  v_trigger_definition text;
begin
  for r in
    select p.oid, p.proname,
           pg_get_function_identity_arguments(p.oid) as identity_args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.proname ilike '%gambasket%'
      and pg_get_function_result(p.oid) = 'trigger'
  loop
    v_new_name := replace(r.proname, 'gambasket', 'juladirect');
    v_definition := pg_get_functiondef(r.oid);
    v_definition := replace(
      v_definition,
      'FUNCTION public.' || r.proname || '(',
      'FUNCTION public.' || v_new_name || '('
    );
    execute v_definition;
  end loop;

  for r in
    select t.oid, t.tgname, t.tgrelid::regclass as relation_name,
           p.proname as function_name
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
    where not t.tgisinternal
      and n.nspname = 'public'
      and p.proname ilike '%gambasket%'
      and pg_get_function_result(p.oid) = 'trigger'
  loop
    v_new_name := replace(r.function_name, 'gambasket', 'juladirect');
    v_trigger_definition := pg_get_triggerdef(r.oid);
    v_trigger_definition := replace(
      v_trigger_definition,
      'FUNCTION ' || r.function_name || '(',
      'FUNCTION public.' || v_new_name || '('
    );
    execute format(
      'drop trigger %I on %s',
      r.tgname,
      r.relation_name
    );
    execute v_trigger_definition;
  end loop;
end
$migration$;

-- 4) Rename legacy policy labels. Policy behavior and expressions are retained;
-- the old is_gambasket_admin() routine remains as a compatibility target.
alter policy gambasket_finance_settings_read
  on public.gambasket_finance_settings
  rename to juladirect_finance_settings_read;

alter policy gambasket_payment_events_admin_read
  on public.gambasket_payment_events
  rename to juladirect_payment_events_admin_read;

alter policy gambasket_payments_party_read
  on public.gambasket_payments
  rename to juladirect_payments_party_read;

alter policy gambasket_product_images_owner_delete
  on storage.objects
  rename to juladirect_product_images_owner_delete;

alter policy gambasket_product_images_owner_insert
  on storage.objects
  rename to juladirect_product_images_owner_insert;

alter policy gambasket_product_images_owner_update
  on storage.objects
  rename to juladirect_product_images_owner_update;

alter policy gambasket_product_images_public_read
  on storage.objects
  rename to juladirect_product_images_public_read;

commit;
