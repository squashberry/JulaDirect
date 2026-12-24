-- Private object storage for JulaDirect website hosting submissions.
-- No anon/authenticated storage.objects policies are added. Access is mediated by the hosting Edge Function.

insert into storage.buckets (id, name, public)
values ('website-hosting', 'website-hosting', false)
on conflict (id) do nothing;

insert into public.website_hosting_reserved_subdomains (name)
values
  ('admin'), ('www'), ('api'), ('shop'), ('mail'), ('ftp'),
  ('support'), ('help'), ('dashboard'), ('app'), ('cdn'), ('static'),
  ('assets'), ('status'), ('account'), ('accounts'), ('login'), ('signup'),
  ('register'), ('auth'), ('webhook'), ('storage'), ('files'), ('media'),
  ('img'), ('images'), ('docs'), ('blog'), ('terms'), ('privacy'),
  ('root'), ('security'), ('hosting'), ('seller'), ('supplier'), ('buyer'),
  ('checkout'), ('payment'), ('payments'), ('billing'), ('notifications'),
  ('contact'), ('about'), ('careers'), ('jobs'), ('legal'), ('api-v1')
on conflict (name) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'website-hosting' and name = 'website-hosting' and public = false
  ) then
    raise exception 'website-hosting bucket was not created as private';
  end if;
end
$$;