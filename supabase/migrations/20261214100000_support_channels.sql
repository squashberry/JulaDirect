-- Official JulaDirect support channels (builds on 20261214090000_customer_care_channel.sql).
-- One support conversation per user per channel. Channels open to everyone: care, international, payments, safety.
-- Role-gated: sellers (seller/supplier), restaurants (restaurant), workers (delivery_worker/marketplace_worker).

ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS support_channel text NOT NULL DEFAULT 'care';
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS conversations_support_channel_check;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_support_channel_check
  CHECK (support_channel IN ('care','international','payments','safety','sellers','restaurants','workers'));

DROP INDEX IF EXISTS public.conversations_one_support_per_user;
CREATE UNIQUE INDEX IF NOT EXISTS conversations_one_support_per_user_channel
  ON public.conversations (support_user_id, support_channel) WHERE kind = 'support';

CREATE OR REPLACE FUNCTION public.has_active_role(p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = auth.uid() AND ur.role_id = ANY (p_roles) AND COALESCE(ur.is_active, true));
$$;

-- Which channels the signed-in user may open, in display order.
CREATE OR REPLACE FUNCTION public.my_support_channels()
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE r text[] := ARRAY['care'];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.has_active_role(ARRAY['seller','supplier']) THEN r := r || ARRAY['sellers']; END IF;
  IF public.has_active_role(ARRAY['restaurant']) THEN r := r || ARRAY['restaurants']; END IF;
  IF public.has_active_role(ARRAY['delivery_worker','marketplace_worker']) THEN r := r || ARRAY['workers']; END IF;
  RETURN r || ARRAY['payments','international','safety'];
END;
$$;

DROP FUNCTION IF EXISTS public.start_support_conversation();
CREATE OR REPLACE FUNCTION public.start_support_conversation(p_channel text DEFAULT 'care')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_user uuid := auth.uid(); v_id uuid; v_ch text := lower(coalesce(nullif(trim(p_channel), ''), 'care'));
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT (v_ch = ANY (public.my_support_channels())) THEN RAISE EXCEPTION 'CHANNEL_NOT_AVAILABLE'; END IF;
  SELECT id INTO v_id FROM public.conversations WHERE kind = 'support' AND support_user_id = v_user AND support_channel = v_ch;
  IF v_id IS NULL THEN
    INSERT INTO public.conversations (kind, support_user_id, support_channel) VALUES ('support', v_user, v_ch)
      ON CONFLICT (support_user_id, support_channel) WHERE kind = 'support' DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN SELECT id INTO v_id FROM public.conversations WHERE kind = 'support' AND support_user_id = v_user AND support_channel = v_ch; END IF;
    INSERT INTO public.conversation_participants (conversation_id, user_id) VALUES (v_id, v_user) ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'kind', 'support', 'channel', v_ch);
END;
$$;

DROP FUNCTION IF EXISTS public.support_inbox();
CREATE OR REPLACE FUNCTION public.support_inbox()
RETURNS TABLE (conversation_id uuid, channel text, customer_id uuid, customer_name text, last_message text, last_message_at timestamptz, unread_from_customer integer, handled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
  SELECT c.id, c.support_channel, c.support_user_id,
         COALESCE(NULLIF(trim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')), ''), 'Customer'),
         (SELECT m.message_text FROM public.messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1),
         COALESCE((SELECT max(m.created_at) FROM public.messages m WHERE m.conversation_id = c.id), c.updated_at),
         (SELECT count(*)::int FROM public.messages m WHERE m.conversation_id = c.id AND m.sender_id = c.support_user_id AND NOT m.is_read),
         EXISTS (SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = c.id AND cp.user_id <> c.support_user_id)
  FROM public.conversations c
  LEFT JOIN public.profiles p ON p.id = c.support_user_id
  WHERE c.kind = 'support'
  ORDER BY 6 DESC
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION public.has_active_role(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_support_channels() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_support_conversation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_inbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_active_role(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_support_channels() TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_support_conversation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.support_inbox() TO authenticated;
