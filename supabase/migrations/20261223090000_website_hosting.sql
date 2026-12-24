-- Website hosting submissions for SquashberryPro sites hosted by JulaDirect.
-- Kept apart from juladirect_store_sites (store checkout) and from business_websites (legacy builder). Nothing here touches them.
-- No anonymous access to anything in this file. Rows are written only by the edge function (service role); sellers get read-only access to their own rows.

create table if not exists public.website_hosting_submissions (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,      -- JulaDirect seller (derived server-side, never client-supplied)
  pro_site_id text not null,                                                 -- SquashberryPro project id (reference only; the original is never deleted)
  site_name text not null check (char_length(site_name) between 2 and 120),
  requested_subdomain text not null check (requested_subdomain ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(requested_subdomain) between 3 and 40),
  description text check (char_length(description) <= 400),
  status text not null default 'draft' check (status in ('draft','submitted','under_review','changes_requested','approved','published','rejected','suspended','withdrawn')),
  version int not null default 1,
  setup_confirmed boolean not null default false,
  can_resubmit boolean not null default true,
  review_message text,
  removal_requested boolean not null default false,
  terms_version text, terms_accepted_at timestamptz,
  submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid references auth.users(id),
  live_domain text check (live_domain ~ '^[a-z0-9]+(-[a-z0-9]+)*[.]juladirect[.]com
  published_version int, published_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (seller_id, pro_site_id)
);
comment on table public.website_hosting_submissions is 'A seller''s request for JulaDirect to host one SquashberryPro website. One row per seller and site; versions live in website_hosting_versions.';
-- one active claim per subdomain across all sellers (withdrawn / rejected rows release the name)
create unique index if not exists website_hosting_subdomain_claim on public.website_hosting_submissions (requested_subdomain) where status not in ('withdrawn','rejected');
create unique index if not exists website_hosting_live_domain on public.website_hosting_submissions (live_domain) where live_domain is not null;

create table if not exists public.website_hosting_versions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.website_hosting_submissions(id) on delete cascade,
  version int not null,
  document_path text not null,            -- PRIVATE storage object (site document JSON)
  document_sha256 text, document_bytes bigint,
  media jsonb not null default '[]',      -- [{ref,name,type,bytes,path,sha256}] PRIVATE objects
  page_count int, created_at timestamptz not null default now(),
  unique (submission_id, version)
);
comment on table public.website_hosting_versions is 'Immutable snapshot (document + asset manifest) of each submitted version. Objects live in a private bucket, never a public one.';

create table if not exists public.website_hosting_events (
  id bigint generated always as identity primary key,
  submission_id uuid not null references public.website_hosting_submissions(id) on delete cascade,
  actor_id uuid references auth.users(id), actor_role text not null check (actor_role in ('seller','admin','system')),
  action text not null, message text, created_at timestamptz not null default now()
);
comment on table public.website_hosting_events is 'Submission and moderation history shown to the seller and to administrators.';

create table if not exists public.website_hosting_reserved_subdomains (name text primary key);
comment on table public.website_hosting_reserved_subdomains is 'Addresses sellers can never request (www, admin, api, shop ...).';

alter table public.website_hosting_submissions enable row level security;
alter table public.website_hosting_versions enable row level security;
alter table public.website_hosting_events enable row level security;
alter table public.website_hosting_reserved_subdomains enable row level security;

-- Sellers read ONLY their own rows. All writes go through the edge function with the service role, which enforces status transitions.
create policy hosting_submissions_owner_read on public.website_hosting_submissions for select to authenticated using (seller_id = auth.uid());
create policy hosting_events_owner_read on public.website_hosting_events for select to authenticated using (exists (select 1 from public.website_hosting_submissions s where s.id = submission_id and s.seller_id = auth.uid()));
-- Remove inherited/default client grants. Sellers receive only SELECT on their own submission and event rows.
revoke all on public.website_hosting_submissions, public.website_hosting_versions, public.website_hosting_events, public.website_hosting_reserved_subdomains from PUBLIC, anon, authenticated;
grant select on public.website_hosting_submissions, public.website_hosting_events to authenticated;

-- Storage: create a PRIVATE bucket `website-hosting` (public = false) with NO anon or authenticated policies. Uploads use signed upload URLs issued by the function.
),
  published_version int, published_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (seller_id, pro_site_id)
);
comment on table public.website_hosting_submissions is 'A seller''s request for JulaDirect to host one SquashberryPro website. One row per seller and site; versions live in website_hosting_versions.';
-- one active claim per subdomain across all sellers (withdrawn / rejected rows release the name)
create unique index if not exists website_hosting_subdomain_claim on public.website_hosting_submissions (requested_subdomain) where status not in ('withdrawn','rejected');
create unique index if not exists website_hosting_live_domain on public.website_hosting_submissions (live_domain) where live_domain is not null;

create table if not exists public.website_hosting_versions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.website_hosting_submissions(id) on delete cascade,
  version int not null,
  document_path text not null,            -- PRIVATE storage object (site document JSON)
  document_sha256 text, document_bytes bigint,
  media jsonb not null default '[]',      -- [{ref,name,type,bytes,path,sha256}] PRIVATE objects
  page_count int, created_at timestamptz not null default now(),
  unique (submission_id, version)
);
comment on table public.website_hosting_versions is 'Immutable snapshot (document + asset manifest) of each submitted version. Objects live in a private bucket, never a public one.';

create table if not exists public.website_hosting_events (
  id bigint generated always as identity primary key,
  submission_id uuid not null references public.website_hosting_submissions(id) on delete cascade,
  actor_id uuid references auth.users(id), actor_role text not null check (actor_role in ('seller','admin','system')),
  action text not null, message text, created_at timestamptz not null default now()
);
comment on table public.website_hosting_events is 'Submission and moderation history shown to the seller and to administrators.';

create table if not exists public.website_hosting_reserved_subdomains (name text primary key);
comment on table public.website_hosting_reserved_subdomains is 'Addresses sellers can never request (www, admin, api, shop ...).';

alter table public.website_hosting_submissions enable row level security;
alter table public.website_hosting_versions enable row level security;
alter table public.website_hosting_events enable row level security;
alter table public.website_hosting_reserved_subdomains enable row level security;

-- Sellers read ONLY their own rows. All writes go through the edge function with the service role, which enforces status transitions.
create policy hosting_submissions_owner_read on public.website_hosting_submissions for select to authenticated using (seller_id = auth.uid());
create policy hosting_events_owner_read on public.website_hosting_events for select to authenticated using (exists (select 1 from public.website_hosting_submissions s where s.id = submission_id and s.seller_id = auth.uid()));
-- Remove inherited/default client grants. Sellers receive only SELECT on their own submission and event rows.
revoke all on public.website_hosting_submissions, public.website_hosting_versions, public.website_hosting_events, public.website_hosting_reserved_subdomains from PUBLIC, anon, authenticated;
grant select on public.website_hosting_submissions, public.website_hosting_events to authenticated;

-- Storage: create a PRIVATE bucket `website-hosting` (public = false) with NO anon or authenticated policies. Uploads use signed upload URLs issued by the function.
