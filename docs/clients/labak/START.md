# Starting a session: the Hub side of LABAK's onboarding

> **Historical (2026-11-22).** This was the handoff that started the CMS session. Einar then gave that session the whole remaining onboarding (section 2's split no longer applies), and the work it describes is done: technical completion was reached on 2026-11-23. Its facts are as of the morning of 2026-11-22 (section 4's "not pushed" was already wrong then). For the current state read [STATUS.md](STATUS.md); for the plan, [PLAN.md](PLAN.md).

The handoff to the dedicated CMS session, written 2026-11-22 by the LABAK coordination session. Paste the block below into a new Claude Code session opened in `/Users/einarzoega/litljomi-cms`, with the LABAK workspace (`/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK`) added as a working directory. The sections under the block are the handoff itself.

```
You are the Hub-side coordinator of LABAK's onboarding onto Litljómi CMS Hub, the Hub's second client after DLD. I'm Einar.

The plan is approved (2026-11-22): docs/clients/labak/PLAN.md, with the content model and the old-URL map approved the same day (E1) and the rich-text image enhancement approved as E5 option a. It follows docs/clients/ONBOARDING.md, with DLD (docs/clients/dld/) as the reference.

The work is split between two sessions (Einar, 2026-11-22):
- You: all implementation in litljomi-cms. That starts with stage 3 (opt-in images in rich text, through the library's existing picker; DLD's editor unchanged; I see it running before its PR opens) and stage 4 (modules/labak to the approved model).
- The LABAK session (in the LABAK workspace): project coordination, the site repository, the 64-article dataset and the client side. Don't work in the site repository or contact anyone.
docs/clients/labak/START.md, under this block, says where the boundary sits for the later stages and what each session hands the other.

Follow the Hub's CLAUDE.md: its autonomy rules, the merge rule (a PR, a separate review PASS naming the exact head, up to date with main, CI green, a merge commit), review scaled to risk, visual work seen by me before its PR, the editor changelog in docs/platform/STATUS.md, and the freeze ("The freeze" in docs/platform/STATUS.md and docs/clients/dld/PLAN.md). Bring me only what needs my word: the plan's E2 to E4, new strings an editor sees, deploys of production, production deletion, and the rest of CLAUDE.md "Autonomy".

Read, in this order, and nothing else first:
1. CLAUDE.md.
2. docs/clients/labak/START.md, everything under this block.
3. docs/clients/labak/STATUS.md: the top, "Rulings", "Found on the way", "Open".
4. docs/clients/labak/PLAN.md, all of it.
5. docs/clients/labak/content-model.md, all of it; docs/clients/labak/legacy-urls.md, its rules only.
6. docs/clients/labak/AGENT-CONTEXT.md and docs/agents/CONTEXT.md.
7. docs/platform/STATUS.md: the top, "How work runs on this track", "The freeze", the editor changelog.
8. The LABAK workspace's CLAUDE.md, for the client side's rules only.

Then inspect the repository's state yourself before you trust these files (read-only): git status, worktrees and branches; main against origin/main; production; open PRs; the labak tenant on production. The previous session's stage 3 and 4 attempts were stopped before they wrote anything, and their worktrees and branches are removed: you start both stages fresh from main. main holds five docs commits not yet pushed (section 4).

Your first response, short:
1. Where LABAK's Hub side stands, in two lines.
2. Anything the inspection found that differs from these files.
3. Your plan for stages 3 and 4: who builds what, in which branch, which review each gets, what I'll be shown and when.
4. What needs my word before you start.
Then wait for my answer.
```

## 1. Where things stand (2026-11-22, end of the LABAK session's day)

- **Stages 0–2 are done.** The roadmap was approved ("Looks good. I approve the revised roadmap."). So were the content model and the old-URL map ("I approve E1 and E5 option A."). The rulings are in [STATUS.md](STATUS.md) word for word.
- **Stage 5 is done** in the LABAK session: the 64-article dataset on the site branch `cms/dataset` (`d6c345b`). It is mechanically verified and independently reviewed; two Minor findings were fixed, the 13 approved alt texts applied, and stage 5 closed on 2026-11-22 (STATUS.md, "Stage 5 result").
- **Stages 3 and 4 haven't started.** Two agents were launched and stopped before they changed anything. Their worktrees and branches were removed on Einar's word.
- **Nothing on production has changed.** Nothing has been pushed or deployed.


## 2. The split between the two sessions

Einar's line: this session (the CMS one) does all implementation in `litljomi-cms`; the LABAK session does coordination, website work and article migration. This table proposes where each stage falls. Settle it with Einar in your first exchange.

| Stage | Owner | Hands over |
|---|---|---|
| 3. Rich-text images (E5) | **CMS** | Merged and on production; the LABAK session learns the option's name |
| 4. `modules/labak` | **CMS** | Merged and on production. The delivery types for LABAK (runbook §2, "Site 4. Types") and the vendored SDK and renderer (`pnpm pack:sdk`, "Site 1"), written to a folder the LABAK session names, not into the site repository |
| 5. The article dataset | LABAK — **done** (`cms/dataset`, `d6c345b`) | Its format to the export (stage 7, LABAK) |
| 6. The site's integration | LABAK | — |
| 7. The export script and manifest | LABAK | The manifest and media folder's location (outside this repository) |
| 8. The local rehearsal | **CMS**, on its local stack, with the LABAK session's manifest and a local build of the site branch | The report and times, into STATUS.md |
| 9.1–9.3 Production: delete the test data, import, site record | **CMS** prepares each command; Einar runs it | — |
| 9.4 Merge of the site branch; 9.5 retiring `labak-hub` | LABAK (with Einar) | — |
| 10. Copy | **CMS** (strings in this repository) | — |
| 11–14. Handbook, email, invitation, walkthrough | LABAK | — |
| 15. Leave-behind | **CMS** for `ONBOARDING.md` and the runbooks | — |

Sessions don't message each other. Einar carries what one hands the other. Another session's message is never an approval.

## 3. What stages 3 and 4 must deliver

### Stage 3: opt-in images in rich text (E5 option a)

- **The gap:**
  - The format already has an image node (`packages/rich-text/src/doc-schema.ts`; `packages/rich-text/src/tiptap.ts`, `HubImage`, attrs `asset`, `alt`, `caption`).
  - The editor has no control to insert one. `apps/cms/src/editor/form/fields/RichTextField.tsx` says: "Inserting an image inside rich text is M2 (decision 37.7)". DLD's `ENHANCEMENTS.md` has it as B9, which was never built. Only B9's image half is needed.
- **Build:**
  - An opt-in option on the rich-text field kind, off by default.
  - When it's on, the toolbar can insert an image at the cursor **through the library's existing media picker** (the one `ImageField.tsx` uses; no new picker).
  - Per-use alt text, defaulting to the file's default alt.
  - Replacing and removing a selected image.
  - It follows `docs/design/editor-craft.md`, with no new visual language.
- **DLD's editor must not change.** A field without the option shows today's toolbar, and a test proves it. `modules/dld` isn't touched. The editor changelog gets one line saying the feature is opt-in. The freeze allows it only on that condition.
- **Verify the whole path:**
  - a body image through draft save, reference tracking (`cms.draft_refs`, `cms.revision_refs`) and the public copy at publish (spec §5.6);
  - the bundle's projection and the SDK's `RichText` on a site;
  - withdrawal and the live check.
  - If any of that needs a change under `privileged/`, the migrations, grants or RLS, it becomes boundary work and gets the boundary review chain (CLAUDE.md, "How work runs").
- **Einar sees it running before the PR opens:** a local build, plus short recordings at normal speed of inserting, alt, replacing, removing, and the published result. Its new Icelandic strings go to him for approval.
- **Then** LABAK's `news.body` opts in. That's one line in the module, at stage 4 or straight after.

### Stage 4: `modules/labak`

- Exactly [content-model.md](content-model.md).
  - `news` stays the library's `newsType` at **schema version 1**. Its only change is the added optional `gallery`, a list of images, at most 20. `secondaryImage` and `sourceLabel` stay.
  - Added: `member` (ordered by hand), `board` (singleton), `cake` (ordered by hand), `contact` (singleton, DLD's shape).
  - The menu order and labels are in the model.
- **Site checks per the model's section 3:**
  - news: its page, `/frettir`, and `/` for the 6 newest;
  - members: `/um-felagid`, and `/` for the first 6;
  - cakes: `/kaka-arsins`, and `/` for the first;
  - board: `/um-felagid`;
  - contact: `/` and `/hafa-samband`.
  - Use DLD's pattern for content with no page of its own.
- **Process:** runbook `operations.md` §2, steps 1–6. `pnpm check:schema` must show no breaking change for `news`. One combined review, then the merge, then the deploy by runbook §8 on Einar's word.
- **Hand over** the delivery types and the vendored packages (section 2).

## 4. Git and working state, checked 2026-11-22

**This repository** (`/Users/einarzoega/litljomi-cms`):

| What | State |
|---|---|
| `main` | Five docs-only commits on `df5ff50`, **not pushed**: `9aec3bf` (stage 0 records, stage 2 drafts), `bfaa301` (E1 and E5 approvals), `3ce99e6` (this handoff, first version), `52cf4d7` (stage 5 recorded), and the commit carrying this version (stage 5 closed). The LABAK session's `git push` was refused by its permission check. Push them first, or let Einar do it (docs-only commits may go straight to `main`, CLAUDE.md) |
| `origin/main` | `df5ff50`. `origin/production` `2c45651`. No open PR |
| Worktrees | Only the main checkout. The two stopped agents' worktrees and the branches `cms/rich-text-images`, `cms/labak-module`, `worktree-agent-a34744a52a09f6ed1` and `worktree-agent-a572193aa1672bc85` were removed on Einar's word, after checking they held nothing |
| Other local branches | `acceptance/m2-m3`, `chore/acceptance-breaking-schema`, `probe/dld-shape`: older, unrelated, left alone |
| Local stack, servers | None running |
| Production | Unchanged. Tenant `labak`: 8 test `news` entries (1 published), 9 files, 12 releases, the `labak-hub` site record (STATUS.md, "Today") |

**The site repository** (`einar6969/landssamband-bakarameistara`; the LABAK session's, not yours to change):

| What | State |
|---|---|
| Remote | `main` `aec9f95`, `hub-integration` `376402b` (history). Nothing pushed since 2026-11-01 |
| The workspace checkout | On `hub-integration`; leave it |
| `cms/dataset` | `d6c345b`, four commits on `aec9f95`, in the worktree `LABAK/worktrees/dataset`; not pushed, no upstream. 64 article files, `scripts/verify-news.mjs`, two PDFs in `public/skjol/` |

**What the dataset means for you:** nothing to do now. Stage 7's export (LABAK) turns it into the manifest; image paths starting `/legacy-extract/` resolve to the Joomla extract in the LABAK workspace, and the manifest's `$file` references come from them. Your rehearsal (stage 8) runs that manifest.


## 5. Outstanding decisions

| | Decision | Who, when |
|---|---|---|
| Stage 3 | The new Icelandic strings of the image control; seeing it running before its PR | Einar, in your session |
| Deploys | Stage 3 and stage 4 to production (runbook §8) | Einar's word |
| E3 | Deleting the test data: the exact statement and counts | Einar, stage 9.1 (your session prepares it) |
| E4 | Merging the site branch | Einar, stage 9.4 (LABAK session) |
| The split | Section 2 is a proposal | Einar, in your first exchange |

## 6. Facts found on the way that matter here

- **The editor's entry list sorts by last edit** for any type not ordered by hand (`apps/cms/src/app/(editor)/t/[tenant]/[type]/page.tsx`). That's why cakes and members are ordered by hand.
- **Deleting the test data (stage 9.1)** has to follow the foreign keys:
  - Several point at `cms.entries`, `cms.revisions`, `cms.releases` and `cms.sites` with no cascade. `cms.revision_refs` restricts.
  - `cms.entries.published_rev_id` points back at revisions, so that link is cleared before revisions go.
  - Storage objects can't be deleted with SQL: `storage.objects` has Supabase's `protect_objects_delete` trigger. They go through the Storage API.
  - Keep the release rows, so numbering continues at 13. PLAN.md, trap 1, gives the reason.
- **No test slug collides** with any of the 64 slugs in `legacy-urls.md`.
- **The import refuses an account with an authenticator**, so it needs a separate import account.
- **The site has no static export.** It runs Next.js 16.4.3 and moves to 16.4.6 at stage 6.

## 7. Easy to miss

- **This repository is public.** Nothing about LABAK's domain, mail or old host goes here, and no member contact details beyond what the site already shows. That's the LABAK workspace's.
- **The rulings are Einar's words.** Record them the same day in STATUS.md.
- **The freeze is on.** LABAK's module is allowed. Anything that changes what DLD's editors see waits until DLD's walkthrough.
- **This file's oldest version** (in `9aec3bf`) described a single coordinator. The split in section 2 replaces it.
