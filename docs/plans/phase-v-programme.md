# Phase V: the implementation programme

**Status: approved by Einar, 2026-12-29,** in its structure and sequencing. **Increments 0 to 4 are authorized** as the first scope; 5 to 11 each start at his word. **Increments 1 to 4 were released on 2026-12-29, and the programme is paused there at Einar's word** ("This is our planned halfway break. Do not begin Increment 5 or any subsequent increment, including preparatory work."). Where it resumes is the next section.

His words on the scope: "I approve increments 0–4 as the initial implementation scope, subject to the relevant unresolved rulings and our established design, review and deployment approval requirements." So nothing here replaces a ruling that is still open (the five below), his look at visual work, his approval of copy, a review the boundary calls for, or his authorization of a deploy. And: "Keep the smaller implementation decisions until their respective increments arise, rather than resolving everything upfront."

When an increment closes, its outcome goes where it belongs and its part of this page is cut; when the programme ends, the page is deleted ([working.md](../working.md), "Planning").

How the approved opportunities in [opportunities.md](../opportunities.md) are built together: 58 records, five small fixes, two observations to verify and three secondary ideas. The three initiatives set apart (Editorial Intelligence & Assistance, Content Lifecycle & Freshness, Data Resilience) are outside it.

**Evidence.** Everything here was read in the code and the documents on 2026-12-29; nothing was run. Sizes are estimates from that reading. Each increment opens with the probe that would prove its riskiest assumption.

## Where it stands, and where it resumes

**Resumed on 2026-12-29 (decision 114).** Production runs the release of increment 4 (`git log -1 origin/production`).

**Released:** increments 1 (small things), 2 (links in text), 3 (the form that guides) and 4 (mail and the studio's desk); each has its row under "Shipped initiatives" in [history.md](../history.md) and its verification row there.

**Built, integrated and reviewed, not released:** increment 5 (Finding: ST-06, NV-02, NV-03, NV-04, NV-05), increment 6 (Copy, safety and history: WR-10, WR-12, WR-13's second half, WR-16, TM-09) and the friction record (SV-10). They were built side by side and land as one change with seven migrations (`20261230100000` to `20261230120000`), on Einar's rulings in decision 114. The release is his to approve.

**Increments 7 to 11 are not authorized:** each starts at his word.

**Left open by increments 0 to 4,** none of it begun:

| What | State | Waits on |
|---|---|---|
| **SV-10, the friction record** | Built with increments 5 and 6 after the ruling (decision 114): one table that names no tenant, one function for editors' sessions, the CLI's `friction` command | The release of increments 5 and 6 |
| **`publish_mail` and `help_request`** | Built and deployed, **both off** (no row in `cms.feature_switches`). Turning one on is [operations.md](../operations.md), section 12 | Einar's word for each. In order: SendGrid's sending limit and where a request's words are held and processed, both his; then the switch on `demo`; then a mail seen to arrive there; then any other tenant |
| **A mail actually delivered** | Never seen: every run used a stand-in for the mail service. Nor has the form in „Hjálp“ been tried on the hosted project. Neither can be, with its switch off | The switches, on `demo` first |
| **SV-11 and MD-04's phone test** (increment 0) | Not done | Einar's time: the session at DLD, and three photos from an iPhone |
| **A picture's smallest size and a rule between dates** (increment 3) | The notices are built; only `demo`'s fields name any | A client's layout, read per client |
| **A click on „Birta“ before the page is ready is lost** | An existing defect, found while explaining a browser spec in increment 4, on production before it too. Recorded in [status.md](../status.md), open issues; not changed | A fix of its own, at Einar's word |
| **Safari's engine and a replaced picture in a text** (increment 2) | Recorded in [status.md](../status.md), open issues | A try in real Safari before LABAK's editors are invited |
| **Comments in `apps/cms/src/i18n/is.ts` still say DRAFT** over the strings of increments 1 to 3, which Einar approved on 2026-12-29 | Comments only; increment 4's are corrected | The next change to that file |

**Not tried anywhere but Playwright's engines:** real Safari and Firefox, a real phone, a screen reader, for all four increments ([status.md](../status.md), "To verify when the occasion comes").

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
| 0 | Evidence | — | SV-11 and MD-04's phone test are left; OB-06 and OB-07 are closed | S | Einar's time | — |
| 1 | Small things | Refinement | **Released 2026-12-29.** OB-01 to OB-05, WR-07, WR-08, WR-13 (first half), WR-14, NV-01, MD-08, ST-02, ST-05, PP-12 | M | — | A |
| 2 | Links in text | Refinement | **Released 2026-12-29.** WR-01, WR-02, MD-06 | M | The four safety conditions of linking | A |
| 3 | The form that guides | Refinement | **Released 2026-12-29.** WR-03, WR-04, WR-05 (in the form), WR-06, WR-15, WR-17, TM-13, MD-13, SI-07 | L | Fifteen field renderers; the help texts | A |
| 4 | Mail and the studio's desk | Extension | **Released 2026-12-29,** its two switches off. SV-01, SV-02, SV-04. SV-10 was built afterwards, with increments 5 and 6 | M–L | First migrations; two Guarantees | B |
| 5 | Finding | Extension | **Built, not released.** NV-02, NV-03, NV-04, NV-05, ST-06 | L | Search across rows; security review | B |
| 6 | Copy, safety and history | Extension | **Built, not released.** With SV-10. WR-10, WR-12, WR-13 (second half), WR-16, TM-09 | L | Autosave and creation reworked | A |
| 7 | Images and files | Extension | MD-01, MD-02, MD-05, MD-07, MD-09, MD-12 (editor's half), SI-09; MD-03 prepared | XL | Batch publishing | A |
| 8 | People and the start page | Extension | PP-04, PP-05, PP-06, PP-07, PP-10, NV-07, TM-03, TM-04 | L | Four tables; a design round | A |
| 9 | Scheduling | New | TM-01, TM-02, TM-10 | XL | The draft lock; a read-only form | B |
| 10 | Preview and outside readers | New | PP-03, WR-05 (on the preview), NV-06, ST-01, PP-01, MD-12 (site's half), then MD-10 | XL | SDK 0.5.0; a new kind of actor | B |
| 11 | The site's health | New | ST-03, SI-02 | M–L | Fetching addresses editors typed | B |

### 0. Evidence

Blocks nothing. **Done, 2026-12-29:** OB-06 and OB-07 are not defects (DLD's 58 thumbnails load; Markdown-style typing converts, and a browser test holds it). **Left, both Einar's:** SV-11, one watched session at DLD, and what it shows should be allowed to reorder increments 5 to 8; and MD-04's phone test (outside the 58, but an hour), which also tells MD-09 whether a phone photo's credit and caption survive.

### 1. Small things

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". The second half of WR-13 is in increment 6.

### 2. Links in text

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Left open: the focus after a picture in a text is replaced in Safari's engine ([status.md](../status.md), open issues).

### 3. The form that guides

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Left for later, each when a client's fields call for it: a picture's smallest size and a rule between dates in a client's module (the notices are built; only `demo` names any). Einar's choices recorded on #280: notices never refuse; only „XX“ standing alone is asked about; a postal address has no check; clearing a date or a choice has no undo.

### 4. Mail and the studio's desk

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Its two switches are off ("Where it stands" above). Its friction record, SV-10, was built with increments 5 and 6 after the ruling (decision 114).

- **Before a switch goes on** ([operations.md](../operations.md), section 12): the CMS can send, Einar has checked SendGrid's limit and, for `help_request`, confirmed where a request's words are held. A request can be reported as failed while it was in fact sent, when the mail service is slow at every reply; the receipt tells the editor which arrived.

### 5. Finding

**Built, integrated with increment 6 and the friction record, and reviewed; not released** ("Where it stands" above). As built: „Færslur sem vísa hingað“ lists references only; the search text is one stored column, matched in lower case by substring, through one function that checks membership first; ⌘K's „Birta“ opens the publishing panel and never publishes. Letters stored in decomposed form are not found ([status.md](../status.md), open issues).

- **ST-06** is a thin read over what the trash already computes.
- **NV-02 and NV-05:** sorting on the server, since Icelandic order needs a collation the database must be shown to have; paging as the library does it; the picker's search moved to the server.
- **NV-03:** recent entries from "last saved by me" (no new storage), files from the library's existing search text, and a registry of actions with synonyms. An action applies to the open entry and opens its existing confirmation.
- **NV-04:** `cms.draft_text`, filled by a trigger as the references are; plain substring matching; the snippet cut in the database. No trigram index, no `tsvector`.

Three migrations on one integration branch. **Probe first:** the text walker's cost on every autosave, on a 1 MB nested document and 3,000 seeded entries.

### 6. Copy, safety and history

**Built, integrated with increment 5 and the friction record, and reviewed; not released** ("Where it stands" above). As built: a new entry's form opens at an address of its own and the entry is made at the first thing written; a copy is always an unpublished draft and asks before it is published with something not looked over; each replaced draft is kept seven days as a row of its own; what was left unsaved is said at the next visit as surely as a fresh read of the draft shows.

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

1. **The release of increments 5 and 6 and the friction record:** how they look, their copy, the wording of the amended Guarantees, and the approval to deploy.
2. **Whether increment 7 starts,** and any later one.
3. **The two switches:** SendGrid's limit and where a help request's words are held; then a switch on `demo`, a mail seen to arrive there, and only then another tenant.
4. **SV-11:** arrange the session at DLD.
5. **MD-04's phone test,** when convenient: a photo from an iPhone's picker, one from Files, one sent to a Mac first.

### Five changes beyond what decision 113 named

**The first two are settled by decision 114** (2026-12-29) and built; the other three are unresolved, and each needs a ruling before the work it governs.

| Where | What changes | Recommendation |
|---|---|---|
| §4.5, for NV-04 | "A document's data is read one row at a time." Search reads derived text across rows | **Settled (114.1):** the text is derived, in no view, searched only through one function |
| §4.5 and §4.6, for SV-10 | The friction count is a new write by editors, outside "the complete set of an editor's writes" | **Settled (114.2):** enumerated kinds and reasons; no user, text, name or path, and as built no tenant |
| §4.4 and decision 111.6, for increment 8 and PP-07 | Who may be named grows: a note's author, who confirmed, who has an entry open. Litljómi is named today only for a publication and a withdrawal | One rule: members are named for these three; Litljómi's saves are marked per entry in welcome back, and its presence is not shown |
| §7.3, for TM-10 | "An entry marker is never in a layout." A band on every page lives in one | Allow it for a band shown on every page; the home page proves it |
| §8.1 and §8.3, for PP-01, MD-10 and ST-03 | A new outside actor; reviewers' names and comments as personal data; the first server fetch of addresses editors typed | Accept with each increment's security design |

### With each increment

Kept until each increment opens, at Einar's word; nothing in this table is settled. The questions of increments 1 to 4 are gone: each was answered when its increment was approved (its pull request and its row in [history.md](../history.md)). Those of increments 5 and 6 are answered in decision 114. The right-hand column is a proposal to start from. Four rows of the first draft are gone, answered by his refinements above: ST-05's sums, MD-01's publishing, WR-16's reach and WR-03's cut.

| # | Question | Recommendation |
|---|---|---|
| 7 | MD-01: does an answer also become the file's default alt text? | Yes |
| 8 | Notes: who may change or remove a colleague's? | Anyone removes; only the author edits |
| 8 | PP-10: no account can be a year unused before late 2027 | Build the single-editor nudge now; the mark with it, dormant |
| 9 | The scheduler has lost access by the due time: who is told? | Colleagues on the start page and the operator; no mail to a former member |
| 9 | How late may a publication still go out after an outage? | 24 hours, then it fails loudly; a withdrawal always goes |
| 9 | „Taka af vef“ before a waiting publication | It cancels the publication too, and says so |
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
