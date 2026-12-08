# Onboarding a client: the checklist

For the coordinator of a new client's onboarding. It is the first client's plan (`docs/clients/dld/PLAN.md`, 2026-11-12 to 2026-11-17) as an ordered, generic list: what to decide, who does each step, what must be true before it starts, what done means, and the trap the first client hit there. The second client (`docs/clients/labak/`, 2026-11-22 to 2026-11-23: a tenant that already existed, a legacy CMS, a schema change at the copy step) added what it taught.

It holds no commands. The commands are in the runbooks, and each step names the section: "runbook" is `docs/runbooks/operations.md`, "production runbook" is `docs/runbooks/production.md`, "§" is the spec, `docs/architecture.md`. If this file and a runbook disagree, the runbook is right; if a runbook and the spec disagree, the spec is.

Nothing here is an approval. What needs Einar's word is in `CLAUDE.md`, "Autonomy". Rulings are his words and are recorded as he said them.

**Steps 13 and 14 are to be completed after a client's walkthrough.** Neither client had held one on 2026-11-23 (the second's are on hold by Einar's word). They hold what is known so far.

## Before anything: the records

Set these up on the first day. A session that takes over later reads them and nothing else.

| Record | Where | Holds |
|---|---|---|
| The client's status | `docs/clients/<client>/STATUS.md` | What is true, checked at the source and dated. Einar's rulings in his own words. Open questions |
| The client's plan | `docs/clients/<client>/PLAN.md` | What to do: work packages, Einar's steps in order, traps. Tick a package when it is done and write the result in STATUS.md. The roadmap Einar approves at step 1 can be this file; the second client's was, and one file was enough |
| The content model | `docs/clients/<client>/content-model.md` | Step 2's result |
| Context for agents | `docs/clients/<client>/AGENT-CONTEXT.md` | Only what is this client's; everything shared is in `docs/agents/CONTEXT.md` |
| The hand-over | `docs/clients/<client>/START.md` | A prompt for the next coordinator session, and the traps this one hit |
| The platform's record | `docs/platform/STATUS.md` | Production's state, the deploy log, and the **editor changelog**: one line for every change an editor can see |
| The client's own workspace | Outside this repository | Prices, payment terms, emails, addresses, client-facing drafts, the handbook, the import's export and reports. This repository is public |

Three rules tie them together:

- **Two tracks, kept apart.** Work on the editor and the platform is recorded in the platform's record; the client's onboarding in the client's STATUS.md, which links there. One coordinator can run both. At the start of each working day the coordinator gives Einar both tracks in two lines each.
- **Every change an editor can see gets a line in the editor changelog**, in the same change (`CLAUDE.md`, "How work runs").
- **Once a client has a handbook, an editor-visible change is not done until that handbook is updated.** Check the changelog before trusting any handbook, checklist or email written earlier.

Update STATUS.md and PLAN.md at every merge and every ruling. Check a state at the source (git, GitHub, the database read-only, the live site) before writing it down: a report is not proof.

## The steps

| | Step | Einar |
|---|---|---|
| 1 | Recon and the roadmap | approves the roadmap |
| 2 | The content model, and what stays fixed in the site | approves the model |
| 3 | Platform work the client needs | approves which enhancements |
| 4 | The module | none |
| 5 | The site's integration | none |
| 6 | The content export | none |
| 7 | The local rehearsal | none |
| 8 | Production: tenant, import, connect the site | approves any deletion of the tenant's old data, runs each command, says yes to the site's merge |
| 9 | Copy | approves every string |
| 10 | The editor's own changes, and the freeze | names each change, looks at it, calls the freeze |
| 11 | The handbook | approves it |
| 12 | The email to the client | sends it |
| 13 | Inviting the client's editors | runs the invitations |
| 14 | The walkthrough | holds it |
| 15 | The leave-behind | none |
| 16 | Clean-up | none (a session deletes merged remote branches since decision 75) |

Steps 4, 5 and 6 don't wait for each other and start together once step 2 is approved. Step 10 runs beside everything until the freeze.

### 1. Recon and the roadmap

- **Who:** the coordinator, with agents. Einar approves the roadmap before anything is executed.
- **Before:** the client's workspace exists, with its agreement, correspondence and the current site's content.
- **Do:** read what the client needs and what the Hub offers as two separate passes, one arguing for the client only and one for the platform only, then reconcile them. Probe what is uncertain on a local stack before it goes into a plan (`CLAUDE.md`, "Probe before planning"): the site without a static export, the editor with content of the client's shape, a release of the client's size.
- **Done:** a roadmap Einar has approved, and the open questions for the client listed for him to ask.
- **Also decide here:** whether anything waits on the client. For the second client Einar ruled that technical onboarding proceeds independently of them, with no content confirmations: content is kept as the sources have it, and what looks out of date is imported as it stands and listed for the client's review after handover, never a condition. Ask him for this client's rule.
- **A tenant that already exists** (test content, an old site record, a staging project): inventory it here, read-only, and plan its removal for step 8 (below).
- **Trap:** production has no backups. Raise that with Einar before real client content enters production; on the first client he ruled "backups: no", and on the second he accepted it again.

### 2. The content model, and what stays fixed in the site

- **Who:** the coordinator writes it; Einar approves it.
- **Before:** step 1's recon of the site's content: every type, field, relation, ordering and image.
- **Do:** decide, type by type, what the client edits in the CMS and what stays as code in the site (fixed page texts, navigation, the logo, anything the editor cannot hold). Name the types and fields; choose the tenant slug (runbook §2, step 1, has its rules). List what the client must be told about what they cannot change themselves; telling them is Einar's.
- **Done:** `content-model.md` approved. Names are final from here.
- **Old addresses:** list every address of the current site and decide each here, before any slug locks: a redirect in the site's code to its new page, or an intentional 404 or 410 for an obsolete page with no sensible destination. Conflicts are flagged for Einar, never invented. Keep the map in the client's records (the second client's `legacy-urls.md`).
- **A select stores its option's text.** That text is what the site shows, and changing it later is a schema version (runbook §10), not a label change. Settle the spelling here.
- **The editor's list order:** a type ordered by hand is listed in that order; every other type by last edit, newest first, not by its date field. If the client expects another order in the editor, order the type by hand.
- **Images inside rich text** are offered in the editor only on a field that opts in (`richText({ images: true })`); without it an imported image is kept but can't be inserted or replaced.
- **Trap:** three things cannot change later: the tenant slug, a field's kind, and an entry's address once published. A kind the model needs and the Hub lacks is built before the module (the first client's video field and manual ordering were).

### 3. Platform work the client needs

- **Who:** agents build under the Hub's own rules (`CLAUDE.md`, "How work runs"); the coordinator merges and deploys by runbook §8; Einar approves the list.
- **Before:** a list of enhancements with a rough size each, in two tracks: what this client needs before its editors start, and what only makes the platform better. Einar approves which go in. The second never delays the first.
- **Do:** every enhancement is generic, for all tenants; nothing shaped for one client in core ("improve the platform, don't work around it"). Parallel PRs land as one integration PR. A migration is additive and rehearsed as an upgrade on a local database that holds rows.
- **Done:** merged under the merge rule and on production.
- **Under another client's freeze** (step 10): a feature this client needs can still land if it is opt-in and changes nothing for the frozen tenant's editor (the second client's rich-text images, built while the first's editor was frozen). Einar: the freeze is not "a blanket prohibition on improving the Hub, but neither should it be ignored."
- **Trap:** PRs built side by side passed review one by one and still collided: two migrations with one number, and one database function replaced twice, the second from the old body. Only the integration branch showed it.

### 4. The module

- **Who:** an agent; one combined review; the coordinator merges and deploys.
- **Before:** the content model approved; every field kind and site-integration feature it uses on `main`.
- **Do:** runbook §2, steps 1 to 6. The module matches `content-model.md` exactly. Labels are Icelandic and listed as DRAFT for step 9.
- **Done:** merged, and a Ready production deployment of the CMS holds it.
- **Trap:** where the model is silent on a limit, set it on the tight side; loosening later is free.

### 5. The site's integration

- **Who:** an agent in the site's repository, on a branch; a second agent reviews the page comparison; Einar says yes to the merge in step 8.
- **Before:** the module has a head to generate types from. For the comparison: step 7's local tenant.
- **Do:** runbook §2, "The site's code" (Site 1 to Site 9). The site leaves a static export. Do it in two parts: first the CMS as a second source beside the site's own content, chosen by the environment variables, so the default build is unchanged; then, once every page built from the local tenant matches today's pages apart from a written list of expected differences, remove the site's own content files.
- **Done:** every page and the 404 match; a publish on the local stack shows on the local site and is confirmed live; an unpublished entry's address answers the site's real 404.
- **Also:** the site's own `next/image` setup, preview images and the focal point (runbook §2, Site 2 and Site 8b). The second client's review failed a build that passed without `CMS_MEDIA_HOST` and served broken images.
- **The delivery standard (decisions 77 and 78):** vendor `@litljomi/cms-sdk` 0.3.0 or later; set `CMS_DELIVERY_BASE_URL` to exactly `https://<project-ref>.supabase.co/storage/v1/object/public/delivery` (any other form reads the slow CDN copy and leaves publishes unconfirmed until a retry); add `"regions": ["fra1"]` to `vercel.json` and tag the commit before it. After the first production publish, check that the site answered `pointer: "origin"` and went live in seconds. An older SDK, or a rollback to one, still works but each publish waits about a minute for the CDN (runbook §2, Site 1, Site 9 and 11a; spec §7.3, §7.4).
- **Trap:** a builder's own comparison can hide its defect. One compared pages with script tags removed and missed a difference in the page data; a separate reviewer comparing the whole output found it. Site builds also vary run to run in small orderings: build the base twice before calling a difference real.

If the site's main branch deploys to a host the client can see, never push it during this work: branch, review, and merge on Einar's word.

### 6. The content export

- **Who:** an agent in the site's repository.
- **Before:** the content model approved.
- **Do:** a converter that writes the site's content as the import's manifest and a media folder (`docs/plans/import.md`). The client's text is reproduced word for word. Content that lives in a legacy CMS (the second client's Joomla) is first written into the site's own content files, in the site's repository and reviewed there, and the export then runs from those files like any other site's. No converter for a legacy CMS goes into the Hub.
- **Done:** a script compares the site's files with the source, item by item, and reports no unexplained difference (the second client's `verify-news.mjs`); a separate reviewer reads them against the source too; and the import's dry run (runbook §2, step 9b) reports no problem on the manifest.
- **Trap:** the library stores identical files once. Count files, not uses, or the totals in the plan will be wrong by the duplicates.

### 7. The local rehearsal

- **Who:** an agent that holds a stack slot; the coordinator reads the result.
- **Before:** the module on the branch being rehearsed; the export from step 6.
- **Do:** runbook §9, L1 to L6, with the client's real manifest and files, in production's order exactly: the tenant, the import and its publishes with no site connected, then the site, then one publish that must reach "Birt á vef". Then step 5's page comparison against this tenant. Then, with the client's real images in the library, any trial still owed (the largest files, many files in one upload on a slow connection, the picker at phone width).
- **Done:** the import's report shows `differences: 0` and nothing unchecked; a second run writes nothing; the page comparison passes; every type is also tried empty (each section left out or shown empty, nothing broken); the time per batch and in all is written in STATUS.md. The second client's: 97 entries in 33 minutes, then 97 confirmed on the local site 9 minutes after it was connected.
- **Trap:** the first rehearsal is where the import's own gaps show (the first client's applied no manual order and made no thumbnails). Fix them in the import command, generically, and rehearse again before production.

### 8. Production: tenant, import, connect the site

- **Who:** Einar runs every command; the coordinator prepares each with its values filled in (runbook §1, "Commands a session hands to Einar") and checks each result at the source before the next.
- **Before:** the module deployed; a clean rehearsal; the backups risk raised (step 1).
- **Do:** content first, then the site, as rehearsed:
  0. **If the tenant already exists:** remove what step 1's inventory found, on Einar's word, after showing him the exact statement and its counts, rehearsed on a local stack first. Delete in dependency order inside one transaction; keep the tenant, its memberships and its `releases` rows (numbering then continues; whether deleting them would restart it was not checked, and a restarted number could be served from the CDN's cached copy of the old release); remove storage files through the Storage API or the dashboard, since SQL can't delete storage objects. The old site record goes before the import publishes: every active site is live-checked, and one that can't show the new types turns every entry "Ekki staðfest á vef". An old staging project and its DNS record are retired by Einar.
  1. The tenant, and an editor for the import with no authenticator (runbook §2, steps 7 and 8).
  2. The import: the dry run, the first batch, a look, then the rest (step 9b). The report is clean; entries end at "Enginn vefur tengdur".
  3. The site's variables, the site record and its webhook secret, preview (steps 11a to 11d). A trial build of the site branch's preview deployment against the production tenant (11b says how when the project builds only its production branch).
  4. On Einar's yes, the site branch merges. Tag the site's rollback point first.
  5. Check every page of the site. Einar publishes one small change: it shows on the site and reaches "Birt á vef". Preview works.
- **Done:** step 5 holds, and the entries imported before the site was connected read "Birt á vef" without anyone publishing again (runbook step 11, the end).
- **If it fails:** the site's previous deployment is one click away in Vercel (Einar), and the site's main branch can be reverted with a new commit. Nothing in the CMS needs undoing.
- **Afterwards:** the import's editor comes off the tenant (runbook §5, "Revoke an editor").
- **Trap:** the import refuses an account with an authenticator, and Einar's own has one. And the first invitation went to a mistyped address: check every address character by character. Give `--report` a folder that exists (runbook §2, step 9b).

A publish reaches the site in about half a minute to a minute on production. Don't promise the client seconds.

### 9. Copy

- **Who:** the coordinator collects; Einar approves.
- **Before:** the strings exist in code.
- **Do:** two batches: the platform's new strings (from the diff of `apps/cms/src/i18n/is.ts` against `production`), and the client's labels (from the module). After the batches, any new or changed string an editor sees is approved by Einar in his own words, string by string, before it merges.
- **Done:** every string is approved in writing and the ruling is recorded with the string in it.
- **A correction to stored text** (a select's option, a value the site shows) is a schema version, not a label: runbook §10, with a deploy and Einar's `migrate-drafts`. The second client's took one small PR and twelve republished entries.
- **Trap:** don't collect strings from agent reports, and don't take a general yes for a string. Two strings went live on a "Yes, all three" and were confirmed only later.

### 10. The editor's own changes, and the freeze

- **Who:** Einar names each change; a side session or an agent builds and reports back; the coordinator keeps its own thread for decisions, merges and deploys.
- **Do:** visual work is seen running by Einar before its PR opens: a local build and short recordings at normal speed. His look is the acceptance. Each change gets its changelog line.
- **The freeze** is Einar's to call, when his own editor changes are done. It lasts until the walkthrough is done:
  - **Frozen:** anything an editor sees or reads that the handbook or the walkthrough describes: strings, the entry page, the publish panel, lists, the sidebar, dialogs, the save status.
  - **Allowed:** fixes that change nothing on screen or bring it back in line with the documents; security and dependency updates; backend work; other tenants' modules. Each is checked against the handbook before it merges.
- **Done:** Einar has called the freeze, and it is recorded with production's commit.
- **Trap:** passing tests and matching the spec did not make a motion change visible; it shipped working and too faint to see. Start visual work from the approved reference and show a running build.

### 11. The handbook

- **Who:** a side session or agents write it and take the screenshots; Einar reads and approves it.
- **Before:** the freeze is called. Before it, the handbook is not reworked.
- **Do:** write it against `apps/cms/src/i18n/is.ts`, the module's labels and every line of the editor changelog. Check every quoted string against those sources. Take every screenshot from a local copy of the CMS loaded from the export, never from production. The handbook explains how things work; commercial terms stay out of it, and it is not the first place the client learns of an arrangement (Einar tells them by email).
- **Done:** Einar has approved it in writing and it is filed, with its screenshots and source, in the client's workspace, in the format he wants to send.
- **Form:** Einar chooses it; the second client's is an A4 PDF addressed to „þú", made from the Markdown source with pandoc and Chromium. Check every page of the PDF: keep a table with its label and a screenshot on one page.
- **What writing it finds:** whatever can't be described simply is often a defect. Bring each to Einar as a choice; for the second client he had two fixed before the handbook (the site's focal point, an editor bug) rather than written around.
- **Trap:** every editor change after the screenshots makes it wrong. After a run of changes, re-shoot all of them; don't triage. And it names the client's content as it is that day: if the client restructures before the walkthrough, those passages and screenshots are redone.

### 12. The email to the client

- **Who:** the coordinator drafts; Einar reads, sends it himself, and says when it is out.
- **Before:** the handbook approved, if it goes with the email.
- **Do:** one email, not several about the same site. Every claim in it is checked against its source. Its contents, addresses and prices stay in the client's workspace.
- **Done:** Einar says it is sent.
- **Trap:** read the client's mail history first. The first client had already replied days earlier with requests of its own, found only when the email was about to go.

### 13. Inviting the client's editors

*To be completed after the first client's walkthrough. Known so far:*

- **Who:** Einar runs each invitation; the coordinator prepares the commands and checks the result read-only.
- **Before:** the client has named its editors in writing. Only those addresses are invited.
- **Do:** one `provision editor` command per address (runbook §2, step 8), each address checked character by character. If one was wrong: the same step says what to do.
- **Done:** each editor has a membership and has signed in.
- **Known:** an invitation link lasts 24 hours (since 2026-11-17; one hour before), so an invitation can go out ahead of a meeting and be read later. It applies to every tenant.
- **Open:** what an editor's first sign-in actually stumbles on; whether invitations are better sent before the walkthrough or in it.

### 14. The walkthrough

*To be completed after the first client's walkthrough. Known so far:*

- **Who:** Einar holds it; the coordinator prepares a checklist for it in the client's workspace.
- **Before:** on production, through the live editor, try anything nobody has yet done there (the first client's was adding a video), on a throwaway draft that is looked at with "Forskoða", never published, and then archived.
- **Known:** the editor cannot restore an archived entry or remove a file from the library; both need the database. Test entries left in a tenant's archive never reach the site (a release takes only entries that are not archived). Einar says at the walkthrough that nothing is published from the archive list.
- **Done:** the client's editors have signed in and one of them has published a change that reached the site.
- **Open:** what the walkthrough teaches about the handbook and the editor; what changes once the freeze ends; the guard that refuses to publish an archived entry (recorded for after the walkthrough, not built).

### 15. The leave-behind

- **Who:** the coordinator or a side session. Docs only.
- **Do:** fold what this client taught into the runbook's section 2 and this checklist; bring `docs/agents/CONTEXT.md` and the client's `AGENT-CONTEXT.md` up to date; mark what shipped in the client's enhancement list; correct the spec where practice moved, with a Revisions entry.
- **Done:** a session that has never seen this client could onboard the next from the runbook and this file.

### 16. Clean-up

- **Who:** the coordinator.
- **Do:** remove finished worktrees and merged branches in both repositories, after confirming each is an ancestor of the remote's main branch; delete merged remote branches (a session may since decision 75; check with `git ls-remote`); remove branch-scoped Preview variables and the site's `~/vercel-link/<project>` folder if nothing else needs it (unread: its `.env.local` holds a token); delete the rehearsal's copy of the client's content from the stack slot (runbook §9, "Clean up"); free disk. Keep the site's rollback tag.
- **Done:** `git worktree list` shows only the main checkouts, and no local stack or server is left running.
- **Trap:** `git worktree remove` can fail on a path with an accented letter (Git may store it in another Unicode form than the shell types). Confirm the worktree is clean, delete the folder, then `git worktree prune`.

## Not part of an onboarding

- **The switch to the client's real domain.** A site can start on a Litljómi host and move later. Moving or retiring a site record is not built; the switch is its own piece of work, with DNS, and Einar's.
- **A second admin language.** The editor is Icelandic for every tenant.

## Traps that hold at every step

- **Check at the source.** A PR's head, pass and CI on GitHub before merging; a site repository's remote, never a checkout in someone's workspace.
- **Read the log before building a fix.** One fix was built on a guess and went to the wrong repository; the cause was in the host's runtime log.
- **Node 22.** The shell's default may be older; pnpm and the stack scripts need 22.
- **`main-guard` is red on `main` after every direct docs push.** That is its design.
- **The browser pane** blocks new windows and clipboard writes, so a feature that uses either cannot be proved there: Einar checks it in his own browser. Click by element reference, never by a coordinate read from a screenshot.
- **Chrome has no Icelandic `Intl` data.** A date formatted in client code can pass locally in Node, Safari and Firefox and break in Chrome; format through `apps/cms/src/lib/icelandic-date.ts`.

The first client's full list is in `docs/clients/dld/START.md`, "Easy to miss".
