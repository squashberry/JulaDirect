-- Pin SECURITY DEFINER RPCs to an empty search_path.
-- These functions schema-qualify all application objects; built-ins remain
-- available through pg_catalog. This prevents attacker-controlled objects in
-- public (or another writable schema) from shadowing names at execution time.
BEGIN;

ALTER FUNCTION public.admin_save_site_banner(uuid, jsonb) SET search_path = '';
ALTER FUNCTION public.admin_set_site_banner_active(uuid, boolean) SET search_path = '';
ALTER FUNCTION public.admin_delete_site_banner(uuid) SET search_path = '';

ALTER FUNCTION public.admin_save_site_popup(uuid, jsonb) SET search_path = '';
ALTER FUNCTION public.admin_set_site_popup_active(uuid, boolean) SET search_path = '';
ALTER FUNCTION public.admin_delete_site_popup(uuid) SET search_path = '';

COMMIT;
