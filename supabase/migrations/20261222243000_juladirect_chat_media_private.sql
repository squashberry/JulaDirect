-- Chat attachments must not be publicly readable or directly uploadable.
-- Keep existing objects; private conversation-scoped delivery will replace this
-- temporary owner-only access before chat attachments are re-enabled.
BEGIN;

UPDATE storage.buckets
SET public = false
WHERE id = 'chat-media';

DROP POLICY IF EXISTS "chat media read" ON storage.objects;
DROP POLICY IF EXISTS "chat media read own" ON storage.objects;
CREATE POLICY "chat media read own"
ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'chat-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "chat media upload own folder" ON storage.objects;

COMMIT;
