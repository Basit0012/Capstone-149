-- MetriVerify Supabase Storage buckets.
--
-- Both buckets are PRIVATE and have no storage.objects policies for anon or
-- authenticated users. Only the Express API (service role) reads and writes
-- objects, and it hands short-lived signed URLs to authorised users:
--   * uploads:   createSignedUploadUrl() after checking the officer owns the draft
--   * downloads: createSignedUrl() after checking the caller can view the record
--
-- Object path conventions (enforced by mv_add_inspection_photo):
--   inspection-photos/<application_id>/<inspection_id>/<uuid>.<ext>
--   certificates/<certificate_number>.pdf

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('inspection-photos', 'inspection-photos', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp']),
  ('certificates', 'certificates', false, 5242880,
   array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
