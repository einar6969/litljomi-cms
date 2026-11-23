# LABAK onto the Hub: status

The living record of LABAK's onboarding, the Hub's second client. Rulings are Einar's words. Checked means checked at the source on the date given. **The platform** (production, the deploy log, the editor changelog) has its own record: [docs/platform/STATUS.md](../../platform/STATUS.md). **The plan:** [PLAN.md](PLAN.md).

| | |
|---|---|
| Last updated | 2026-11-23 |
| Where things stand | **Stages 0–8 done** (3 and 4 deployed; 6 and 7 on the site branch `cms/integration` `9df959c`, not pushed; 8 rehearsed locally); stage 9 next, on Einar's word. Earlier: **stages 0–2 and 5 done** (stage 5 closed 2026-11-22: the dataset on the site branch `cms/dataset`, `d6c345b`). Stages 3 and 4 merged and deployed 2026-11-23 (#107, #106; `production` = `9d3d3ce`); the CMS session, which now owns the whole remaining onboarding (Einar, 2026-11-22). Nothing on production changed |
| Next action | Stages 3 and 4 in parallel (two PRs: stage 4 merges first, then stage 3 merges `main` in and opts `news.body` in); then stages 6 and 7 |
| Sessions | **One session, the CMS session in `litljomi-cms`, owns the whole remaining onboarding**, the Hub and the site repository both (Einar, 2026-11-22, "Rulings"). The LABAK workspace session is not returned to for implementation. START.md, section 2's split is superseded |
| Rule | Technical onboarding is independent of LABAK; no step waits on them (A15, A18) |

## Today (2026-11-22, checked at the source)

- **Hub:** `main` = `origin/main` at `df5ff50` before this record; `production` = `2c45651`. No open PR.
- **Tenant `labak`** on production (read-only): status active; one member (Einar, editor); 8 `news` entries at schema version 1, one published (`30-sudbak-kaupstefnan-haldin-i-stuttgart`, live on labak-hub), three with a locked slug; 9 library files (4.5 MB); 12 releases, all delivered, the last on 2026-11-04; 6 revisions; 9 publish requests; one site record, `https://labak-hub.litljomi.is`, active.
- **Module `modules/labak`:** one type, `news` (the library's `newsType` with `secondaryImage` and `sourceLabel`).
- **Site repository** (`einar6969/landssamband-bakarameistara`): `main` = `aec9f95` (2026-11-01), static content, Next.js 16.4.3, no static export; deploys labak.litljomi.is (Vercel project `landssamband-bakarameistara`). Branch `hub-integration` = `376402b`, historical (A1).
- **labak-hub.litljomi.is** and **labak.litljomi.is** answer 200.

## Rulings

### 2026-11-22: the reassessment

From one conversation, in the order given. The full exchange is in the LABAK workspace session of that day.

- On starting fresh: "**Let's start from the site's current `main` branch and follow the established DLD onboarding process properly.**" Preserved: "**The existing `hub-integration` branch as historical evidence, without merging it. The permanent `labak` tenant slug. All original source material, exports, URL mappings, images and other migration assets. Any useful implementation knowledge, where still applicable.**" And: "**The objective is a fresh integration, not a new website.**"
- On scope: "**Let's proceed with these five content areas: Fréttir — all 64 articles, using the current Hub capabilities. Meðlimir LABAK — structured member directory. Stjórn LABAK — current board, deputies and previous chairmen. Kaka ársins — structured annual entries. Tengiliðaupplýsingar — using the existing singleton pattern from DLD. No standalone gallery. The remaining static pages can stay in code.**"
- On Kaka ársins: "**Use manual ordering, with the newest cake first. The website should respect the order delivered by the CMS, and the first four entries should automatically appear as featured cakes.**"
- On articles: "**No generic HTML conversion tool.**" "**For the 22 articles with genuine introductory text, preserve the original Joomla `introtext` as the excerpt. For the remaining 42, leave the excerpt empty and let the website derive a preview from the beginning of the article body.**" "**The 21 existing manually written excerpts should not automatically become part of the import.**" "**The original wording must remain intact throughout the migration, including the articles with embedded images, formatting and links.**" "**Also, preserve the two existing PDF links. We don't need to introduce document-library support; the PDFs can remain ordinary site assets.**"
- On article images: "**Each article should therefore support: A main/featured image. Images embedded within the article body. An optional gallery containing multiple images, displayed together on the article page. All three should be editable through the CMS.**"
- On the schema: "**I don't want to introduce schema version 2 purely for the sake of exercising the Hub's migration capabilities.**"
- On test data: "**Use the Supabase MCP to remove the eight test entries and their associated test data directly from the `labak` tenant. Remove the obsolete `labak-hub` site record and retire the old Vercel project. Remove the nine test media files as well, provided they aren't referenced by anything we intend to retain. Keep the permanent `labak` tenant and its identity intact.**" "**No cleanup needs to happen now. Include it in the roadmap at the appropriate stage.**"
- On slugs: "**My preference is to preserve the current website's established article slugs wherever practical. The old Joomla URLs should redirect to the appropriate new URLs, with redirects maintained in the site's code, following DLD's approach.**" "**If any conflicts or ambiguities arise, flag them rather than inventing mappings.**"
- On confirmations, superseding his earlier view: "**I don't want to contact LABAK for content confirmations at stage 2, or make those confirmations a dependency for onboarding.**" "**For the board, members, Kaka ársins and contact details, use the content already available on the current website and in our existing source material. Preserve it faithfully rather than attempting to correct or supplement information we haven't verified.**" "**I still want the standard local rehearsal, source verification, import checks and independent review. I'm removing the client-confirmation dependency, not the technical quality gates.**"
- On R2: "**I accept the current no-backup arrangement and do not want to revisit backup provisioning as part of LABAK's onboarding.**"
- On the freeze: "**I don't want the freeze interpreted as a blanket prohibition on improving the Hub, but neither should it be ignored.**"
- **The approval:** "**Looks good. I approve the revised roadmap. Let's proceed with stage 0 and follow `ONBOARDING.md` from there.**" With three clarifications: "**Not every old URL needs a redirect. For obsolete pages without a sensible destination, an intentional 404 or 410 is fine.**" "**Technical onboarding should proceed independently of LABAK. The invitation and walkthrough can be arranged afterward and shouldn't block technical completion.**" "**Include an explicit acceptance check confirming that the main image, images embedded in the article body, and optional gallery images can all be inserted, replaced and removed through the CMS without editing code.**" And: "**No need to stop for approval at every routine step—follow the established autonomy rules and bring me decisions that genuinely require my input, particularly production deletion, deployment and other consequential changes.**"

### 2026-11-22: E1 and E5

- "**I approve E1 and E5 option A.**"
- "**Ensure the 22 articles with separate Joomla `introtext` and `fulltext` display both parts on the published article page. No original content should be lost.**" Applied: their body is the `introtext` followed by the `fulltext` (the leads carry no formatting); the excerpt repeats the `introtext` for cards.
- "**Explicitly preserve the 21 existing article slugs during import, even when restoring their original Joomla titles. Keep the existing imperfect slugs unchanged.**"
- "**For E5, proceed with the opt-in rich-text image functionality using the existing media picker. DLD's editor experience must remain unchanged, and I want to see the functionality working before the PR opens, as proposed.**"
- "**Please continue with the approved onboarding process under the established autonomy rules. No further architectural reassessment is needed unless you encounter a genuine blocker.**"

### 2026-11-22: E2 (the dataset)

- "**I approve all seven E2 recommendations**", with: "**Keep the Joomla originals, including spelling mistakes and punctuation. LABAK can correct these through the CMS later.**" "**Keep the existing 21 main-image alts, use the article-title fallback for the 40 older images, and draft the 14 missing in-body alts for my review.**" "**Use the larger existing images for items 57 and 68, and the Joomla originals for the other 19.**" "**Keep the newspaper image in the body without duplicating it as a secondary image. drop the image-rights concern in the post-handover review.**" "**Captions and technical choices: Approved as proposed, including the `joomlaId` field, image path convention, line-break handling and PDF links.**"

### 2026-11-22: one session from here to completion

To the CMS session, after its first report: "**Approved — start stages 3 and 4 in parallel, using the two-PR approach and merge order you've proposed.**" And: "**I want this CMS session to take responsibility for the entire remaining LABAK onboarding, not just stages 3 and 4.**" "**The previous LABAK session has completed the article dataset and prepared the handoff. I don't intend to return to it for implementation.**" "**Once stages 3 and 4 are complete, continue with stages 6 and 7 and the remaining onboarding work, following the approved roadmap and established approval gates.**" "**You can work across both the Hub and LABAK website repositories as needed. Preserve the existing `cms/dataset` work and integrate it through the normal review process.**" "**For stage 3, I still want to review the running functionality, recordings and Icelandic strings before the PR opens. Production deployments and destructive operations still require my explicit approval.**" "**The goal is one continuous implementation session from here through completion, without unnecessary handoffs between Claude sessions.**"

Found by the CMS session's inspection the same day: `main` was already pushed (`origin/main` = `38cb00b`), not five commits ahead as START.md said; the merged remote branch `docs/wp9-leave-behind` still exists (harmless, left for Einar).

### 2026-11-23: stage 3 seen running

After three recordings at normal speed of a local build of `cms/rich-text-images` at `5652d8f` (a LABAK news body: insert, alt text, replace, remove by button and Backspace; the same at 375 px; a publish reaching the demo site; kept in the LABAK workspace, `project/recordings/2026-11-23-stage3/`), asked to approve the look and the one new string „Mynd" (the toolbar button): "**Approve both**".

## Stages 6 (part one), 7 and 8 (first half), 2026-11-23

- **Stage 7 done:** `scripts/cms-export/` on the site branch `cms/export` (`36481ac`), merged into `cms/integration` (`8f88975`). The manifest (64 news, 19 cakes, 12 members, board, contact; 124 files for 128 uses) is in the LABAK workspace, `reports/2026-11-23-labak-export/`. Self-check: 0 problems (every field equals the site's files; all 64 articles equal Joomla under stage 5's normalisation). The Hub's dry run: "no problems". Not carried (already lost at stage 5): inline font sizes, red text and justification in a few items; item 16's text under its image is now its own paragraph, wording unchanged. Member logos and cake images have no alt in the CMS: the site writes them in code.
- **Stage 6 part one done** on `cms/integration` (`c92e290`, then SDK 0.2.4 in `91bf5ec`; not pushed): Next.js 16.4.6, the vendored packages, types, the data layer (the CMS only when its variables are set), markers, routes, 404 for an article the release lacks, the gallery, contact in the footer and on Hafa samband, cakes and members in the CMS's order, empty states, the 117 old URLs. With no CMS variables the build equals the upgraded base apart from a written list (the card preview for the 42 articles without an excerpt; the title as alt for the 40 main images without one; chunk names and row layout): 375 page files, 0 unexplained. 117 of 117 old URLs as legacy-urls.md says. 24 site tests. Not yet independently reviewed (with the CMS-mode comparison).
- **Stage 8, first half (local slot 1, production's order, no site):** a fresh `labak` tenant, an import editor with no authenticator, the dry run, then the import of all five areas: **`differences: 0`**, 97 entries and 124 files (with thumbnails), the cake and member order applied before any publish. **Time: 33 min** (01:15–01:48): files and drafts in about 10 s, then 33 releases of three entries each, one per sweep, about 3 min per batch of 9. A second run wrote nothing (5 s). All 97 published and reading "Enginn vefur tengdur"; the bundle's 128 image addresses (124 files) all answer 200; slugs and order equal the manifest's. Reports: `reports/2026-11-23-labak-rehearsal/` in the LABAK workspace.
- **Stage 8, second half (local slot 1, site connected in CMS mode, `cms/integration` `8f88975`):** all 97 imported entries reached "Birt á vef" without a new publish, 9 min after the site record (10 a sweep). Editor checks recorded at normal pace (LABAK workspace, `project/recordings/2026-11-23-stage8/`), every publish "Birt á vef" in about 3 s: a text edit; **Einar's acceptance check** on one article through the editor only (main image replaced; a body image inserted with „Mynd", alt set, replaced, removed; three gallery images added, one replaced, one removed, the lightbox; each seen on the site); preview; unpublish → the site's 404, gone from `/frettir` and `/`, published again; a member, a cake, the board and contact edited and seen. Empty states: all 33 cakes, members, board and contact unpublished and published again (pages 200, sections left out, order and data unchanged by checksum); news empty through a fixture build. All 97 back to their imported data.
- **The builder's page comparison** (files mode against CMS mode, whole files, no run-to-run noise): every difference classed; visible ones: the one list in a body (adalfundur-labak-2022) taller in CMS mode; two articles dated 2023-05-30 in the other order. Found too: images broken in preview (signed private URLs refused by the image optimiser). Those three go to a site fix round; an independent reviewer checks the whole comparison.
- **Hub notes from the rehearsal (pre-existing, not LABAK's):** „Endurheimta" on the live version leaves "Óbirtar breytingar" until another publish; replacing a main image keeps the old alt on the new picture; the site's lightbox sits inside an `aria-hidden` backdrop (site, not new).
- **Found:** 9 articles carry images in their text (33 images), not 10 as content-model.md §6 said: Joomla's tenth, item 25, holds only the two PDF icons stage 5 dropped (approved). Corrected there.

- **Stage 6 done (2026-11-23):** site branch `cms/integration` at `9df959c` (not pushed; local only until stage 9.3). After the rehearsal: the five same-date groups in today's order, the list spacing, preview images shown unoptimised (signed draft media never reach the optimiser), related cards given only what they show, then **part two** (the site reads the five areas only from the CMS; its content files, the Markdown path and 49 images now in the CMS removed; identity, page texts, redirects and the two PDFs kept). Independent review of the whole page comparison: PASS. Stack run of the finished branch on the local tenant: the comparison as expected, real preview images shown, the PDFs, a publish. Independent code review: FAIL on two Majors (a build without `CMS_MEDIA_HOST` passed with broken images; same-day ties could disagree with the module's home-page check), fixed (the variable required; ties now keep the release's order except the five imported groups, all far below the home page's six) with four Minors (https-only optimisation, the card text as meta description for the 42 articles without an excerpt, a secondary-image alt fallback, a comment); re-review **PASS `9df959c`**. 37 site tests.
- **For stage 9.3:** the site needs, in Vercel's Production environment, `CMS_DELIVERY_BASE_URL`, `CMS_TENANT` (`labak`), `CMS_MEDIA_HOST`, `CMS_PREVIEW_BASE_URL` (`https://vefstjorn.is`), and the two secrets (11c, 11d); Preview needs the first three. A production build needs the tenant's release (after 9.2). For the copy batch: „Sími" and „Heimilisfang" on the site (shown only when filled in).

### 2026-11-23: images on the site

Asked whether images from the CMS on LABAK's site should go through Vercel's image optimisation, as the site's own images do today (DLD's site has it off): "**Yes, optimise them**".

## Stage 3 result (2026-11-23)

- **PR #107 merged** (`4b30115`, head `1928bb7`): `richText` gains an `images` option, off by default and editor-only (the format already allows image nodes everywhere; stored data, validation, projection and the snapshot unchanged). With it the toolbar ends with „Mynd": the library's existing picker, the image at the cursor, alt text per use from the file's alt, „Skipta um mynd", „Fjarlægja mynd", Backspace or Delete. Opted in: LABAK's `news.body` and the demo event's description. DLD and every other field unchanged, pinned by tests.
- **Review:** one combined review, PASS on `5652d8f` with Minors. Its recommendation was taken: the demo tenant opts in for real instead of an environment-gated test switch in the registry, which the worker and preview also read. Re-review `Review: PASS 1928bb7`. Seen and approved by Einar before the PR (above).
- **Checked:** full browser suite 121 passed and `pnpm test` 4449 passed on slot 1 before the PR; CI 7 of 7 green. Nothing under `privileged/`, migrations, grants or RLS; no package version bump.
- **For the copy batch (stage 10):** the main-image field and the toolbar button are both „Mynd" in a news item, so a screen reader hears it twice; the reviewer suggests „Setja inn mynd" (like „Setja tengil"). „Mynd" is what Einar approved.
- **Deployed 2026-11-23** with stage 4 (`production` `2c45651..9d3d3ce`; platform STATUS.md, deploy log).

## Stage 4 result (2026-11-23)

- **PR #106 merged** (`8ca74f3`, head `47a101c`): `modules/labak` to content-model.md. `news` stays at version 1 with `gallery` (at most 20) added; `member` and `cake` ordered by hand; `board` and `contact` singletons; menu Fréttir, Félagsmenn, Kaka ársins, Stjórn, Tengiliðaupplýsingar; site checks per section 3. `pnpm check:schema`: additive only, nothing for `dld` or `demo`.
- **Review:** one combined review. FAIL on one Major (the member-order test couldn't fail: three entries under a threshold of six), fixed; re-review `Review: PASS 47a101c`, after the reviewer checked that the four new order tests fail when the checks sort by date. CI green (7 of 7).
- **For the copy batch (stage 10):** a „Formenn frá upphafi" item is labelled „Formaður", like the current chairman; the reviewer suggests „Fyrrverandi formaður". `managerTitle` stores the title's own text as its value (it equals the site's own type); the spelling „Framkvæmdarstjóri" is then permanent, and the site shows the value, not the label.
- **Deployed 2026-11-23** with stage 3, on Einar's word ("Yes, deploy"). Nothing published for LABAK; `labak-hub` renders as before.

## Stage 5 result (2026-11-22)

- **Branch** `cms/dataset` in the site repository, `d6c345b` (four commits on `aec9f95`: `527a87e`, `d710b0c`, `40029cd`, `d6c345b`), in the worktree `LABAK/worktrees/dataset`. Not pushed; no upstream.
- **64 article files** (21 restored, 43 new), the index newest first, `types.ts` with `image.caption`/`credit`, `joomlaId` and `LEGACY_EXTRACT_PREFIX` (`/legacy-extract/`, resolved to the Joomla extract by the export); two PDFs in `public/skjol/`, byte-identical to the extract; `scripts/verify-news.mjs`.
- **The mechanical check** (`node scripts/verify-news.mjs`): 64 items, no unexplained difference; 21 explained differences in 20 entries (item 1's h4, item 25's PDF icons and duplicate links, items 57 and 68's larger images, the 13 approved alt texts).
- **Independent review** (a fresh reader, all 64 against Joomla's HTML, parsed as react-markdown parses them): FAIL on two Minors, both fixed in `40029cd` (item 16's caption a paragraph away from its image; item 32's agenda indentation, restored with Joomla's 14 and 29 non-breaking spaces). No Major finding. Not re-reviewed (Minors don't trigger another round).
- **Main images:** Joomla's originals, except 57 and 68 (today's larger copies). The 21 keep today's alts; 40 older ones have none, and the site falls back to the title (stage 6). Items 30, 31 and 34 use their Joomla caption as alt.
- **Close-out (`d6c345b`, Einar's three points of 2026-11-22):**
  - **Alt texts: 13, not 14.** The check, the files and Joomla's own `<img>` tags all count 13 images without alt; "14" was a miscount carried from the dataset report. Nothing was missing. The 13 approved texts are in the files and recorded in the check.
  - **Item 68's source button: unchanged.** The course URL Joomla linked returns 404 (checked 2026-11-22), so Einar's condition ("provided the destination is still valid") isn't met; Joomla's other link redirects to the page the button already uses. Listed for LABAK's review (the label promises a course).
  - **Item 32's agenda:** the restored non-breaking spaces held on desktop but broke on a phone (375 px: two lines wrapped back to the margin). Now the seven points under „16:00 Aðalfundarstörf" are a bulleted list and the note under 15:10 sits on that line's paragraph after a line break; wording unchanged. Seen on a local build at 1440 and 375 px; no horizontal scroll.
  - Final checks: `verify-news.mjs` no unexplained difference; `tsc --noEmit` clean; lint 0 errors (2 old warnings).
- **For stage 6:** body links open in the same tab, where Joomla opened some in a new one (items 8, 10, 21, 25, 44, 57); the title fallback for empty main-image alts; the 22 excerpts and empty excerpts for the other 42.

## Found on the way (2026-11-22)

- **The editor's entry list** shows a type not ordered by hand by last edit, newest first (`[type]/page.tsx`), not by its date field. The bundle carries `sortAt`, and a hand-ordered type is delivered in the editors' order. Hence A10.
- **42 of the 64 Joomla items have an empty `fulltext`**: their `introtext` is the whole article, including all 21 on today's site. The 22 with a separate lead are 52 to 398 characters, within `excerpt`'s 400. Hence A7.
- **No Joomla item has a gallery or video.** Captions on 4 images, credits on 9. Two PDFs, both in item 25.
- **Today's site differs from Joomla in titles and dates**, not only in body text: for example item 49's date (Joomla 2024-01-03, site 2023-12-20), item 55's (2024-05-10 against 2024-04-19), and titles shortened or with punctuation dropped (items 50, 51, 60, 64, 68). Item 67's Joomla title holds a soft hyphen ("Süd­bak"). Stage 5 restores the originals and lists what might be worth keeping (E2).
- **The old "Lög" page under Faggreinar** (`/index.php/faggreinar/loeg`) is LABAK's own statutes, the same as the new `/um-felagid/log` (checked against the April capture). Not ambiguous after all.
- **The editor can't insert an image into rich text.** The format and the import can; the toolbar has no image button (E5).
- **Storage objects can't be deleted by SQL** on Supabase (`protect_objects_delete` on `storage.objects`); the test files go through the Storage API at stage 9.1.

## Open

- Nothing from stage 5. Next decisions: stage 3's strings and Einar's look before its PR; the deploys of stages 3 and 4; E3 and E4 at stage 9.
