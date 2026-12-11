# Media delivery: a future initiative

**Status: gathered evidence, not started, not approved.** Begins only at Einar's word (2026-12-11). It takes in enhancement B3 and DLD's LB-4. S35 is separate and doesn't wait for it.

**The question:** how published images should reach a visitor, so that sites load fast and storage and traffic stay in proportion, without loosening withdrawal, privacy or the publishing guarantees.

## What is known (production, 2026-12-11)

| Finding | Evidence |
|---|---|
| **Public images are the uploaded files at full size.** DLD: 342 files, 655 MB, half over 0.5 MB, 99 over 1 MB, 48 over 5 MB, the largest 18 MB. LABAK: 124 files, 149 MB | Measured from the files |
| **DLD's site shows those files as they are** (`images.unoptimized`). One page loaded about 11 MB when last measured, in October | The site's code; DLD's LB-4 |
| **LABAK's site resizes them** with Vercel's optimizer: an example came out as a 125 KB WebP | Measured |
| **Storage holds everything twice:** 1.69 GB in all, a little more than half of it originals and thumbnails | Measured |
| **349 imported images are stored as `no-cache`,** so every view asks again. The import sends no cache time; browser uploads ask for an hour, and so will the worker once S35 is deployed | Read in Storage; `tools/cli/src/import/session.ts` |
| **Images are served with `x-robots-tag: none`,** which asks search engines not to index them. It is Supabase Storage's default, and an upload can set another | Measured on one file; Storage's source |

## To weigh

- **One web-sized copy per image** (at most 2,560 px), published instead of the full file: the design at `docs-1.0:docs/plans/media-library.md`, §7.2. It needs a migration, a new path and retention's attention. It would also replace S35's copy.
- **Sizes made on request:** Supabase's image transformations (Pro: 100 source images a month included, then $5 per 1,000; sources up to 25 MB and 50 megapixels, and DLD has larger) against Vercel's optimizer, which LABAK uses.
- **The site's side:** `sizes` and `srcset`, and what the SDK should offer.
- **Cache time:** longer is cheaper, but a withdrawn file outlives its deletion in every browser that holds it. On Pro the CDN drops a deleted file within about a minute; browsers don't.
- **Indexing:** whether a client's photographs should be found by image search is the client's and Einar's choice, not a default to inherit.
