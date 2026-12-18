-- Local-language voice descriptions for products (Wolof, Mandinka, Fula).
-- A seller records or uploads a spoken description; a JulaDirect reviewer transcribes it
-- (manually, or starting from an AI draft) and the verified transcript is shown on the product page.
-- Requires 20261214090000_customer_care_channel.sql (is_support_staff).

CREATE TABLE IF NOT EXISTS public.product_voice_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  language text NOT NULL CHECK (language IN ('wolof','mandinka','fula')),
  audio_path text,
  audio_seconds integer CHECK (audio_seconds IS NULL OR audio_seconds BETWEEN 1 AND 300),
  typed_text text CHECK (typed_text IS NULL OR char_length(typed_text) <= 3000),
  method text NOT NULL DEFAULT 'ai' CHECK (method IN ('ai','manual')),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','in_review','transcribed','needs_rerecord')),
  ai_draft text,
  transcript text,
  english_text text,
  reviewer_note text,
  reviewer_id uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, language),
  CHECK (audio_path IS NOT NULL OR typed_text IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS product_voice_notes_status_idx ON public.product_voice_notes (status, created_at);
CREATE INDEX IF NOT EXISTS product_voice_notes_seller_idx ON public.product_voice_notes (seller_id);

ALTER TABLE public.product_voice_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "voice notes seller read" ON public.product_voice_notes;
CREATE POLICY "voice notes seller read" ON public.product_voice_notes FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.is_support_staff());
-- No direct INSERT/UPDATE/DELETE policies: all writes go through the functions below.

-- Private audio bucket. Sellers write only inside their own folder; staff and the owner can read.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('voice-notes', 'voice-notes', false, 10485760, ARRAY['audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-m4a','audio/x-wav','video/webm'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760;
DROP POLICY IF EXISTS "voice notes upload own" ON storage.objects;
CREATE POLICY "voice notes upload own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'voice-notes' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "voice notes read own or staff" ON storage.objects;
CREATE POLICY "voice notes read own or staff" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'voice-notes' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_support_staff()));
DROP POLICY IF EXISTS "voice notes delete own" ON storage.objects;
CREATE POLICY "voice notes delete own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'voice-notes' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Seller: submit (or resubmit) a voice note for one of their products.
CREATE OR REPLACE FUNCTION public.seller_submit_voice_note(
  p_product_id uuid, p_language text, p_audio_path text, p_seconds integer, p_typed_text text, p_method text DEFAULT 'ai')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_id uuid; v_lang text := lower(coalesce(p_language, '')); v_method text := CASE WHEN p_method = 'manual' THEN 'manual' ELSE 'ai' END;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF v_lang NOT IN ('wolof','mandinka','fula') THEN RAISE EXCEPTION 'UNSUPPORTED_LANGUAGE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND seller_id = auth.uid()) THEN RAISE EXCEPTION 'NOT_YOUR_PRODUCT'; END IF;
  IF p_audio_path IS NOT NULL AND split_part(p_audio_path, '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'BAD_AUDIO_PATH'; END IF;
  IF p_audio_path IS NULL AND coalesce(trim(p_typed_text), '') = '' THEN RAISE EXCEPTION 'NOTHING_TO_SUBMIT'; END IF;
  INSERT INTO public.product_voice_notes (product_id, seller_id, language, audio_path, audio_seconds, typed_text, method)
  VALUES (p_product_id, auth.uid(), v_lang, p_audio_path, p_seconds, nullif(trim(p_typed_text), ''), v_method)
  ON CONFLICT (product_id, language) DO UPDATE SET
    audio_path = coalesce(EXCLUDED.audio_path, product_voice_notes.audio_path),
    audio_seconds = coalesce(EXCLUDED.audio_seconds, product_voice_notes.audio_seconds),
    typed_text = EXCLUDED.typed_text, method = EXCLUDED.method,
    status = 'submitted', transcript = NULL, english_text = NULL, ai_draft = NULL, reviewer_note = NULL,
    reviewer_id = NULL, reviewed_at = NULL, updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.seller_delete_voice_note(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  DELETE FROM public.product_voice_notes WHERE id = p_id AND seller_id = auth.uid();
END;
$$;

-- Staff: queue of voice notes with product and seller context.
CREATE OR REPLACE FUNCTION public.voice_notes_queue(p_status text DEFAULT 'open')
RETURNS TABLE (id uuid, product_id uuid, product_title text, seller_id uuid, seller_name text, language text, audio_path text, audio_seconds integer,
               typed_text text, method text, status text, ai_draft text, transcript text, english_text text, reviewer_note text, created_at timestamptz, reviewed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
  SELECT v.id, v.product_id, pr.title, v.seller_id,
         COALESCE(NULLIF(trim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')), ''), 'Seller'),
         v.language, v.audio_path, v.audio_seconds, v.typed_text, v.method, v.status, v.ai_draft, v.transcript, v.english_text, v.reviewer_note, v.created_at, v.reviewed_at
  FROM public.product_voice_notes v
  JOIN public.products pr ON pr.id = v.product_id
  LEFT JOIN public.profiles p ON p.id = v.seller_id
  WHERE (p_status = 'all') OR (p_status = 'open' AND v.status IN ('submitted','in_review')) OR v.status = p_status
  ORDER BY v.created_at ASC
  LIMIT 300;
END;
$$;

-- Staff: save a transcript / draft / decision.
CREATE OR REPLACE FUNCTION public.voice_note_review(
  p_id uuid, p_status text, p_transcript text DEFAULT NULL, p_english text DEFAULT NULL, p_ai_draft text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_status NOT IN ('in_review','transcribed','needs_rerecord') THEN RAISE EXCEPTION 'BAD_STATUS'; END IF;
  IF p_status = 'transcribed' AND coalesce(trim(p_transcript), '') = '' THEN RAISE EXCEPTION 'TRANSCRIPT_REQUIRED'; END IF;
  IF p_status = 'needs_rerecord' AND coalesce(trim(p_note), '') = '' THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
  UPDATE public.product_voice_notes SET
    status = p_status,
    transcript = CASE WHEN p_transcript IS NOT NULL THEN nullif(trim(p_transcript), '') ELSE transcript END,
    english_text = CASE WHEN p_english IS NOT NULL THEN nullif(trim(p_english), '') ELSE english_text END,
    ai_draft = coalesce(p_ai_draft, ai_draft),
    reviewer_note = CASE WHEN p_status = 'needs_rerecord' THEN trim(p_note) ELSE NULL END,
    reviewer_id = auth.uid(), reviewed_at = now(), updated_at = now()
  WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
END;
$$;

-- Public: verified transcripts for an approved product (shown on the product page).
CREATE OR REPLACE FUNCTION public.public_product_voice_notes(p_product_id uuid)
RETURNS TABLE (language text, transcript text, english_text text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT v.language, v.transcript, v.english_text
  FROM public.product_voice_notes v JOIN public.products p ON p.id = v.product_id
  WHERE v.product_id = p_product_id AND v.status = 'transcribed' AND p.status = 'approved' AND v.transcript IS NOT NULL
  ORDER BY v.language;
$$;

REVOKE ALL ON FUNCTION public.seller_submit_voice_note(uuid, text, text, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_delete_voice_note(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.voice_notes_queue(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.voice_note_review(uuid, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.public_product_voice_notes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_submit_voice_note(uuid, text, text, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_delete_voice_note(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.voice_notes_queue(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.voice_note_review(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.public_product_voice_notes(uuid) TO anon, authenticated;
