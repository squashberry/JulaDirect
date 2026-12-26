ALTER TABLE public.juladirect_finance_settings ADD COLUMN IF NOT EXISTS regular_commission_rate numeric(5,2);
UPDATE public.juladirect_finance_settings SET regular_commission_rate=commission_rate WHERE id=1 AND regular_commission_rate IS NULL;
CREATE OR REPLACE FUNCTION public.juladirect_sync_free_seller_promotion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.key='platform' AND NEW.value ? 'free_seller_promotion' THEN
  UPDATE public.juladirect_finance_settings SET commission_rate=CASE WHEN NEW.value->>'free_seller_promotion'='true' THEN 0 ELSE COALESCE(regular_commission_rate,5) END, updated_at=now() WHERE id=1;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.juladirect_sync_free_seller_promotion() FROM PUBLIC;
DROP TRIGGER IF EXISTS juladirect_free_seller_promotion ON public.admin_settings;
CREATE TRIGGER juladirect_free_seller_promotion AFTER INSERT OR UPDATE OF value ON public.admin_settings FOR EACH ROW EXECUTE FUNCTION public.juladirect_sync_free_seller_promotion();
DO $do$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef(oid) INTO d FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='juladirect_core_cod_checkout_eligibility';
 IF d IS NULL OR position('v_required>0' in d)=0 THEN RAISE EXCEPTION 'Unexpected COD eligibility function'; END IF;
 d:=replace(d,'v_required>0','v_required>=0');
 d:=replace(d,'WHEN v_required<=0 THEN','WHEN p_merchandise_amount<=0 THEN');
 d:=replace(d,'AND v_required>=0','AND p_merchandise_amount>0 AND v_required>=0');
 EXECUTE d;
END $do$;
UPDATE public.admin_settings SET value=value || '{"free_seller_promotion":true}'::jsonb,updated_at=now() WHERE key='platform';