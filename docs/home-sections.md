# Homepage sections

The homepage renders every section in `js/jd-home-registry.js`. Nothing in the database is required:
with no rows, the defaults in the registry apply (all `auto` sections on, all `adminOnly` sections off).

## Optional table `home_sections`

| column | type | meaning |
|---|---|---|
| id | text primary key | a registry id (`flash`, `recommended`, `topsellers`, `sponsored`, `essentials`, `holiday`, `faves`, `hot`, `second`, `stores`, `brands`, `phones`, ...). An unknown id with `product_ids` becomes a new curated rail |
| enabled | boolean | switch the section on or off |
| sort | integer | display order (registry defaults are 10, 20, 30 ...) |
| title, subtitle, link | text | override the heading, sub-heading and "See all" link |
| mode | text | `auto` ignores `product_ids`; anything else uses them when present |
| product_ids | uuid[] | curated products, shown in this order |
| items | jsonb | tiles `[{label,cat|q|href,image,icon,tone}]`, brands `[{label,href,image}]`, stores `[{name,image,banner,href,tagline}]` |
| starts_at, ends_at | timestamptz | schedule window; `flash` shows a countdown to `ends_at` |
| updated_at | timestamptz | |

Read access for everyone (anon + authenticated); write access for admins only (`is_juladirect_admin()`).
`admin/home-sections.html` reads and upserts this table.

```sql
create table public.home_sections (
  id text primary key, enabled boolean not null default true, sort int, title text, subtitle text, link text,
  mode text default 'auto', product_ids uuid[], items jsonb, starts_at timestamptz, ends_at timestamptz,
  updated_at timestamptz not null default now());
alter table public.home_sections enable row level security;
create policy home_sections_read on public.home_sections for select using (true);
create policy home_sections_admin on public.home_sections for all to authenticated
  using (public.is_juladirect_admin()) with check (public.is_juladirect_admin());
```
