-- PDF documents in the media library (spec §5.4, §5.6; LB-32, Einar's decisions D1–D3, 2026-12-12).
--
-- A tenant whose module has a rich-text field with the `documents` option may upload PDFs and link
-- to them from that text. The database knows nothing of modules (§4.1 rule 1): it allows the file
-- kind and its limits for everyone, and the CMS server refuses a PDF upload for a module without
-- documents, as the worker refuses a link to one in a field without the option.
--
--   1. cms.assets: `application/pdf` beside the three image types; 50 MB for a PDF, 20 MB for an
--      image as before; a PDF has no width or height, an image has both.
--   2. media-private: the bucket takes PDFs, and its own size limit rises to 50 MB, the largest of
--      the two (the Storage API enforces it on upload; the per-type limits are the CMS server's,
--      api.register_asset's insert into the checks above, and the worker's).
--
-- Additive: every existing row passes the new checks (images with width and height, at most
-- 20 MB), and nothing that deployed code reads changes shape for an image. api.register_asset is
-- unchanged: its p_width and p_height may now be null, for a PDF only.

-- 1. -----------------------------------------------------------------------------------------------
alter table cms.assets alter column width drop not null;
alter table cms.assets alter column height drop not null;

alter table cms.assets drop constraint assets_mime_check;
alter table cms.assets add constraint assets_mime_check
  check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf'));

alter table cms.assets drop constraint assets_bytes_check;
alter table cms.assets add constraint assets_bytes_check
  check (bytes > 0 and bytes <= case when mime = 'application/pdf' then 52428800 else 20971520 end);

alter table cms.assets add constraint assets_size_by_kind
  check (case when mime = 'application/pdf' then width is null and height is null
              else width is not null and height is not null end);

-- 2. -----------------------------------------------------------------------------------------------
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
where id = 'media-private';
