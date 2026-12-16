-- Operations: listing workbench (staff edits to a pending listing, with history) and the orders desk search.
--
-- 1. product_listing_edits: every staff change to a listing is recorded (before/after, who, AI-assisted or not).
-- 2. guard_product_write is patched IN PLACE (whatever its current body is) so a marketplace worker may change
--    ONLY title, description, attributes, category, subcategory and condition of a listing that is still pending review,
--    and only through ops_edit_listing(). Everything else about the guard is untouched.
-- 3. ops_edit_listing(): validated, claim-checked, logged, notifies the seller.
-- 4. ops_find_order(): read-only order lookup for staff (order number, phone, email).

CREATE TABLE IF NOT EXISTS public.product_listing_edits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  editor_id uuid NOT NULL,
  fields text[] NOT NULL,
  before jsonb NOT NULL,
  after jsonb NOT NULL,
  ai_assisted boolean NOT NULL DEFAULT false,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_listing_edits_product_idx ON public.product_listing_edits(product_id, created_at DESC);
ALTER TABLE public.product_listing_edits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_listing_edits_staff_read ON public.product_listing_edits;
CREATE POLICY product_listing_edits_staff_read ON public.product_listing_edits FOR SELECT TO authenticated USING (public.jd_is_ops());
REVOKE ALL ON public.product_listing_edits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_listing_edits TO authenticated;

-- Patch the guard once. The injected clause sits right after the admin bypass.
DO $patch$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('public.guard_product_write()'::regprocedure) INTO def;
  IF def LIKE '%app.ops_listing_edit%' THEN RETURN; END IF;
  def := replace(def, 'IF v_admin THEN RETURN NEW; END IF;',
    'IF v_admin THEN RETURN NEW; END IF;' || E'\n  ' ||
    'IF TG_OP=''UPDATE'' AND v_moderator AND current_setting(''app.ops_listing_edit'',true)=''on'' AND OLD.status=''pending_review'' ' ||
    'AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.rejection_reason IS NOT DISTINCT FROM OLD.rejection_reason ' ||
    'AND NEW.seller_id IS NOT DISTINCT FROM OLD.seller_id AND NEW.price IS NOT DISTINCT FROM OLD.price AND NEW.currency IS NOT DISTINCT FROM OLD.currency ' ||
    'AND NEW.stock IS NOT DISTINCT FROM OLD.stock AND NEW.location IS NOT DISTINCT FROM OLD.location AND NEW.main_image IS NOT DISTINCT FROM OLD.main_image ' ||
    'AND NEW.is_featured IS NOT DISTINCT FROM OLD.is_featured AND NEW.views_count IS NOT DISTINCT FROM OLD.views_count ' ||
    'AND NEW.sales_count IS NOT DISTINCT FROM OLD.sales_count AND NEW.verification_status IS NOT DISTINCT FROM OLD.verification_status ' ||
    'AND NEW.supplier_id IS NOT DISTINCT FROM OLD.supplier_id AND NEW.wholesale_price IS NOT DISTINCT FROM OLD.wholesale_price ' ||
    'AND NEW.listing_type IS NOT DISTINCT FROM OLD.listing_type AND NEW.fulfillment_type IS NOT DISTINCT FROM OLD.fulfillment_type THEN RETURN NEW; END IF;');
  IF def NOT LIKE '%app.ops_listing_edit%' THEN
    RAISE EXCEPTION 'guard_product_write has an unexpected shape (no "IF v_admin THEN RETURN NEW; END IF;" line). Add the ops_listing_edit clause by hand.';
  END IF;
  EXECUTE def;
END
$patch$;

CREATE OR REPLACE FUNCTION public.ops_edit_listing(p_product_id uuid, p_changes jsonb, p_ai_assisted boolean DEFAULT false, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  v_user uuid := auth.uid(); p public.products%ROWTYPE; c public.ops_item_claims%ROWTYPE;
  v_title text; v_desc text; v_cond text; v_cat text; v_sub uuid; v_attr jsonb;
  v_before jsonb; v_after jsonb; v_fields text[] := ARRAY[]::text[];
BEGIN
  IF NOT public.jd_is_ops() THEN RAISE EXCEPTION 'Operations access required'; END IF;
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' THEN RAISE EXCEPTION 'Nothing to change'; END IF;
  SELECT * INTO p FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF p.status <> 'pending_review' THEN RAISE EXCEPTION 'Only listings waiting for review can be edited'; END IF;
  SELECT * INTO c FROM public.ops_item_claims WHERE subject_type = 'product' AND subject_id = p.id;
  IF NOT FOUND OR c.worker_id <> v_user OR c.expires_at <= now() THEN RAISE EXCEPTION 'Open the listing in your inbox first so you hold it'; END IF;

  IF p_changes ? 'title' THEN
    v_title := btrim(p_changes->>'title');
    IF char_length(v_title) < 3 OR char_length(v_title) > 120 THEN RAISE EXCEPTION 'Title must be 3 to 120 characters'; END IF;
  END IF;
  IF p_changes ? 'description' THEN
    v_desc := btrim(p_changes->>'description');
    IF char_length(v_desc) > 4000 THEN RAISE EXCEPTION 'Description is too long (4000 characters)'; END IF;
  END IF;
  IF p_changes ? 'condition' THEN
    v_cond := p_changes->>'condition';
    IF v_cond NOT IN ('New','Like New','Refurbished','Used - Good','Used - Fair') THEN RAISE EXCEPTION 'Unknown condition'; END IF;
  END IF;
  IF p_changes ? 'category_id' THEN
    v_cat := p_changes->>'category_id';
    IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = v_cat) THEN RAISE EXCEPTION 'Unknown category'; END IF;
  END IF;
  IF p_changes ? 'subcategory_id' THEN
    v_sub := NULLIF(p_changes->>'subcategory_id','')::uuid;
    IF v_sub IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.subcategories WHERE id = v_sub) THEN RAISE EXCEPTION 'Unknown subcategory'; END IF;
  END IF;
  IF p_changes ? 'attributes' THEN
    v_attr := p_changes->'attributes';
    IF jsonb_typeof(v_attr) <> 'object' OR pg_column_size(v_attr) > 8000 THEN RAISE EXCEPTION 'Attributes must be a small object'; END IF;
  END IF;

  v_before := jsonb_build_object('title',p.title,'description',p.description,'condition',p.condition,'category_id',p.category_id,'subcategory_id',p.subcategory_id,'attributes',p.attributes);

  PERFORM set_config('app.ops_listing_edit', 'on', true);
  UPDATE public.products SET
    title = COALESCE(v_title, title), description = CASE WHEN p_changes ? 'description' THEN v_desc ELSE description END,
    condition = COALESCE(v_cond, condition), category_id = COALESCE(v_cat, category_id),
    subcategory_id = CASE WHEN p_changes ? 'subcategory_id' THEN v_sub ELSE subcategory_id END,
    attributes = CASE WHEN p_changes ? 'attributes' THEN v_attr ELSE attributes END,
    updated_at = now()
  WHERE id = p.id;
  PERFORM set_config('app.ops_listing_edit', 'off', true);

  SELECT jsonb_build_object('title',title,'description',description,'condition',condition,'category_id',category_id,'subcategory_id',subcategory_id,'attributes',attributes)
    INTO v_after FROM public.products WHERE id = p.id;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_fields FROM jsonb_object_keys(v_after) k WHERE v_after->k IS DISTINCT FROM v_before->k;
  IF array_length(v_fields,1) IS NULL THEN RETURN jsonb_build_object('success', true, 'changed', false); END IF;

  INSERT INTO public.product_listing_edits(product_id, editor_id, fields, before, after, ai_assisted, note)
  VALUES (p.id, v_user, v_fields, v_before, v_after, COALESCE(p_ai_assisted,false), NULLIF(btrim(p_note),''));
  INSERT INTO public.notifications(user_id, type, title, message, data)
  VALUES (p.seller_id, 'system', 'We polished your listing', 'Our team improved the wording of "' || left(COALESCE(v_title, p.title), 60) || '" before review. You can see it in your products.',
          jsonb_build_object('product_id', p.id));
  RETURN jsonb_build_object('success', true, 'changed', true, 'fields', to_jsonb(v_fields));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.ops_listing_edit_history(p_product_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF NOT public.jd_is_ops() THEN RAISE EXCEPTION 'Operations access required'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'fields',e.fields,'before',e.before,'after',e.after,'ai_assisted',e.ai_assisted,'note',e.note,'created_at',e.created_at,
           'editor',(SELECT NULLIF(trim(pr.first_name||' '||pr.last_name),'') FROM public.profiles pr WHERE pr.id=e.editor_id)) ORDER BY e.created_at DESC)
         FROM public.product_listing_edits e WHERE e.product_id = p_product_id), '[]'::jsonb);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.ops_find_order(p_q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE v_q text := btrim(COALESCE(p_q,''));
BEGIN
  IF NOT public.jd_is_ops() THEN RAISE EXCEPTION 'Operations access required'; END IF;
  IF char_length(v_q) < 3 THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((SELECT jsonb_agg(r ORDER BY (r->>'created_at') DESC) FROM (
    SELECT jsonb_build_object('id',o.id,'order_number',o.order_number,'order_status',o.order_status,'payment_status',o.payment_status,'payment_method',o.payment_method,
      'total',o.total_amount,'created_at',o.created_at,'customer',NULLIF(trim(pr.first_name||' '||pr.last_name),''),'customer_phone',o.delivery_phone,
      'delivery_status',dr.status,'delivery_area',dr.delivery_area,'pickup',dr.pickup_location,'destination',dr.delivery_destination,
      'courier',NULLIF(trim(cp.first_name||' '||cp.last_name),''),'courier_phone',dp.phone,'minutes_in_status',
        CASE WHEN dr.id IS NULL THEN NULL ELSE round(extract(epoch FROM now()-COALESCE(dr.out_for_delivery_at,dr.picked_up_at,dr.assigned_at,dr.created_at))/60.0) END) AS r
    FROM public.orders o
    LEFT JOIN public.profiles pr ON pr.id = o.buyer_id
    LEFT JOIN LATERAL (SELECT * FROM public.delivery_requests x WHERE x.order_id = o.id ORDER BY x.created_at DESC LIMIT 1) dr ON true
    LEFT JOIN public.profiles cp ON cp.id = dr.assigned_worker_id
    LEFT JOIN public.delivery_profiles dp ON dp.user_id = dr.assigned_worker_id
    WHERE o.order_number ILIKE '%' || replace(replace(v_q,'%','\%'),'_','\_') || '%'
       OR o.delivery_phone ILIKE '%' || replace(replace(v_q,'%','\%'),'_','\_') || '%'
       OR pr.email ILIKE v_q
    ORDER BY o.created_at DESC LIMIT 20) s), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.ops_edit_listing(uuid, jsonb, boolean, text), public.ops_listing_edit_history(uuid), public.ops_find_order(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ops_edit_listing(uuid, jsonb, boolean, text), public.ops_listing_edit_history(uuid), public.ops_find_order(text) TO authenticated;

-- Fields the workbench needs that ops_get_item does not return.
CREATE OR REPLACE FUNCTION public.ops_listing_extra(p_product_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF NOT public.jd_is_ops() THEN RAISE EXCEPTION 'Operations access required'; END IF;
  RETURN (SELECT jsonb_build_object('attributes',COALESCE(p.attributes,'{}'::jsonb),'category_id',p.category_id,'subcategory_id',p.subcategory_id,'status',p.status)
          FROM public.products p WHERE p.id = p_product_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.ops_listing_extra(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ops_listing_extra(uuid) TO authenticated;
