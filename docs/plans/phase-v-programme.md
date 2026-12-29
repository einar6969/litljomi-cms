# Phase V: the implementation programme

**Status: approved by Einar, 2026-12-29,** in its structure and sequencing. **Increments 0 to 4 are authorized** as the first scope; 5 to 11 each start at his word.

His words on the scope: "I approve increments 0–4 as the initial implementation scope, subject to the relevant unresolved rulings and our established design, review and deployment approval requirements." So nothing here replaces a ruling that is still open (the five below), his look at visual work, his approval of copy, a review the boundary calls for, or his authorization of a deploy. And: "Keep the smaller implementation decisions until their respective increments arise, rather than resolving everything upfront."

When an increment closes, its outcome goes where it belongs and its part of this page is cut; when the programme ends, the page is deleted ([working.md](../working.md), "Planning").

How the approved opportunities in [opportunities.md](../opportunities.md) are built together: 58 records, five small fixes, two observations to verify and three secondary ideas. The three initiatives set apart (Editorial Intelligence & Assistance, Content Lifecycle & Freshness, Data Resilience) are outside it.

**Evidence.** Everything here was read in the code and the documents on 2026-12-29; nothing was run. Sizes are estimates from that reading. Each increment opens with the probe that would prove its riskiest assumption.

## In short

- **Eleven increments in three kinds,** and a small evidence step that starts at once: three refinements of the entry (no migration, no ruling), five extensions, three new capabilities.
- **Twelve shared foundations** carry most of the work. The three that save most: one set of field options with one field frame and notice (seven records), one function for editor mail (four mails and the help request), and one SDK version for everything the sites need (one deploy per client, not four).
- **No general content index is needed.** References are already stored and indexed (`cms.draft_refs`, `cms.revision_refs`); search in text needs one small sibling table.
- **One order, and a second lane where it pays.** About fifteen records change `EntryForm.tsx`, so the editor's surface is a sequence by necessity; the platform work beneath it can run beside it when that is faster, and need not.
- **Six premises in the inventory do not hold in the code,** and five changes go beyond what decision 113 named. Both lists are below. Of increments 0 to 4, only the friction record waits on one of them.

## Einar's refinements, 2026-12-29

Given with the approval, verbatim. Each is carried into its increment below and into its record's disposition.

- **The tracks.** "Treat the two tracks as an execution option rather than a requirement. Parallelize where it genuinely improves efficiency."
- **ST-05.** "Ensure grouping analytics sources does not introduce misleading visitor figures. Approximate wording alone is not sufficient."
- **MD-01.** "Preserve explicit publication authorization within the alt-text workflow."
- **WR-16.** "Consider all destructive draft replacement paths rather than limiting protection to restoration alone."
- **WR-03.** "Avoid unnecessary loss of pasted text wherever practical."
- **SV-10.** "Ensure the friction monitoring component of increment 4 remains contingent upon approval of the relevant Guarantee changes."
- **How it runs.** "Optimize for rapid, sustained delivery. Avoid unnecessary orchestration, planning overhead, fragmented pull requests and disproportionate verification."

## What the investigation changed

### Premises that do not hold

| Record | The inventory says | The code says | Consequence |
|---|---|---|---|
| NV-06 | The SDK's preview carries a marker per field | One marker per entry (`packages/sdk/src/markers.tsx`) | Click-to-field needs a new SDK version on every site |
| MD-01 | An alt-text queue over files | A file's alt text never reaches a site: each use's own alt replaces it (`packages/schema/src/fields/image.ts`) | The session must work over uses and publish, or it changes nothing visitors meet |
| WR-02 | The link field already links to entries | Only the format does; the field has no picker. Publishing already checks and projects entry links | Editor work only, no format change |
| MD-13 | A module's `frames` describe each slot | They are ratios, not minimum sizes | A minimum size per slot is declared and measured on each site |
| WR-16 | „Skipta uppkastinu út“ and restore are two writers | One: `api.restore_draft` | One write point; smaller than it looked |
| WR-03 | No counter exists | Lines in a list show one near the limit; rich text has no limit at all | The counter is generalized, not invented |

Also found: PDF page counts are computed at upload and discarded; a file's SHA-256 is stored and never compared; pasted `https://` addresses probably link already; upload inputs already state their types (MD-04). Why `autolink` and `linkOnPaste` are off is recorded nowhere, but turning them on as they are would be unsafe: Tiptap's paste handler bypasses the one-target rule and can produce a link the schema refuses, after which the text stops saving.

### Shared foundations

| # | Foundation | Built in | Serves |
|---|---|---|---|
| F1 | **Field options, one field frame, one notice.** Every field kind takes the same display options; one frame renders help and an amber notice that never refuses | 3 | WR-03, WR-04, WR-06, WR-08, MD-13, SI-07 |
| F2 | **Findings before publishing.** The publish validator's gaps returned with each save; one "ask first" step in the publish action | 3 | WR-05, WR-17; later the set-aside CK-01 and CK-02 |
| F3 | **Set a field from outside, with undo beside it** | 3 | WR-15, TM-13, WR-10 |
| F4 | **One link panel** with address, entry and file targets, and the ⌘K rule | 2 | WR-01, WR-02, NV-03 |
| F5 | **Editor mail:** one privileged function, a sent-once record, the recipient looked up and re-checked at sending | 4 | SV-01, SV-04, TM-01, TM-02, PP-01 |
| F6 | **The stored references,** as they are, and `cms.draft_text` beside them | 5 | ST-06, NV-04, MD-02, MD-05, WR-02 |
| F7 | **One step after an upload registers, and one asset migration** | 7 | MD-07, MD-09, MD-12, SI-09, MD-02 |
| F8 | **Publishing several entries as one** (a batch request, one build) | 7 | MD-02, MD-01 |
| F9 | **Who may be named; the entry page's side area; start-page lines as a list** where every source can say "not read" | 8 | PP-04, PP-05, PP-06, PP-10, TM-03, TM-04, NV-07, SI-02, ST-03, „Á dagskrá“ |
| F10 | **SDK 0.5.0, one deploy per client site** | 10 | NV-06, WR-05's marks, PP-01's guarantee, MD-12's site half, MD-03's file type |
| F11 | **Links for people without accounts:** hashed capability, expiry, closing, counted limits | 10 | PP-01, MD-10 |
| F12 | **Sweep steps that never fail the sweep** | 4, 9, 11 | SV-04, TM-01, TM-02, ST-03 |

## The increments

Sizes are relative: **S** a couple of days, **M** up to a week, **L** one to three weeks, **XL** more. Earlier initiatives here have run faster than such estimates; what costs time is named under "Driver".

| # | Increment | Kind | Records | Size | Driver | Lane |
|---|---|---|---|---|---|---|
| 0 | Evidence | — | SV-11, OB-06, OB-07, and MD-04's phone test | S | Einar's time | — |
| 1 | Small things | Refinement | OB-01 to OB-05, WR-07, WR-08, WR-13 (first half), WR-14, NV-01, MD-08, ST-02, ST-05, PP-12 | M | One copy batch, one look | A |
| 2 | Links in text | Refinement | WR-01, WR-02, MD-06 | M | The four safety conditions of linking | A |
| 3 | The form that guides | Refinement | WR-03, WR-04, WR-05 (in the form), WR-06, WR-15, WR-17, TM-13, MD-13, SI-07 | L | Fifteen field renderers; the help texts | A |
| 4 | Mail and the studio's desk | Extension | SV-01, SV-02, SV-04; SV-10 once its ruling is given | M–L | First migrations; two Guarantees | B |
| 5 | Finding | Extension | NV-02, NV-03, NV-04, NV-05, ST-06 | L | Search across rows; security review | B |
| 6 | Copy, safety and history | Extension | WR-10, WR-12, WR-13 (second half), WR-16, TM-09 | L | Autosave and creation reworked | A |
| 7 | Images and files | Extension | MD-01, MD-02, MD-05, MD-07, MD-09, MD-12 (editor's half), SI-09; MD-03 prepared | XL | Batch publishing | A |
| 8 | People and the start page | Extension | PP-04, PP-05, PP-06, PP-07, PP-10, NV-07, TM-03, TM-04 | L | Four tables; a design round | A |
| 9 | Scheduling | New | TM-01, TM-02, TM-10 | XL | The draft lock; a read-only form | B |
| 10 | Preview and outside readers | New | PP-03, WR-05 (on the preview), NV-06, ST-01, PP-01, MD-12 (site's half), then MD-10 | XL | SDK 0.5.0; a new kind of actor | B |
| 11 | The site's health | New | ST-03, SI-02 | M–L | Fetching addresses editors typed | B |

### 0. Evidence

Starts now and blocks nothing. SV-11, one watched session at DLD, is Einar's to arrange, and what it shows should be allowed to reorder increments 3 to 8. OB-06 is one look at DLD's list in an ordinary browser. OB-07 is typing `## ` in a real browser, and a test: the input rules are on, so it is probably not a defect. MD-04's phone test (outside the 58, but an hour) also tells MD-09 whether a phone photo's credit and caption survive.

### 1. Small things

No migration, no Guarantee, no package change. The five fixes, dates in the site's zone (a constant: Reykjavik) with how far away each is, a save when the tab hides and a warning while one is pending, ⌘S and „?“, „Færa efst“ and „Færa í sæti…“, paste a picture, the copy and share buttons, and „Tölfræði“ by title with sources grouped.

- **ST-05 shows no figure that grouping made wrong.** Umami gives a visitor count per referring host, and one visitor can arrive by two hosts of one service, so a sum can overstate. A group therefore carries a figure only when it is exact: one that Umami counted for the group as a whole, or one that adds up without counting anyone twice. Where neither can be had within the five requests a period costs (decision 101), the hosts are gathered under one plain name with each host's own figure beneath it, and the group has no total. Which of these applies is settled by reading what Umami's figure counts, before the view is built.

- OB-05's premise needs correcting in the wording: the sentence appears only after retries are exhausted, so the honest text says nothing more happens by itself.
- **PP-12 is its own pull request** with a security review: the code first (the leaked-password message; `weak_password` read by its reason), then Einar changes Auth's setting. The leaked check is a hosted setting and cannot be tried locally.

### 2. Links in text

One link panel (F4). Linking by paste and typing is written against the four conditions found: check the normalized address, links not inclusive, an own paste handler through `setLink`, and `https` by default. ⌘K opens the panel only with words selected or the caret in a link, and the sidebar yields. The entry picker offers only types that have a page of their own; a link to any other type would publish and vanish. Captions on images in a text, and the comparison views taught to see them. One `rich-text` version; no site needs redeploying.

### 3. The form that guides

Two steps on one branch, since both live in the form.

- **Options, help and notices (F1):** a help line under any field and help that depends on a sibling's value, written with the client-shaped words (SI-07); the counter and soft target; format notices and rules across fields; the too-small-picture notice.
- **Pasted text is kept wherever that is practical (WR-03).** Today a length limit binds the draft as well as the publication (`packages/schema/src/fields/text.ts`), which is why the input cuts. The direction: the limit moves to publishing, as "must not be empty" already is. A draft then keeps text that is too long, up to a generous bound of its own; the field marks how much is over, and the readiness line names it. Where a hard limit must stay (a value kept in a column with a limit of its own, such as a file's alt text), the editor is shown what did not fit and can copy it. Whether loosening the draft's limit needs anything of stored content or of `check:schema` is the first thing checked.
- **Readiness and safety (F2, F3):** „3 atriði vantar til að birta“ from the publish validator, returned with each save; `XX` marked and asked about before publishing; undo beside what was removed; one field restored from a past version.

No migration; the schema changes are additive and change no snapshot. Moving the validator's issue mapping out of `privileged/` touches the boundary's lint rule and gets a review. The largest cost is copy: help written "only where an editor could plausibly hesitate", per client, approved in one batch.

### 4. Mail and the studio's desk

Editor mail (F5) with its first two users: the publish still unconfirmed after an hour, and the help request with its context, which reaches Litljómi as a mail that can be answered. The help page per client, linked from the dialog. The friction record, placed here so that it counts while the rest is built.

- Privileged code and one migration for the mail record, a second for the friction record: security review and an upgrade rehearsal.
- SV-04 needs no new publication state, only a worker's read of the status the editor's page already uses, so mail and page cannot disagree.
- **SV-10 is built only once Einar has ruled on the two Guarantees it changes** (§4.5 and §4.6, below). Until then the increment goes ahead without it, and nothing of it is merged: no table, no function, no client call. If the ruling comes after the rest has shipped, the friction record lands as a small change of its own.
- The help page's content: generic task instructions in core, an optional `help` in the module manifest for a client's specifics. The repository is public, so "what is included" stays a general description.

### 5. Finding

- **ST-06** is a thin read over what the trash already computes.
- **NV-02 and NV-05:** sorting on the server, since Icelandic order needs a collation the database must be shown to have; paging as the library does it; the picker's search moved to the server.
- **NV-03:** recent entries from "last saved by me" (no new storage), files from the library's existing search text, and a registry of actions with synonyms. An action applies to the open entry and opens its existing confirmation.
- **NV-04:** `cms.draft_text`, filled by a trigger as the references are; plain substring matching; the snippet cut in the database. No trigram index, no `tsvector`.

Three migrations on one integration branch. **Probe first:** the text walker's cost on every autosave, on a 1 MB nested document and 3,000 seeded entries.

### 6. Copy, safety and history

Creation deferred to the first keystroke (WR-12), which „Afrita færslu“ then builds on. The copy lists its dates and numbers by field kind, fields the module marks, and one "check this text" for each rich text, since names and prices inside prose cannot be found by kind; what is unconfirmed is stored beside the entry, not in its content. **The safety copy covers every path that destroys a saved draft (WR-16),** not the restore alone. When the increment opens, every writer of `cms.drafts` is listed and each is judged by one question: can it replace content that an editor saved and has no other way back to? Known candidates: a restore (`api.restore_draft`), the conflict flow when one editor's version overwrites what a colleague saved, a draft brought to a new schema version by a transform that drops content, and the server-side rewrite that „Skipta um skrá“ makes (increment 7). The copy is taken in the database, in the same transaction as the write, so that no path can forget it; it is aged out on read. Whether one copy per entry is still enough with several paths writing it is decided then. „Á vefnum frá…“ from the confirmations already recorded: many versions will honestly show nothing. The close-time save through a small endpoint, with the autosave rework.

Two or three migrations; security review; the session boundary for the new endpoint.

### 7. Images and files

Three steps, each releasable:

1. **No migration:** credit, caption and alt text read from the file at upload (F7); the library grouped by entry.
2. **One asset migration:** a display name; an identical file recognised by its stored hash; a PDF's page count kept and its text layer checked with the PDF reader already installed.
3. **Batch publishing (F8), then** „Skipta um skrá“ and the alt-text session over uses, with „skrautmynd“ as a flag on the use.

**The alt-text session publishes nothing by itself (MD-01).** Each answer is saved to the draft of the entry that uses the picture. Publishing stays the editor's explicit act (decision 107.1): the session ends by naming the entries it changed, and the editor publishes them from there, together or one at a time, or leaves them as drafts. An entry that already had other unpublished changes is named apart and is never published along. Batch publishing is the means for "together"; it is never the trigger.

MD-03 is not built until a client has such a document; its file type rides in SDK 0.5.0 so that it needs no site round of its own. Backfilling existing PDFs is a write to production and is approved as that step.

### 8. People and the start page

One naming rule, one side area on the entry page, and the start page's lines as a list (F9). Then notes on an entry or a field; presence by a heartbeat row read by polling (no Realtime); welcome back with a dot per changed entry, kept per editor under a policy stricter than membership; review prompts and „Allt rétt“, per type and per entry in one table; the single-editor nudge.

Four tables in one migration batch, one security review. This is the increment most in need of a design round, because five features meet on the entry page.

### 9. Scheduling

The design: a schedule is a row holding the intent. When due, the sweep makes an **ordinary publish request** in that editor's name, so the commit of §6.2, its membership check and "newest request wins" all hold unchanged. A request that waits with a `not_before` was considered and rejected: the claim fails requests older than an hour, and a waiting request would hide the live state.

Three steps, each behind its own switch and tried on `demo`:

1. **Timed withdrawal** with „Á dagskrá“ and the failure mail. Locks nothing.
2. **The notice band** on `demo`, as a singleton type with a timed withdrawal. No SDK change. Each client's site opts in when wanted.
3. **Timed publication:** the draft locked by a trigger from scheduling until the request is decided; a read-only form, which does not exist today; pairs; a referenced entry that is due at the same time goes first; `migrate-drafts` learns to skip a scheduled draft.

"Exactly what was scheduled" means the entry's own content. A caption, a focal point or the order is what it is at release (decision 107.2). **Probe first:** the lock across schedule, save, fire, commit and cancel, as two-session tests. Rolling code back while schedules wait needs a rule in operations.md.

### 10. Preview and outside readers

1. **PP-03, entirely in the CMS:** gaps filled before projection, text and pictures only; dates, choices, links and references are still refused, by name. No site change. The open defect in the token route is fixed here, since this rewrites that check.
2. **SDK 0.5.0:** click-to-field and the gap marks, the case of a site deployed while a preview is open, an ended page that suits an outsider, and the file facts for MD-12. `demo` first, then one deploy per client, each on Einar's word. DLD goes from 0.3.0 straight to 0.5.0. **Probe first:** the invisible field marks on one real site. If it goes badly, 0.5.0 ships without click-to-field so the rest is not held.
3. **„Deila forskoðun“:** a public page of the CMS, a hashed seven-day capability, a frozen copy of the draft, ordinary ten-minute site tokens that name the frozen version. The preview opens in a new tab: framing fails for four separate reasons. A switch per tenant, on only once that site runs 0.5.0.
4. **Answers and the mail.** Then ST-01, which reads the meta tags of the site's own preview page: no client's site declares how its share card is derived, so fetching is truer than a mapping.
5. **MD-10** last, with a security design of its own. It reuses F11's helpers, not its tables.

### 11. The site's health

The weekly link check, reading links from the published bundle and storing only results; a fetcher of its own that refuses private addresses and connects to the address it checked; 404 and 410 confirmed a day later are broken, everything else uncertain. Then „the quiet day“, last of all, because it may name only checks that ran: the start-page reads must first be able to say "not read", which one of them cannot today.

## Order and execution

```
Now      0 Evidence ─────────────────────────────────────────────►
Lane A   1 Small things → 2 Links → 3 Form → 6 Copy and history → 7 Images → 8 People
Lane B   4 Mail and desk → 5 Finding → 9 Scheduling → 10 Preview → 11 Health
```

- **The lanes are an option, not a requirement.** They say which work can run side by side without meeting: A is the editor's surface, B the platform beneath it. A second lane is opened when it shortens the whole, and one session works through both when it does not.
- **Within a lane the order is fixed by what is shared:** in A the form, then autosave, then the entry page; in B mail before scheduling and preview, and the link check last.
- **Where the lanes meet:** 5 before 8 (both change the lists); 7's second step before 10's SDK version (the file facts); 8's line list before 9's „Á dagskrá“, or 9 adds its line the old way and 8 moves it; 11 after 8.
- **Eight increments carry migrations** (4 to 11). Two lanes never rehearse an upgrade at once: the later one rebases and rehearses again.
- **Early value:** 1 ships within days; 1 to 3 need no ruling at all.

## Verification and delivery

The existing rules, applied by risk; nothing added.

| Increment | Review | Browser | Einar sees | Deploy |
|---|---|---|---|---|
| 1, 2, 3 | One independent look; a security review for PP-12 and the moved validator mapping | Full suite once; WebKit for keys and focus | Screenshots and one copy batch each | One approval each, with the look |
| 4, 5, 6, 8, 11 | Security and architecture reviews; upgrade rehearsal | Full suite on the integration branch | As above; a design round for 8 | One approval each; migrations first |
| 7 | As above for steps 2 and 3 | As above | The replace flow and the alt session, designed first | One per step |
| 9, 10 | As above, per step; each step dark behind a switch, tried on `demo` | As above, and the demo site's own suite | A design round each | One per step; switches on Einar's word; client-site deploys each on his word |

- **One branch and one pull request per increment** (per step, for 7, 9 and 10), with one copy batch, one look and one deploy approval, asked for in one message. Work is not split into smaller pull requests than that without a reason, and no check is added beyond what this table and [working.md](../working.md) call for.
- **A design round only where several new things meet:** the entry page's side area (8), the scheduling controls and the read-only form (9), the reviewer's page and the marks on the preview (10), the alt session and the replace flow (7). Everything else is shown running, at 1440 and 375 px.
- **Guarantees are amended in the change that makes them true** (decision 113.11).

## What needs Einar

### Now

1. **SV-11:** arrange the session at DLD.
2. **OB-06:** one look at DLD's list in an ordinary browser.
3. **MD-04's phone test,** when convenient: a photo from an iPhone's picker, one from Files, one sent to a Mac first.
4. **The ruling on the friction record** (the second row below), which is all that holds SV-10.

### Five changes beyond what decision 113 named

**Unresolved.** Each needs a ruling before the work it governs. Increments 1 to 3 need none of them; in increment 4 only SV-10 waits.

| Where | What changes | Recommendation |
|---|---|---|
| §4.5, for NV-04 | "A document's data is read one row at a time." Search reads derived text across rows | Amend it explicitly: the text is derived, in no view, searched only through one function |
| §4.5 and §4.6, for SV-10 | The friction count is a new write by editors, outside "the complete set of an editor's writes" | Accept: enumerated kinds and reasons, no user, text, name or path |
| §4.4 and decision 111.6, for increment 8 and PP-07 | Who may be named grows: a note's author, who confirmed, who has an entry open. Litljómi is named today only for a publication and a withdrawal | One rule: members are named for these three; Litljómi's saves are marked per entry in welcome back, and its presence is not shown |
| §7.3, for TM-10 | "An entry marker is never in a layout." A band on every page lives in one | Allow it for a band shown on every page; the home page proves it |
| §8.1 and §8.3, for PP-01, MD-10 and ST-03 | A new outside actor; reviewers' names and comments as personal data; the first server fetch of addresses editors typed | Accept with each increment's security design |

### With each increment

Kept until each increment opens, at Einar's word; nothing in this table is settled. The right-hand column is a proposal to start from. Four rows of the first draft are gone, answered by his refinements above: ST-05's sums, MD-01's publishing, WR-16's reach and WR-03's cut.

| # | Question | Recommendation |
|---|---|---|
| 1 | PP-12: the minimum length | 10 characters |
| 2 | WR-02: link only to types with a page of their own? | Yes; single pages later, if asked for |
| 3 | WR-06: does a rule across fields notify or refuse? | Notify, as formats do; nothing already published is blocked |
| 5 | ST-06: entries that refer to this one, or also the pages that show it? | References first; pages need each module to declare them |
| 6 | WR-16: how many days a safety copy is kept | Seven |
| 6 | WR-10: copy the draft or the published version? | The draft |
| 7 | MD-01: does an answer also become the file's default alt text? | Yes |
| 8 | Notes: who may change or remove a colleague's? | Anyone removes; only the author edits |
| 8 | PP-10: no account can be a year unused before late 2027 | Build the single-editor nudge now; the mark with it, dormant |
| 9 | The scheduler has lost access by the due time: who is told? | Colleagues on the start page and the operator; no mail to a former member |
| 9 | How late may a publication still go out after an outage? | 24 hours, then it fails loudly; a withdrawal always goes |
| 9 | „Taka af vef“ before a waiting publication | It cancels the publication too, and says so |
| 9 | SV-04's second mail | Only when the site confirms |
| 10 | An entry with no title has no address to preview at | A temporary address, in preview only |
| 10 | The placeholder's wording | „[Vantar: Titill]“, since core never declines a label |
| 10 | May a preview open another page the module declares? | Yes; it also closes the „Stakar myndir“ defect |
| 10 | How long a reviewer's name and comment are kept | As long as the entry; the frozen copy goes when the link ends |
| 11 | A broken link that was put away | It returns at the next weekly check if still broken; uncertain links show in the list, not the count |

## The larger designs

Scheduling (9) and preview (10) each get a short technical design here in `docs/plans/` when their turn comes, opened by their probes. They are the two places where an error would misstate what is on a client's site. Everything else is built from this page and the records.

What SV-11 and the friction counts show may reorder increments 5 to 8; that is put to Einar when it happens.

## Traceability

Every approved item, and where it is built.

| Domain | Record → increment |
|---|---|
| WR (15) | 01→2 · 02→2 · 03→3 · 04→3 · 05→3, and 10 for the preview · 06→3 · 07→1 · 08→1 · 10→6 · 12→6 · 13→1 and 6 · 14→1 (⌘S and „?“) · 15→3 · 16→6 · 17→3 |
| NV (7) | 01→1 · 02→5 · 03→5 · 04→5 · 05→5 · 06→10 (from the preview) · 07→8 |
| MD (11) | 01→7 · 02→7 · 03→prepared in 7 and 10, built with its first client · 05→7 · 06→2 · 07→7 · 08→1 · 09→7 · 10→10, last · 12→7 and 10 · 13→3 |
| TM (7) | 01→9 (withdrawal) · 02→9 · 03→8 (prompts, confirmed-on) · 04→8 · 09→6 · 10→9 · 13→3 |
| ST (5) | 01→10 · 02→1 (buttons) · 03→11 · 05→1 · 06→5 |
| PP (8) | 01→10 · 03→10 · 04→8 · 05→8 · 06→8 · 07→8 (per entry) · 10→8 · 12→1 |
| SV (5) | 01→4 (request and receipt) · 02→4 (help page) · 04→4 · 10→4, once ruled · 11→0 |
| Fixes (5) | OB-01 to OB-05→1 |
| To verify (2) | OB-06, OB-07→0 |
| Secondary ideas (3) | SI-02→11 · SI-07→3 · SI-09→7 (identical file) |

**Not in the programme, by their dispositions:** MD-04 and ST-07 (explore further; MD-04's phone test rides in increment 0), everything deferred, rejected or left to the studio, and the three initiatives set apart. The parts held back in partial approvals stay held back: ⌘Enter, click-to-field from the live site, marks on single fields, a second factor, exact sign-in times, a request's state in the CMS, the recordings, and the outcomes and public dates of the Content Lifecycle initiative.
