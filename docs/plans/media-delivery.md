# Media delivery: a future initiative

**Status: gathered evidence, not started, not approved.** Begins only at Einar's word (2026-12-11). It takes in enhancement B3 and DLD's LB-4. S35 was separate, and is done.

**The question:** how published images should reach a visitor, so that sites load fast and storage and traffic stay in proportion, without loosening withdrawal, privacy or the publishing guarantees.

## What is known (production, 2026-12-11)

| Finding | Evidence |
|---|---|
| **Public images are the uploaded files at full size.** DLD: 342 files, 655 MB, half over 0.5 MB, 99 over 1 MB, 48 over 5 MB, the largest 18 MB. LABAK: 124 files, 149 MB | Measured from the files |
| **DLD's site shows those files as they are** (`images.unoptimized`). One page loaded about 11 MB when last measured, in October | The site's code; DLD's LB-4 |
| **LABAK's site resizes them** with Vercel's optimizer: an example came out as a 125 KB WebP | Measured |
| **Storage holds everything twice:** 1.69 GB in all, a little more than half of it originals and thumbnails. Pro includes 100 GB, so the size itself is no longer pressing; what a visitor downloads is | Measured |
| **349 imported images are stored as `no-cache`,** so every view asks again. The import sends no cache time; browser uploads ask for an hour, and so does the worker since 2026-12-11. Cleaning the old files (decision 82) kept each one's setting | Read in Storage; `tools/cli/src/import/session.ts` |
| **Images are served with `x-robots-tag: none`,** which asks search engines not to index them. It is Supabase Storage's default, and an upload can set another | Measured on one file; Storage's source |

## To weigh

- **One web-sized copy per image** (at most 2,560 px), published instead of the full file: the design at `docs-1.0:docs/plans/media-library.md`, §7.2. It needs a migration, a new path and retention's attention. It would also replace S35's copy.
- **Sizes made on request:** Supabase's image transformations (turned off on 2026-12-11; on Pro, which the project has: 100 source images a month included, then $5 per 1,000; sources up to 25 MB and 50 megapixels, and DLD has larger) against Vercel's optimizer, which LABAK uses.
- **The site's side:** `sizes` and `srcset`, and what the SDK should offer.
- **Cache time:** longer is cheaper, but a withdrawn file outlives its deletion in every browser that holds it. The CDN drops a deleted file within about a minute (Pro, since 2026-12-11); browsers don't.
- **Indexing:** whether a client's photographs should be found by image search is the client's and Einar's choice, not a default to inherit.
