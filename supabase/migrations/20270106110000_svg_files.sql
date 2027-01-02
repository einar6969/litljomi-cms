-- SVG files in the media library (decision 122.7; architecture §5.6; docs/plans/svg-files.md).
--
-- A tenant whose module has an image field with the `svg` option may upload SVG files, as a strict subset
-- that the CMS's own reader takes (apps/cms/src/lib/svg.ts). The database knows nothing of modules (§4.1
-- rule 1) and reads no file: it allows the kind and its limits for everyone. The CMS server refuses an SVG
-- upload for a module without such a field, and the worker reads every SVG again before it is published.
--
--   1. cms.assets: `image/svg+xml` beside the other types; 1 MB for an SVG, the others as before. It is an
--      image, so it has a width and a height (assets_size_by_kind, unchanged). Its stored name ends in
--      `.svg`, which is what the CMS knows one by where it holds only a path, and it has neither a thumbnail,
--      since no library may decode one, nor a focal point.
--   2. media-private: the bucket takes SVGs. Its policies are as they were: members read and add in their
--      own tenant's folder, and change or delete nothing.
--
-- **Not changed, on purpose:** media-inbox and cms.photo_request_places keep their three types, so nobody
-- without an account can send an SVG (decision 120). media-public and delivery name no types, and only the
-- worker writes there. The `api` views and functions tell an image by `image/%`, which an SVG is: it is
-- listed, searched and given an alt text as one.
--
-- Deploy order: this migration first, then the code. Additive and forward-only: every row there is passes the
-- new checks, which ask something new of an SVG alone, and no function or view changes.
set local lock_timeout = '5s';

-- 1. -----------------------------------------------------------------------------------------------
alter table cms.assets drop constraint assets_mime_check;
alter table cms.assets add constraint assets_mime_check
  check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'image/svg+xml'));

alter table cms.assets drop constraint assets_bytes_check;
alter table cms.assets add constraint assets_bytes_check
  check (bytes > 0 and bytes <= case mime when 'application/pdf' then 52428800
                                          when 'image/svg+xml' then 1048576
                                          else 20971520 end);

alter table cms.assets add constraint assets_svg_shape
  check (mime <> 'image/svg+xml'
         or (filename like '%.svg' and thumb_path is null and focal_x is null and focal_y is null));

-- 2. -----------------------------------------------------------------------------------------------
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'image/svg+xml']
where id = 'media-private';
