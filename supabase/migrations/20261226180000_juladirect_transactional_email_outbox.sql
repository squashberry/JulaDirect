-- Additive JulaDirect email outbox. Does not change marketplace money/order logic.
create table if not exists public.email_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  transactional_enabled boolean not null default true,
  security_alerts_enabled boolean not null default true,
  order_updates_enabled boolean not null default true,
  seller_updates_enabled boolean not null default true,
  platform_announcements_enabled boolean not null default true,
  marketing_consent boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.email_notification_preferences enable row level security;
drop policy if exists email_notification_preferences_select_own on public.email_notification_preferences;
create policy email_notification_preferences_select_own on public.email_notification_preferences
 for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists email_notification_preferences_insert_own on public.email_notification_preferences;
create policy email_notification_preferences_insert_own on public.email_notification_preferences
 for insert to authenticated with check (user_id=(select auth.uid()));
drop policy if exists email_notification_preferences_update_own on public.email_notification_preferences;
create policy email_notification_preferences_update_own on public.email_notification_preferences
 for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

create table if not exists public.juladirect_email_outbox (
 id uuid primary key default gen_random_uuid(),
 event_type text not null,
 event_key text not null,
 idempotency_key text not null unique,
 recipient_email text not null,
 recipient_user_id uuid references auth.users(id) on delete set null,
 payload jsonb not null default '{}'::jsonb,
 status text not null default 'pending' check(status in ('pending','processing','sent','failed','uncertain')),
 provider text check(provider in ('brevo','resend')),
 attempts integer not null default 0 check(attempts>=0),
 max_attempts integer not null default 8 check(max_attempts between 1 and 20),
 provider_message_id text,
 last_error text,
 next_attempt_at timestamptz not null default now(),
 accepted_at timestamptz,
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists juladirect_email_outbox_due_idx on public.juladirect_email_outbox(status,next_attempt_at,created_at);
create index if not exists juladirect_email_outbox_event_idx on public.juladirect_email_outbox(event_type,event_key);
alter table public.juladirect_email_outbox enable row level security;
revoke all on public.juladirect_email_outbox from anon,authenticated;
grant select,insert,update,delete on public.juladirect_email_outbox to service_role;
grant select,insert,update,delete on public.email_notification_preferences to service_role;
grant select on public.email_notification_preferences to authenticated;
revoke insert,update on public.email_notification_preferences from authenticated;
grant insert (user_id,order_updates_enabled,seller_updates_enabled,platform_announcements_enabled,marketing_consent,updated_at)
 on public.email_notification_preferences to authenticated;
grant update (user_id,order_updates_enabled,seller_updates_enabled,platform_announcements_enabled,marketing_consent,updated_at)
 on public.email_notification_preferences to authenticated;

create or replace function public.juladirect_queue_email(p_event_type text,p_event_key text,p_recipient_email text,p_recipient_user_id uuid,p_payload jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_enabled boolean := true;
begin
 if nullif(trim(coalesce(p_recipient_email,'')),'') is null then return; end if;
 if p_recipient_user_id is not null then
  select case
   when p_event_type like 'security.%' then coalesce(p.security_alerts_enabled,true)
   when p_event_type like 'order.%' then coalesce(p.order_updates_enabled,true)
   when p_event_type like 'seller.%' then coalesce(p.seller_updates_enabled,true)
   when p_event_type like 'platform.%' then coalesce(p.platform_announcements_enabled,true)
   else coalesce(p.transactional_enabled,true) end
  into v_enabled from public.email_notification_preferences p where p.user_id=p_recipient_user_id;
 end if;
 if not coalesce(v_enabled,true) then return; end if;
 insert into public.juladirect_email_outbox(event_type,event_key,idempotency_key,recipient_email,recipient_user_id,payload)
 values(p_event_type,p_event_key,p_event_type||':'||p_event_key||':'||lower(trim(p_recipient_email)),
  lower(trim(p_recipient_email)),p_recipient_user_id,coalesce(p_payload,'{}'::jsonb))
 on conflict(idempotency_key) do nothing;
end;
$function$;
revoke all on function public.juladirect_queue_email(text,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.juladirect_queue_email(text,text,text,uuid,jsonb) to service_role;

create or replace function public.juladirect_claim_email_outbox(p_limit integer default 20)
returns setof public.juladirect_email_outbox language sql security definer set search_path to ''
as $function$
 with candidates as (
  select id from public.juladirect_email_outbox
  where ((status='pending' and next_attempt_at<=now()) or (status='processing' and updated_at<now()-interval '15 minutes'))
   and attempts<max_attempts order by next_attempt_at,created_at
  for update skip locked limit least(greatest(coalesce(p_limit,20),1),50)
 )
 update public.juladirect_email_outbox o set status='processing',provider=coalesce(o.provider,'brevo'),
  attempts=o.attempts+1,updated_at=now()
 from candidates c where o.id=c.id returning o.*;
$function$;
create or replace function public.juladirect_complete_email_outbox(p_id uuid,p_provider text,p_message_id text)
returns void language sql security definer set search_path to ''
as $function$
 update public.juladirect_email_outbox set status='sent',provider=p_provider,
  provider_message_id=nullif(p_message_id,''),last_error=null,accepted_at=coalesce(accepted_at,now()),
  sent_at=now(),updated_at=now() where id=p_id and status='processing';
$function$;
create or replace function public.juladirect_fail_email_outbox(p_id uuid,p_error text,p_retry_seconds integer default 300,p_uncertain boolean default false,p_permanent boolean default false)
returns void language sql security definer set search_path to ''
as $function$
 update public.juladirect_email_outbox set
  status=case when coalesce(p_uncertain,false) then 'uncertain' when coalesce(p_permanent,false) or attempts>=max_attempts then 'failed' else 'pending' end,
  last_error=left(coalesce(p_error,'Email delivery failed'),1000),
  next_attempt_at=now()+make_interval(secs=>greatest(coalesce(p_retry_seconds,300),30)),updated_at=now()
 where id=p_id and status='processing';
$function$;
revoke all on function public.juladirect_claim_email_outbox(integer) from public,anon,authenticated;
revoke all on function public.juladirect_complete_email_outbox(uuid,text,text) from public,anon,authenticated;
revoke all on function public.juladirect_fail_email_outbox(uuid,text,integer,boolean,boolean) from public,anon,authenticated;
grant execute on function public.juladirect_claim_email_outbox(integer) to service_role;
grant execute on function public.juladirect_complete_email_outbox(uuid,text,text) to service_role;
grant execute on function public.juladirect_fail_email_outbox(uuid,text,integer,boolean,boolean) to service_role;

create or replace function public.juladirect_email_order_events()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare be text; se text; bn text; sn text; payload jsonb;
begin
 select email,concat_ws(' ',first_name,last_name) into be,bn from public.profiles where id=new.buyer_id;
 select email,concat_ws(' ',first_name,last_name) into se,sn from public.profiles where id=new.seller_id;
 payload:=jsonb_build_object('order_id',new.id,'order_number',new.order_number,'total',new.total,'currency',new.currency,
  'fulfillment_type',new.fulfillment_type,'buyer_name',bn,'seller_name',sn);
 if tg_op='INSERT' then
  perform public.juladirect_queue_email('order.created',new.id::text,be,new.buyer_id,payload);
  if new.payment_status='paid' then
   perform public.juladirect_queue_email('payment.succeeded',new.id::text,be,new.buyer_id,payload);
   perform public.juladirect_queue_email('seller.new_order',new.id::text,se,new.seller_id,payload);
  end if;
 elsif new.payment_status is distinct from old.payment_status and new.payment_status='paid' then
  perform public.juladirect_queue_email('payment.succeeded',new.id::text,be,new.buyer_id,payload);
  perform public.juladirect_queue_email('seller.new_order',new.id::text,se,new.seller_id,payload);
 end if;
 return new;
end;
$function$;
drop trigger if exists juladirect_email_order_insert on public.orders;
create trigger juladirect_email_order_insert after insert on public.orders for each row execute function public.juladirect_email_order_events();
drop trigger if exists juladirect_email_payment_update on public.orders;
create trigger juladirect_email_payment_update after update of payment_status on public.orders for each row execute function public.juladirect_email_order_events();

create or replace function public.juladirect_email_delivery_events()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare o public.orders%rowtype; em text; nm text; ev text;
begin
 if lower(new.status) in ('shipped','dispatched','in_transit','out_for_delivery') then ev:='order.shipped';
 elsif lower(new.status) in ('delivered','completed') then ev:='order.delivered'; else return new; end if;
 select orders.* into o from public.delivery_requests d join public.orders on orders.id=d.order_id where d.id=new.delivery_request_id;
 if not found then return new; end if;
 select email,concat_ws(' ',first_name,last_name) into em,nm from public.profiles where id=o.buyer_id;
 perform public.juladirect_queue_email(ev,o.id::text,em,o.buyer_id,
  jsonb_build_object('order_id',o.id,'order_number',o.order_number,'buyer_name',nm,'delivery_status',new.status,'notes',new.notes));
 return new;
end;
$function$;
drop trigger if exists juladirect_email_delivery_status on public.delivery_status_history;
create trigger juladirect_email_delivery_status after insert on public.delivery_status_history for each row execute function public.juladirect_email_delivery_events();

create or replace function public.juladirect_email_order_status_events()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare em text; nm text;
begin
 if new.order_status is distinct from old.order_status and new.order_status in ('delivered','completed') then
  select email,concat_ws(' ',first_name,last_name) into em,nm from public.profiles where id=new.buyer_id;
  perform public.juladirect_queue_email('order.delivered',new.id::text,em,new.buyer_id,
   jsonb_build_object('order_id',new.id,'order_number',new.order_number,'buyer_name',nm,'delivery_status',new.order_status));
 end if;
 return new;
end;
$function$;
drop trigger if exists juladirect_email_order_status on public.orders;
create trigger juladirect_email_order_status after update of order_status on public.orders for each row execute function public.juladirect_email_order_status_events();

create or replace function public.juladirect_email_refund_events()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare em text; nm text; ono text;
begin
 if new.status='succeeded' and (tg_op='INSERT' or old.status is distinct from new.status) then
  select p.email,concat_ws(' ',p.first_name,p.last_name),o.order_number into em,nm,ono
  from public.profiles p join public.orders o on o.id=new.order_id where p.id=new.buyer_id;
  perform public.juladirect_queue_email('refund.issued',new.id::text,em,new.buyer_id,
   jsonb_build_object('refund_case_id',new.id,'order_id',new.order_id,'order_number',ono,'buyer_name',nm,
    'amount',new.requested_amount,'currency',new.currency));
 end if;
 return new;
end;
$function$;
drop trigger if exists juladirect_email_refund_status on public.order_refund_cases;
create trigger juladirect_email_refund_status after insert or update of status on public.order_refund_cases for each row execute function public.juladirect_email_refund_events();

create or replace function public.juladirect_email_payout_events()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare em text; nm text;
begin
 if new.status='succeeded' and (tg_op='INSERT' or old.status is distinct from new.status) then
  select email,concat_ws(' ',first_name,last_name) into em,nm from public.profiles where id=new.seller_id;
  perform public.juladirect_queue_email('seller.payout_processed',new.id::text,em,new.seller_id,
   jsonb_build_object('payout_id',new.id,'seller_name',nm,'amount',new.amount,'currency',new.currency,'provider_reference',new.provider_reference));
 end if;
 return new;
end;
$function$;
drop trigger if exists juladirect_email_payout_status on public.seller_payout_requests;
create trigger juladirect_email_payout_status after insert or update of status on public.seller_payout_requests for each row execute function public.juladirect_email_payout_events();

create or replace function public.juladirect_email_seller_application()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare a record;
begin
 for a in select p.id,p.email from public.profiles p
  where public.has_role(p.id,'admin'::character varying) and nullif(trim(coalesce(p.email,'')),'') is not null
 loop
  perform public.juladirect_queue_email('seller.application_received',new.id::text,a.email,a.id,
   jsonb_build_object('application_id',new.id,'applicant_name',new.full_name,'business_name',new.business_name,
    'business_category',new.business_category,'store_location',new.store_location));
 end loop;
 return new;
end;
$function$;
drop trigger if exists juladirect_email_seller_application on public.seller_applications;
create trigger juladirect_email_seller_application after insert on public.seller_applications for each row execute function public.juladirect_email_seller_application();

create table if not exists public.juladirect_email_announcements (
 id uuid primary key default gen_random_uuid(),
 announcement_key text not null unique,
 title text not null,
 message text not null,
 audience text not null check(audience in ('all','buyers','sellers')),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table public.juladirect_email_announcements enable row level security;
revoke all on public.juladirect_email_announcements from public,anon,authenticated;
grant select,insert,update,delete on public.juladirect_email_announcements to service_role;

create or replace function public.juladirect_queue_platform_announcement(
 p_announcement_key text,p_title text,p_message text,p_audience text default 'all'
) returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid; v_count integer:=0; recipient record; v_audience text:=lower(trim(coalesce(p_audience,'all')));
begin
 if not public.is_juladirect_admin() then raise exception 'FORBIDDEN'; end if;
 if nullif(trim(coalesce(p_announcement_key,'')),'') is null
   or nullif(trim(coalesce(p_title,'')),'') is null
   or nullif(trim(coalesce(p_message,'')),'') is null then
  raise exception 'ANNOUNCEMENT_FIELDS_REQUIRED';
 end if;
 if v_audience not in ('all','buyers','sellers') then raise exception 'INVALID_AUDIENCE'; end if;

 insert into public.juladirect_email_announcements(announcement_key,title,message,audience,created_by)
 values(left(trim(p_announcement_key),200),left(trim(p_title),180),left(trim(p_message),5000),v_audience,auth.uid())
 on conflict(announcement_key) do nothing returning id into v_id;
 if v_id is null then
  return jsonb_build_object('success',true,'duplicate',true,'queued',0);
 end if;

 for recipient in
  select p.id,p.email
  from public.profiles p
  where nullif(trim(coalesce(p.email,'')),'') is not null
    and (
      v_audience='all'
      or (v_audience='buyers' and public.has_role(p.id,'buyer'::character varying))
      or (v_audience='sellers' and (
        public.has_role(p.id,'seller'::character varying)
        or public.has_role(p.id,'supplier'::character varying)
      ))
    )
 loop
  perform public.juladirect_queue_email(
   'platform.announcement',v_id::text,recipient.email,recipient.id,
   jsonb_build_object('announcement_id',v_id,'title',left(trim(p_title),180),'message',left(trim(p_message),5000))
  );
  v_count:=v_count+1;
 end loop;
 return jsonb_build_object('success',true,'announcement_id',v_id,'audience',v_audience,'queued',v_count);
end;
$function$;
revoke all on function public.juladirect_queue_platform_announcement(text,text,text,text) from public,anon;
grant execute on function public.juladirect_queue_platform_announcement(text,text,text,text) to authenticated;

create or replace function public.juladirect_email_support_message()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare c public.conversations%rowtype; nm text;
begin
 select * into c from public.conversations where id=new.conversation_id;
 if not found or c.kind <> 'support' or c.support_user_id is null or new.sender_id is not distinct from c.support_user_id then return new; end if;
 select concat_ws(' ',first_name,last_name) into nm from public.profiles where id=new.sender_id;
 perform public.juladirect_queue_email('support.new_message',new.id::text,'support@juladirect.com',null,
  jsonb_build_object('conversation_id',new.conversation_id,'message_id',new.id,'sender_name',nm,'message_preview',left(new.message_text,500)));
 return new;
end;
$function$;
drop trigger if exists juladirect_email_support_message on public.messages;
create trigger juladirect_email_support_message after insert on public.messages for each row execute function public.juladirect_email_support_message();

revoke all on function public.juladirect_email_order_events() from public,anon,authenticated;
revoke all on function public.juladirect_email_delivery_events() from public,anon,authenticated;
revoke all on function public.juladirect_email_order_status_events() from public,anon,authenticated;
revoke all on function public.juladirect_email_refund_events() from public,anon,authenticated;
revoke all on function public.juladirect_email_payout_events() from public,anon,authenticated;
revoke all on function public.juladirect_email_seller_application() from public,anon,authenticated;
revoke all on function public.juladirect_email_support_message() from public,anon,authenticated;
grant execute on function public.juladirect_email_order_events() to service_role;
grant execute on function public.juladirect_email_delivery_events() to service_role;
grant execute on function public.juladirect_email_order_status_events() to service_role;
grant execute on function public.juladirect_email_refund_events() to service_role;
grant execute on function public.juladirect_email_payout_events() to service_role;
grant execute on function public.juladirect_email_seller_application() to service_role;
grant execute on function public.juladirect_email_support_message() to service_role;
