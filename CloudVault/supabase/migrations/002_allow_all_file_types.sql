-- Apply this in Supabase SQL Editor for an EXISTING TAGO deployment.
-- Removes the MIME-type allowlist so users can upload any file format.
-- The existing 50 MiB per-file size limit remains in place.
update storage.buckets
set allowed_mime_types = null,
    file_size_limit = 52428800
where id = 'vault';