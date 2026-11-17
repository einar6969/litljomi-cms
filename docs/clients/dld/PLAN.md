# DLD onto the Hub: the plan

| | |
|---|---|
| Written | 2026-11-13, after Einar chose the fast lane |
| Replaces | The "Merge phase" notes in [STATUS.md](STATUS.md) and stages 3–8 of [ROADMAP.md](ROADMAP.md) |
| State of things | [STATUS.md](STATUS.md). This file says what to do; that one says what is true |
| Approval | Einar chose the fast lane and restated the destination on 2026-11-13 (his words are in STATUS.md). This file is the coordinator's write-up of both |
| Rule for this file | When a work package finishes, tick it in the map and write the result in STATUS.md. Change a step here only with a line saying why |
| Updated | 2026-11-17 by session #4 on Einar's adjustments (copy rule, his steps table, WP8 step 2). Before that, 2026-11-17 by session #3 for session #4, on Einar's rulings of that day: one coordinator for two tracks, the freeze, WP7 and WP8 rebuilt around it, the editor track added. The platform's own record is [docs/platform/STATUS.md](../../platform/STATUS.md) |

## 1. Destination

Einar, 2026-11-13: "i do not want to have any target date for the dld.is prod deploy. I only care about completing the DLD onto the CMS quickly, where: editor can access vefstjorn.is (no demo subdomain); CMS connects to dld.litljomi.is. the client site domain will then be switched eventually..."

**Done means all four:**

1. Tenant `dld` exists on production and holds DLD's content, published: 40 projects, 18 news posts, 2 people, the home and contact singletons, 227 library files (235 image uses; identical photographs are stored once).
2. `https://dld.litljomi.is` renders from the CMS. A change published at `https://vefstjorn.is/t/dld` shows there and reaches "Birt á vef" (written "Birt á vef ✓" until PR #97 made the check an icon).
3. DLD's editors can sign in at vefstjorn.is and have a handbook. Inviting them is Einar's step.
4. The next client can be onboarded from the docs and code left behind.

**Not in this plan:** the switch from `dld.litljomi.is` to `dld.is`, and with it A5 (move or retire a site). No date is attached to anything here.

## 2. How the work runs

Einar approved the fast lane on 2026-11-13 ("your recommendation of '2. Fast lane' looks sound"). These hold for the rest of the onboarding:

- **Parallel work lands as one integration PR.** All heads are merged into one branch, collisions are fixed there once, and that branch is what gets tested and reviewed. The pass on its exact head is still a reviewer agent's.
- **Verify before merging, not after:** CI, the full browser suite on a stack, an upgrade rehearsal of the migrations on a database with rows, and the boundary reviewers on every file more than one PR changed.
- **Lanes that don't wait for each other start together**, from the integration branch where they need its code.
- **A re-review is done by the reviewer that failed the PR**, on the fix alone. The security reviewer reads again whenever a fix touches a migration, `privileged/` or sign-in.
- **Builders push and return.** A cheap agent watches CI; builders don't sit in `gh pr checks --watch`.
- **The coordinator settles technical choices** agents leave open, at once, and records them. Only product, copy and the ask-first list go to Einar.
- **The coordinator deploys to production** (Einar, 2026-11-13: "Coordinator deploys"), by WP2's steps and no others. `supabase db push` works from this checkout without a typed password (dry-run checked on 2026-11-13). The three destructive Supabase commands still need Einar.
- **Copy:** both batches (the platform's strings, DLD's labels) are approved and on production. Any new or changed string an editor sees is approved by Einar in his own words, string by string, before it merges.
- **Disk:** the coordinator may run `npm cache clean --force` and `docker image prune -a -f` without asking when less than 5 GB is free.
- **Models:** the large model for boundary building and for the spec and security reviews of boundary code; the middle one for app logic, quality reviews and compiling; the small one for watching CI and mechanical checks.

Added 2026-11-17, Einar's rulings for session #4 (verbatim in STATUS.md, "Rulings, 2026-11-17"):

- **One coordinator, two tracks, kept apart:** the editor and platform work, recorded in [docs/platform/STATUS.md](../../platform/STATUS.md); DLD's onboarding, recorded in STATUS.md here.
- **Visual work is seen running before the PR opens:** a local build and short recordings at normal speed, shown to Einar. His look is the acceptance; the spec and the tests are not.
- **Visual and design iteration runs in a side session or an agent that reports back.** The coordinator keeps its own thread for decisions, merges and deploys.
- **Every editor-visible change gets its line** in the platform record's editor changelog.
- **At the start of each working day:** both tracks to Einar in two lines each.
- **Effort:** medium by default; high for the handbook rework and for anything touching invitations, auth or production data.

## The freeze

**Called by Einar on 2026-11-17**, with production at `b32b1b7` and the hosted email templates applied: "I call the freeze. Start WP7 by PLAN.md's steps."

Einar, 2026-11-17: "It starts when I say, not now: I still have editor changes to make. Until then every editor-visible change gets its changelog line and the handbook is not reworked. When I call the freeze: rework the handbook's text, re-shoot all 14 screenshots (don't triage them), fix the walkthrough checklist and invitation steps, then my approval, the email, E7."

The line, in the words of session #3's answer that he asked to be written here:

- **Freeze:** yes, until the walkthrough is done and the handbook re-shot.
- **Frozen:** anything an editor sees or reads that the handbook or walkthrough describes. That's strings, the entry page, the publish panel, lists, the sidebar, dialogs and the save status.
- **Allowed:** fixes that change nothing on screen, or bring it back in line with the docs (#101 is the model); security and dependency updates; backend work; other tenants' modules.
- **Each allowed change:** checked against the handbook before it merges.
- **After the walkthrough:** "handbook updated" becomes part of done for any change an editor can see.

## 3. Map

| | Work package | Starts | Needs | Einar |
|---|---|---|---|---|
| ☑ | **WP1** Land Track A as one integration PR | Now | Both stacks | none |
| ☑ | **WP2** Deploy to production | WP1 merged | none | none |
| ☑ | **WP3** Finish DLD's module | Now, from WP1's branch | CI only | none |
| ☑ | **WP4** The site reads from the CMS | Now, from WP1's branch | A stack, once WP5 has data | none |
| ☑ | **WP5** Rehearse the import locally | WP1's branch builds, WP3 has a head | Slot 2 | none |
| ☑ | **WP6** Production: tenant, import, connect the site | WP2, WP3 deployed, WP4 and WP5 passed | none | **E3, E4, E5** |
| ☑ | **The editor track** Einar's own editor changes | Now, change by change | A local build to show | names each change, looks before the PR |
| ☑ | **WP7** Copy and handbook | Copy done; the handbook is reworked when Einar calls the freeze | A local copy of the CMS from the export | **F** calls the freeze, **E6** approves |
| ☐ | **WP8** Editors | After WP7 | none | **E7**: email, invitations, walkthrough |
| ◐ | **WP9** Leave-behind | Done 2026-11-17 except the invitation and walkthrough parts, which wait for E7 (merged `555bd23`) | none | none |
| ☑ | **Clean-up** disk, worktrees, branches | Done 2026-11-16 | none | ran the remote branch deletion |

**Running now:** nothing. WP7 is done and the email is sent (2026-11-17). WP8 waits for DLD's reply and Elisa's return. WP9 is merged except its walkthrough parts. WP1 to WP6, the clean-up and the editor track are done; the freeze is called. WP8 follows WP7 and Einar's approval; WP9 waits for his word.

## 4. Einar's steps, in order

| | What he does | When | About |
|---|---|---|---|
| E1 ☑ | Reads and approves copy batch 1 (the platform's new strings) | Any time after WP7 hands it over | 20 min |
| E2 | Nothing: the coordinator deploys ("Coordinator deploys", 2026-11-13). The number is kept so the others don't move | | |
| E3 ☑ | Provisions tenant `dld`, and an editor address he controls for the import, one with no authenticator set up (runbook §2, steps 7 and 8) | After the deploy that carries the module | 5 min |
| E4 ☑ | Runs the production import, signed in as that editor: the first batch, a look, then the rest | After E3 and a clean rehearsal | Measured in WP5 |
| E5 ☑ | Sets the site's variables on Vercel project `dld`, provisions the site at `https://dld.litljomi.is` and its preview (runbook §2, 11b–11d), and says yes to merging the site branch into `dld-is` `main` | After E4 | 15 min |
| F ☑ | Calls the freeze (called 2026-11-17) | When his own editor changes are done | one word |
| E6 ☑ | Approves the handbook (copy batch 2, DLD's labels, is approved and live) | After the freeze and WP7's rework | 20 min |
| E7 | Sends the one email to DLD, runs the `provision editor` commands once DLD has named its editors, holds the walkthrough (WP8) | After E6 | his call |

The coordinator prepares every command for these with its values filled in, and never reads or prints a secret.

## 5. Work packages

### WP1. Land Track A as one integration PR

**Goal.** `main` holds all eight reviewed PRs, tested together.

**Start from.** `origin/main`, branch `integration/track-a`. Run it with the ready script: `Workflow({ scriptPath: "/Users/einarzoega/litljomi-cms/docs/clients/dld/workflows/land-track-a.js" })`. Read the script first; it carries the briefs.

**Merge order,** each with `git merge --no-ff`, so the PRs show as merged:

| # | Branch | Head |
|---|---|---|
| #73 | `fix/editor-probe-findings` | `7bff99a` |
| #82 | `feat/media-library-l6` (carries #78 and #81) | `922ef79` |
| #76 | `feat/media-library-l3` | `4ff5d03` |
| #79 | `feat/a7-live-checks-without-own-path` | `474dc48` |
| #77 | `feat/a12-manual-ordering` | `78b7ccb` |
| #80 | `feat/a4-local-rehearsal` | `411ef5d` |

**Conflicts to expect** (from a test merge in this order):

- #76: `docs/architecture.md`.
- #79: `packages/schema/src/__tests__/module.test.ts`.
- #77: `apps/cms/src/app/globals.css`, `apps/cms/src/privileged/worker/deliver.ts`, `…/worker/__tests__/build-release.test.ts`, `modules/demo/src/index.ts` and its test, `apps/demo-site/src/types/cms.ts`.
- #80: `apps/cms/src/privileged/worker/build-release.ts`, `…/worker/projection-context.ts`, `…/worker/__tests__/build-release.integration.test.ts`, `tools/cli/src/import/report.ts`.

Keep both sides' behaviour. Regenerate `modules/demo/schema.snapshot.json` (`pnpm check:schema --update`) and the demo site's types (`gen-types`); never hand-merge them.

**Fixes on the branch,** one commit each:

1. **Migration number.** Rename A7's `20261112210000_nothing_checked.sql` to `20261112220000_nothing_checked.sql`. L3 keeps `…210000`, A12 keeps `…230000`.
2. **Function replaced twice.** A12's migration replaces `api.worker_release_snapshot` from the old body and would remove L3's `caption` and `credit`. Rebuild A12's version on L3's body. Both `118_media_library_delivery.test.sql` and `118_manual_order.test.sql` must pass. Then list every object two of the new migrations both replace; today it is only this one.
3. **Broken spec on `main`:** `apps/cms/e2e/design.spec.ts:383`, where "Bæta við" now matches two lists. Test only.
4. **CI runs twice per push:** in `.github/workflows/ci.yml`, limit `push` to `main` and `production`.
5. **Versions.** The SDK ends at 0.2.2 (L3) and rich-text at 0.2.1 (A4). #79 and #77 change no file under `packages/sdk`. If the integration makes `bundle.ts` type an entry reference's `path` as nullable, raise the SDK to 0.2.3 (runbook §2, the version rule).

Nothing else changes behaviour on this branch.

**Verify, in parallel, on the pushed head:**

| Check | Who | Where |
|---|---|---|
| CI | a small agent watching `gh pr checks` | GitHub |
| The full browser suite, with A12's `manual-order.spec.ts`, which has never run | a middle agent, reporting only | slot 1 |
| Upgrade rehearsal: a database at `origin/production`'s migrations with seeded rows and a published release; apply the four pending migrations without a reset; the old worker builds a release from the new functions; then the new code publishes | a large agent, reporting only | slot 2 |
| Spec and security review of the overlap: the three new migrations, `build-release.ts`, `projection-context.ts`, `deliver.ts`, `process-request.ts`, `live-targets.ts`, `privileged/preview/`, `packages/schema/src/module.ts` and `projection.ts` | the boundary reviewers | read only |
| Quality review of the integration-only commits | the quality reviewer | read only |

The eight PRs' own content is already passed. Reviewers read the integration-only commits and the combined behaviour of the overlapping files.

**Done when.** One `Review: PASS <sha>` from a reviewer agent on the final head; CI green; the browser suite's counts recorded; the rehearsal passed. The coordinator merges with a merge commit, then checks that #73 and #76–#82 show as merged (close any that don't, with a comment naming the integration PR).

**Then,** one small follow-up PR, app logic tier: the library labels a file's use "Á vefnum" before the publish is confirmed live. Spec §7.4 says success is never shown before its proof. Follow the spec. This is the coordinator's call; Einar was asked on 2026-11-13 and did not rule.

### WP2. Deploy to production

**Goal.** `production` equals `main`, with the four migrations applied.

**Steps.**
1. Read what goes out, as runbook §8 says: `git diff --name-only origin/production origin/main -- supabase/migrations`, and the grep for drops. Four files are expected: `20261112200000`, `…210000`, `…220000`, `…230000`. No drops.
2. Only if WP1's upgrade rehearsal passed on the merged head: confirm `cat supabase/.temp/project-ref` prints `rwpgpfsmhhtimauvpoyt`, then run `supabase db push --dry-run` and check it lists exactly the files from step 1. Then, with nothing in between: `supabase db push`, `supabase migration list`, `git push origin origin/main:refs/heads/production` (a fast-forward; never forced).
3. If `db push` fails, stop: don't push `production`, and tell Einar. The one exception is a lock timeout, which changed nothing: run it once more. Never `db reset --linked`, `config push` or `migration repair`.
4. Check: `supabase migration list` shows no local-only version; `vefstjorn` has a Ready deployment of the merged commit; a publish on `demo` reaches Live; LABAK's site still renders; the Supabase advisors show nothing new.

**Done when** all of step 4 holds; say so to Einar in one line. A deploy that carries only WP3's module has no migration: `db push` has nothing to do, and steps 2 and 4 are repeated.

### WP3. Finish DLD's module

**Goal.** `modules/dld` is merged and deployed, matching [content-model.md](content-model.md) exactly (names are final).

**Start from.** PR #71 (`feat/module-dld`, passed at `33ed9aa`, now conflicting). Rebase its work onto `integration/track-a` while WP1 verifies, then onto `main`.

**Steps.** Bring it up to date. Add what it was waiting for: the site entries and live checks for `person`, `home` and `contact` (A7: no path of their own; the pages they show on), manual ordering for `project` (A12), the `video` lists (A11). Write `schema.snapshot.json`. Labels in Icelandic, listed as DRAFT for batch 2.

**Review.** App logic: one combined review. Nothing in it touches core beyond the registry line.

**Done when** merged under the merge rule and on production (WP2 again if it already ran).

### WP4. The site reads from the CMS

**Goal.** On branch `cms/integration` of the site repository (`dld-is`, at `d604687`), every page renders from the CMS's bundle and matches today's pages.

**Rules.** Work in a worktree of `dld-is`, never its main checkout, and never push its `main`: every push there shows in the client's review frame. Read the DLD workspace's `CLAUDE.md` for the site's invariants (the Next.js 16 rule, one `<h1>`, all copy in `src/content/`, the noindex switches untouched). The brief goes in the DLD workspace's `metaprompts/active/`, like the three there.

**Steps,** following runbook §2 "The site's code" (Site 1 to Site 9):
1. Vendor the SDK and renderer with `pnpm pack:sdk` from the Hub's merged `main`; generate the types from `modules/dld` with `gen-types`.
2. Swap the inside of the site's data layer (`src/data/`, already async) from its own content files to the SDK. Fixed text stays in `src/content/`. `legacyPath` stays in the site (content model §"not imported").
3. Add the revalidation and preview routes, the entry and release markers, and `notFound()` for a removed entry.
4. Allow the CMS's media host in `next.config`.
5. Remove the content files the CMS now owns, once step 6 passes.
6. Compare: against WP5's local tenant, all 64 pages and the 404 match today's output, apart from a written list of expected differences (image addresses, markers).

**Review.** A parity reviewer on the page comparison; a quality reviewer on the code.

**Done when** step 6 passes and a publish on the local stack shows on the local site and is confirmed live.

### WP5. Rehearse the import locally

**Goal.** The whole of WP6 has been done once on a local stack, and its numbers are known.

**Where.** Slot 2, with A4's commands (`provision --local`, `import --local`), from `main` after WP1 or from `integration/track-a` before.

**Steps.**
1. Provision tenant `dld`, a site and an editor locally.
2. Regenerate the manifest from the site's branch `cms/converter` (`aef0cd1`).
3. `import --dry-run`, then the import. Record the time per batch and in all.
4. Read the comparison report. It must show no difference that isn't explained.
5. Run WP4's site against it and do WP4's step 6.
6. Rehearse WP6's order exactly: tenant, import and publish with no site connected, then the site, then one publish that must reach Live.
7. With DLD's real images in the library, do the trials still owed: thumbnails for the largest files, twelve files in one upload on a slowed connection, the picker at 375 px and at desktop width.

**Done when** steps 4, 5 and 6 pass and the timings are written in STATUS.md.

### WP6. Production: tenant, import, connect the site

**Order,** as rehearsed. The runbook says a site's build fails while its tenant has no release, so content comes first.

1. **E3.** Einar provisions the tenant and the import's editor.
2. **E4.** Einar runs the import with `--first-batch-only`. The coordinator reads the result and measures how long hosted storage takes to copy the images (unmeasured until now). Then the rest.
3. The comparison report is clean. Entries end at "Enginn vefur tengdur", which is right at this point.
4. **E5.** Einar sets the three plain variables on Vercel project `dld`, provisions the site at `https://dld.litljomi.is` with its webhook secret, and sets up preview.
5. **E5.** On Einar's yes, `cms/integration` merges into `dld-is` `main`. Vercel builds from the bundle.
6. Check every page of `dld.litljomi.is` against the page list from WP4. Publish one small change at vefstjorn.is: it shows on the site and reaches "Birt á vef ✓". Preview works.
7. Keep the import's ledger and report in the DLD workspace (`reports/`), not in this repository.

**If step 6 fails,** the site's previous deployment is one click away in Vercel (Einar), and `dld-is` `main` can be reverted with a new commit. Nothing in the CMS needs undoing.

**A8 belongs here in time, not in place.** Whether a site answers 500 when storage is unreachable right after a publish is a platform question. Test it on the demo site on Vercel, never on `dld.litljomi.is`. Aim to know the answer before step 5; if the test would hold step 5 up, tell Einar and let him choose.

**Done when** step 6 holds. Destination points 1 and 2 are then met.

### The editor track: Einar's own changes, until the freeze

Einar, 2026-11-17: "I still have editor changes to make." Generic Hub work; recorded in [docs/platform/STATUS.md](../../platform/STATUS.md), not here.

**Steps, for each change Einar names.**
1. Iterate the look in a side session or an agent that reports back, from [docs/design/editor-craft.md](../../design/editor-craft.md) and the Motion Lab (`docs/design/motion-lab/`) as the reference. The coordinator's thread holds only decisions, merges and deploys.
2. Before the PR opens: a local build of the branch on the stack and short recordings at normal speed of each interaction (the Playwright MCP records video), with a few lines on what to try. Einar looks and says it looks right.
3. PR, a reviewer's `Review: PASS <sha>` on the head, CI green, merge on Einar's word; deploy by WP2's steps.
4. Its line in the platform record's editor changelog and deploy log; any new or changed string approved by Einar in words.

**Done when** Einar calls the freeze. **Einar's step:** names each change and looks at it before the PR.

### WP7. Copy and handbook

**Done:** copy batch 1 (E1) and copy batch 2 (E6's first half) are approved, built and on production. The handbook draft, with 14 screenshots, is in the DLD workspace's `drafts/` as Einar revised it on 16 November (screenshots taken 10:16–10:50, before PRs #95 to #101).

**Waits for the freeze.** Until Einar calls it, the handbook is not reworked (his ruling).

**Steps, when Einar calls the freeze.** Effort: high. **Steps 1 to 3 were done on 2026-11-17** (STATUS.md, „WP7, steps 1 to 3 done"); step 4, Einar's reading, is next.
1. **Rework the text** against `apps/cms/src/i18n/is.ts`, `modules/dld/src/index.ts` and every line of the platform record's editor changelog from PR #95 on. Known wrong on 2026-11-17:
   - „Birt á vef ✓", six times (§0 line 67; §3 lines 166, 205, 207, 209, and the table at 234): now „Birt á vef", with a check icon.
   - „Breytt eftir birtingu" in §3's status table (line 222): now „Óbirtar breytingar".
   - §3 line 171, „Efst sjáið þið fyrst „Vistar…" og svo „Vistað"": the save status is now the cloud (Skýið): „Vistað" with a check at rest and after a save, „Vistar…" only when a save lasts past 0.3 s, the cloud open while typing.
   - §12 line 756, „Ekki er spurt aftur": unpublishing now asks „Viltu taka færsluna af vef? Hún hverfur af vefnum en er áfram hér og þú getur birt hana aftur." with „Já, taka af vef" and „Hætta við".
   - Not described, worth a line each: the list's one-click status filter, a row's „Forskoða" and „Afrita slóð", the phone's pinned bar.
   - From PR #104: „Skrá út" is no longer in the menu (§1 line 92 and the menu list at line 148); it is on the new page „Aðgangur", opened from the bottom of the menu. Line 119 („Sama leiðin dugar ef þið viljið skipta um lykilorð"): a password is now changed on „Aðgangur" („Breyta lykilorði": „Núverandi lykilorð", „Nýtt lykilorð", „Vista lykilorð"), and other devices are then signed out. Every password field has „Sýna lykilorð" (the eye).
   - From PR #103, once the hosted templates are applied: the emails' buttons read in capitals with an arrow („SAMÞYKKJA BOÐ →"), and each mail writes its link out under the button; the subjects and wording the handbook quotes are unchanged.
2. **Re-shoot all 14 screenshots** (Einar: "don't triage them") from a local copy of the CMS loaded from the export, never production, at the same crops; replace them in `drafts/handbok-myndir/`. Since 2026-11-17 there are 15, renumbered in the side session at Einar's word so they run in order: 01 sign-in, 02 the account page (new), 03 overview, 04 phone menu, 05 preview refused, 06 publish done, 07 new project, 08 picker, 09 one image, 10 the Verk list, 11 new news post, 12 a person, 13 Forsíða, 14 the library with a file open, 15 a link in text. (Until then: the same without 02, numbered 01 to 14.)
3. **Fix the walkthrough checklist and the invitation steps** (DLD workspace `drafts/2026-11-16-e7/`): `kynning-gatlisti.md` line 16 (the contact entry's „Breytt eftir birtingu", done on 16 November; the dashboard's draft is now „test 1234567"), item 10's „Birt á vef ✓", item 18's warning („án þess að spyrja aftur" is no longer true: it asks); `bodsferli-e7.md` line 14 (the same contact item). The email (`postur-til-dld.md`) was checked true on 2026-11-17; check it again against the changelog.
4. Einar reads the handbook and approves it or sends changes (E6). On changes: edit the one file, re-check the quoted strings.
5. On approval: remove the English preamble, move the file and `handbok-myndir/` into one dated folder under the DLD workspace's `drafts/`, and produce the format Einar wants to send (ask him: PDF or the Markdown).

**Done 2026-11-17:** Einar approved it („Approved, file it"); it is filed as `drafts/2026-11-17-handbok-vefstjorn/` in the DLD workspace (the PDF to send, the Markdown source, 15 screenshots).

**Done when** the handbook, its screenshots (15 since 2026-11-17), the walkthrough checklist and the invitation steps all match the editor as frozen, and Einar has approved the handbook in writing and it is filed. **Einar's steps:** F (the freeze), E6 (the approval).

### WP8. Editors

**Prepared, in the DLD workspace's `drafts/2026-11-16-e7/`:** one email to DLD (`postur-til-dld.md`), the invitation steps (`bodsferli-e7.md`), the walkthrough checklist (`kynning-gatlisti.md`). WP7 step 3 brings the last two up to date.

**Steps, after WP7, each at Einar's word.** Effort: high for anything touching invitations, auth or production data.
1. **Sent 2026-11-17**, with the handbook attached; one editor invited the same day, the other when she is back. Now waiting for DLD's reply. Before: Einar sends the email himself and says when it is out and what DLD reply; nothing on E7 until then (2026-11-17). Since 2026-11-17 the email also answers DLD's reply of 12 November (found that day); the coordinator finishes the draft with him. **The walkthrough is the meeting DLD proposed, after Elisa is back** (away a week from 13 November), and **E7 waits for DLD's answer to this email.** Its open decisions are settled: captions and credits are included if DLD want them shown; the Icelandic-only interface is not raised in the email. It asks DLD who gets access and when to meet.
2. Before the walkthrough: add one video through the live editor on a throwaway draft, look at it with „Forskoða", do not publish, then archive the draft and its still image (Einar, 2026-11-17: yes). **The archive is not cleared before the walkthrough** (Einar, 2026-11-17): an archived entry never reaches the site (`api.worker_release_snapshot` takes only `archived_at is null`), and `profun-tengla-ma-eyda` has a publish request row, so it cannot be deleted without removing one. At the walkthrough Einar says out loud that nothing is published from the „Í skjalasafni" list (a line in `kynning-gatlisti.md`). Done 2026-11-17: the video test (a draft with one video and an uploaded still, seen with „Forskoða", never published, archived; its still image archived by one guarded statement on his word, since the editor cannot archive a file); „test 1234567" archived through the editor; `home`, `contact` and `ingolfstorg` seen reading „Birt á vef" (all 62 entries confirmed live).
3. One `provision editor` command per address (tenant `a98c9da1-8c8e-45cc-ac96-03c016af94ef`), each address checked character by character; Einar runs them. The link lasts 24 hours since 2026-11-17 (one hour before), so an invitation can go ahead of the meeting. Done 2026-11-17 for DLD's first editor (not yet accepted that morning); the second is invited when she is back.
4. Check, read-only, that each editor has a membership and has signed in.
5. Einar holds the walkthrough.

**Risk (2026-11-17):** the handbook names today's categories in its text and screenshots. DLD mean to rework the categories; if they change before the walkthrough, redo those passages and screenshots (WP7 steps 1 and 2 for the parts affected) and rebuild the PDF. The PDF is not final until then.

**Done when** DLD's editors have signed in at vefstjorn.is and one of them has published a change that reached the site. Destination point 1 is then met for DLD. **Einar's step:** E7, all of it.

### WP9. Leave-behind

So the next client takes days, not weeks. **Started 2026-11-17** on Einar's word („start WP9 now, leave the walkthrough part open"; he had held it on 2026-11-16). Docs only. It runs in a side session on branch `docs/wp9-leave-behind`; the coordinator checks it against the records and merges it. The invitation and walkthrough parts stay marked open until E7 is done.

**Steps.**
1. `docs/runbooks/operations.md` §2: fold in what DLD taught (the order: content first, then the site; the import editor without an authenticator; one-line secret commands; the `--filter ./tools/cli` form; Preview variables; reconciliation is automatic; a publish takes about a minute).
2. A client onboarding checklist under `docs/clients/` from this plan's work packages, stripped of DLD's names.
3. `docs/agents/CONTEXT.md` and `docs/clients/dld/AGENT-CONTEXT.md`: bring up to date; move what is generic into the first.
4. `docs/clients/dld/ENHANCEMENTS.md`: mark what shipped (A2 to A4, A7, A8's result, A11, A12, L1 to L6), leave Track B as it is.
5. Fix the spec where practice moved: check `docs/architecture.md` against the list in STATUS.md's "Today".
6. Carry the two-track records into the generic checklist: a client's STATUS.md, the platform record with its editor changelog, and the rule that an editor-visible change updates the client's handbook.

**Done when** a fresh session could onboard a second client from the runbook and the checklist alone; say so to Einar in one line. **Einar's step:** none.

### Clean-up: disk, worktrees, branches

Session #3 may do this without Einar. The list is in [START.md](START.md), "Left to clean up". Confirm a branch is merged before deleting it; keep the site's `cms/converter`. **Done when** `git worktree list` shows only the main checkouts, merged branches are gone, and the disk has at least 10 GB free.

## 6. Later, outside this plan

- After the walkthrough (Einar, 2026-11-17, "Do not build it now"): a guard that refuses to publish an archived entry, in the database and in the editor.
- The switch to `dld.is`: A5, the site's own go-live checklist in the DLD workspace, DNS at Sýn.
- A9, a second admin language, if DLD asks.
- Track B, the library's later slices (L7–L12), and browser tests in CI.

## 7. Traps

- **`main-guard` is red on `main` after every direct docs push.** That is its design (it fails for any commit not from a merged PR). Don't investigate it.
- **`CI=true pnpm install`** in the main checkout after a merge changes the workspace.
- **zsh:** it doesn't split an unquoted variable into words, and `"$1:something"` is read as a modifier. Write `${1}` and loop over arrays. A check that prints nothing may not have run.
- **Slot 2** runs from its own worktree with `CMS_STACK_SLOT=2` on every command. Restart a stack after a branch switch that changes `supabase/templates/` or `config.toml`.
- **Disk:** about 6.5 GB free on 2026-11-13. Remove finished worktrees and `.next` folders as you go.
- **A report is not proof.** Check each PR's head, pass and CI on GitHub before merging.
- **Node 22.** The shell defaults to Node 20; pnpm 11 and `tools/stack/supabase.ts` need 22: prefix `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"`.
- **An editor change can make a client document wrong.** Check the platform record's editor changelog before trusting a handbook, checklist or email.
