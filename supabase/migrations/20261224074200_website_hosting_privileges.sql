-- Remove inherited/default client grants from hosting internals.
-- Seller-facing rows are exposed only through the two owner-read RLS policies.
revoke all on public.website_hosting_submissions,
             public.website_hosting_versions,
             public.website_hosting_events,
             public.website_hosting_reserved_subdomains
from PUBLIC, anon, authenticated;

grant select on public.website_hosting_submissions,
                public.website_hosting_events
to authenticated;