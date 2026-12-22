-- Voice-first product descriptions.
-- A seller who cannot read or write comfortably records the description instead of typing it.
-- The reviewer listens inside the listing workbench, writes it down, and puts the text into the listing's description.
-- This migration only adds the read function the workbench needs: all voice notes of ONE product, in any status.

BEGIN;

CREATE OR REPLACE FUNCTION public.ops_product_voice_notes(p_product_id uuid)
RETURNS TABLE (id uuid, product_id uuid, language text, audio_path text, audio_seconds integer, typed_text text, status text,
               ai_draft text, transcript text, english_text text, reviewer_note text, created_at timestamptz, reviewed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_support_staff() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
  SELECT v.id, v.product_id, v.language, v.audio_path, v.audio_seconds, v.typed_text, v.status,
         v.ai_draft, v.transcript, v.english_text, v.reviewer_note, v.created_at, v.reviewed_at
    FROM public.product_voice_notes v
   WHERE v.product_id = p_product_id
   ORDER BY v.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.ops_product_voice_notes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ops_product_voice_notes(uuid) TO authenticated;

COMMIT;
