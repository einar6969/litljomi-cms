# DLD onto the Hub: status

The living record of DLD's onboarding. Rulings are Einar's words. Checked means checked at the source on the date given. **The platform** (production, the deploy log, the editor changelog) has its own record: [docs/platform/STATUS.md](../../platform/STATUS.md).

| | |
|---|---|
| Last updated | 2026-12-08, the Hub's latency closure (the publishing bullets at the top of "Today"); the rest as of 2026-11-17, coordinator session #4 |
| Where things stand | **The CMS feeds `dld.litljomi.is`; Einar can edit at vefstjorn.is. DLD's own editors are not invited yet.** WP1 to WP6 done. Nothing is running. |
| Next action | **Waiting for DLD's reply.** Einar sent the one email on 2026-11-17, with the handbook attached; DLD's first editor was invited the same day (link valid 24 hours, not yet accepted at 06:20 UTC). The walkthrough is the meeting DLD proposed, after Elisa is back; the second editor is invited then. **WP9 is done except the parts that wait for the walkthrough** (merged 2026-11-17). |
| Coordinator | Session #4 runs both tracks, the editor and platform work and this onboarding, kept apart: this file for DLD, the platform record for the rest (Einar, 2026-11-17). |
| Rule | Einar, 2026-11-16: „its important to not get lost in small edge cases." Stay on the goal; do not raise parked items unless he does. |

## Today (2026-11-17, checked at the source; the publishing bullets first are 2026-12-04 to 2026-12-08)

**Live**
- **Publishing latency initiative closed (2026-12-08, decisions 77 and 78; Hub `docs/plans/2026-12-08-publish-latency-closure.md`).** This site reads the release from Storage's origin route (SDK 0.3.0) and runs in `fra1`; Phase 4 stops the CDN poll for it, Phase 5 and R13 changed the CMS only. **Acceptance monitoring (R12) closed on 2026-12-08 (decision 79)** on genuine editor activity: DLD's editor made the first 10 publishes after the move on 2026-12-04 (15:34–17:42 UTC), request → live median 4.8 s, p90 7.4 s, max 11.3 s, all 10 confirmed live, against ≤ 10 s, ≤ 15 s and no failures. Also settled by decision 79: the handbook's publishing-time paragraph has Einar's new wording in its Markdown source; the PDF is rebuilt before sending, and it is not sent yet (DLD workspace `docs/open-items.md` LB-25). The site README's `regions` line waits for the next site change (LB-26).
  - Earlier wording of this bullet (2026-12-04): **Publish latency initiative closed (2026-12-04, decision 77).** Phase 4 (Hub #131) stops the background CDN poll whenever every site answers `pointer: "origin"`, which this site does. Nothing changes on the site. **Still open, as operations: acceptance monitoring** (Hub `docs/king/OPEN-ISSUES.md`, R12). Over the first week or first 10 editor publishes: median ≤ 10 s, p90 ≤ 15 s from request to „Birt á vef“, and no staleness failures. DLD's editors publish most days.
- **Functions in Frankfurt (2026-12-04):** site `main` = `e5f0c8d` (`vercel.json` `"regions": ["fra1"]`, a commit of its own; tag `pre-fra1-2026-12` → `82094a7`); `x-vercel-id` on function routes `fra1::fra1`. Three sequential unchanged republishes after it: see Hub `docs/plans/2026-12-04-phase3-rollout.md` §9 (cold and warm, 3.1–6.0 s request → live).
- **SDK 0.3.0, publishes live in seconds (2026-12-04, publish latency Phase 3, on Einar's word: "Approved. Proceed with Phase 3 as proposed").**
  - The site `einar6969/dld` `main` = `82094a7`: the merge of `cms/sdk-0-3-0` `f5419dc`, which re-vendored the SDK only, from Hub `f2b4bf1`. Independent review: PASS. Rollback tag `pre-sdk-0-3-0-2026-12` → `8238bca`.
  - Vercel production Ready at 01:48:38 UTC. `/`, `/verk`, `/frettir`, `/thjonusta` and the project pages answer 200.
  - Three unchanged republishes (Einar signed in; „Landmannalaugar“, „Laugavegur“, „Norrænahúsið“, entries with no pending changes):
    - Releases 139–141 were confirmed live in 10.86, 5.42 and 5.19 s. The first was a cold function on the new deployment.
    - The origin route named each release at 0.35–0.47 s.
    - The site answered `pointer: "origin"`, with one notification each and no resend.
    - Before this, a DLD publish took a median of 59.4 s.
  - Functions ran in `iad1` at this step; they moved to `fra1` the same day (the bullet above; Hub `docs/plans/2026-12-04-phase3-rollout.md` §7).
- **Wave 2 content model, deployed 2026-12-03 with #114** (production `628c9c6`; #112): `lead` and `heroVideo` on project and news, and two singletons, `services` („Þjónusta – tengd verk“, eight lists of up to three projects) and `site-images` („Myndir á vefnum“). Additive: no migration, no version bump. Landed with `cms/trash` through the integration PR #114. Field keys are final and DLD's site is coded against them; the 16 labels were approved by Einar on 2026-12-03 ([#112 comment](https://github.com/einar6969/litljomi-cms/pull/112#issuecomment-7368684696)). See [content-model.md](content-model.md) 3.1, 3.2, 3.6, 3.7.
- The platform: `production` = `2c45651`, details in [docs/platform/STATUS.md](../../platform/STATUS.md). **The editor has changed since the handbook's screenshots** (PRs #95 to #104, each in that record's editor changelog). Einar's three last editor changes are live since 2026-11-17: the account page (the sidebar's „Skrá út" is now on it; the handbook's §1 and its sidebar screenshots are wrong), the share image, and the new emails (the hosted templates applied the same day; Einar's real-mail check passed). The handbook has since been reworked and re-shot against the frozen editor.
- Site `dld-is` `main` = `98d28e5` since 2026-11-17 (five site changes DLD asked for, a local run; `4b99e13` before) (Vercel project `dld`, serves `dld.litljomi.is`). Rollback tags: `pre-sdk-0-2-3-2026-11`, `pre-focal-2026-11`, `pre-preview-fix-2026-11`, `pre-links-2026-11`, `pre-cms-2026-11`.
- Tenant `dld` (`a98c9da1-8c8e-45cc-ac96-03c016af94ef`), site `17a3d252-8cad-4ebf-b264-ba44c0b88f1b`: **release 33** is current (31 until Einar's two publishes of Forsíða on 2026-11-17); 62 published entries (40 projects, 18 news, 2 people, `home`, `contact`), none with changes waiting; 227 listed library files (not re-counted). `dld.litljomi.is` and `vefstjorn.is/login` answer 200; the sitemap lists 64 URLs.
- **Live confirmation, checked 2026-11-17:** releases 24 to 31 were each delivered and confirmed by the site, and **all 62 entries are confirmed live** for their current version (Einar, 2026-11-17: accepted). Most carry a row in `cms.site_entry_checks`, which holds only entries whose release was delivered before the site was connected (release 22 was the first the site received); `home` (release 22), `ingolfstorg` (24) and `contact` (25) were published after that and are proved by their own release's delivery. Seen in the editor, signed in, on 2026-11-17: each of the three reads „Birt á vef".
- **Releases 26 to 31 were all Einar's**, on his test draft „test 1234567" (a project), times UTC on 16 November: published 18:07 (26), unpublished 18:09 (27), published 20:56 (29), unpublished 20:58 (30). Releases 28 (18:11) and 31 (21:00) have no publish request: they are the housekeeping releases of `docs/architecture.md` §7.2, built after each unpublish, the same size as the one before (31 and 30: 267,097 bytes each). At 18:06 Einar also moved „Fang bekkir við Goðafoss" in the Verk order, down one place and back to the top; its place is unchanged (first).
- **No draft on the dashboard.** Einar's „test 1234567" (project, entry `d0903623-a5d5-4519-8e84-ffd33187a9bc`, published and withdrawn twice in releases 26 to 30) was archived through the editor on 2026-11-17 at 01:54 UTC, on his word („archive it through the editor, the supported way, not with SQL"). A delete was not possible without removing its 2 revisions and 4 publish requests, which he ruled out. Checked after: gone from the overview, release 31 still current, `dld.litljomi.is` answers 200.
- Members of `dld` (checked 2026-11-17, 06:20 UTC): three. Einar's account; a second account of Einar's, invited 06:15 UTC and signed in at 06:16, **kept on purpose** (Einar, 2026-11-17: „my second account in tenant dld is deliberate"; not to be raised again); and **DLD's first editor, invited by Einar at 06:17 UTC, not yet accepted**. Her link lasts 24 hours. The import-only account exists with no membership.
- Packages: SDK 0.3.0 (from Hub `f2b4bf1`, 2026-12-04), rich-text 0.2.2 (vendored in the site; 0.2.3 from Hub `67acb88` before).
- Shipped on the platform since 2026-11-13, all generic: A7, A11, A12, L1 to L6, the import command with order and thumbnails, „Litljómi vefstjórn" (interface and the six hosted email templates), the help dialog, root-relative links, preview in a new tab, the preview-refused message, the live reconciliation (`cms.site_entry_checks`), the SDK read timeout. On the site: CMS source only, link hardening, tolerant drafts, focal point.

**On hold at Einar's word (do not start)**
- **The freeze: called on 2026-11-17** ("I call the freeze. Start WP7 by PLAN.md's steps."), so the handbook rework below is no longer on hold. His earlier words, 2026-11-17: „It starts when I say, not now: I still have editor changes to make. Until then every editor-visible change gets its changelog line and the handbook is not reworked. When I call the freeze: rework the handbook's text, re-shoot all 14 screenshots (don't triage them), fix the walkthrough checklist and invitation steps, then my approval, the email, E7." The line itself: PLAN.md, „The freeze".
- **The handbook:** no longer on hold: approved and filed on 2026-11-17 (below).
- **The email to DLD:** `drafts/2026-11-16-e7/postur-til-dld.md`; decisions in `akvardanir-fyrir-einar.md` (three left: captions included or extra; mention Icelandic-only interface; when to send). Still true to today's editor (checked 2026-11-17). The 13 November meeting did not take place.
- **E7:** inviting DLD's editors and the walkthrough (`bodsferli-e7.md`, `kynning-gatlisti.md`). Both carry stale labels: PLAN.md WP8.
- **WP9**, the leave-behind docs. Einar, 2026-11-16: „no, dont start WP9 yet, but you may start The clean-up: the finished Hub and site worktrees, merged branches (keeping cms/converter), and disk."

**Open, on the path:** DLD's reply to Einar's email of 2026-11-17, then E7's remaining part: the second editor's invitation and the walkthrough, after Elisa is back. WP7 is done (the handbook approved and filed; not final until the walkthrough if DLD change their categories). WP9 is done except its walkthrough parts.

**WP7 is done: the handbook is approved and filed (2026-11-17).** Einar, in the side session: „Approved, file it". It is in the DLD workspace's `drafts/2026-11-17-handbok-vefstjorn/`: `Handbok-vefstjorn-dld.pdf` (A4, 37 pages, the version to send), `handbok-vefstjorn.md` (the source) and `handbok-myndir/` (15 screenshots). The old paths `drafts/2026-11-13-handbok-vefstjorn-DRAFT.md` and `drafts/handbok-myndir/` no longer exist. Not sent to DLD. Einar ruled on the two points the side session left open (Rulings, 2026-11-17): no warning about the archive in the handbook, one line in the walkthrough checklist instead; „Þjónustan" becomes „Þjónusta" in §4.9 and §14 and the PDF is rebuilt.

**How steps 1 to 3 went (side session, 2026-11-17)**
- Handbook (`drafts/2026-11-13-handbok-vefstjorn-DRAFT.md`): 21 changes, each tied to a changelog row (#96, #97, #100, #103, #104). New passages for Einar to read closely: the subsection „Aðgangur: skipta um lykilorð og skrá út" in §1, the cloud's description in §3, the phone's bar, the list's filter and row shortcuts, the written-out link in the emails, „Skrá út" in the lapsed-session notice, and two optional lines (browser tab titles; the slug in an entry's address).
- Screenshots: all 14 replaced in `drafts/handbok-myndir/`, from local stack slot 1 loaded with DLD's export (62 entries, 227 files, no differences) and a local copy of the site; the editor's address in them is the placeholder `nafn@dld.is`. Five are taller than before because the top bar with Skýið is now in frame; 09 was taken at 1440 px.
- `kynning-gatlisti.md` and `bodsferli-e7.md` fixed (the clean overview, „Birt á vef", the unpublish question, „Aðgangur", the invitation mail as it is now; every `provision` command matches the code).
- The string check: 321 quoted strings, 285 exact, the rest explained; nothing newly quoted is missing from the sources.
- `postur-til-dld.md`: its body is still true; one stale line in its notes for Einar (the handbook no longer says „nokkrar sekúndur").
- The account page's screenshot was added in the side session at Einar's word: 15 images now, renumbered in order (the account page is `skjamynd-02.png`, the former 02 to 14 are 03 to 15; the handbook's 15 references match, checked 2026-11-17). The side session's report keeps the old numbers, with a mapping at its end.
- For Einar to decide: „Þjónustan" in §4.9 and §14, where the site says „Þjónusta" (older than this rework).
- Seen in the editor on the way, nothing changed (frozen): „Á vefnum núna" stays under „Fyrri birtingar" after an unpublish until a reload; some list rows are a line taller than their text; under about 1400 px the status buttons push „Sía" to its own line; „Slóð afrituð" is read to a screen reader only (the button shows a check).
- The full report and the backup of the old files are in the side session's notes and scratchpad (the scratchpad does not survive a reboot).

**The video test on production (2026-11-17, on Einar's word; nothing published)**
- A throwaway project draft „Prófun myndbands (má eyða)" (entry `fd618068-7a7b-481b-9744-e14602608a68`, slug `profun-myndbands-ma-eyda`) made in the live editor: one image picked from the library (`samkeppni-um-hlemmsvaedi-01.jpg`), one video (`https://vimeo.com/366858416`, read back by the editor as „Myndband á Vimeo: 366858416"), the title „Prófun myndbands" and a still uploaded for it (`profun-myndband-kyrrmynd-ma-eyda.jpg`, asset `89d4abda-8d80-462f-8af8-8e7dde77535e`, a grey 1280×720 card). It saved („Vistað").
- „Forskoða" opened the draft on `dld.litljomi.is/verk/profun-myndbands-ma-eyda` (in the same tab; the browser pane blocks new ones): the still with its play button, no request to Vimeo before the click, and after it the Vimeo player with the video. No console error.
- The draft was then archived through the editor (04:47 UTC). Checked after: no publish request and no revision for the entry, 62 published entries, the overview reads „Vefurinn þinn er uppfærður.", the latest release unchanged by the test.
- **The still image is archived** (2026-11-17, on Einar's word, „Yes, archive it"). The editor has no way to archive a library file, so it was one statement on one row, guarded by id, tenant, file name and `archived_at is null`: `update cms.assets set archived_at = now()` for `89d4abda-8d80-462f-8af8-8e7dde77535e`. It returned exactly that row and wrote one audit event, `system.asset.archived`. Checked first: the file was used only by the archived draft and by no revision. Checked after: 229 assets, 2 archived (this one and `profun-thungamidja.jpg`); an md5 over every other asset row is identical to before (`95ec7906…`); release 33 still current; 62 published entries; the draft still archived with no publish request; `dld.litljomi.is` answers 200 and the draft's address answers 404.
- **Release 33 is current**, not 31: Einar published Forsíða twice on 2026-11-17 (release 32 at 03:32 UTC, 33 at 03:34 UTC), both delivered and confirmed live. Seen while checking the test.

**DLD had already replied (found 2026-11-17)**
- DLD answered Einar's last email on 12 November; he found it on 17 November. It is in the DLD workspace's email history (the newest message of the site thread). Its contents stay in that workspace, not here.
- It asked for five changes to the site. They are built and live on `dld.litljomi.is` (site `main` `98d28e5`), through a local metaprompt run verified from the Cowork session, not through the Hub. No editor change; the freeze stands.
- DLD will rework the project categories themselves and proposed meeting when Elisa is back. That meeting is the walkthrough.
- Einar does not answer it separately: its answers go at the top of the one email („Vefstjórnin er tilbúin"). The draft and its source are in the DLD workspace's `drafts/2026-11-16-e7/` (`postur-til-dld.md`, `5-svar-vid-posti-36.md`). Einar sends it himself.
- The draft is written (2026-11-17), after Einar's six decisions („Yes, all six") and two additions (only DLD's message quoted beneath; the English answer kept to what the offer says). Every claim in it was checked against its source: the live site for the five changes and the works' titles, the offer for the English option. Its notes, facts table, decisions file and the folder's README are in line. Einar read it on 2026-11-17: „Reads right". **He sends it himself; not sent yet.**
- **Risk: the handbook is not final until the walkthrough.** Its text and screenshots name today's categories. If DLD's clean-up changes the categories before the walkthrough, those passages and screenshots need redoing and the PDF rebuilding.
- The DLD workspace's own records were updated from the Cowork session; the coordinator leaves them alone.

**Changes of plan on the email, later on 2026-11-17 (Einar)**
- One of DLD's two editors is to be invited before the email goes, not at the meeting; the other when she is back. The email no longer asks who gets access, and the handbook goes with it as an attachment. This reverses his earlier „access stays with the meeting" and „nothing on E7 until DLD reply" for that one invitation. Not done yet: the invitation is his command to run; the email is his to send.
- He raised the hosted link lifetime to 24 hours so an invitation survives until it is read (platform record, „Open"). The handbook's two sentences that said one hour are being changed and the PDF rebuilt before he attaches it.

**The email is sent (Einar, 2026-11-17: „email is sent")**
- Sent by Einar himself, as a reply to DLD's message of 12 November, with the handbook PDF attached and the vefstjórn section shortened because of it. Its text is in the DLD workspace's draft; filing it in that workspace's email history is the Cowork session's.
- Asked of DLD in it: which works to show under two service sections, the category clean-up to go over together, whether captions and credits should show, and a day to meet.

**Open for after the walkthrough (Einar, 2026-11-17; do not build now)**
- A guard that refuses to publish an archived entry, in the database and in the editor. Today „Birta" can be pressed on an entry opened from the „Í skjalasafni" list; the release leaves it out, so nothing shows on the site.

**Parked (one line each; not to be raised unless Einar does)**
- Outage case 2: a never-rendered page answers 500 if storage is unavailable right after a publish; a site error page is the likely fix; no proposal written.
- B1, removing media files: proposal in `docs/plans/2026-11-16-proposal-media-removal.md`; the test image `profun-thungamidja.jpg` (asset `8a0defb0…`) stays archived (hidden) in `dld`'s library until then.
- Content-aware „Breytt eftir birtingu" (the label is „Óbirtar breytingar" since PR #97): proposal in `docs/plans/2026-11-16-proposal-content-aware-status.md`.
- Firefox and Safari: preview in a new tab untested there.
- Two rare preview cases still reach the site's error page (a draft linking to an unpublished entry; a draft missing only its address).
- A path or `https://dld.is/…` link inside a formatted paragraph is a plain link, not rewritten (Hub renderer).
- The contact form on the site still sends nothing: a gate for the `dld.is` launch, not for this.
- The switch to `dld.is`: no date; redirect map from `src/content/data/legacy-paths.ts`, the two noindex switches, `siteConfig.url`, the CMS site's base URL.
- Captions and photographer credits: stored, not shown; DLD to say where.
- The nine conflicts between the two operating modes listed in the DLD workspace `CLAUDE.md`: Einar's to settle.
- Root `tsconfig.json` brace globs make `pnpm typecheck` skip `apps/demo-site` (found by the timeout's builder).
- `dld`'s archive holds seven entries: five test entries left by the earlier sessions' checks, all titled „Prófun … (má eyða)" (three projects, a person, a news post; never published), Einar's untitled empty draft, and his „test 1234567". **It is not cleared before the walkthrough** (Einar, 2026-11-17). An archived entry never reaches the site, published or not: `api.worker_release_snapshot` takes only entries with `archived_at is null`. `profun-tengla-ma-eyda` has one publish request row (a refused publish, `failed_validation`), so it could not be deleted under his condition that no publish request is removed; the other four test entries and the empty draft have no revision or request (checked 2026-11-17).

---

## The handbook after H2, the trash (PR #113 via #114, deployed 2026-12-03)

Einar approved H2's strings, the merge and the deploy on 2026-12-03: „Approve, merge, deploy“. Einar confirmed the design's five points the same day: single pages cannot be deleted; the archive (8 test entries and 2 test images on production) moves to the trash at the deploy and is deleted 30 days later; the migration and the CMS deploy together; „Eyða endanlega“ waits about two hours after a published entry is deleted; the extra grant on deleted ids. Deployed 2026-12-03 07:37 UTC (platform STATUS.md, deploy log): DLD's 8 archived test entries and 2 test images are in „Ruslakarfa“ and are deleted for good after 2027-01-02 07:36 UTC unless restored. The handbook filed as `drafts/2026-11-17-handbok-vefstjorn/` (DLD workspace) is wrong in these places:

- **Contents, item 12** („Að taka efni af vefnum, og skjalasafn“): becomes taking off the site, and deleting.
- **§3, „Stöður í listanum“** (the „Í skjalasafni“ row) and **the filter paragraph after it**: the „Í skjalasafni“ status and filter are gone; the last button reads „Allar“ (was „Allar nema í skjalasafni“).
- **§9, Myndasafnið**, the two lines „Ekki er hægt að eyða mynd úr safninu…“ (in the summary and under „Eyðing“): a file can now be deleted, on its own page („Eyða“) or several at once („Velja skrár“); a file in use is refused with where it is used.
- **§12** is replaced: „Taka af vef“ stays as it is; the „Skjalasafn“ part becomes „Eyða“ (any entry except a single page, published or not; a published one is taken off the site first, automatically), „Ruslakarfa“ in the menu (30 days, „Endurheimta“ brings an entry back unpublished, „Eyða endanlega“, automatic deletion after 30 days, the refusals), and the lines that say an archived entry needs Litljómi's help to come back go.
- **§15** (help from Litljómi): drop the archive case if it names it.
- **Screenshots:** none shows the archive; a new one of „Ruslakarfa“ is worth adding. The walkthrough checklist's line about „Í skjalasafni“ (WP8 step 2) changes to the trash: what was in the archive is in „Ruslakarfa“ for 30 days from the deploy, then deleted.

## Log, 2026-11-16 to 2026-11-17 (coordinator session #3)

Session #3 handled only Einar's own requests: the clean-up, then the editor work (PRs #94 to #101). It started none of the onboarding's defined tasks. Its per-PR write-ups moved to [docs/platform/STATUS.md](../../platform/STATUS.md) on 2026-11-17; what follows is the rest of this file's top as session #3 left it, verbatim.

*(was the top table)*

| | |
|---|---|
| Last updated | 2026-11-16, coordinator session #3 (clean-up done) |
| Where things stand | **The CMS feeds `dld.litljomi.is`; Einar can edit at vefstjorn.is. DLD's own editors are not invited yet.** WP1 to WP6 done. Nothing is running. |
| Next action | Einar's, all three on hold at his word: approve the handbook, send the email to DLD, E7 (invite editors, walkthrough). WP9 waits for his word too (2026-11-16). Einar has edits of his own to discuss. |
| Rule for session #3 | Einar, 2026-11-16: „its important to not get lost in small edge cases." Stay on the goal; do not raise parked items unless he does. |

*(was "Today")*

**Today, as it stood on 2026-11-16 (checked at the source at handoff unless marked)**

**Live**
- Hub `main` = `70e7349` (PR #101) or a docs-only descendant; `production` = `70e7349`; no open PR. 51 migrations applied (matched after `20261116120000`; not re-listed at handoff).
- *(the per-PR write-ups for #94 to #101: moved to the platform record)*
- Site `dld-is` `main` = `4b99e13` (Vercel project `dld`, serves `dld.litljomi.is`). Rollback tags: `pre-sdk-0-2-3-2026-11`, `pre-focal-2026-11`, `pre-preview-fix-2026-11`, `pre-links-2026-11`, `pre-cms-2026-11`.
- Tenant `dld` (`a98c9da1-8c8e-45cc-ac96-03c016af94ef`), site `17a3d252-8cad-4ebf-b264-ba44c0b88f1b`: **release 25** is current; 62 published entries (40 projects, 18 news, 2 people, `home`, `contact`), 227 listed library files, all confirmed live. `dld.litljomi.is` and `vefstjorn.is/login` answer 200.
- Packages: SDK 0.2.3, rich-text 0.2.2 (vendored in the site from Hub `67acb88`).
- Members of `dld`: Einar's account only. The import-only account exists with no membership.
- Shipped on the platform since 2026-11-13, all generic: A7, A11, A12, L1 to L6, the import command with order and thumbnails, „Litljómi vefstjórn" (interface and the six hosted email templates), the help dialog, root-relative links, preview in a new tab, the preview-refused message, the live reconciliation (`cms.site_entry_checks`), the SDK read timeout. On the site: CMS source only, link hardening, tolerant drafts, focal point.

**On hold at Einar's word (do not start)**
- The handbook's final approval. Draft: DLD workspace `drafts/2026-11-13-handbok-vefstjorn-DRAFT.md` with `drafts/handbok-myndir/` (14 screenshots). Not filed; after approval it moves into its own dated folder under `drafts/`.
- The email to DLD. Draft: DLD workspace `drafts/2026-11-16-e7/postur-til-dld.md`; decisions in `akvardanir-fyrir-einar.md` (three left: captions included or extra; mention Icelandic-only interface; when to send). The 13 November meeting did not take place.
- E7: inviting DLD's editors and the walkthrough (`bodsferli-e7.md`, `kynning-gatlisti.md` in the same folder).

**Open, on the path**
- WP7: copy batch 2 is approved, built and deployed; only the handbook's approval remains (on hold).
- WP8: E7 (on hold). Before the walkthrough: add one video through the live editor on a throwaway draft; nobody has yet.
- WP9: leave-behind docs for the next client. **Einar, 2026-11-16: „no, dont start WP9 yet, but you may start The clean-up: the finished Hub and site worktrees, merged branches (keeping cms/converter), and disk."**
- Clean-up, done by session #3 on 2026-11-16, checked at the source:
  - Worktrees: the Hub and the site each have only their main checkout (six Hub and two site worktrees removed, none had uncommitted work).
  - Local branches: every branch merged into `origin/main` deleted in both repositories. Kept: `cms/converter` in the site; in the Hub three local branches that were never merged (`acceptance/m2-m3`, `chore/acceptance-breaking-schema`, `probe/dld-shape`).
  - Remote branches: the permission check refused the coordinator's `git push origin --delete`, so Einar ran the two commands himself (25 Hub branches, 27 site branches, all merged into `main`). Checked: the Hub has only `main` and `production`; the site only `main` and `cms/converter`.
  - Disk: 6.8 GB free at the start, **13 GB free** after. Freed by clearing the npm cache, pruning the pnpm store (1.5 GB), removing two Supabase images the CLI no longer pins (`postgres:17.11.0.004`, `storage-api:v1.82.1`; the pinned ones stay, so no re-pull) and clearing session #1's and #2's scratchpads. The import export is kept in the DLD workspace's `reports/2026-11-13-dld-import/export/`, with the same manifest and media as the scratchpad copies. Kept in session #2's scratchpad (27 MB): `scripts/` (the bypass scripts) and the A8 logs.
  - OrbStack is running (Einar started it); no stack is up. The stack volumes of both slots are kept.

---

## Log, 2026-11-13 to 2026-11-16 (coordinator session #2; history, newest rulings further down)

*(was "Running now (2026-11-13, new coordinator session)")*


State checked at the source before starting: the eight PRs' heads, passes and CI match the table below; `main` = `8676235`, `production` = `b8c702c`; `cms/integration` = `d604687`, `cms/converter` = `aef0cd1`; 7.3 GB free; Docker up, no stack running.

| Lane | How | State |
|---|---|---|
| WP1 | workflow `wf_82725fc6-418` | **Merged:** PR #83 at `3047987`, merge commit `702899f`. `Review: PASS` on that head by the quality reviewer; spec and security passes on `dc6d338` (the one later commit changes three browser specs only). CI green; browser suite 104 passed, 0 failed, `manual-order.spec.ts` included; upgrade rehearsal passed (four migrations in about 49 ms, no lock wait, old worker delivered on the new database, old rows intact). #73 and #76–#82 show as merged |
| WP2 | the coordinator, by the plan's steps | **Deployed 2026-11-13.** Dry-run listed exactly the four files, no drops; `db push` applied them; `migration list` shows 50 of 50 matched; `production` fast-forwarded `b8c702c..702899f`. Checked: `vefstjorn` and `vefstjorn-demo` Ready on `702899f`; production still holds 2 tenants, 54 entries, 9 assets, 56 releases, new columns all null; LABAK's site answers 200; security advisors show one warning (leaked-password protection off), nothing from these migrations. A publish on `demo` reached Live: Einar, 2026-11-13, "It reached Live". WP2 is done; it runs once more, with no migration, for the module |
| After landing | workflow `wf_19fbdc34-1ec` | Done. **#84 merged** (`5abd99a`): the library shows „Á vefnum" only once a publish is confirmed live; no new strings; reviewer pass and CI on `6e48aab`. Not yet on production. **PR #71** was brought onto `main` (`4c05f73`), reviewed PASS and CI green, but the reviewer's comment was refused by a permission check, so it is not merged; the next workflow has a reviewer post it. **WP5, first rehearsal:** see below |
| Import fix | workflow `wf_b5edaa02-e89` | **Merged:** PR #85 at `07053d6`, merge commit `d3bf513`. `Review: PASS` and `Security review: PASS` on that head, both posted by reviewers; CI green. The import sets the manifest's order before the first publish request (`api.move_entry`, as the editor), makes thumbnails with the editor's own code, and its report compares order. Runbook §9 gained the publishable key and a local sweep loop |
| Second deploy | the coordinator, by WP2's steps | **Deployed 2026-11-13:** `production` fast-forwarded `702899f..810d4ba` (#84, #85, #71). No migration: the dry run says the database is up to date. `vefstjorn` and `vefstjorn-demo` both Ready on `810d4ba`; `vefstjorn.is/login` and `demo.vefstjorn.is/events` answer 200. Not repeated this time: a publish on `demo` by a signed-in editor (the import's first batch in E4 is the first production publish on this build) |
| WP4, part 2 | the same workflow; brief `metaprompts/active/2026-11-13-cms-source-part2-tier2.md` in the DLD workspace | **Built and passed** at `9f38e39` on `cms/integration` (pushed; `dld-is` `main` untouched at `13f1df0`). All 64 pages and the 404 equal today's build apart from the expected kinds, before and after the old content files were removed. Review PASS, no blocking finding. The site now builds only with `CMS_DELIVERY_BASE_URL` and `CMS_TENANT` set |
| WP4, part 1 | workflow `wf_d9981869-aa7`; brief in the DLD workspace, `metaprompts/active/2026-11-13-cms-source-tier2.md` | **Built and passed** a quality review at `4a8ade6` on `cms/integration` (checked: pushed, `dld-is` `main` untouched at `13f1df0`). The default build is still today's 64 pages. Part 2 waits for WP1, WP3 and WP5 |
| WP7, batch 1 | the same workflow | **Approved by Einar (E1), 2026-11-13:** [copy-batch-1.md](copy-batch-1.md), 114 new strings, 1 changed, 3 that need a decision. Its strings file is identical to `integration/track-a`'s at `dc6d338` (checked by the coordinator) |
| WP3 | workflows `wf_f9bf27b4-089`, `wf_b5edaa02-e89` | **Merged:** PR #71 at `a3044f6`, merge commit `810d4ba`. `Review: PASS` on that head posted by the reviewer; CI green. On production. The model needed no core change |

**WP5, first rehearsal (slot 2, 2026-11-13).** Everything held but the order.

- Tenant `dld` locally: 40 projects, 18 news posts, 2 people, `home`, `contact`, all 62 published; the comparison report shows 0 differences; a second run wrote nothing; with no site connected every entry ends at „Enginn vefur tengdur".
- **227 library files, not 228** (106 MB). 235 image uses; three groups of seven byte-identical Braggi photographs become three files; plus the hero JPEG and two portraits. PLAN.md's "228 images" is the count of project and news image uses.
- **Time:** 21 min 40 s in all, 22 sweeps (three publish requests per sweep, one sweep a minute, as on production). Uploading and registering 227 files took about 6 s locally; hosted storage is still unmeasured.
- **Defect, platform:** the import applied no manual order, so projects and people were delivered reversed, and it made no thumbnails (63 appeared on first view). Both predate A12 and L2 landing. Being fixed in the import command, generically; the rehearsal is repeated with the fix before E4.
- **Runbook §9 gaps** (fixed in the same PR): the local env file needs the publishable key for `import`; locally nothing calls the sweep.
- **The converter moved** to `bb5650f` on `cms/converter` (videos in the Hub's video shape; caption and credit carried). Not reviewed.
- Minor, module: the `home` singleton shows „Án titils" on the dashboard (its preview title is a list).

**WP5, second rehearsal (slot 2, 2026-11-13), with the import fix.** Clean.

- Same counts: 40, 18, 2, `home`, `contact`, all 62 published; 227 files, 227 thumbnails made by the import.
- The delivered order equals the manifest's for projects and people in every one of the 22 releases (39 project moves and 1 person move, made before the first publish request).
- Report: 0 differences, nothing unchecked. A second run wrote nothing (4 s).
- Time: 21 min 50 s; first batch (9 projects) 163 s.
- The export for E4 (manifest, 227 media files) and the rehearsal's reports are in the DLD workspace, `reports/2026-11-13-dld-import/`.

**WP4, part 2, on that tenant.**

- Differences from today's pages, all expected: 663 image addresses (16 of them another file's name for identical bytes, because the library stores identical photographs once); the home slideshow's first slide is JPEG only; the release and entry markers. The Hlemmur video did not move: it was already the last block of its text. Alt texts: all 24 carried.
- Publish, new entry, unpublish (real 404 page) and preview were each seen on the stack; publishes reached „Birt á vef ✓" in about 2.6 s. Production order held: content first, then the site connected.
- The proxy adds about 2.6 ms locally per project or post page. Kept; its cost on Vercel is measured at E5's first preview.
- Removed from the site: the 58 content files, 230 images, the local source. Tracked size 120 MB → 12 MB. `legacyPath` lives in `src/content/data/legacy-paths.ts` (58 entries, each checked against the removed file).
- Not verified: anything on Vercel; the pages by eye with images from the media host (Einar's look). The vendored SDK's recorded source commit is a local merge; it is re-packed from `main` `810d4ba` before E5.
- A post with no project gets no warning: the bundle delivers "no project" and "project unpublished" alike as null.

**E3 done by Einar, 2026-11-13.** Tenant `dld` is on production: `a98c9da1-8c8e-45cc-ac96-03c016af94ef`. Its editors are Einar's existing account and a second address of his made for the import: the import refuses an account with a second factor (found in E4's first attempt, which wrote nothing; the rehearsal's editor had none; now in the runbook). A first invitation went to a mistyped address; its membership was removed the same minute and checked on production (no membership, invitation never accepted). That unused Auth account still exists; deleting it is Einar's call. The import's dry run on production's manifest: no problems.

**WP7, batch 2, ready for E6:** [copy-batch-2.md](copy-batch-2.md), 73 strings (56 from the content model, 17 builder-written), 12 points that need a decision. The handbook draft is in the DLD workspace, `drafts/2026-11-13-handbok-vefstjorn-DRAFT.md`, with 13 open questions and 12 items marked unconfirmed. The site's vendored packages now record Hub `main` (`cms/integration` = `2007fd7`; contents byte-identical).

**E4 done by Einar, 2026-11-16: DLD's content is on production.** Checked at the source by the coordinator:

- Tenant `dld`: 62 entries, all 62 published (40 projects, 18 news posts, 2 people, `home`, `contact`); 227 library files, 227 thumbnails.
- The public pointer names release 22. Projects and people are delivered in the manifest's order. All 227 image addresses in the release answer 200.
- The import's report: 62 entries, 227 files and 2 orders compared; 0 differences, nothing unchecked.
- Hosted storage took about 3 minutes for the 227 files (107 MB). The first batch's three releases went out at +63 s, +114 s and +185 s; the whole import ran about 25 minutes over two commands.
- Advisors: only the leaked-password-protection warning, as before.
- The report and the production ledger are in the DLD workspace, `reports/2026-11-13-dld-import/`.
- Entries end at „Enginn vefur tengdur" until E5.

Next: E5 (connect the site), then E6 (copy batch 2 and the handbook draft are ready). A8 (the outage test on the demo site) has not been run; put to Einar before the merge to `dld-is` `main`. Open for Einar: delete the unused Auth account of the mistyped address or leave it. CLI commands run from the Hub repo with `--filter ./tools/cli`. The slot-2 stack is stopped (data kept; start it from the `hub-rehearsal` scratch worktree).

**E5 done, 2026-11-16: `dld.litljomi.is` is fed by the CMS.**

- Einar set the six variables on Vercel project `dld` (the three plain ones for Production and Preview) and provisioned site `17a3d252-8cad-4ebf-b264-ba44c0b88f1b` at `https://dld.litljomi.is` with its webhook secret, preview URL and preview secret.
- Trial first: the site branch's preview deployment rebuilt against the production tenant, Ready in 34 s, pages 200, unknown address 404.
- On Einar's „Yes, merge": `cms/integration` (`2007fd7`) merged into `dld-is` `main` as `6e9bb7c`; rollback tag `pre-cms-2026-11` at `13f1df0`. Vercel's production build went Ready.
- Checked on `dld.litljomi.is`: all 64 sitemap pages answer 200 with one `<h1>`, the release marker (22) and the noindex header; no page still points at the old image folders; an unknown address answers 404 with the site's own page; `robots.txt` still disallows all; all 227 images answer 200.
- The proxy on Vercel: about 155 ms to first byte on a project or post page against about 120 ms on a page it does not run on, so about 30 to 40 ms. Kept.
- **Einar, 2026-11-16: „Yes, it reached Live"** (his test publish on Ingólfstorg). Checked: the pointer and the site both show release 24, and the page's title is restored. The webhook secret on Vercel therefore matches the stored one. **WP6 is done; destination points 1 and 2 are met.** Not done: a look at the pages by eye (Einar's), A8.

**Ruling, 2026-11-16: copy batch 2 (E6).** Einar: „the E6 copy batch 2 is approved." Given in answer to the coordinator's recommendations, which are therefore what is built: `footerText` becomes „Texti aftan við höfundarréttarmerki í fæti"; the address lines „Gata og húsnúmer" and „Póstnúmer og staður"; the social link's name „Nafn miðils"; the news kind „Tegund færslu"; the bio list's label „Atriði undir fyrirsögn" (item label stays „Atriði"); the staff portrait „Andlitsmynd". Everything else in [copy-batch-2.md](copy-batch-2.md) stands as written. No help texts for launch. The handbook draft is not yet approved: six questions are with Einar.

**Batch 2 built and deployed, 2026-11-16.** PR #86 at `28dddb5` (`Review: PASS` by the reviewer on that head, CI green), merge commit `1332723`. It also makes the dashboard show a singleton by its type name when it has no title, generically. `production` fast-forwarded `810d4ba..1332723`; no migration; `vefstjorn` and `vefstjorn-demo` Ready on `1332723`; `vefstjorn.is/login`, `demo.vefstjorn.is/events` and `dld.litljomi.is` answer 200. Labels only, so the site's generated types are unchanged. The handbook draft carries the six new labels.

**Rulings, 2026-11-16: the handbook's questions (Einar's second answer supersedes the first).**

Decided, being built (workflow `dld-name-help-links`):
- **Name.** „Confirm the platform-wide change to „Litljómi vefstjórn", covering the interface, all six Supabase Auth email templates, and the handbook. Prepare the updated email templates and instructions for the manual Supabase changes." The interface and the template files are the coordinator's (PR, review, deploy); pasting the six templates into the hosted project is Einar's.
- **Help.** „Change the help contact to `einsi@litljomi.is` platform-wide." A modal replaces the bare mailto link. Copy approved by Einar: title „Vantar þig aðstoð?"; body „Ef þú þarft aðstoð við vefstjórnina eða vilt breyta einhverju sem ekki er hægt að breyta hér, geturðu sent mér tölvupóst."; the address visible and selectable; primary button „Senda tölvupóst"; secondary action „Afrita netfang". „Use the existing dialog conventions, with a polished, accessible, responsive design." The copy confirmation and the close label: Einar, 2026-11-16, „„Netfang afritað" and „Loka" are approved".
- **Images.** „JPEG, maximum 2,400 px on the longest edge, and remove location metadata. We can revisit automatic image optimization as a separate platform improvement later." Handbook only.
- **Logo.** „Keep it non-editable. Do not mention this limitation in the editor interface or handbook."
- **Videos.** „Keep videos after page text for now and document this behavior in the handbook."

Completed, 2026-11-16:
- **Name and help dialog: merged and deployed.** PR #87 at `21aed62` (`Review: PASS` and `Security review: PASS` on that head, both posted by reviewers; CI green), merge commit `bcf5f87`. `production` fast-forwarded `1332723..bcf5f87`; no migration. The live sign-in page shows „Litljómi vefstjórn"; the demo site and `dld.litljomi.is` answer 200. Not seen in a browser by anyone: the dialog's layout at 320 px and in the mobile drawer.
- **Handbook draft** updated for the name, images, help, logo (removed), videos and publish time. Seven questions and nine unconfirmed items remain in it.

- **Email templates and sender name on production: done by the coordinator in the Supabase dashboard, 2026-11-16**, on Einar's instruction and approval. Before each change the hosted body was hashed and equalled the repository's previous file exactly; after saving and reloading, each of the six bodies' SHA-256 equals the current file in `supabase/templates/` (`magic_link`, `confirmation`, `invite`, `recovery`, `email_change`, `reauthentication`). Subjects after reload: „Innskráning í Litljómi vefstjórn" (magic link, confirm sign-up), „Þér er boðið í Litljómi vefstjórn", „Nýtt lykilorð í Litljómi vefstjórn"; „Staðfestu breytingu á netfangi" and „Staðfestingarkóði" unchanged. SMTP sender name after reload: „Litljómi vefstjórn"; address, host, port and user unchanged; the stored password was not touched. Not proven: that a mail still sends (no mail was triggered); the next invitation or reset shows it.

- **Internal links, Hub: merged and deployed, 2026-11-16.** PR #88 at `7bacecd` with `Spec review: PASS`, `Security review: PASS` and `Review: PASS` on that head, all posted by reviewers; CI green; merge commit `a69a330`. `production` fast-forwarded `bcf5f87..a69a330`; no migration; `vefstjorn` Ready on it. One shared rule in `packages/rich-text/src/safe-url.ts` (the two older copies are gone); a path is stored in canonical form; absolute links are untouched; `@litljomi/rich-text` 0.2.2. Not seen by a signed-in editor on production: typing `/verk/…` in both link inputs. Security minors kept for later: the Hub's renderer does not re-check a stored href itself (nothing unvalidated reaches it today); percent-encoded slashes are accepted as written.
- **Handbook draft** tells editors to start an own-site link with `/`.

- **Internal links, DLD site: merged and live, 2026-11-16.** Branch `cms/links` at `138156c` (re-vendor to rich-text 0.2.2 from Hub `a69a330`; the own-host rewrite and the same-site test now use the Hub's own strict check; link fields render a path as a same-site link). An independent review passed it with no blocking finding, after trying 18 hostile addresses: none comes out as an off-site link treated as same-site. Merged to `dld-is` `main` as `dc00abc` under Einar's approval of the hardening; rollback tag `pre-links-2026-11` at `6e9bb7c`. Vercel's build Ready. On `dld.litljomi.is`: 64 of 64 pages answer 200 with one `<h1>` and the noindex header; the 404 holds; the one own-site PDF link renders as `/files/…` and the file answers 200; before the merge, 64 of 66 built pages were byte-identical to the previous build and two differed only in the order of two head tags.
- Left as minors, not built: a path or own-host link inside a formatted paragraph (bold, italic, lists, quotes) goes through the Hub's renderer, so it works but as a plain link, and an absolute `https://dld.is/…` link there is not rewritten; `CmsLink` would still emit a malformed `//…` value as an external link where the text renderer refuses it (the Hub never delivers one).

**All of Einar's items of 2026-11-16 are completed and verified, except what only a signed-in person can see:** a `/verk/…` link typed in the editor on production, the help dialog on screen, and a mail arriving with the new name.

Decided 2026-11-16:
- **Internal links, Einar:** „I approve your proposed approach of supporting safe, root-relative URLs, including the additional DLD rewrite hardening. The two proposed Icelandic editor-facing strings are also approved. Proceed through the usual implementation, security review, CI and deployment workflow." The strings: the error „Ógild slóð. Notaðu fulla vefslóð (https://…), netfang (mailto:…) eða slóð á vefnum sjálfum sem byrjar á / (t.d. /verk/…). Ekki vistað." and the help line „Tengill á síðu á vefnum ykkar: byrjaðu á / , t.d. /verk/ingolfstorg."
- **E7:** „Keep E7 on hold until these items are completed and verified."

Background to the link decision:
- **Internal links.** Einar wants relative internal addresses such as `/verk/…` to work on both `dld.litljomi.is` and `dld.is`: „Before implementing anything, investigate how the editor currently validates, stores, and renders links. Assess whether relative internal URLs can be supported safely and generically across tenants, without breaking existing imported content or external links. Recommend the cleanest solution." Investigated; recommendation with Einar: accept a strict path that starts with one `/` in the one shared link rule (stored in canonical form, rendered as is), for text links and link fields alike; two editor strings to approve. Nothing is built until he rules.
- **The handbook** is not approved; it is updated for the decided points and waits on the link ruling.
- **E7:** „Do not proceed to E7 yet."

**Production verification through the browser, 2026-11-16** (Einar's instruction; his signed-in sessions; tenant `dld`).

Check 1, help dialog:
- Seen: title „Vantar þig aðstoð?", the approved body, `einsi@litljomi.is` visible and selectable, „Senda tölvupóst" → `mailto:einsi@litljomi.is`, „Afrita netfang", close „Loka". Modal, named by its title and described by its body. Focus lands on „Loka"; Tab cycles Loka → Senda tölvupóst → Afrita netfang → Loka and never leaves. Escape, „Loka" and a backdrop click each close it.
- Sizes: 440 px wide on desktop; at 375 px and at 320 px it fits with 18 px margins, no horizontal scroll, every target 44 px high, buttons stacked at 320; opens from the mobile menu's „Hjálp".
- **Defect found and fixed:** after closing, focus was on `<body>`, not back on „Hjálp". Cause: focus was restored while the native modal still made the page inert. PR #89 at `b5e6e0c` (`Review: PASS` by the reviewer, CI green), merge commit `018a588`, `production` fast-forwarded `a69a330..018a588`, no migration. **Re-tested on production:** after Escape, „Loka" and a backdrop click the focused element is the „Hjálp" button; from the mobile menu at 375 px, Escape closes dialog and drawer and focus is on the „Valmynd" button. A browser spec now covers it (it failed 6 of 9 without the fix). **Check 1 closed.**
- The copy success message: **closed by Einar, 2026-11-16: „„Netfang afritað" works in my browser".** It was not provable in the coordinator's browser pane: The pane denies clipboard writes, so the dialog took its fallback (the address was selected, no false „Netfang afritað"). The success path is covered by unit tests only.

Check 2, relative links:
- Text link: in a new, never-published project draft, `/verk/ingolfstorg` was accepted on one word and `https://www.fila.is/` on another; both were there after a reload; stored as `/verk/ingolfstorg` and `https://www.fila.is/`. `//evil.example` was refused with the approved error text, shown under the input with the help line.
- Link field: in the contact entry's draft, a second social link with `/um-okkur` was accepted and kept after a reload.
- On the site, through „Forskoða": the text link rendered `href="/verk/ingolfstorg"`, no target, no rel, resolved to `https://dld.litljomi.is/verk/ingolfstorg` and a click landed on Ingólfstorg; the footer link rendered `/um-okkur` the same way. The external links kept `target="_blank" rel="noopener noreferrer"`.
- Restored: the test social link removed; the contact draft's data is byte-identical to before (same md5); the dashboard count is back to 60. The test project was archived, never published. The public pointer is still release 24; the live site shows nothing of the test.
- Slip: one click meant for „Forskoða" hit „Birta" on the empty test draft. The CMS refused it (no image), so nothing was published.
- **Found: „Forskoða" on a draft that is not yet publishable answers HTTP 500 on the site. Not fixed; cause now known; decision with Einar.** A site change was built on the first reading (branch `cms/preview-incomplete` at `23d06d8`, review PASS, merged to `dld-is` `main` as `d8f4d2d`, tag `pre-preview-fix-2026-11` at `dc00abc`; 64 of 64 live pages still fine). It makes the site tolerate an incomplete draft, but the re-test on production still answered 500. Vercel's log gives the real cause: `CmsPreviewError: cms: preview responded 422 draft_invalid`. The Hub's preview endpoint (`apps/cms/src/privileged/preview/endpoint.ts:159`) refuses a draft that does not pass the type's rules, by design, and the SDK throws. So a preview works only once the draft could be published. The second test draft was archived, never published.
- **Found (platform), investigated, decision with Einar:** the 60 entries published before the site was connected show „Ekki staðfest á vef" and the dashboard says „60 breytingar bíða birtingar." though all are on the site. Cause: `api.publication_status` reads each entry's own release; releases 1 to 22 have no delivery row for a site that did not exist yet, and the view counts sites as of now. By the spec a later release does not prove earlier entries (architecture §7.4). Recommended generic fix: the sweep checks every entry of the current release on a site that never had its release delivered, with an honest pending state meanwhile (boundary work, a view migration, two new strings). Possible today without code: re-publish the 60. To be settled before E7.
- Minor: „Setja tengil" with no text selected closes without doing anything and says nothing.

Check 3, authentication email: **closed.** Einar, 2026-11-16: „The email arrived with the new name and subject". So the templates, the sender name and SMTP (stored password intact) all work on production. Before that: „Send password recovery" for `einsi@litljomi.is` in the Supabase dashboard; Supabase answered „Sent password recovery to einsi@litljomi.is". That is acceptance of the request, not proof of delivery. Einar checks the inbox: delivery, sender name, subject „Nýtt lykilorð í Litljómi vefstjórn", content.

**Rulings, 2026-11-16 (third set).** Einar:
- **The 60 entries:** „Yes, proceed with the generic platform-level fix … republishing all 60 entries is the wrong workaround. We should preserve their revision history and original publication dates." Requirements, his words: generic across tenants; „Preserve the distinction between genuinely unverified content and successfully verified content"; „Avoid unnecessary republishing, new revisions or changes to publication timestamps"; „safe, idempotent and handles failures gracefully"; „Verify the actual results in production rather than relying solely on tests." Both status messages approved: „Bíður athugunar á vefnum" / „Færslan var birt áður en vefurinn var tengdur. Kerfið athugar hana þar sjálfkrafa." and „Birt, ekki athugað á vef" / „Færslan var birt áður en vefurinn var tengdur og hefur ekki verið athuguð þar."
- **Preview of a draft that is not publishable:** Option A. „Keep the existing rule that drafts must satisfy publishing requirements before they can be previewed. Instead of opening a broken preview page, the editor should clearly explain what is missing or invalid." String approved: „Ekki hægt að forskoða fyrr en þetta er lagað: {reitir}". Generic.
- New-tab preview continues; both preview changes are verified together on production. **E7 stays on hold.**

**Preview in a new tab: merged, deployed and verified, 2026-11-16.** PR #90 at `1ff689a` after two fix rounds (`Spec review: PASS`, `Security review: PASS`, `Review: PASS` on that head, posted by reviewers; CI green), merge commit `ea17b7f`; `production` fast-forwarded `018a588..ea17b7f`; no migration. The click opens a blank tab at once, cuts its link to the editor tab, asks for the token as before and sends only the new tab to the site; on failure the tab closes and the error shows in the editor. The server side is unchanged. The coordinator's browser pane blocks new windows and took the documented same-tab fallback, so the new tab was Einar's to see. **Einar: „The new tab works in my browser, labels approved".** The labels: „Forskoða (opnast í nýjum flipa)" and „Opnar forskoðun… (opnast í nýjum flipa)". Firefox and Safari remain untested.

**Preview of a draft that is not publishable (Option A): merged, deployed and verified, 2026-11-16.** PR #91 at `1c5169d` (`Spec review: PASS`, `Security review: PASS`, `Review: PASS` on that head, posted by reviewers; CI green), merge commit `7626902`; `production` fast-forwarded `ea17b7f..7626902`; no migration. The token route now runs the type's publish validator (the same code the worker uses) before it signs a token; a failing draft gets no token and the editor names the fields by their labels. **Seen on production, tenant `dld`:** on an empty new project, „Forskoða" stayed in the editor and said „Ekki hægt að forskoða fyrr en þetta er lagað: Titill, Myndir (sú fyrsta er aðalmynd)"; after a title was typed the message cleared, and the next press said „… lagað: Myndir (sú fyrsta er aðalmynd)". No broken site page opened. The test draft was archived, never published. Together with the new tab: a valid draft opens in a new tab (Einar), an invalid one explains itself in the editor (coordinator). Known limits, left: a draft missing only its address, or failing only at projection (a reference to something unpublished), still falls to the site's error page; the fields are named, not marked in the form, as with a refused publish.

**Reconciliation of entries published before a site was connected: merged, deployed and verified on production, 2026-11-16.**
- PR #92 at `486c9de`: `Spec review: PASS`, `Security review: PASS` and `Review: PASS` on that head, posted by reviewers; no blocking finding in any round; CI green. Merge commit `25ebb63`.
- What it is: a new table `cms.site_entry_checks`, the status view replaced with two appended columns, and a sweep step that checks, ten per sweep, each entry of the current release that was published before the site's first delivery, with the entry's own marker and content hash, as a normal live check does. An entry with its own failed delivery is untouched. Generic; nothing tenant-specific.
- Rehearsed first as an upgrade on a local database holding 14 such entries: the migration applied in 0.27 s, existing rows intact, the old worker still ran against the new schema, the new worker confirmed 10 then 4, later sweeps wrote nothing.
- Deploy by WP2's steps: the dry run listed exactly `20261116120000_site_entry_checks.sql` (additive; no drop); `db push` applied it; `migration list` shows 51 of 51 matched; `production` fast-forwarded `7626902..25ebb63`; both Vercel projects Ready; the three sites answer 200; advisors unchanged (only the leaked-password warning).
- **On production, tenant `dld`:** the first sweep after the deploy (08:30 UTC) confirmed 10 entries, then ten a minute; **all 60 confirmed by 08:35:08**, each on its first attempt, no error, no alert. The next sweeps wrote nothing (last update still 08:35:08 at 08:36:37).
- **Nothing was republished.** Before the push and after the last sweep, for all three tenants, the counts of publish requests and revisions, the highest release number, the last request time and an md5 over every entry's publication dates are identical (`dld`: 65 requests, 64 revisions, release 24, md5 `275cf0a5…`; `demo` and `labak` likewise unchanged). The table holds rows for `dld` only.
- **In the editor:** the dashboard says „Í loftinu"; the 18 news posts, the staff and the rest read „Birt"; no „Ekki staðfest á vef", none of the two new states left.
- Left as minors: the view and the candidate rule differ when a site has not accepted the latest release (entries then wait); three claim-release paths count no attempt; a withdrawal made before a site was connected still shows „Ekki staðfest á vef".

**Residue of the coordinator's link-field test:** the contact entry reads „Breytt eftir birtingu" / „1 breyting bíður birtingar". Its draft is byte-identical to what is published, but its version number moved. One „Birta" on it clears it (a new revision of identical content); Einar's call.

**Ruling, 2026-11-16: focal point.** Einar: „Yes, proceed with implementing image focal-point support in DLD's site … If editors can configure an image's focal point in the CMS, the published site should respect that setting." His conditions: images without a custom focal point keep today's centre crop; consistent across portraits, project images and cards; responsive on desktop and mobile; „No existing images, image metadata or content records are modified"; the usual review and deployment; then verified visually in the browser at desktop and mobile widths; handbook and STATUS.md updated. E7 stays on hold; the other decisions and gaps are taken separately. In progress: workflow `dld-focal-point`. The first build (`c808f65`) failed review: images without a focal point still wrote `$undefined` props into each page's inlined data, so pages were not byte-identical; fix and re-review in workflow `dld-focal-point-fix`. The focal point is stored on the library image (`cms.assets.focal_x/y`), so a production test needs an image; Einar, 2026-11-16: „Go with option 1, the test image" (one new test image in DLD's library, a throwaway draft, preview at desktop and phone widths, then both archived).

**Focal point on DLD's site: merged, deployed and verified visually, 2026-11-16.**
- Branch `cms/focal-point`: the first head failed review, the fix `099fa13` passed re-review (no blocking finding). With no focal point set anywhere, all 395 prerendered `.html` and `.rsc` files equal a build of `main` (hashes normalised); `$undefined` occurs 9355 times in both and `object-position` 0 times in both. Merged to `dld-is` `main` as `45fe898`; rollback tag `pre-focal-2026-11` at `d8f4d2d`. Vercel Ready; 64 of 64 live pages answer 200; no `object-position` on any live page, since no published image has a focal point.
- Where it applies: home slides, featured cards and their rotating images, `/verk` cards, „Fleiri verk", „Tengd verk", news cards and rows, the news header in both variants, the project card on a news post, news gallery thumbnails, staff portraits, video posters. Uncropped images (project cover and gallery, lightbox) need nothing. The value comes from the SDK's own helper.
- **Seen in the browser on production, through „Forskoða" (Einar's option 1):** a generated test image with labelled quadrants, uploaded to DLD's library with its focal point at 10 % / 12 %. As a news header at 1302 px wide the crop kept the top; at 375 px it kept the left half („TOP LEFT", „BOTTOM LEFT"). After the point was moved to 90 % / 87 % the desktop crop kept the bottom and the phone crop the right half. In the `/frettir` list its frame read `object-position: 90% 87%` while every other image read `50% 50%`. As a staff portrait on `/um-okkur` the square crop sat to the right, the two real portraits at `50% 50%`.
- Clean-up: the two test drafts (a news post and a staff entry) are archived, never published. The public pointer is still release 24, the publish-request count unchanged (65), and the public pages show nothing of the test (the test address answers 404).
- **Left in place:** the test image `profun-thungamidja.jpg` is still in DLD's library, unused, with its focal point. The editor has no way to remove a file from the library yet (enhancement B1); removing it means a database change, which is Einar's call. The editor does offer „Fjarlægja þungamiðju".
- The handbook's focal point passage is written; one unconfirmed marker remains (captions and credits).

**Test image clean-up: stopped before deleting, 2026-11-16.** Einar approved removing `profun-thungamidja.jpg` under five safeguards and said to stop on any reference or doubt. The read-only check found:
- The record: asset `8a0defb0-ec6f-4c45-8221-19be09990b00`, tenant `dld`, 2400 × 1600, 101,879 bytes, uploaded 2026-11-16 08:55 UTC by Einar's account (the coordinator's session), `public_path` null (never delivered). Two storage objects in `media-private`: the original and `thumb/480.webp`. Nothing in the public bucket.
- **References exist:** two rows in `cms.draft_refs`, from the coordinator's own two test drafts (news `f52d1d62…`, person `4bd93dc9…`), both archived, neither ever published. No revision mentions it. The foreign key from `draft_refs` blocks a delete while they stand.
- **No supported removal exists:** taking a file out of the library is enhancement B1, not built. The library does hide a file whose `archived_at` is set, and editors hold the right to set it, but no screen offers it.
Nothing was deleted or changed. The choice is back with Einar.

**Test image hidden, 2026-11-16.** Einar: „Let's go with Option 1 — hide the test image now … Do not delete the image, its storage files or either test draft … Permanent deletion can wait until the supported media-removal functionality (B1) is available."
- Checked first: the only trigger an archive fires on `cms.assets` is the audit one; drafts and draft references do not depend on a file being listed.
- The change, one statement on one row, guarded by id, tenant, file name and `archived_at is null`: `update cms.assets set archived_at = now()` for `8a0defb0-ec6f-4c45-8221-19be09990b00`. It returned exactly that row (09:04:14 UTC) and wrote one audit event, `system.asset.archived`.
- After: 237 assets in all, 1 archived; an md5 over every other asset row is identical to before (`21680d60…`); the two test drafts' data and versions are identical (`4f28c99e…`) and both entries are still archived; the 2 draft references and the 2 storage objects are still there; release 24, 120 publish requests in all, both unchanged.
- In the editor: the library reads 227 files and does not list the image; the picker opened from a staff entry does not offer it (closed without choosing). The live site answers 200 on `/`, `/um-okkur`, `/frettir`, `/verk`.
- Reversible: setting `archived_at` back to null on that one row lists it again. Permanent removal waits for B1.

**Rulings, 2026-11-16 (handbook and pre-launch).** Einar:
- Captions and credits: „State plainly that these fields are saved in the CMS but are not currently displayed on the website."
- Messages to DLD: „I'll communicate any important limitations, workflows and arrangements directly to DLD by email. The handbook should still explain the relevant functionality, but it shouldn't be the first or only place they learn about important arrangements."
- „Leave pricing, warranty terms and other commercial arrangements out of the handbook."
- Editable texts: approved; the handbook reflects current functionality, slogans and footer text included.
- Filing: after his final review the approved version moves into its own dated folder under `drafts/`; „Don't file it as final before my approval."
- Pre-launch checks handed to the coordinator: A8 on the demo environment („without intentionally disrupting DLD's production site or other tenants"; a defect is investigated and a fix proposed „before implementing anything that changes production behavior"); a browser-based visual review at desktop and mobile widths with screenshots, defects kept apart from design observations; the DLD workspace's `CLAUDE.md` brought up to date from the code; the four small clean-up items investigated with a recommendation each. „Do not delete accounts, revoke access or publish content without my explicit approval."
- E7 stays on hold until the handbook review. In progress: workflow `dld-prelaunch`.

**Pre-launch checks, 2026-11-16 (workflow `dld-prelaunch`).**

A8, outage test, run on a throwaway preview of the demo site with its delivery reads made to fail in two fixed windows (503, then a hang); production deployments, settings and tenants untouched; about 150 requests logged:
- Storage down, no publish: every page keeps serving (cache HIT); even a new address renders from the data cache.
- Storage answering 503 right after a publish (a signed revalidation): rendered pages keep serving the last good version at once (STALE). **A page never rendered before answers 500 with an empty error shell.**
- Storage hanging right after a publish: **the first visitors to each invalidated page wait up to 300 s**, the function limit, then get the last good page; a never-rendered page answers 504 after 300 s.
- Recovery is automatic on the first request after the outage; after a hang about 1.5 to 2 minutes later.
- Causes: `packages/sdk/src/revalidate-handler.ts:41` expires the cache at once, so only Vercel's stale-on-error stands behind a page; `packages/sdk/src/client.ts:37` fetches with no timeout; no site has an error page for this case. The earlier local "500 on every page" is the self-hosted case, not Vercel's.
- Proposed, **not built, Einar's call:** a timeout of about 10 s on the SDK's delivery reads (boundary; SDK 0.2.3; every site re-vendors); amend spec §7.3 to what holds; optionally a `global-error` page per site. Not tested: refused connections on Vercel, the hourly expiry during an outage, DLD's own site, the editor's display.
- **Side effect to settle:** `vercel curl` created a "Protection Bypass for Automation" secret on Vercel project `vefstjorn-demo` (09:17 UTC) and its value appeared once in the agent's debug output (not stored). The coordinator's own `vercel curl` on project `dld` during E5's trial build on the same day very likely did the same there. Both are Einar's to revoke in the dashboard. The preview deployment, the test branch and the worktree are removed; the demo's production deployment is the same as before.

Visual review, live site against a local build of the pre-CMS tag `pre-cms-2026-11`, 14 pages at four or five widths, 59 pairs, 118 full-page screenshots in the DLD workspace, `reports/2026-11-16-visual-review/` (58 MB, with a README of findings):
- **0 confirmed defects.** Every pair has identical dimensions, text, headings, image count, order, alt text, crops and fonts; no broken image and no horizontal scroll at any width; the slideshow, video, lightbox, filters and phone menu behave alike.
- 1 difference a visitor cannot see: three groups of byte-identical photographs are served under one file's name.
- 2 design observations, the same on both sites: the 404 page's serif face and illustration; a single gallery image sitting in the left half of a two-column grid.
- Not covered: Safari and iOS, retina, no-JS, hover and focus styles, 34 of 40 projects and 15 of 18 news posts.

DLD workspace `CLAUDE.md`: rewritten from the code at `45fe898` (about the same length). The repo section, source of truth, current state, live surfaces, shipped history and backlog now describe the CMS-fed site. Einar's ten workflow rules are untouched; a note marked `[ASSUMED — confirm]` says the CMS work ran through Hub workflows instead, and that which way governs is his to settle. `docs/open-items.md` there is still in static-site terms; not edited.

Handbook draft: the five decisions applied; no unconfirmed marker and no open question left; 575 lines; still a DRAFT in `drafts/`, pending Einar's read-through.

Clean-up items, investigated, nothing done:
- Contact entry „Breytt eftir birtingu": the status compares version numbers, not content; „Endurheimta" does not clear it; one „Birta" does, at the cost of one revision and one release of identical content. Comparing content instead is the generic fix (a view migration; backlog). Recommendation: one „Birta".
- Empty draft „Án titils": affects nothing published. Recommendation: archive it from the editor, or leave it.
- Import-only editor: `provision remove-editor` deletes only the membership; the account, the audit history and the 62 attributions stay; a re-import would need it re-added. Recommendation: remove now.
- Mistyped-address account: nothing references it but possibly audit rows; no supported CLI route, the dashboard's Delete user is the way. Recommendation: delete after a count of references; leaving it is acceptable.

**Rulings and work, 2026-11-16 (fourth set).**
- **SDK timeout, Einar:** approved „subject to a proper investigation and verification before deploying it … Determine which failure modes the timeout actually resolves. I don't want us to treat the second case as fixed unless testing proves it." Generic; last-known-good preserved; an outage must never get invalid content cached or delivered. In progress: workflow `sdk-read-timeout` (build, a repeat of the A8 method on an isolated preview to prove each case, spec, security and quality reviews, CI).
- **Handbook, Einar's revisions:** section 6 (centre crop is only the default; focal point), section 3 (preview privacy: no guarantees), section 12 (archived entries cannot currently be restored through the CMS), real screenshots in place of placeholders, readability for nontechnical editors. Not to be filed as final. In progress: workflow `dld-handbook-final` (screenshots from a local copy of the CMS with DLD's content, not from production).
- **Vercel bypass secrets: revoked, 2026-11-16,** on Einar's approval („revoke unintended bypass secrets after verifying their identities and dependencies. Do not expose their values"). Found, without printing any value: one "automation-bypass" entry on project `dld`, created 05:10:21 UTC, the minute of the coordinator's `vercel curl` during E5's trial build; one on `vefstjorn-demo`, created 09:17:38 UTC, by the A8 agent's `vercel curl`; none on `vefstjorn` or `dld-yfirferd`. Both were set as a deployment env var. Dependencies: none (no code in the Hub or the site reads `VERCEL_AUTOMATION_BYPASS_SECRET`; the production runbook says a bypass is not needed, since production domains are unprotected). Each was revoked by a script that matched the entry by fingerprint and creation time and passed the value from the API response to the revoke call without printing or storing it. After: 0 entries on both projects; protection settings unchanged; `dld.litljomi.is` and `demo.vefstjorn.is/events` answer 200. The timeout's proof run will create one again on `vefstjorn-demo` (reading a protected preview needs it); it is revoked the same way when that run ends.
- E7 stays on hold.

**Administrative clean-up, 2026-11-16,** on Einar's approval of each specific action.
- **Contact entry.** Checked first: the draft's data equals the published revision's data (`d.data = v.data` true; md5 `6cba8c88…` both), same title and schema version, no reference on either side. Published once from the editor: request 10:33:16 UTC, release 25 delivered 10:33:18, the site notified 10:34:14, confirmed live 10:34:17. The entry reads „Birt á vef ✓"; the site serves release 25 and the contact page shows the same email, phone and footer text.
- **Empty project draft.** Identified as `d57fe54f…`: type project, created by Einar's account 06:33 UTC, no title, empty data, no slug, no reference, never published; the only unpublished, unarchived entry in the tenant. Archived from the editor; nothing else touched.
- **Import-only editor.** Verified: one membership, editor on `dld`; no other tenant; not a platform admin. Removed with `provision remove-editor`; audit shows `system.membership.removed` at 10:35:19. Tenant `dld` now has one member, Einar's account. The Auth account is kept; its 62 revision attributions are intact.
- **Mistyped-address account.** Verified: never confirmed, no password, no session, no membership, not a platform admin, no entry, asset or request, never an audit actor; two audit rows name it as a target (no foreign key). Deleted in the Supabase dashboard, whose dialog named the address; Supabase answered „Successfully deleted". Auth now holds two users; the two audit rows remain as history.
- **Correction to an earlier figure:** on production a publish reaches the site and „Birt á vef ✓" in about half a minute to a minute (release 24: 37 s; release 25: 61 s), the pointer lag the runbook describes. The 2.6 s was the local stack. The handbook's „nokkrar sekúndur" is to be corrected.

**E7 preparation and documentation, 2026-11-16** (workflow `dld-e7-prep`). Nothing sent, nobody invited.
- **Drafts for Einar, in the DLD workspace `drafts/2026-11-16-e7/`:** four messages to DLD, one per item of content-model §8 (the CMS and who changes what, with the logo; videos; „Tengd verk"; captions and credits), each in Icelandic to Dagný with an English version for Elisa and notes on its sources; the invitation workflow (`bodsferli-e7.md`); a walkthrough checklist in Icelandic (`kynning-gatlisti.md`); a README with 26 open decisions. One part of §8 was left out as untrue: no existing video moved. The messages recommend going out before any invitation, and that only addresses DLD confirms in writing are invited.
- **DLD workspace `docs/open-items.md`:** ED-1, LB-1 and LB-2 closed and logged; the items worded for the static site rewritten; the remaining launch tasks added with new IDs (handbook approval, E7, the SDK timeout and its second case, B1, the content-aware status, the Firefox and Safari check, the switch to dld.is). The contact form is still inert and stays a launch gate.
- **DLD workspace `CLAUDE.md`:** the two operating modes written in as `[SETTLED] Einsi 2026-11-16`, rules #1 to #10 untouched; nine genuine conflicts between the modes listed under it as open for Einar (writers, copy of record, git, checks, verification, screenshots, records, local builds needing the CMS variables, both modes at once); repo facts re-verified at `45fe898`.
- **Two platform proposals, not approved, not scheduled, outside any client's launch scope:** [media removal](../../plans/2026-11-16-proposal-media-removal.md) (take out and put back first, then admin-only deletion; both M, boundary) and [content-aware status](../../plans/2026-11-16-proposal-content-aware-status.md) (compare draft and published data only when versions differ; S to M, boundary).

**Handbook, revised draft ready for Einar's final approval, 2026-11-16** (workflow `dld-handbook-final`). Not filed as final.
- His revisions applied and checked against the code: section 6 (the centre crop is the default; a focal point keeps the chosen point in the square), section 3 (who starts a preview, a link with a temporary key valid 10 minutes, anyone with the link can open it while it is valid, so do not share it; no guarantee), section 12 (an archived entry is not deleted; the CMS cannot currently bring it back).
- Readability: a quick-start page, a short summary at the top of each long section, tasks before tables, terms explained on first use, the focal point in its own subsection. 848 lines.
- 14 screenshots in `drafts/handbok-myndir/` (3.5 MB), taken at 2× from a local copy of the CMS loaded with DLD's content from the export, never from production. An independent check looked at each: Icelandic interface, captions match, no password, token, link or test address visible. The focal point and list position shown in them belong to the local copy; production still has no focal point on any listed image and the original order.
- Corrected after the check: the publish time (about half a minute to a minute, not seconds), two button names („Fjarlægja mynd"), a count (40 works), the dashboard heading („Efnisflokkar") and what it lists, and two preview sentences that still read as guarantees.
- For Einar to judge: the status table is long (13 rows); two screenshots are very tall and will be small on a printed page; the image advice gives no how-to for removing location data; „Litljómi getur aðstoðað" about archived entries is an offer of help, not a recorded commitment; the English preamble (lines 1 to 11) comes out before it is sent.

**One email to DLD, drafted for Einar's approval, 2026-11-16.** Einar: „Let's consolidate the four drafts into one email to DLD. I don't want to overwhelm Dagný and Elisa with four separate messages about the same website." Draft in the DLD workspace, `drafts/2026-11-16-e7/postur-til-dld.md` (349 words, Icelandic, to Dagný with Elisa in Cc, as his earlier Icelandic mails about the site; no English version, as none of those had one), with a source for each claim. The four earlier drafts are kept as superseded source material. Not sent. The 26 open points are reduced in `akvardanir-fyrir-einar.md` to four decisions for Einar (whether the 2026-11-13 meeting happened; whether showing captions and credits is included if DLD asks; whether to raise that the interface is Icelandic only; when to send, given the hold), 11 resolved from the records and 12 dropped. Noted for before the walkthrough: nobody has yet published a new video through the production editor. **Einar, 2026-11-16: the meeting proposed for 2026-11-13 did not take place** („No, it didn't"). The email needs no change for that: both of its asks stand, and it opens without a reference to a meeting. **Einar, 2026-11-16: the email is on hold** („lets put the email on hold for now. focus on completing the actual work for the cms hub"). Its three remaining decisions wait with it. **The handbook's final approval is on hold too** (Einar: „lets also put the handbook approval on hold for now"); the revised draft and its 14 screenshots stay in the DLD workspace's `drafts/`, not filed. What remains active is the Hub work: the SDK read timeout (PR #93).

**SDK read timeout: merged and deployed, 2026-11-16.**
- PR #93 at `94ae85a`: `Spec review: PASS`, `Security review: PASS`, `Review: PASS` on that head, posted by reviewers; no blocking finding; CI green. Merge commit `67acb88`. SDK 0.2.3: every delivery read (pointer, bundle, preview) has a 10 s timer that races the fetch and aborts it; a timed-out, 5xx or half-read answer rejects with a typed error and is never returned or cached as content. The revalidation behaviour is unchanged.
- `production` fast-forwarded `25ebb63..67acb88`; no migration; `vefstjorn` and `vefstjorn-demo` Ready on `67acb88`; the three sites answer 200. The demo site runs 0.2.3 (workspace link).
- **Proof on Vercel, against the PR's code** (three throwaway previews of the demo site, 1,056 requests logged, production untouched), the two cases kept apart as Einar asked:
  - **Case 1, storage hangs after a publish: resolved for rendered pages.** The first visitor per page waits 10.2 to 11.4 s and gets the last good page, then 0.11 s; one more visitor waits about 10 s roughly every 40 s while the outage lasts. It was up to 300 s. A page never rendered answers 500 after about 10 s, where it was 504 after 300 s: faster, still an error. Recovery is on the first request (it took 1.5 to 2 minutes before).
  - **Case 2, storage answers 503 after a publish, page never rendered: NOT changed.** 57 of 57 requests answered 500 with the empty error shell, as before. Rendered pages still serve the last good version.
  - All 594 responses with status 200 carried the real release, a heading and at least one entry; none was empty or partial; no failure was cached.
- Not tested: the hourly background refresh during an outage (Next.js drops the abort there), refused connections on Vercel, DLD's own site.
- Known and documented, not from this change: a complete 200 answer with a malformed body would be cached before the SDK checks it, until the next publish.
- Case 2 stays open. Looked at and not recommended: falling back to the last known pointer (it would cache the previous release as current, and a 404 for a new entry's address). The safer route is a site-level error page; a proposal for Einar, not built.
- The bypass secret the proof run recreated on `vefstjorn-demo` (10:40:28 UTC) is revoked the same way as before; both projects show 0 entries.
- **DLD's site runs SDK 0.2.3.** Branch `cms/sdk-0-2-3` at `734798c`: only the vendored SDK changed (tarball byte-identical to the Hub's `packages/sdk` at `67acb88`; rich-text and the generated types untouched; no code change needed, since no call site catches a read error: a timed-out read fails the render and the host keeps the last good page; the proxy still fails open). Review PASS, no blocking finding. 389 of 395 built files identical to `main`; the other six differ only in the order of one RSC row. Merged to `dld-is` `main` as `4b99e13`; rollback tag `pre-sdk-0-2-3-2026-11` at `45fe898`. Vercel Ready; 64 of 64 live pages answer 200 on release 25 with the noindex header; the 404 holds. Not tested on DLD's site: an actual storage outage.

**Coordinator's choices, 2026-11-13:**
- WP4 runs in two parts. Part 1 adds the CMS source beside the site's own content source, chosen by the SDK's environment variables, so the default build stays today's 64 pages. Part 2 (after WP3 and WP5) re-vendors from merged `main`, proves parity against the local tenant and removes the old content files.
- WP3 waits for the pushed integration branch rather than building on a private merge of A7 and A12.
- The site, part 1 (`4a8ade6`): new entries appear without a rebuild and an unknown address keeps the real 404 through a proxy on `/verk/:slug` and `/frettir/:slug` that reads a cached list of published slugs. It costs one subrequest per project or post view. Kept for now; measured on Vercel in part 2 before it is relied on.
- Owed to Einar from part 1: where a video sits on a page (the builder put it after the text; the content model says "fixed position" and names none). The reviewer's nine minors go into part 2's brief.
- `modules/dld`: a video's still image is required (`video({ still: 'required' })`). The content model is silent; it says to set limits on the tight side, loosening later is free, and the site's video block needs a poster.
- Labels the content model does not give (item labels such as „Mynd", „Myndband", „Hluti"; group members such as „Lína 1", „Heiti", „Fyrirsögn") were written by the module's builder and go to Einar in copy batch 2 with the rest.

## Where every piece stands (2026-11-12, 23:45)

**Merged to `main`** (on production since 2026-11-13; `production` = `main` = `702899f`):

| PR | What |
|---|---|
| #69 | A3: SDK 0.2.0, `pnpm pack:sdk`, the procedure for a site in its own repository |
| #74 | Library L1: data and API (one additive migration) |
| #72 | A second local stack (`CMS_STACK_SLOT=2`) |
| #75 | A2: the generic `import` command, with its plan `docs/plans/import.md` |
| #70 | A11: the `video` field kind; SDK 0.2.1 |

**Landed together as PR #83 on 2026-11-13** (built by workflow `wf_cbbad69a-75a`, finished 23:30). Checked at the source by the coordinator: each has `Review: PASS` on its exact head from a reviewer agent, CI green, and GitHub reports it mergeable.

| PR | What | Head | Migration |
|---|---|---|---|
| #73 | A6 + A10: archive an entry, and the editor fixes from the probe | `7bff99a` | none |
| #78 | Library L2: thumbnails | `9163224` | none |
| #81 | Library L4 + L5: the library page, several files per upload (stacked on #78) | `8c38170` | none |
| #82 | Library L6: choose from the library, pick many into a list (stacked on #81) | `922ef79` | none |
| #76 | Library L3: caption and credit reach the site; SDK 0.2.2 | `4ff5d03` | `20261112210000_media_library_delivery.sql` |
| #79 | A7: live confirmation for content with no page of its own | `474dc48` | `20261112220000_nothing_checked.sql` (renumbered on the integration branch) |
| #77 | A12: manual ordering of entries | `78b7ccb` | `20261112230000_manual_order.sql` |
| #80 | A4: rehearse a tenant on a local stack, images included; rich-text 0.2.1 | `411ef5d` | none |

**Waiting on those:** `modules/dld` (PR #71, draft, review passed at `33ed9aa`, now conflicting with `main`) needs the site entries for person, home and contact (A7) and the ordering opt-in (A12), then a merge of `main`.

## What the second workflow left

**The plan for landing these eight PRs is [PLAN.md](PLAN.md), WP1.** It lands them as one integration PR. Facts it rests on, checked on 2026-11-13:

- **Same migration number:** #76 and #79 both add `20261112210000`.
- **Same function replaced twice:** #76 and #77 both replace `api.worker_release_snapshot` from `main`'s body; A12's would remove L3's `caption` and `credit`.
- **The branches conflict textually** when merged together (an earlier "no conflicts" here came from a check that never ran). The files are listed in PLAN.md.
- **Four migrations** are waiting for production, not three: L1's is on `main` and not on production.
- #77 and #79 change no file under `packages/sdk`.

**Owed on a stack, never run** (WP1 runs the first two; WP5 runs the trials):
- A12's browser spec `manual-order.spec.ts` (built without a stack; only parsed).
- `design.spec.ts:383` fails on `main` since A11 (#70): its "Bæta við" locator now matches two lists. Test-only fix.
- The plan's local trials: L2 with a 20 MB image (time, memory, the sweep), L5 with twelve real 5–10 MB photographs on a slow connection, L6 at phone and desktop width.
- L2's memory was measured on macOS only. Vercel runs Linux.

**Choices the agents made that Einar may want to see** (none blocks a merge; reviewers passed them):
- **L2:** an image whose decoding would need more than about 320 MB (a progressive JPEG above about 55 megapixels, for one) gets no thumbnail and shows the original. One image is decoded at a time per server instance; when eight are waiting, a further file gets its thumbnail on a later view.
- **L4 + L5:** the library lists at most 960 files and says so (the database interface returns 1,000 rows). A file's use is labelled "Á vefnum" as soon as the publish is committed, before it is confirmed live: the plan says so, spec §7.4 says success is never shown before its proof. A reviewer flagged the contradiction for Einar.
- **L6:** one PR, not the plan's two. Replacing an image keeps the alt text it had. The approved "Velja mynd" became "Hlaða upp mynd" (DRAFT), as the plan says. "Velja 21 myndir" is ungrammatical; the plan gives no other form.
- **L3:** a saved caption or credit reaches the site with the tenant's next release of anything (library decision 5). The import report now compares captions and credits.
- **A7:** a new final state, "Birt, ekki staðfest á vef" (DRAFT), for content no page is checked for; the same for unpublishing. It is recorded on the release.
- **A12:** `api.move_entry` accepts entries of any type; on a type that isn't ordered by hand the keys are stored and unused.
- **A4:** `--local` accepts only the two slots' `127.0.0.1` addresses. Images on `http` are delivered only when the worker's own Supabase address is a loopback address.
- **#73:** a paragraph pasted from Word into a list item merges into that item.

**The copy batches** (two, by Einar's ruling of 2026-11-13; PLAN.md WP7). Every new editor string is DRAFT. Don't collect them from agent reports: take them from the diff of `apps/cms/src/i18n/is.ts` against `origin/production`, and the labels from `modules/dld`.

**Done in DLD's repository, not merged anywhere:** `cms/integration` at `d604687` (the site without the static export, and one async data layer; all 64 pages unchanged) and `cms/converter` at `aef0cd1` (the content converter; fidelity check passed).

**Not started:** the site's switch from its own content to the CMS bundle (WP4), the import rehearsal (WP5), provisioning the tenant (WP6), the copy batches and handbook (WP7), A8 (verify the outage finding, on the demo site). **Off the path:** A5 (move or retire a site) waits for the switch to `dld.is`.

**Debts**
- #69 and #75 carry a final-head pass posted by the coordinator after changes that were docs-only (#69) or one test-only commit (#75). Einar was told; a reviewer can re-read #75's test commit if he wants.
- CI has no browser tests. New browser specs run only when an agent holds a stack; what is still owed is listed under "Merge phase".
- `deliver.test.ts` flaked once more in CI (OPEN-ISSUES R6).

## Disk and stacks

The Mac's disk filled at 19:25 on 2026-11-12 and stopped Docker. Einar allowed the npm cache to be cleared ("Yes, clear it") and Docker's unused images to be pruned ("Yes, prune them"). Since 2026-11-13 the coordinator may repeat both without asking when less than 5 GB is free (part of the fast lane). Agents stop and report if less than 3 GB is free.

**At 23:45:** about 6.5 GB free. Both stacks are stopped and their data removed (`pnpm db:stop --no-backup`, both slots); start with `pnpm db:start` and `pnpm db:reset`. Every finished agent worktree is removed (all were clean and pushed); one locked worktree remains (`agent-a49e502da79bcd0cd`, the merged A3 branch).

- The main checkout needs `CI=true pnpm install` after merges that change the workspace (pnpm refuses to purge `node_modules` without a terminal).
- The DLD site worktrees are in the session scratchpad (temporary) without `node_modules`; their work is on the pushed branches.

## Probe results, 2026-11-12

| Probe | Result | Report |
|---|---|---|
| The site without the static export | **Passed.** All 64 pages stay static and match today's output; the signed webhook refreshes content; preview works. Risks for stage 4 are listed in ENHANCEMENTS.md, last section | [probes/site-without-export.md](probes/site-without-export.md). Clone kept in the session scratchpad (temporary) |
| The editor with portfolio-shaped content | **Works, with blockers** an editor cannot get past: no way to remove a draft or an image, singletons and shared-page types cannot be confirmed live, nothing orders projects, no images in rich text. 13 Hub bugs with steps | [probes/editor.md](probes/editor.md). Code on local branch `probe/dld-shape` (`80080c5`); never pushed, its worktree is gone |
| A release of DLD's size | **No obstacle found locally.** 230 image copies in 2 s; bundle about 275 KB. Hosted storage is unmeasured: the import publishes in batches and measures the first | In the editor report |

Each probe's blockers became a row in ENHANCEMENTS.md (A6, A7, A10, B9, B10).

## How to continue

A new session starts from [START.md](START.md): it holds a paste-ready prompt and the things that are easy to miss. Einar asked for a handover to a fresh session once the second workflow reports ("Yes, hand over", 2026-11-12).

1. Read `CLAUDE.md`, then this file from the top, then [PLAN.md](PLAN.md), then [ENHANCEMENTS.md](ENHANCEMENTS.md) and [content-model.md](content-model.md). [ROADMAP.md](ROADMAP.md) is the record of how the plan was reached; its stages 3–8 are replaced.
2. Check the state at the source (`gh pr list`, CI, `git log`, the DLD site's branches) before relying on the tables below.
3. The client's workspace is `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/DLD`. Its `CLAUDE.md` holds DLD's current state and the site's invariants. The site repository is `dld-is/` inside it (remote `einar6969/dld`). The task texts for work in it are in its `metaprompts/active/`.
4. Do nothing that PLAN.md marks as Einar's step without his word.

## Standing instructions

From Einar's brief of 2026-11-12, in his words:

- "Your roadmap: I approve it before you execute it."
- "At minimum also: the content model you settle on, editor-facing copy (in one batch), and go-live."
- "Plus everything on CLAUDE.md's ask-first list: DNS, money, inviting editors or writing to the client, deleting production data, secrets."
- "A known risk to raise with me before real client content enters production: backups are on hold (decision 74)."
- "The platform stays generic. Nothing DLD-specific goes into the Hub's core code; client-specific things live where the architecture puts them."
- "The client's interests are represented independently of the CMS's interests. […] some part of your process must speak for DLD without being shaped by what is easy for the CMS, and some part must speak for the platform's integrity. Your job is to reconcile them."
- "Code changes follow CLAUDE.md "How work runs" (review by risk, PR, Review: PASS on the exact head, CI green)."
- "Changes to the DLD site belong in its own repository."

## Rulings

Each with the date and Einar's own words.

### 2026-11-12: the roadmap and D1–D6

"Thanks, the roadmap is good. Approved, with the adjustments below. Record my rulings in STATUS.md with my words."

| # | Decision | Einar's words | What it means |
|---|---|---|---|
| D1 | Remove the static export from `dld-is` | "remove the static export: yes." | Settles the second half of DLD's open item ED-1 |
| D2 | Does the dld.is launch wait for the CMS? | "lets aim for cms completion before launch..." | **The recommendation was not taken.** The launch waits for the CMS. The CMS is on the launch's critical path |
| D3 | Backups (decision 74) | "backups: no" | No Pro plan. Production stays without backups, also with DLD's content in it. The backups gate in stage 5 is closed |
| D4 | How changes to `dld-is` run | "the coordinator dispatches agents on a branch with a preview host: yes." | For this onboarding. The preview host needs one DNS record from Einar |
| D5 | Client notes kept out of the public repository | "no. the cms platform is public for now, but it wont be in the future." | **The recommendation was not taken.** `docs/clients/` is committed like other docs. The local exclude is removed |
| D6 | SDK distribution for DLD | "vendored SDK with a real version: yes. A package registry isn’t worth it for one more site." | Replaces decision 42.4's registry at the second site |

### 2026-11-12: a principle for the whole project

"**A principle for the whole project: improve the platform, don't work around it.** When DLD's needs reveal something the Hub lacks, and it would be genuinely good for the platform, build it into the Hub instead of working around it. DLD is the first client to use it, not the only one. Guardrails:

1. Every enhancement is generic, designed for all tenants. Nothing DLD-shaped in core.
2. Implement directly, as a normal developer would. Keep the existing tests passing (CI runs them on every push anyway) and add tests where they help. Where a change touches the database, sign-in or publishing, try it on the local stack before production: production has no backups.
3. Two tracks. Keep "DLD needs this before the Christmas card" separate from "this makes the platform better", and never let the second put the first at risk. Bring me the list of enhancements you propose, with a rough size for each; I approve which go in."

The coordinator's reading of guardrail 2: write the code without extra planning ceremony. The merge rule in `CLAUDE.md` ("How work runs") still holds, as the brief's non-negotiables say.

### 2026-11-12: the first enhancement, an image and document library

"I want a library page in the CMS where all of a site's images and documents live in one place. From the reference:

- grid and list views, search, filters (images, documents, video), newest first;
- upload several files at once;
- per file: alt text, caption, photographer/credit, tags, folder;
- "missing alt text" and "unused" filters;
- where each file is used ("Notkun"); the Hub already tracks which entries reference each image;
- several sizes per image, and documents (PDF), not only images.

Split it as you see fit. My expectation: a first version before DLD's editors start (the library screen, multi-upload, caption and credit, usage, unused), and the heavier parts (documents, image sizes, folders) after. Treat it as boundary work wherever it touches the database, storage, publishing or the SDK. It replaces "several images in one upload" and "archive unused images" in your candidate list; v1 of the spec excluded a media library, and my ruling overrides that."

The reference is a screenshot of another admin's "Myndasafn" page, described in `docs/plans/media-library.md`. The spec is to be amended to match this ruling.

### 2026-11-12: the enhancement list

Asked: "Approve Track A and the five library decisions as recommended?" Einar: "**Approve as recommended**".

- **Track A goes in:** A1–A8 and A10. A8 is verified on Vercel before any fix. A9 (a second admin language) only if DLD asks.
- **The five library decisions, as recommended:** no video files; no copyable file URLs; one web-sized published copy instead of several sizes (B3, later); PDF only for documents; a changed caption waits for the next publish in the first version.
- **Track B is not approved.** Nothing in it is built until Einar says so.

### 2026-11-12: two rows moved to Track A

Einar: "**add B7 and B10 to track A**".

- The `video` field kind is now A11 and manual ordering of entries is A12. Both are approved and are built before DLD's module, because a field's kind cannot change later.
- The content model uses them: a video is a `video` field, and project order is set by dragging, not by a number field.

### 2026-11-12: the content model

Asked: "Approve the content model with my five recommended answers?" Einar: "**Approve as recommended**".

- [content-model.md](content-model.md) is approved as written: five types (`project`, `news`, `person`, `home`, `contact`), tenant slug `dld`.
- The five answers: the slogans go in the CMS; the footer text field stays; DLD is told the logo is changed on request; the 24 alt texts Litljómi drafted are imported and DLD is told they are drafts; a new project appears first until dragged.
- Four things are Einar's to tell DLD (section 8 of the model). Nothing has been sent.

### 2026-11-12: how the work runs

Asked how to make the workflow more efficient, the coordinator proposed seven changes. Einar: "**apply all of it, use a workflow**".

- **Lanes off the stack start now:** `modules/dld`, the content converter and the site integration in `dld-is`, the import command, the editor fixes. Only work that needs the database queues for the local stack.
- **A second local stack** is being built so two agents can run database and browser tests at once.
- **Fewer, larger PRs:** slices are merged where they touch the same files (L4 with L5, A6 with A10).
- **Merge rule relaxed:** a branch need not be updated when `main` moved only under `docs/` (now in `CLAUDE.md`).
- **Tighter briefs:** agents read `docs/agents/CONTEXT.md` and `AGENT-CONTEXT.md` here, with exact files, and leave full suites to CI.
- **Workflow scripts** run build, review and fix for each slice. The coordinator merges.

### 2026-11-13: the destination, and no date

Asked for a target date, Einar: "**i do not want to have any target date for the dld.is prod deploy. I only care about completing the DLD onto the CMS quickly, where: editor can access vefstjorn.is (no demo subdomain); CMS connects to dld.litljomi.is. the client site domain will then be switched eventually...**"

- Done is: DLD's content in tenant `dld` on production, `dld.litljomi.is` rendering from the CMS with publishes confirmed live, DLD's editors able to sign in at vefstjorn.is. The switch to `dld.is` is outside this work.
- No separate preview host and no DNS record. The site branch therefore has to merge into `dld-is` `main`, which the client's review frame shows; the pages are the same. The coordinator reads his words as covering that merge and still asks for his yes at the moment (PLAN.md, E5).
- A5 (move or retire a site) leaves the path. D2 ("lets aim for cms completion before launch...") is untouched; the launch simply has no date.

### 2026-11-13: the fast lane

After an adversarial review of how the work runs (by the coordinator and by an independent reviewer), offered three packages, Einar: "**your recommendation of '2. Fast lane' looks sound.**"

What that package said, and so what now holds:

- **One integration PR** lands the eight open PRs: all merged into one branch, collisions and conflicts fixed once, then one CI run, one browser run, one upgrade rehearsal, a boundary review of the overlapping files, one merge. Now also in `CLAUDE.md`, "How work runs".
- **Parallel lanes start from that branch at once:** DLD's module, the site's switch to the CMS, the import rehearsal.
- **Copy in two batches:** the platform's strings now, DLD's labels and the handbook later. This replaces "one batch" for this onboarding.
- **Standing permission** to clear the npm cache and prune Docker's unused images when disk runs low.

Not ruled on, and settled by the coordinator: the library's "Á vefnum" label follows spec §7.4 (shown only once a publish is confirmed live), as a small PR after the integration PR.

### 2026-11-13: who deploys

Asked "Do production deploys stay with you, as the plan has it?", Einar: "**Coordinator deploys**".

- The coordinator runs `supabase db push` and the push to `production`, by PLAN.md WP2's steps. This replaces "Owner: Einar" in runbook §8 for this onboarding.
- Checked the same day: `supabase db push --dry-run` runs from the Hub checkout without a typed password, and lists one pending migration (L1's, on `main` since #74).
- Unchanged: the three destructive Supabase commands, and every key and secret, stay Einar's.

### 2026-11-13: copy batch 1 (E1)

Asked "Do you approve copy batch 1, with your corrections?", Einar: "**Approve as written**".

- Every string in [copy-batch-1.md](copy-batch-1.md) is approved as it stands in `is.ts` on `integration/track-a` (`dc6d338`), "Hlaða upp mynd" included. No corrections PR.
- The coordinator's reading: the three strings listed under "need a decision" (`picker.confirmMany`, `upload.progress`, `editor.list.noRoom`) are approved as written too; the suggested forms are not applied. They stay recorded there should he want them later.

### 2026-11-16: session #3

- Opening rule: "**its important to not get lost in small edge cases.**"
- "**no, dont start WP9 yet, but you may start The clean-up: the finished Hub and site worktrees, merged branches (keeping cms/converter), and disk.**"
- The rest of session #3 was Einar's own editor requests (PRs #94 to #101); their rulings are in the platform record, [docs/platform/STATUS.md](../../platform/STATUS.md).

### 2026-11-17: the handoff to session #4

Einar, asking for the handoff: "**You did not start any of the defined tasks. Those should be exactly where Session #2 left them: the handbook approval, the email to DLD, E7 (inviting editors, the walkthrough), and the leave-behind docs (WP9). Session #4's job is those tasks.**" Then, on the analysis:

- "**Session #4 is one coordinator for both tracks, not DLD only: the editor and platform work, and DLD's onboarding. Build the handoff so the tracks stay apart inside it**"
- Records: "**Create a Hub record of its own (you choose the place under docs/) for production's state, the deploy log and an editor changelog: one line for every change an editor can see. Move this session's per-PR write-ups there. DLD's STATUS.md stays about DLD and links to it.**" (It is [docs/platform/STATUS.md](../../platform/STATUS.md).)
- "**In START.md, tell Session #4 to run visual and design iteration in a side session or an agent that reports back, and to keep its own thread for decisions, merges and deploys. Default effort medium; high for the handbook rework and for anything touching invitations, auth or production data.**"
- "**Visual work: I see it running before the PR opens (a local build and short recordings at normal speed).**"
- "**At the start of each working day Session #4 gives me both tracks in two lines each, so neither disappears behind the other.**"
- The freeze: "**It starts when I say, not now: I still have editor changes to make. Until then every editor-visible change gets its changelog line and the handbook is not reworked. When I call the freeze: rework the handbook's text, re-shoot all 14 screenshots (don't triage them), fix the walkthrough checklist and invitation steps, then my approval, the email, E7.**" And: "**Write the freeze line into PLAN.md in the words of your answer to question 2.**"
- The draft „test 1234567": "**it is mine; it may be deleted.**"
- The two leftovers in the DLD workspace (`.playwright-mcp/` and the `motion-lab` entry in `.claude/launch.json`): "**remove both.**" Done the same day.
- **"Afrita slóð" and "Slóð afrituð": approved.**

### 2026-11-17: session #4

- The brackets round his rulings of 2026-11-17 in the records: "**They are real rulings; the brackets came from a draft. Remove the brackets, keep the words.**" Done in this file, PLAN.md and the platform record.
- The release after an unpublish (28 and 31): "**is not an open question. It is the housekeeping release in docs/architecture.md §7.2.**"
- The three entries without a check row (`ingolfstorg`, `home`, `contact`): "**Read-only: find out why, and what the editor shows me for each. Report it; fix nothing without my word. Add it to PLAN.md as a step before the walkthrough.**" Result in "Today"; the step is in PLAN.md WP8, step 2.
- The draft „test 1234567": "**Delete my draft "test 1234567" from production. This is my word for deleting production data, for this one entry only, and the one exception to "never write with the connector's SQL".**" With: "**releases, publish requests and audit rows point at it. Do not delete or change any of those to make it go. If the entry cannot be removed without touching them, stop and tell me; archiving is the fallback.**" It cannot; stopped, nothing written ("Today").
- His editor changes: "**This list is closed. When these are done I call the freeze. Anything I think of later waits until after the walkthrough, unless I say otherwise. Run the look of each in a side session and show me running builds in turn, before any PR opens.**" The list itself is to come.

- „test 1234567": "**archive it through the editor, the supported way, not with SQL.**" Done 2026-11-17.
- The archive: "**the untitled empty one is mine. The five titled "Prófun … (má eyða)" are test entries left by the earlier sessions' checks; record them as that. Leave the archive as it is for now, and add one step to WP8, before the walkthrough: my decision on whether to clear the test entries out of it.**"
- The three entries: "**accepted. All 62 are confirmed live; correct the "59 of 62" wherever the records still say it.**"

- The freeze: "**The mail check is done: both links go straight to vefstjorn.is and the design reads fine. I call the freeze. Start WP7 by PLAN.md's steps.**" With: "**Run the handbook rework and the 14 screenshots in a side session or agents, not in your own thread.**" and "**Clear the four worktrees; I have what I want from them.**"

- The handbook (E6), in the WP7 side session: "**Approved, file it**". Before that, there: the account page's screenshot added and the images renumbered 01 to 15.

### 2026-11-17: after the handbook's approval

- The email: "**I send it myself. I will tell you when it is out and what DLD reply. Until then nothing on E7.**"
- "**Captions and credits: included, if DLD want them shown. Icelandic only: not in the email; I will be ready for it at the walkthrough.**"
- The archive, correcting the coordinator: "**By the code, a published archived entry never reaches the site: api.worker_release_snapshot includes only entries with archived_at null. So the test entries are not "one click from DLD's live site". And profun-tengla-ma-eyda has one publish request row, so it cannot be deleted under my earlier condition. I am not clearing the archive before the walkthrough.**" And: "**Record one open item for after the walkthrough: a guard that refuses to publish an archived entry, in the database and in the editor. Do not build it now.**"
- The handbook: "**No warning about the archive. Add one line to the walkthrough checklist instead: I say it out loud.**" And: "**Change „Þjónustan“ to „Þjónusta“ in both places (§4.9 and §14), since the site says „Þjónusta“. Rebuild the PDF from the same source, change nothing else, and file it over the current one. Tell me if any page break moved.**"
- The video test: "**yes. On production, make one throwaway project draft, add one video with a title and a still, and look at it with „Forskoða“. Do not publish it. Then archive the draft and the still image, and record it. If anything gets published by mistake, withdraw it at once and tell me.**"
- The DLD workspace's own records (ED-24 and LB-3 closed in `docs/open-items.md`, the project-log entry, `drafts/README.md`, the stale notes in the two e7 files) were updated from his Cowork session: "**Leave those alone.**"

- 2026-11-17, on DLD's reply: "**I am not answering #36 separately. Its answers go at the top of „Vefstjórnin er tilbúin“, before the vefstjórn news.**" The coordinator finishes the draft: "**Start by asking me those six decisions, in one round. Then write. Then show me the whole email as it would be sent, and wait for my reading. I send it myself; you never send anything.**" And: "**Keep the email's contents, addresses and prices out of the Hub repository.**"

- WP9: "**start WP9 now, leave the walkthrough part open**" (2026-11-17). And on his second account in `dld`: "**my second account in tenant dld is deliberate.**"

### 2026-11-17: WP9's result

- Merged to `main` at `555bd23` after the coordinator's check (docs only; no client names, addresses or prices in the generic files): `docs/clients/ONBOARDING.md` (new: 16 steps, each with who, before, done and the trap; steps 13 and 14, inviting editors and the walkthrough, are marked to be completed after the walkthrough), `docs/runbooks/operations.md` §1 and §2, `docs/agents/CONTEXT.md`, `AGENT-CONTEXT.md`, `ENHANCEMENTS.md` (Track B untouched), and `docs/architecture.md`.
- The coordinator's call, no new ruling of Einar's: the spec's §9.2 now gives the order as practised (module, tenant, import, then the site), since a site's build fails while its tenant has no release.
- Left by the side session for a ruling or later work, nothing changed: places where the spec and the code differ (no logo in `branding`; extension points and help-text overrides not built; a site's CI parses no fixture bundle; the spec's header still says „Not yet implemented"; §7.4 says backoff „comes later" though it exists; §8.5 and §11.1 still name a staging project; the Revisions list lacks entries for several shipped features).

### Gates still ahead, each needing Einar

- Track B rows, whenever he wants them ([ENHANCEMENTS.md](ENHANCEMENTS.md)).
- His steps in [PLAN.md](PLAN.md): the tenant (E3), the import (E4), connecting the site (E5), copy batch 2 and the handbook (E6), inviting editors (E7).
- The switch to `dld.is`, whenever he wants it.

## Open questions

**For DLD, through Einar** (a meeting is proposed for 2026-11-13; no reply was logged as of 2026-11-12):

1. Who edits, and in which language should the admin and handbook be?
2. How large is the backlog, and who enters the first batch?
3. (Withdrawn 2026-11-13: no date is attached to the site's opening on `dld.is`.)
4. Where does a new project appear in the list?
5. Captions and photographer credits: shown, and where?

**For Einar, at the content model:**

- The logo cannot be self-service on the Hub (SVG is not an accepted image type), though the offer lists it. Who tells DLD?
- Footer text and the home page's slogans: in the CMS or in code?
- "Tengd verk" on the service pages and the six projects on the home page: who maintains them after launch?
- Which of the candidate platform additions are needed before DLD's editors start.

**Technical, still open:**

- How fast hosted storage copies images at publish. Measured only locally.
- Whether a site on Vercel really answers 500 when storage is unreachable right after a publish (ENHANCEMENTS.md A8). Seen on a local server only.
- Answered by A4 (#80, not merged): a local stack delivers images; a full rehearsal ran on slot 2.
- Settled on 2026-11-13: the CMS connects to `dld.litljomi.is` itself, a custom domain, which Vercel's protection does not cover. No extra host and no DNS record are needed.

## Verified by the coordinator

Checked at the source on 2026-11-12, not taken from a report.

| Fact | Where |
|---|---|
| `dld-is` is Next.js 16.2.4 with `output: "export"` and `images.unoptimized`; `main` = `13f1df0`, clean, in sync | `dld-is/next.config.ts`, `package.json`, `git status` |
| Vercel project `dld` serves `dld.litljomi.is`; protection is on for everything except custom domains | Vercel connector |
| Production holds two tenants (`demo`, `labak`), a 13 MB database, about 5 MB of media | Supabase connector, read-only query |
| The SDK needs a POST route on the site; the live check polls for 60 seconds | `packages/sdk/src/revalidate-handler.ts`, `apps/cms/src/privileged/worker/live-check.ts` |
| An `absent` check on a shared page needs the marker gone and a 200; on the entry's own path it needs a 404 | `live-check.ts`, `evaluateCheck` |
| The CLI has no import command | `tools/cli/src/cli.ts` |
| The image field takes one file; nothing in the editor calls `archive_entry` or `archive_asset` | `apps/cms/src/editor/form/fields/ImageField.tsx`; grep of `apps/cms/src` |
| Slugs are derived with Icelandic letters mapped (þ, ð, æ, ö and accents) | `packages/schema/src/slugify.ts` |
| Supabase Free: 500 MB database before read-only, pause after 7 days of low activity, no backups. Pro: daily backups for 7 days, database only | Supabase documentation |
| The client report's key quotes match the email history and the meeting notes | DLD workspace, `notes/` |

Not verified, carried as open: the Free plan's 1 GB storage figure; Vercel's image-optimisation allowance on Pro; Next.js's 2 MB cache item limit.

## Where things are

| Thing | Place |
|---|---|
| **The plan: work packages, Einar's steps, traps** | [PLAN.md](PLAN.md) |
| The ready script for WP1 | [workflows/land-track-a.js](workflows/land-track-a.js) |
| Roadmap (the record; stages 3–8 replaced by the plan) | [ROADMAP.md](ROADMAP.md) |
| Recon: what DLD needs, argued for the client only | [recon/client-needs.md](recon/client-needs.md) |
| Recon: the site's code, content model and data seam | [recon/site-map.md](recon/site-map.md) |
| Recon: what the Hub offers, argued for the platform only | [recon/platform-offer.md](recon/platform-offer.md) |
| Prices, payment terms, emails, contact details | The DLD workspace only. Never in this repository |
| Client-facing drafts (handbook, messages) | The DLD workspace, `drafts/`. Einar sends |
| Prompts for agents working in `dld-is` | The DLD workspace, `metaprompts/` |

This folder is committed like any other docs (ruling D5). The repository is public for now, so prices, payment terms, emails and contact details still stay out of it.

## Found along the way

Not acted on. Each is somebody else's record to correct.

**The DLD workspace's `CLAUDE.md` against its own sources** (from the client pass; the first two are checked):

- "DLD chose to add content themselves": the meeting record says "Both", and that they could do it through the CMS to learn it. Who enters the backlog is unsettled.
- News editing is missing from the offer's CMS line items as listed (D4–D8), though it is the first item on the offer's vefstjórn page.
- Open item ED-20 cites only the offer's page 2. Page 3 is equally broad, and the later narrowing dropped logo and footer text without anyone telling DLD.
- "The week of 2026-11-02" for Dagný's review is stale; a later email moved it.
- "8 posts full-bleed, 6 S1" counts 14 posts; 18 are built.
- Open item LB-1's list lacks the later promises: Christmas cards with a year-only date, staff image swaps.

**The Hub's records** (from the platform pass):

- Fixed in PR #69: the runbook's stale "Vista slóð" step.
- OPEN-ISSUES S20 is still listed P1 though M5 is accepted. Minor 17 (security headers) is listed open; the code sends them.
- `modules/m4-probe` is still registered in the CMS though its tenant was deleted.
- The spec describes module features that are not built: a logo in `branding`, help text, `extensions`, document actions.
