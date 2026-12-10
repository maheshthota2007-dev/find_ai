-- FindIt AI: Rerunnable Private Storage Buckets & Policies

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('lost-item-images', 'lost-item-images', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('found-item-images', 'found-item-images', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('profile-images', 'profile-images', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage Object Policies: Users can upload/delete only within their own UID folder (<uid>/...)
DROP POLICY IF EXISTS "storage_upload_own_folder" ON storage.objects;
CREATE POLICY "storage_upload_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('lost-item-images', 'found-item-images', 'profile-images')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "storage_read_own_or_admin" ON storage.objects;
CREATE POLICY "storage_read_own_or_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('lost-item-images', 'found-item-images', 'profile-images')
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.item_images img
        JOIN public.ai_matches m
          ON (img.lost_item_id = m.lost_item_id OR img.found_item_id = m.found_item_id)
        JOIN public.lost_items l ON l.id = m.lost_item_id
        JOIN public.found_items f ON f.id = m.found_item_id
        WHERE img.storage_bucket = storage.objects.bucket_id
          AND img.storage_path = storage.objects.name
          AND (l.user_id = auth.uid() OR f.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "storage_delete_own_or_admin" ON storage.objects;
CREATE POLICY "storage_delete_own_or_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('lost-item-images', 'found-item-images', 'profile-images')
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );
