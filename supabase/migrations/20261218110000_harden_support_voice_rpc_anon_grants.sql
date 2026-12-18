BEGIN;

-- Supabase project defaults may grant EXECUTE to anon directly; revoking PUBLIC alone
-- does not remove a direct anon ACL entry. Keep these staff/seller RPCs authenticated-only.
REVOKE ALL ON FUNCTION public.is_support_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_active_role(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_support_channels() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_support_conversation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_join(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_inbox() FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.seller_submit_voice_note(uuid, text, text, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_delete_voice_note(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.voice_notes_queue(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.voice_note_review(uuid, text, text, text, text, text) FROM PUBLIC, anon;

-- public_product_voice_notes(uuid) is intentionally public read-only and is unchanged.
COMMIT;
