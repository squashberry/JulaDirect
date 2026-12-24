-- Correct the live-domain check to use character classes for literal dots.
-- This avoids SQL/regex backslash-escaping ambiguity.
alter table public.website_hosting_submissions
  drop constraint if exists website_hosting_submissions_live_domain_check;

alter table public.website_hosting_submissions
  add constraint website_hosting_submissions_live_domain_check
  check (live_domain is null or live_domain ~ '^[a-z0-9]+(-[a-z0-9]+)*[.]juladirect[.]com$');