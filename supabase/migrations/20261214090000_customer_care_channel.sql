-- Customer care channel: every customer can open one support conversation with the JulaDirect team.
-- A support conversation has no product and no order; staff (admin / marketplace worker) join it to reply.
-- Existing chat tables, realtime and RLS are reused unchanged.

ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'direct';
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS support_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS conversations_kind_check;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_kind_check CHECK (kind IN ('direct','support'));
CREATE UNIQUE INDEX IF NOT EXISTS conversations_one_support_per_user ON public.conversations (support_user_id) WHERE kind = 'support';

CREATE OR REPLACE FUNCTION public.is_support_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = auth.uid() AND ur.role_id IN ('admin','marketplace_worker') AND COALESCE(ur.is_active, true)
  );
$$;

-- Customer: open (or reopen) my one support conversation.
CREATE OR REPLACE FUNCTION public.start_support_conversation()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_user uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT id INTO v_id FROM public.conversations WHERE kind = 'support' AND support_user_id = v_user;
  IF v_id IS NULL THEN
    INSERT INTO public.conversations (kind, support_user_id) VALUES ('support', v_user)
      ON CONFLICT (support_user_id) WHERE kind = 'support' DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN SELECT id INTO v_id FROM public.conversations WHERE kind = 'support' AND support_user_id = v_user; END IF;
    INSERT INTO public.conversation_participants (conversation_id, user_id) VALUES (v_id, v_user) ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'kind', 'support');
END;
$$;

-- Staff: join a customer's support conversation so they can read and reply through the normal chat.
CREATE OR REPLACE FUNCTION public.support_join(p_conversation_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id = p_conversation_id AND kind = 'support') THEN RAISE EXCEPTION 'NOT_A_SUPPORT_CONVERSATION'; END IF;
  INSERT INTO public.conversation_participants (conversation_id, user_id) VALUES (p_conversation_id, auth.uid()) ON CONFLICT DO NOTHING;
END;
$$;

-- Staff: inbox of support conversations, newest activity first.
CREATE OR REPLACE FUNCTION public.support_inbox()
RETURNS TABLE (conversation_id uuid, customer_id uuid, customer_name text, last_message text, last_message_at timestamptz, unread_from_customer integer, handled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
  SELECT c.id, c.support_user_id,
         COALESCE(NULLIF(trim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')), ''), 'Customer'),
         (SELECT m.message_text FROM public.messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1),
         COALESCE((SELECT max(m.created_at) FROM public.messages m WHERE m.conversation_id = c.id), c.updated_at),
         (SELECT count(*)::int FROM public.messages m WHERE m.conversation_id = c.id AND m.sender_id = c.support_user_id AND NOT m.is_read),
         EXISTS (SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = c.id AND cp.user_id <> c.support_user_id)
  FROM public.conversations c
  LEFT JOIN public.profiles p ON p.id = c.support_user_id
  WHERE c.kind = 'support'
  ORDER BY 5 DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.start_support_conversation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_join(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_inbox() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_support_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_support_conversation() TO authenticated;
GRANT EXECUTE ON FUNCTION public.support_join(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.support_inbox() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_support_staff() TO authenticated;
