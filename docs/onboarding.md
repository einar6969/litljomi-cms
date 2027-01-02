# Onboarding a client

The order of work for a new client, learned from the first three, DLD ("the first client"), LABAK ("the second") and TORT ("the third"): what to decide, what must be true before a step, what done means, and the trap met there. It is guidance; adapt it to the client. The commands are in [operations.md](operations.md) ("section N" below), the hosted settings in [environment.md](environment.md), and "§" is [architecture.md](architecture.md).

The steps name what Einar does. The rest is the session's, which decides how to split and review it.

**Steps 13 and 14** were written before any walkthrough. The first client's was held on 2026-12-01 and its record is in that client's workspace; fold in what it taught when the next client reaches these steps.

## Where things are written down

| What | Where |
|---|---|
| What Hub work must know about the client: workspace, site repository, invariants, content model | `modules/<client>/README.md`, beside the code |
| The tenant, the site's address, the state in one line | A row in [status.md](status.md) |
| How the site integrates, its checks and its own rules | The site's repository: `README.md` or `AGENTS.md` |
| Everything about the client and the project: the plan and its progress, recon, copy batches, Einar's rulings about this client, the legacy-address map, correspondence, prices, the handbook, the export and its reports | The client's workspace on Einar's machine, in that workspace's own structure |
| What an editor can see changing, for every client | The editor changelog in [history.md](history.md) |

**Why the split:** the Hub is about the platform. A client's project record grows with the client, and belongs where Einar works with that client. No correspondence, price, personal contact detail or client-facing draft goes in this repository.

Ask Einar where the new client's workspace is. The workspaces aren't under version control, so keep what must not be lost in the site's repository or say that a copy is needed. Check a state at its source before writing it down: a report is not proof.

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
| 8 | Production: tenant, import, connect the site | approves any deletion of the tenant's old data, runs each command, authorizes the site's merge |
| 9 | Copy | approves the batches |
| 10 | Changes to the editor along the way | names each change, looks at it |
| 11 | The handbook | approves it |
| 12 | The email to the client | sends it |
| 13 | Inviting the client's editors | runs the invitations |
| 14 | The walkthrough | holds it |
| 15 | What this client taught | none |
| 16 | Clean-up | none |

Steps 4, 5 and 6 don't wait for each other and start together once step 2 is approved. Step 10 runs beside everything.

### 1. Recon and the roadmap

- **Who:** a session, with agents as it sees fit. Einar approves the roadmap before anything is executed.
- **Before:** the client's workspace exists, with its agreement, correspondence and the current site's content.
- **Do:** read what the client needs and what the Hub offers as two separate passes, one arguing for the client only and one for the platform only, then reconcile them. Probe what is uncertain on a local stack before it goes into a plan: the site without a static export, the editor with content of the client's shape, a release of the client's size.
- **Done:** a roadmap Einar has approved, and the open questions for the client listed for him to ask.
- **Also decide here:** whether anything waits on the client. For the second client Einar ruled that technical onboarding proceeds independently of them, with no content confirmations: content is kept as the sources have it, and what looks out of date is imported as it stands and listed for the client's review after handover, never a condition. Ask him for this client's rule.
- **And whether agents get standing access:** the agents' account as an editor on the tenant (decision 83; [environment.md](environment.md), section 1), useful for rehearsals, support and content work. If yes, it is added in step 8 with the same command as an editor. It carries the mark that keeps it out of the client's list of editors ([operations.md](operations.md), section 5, "Mark an account as Litljómi's").
- **A tenant that already exists** (test content, an old site record, a staging project): inventory it here, read-only, and plan its removal for step 8 (below).
- **Trap:** production's daily backups hold the database, not the files, and a restore rolls every client back ([operations.md](operations.md), section 7). So the client's originals stay in its workspace as well.

### 2. The content model, and what stays fixed in the site

- **Who:** the session writes it; Einar approves it.
- **Before:** step 1's recon of the site's content: every type, field, relation, ordering and image.
- **Do:** decide, type by type, what the client edits in the CMS and what stays as code in the site (fixed page texts, navigation, the logo, anything the editor cannot hold). Name the types and fields; choose the tenant slug (section 2, step 1, has its rules). List what the client must be told about what they cannot change themselves; telling them is Einar's.
- **The brand mark:** ask Einar for the client's compact symbol or monogram as an SVG that reads on white at 26 px (not the full wordmark, at most twice as wide as tall, its `viewBox` tight to the art, no embedded image, under 8 KB once optimised). It goes in the module as `branding.mark` and replaces the initial in the editor; without one the initial stays.
- **How the editor shows it:** lists need nothing, since the editor goes by what they hold (architecture §5.2). Decide the rest with the model, and show Einar the words with the labels:
  - **The sidebar's groups:** what the client adds to often („Efni“), and the pages and fixed details of the site („Vefurinn“).
  - **Tabs** (`workspace`), only for single pages that are worked on together, because they show on the same page of the site or are changed in one sitting. Each needs its name in three whole phrases, and `before` where „í“ doesn't fit the last one. **Lists that an editor thinks of as one thing** may share tabs too (TORT's two kinds of staff), and need no phrases.
  - **An introduction** (`intro` on a list): a single page with one text field that the site shows over that list is edited above it, and needs its publish button's words.
  - **Crops** (`frames`), only where the site fills a box around the focal point and nothing else: not where it also enlarges the image or places it by a rule of its own. Measure the boxes on the site.
  - **Help and words** ([architecture.md](architecture.md), §5.1): a line of `help` under a field only where an editor could plausibly hesitate about what it means, how to write it or what it does on the site, and `helpWhen` for a line that applies only while another field holds a value. `format` on the texts that are an email or a phone number. The client's own nouns, as whole phrases, where the editor would otherwise say „færsla“ or „atriði“ (`empty` on a list in the navigation and on a list field, `words` on a reference). A `target` length only where the site's design calls for one. All of it is copy, approved with the labels.
  - **Smallest picture sizes** (`minWidth`, `minHeight`), only where the widest the site ever draws the image is known: measure it on the site, as the crops are. Without them nothing is said of a picture's size.
- **Done:** the model approved and written in `modules/<client>/README.md`. Names are final from here.
- **Old addresses:** list every address of the current site and decide each here, before any slug locks: a redirect in the site's code to its new page, or an intentional 404 or 410 for an obsolete page with no sensible destination. Conflicts are flagged for Einar, never invented. Keep the map in the client's workspace.
- **A select stores its option's text.** That text is what the site shows, and changing it later is a schema version (section 10), not a label change. Settle the spelling here.
- **The editor's list order:** a type ordered by hand is listed in that order; every other type by last edit, newest first, not by its date field. If the client expects another order in the editor, order the type by hand.
- **Images inside rich text** are offered in the editor only on a field that opts in (`richText({ images: true })`); without it an imported image is kept but can't be inserted or replaced.
- **Trap:** three things cannot change later: the tenant slug, a field's kind, and an entry's address once published. A kind the model needs and the Hub lacks is built before the module (the first client's video field and manual ordering were).

### 3. Platform work the client needs

- **Who:** sessions build under the Hub's own rules ([working.md](working.md)); Einar approves the list, and authorizes the deploys with it or one by one.
- **Before:** a list of enhancements with a rough size each, in two tracks: what this client needs before its editors start, and what only makes the platform better. Einar approves which go in. The second never delays the first.
- **Do:** every enhancement is generic, for all tenants; nothing shaped for one client in core ("improve the platform, don't work around it"). PRs that affect each other land through one integration branch (`CLAUDE.md`). A migration is additive and rehearsed as an upgrade ([operations.md](operations.md), section 8).
- **Done:** merged under the merge rule and on production.
- **Trap:** PRs built side by side passed review one by one and still collided: two migrations with one number, and one database function replaced twice, the second from the old body. Only the integration branch showed it.

### 4. The module

- **Who:** an agent; one combined review; the session merges and deploys.
- **Before:** the content model approved; every field kind and site-integration feature it uses on `main`.
- **Do:** section 2, steps 1 to 6. The module matches the approved model exactly. Labels are Icelandic and listed as DRAFT for step 9.
- **Done:** merged, and a Ready production deployment of the CMS holds it.
- **Trap:** where the model is silent on a limit, set it on the tight side; loosening later is free.

### 5. The site's integration

- **Who:** an agent in the site's repository, on a branch; a second agent reviews the page comparison; Einar authorizes the merge in step 8.
- **Before:** the module has a head to generate types from. For the comparison: step 7's local tenant.
- **Do:** section 2, "The site's code" (Site 1 to Site 9). The site leaves a static export. Do it in two parts: first the CMS as a second source beside the site's own content, chosen by the environment variables, so the default build is unchanged; then, once every page built from the local tenant matches today's pages apart from a written list of expected differences, remove the site's own content files.
- **Done:** every page and the 404 match; a publish on the local stack shows on the local site and is confirmed live; an unpublished entry's address answers the site's real 404.
- **A single page can be withdrawn too,** with one click, and other pages may read it (contact details in a footer). Its content and its marker go together, every page still answers 200, nothing in the site's code stands in for what was withdrawn, and a release that can't be read still fails. The third client's plan first copied a pattern under which withdrawing the contact page would have stopped every update to the site.
- **The 404 page and the sitemap** are rendered on request (section 2, Site 8c).
- **Also:** the site's own `next/image` setup, preview images and the focal point (section 2, Site 2 and Site 8b). The second client's review failed a build that passed without `CMS_MEDIA_HOST` and served broken images.
- **The delivery standard (decisions 77 and 78):** vendor the current `@litljomi/cms-sdk` (delivery needs 0.3.0 at least, and the switch `shared_preview` needs 0.5.2); set `CMS_DELIVERY_BASE_URL` to exactly `https://<project-ref>.supabase.co/storage/v1/object/public/delivery` (any other form reads the slow CDN copy and leaves publishes unconfirmed until a retry); add `"regions": ["fra1"]` to `vercel.json` and tag the commit before it. After the first production publish, check that the site answered `pointer: "origin"` and went live in seconds. An older SDK, or a rollback to one, still works but each publish waits about a minute for the CDN (section 2, Site 1, Site 9 and 11a; spec §7.3, §7.4).
- **Trap:** a builder's own comparison can hide its defect. One compared pages with script tags removed and missed a difference in the page data; a separate reviewer comparing the whole output found it. Site builds also vary run to run in small orderings: build the base twice before calling a difference real.

If the site's main branch deploys to a host the client can see, never push it during this work: branch, review, and merge on Einar's authorization.

### 6. The content export

- **Who:** an agent in the site's repository.
- **Before:** the content model approved.
- **Do:** a converter that writes the site's content as the import's manifest and a media folder ([tools/cli/README.md](../tools/cli/README.md)). The client's text is reproduced word for word. Content that lives in a legacy CMS (the second client's Joomla) is first written into the site's own content files, in the site's repository and reviewed there, and the export then runs from those files like any other site's. No converter for a legacy CMS goes into the Hub.
- **Done:** a script compares the site's files with the source, item by item, and reports no unexplained difference; a separate reviewer reads them against the source too; and the import's dry run (section 2, step 9b) reports no problem on the manifest.
- **Trap:** the library stores identical files once. Count files, not uses, or the totals in the plan will be wrong by the duplicates.

### 7. The local rehearsal

- **Who:** an agent that holds a stack slot; the session reads the result.
- **Before:** the module on the branch being rehearsed; the export from step 6.
- **Do:** section 9, L1 to L6, with the client's real manifest and files, in production's order exactly: the tenant, the import and its publishes with no site connected, then the site, then one publish that must reach "Birt á vef". Then step 5's page comparison against this tenant. Then, with the client's real images in the library, any trial still owed (the largest files, many files in one upload on a slow connection, the picker at phone width).
- **Done:** the import's report shows `differences: 0` and nothing unchecked; a second run writes nothing; the page comparison passes; every type is also tried empty (each section left out or shown empty, nothing broken); the time per batch and in all is noted for step 8. The second client's: 97 entries in 33 minutes, then 97 confirmed on the local site 9 minutes after it was connected.
- **What it can't show:** `next start` isn't Vercel. The third client's rehearsal passed with a 404 page and a sitemap that never refreshed once deployed. Step 8 looks at both.
- **Trap:** the first rehearsal is where the import's own gaps show (the first client's applied no manual order and made no thumbnails). Fix them in the import command, generically, and rehearse again before production.

### 8. Production: tenant, import, connect the site

- **Who:** Einar runs every command; the session prepares each with its values filled in (section 1, "Commands a session hands to Einar") and checks each result at the source before the next.
- **Before:** the module deployed; a clean rehearsal; the originals kept in the workspace (step 1).
- **Do:** content first, then the site, as rehearsed:
  0. **If the tenant already exists:** remove what step 1's inventory found, on Einar's word, after showing him the exact statement and its counts, rehearsed on a local stack first. Delete in dependency order inside one transaction; keep the tenant, its memberships and its `releases` rows (numbering then continues; whether deleting them would restart it was not checked, and a restarted number could be served from the CDN's cached copy of the old release); remove storage files through the Storage API or the dashboard, since SQL can't delete storage objects. The old site record goes before the import publishes: every active site is live-checked, and one that can't show the new types turns every entry "Ekki staðfest á vef". An old staging project and its DNS record are retired by Einar.
  1. The tenant, and an editor for the import with no authenticator (section 2, steps 7 and 8).
  2. The import: the dry run, the first batch, a look, then the rest (step 9b). The report is clean; entries end at "Enginn vefur tengdur".
  3. The site's variables, the site record and its webhook secret, preview (steps 11a to 11d). A trial build of the site branch's preview deployment against the production tenant (11b says how when the project builds only its production branch).
  4. On Einar's authorization, the site branch merges. Tag the site's rollback point first. **Read first, in Vercel, whether the project is connected to GitHub:** if it is, the push is the deployment, so it waits until both secrets are in place. The third client's project had been connected that same day, unknown to the plan, and it was noticed just before the push.
  5. Check every page of the site. Einar publishes one small change: it shows on the site and reaches "Birt á vef". Preview shows an unpublished change that the site doesn't. Then one entry is withdrawn and published again: its page, the sitemap and the 404 page follow each time (section 2, step 11e).
- **Done:** step 5 holds, and the entries imported before the site was connected read "Birt á vef" without anyone publishing again (section 2, step 11, the end).
- **If it fails:** the site's previous deployment is one click away in Vercel (Einar), and the site's main branch can be reverted with a new commit. Nothing in the CMS needs undoing.
- **Afterwards:** the import's editor comes off the tenant (section 5, "Revoke an editor"), unless it is the agents' account and Einar gave it standing access in step 1.
- **Trap:** the import refuses an account with an authenticator, and Einar's own has one. And the first invitation went to a mistyped address: check every address character by character. Give `--report` a folder that exists (section 2, step 9b).

From SDK 0.3.0 on, a publish usually reaches the site in a few seconds, sometimes longer. Describe it to the client that way.

### 9. Copy

- **Who:** the session collects; Einar approves.
- **Before:** the strings exist in code.
- **Do:** two batches: the platform's new strings (from the diff of `apps/cms/src/i18n/is.ts` against `production`), and the client's labels (from the module). Einar approves a batch as a whole, or names what he would change. A string that comes later goes in the next batch, approved before it merges.
- **Done:** the batch is approved, and the approval is on the pull request with the strings in it.
- **A correction to stored text** (a select's option, a value the site shows) is a schema version, not a label: section 10, with a deploy and Einar's `migrate-drafts`. The second client's took one small PR and twelve republished entries.
- **Trap:** take the strings from the code, not from a report, so that the batch he approves is the whole of what ships.

### 10. Changes to the editor along the way

- **Who:** Einar names each change, or a session proposes it.
- **Do:** visual work is seen by Einar before it merges ([working.md](working.md), "The presentation lane"). Each change an editor can see gets its line in the editor changelog.
- **The editor isn't frozen for a client's sake.** It serves every client and keeps improving. What a change does to a handbook or a planned walkthrough is found in the changelog and handled there (steps 11 and 14).
- **Trap:** passing tests and matching a specification don't make a motion change visible; one shipped working and too faint to see.

### 11. The handbook

- **Who:** a side session or agents write it and take the screenshots; Einar reads and approves it.
- **Before:** the labels of step 9 are approved.
- **Do:** write it against `apps/cms/src/i18n/is.ts`, the module's labels and every line of the editor changelog. Check every quoted string against those sources. Take every screenshot from a local copy of the CMS loaded from the export, never from production. The handbook explains how things work; commercial terms stay out of it, and it is not the first place the client learns of an arrangement (Einar tells them by email).
- **Done:** Einar has approved it in writing and it is filed, with its screenshots and source, in the client's workspace, in the format he wants to send.
- **Form:** Einar chooses it; the second client's is an A4 PDF addressed to „þú", made from the Markdown source with pandoc and Chromium. Check every page of the PDF: keep a table with its label and a screenshot on one page.
- **What writing it finds:** whatever can't be described simply is often a defect. Bring each to Einar as a choice; for the second client he had two fixed before the handbook (the site's focal point, an editor bug) rather than written around.
- **Trap:** it describes the editor of its day. Note the date and production's commit in its source. Before it is sent, and before the walkthrough, read the editor changelog since then and correct what changed; after a run of changes, re-shoot every screenshot rather than choosing. And it names the client's content as it is that day: if the client restructures before the walkthrough, those passages and screenshots are redone.

### 12. The email to the client

- **Who:** the session drafts; Einar reads, sends it himself, and says when it is out.
- **Before:** the handbook approved, if it goes with the email.
- **Do:** one email, not several about the same site. Every claim in it is checked against its source. Its contents, addresses and prices stay in the client's workspace.
- **Done:** Einar says it is sent.
- **Trap:** read the client's mail history first. The first client had already replied days earlier with requests of its own, found only when the email was about to go.

### 13. Inviting the client's editors

- **Who:** Einar runs each invitation; the session prepares the commands and checks the result read-only.
- **Before:** the client has named its editors in writing. Only those addresses are invited.
- **Do:** one `provision editor` command per address (section 2, step 8), each address checked character by character. If one was wrong: the same step says what to do. One editor is enough to begin with: an editor can invite the others from the account page (decision 94), and Einar gets an email for each who joins. Tell the client that, and that ending an editor's access goes through Litljómi.
- **Done:** each editor has a membership and has signed in.
- **Known:** an invitation link lasts 24 hours, so an invitation can go out ahead of a meeting and be read later. It applies to every tenant.
- **Open:** what an editor's first sign-in actually stumbles on; whether invitations are better sent before the walkthrough or in it.

### 14. The walkthrough

- **Who:** Einar holds it; the session prepares a checklist for it in the client's workspace.
- **Before:** on production, through the live editor, try anything nobody has yet done there (the first client's was adding a video), on a throwaway draft that is looked at with „Forskoða“, never published, and then deleted.
- **Known:** a deleted entry or file waits 30 days in „Ruslakarfa“ and can be restored from there. Test entries in the trash never reach the site.
- **Done:** the client's editors have signed in and one of them has published a change that reached the site.
- **Open:** what the walkthrough teaches about the handbook and the editor.

### 15. What this client taught

- **Do:** fold it into this document and [operations.md](operations.md), bring `modules/<client>/README.md` and [status.md](status.md) up to date, and correct the architecture's description where practice moved.
- **Done:** a session that has never seen this client could onboard the next one from here.

### 16. Clean-up

- **Who:** the session.
- **Do:** remove finished worktrees and merged branches in both repositories, after confirming each is an ancestor of the remote's main branch; delete merged remote branches; remove branch-scoped Preview variables and the site's `~/vercel-link/<project>` folder if nothing else needs it (unread: its `.env.local` holds a token); delete the rehearsal's copy of the client's content from the stack slot (section 9, "Clean up"); free disk. Keep the site's rollback tag.
- **Done:** `git worktree list` shows only the main checkouts, and no local stack or server is left running.
- **Trap:** `git worktree remove` can fail on a path with an accented letter (Git may store it in another Unicode form than the shell types). Confirm the worktree is clean, delete the folder, then `git worktree prune`.

## Not part of an onboarding

- **The switch to the client's real domain.** A site can start on a Litljómi host and move later. Moving or retiring a site record is not built; the switch is its own piece of work, with DNS, and Einar's.
- **A second admin language.** The editor is Icelandic for every tenant.
- **„Tölfræði“, the site's figures.** An opt-in per tenant, at Einar's word, once the site is tracked by Litljómi's Umami: [operations.md](operations.md), section 11.

## Traps that hold at every step

- **Check at the source.** A PR's head, pass and CI on GitHub before merging; a site repository's remote, never a checkout in someone's workspace.
- **Read the log before building a fix.** One fix was built on a guess and went to the wrong repository; the cause was in the host's runtime log.
- **Node 22.** The shell's default may be older; pnpm and the stack scripts need 22.
- **The browser pane** blocks new windows and clipboard writes, so a feature that uses either cannot be proved there: Einar checks it in his own browser. Click by element reference, never by a coordinate read from a screenshot.
- **Chrome has no Icelandic `Intl` data.** A date formatted in client code can pass locally in Node, Safari and Firefox and break in Chrome; format through `apps/cms/src/lib/icelandic-date.ts`.

