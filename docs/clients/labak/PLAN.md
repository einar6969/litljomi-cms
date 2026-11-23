# LABAK onto the Hub: the plan

The approved roadmap of LABAK's onboarding (step 1 of [ONBOARDING.md](../ONBOARDING.md)), kept as the plan: tick a stage when it is done and write the result in [STATUS.md](STATUS.md). LABAK is the Hub's second client; DLD (`docs/clients/dld/`) is the reference.

| | |
|---|---|
| Approved | **2026-11-22 by Einar**: "Looks good. I approve the revised roadmap. Let's proceed with stage 0 and follow `ONBOARDING.md` from there." With three clarifications, folded in below (STATUS.md, "Rulings") |
| Status file | [STATUS.md](STATUS.md) |
| State | **Technical completion reached 2026-11-23** (stages 0–9.4); 9.5, 10, 11 and 15 done the same day; **stages 12–14 on hold by Einar's word** (STATUS.md, "Rulings"), to be resumed by a new session from START.md. Verified at the handoff (STATUS.md, "State at handoff") |
| Evidence (at approval) | Hub `main` at `df5ff50`; site `main` at `aec9f95`; production read-only on 2026-11-22 (tenant `labak`: 8 news entries, 1 published, 9 files, 12 releases, 1 site record); the Joomla extract in the LABAK workspace (`legacy-site/2026-11-09-filmis-backup-extract/`) |
| Roadmap and plan | One file. DLD had both, and its plan replaced the roadmap's later stages a day after approval |

**Labels:** **Agreed**: settled on 2026-11-22. **Einar**: needs his approval. **External**: launch work outside the Hub, tracked in the LABAK workspace. **No step waits on LABAK.**

## 1. The destination

1. LABAK's site reads its five content areas from the Hub, and a publish reaches the site and reads "Birt á vef".
2. LABAK's editor can edit news, members, the board, Kaka ársins and the contact details without help, and corrects what is out of date himself.
3. The second onboarding leaves `ONBOARDING.md` more accurate than it found it.

**Technical completion** is stage 9: the site on `main` reads the CMS on production, every page checked, a publish reaches "Birt á vef". The copy, the handbook, the invitation and the walkthrough follow and don't block it. Launching labak.is is a separate decision (section 7).

## 2. What is agreed

| # | Agreed (2026-11-22) |
|---|---|
| A1 | A fresh integration from the site's `main` (`aec9f95`), following DLD's model. The site's branch `hub-integration` (`376402b`) stays as historical evidence: not merged, not rebased, not reused |
| A2 | The tenant slug `labak` and the tenant's identity stay |
| A3 | All source material stays: the Joomla extract, its `old-urls.csv`, the image manifests, the April capture |
| A4 | Five content areas: Fréttir, Meðlimir LABAK, Stjórn LABAK, Kaka ársins, Tengiliðaupplýsingar. No standalone gallery. Other pages stay in code |
| A5 | All 64 articles, prepared as the site's TypeScript article files, verified against the Joomla extract, then written as the import's manifest by a LABAK-only script. No generic HTML converter |
| A6 | Original wording kept throughout, including images in the text, formatting, links, and the two PDF links (kept as ordinary site files) |
| A7 | Excerpts: the Joomla `introtext` for the 22 articles that have a separate lead. Empty for the other 42; the site shows the opening of the body. The 21 excerpts written for today's site are not imported |
| A8 | Articles have a main image, images in the text and an optional gallery, all with existing field kinds. Inserting and replacing an image in the text has no editor control yet: E5 |
| A9 | `news` stays at schema version 1. The gallery is an added optional field, with no version bump |
| A10 | Kaka ársins is ordered by hand, newest first. The site uses the CMS's order; the first four are featured. No `featured` field, no new sorting |
| A11 | Today's article slugs stay. The 43 older articles get new slugs, approved by Einar early. Old URLs redirect in the site's code, as DLD's did; an obsolete page with no sensible destination may answer an intentional 404 or 410. Conflicts are flagged, never invented |
| A12 | The 8 test entries, their test data, the 9 test files and the `labak-hub` site record are deleted at stage 9, with their dependencies checked first. No archiving through the editor and no new CLI for it |
| A13 | The Vercel project `landssamband-bakarameistara` is the production site. `labak-hub` is retired once nothing depends on it |
| A14 | One import of all five areas. No staged imports, no drafts-only mode |
| A15 | No client confirmation in the onboarding. The board, members, Kaka ársins and contact details are imported as they stand on today's site and in the source material, faithfully, not corrected or added to. What is known to be out of date is listed for LABAK's review after handover, in the LABAK workspace, never presented as verified |
| A16 | R2 is accepted: no backups, not an onboarding requirement |
| A17 | The 17 November freeze stands under its rules. LABAK's module, site, data and documentation are allowed work; a change to the shared editor waits |
| A18 | Technical onboarding is independent of LABAK. The invitation and the walkthrough are arranged afterwards and don't block technical completion |

## 3. The content model

Stage 2's result: [content-model.md](content-model.md) and [legacy-urls.md](legacy-urls.md), for Einar's approval (E1).

## 4. The stages

The work runs under the Hub `CLAUDE.md`: autonomy, the merge rule, review scaled to risk. Stages 4, 5 and 6 start together once stage 2 is approved.

### Stage 0. The records — done 2026-11-22

`docs/clients/labak/`: this file, STATUS.md, AGENT-CONTEXT.md, START.md; content-model.md and legacy-urls.md at stage 2. The KING brief and open issues updated (M6 replaced by this onboarding). Kept out of this public repository: member contact data beyond what is already public on the site, the manifest, the media folder, the import's reports and the content-review list. They live in the private site repository and the LABAK workspace.

### Stage 1. The roadmap (step 1) — done 2026-11-22

Approved by Einar (above).

### Stage 2. Content model, slugs and redirect map (step 2) — approved 2026-11-22

- [content-model.md](content-model.md): types, fields, kinds, limits, orders, live checks; what stays in code.
- [legacy-urls.md](legacy-urls.md): the 43 new slugs and the fate of all 117 old URLs (redirect, or an intentional 404 or 410).
- **Gate: Einar (E1)**, one approval for all three, before anything with a locked slug is published.

### Stage 3. Platform work (step 3) — done 2026-11-23 (PR #107, deployed)

**E5 option a (approved):** inserting, replacing and removing images in rich text through the library's existing picker, opted into per rich-text field; LABAK's `news.body` opts in, DLD's fields don't, so DLD's editor is unchanged. App logic, one combined review; Einar sees it running before its PR opens; its new strings go to him for approval. Every other kind and pattern exists on `main`. Not built, and why: a site-record command (the old record is deleted once, at stage 9); sorting the editor's list by date (changes DLD's editor, so it waits for the freeze to end, and LABAK doesn't need it).

### Stage 4. The module (step 4) — done 2026-11-23 (PR #106, deployed)

- `modules/labak` to the approved model (runbook §2, steps 1–6). `news` changes only by adding `gallery`; four types are added; site checks name the paths in the content model; `pnpm check:schema` shows no breaking change.
- One combined review; merge; deploy by runbook §8 (Einar's word for the deploy). Nothing is published; `labak-hub` renders as before.

### Stage 5. The dataset (step 6, first half: legacy content into the site's files) — done 2026-11-22 (STATUS.md, "Stage 5 result")

In the site repository, on a branch from `main`:

1. The 21 article files against Joomla items 48–68: original wording, titles and dates restored where they differ. A change that looks like a correction worth keeping is listed for Einar (E2), not kept.
2. The 43 older items written in the same structure. The body is Markdown within the Hub's rich text: paragraphs, h2 and h3, lists, quotes, images, bold, italic, links, line breaks.
3. Written down: what Markdown can't carry (inline `<span style>` in 4 items: wording kept, styling lost); image captions (4) and credits (9), which go to the library's per-file caption and credit.
4. Dates from Joomla's publish date. Images referenced from the extract's folders, not copied into `public/`; the two PDFs become site files.
5. Alt texts from the Joomla caption where there is one; any that must be written are listed for Einar (E2).
6. **Mechanical check:** a script compares each item's Joomla text (tags stripped) with its TypeScript text (Markdown stripped), normalised for spacing, and every link and image by target. Done: 64 items, no unexplained difference.
7. **Review:** a separate reviewer reads the content against the extract, sampled across the years, plus every item with images, links or formatting in its text.
8. Members, board, Kaka ársins and contact from the site's existing data files, word for word, images unchanged; checked against the old site's capture only for errors the new site's copy introduced. The content-review list is written in the LABAK workspace.

### Stage 6. The site's integration (step 5) — done 2026-11-23 (`cms/integration` `9df959c`, merged into the site's `main` at 9.4)

On the same branch, runbook §2 "The site's code", Site 1 to Site 9:

- Vendor SDK 0.2.3 (as done: 0.2.4, after Hub #108) and rich-text 0.2.2 from the Hub's `main`, with the manifest; Next.js 16.4.3 to 16.4.6.
- The client, the revalidate and preview routes, markers, `notFound()` for a removed article; the CMS as a second source beside the site's files, chosen by the environment (part one).
- LABAK's own: the article gallery with the site's existing lightbox; a preview from the body's opening when an article has no excerpt; cakes in the CMS's order, the first four featured and the first on the home page; the contact details in the footer and on Hafa samband; the redirects and intentional 404/410s of legacy-urls.md in `next.config.ts`.
- Empty states: every section built from a type renders correctly with no entries.
- **Verify:** every page and the 404 built from the local tenant match today's pages apart from a written list of expected differences; a separate reviewer compares the whole output (the base built twice first); **every old URL answers its mapped outcome**: a redirect to a page that answers 200, or the intentional 404 or 410 named in legacy-urls.md.
- Then part two: the site's own content files removed. **Never push the site's `main`** before Einar's word at stage 9: it deploys labak.litljomi.is.

### Stage 7. The export (step 6, second half) — done 2026-11-23

A LABAK-only script in the site repository writes one manifest and media folder: Markdown to the Hub's rich text, in-site article links as entry links, members, board, cakes and contact, and the `order` lists for cakes and members. Done: the import's dry run reports no problem.

### Stage 8. Local rehearsal (step 7; runbook §9, L1–L6) — done 2026-11-23 (STATUS.md)

On a local stack with the real manifest and files, in production's order: the tenant, the import of all five areas with no site, then the site, then one publish that must reach "Birt á vef"; then the page comparison against this tenant.

**Verify:**
- The report: `differences: 0`, nothing unchecked; a second run writes nothing.
- Cakes and members in the manifest's order; the four newest cakes featured.
- With every entry of a type unpublished, its sections show their empty state.
- Every imported entry reads "Birt á vef" once the site is connected, without publishing again.
- **Images, through the editor only:** on an article, the main image, an image in the body and gallery images can each be inserted, replaced and removed, and the change shows on the site after a publish, with no code edited.
- The import's time, in STATUS.md.

### Stage 9. Production (step 8). Einar runs each command; each result is checked at the source before the next

1. **Delete the test data (E3)** — *done 2026-11-23 (STATUS.md, "Stage 9.1").* Inventory first, read-only: every `labak` row in every table with a `tenant_id`, its references, and the storage objects under `labak`. Then a statement with counts for Einar's word, guarded by the tenant id. The database in one owner transaction, in dependency order: site entry checks, site deliveries, publish requests, reference rows, each entry's published revision link, revisions, drafts, entries, assets; then the `labak-hub` site record and its Vault secrets, as the two demo site records were deleted on 2026-11-12. Kept: the tenant, Einar's membership, the release rows (trap 1), the audit log. Storage can't be deleted by SQL (Supabase's `protect_objects_delete` trigger): the test files' originals, copies and thumbnails go through the Storage API (Einar); old bundles are left to retention. Verify: DLD's and demo's counts and `current.json` unchanged; `dld.litljomi.is` and `demo.vefstjorn.is` answer 200.
2. **The import** — *done 2026-11-23, `differences: 0` (STATUS.md, "Stage 9.2").* An import account without an authenticator; the dry run, the first batch, a look, then the rest. The report clean; entries read "Enginn vefur tengdur".
3. **The site record** — *done 2026-11-23.* For `landssamband-bakarameistara`, its secrets and Vercel variables (runbook §2, 11a–11d); a trial build of the branch's preview deployment against the production tenant.
4. **The site's merge (E4)** — *done 2026-11-23 (`46df5b5`); technical completion.* A rollback tag first. After: every page checked, the imported entries "Birt á vef", one small publish to "Birt á vef", preview tested, the old URLs checked on the deployment. **Technical completion.**
5. **Retire the `labak-hub` Vercel project** (Einar) — *done 2026-11-23: the DNS record and the Vercel project deleted (STATUS.md, "Stage 9.5").*

### Stage 10. Copy (step 9) — done 2026-11-23 (PR #109; the site's types at `c29c5b8`)

LABAK's labels from the module, one batch, for Einar's approval string by string. No new platform strings expected; one that appears is frozen editor work and waits.

### Stage 11. The handbook (step 11) — done 2026-11-23 (approved by Einar; filed as a PDF in the LABAK workspace, `drafts/2026-11-23-handbok-vefstjorn/`)

A short Icelandic guide for LABAK's editor, built from DLD's approved handbook, for Einar's approval. If DLD's walkthrough changes the editor after the freeze, both handbooks are updated.

### Stages 12–14. Email, invitation, walkthrough (steps 12–14), arranged by Einar after technical completion — on hold (Einar, 2026-11-23; START.md has what is prepared and what remains)

One email, drafted in the LABAK workspace, sent by Einar; the invitation (Einar runs it, the address checked character by character); a walkthrough, perhaps by phone. The content-review list is handed over with them, not as a condition.

### Stage 15. Leave-behind and clean-up (steps 15–16) — done 2026-11-23 (STATUS.md, "Stage 15 done")

What LABAK taught into `ONBOARDING.md` and the runbooks (section 5); worktrees and branches cleaned up; `hub-integration` stays.

## 5. What LABAK should improve in the shared process

Written at stage 15 (2026-11-23): 1 and 2 in ONBOARDING.md, step 6; 3 in step 1 and step 8; 4 and 5 in step 2 and step 1; 6 in the records table and step 2. The rest of what LABAK taught is listed in STATUS.md, "Stage 15 done".

1. Legacy CMS content goes into the site's files first, then the standard export runs. No converter in core.
2. Mechanical source verification as part of step 6's definition of done, alongside a human review.
3. Onboarding a tenant that already has test content and a site record: inventory, deletion in dependency order, release rows kept, storage through the API.
4. Old URLs at step 2, before any slug locks: redirect, or an intentional 404 or 410.
5. Content known to be out of date: imported as it stands, listed for the client's review after handover, never a condition.
6. Corrections found on the way: the roadmap and the plan as one file; the editor's list sorts by last edit for a type not ordered by hand.

## 6. After handover

LABAK's content review, through the CMS. The list is in the LABAK workspace, not here.

## 7. External launch work (not in this plan)

Tracked in the LABAK workspace: the domain, DNS and mail moves, the old host, labak.is on `landssamband-bakarameistara`, the contact form (it sends nothing today). No `noindex` on staging (Einar, 2026-11-23: "skip it"). The CMS integration completes on labak.litljomi.is without them.

## 8. Decisions for Einar and traps

| # | Decision | When | Status |
|---|---|---|---|
| E1 | The content model, the 43 slugs and the legacy-URL map | Stage 2, one approval | Approved 2026-11-22 |
| E2 | Corrections found in the 21 articles; any alt text that must be written | Stage 5, as listed | Approved 2026-11-22 |
| E3 | Deleting the test data: the exact statement and counts | Stage 9.1 | Approved and run 2026-11-23 |
| E4 | Merging the site branch | Stage 9.4, after the trial build | Approved and done 2026-11-23 |
| E5 | Images inserted into an article's body: build B9's image half, opted into per field, or leave it | With E1 (content-model.md, section 6) | Option a approved 2026-11-22; built (#107) |

Deploys of the Hub follow runbook §8 under Einar's word.

**Traps**

1. **Release rows stay.** Bundles are stored by number (`releases/<n>.json`) and the Supabase CDN ignores short cache lifetimes. If deleting the rows let numbering restart (not checked), a new release 1 could be served from a cached copy of the old. Keeping the 12 rows means the next release is 13.
2. **The published test article is in today's public bundle.** It must be gone before the import, or the new site would show a 65th article. Stage 9.1.
3. **The old site record must be gone before the import publishes.** Every active site is checked live, and `labak-hub` can't show the new types: every new entry would read "Ekki staðfest á vef" and alert.
4. **The import refuses an account with an authenticator**, and Einar's has one. A separate import account, as DLD's.
5. **Slugs lock at first publish.** Nothing publishes before E1.
6. **Every page reads the CMS once the footer does.** Outage case 2 (a page never rendered answers 500 if storage is unreachable right after a publish) then applies to Lög and Sagan too. DLD accepted the same.
