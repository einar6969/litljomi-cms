# LABAK onto the Hub: status

The living record of LABAK's onboarding, the Hub's second client. Rulings are Einar's words. Checked means checked at the source on the date given. **The platform** (production, the deploy log, the editor changelog) has its own record: [docs/platform/STATUS.md](../../platform/STATUS.md). **The plan:** [PLAN.md](PLAN.md).

| | |
|---|---|
| Last updated | 2026-12-08, the Hub's latency closure (the publishing bullets); otherwise 2026-11-23, at the handoff: stage 15 done, stages 12–14 on hold by Einar's word |
| Where things stand | **LABAK's technical onboarding is complete and verified (2026-11-23).** labak.litljomi.is reads the CMS on production (site `main` `79dcdda`, release 56); Hub `production` `76f1ad4` (#106–#110). Stages 0–11 and 15 done. **Stages 12–14 (the email, the invitation, the walkthrough) are on hold by Einar's word** ("Rulings"). Nothing else is open for LABAK |
| Next action | None. R12 (acceptance monitoring) is closed (decision 79), with no dedicated monitoring. When Einar resumes the client-facing stages, he starts a new session, which begins at [START.md](START.md) |
| Sessions | The CMS session in `litljomi-cms` owned the onboarding, the Hub and the site repository both, from 2026-11-22 (Einar, "Rulings") to the handoff on 2026-11-23, where it ends. Stages 12–14 go to a new session Einar starts |
| Rule | Technical onboarding is independent of LABAK; no step waits on them (A15, A18) |

## SDK 0.3.0 and the listing check (2026-12-04, publish latency Phase 3)

- **Publishing latency initiative closed (2026-12-08, decisions 77 and 78; Hub `docs/plans/2026-12-08-publish-latency-closure.md`).** This site reads the release from Storage's origin route (SDK 0.3.0) and runs in `fra1`. Every LABAK publish since the move was a controlled verification publish from Einar's account (unchanged republishes, including R13's five bursts on 2026-12-08, releases 71–82); none is a genuine editor publish. **Acceptance monitoring (R12) closed on 2026-12-08 (decision 79)** on this controlled verification, by Einar's acceptance. It is not genuine editor activity, and no dedicated monitoring follows.
  - Earlier wording of this bullet (2026-12-04): **Publish latency initiative closed (2026-12-04, decision 77).** Phase 4 (Hub #131) stops the background CDN poll whenever every site answers `pointer: "origin"`, which this site does. Nothing changes on the site. **Still open, as operations: acceptance monitoring** (Hub `docs/king/OPEN-ISSUES.md`, R12). Over the first week or first 10 editor publishes: median ≤ 10 s, p90 ≤ 15 s from request to „Birt á vef“, and no staleness failures. LABAK has no active editors yet, so the window starts with the first editor publish.
- **Functions in Frankfurt (2026-12-04):** site `main` = `e9b2ef1` (`vercel.json` `"regions": ["fra1"]`, a commit of its own; tag `pre-fra1-2026-12` → `996e41a`); `x-vercel-id` on function routes `fra1::fra1`. Three sequential unchanged republishes after it: see Hub `docs/plans/2026-12-04-phase3-rollout.md` §9 (cold and warm, 3.1–6.0 s request → live).
- **The site** `einar6969/landssamband-bakarameistara` `main` = `996e41a`: the merge of `cms/sdk-0-3-0` `bfe0016`, which re-vendored the SDK only, from Hub `57cc91f`. Independent review: PASS. Rollback tag `pre-sdk-0-3-0-2026-12` → `f9d1fab`. Production Ready at 01:55:04 UTC. Functions were still in `iad1` then; `fra1` from the next step (the bullet above).
- **A mismatch found while verifying, older than this work.**
  - Since the site's commit `14f6cc6` (2026-11-23), `/frettir` lists twelve articles a page (page n at `/frettir/sida/<n>`). The module still checked `/frettir` for every article, so the first three republishes (releases 57–59, older articles) couldn't be confirmed.
  - Fixed in the Hub by #128 (CMS `eb36802`, deployed 02:33 UTC): the check looks on the article's page, in the site's own order, the imported same-day pairs included.
  - Cross-checked against the live site: 64 of 64 articles on the page the module computes.
- **Releases 57–59 stay not confirmed as delivery records.**
  - 57 and 58 were superseded by 59, and 59 by the republishes below (M3-03 stops retrying a superseded delivery). On Einar's word, release 59's scheduled retry wasn't waited for: its recovery was intentionally left unverified, because the republishes superseded it (confirmed at the closure audit, 2026-12-08: the records of 57–59 stay `not_confirmed`, 59 after 7 notifications).
  - No delivery record was changed by hand. Their three articles are confirmed through their new releases.
- **Three sequential unchanged republishes, no overlap** (Einar signed in):
  - `nemakeppni-2017`: release 60, live in 5.75 s.
  - `adalfundur-labak-2017`: release 61, live in 5.96 s.
  - `kona-i-stjorn-labak-2017`: release 62, live in 5.41 s.
  - The origin route named each release in 0.40–0.61 s, and the site answered `pointer: "origin"`. Live checks passed in 2.0–2.2 s with one notification each and no failure.
  - The overview reads „Vefurinn þinn er uppfærður“.
  - Before this, a LABAK publish took a median of 74.5 s.

## State at handoff (2026-11-23, verified at the source)

Read-only: production's database, the public pointer, Vercel's deployments by project id, the live pages.

- **Tenant `labak`** (id `e9e5badd-375f-485a-a249-c47469d49e15`): active; 97 entries (news 64, cake 19, member 12, board, contact), all published, none archived; 124 files; release 56 delivered and named by the public pointer; one membership (Einar's); one site record (`https://labak.litljomi.is`); no member draft below schema version 2. Its only failed release is 52 (platform STATUS.md, "Open").
- **The site:** `main` `79dcdda`, Vercel production Ready on it; labak.litljomi.is, `/frettir` and `/um-felagid` answer 200 and carry `cms-release` 56. Indexable by Einar's choice ("Rulings", "no `noindex`"). Functions in `iad1` (an open platform decision). The repository holds `main`, `hub-integration` (history) and the tag `pre-cms-2026-11-23`.
- **The Hub:** `production` `76f1ad4`, `vefstjorn` Ready on it; `main` adds #111 and docs. vefstjorn.is, dld.litljomi.is and demo.vefstjorn.is answer 200.
- **Locally:** no stack or server running; slot 1's copy of LABAK's content deleted; no worktree left.
- **In the LABAK workspace for stages 12–14:** the approved handbook (`drafts/2026-11-23-handbok-vefstjorn/Handbok-vefstjorn-labak.pdf`, with its source and screenshots) and the content-review list (`project/2026-11-22-labak-content-review.md`). No email drafted, nobody invited.

## The audit of 2026-11-23 (morning, read-only; a snapshot, superseded by the section above)

Evidence, strongest first: live state (production database read with SELECT only, the public bundle, the live site, Vercel's deployment records, GitHub refs); code at a named commit, run; saved reports; these records; earlier claims. The audit's working files are in the LABAK workspace and the session's scratch folders; nothing was changed by it.

- **Hub:** `production` = `9d3d3ce` (carries #106 and #107; Vercel `vefstjorn` and `vefstjorn-demo` Ready on it). `main` adds #108 (SDK 0.2.4, a version number only) and docs. 51 migrations, the same in the repository and the database. #106, #107, #108: merge commits, `Review: PASS` on each exact head, CI 7/7 on each head. `modules/labak` matches content-model.md §3 field by field; the `images` option is on LABAK's `news.body` and demo's `event.description` only; DLD's module and snapshot untouched since `2c45651`; the one new editor string „Mynd". In a fresh clone: lint, typecheck, `check:slugs`, `check:schema` clean, `pnpm test` 4449 passed.
- **Tenant `labak` on production:** active; 97 entries (news 64, cake 19, member 12, board, contact), all published, none archived, no draft ahead; 124 files; releases 1–47, all delivered; 99 publish requests and revisions (the import's 97 and Einar's two test publishes). Nothing older than the import remains (the first entry 04:19 UTC). Memberships: Einar (editor, authenticator); the import account `+labak-import` was removed from the tenant later that morning (below). One site record, `https://labak.litljomi.is`, active, both secrets present (existence checked only); no `labak-hub` record.
- **Live confirmation of all 97:** 95 by the sweep's entry checks; contact by its own release (45, the first release the site received, live check ok); „Hvað fæ ég fyrir minn snúð?" by its own releases (46, 47). That article's import-time check row stays "pending" for good, by design.
- **The site:** `einar6969/landssamband-bakarameistara` `main` = `46df5b5` (merge of `cms/integration` `9df959c` on `aec9f95`); rollback tag `pre-cms-2026-11-23` → `aec9f95`; `hub-integration` untouched (`376402b`); `cms/dataset` and `cms/export` local only. Vercel production deployment of `46df5b5`, Ready, on labak.litljomi.is; Production holds the six CMS variables (names checked), Preview holds the three public ones for `cms/integration` (moot: the project's Ignored Build Step builds only `main` from Git). Functions run in `iad1`; Node from `engines` (22.x). In a fresh clone: 37 tests, typecheck, lint pass.
- **Live site against the CMS and the sources:** all 64 article pages 200 with markers matching release 47's ids and hashes; `/frettir` in the expected order (the five same-date pairs as Joomla's publish times); `/`, `/kaka-arsins` (first four featured), `/um-felagid`, `/hafa-samband` and the footer as the content model says; all 124 image addresses 200; an unknown article 404; unsigned revalidation 401. **Every article's words, links (38), body images (33 with their alts), titles and dates equal the dataset (`d6c345b`)**; members, cakes, board and contact equal the pre-CMS site (`aec9f95`), images byte-identical, except 9 member website addresses with a trailing `/` (expected; not shown). The two PDFs byte-identical to the Joomla extract. **117 of 117 old addresses** as legacy-urls.md says.
- **Not yet true:** labak.litljomi.is is indexable (no `noindex`, no robots.txt) while it holds the real content (launch work, PLAN §7).

**Baseline before the work (2026-11-22):** Hub `production` `2c45651`; tenant `labak` with 8 test news (1 published on labak-hub), 9 files, 12 releases, one site record (`labak-hub`); `modules/labak` with `news` only; the site's `main` `aec9f95`, static content.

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

### 2026-11-23: stages 12–14 on hold

"**Stages 12–14 are on hold until further notice. They are intentionally deferred, not tasks for you to pick up later in this session.**" "**When I'm ready to resume the client-facing onboarding, I'll start a new Claude session for that work.**" With the leave-behind: "**You may make and commit documentation-only changes, but don't modify application code, infrastructure, or production without my approval.**"

## Stage 15 done (2026-11-23): the leave-behind

On Einar's word ("Let's finish the remaining Stage 15 leave-behind before closing out this session"), docs only. What LABAK taught, written where each belongs and checked against the code and the services:
- **`docs/clients/ONBOARDING.md`:** a tenant that already exists (inventory at step 1; removal at step 8, in dependency order, release rows kept, storage through its API, the old site record before the import publishes); whether anything waits on the client; old addresses decided at step 2; a select stores its text; the editor's list order; rich-text images opt in; features under another client's freeze; legacy CMS content into the site's files first, with a mechanical source check in step 6's done; empty states in the rehearsal; corrections to stored text as a schema version; the handbook's form and what writing it finds; the clean-up (remote branches, Preview variables, link folder, the slot's copy of the content, the worktree Unicode trap).
- **`docs/runbooks/operations.md`:** §2 step 9b (`--report`'s folder; the manifest at current schema versions; the second client's times), step 11 (a `pending` row that stays), 11a (the region, read back), 11b (branch-scoped Preview variables; the CLI trial build), Site 2 (`CMS_MEDIA_HOST` required; preview images), Site 8b (the focal point); §9 (deleting a rehearsal's client data; rehearsing a schema change); **§10, new:** changing stored values with a schema version, `migrate-drafts` and republishing.
- **`docs/architecture.md`:** §5.4 says inserting an image in rich text is a per-field option, with a Revisions entry.
- **`docs/platform/STATUS.md`:** the release 52 follow-up scoped (cause, impact, recovery, what to try), the client site regions recorded as an open decision, the trailing-paragraph finding marked fixed, "Production today" brought up to date; `docs/king/OPEN-ISSUES.md` R11 points to the follow-up.
- **PLAN §5's six points** are in the files above (PLAN.md says where).

**The clean-up, on Einar's word (2026-11-23, "start stage 15 clean-up"):**
- Vercel `landssamband-bakarameistara`: the three Preview variables for `cms/integration` removed; Preview now has none, Production keeps its six.
- The site repository: local branches `cms/copy-batch`, `cms/dataset`, `cms/export`, `cms/focal-point`, `cms/integration` deleted (each checked an ancestor of `origin/main` first) and the remote `cms/integration` deleted; the local `main` fast-forwarded to `79dcdda`. Left: `main`, `hub-integration` (history, local and remote) and the tag `pre-cms-2026-11-23`.
- `~/vercel-link/landssamband-bakarameistara` removed, unread.
- The slot 1 rehearsal tenant: slot 1's Docker volumes (database, storage, edge runtime; about 680 MB, LABAK's real export among them) deleted with the stack stopped; the next `pnpm db:start` builds a fresh database from the migrations and seed. Slot 2's volumes (about 810 MB) not this session's, left alone. OrbStack left off. Free disk 7.6 GB.
- The Hub: `labak-hub` and `SITE_NOINDEX` out of `.env.example` and the runbook's §13 table (PR #111, `Review: PASS 179157a`, CI green, merged `fe16108`; no deploy needed); §13's "Set on" column then names `landssamband-bakarameistara` for the site variables, the preview pair included (docs, on `main`).

**Before it, on Einar's word (2026-11-23, "clear the worktrees and rehearsal builds, and stop the local slot 1 stack"):** the site's four worktrees in `LABAK/worktrees/` (each clean, its branch kept and already on the site's `main`); the rehearsal's builds in `reports/2026-11-23-labak-rehearsal/` (the review's copy of the site with its `node_modules` and `.next`, and three build outputs; the videos, comparisons and logs kept); the slot 1 stack stopped with `pnpm db:stop` (data kept) and OrbStack left off, as it was. Free disk 4.0 → 7.2 GB.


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

## Stage 11 done (2026-11-23): the handbook

- **Filed** in the LABAK workspace, `drafts/2026-11-23-handbok-vefstjorn/`: `Handbok-vefstjorn-labak.pdf` (A4, 35 pages, „þú"), its source `handbok-vefstjorn.md`, and `handbok-myndir/` (16 screenshots). The draft with its English note was removed, as DLD's was. One correction while setting it: the order example's doubled quote mark („„Heiti félagsmanns“ …“) now quotes the editor's message as it appears (`is.ts`): „Bakarameistarinn“ er nú í sæti 3 af 12.

- **Deployed 2026-11-23 on Einar's word ("Yes, both"):** Hub #110 (the empty-line fix; `production` `cf08ed4..76f1ad4`) and the site's focal point (`cms/focal-point`, independently reviewed: PASS, one Minor, no test of the home-page cake's position; site `main` `c29c5b8..79dcdda`). All three Vercel projects Ready; the sites answer 200. Today's content has no focal points, so the site renders as before until one is set.
- **Einar's live check (2026-11-23):** a focal point set on a news image and an article ending with an image clicked into: "**Done, it works**".

- **Einar approved the handbook (2026-11-23):** "**Approved, make PDF**".

### 2026-11-23: no `noindex` on staging

Asked whether labak.litljomi.is should be `noindex` until the invitation: "**lets not waste time on indexing rules. skip it.**" The site stays as it is; nothing to do.

### 2026-11-23: the handbook's open points

Asked four questions on the draft, Einar answered:
- The focal point: "**Site uses it (Recommended)**" — LABAK's site is changed so its images respect the focal point; the handbook then describes it as working.
- A cake's „Lýsing" and „Tengd frétt" (not shown on the site): "**dont mention it in the handbook**".
- Rich text ending with an image gaining an empty paragraph: "**Fix it now (Recommended)**" — a Hub editor fix before the invitation; the handbook's passage about it is then removed.
- The form: "**PDF, singular (Recommended)**" — an A4 PDF addressed to „þú".


- **Draft** in the LABAK workspace, `drafts/2026-11-23-handbok-vefstjorn/` (Icelandic, about 7,000 words, 15 sections, 16 screenshots from local slot 1 loaded with the real export and a local copy of the site at `c29c5b8`; placeholder editor address). Built from DLD's approved handbook, checked against `is.ts`, the module's labels and the changelog: 382 quoted strings, 160 distinct exact, 17 explained, none unmatched. Read and approved by Einar (above).
- **Found while writing it:** LABAK's site crops every image at its centre (the focal point the editor offers isn't used); the site doesn't show a cake's „Lýsing" or „Tengd frétt"; rich text ending with an image gains an empty paragraph when clicked into (platform STATUS.md, "Open"); the link field's help names DLD's path (platform, frozen). **The export's manifest predates `member` version 2:** its five old manager titles must go through the module's transform before any re-import (the handbook's local run did that on a temporary copy).

## Stage 10 done (2026-11-23): the copy batch

- **PR #109** (`fce5eb3`, head `949d23d`, `Review: PASS 949d23d`, CI 7/7): „Aðalmynd", „Núverandi formaður", and `member` at schema version 2 with a transform `1 → 2` mapping „Framkvæmdarstjóri" to „Framkvæmdastjóri". Rehearsed first on local slot 1 (import with the old module, the new build, `migrate-drafts`, publish). Deployed on Einar's word (`production` `9d3d3ce..cf08ed4`); Einar ran `migrate-drafts`: 12 migrated, 0 reported; checked: all 12 drafts at version 2, the five corrected, nothing else changed. Einar published the 12 members (12 requests committed, releases 48–56; release 52 failed at its snapshot on the worker's statement timeout during the busiest minute and its requests went out in 53, nothing reached the site wrong; platform STATUS.md, "Open"). **Checked live:** release 56 holds the five as „Framkvæmdastjóri", the other seven „Meistari"; labak.litljomi.is `/um-felagid` and `/` show the new spelling and none of the old; every new delivery notify and live ok.
- **The site's types** for the new value: `cms/copy-batch` (`c29c5b8`, one commit on `46df5b5`) pushed to the site's `main` on Einar's word ("please push it"), 07:39 UTC; Vercel Ready on `c29c5b8`; every page 200 on release 56, the new spelling on `/um-felagid` and `/`, the old one nowhere.
- **Einar on release 52:** "**the reason behind the failures is because i published all 12 members at the same-ish time...**"

### 2026-11-23: the copy batch (stage 10)

Asked four questions on `copy-batch.md` (Hub `31b8101`), Einar answered:
- News main image: "**„Aðalmynd\" (Recommended)**" — the field `image` of `news` becomes „Aðalmynd".
- Board chairman: "**„Núverandi formaður\" (Recommended)**" — the field `chairman` becomes „Núverandi formaður"; the list items stay „Formaður".
- Manager titles: "**Change to „Framkvæmdastjóri\"**" — over keeping LABAK's spelling „Framkvæmdarstjóri". A correction of client copy, on Einar's word (A15 otherwise holds): the stored value changes, so `member` goes to schema version 2 with a transform, and five published members change on the site.
- The rest: "**Approve all as listed**" — the other 51 editor strings and the site's „Sími" and „Heimilisfang", exactly as in `copy-batch.md`.

## The import account removed from the tenant (2026-11-23)

- **Einar** ran `provision remove-editor` for `+labak-import` (user `c2076bf9…`) on `labak`, 06:43 UTC (runbook §5, "Revoke an editor"). **Checked:** the account has no membership left; `labak` has one member, Einar (editor); the audit log holds `system.membership.removed`, target `c2076bf9…`; the 97 entries are still published. The Auth account stays, as the runbook intends (it is the recorded author of the import); with no membership it can change nothing.

## Stage 9.5 done: `labak-hub` retired (2026-11-23)

- **Einar**, after the read-only checks (no site record, no Hub code and no CMS delivery depended on it; the project held only stale variables and still watched the site repository): deleted the CNAME `labak-hub` in the `litljomi.is` zone at ISNIC, then the Vercel project `labak-hub`.
- **Checked:** ISNIC's nameserver answers NXDOMAIN for `labak-hub.litljomi.is`; the project is gone from the team (`labak-hub.vercel.app` 404); labak.litljomi.is (its CNAME unchanged), vefstjorn.is, dld.litljomi.is and demo.vefstjorn.is answer 200; `hub-integration` stays on GitHub at `376402b` (A1), the site's `main` and the rollback tag unchanged.

## Stages 9.3 and 9.4 done: technical completion (2026-11-23)

- **9.3:** the Vercel project `landssamband-bakarameistara` linked (`~/vercel-link/landssamband-bakarameistara`); Einar set `CMS_TENANT`, `CMS_DELIVERY_BASE_URL` and `CMS_MEDIA_HOST` in Production (and in Preview for `cms/integration`, which the project's Ignored Build Step makes moot: only `main` builds from Git). The site branch pushed (`9df959c`); a CLI preview deployment of it against production's release 45 was Ready (77 pages, 64 articles); a first try without the variables stopped at "CMS_MEDIA_HOST is not set", as it should. On Einar's E4, his `connect-site.sh` (LABAK workspace, `reports/2026-11-23-site/`): the site record for `https://labak.litljomi.is` with its webhook secret and preview URL, the preview secret, and in Vercel `CMS_WEBHOOK_SECRETS`, `CMS_PREVIEW_SECRETS`, `CMS_PREVIEW_BASE_URL` (no secret printed).
- **9.4:** rollback tag `pre-cms-2026-11-23` at `aec9f95`; `cms/integration` merged into the site's `main` as `46df5b5` (05:55 UTC); Vercel Ready about 40 s later. Checked live: every page 200 on release 45 with its entry markers; an unknown article a real 404 (its HTML body is empty until JavaScript runs, runbook §2 open question 1; no article marker on it); the PDF; an unsigned revalidation 401; **all 117 old addresses as legacy-urls.md says** (115 × 308 to a page answering 200, 2 × 404). The site record received release 45 on its first delivery, live check ok; of the 97 imported entries, contact was confirmed by release 45's own delivery (the release the site received first), 95 by the sweep (10 a minute, each on its first attempt, 05:56–06:06 UTC, none republished); and „Hvað fæ ég fyrir minn snúð?" is the article Einar then published, confirmed through its own releases (46, 47), and its import-time check row stays "pending", never claimed, by design (the worker checks only an entry whose newest request is the imported one). Einar published the article without a change, previewed a draft change and restored and published it again: releases 46 and 47 (data identical to the import), delivered and confirmed live; preview opened the draft on the site.
- **Technical completion** (PLAN §1): the site on `main` reads the CMS on production, every page checked, a publish reaches "Birt á vef". Next: 9.5 (retire `labak-hub`, Einar), the copy batch (stage 10), the handbook (11), then the email, invitation and walkthrough (12–14, Einar), and the leave-behind (15).

### 2026-11-23: E4

After the trial build of `cms/integration` against production was Ready (77 pages, release 45), asked "E4: go ahead with the site record, secrets and the merge of cms/integration into main?": "**Yes, go ahead**". Rollback tag `pre-cms-2026-11-23` at `aec9f95` pushed to the site repository.

## Stage 9.2 (the import) done (2026-11-23)

- **Run by Einar** in his terminal, as a separate import account with no authenticator (a `+labak-import` alias of his own address, invited with `provision editor` 04:15). Dry run: no problems. First batch (`--first-batch-only`): 124 files uploaded with thumbnails, 97 drafts, cakes and members put in the manifest's order, 9 entries delivered in releases **13**, 14 and 15 (+23 s, +85 s, +136 s); checked at the source before the rest. The rest: 88 entries in releases 16–45, ending 04:55 UTC, about 30 minutes.
- **The full run's report failed to write** (`FAILED: unexpected error`): the coordinator had given `--report` a folder that didn't exist; the CLI prints an unexpected error by its kind only. Everything before it had completed. The folder created, the same command run again as the resume: it wrote nothing (still 97 requests, release 45, 97 revisions) and reported **`differences: 0`**, the order of both types "already in the manifest's order".
- **Checked at the source:** 97 entries published (news 64, cake 19, member 12, board, contact), 124 files; the public pointer names release 45, which holds them all, cakes 2023 first; all 124 image addresses answer 200; no site record yet, so entries read "Enginn vefur tengdur" as planned. DLD (release 33) and demo (47) unchanged; dld.litljomi.is, demo.vefstjorn.is, vefstjorn.is and labak.litljomi.is answer 200. The ledger and report are in the LABAK workspace (`reports/2026-11-23-labak-export/`, `reports/2026-11-23-labak-import/`).

## Stage 9.1 (E3) done (2026-11-23)

- **Einar's word:** "**Yes, run E3**", after the statement, its counts, the no-backup consequence for the test files and the storage step were put to him.
- **Run** by the coordinator through the Supabase MCP (Einar's ruling of 2026-11-22), 03:58 UTC: a read-only pre-check (all true), then one guarded transaction, committed. Rows removed, each exactly as expected: the published entry's link 1; site entry checks 0; site deliveries 12; publish requests 9; revision refs 6; draft refs 8; revisions 6; drafts 10; entries 10 (the 8 test news and the empty Stjórn and Tengiliðaupplýsingar singletons opened on production after the deploy); files 9; the `labak-hub` site record 1 and its Vault secret 1. Rehearsed on the local stack first (rolled back, then committed). The statement and inventory are in the LABAK workspace (`reports/2026-11-23-e3/`).
- **Checked after:** `labak` holds 0 of every deleted kind; kept: the tenant (active), 1 membership, releases 1–12 (the next is 13), 74 audit rows. DLD's and demo's counts and release pointers (33, 47) unchanged; Vault 5 → 4; dld.litljomi.is, demo.vefstjorn.is/events, vefstjorn.is and labak-hub.litljomi.is answer 200. The 18 private originals and thumbnails were gone within a minute (the sweep's orphan clean-up). Left then: one public copy of the test article's image, which Einar deleted in the dashboard the same morning (checked: the dashboard left only a `labak/.emptyFolderPlaceholder` there), and the old bundles under `delivery/labak/`, since removed by retention.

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

Nothing is open for LABAK in this session.

1. **Stages 12–14, on hold** by Einar's word ("Rulings"): the email, the invitation, the walkthrough. A new session resumes them from [START.md](START.md), which lists what is prepared, what remains and what each step depends on.
2. **Findings for the Hub, not blocking LABAK** (platform STATUS.md, "Open"): the release 52 follow-up (a burst of publishes saturated the database); the client site regions (`iad1`, Einar's decision); the import CLI's report-folder error; `migrate-drafts` has no `--local`; a superseded entry-check row stays "pending"; „Endurheimta" on the live version leaves "Óbirtar breytingar"; replacing a main image keeps the old alt; the link field's help names DLD's path.
