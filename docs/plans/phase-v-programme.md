# Phase V: the implementation programme

**Status: approved by Einar, 2026-12-29,** in its structure and sequencing. **Increments 0 to 4 were authorized** as the first scope, and 5 and 6 with the friction record after a pause the same day (decision 114); **increments 1 to 6 were released on 2026-12-29.** **7 was authorized the same day** (decision 116) **and released on 2026-12-30;** so was **8, with PP-03 from 10** (decision 117). The rest follows in four more releases (117.9), authorized together (decision 118); all but the last, the photo request, are out. Where it resumes is the next section.

His words on the scope: "I approve increments 0–4 as the initial implementation scope, subject to the relevant unresolved rulings and our established design, review and deployment approval requirements." So nothing here replaces a ruling that is still open (the five below), his look at visual work, his approval of copy, a review the boundary calls for, or his authorization of a deploy. And: "Keep the smaller implementation decisions until their respective increments arise, rather than resolving everything upfront."

When an increment closes, its outcome goes where it belongs and its part of this page is cut; when the programme ends, the page is deleted ([working.md](../working.md), "Planning").

How the approved opportunities in [opportunities.md](../opportunities.md) are built together: 58 records, five small fixes, two observations to verify and three secondary ideas. The three initiatives set apart (Editorial Intelligence & Assistance, Content Lifecycle & Freshness, Data Resilience) are outside it.

**Evidence.** Everything here was read in the code and the documents on 2026-12-29; nothing was run. Sizes are estimates from that reading. Each increment opens with the probe that would prove its riskiest assumption.

## Where it stands, and where it resumes

**Everything but the photo request is released and closed:** increments 1 to 8 on 2026-12-29 and 30 (decisions 114, 116 and 117), and releases 2 to 4 of the rest on 2026-12-30 (decisions 118 and 119): timed withdrawal and the notice band; timed publication and the link check; the shared preview, the share card and the quiet start page; and the SDK up to 0.5.2. Each has its row under "Shipped initiatives" in [history.md](../history.md) and its verification rows there. **The seven switches they brought are on for `demo` alone,** since 2026-12-30. What each needs before a client gets it: [status.md](../status.md).

### Release 5, the photo request (MD-10): where a session starts

**It is a design that waits for Einar. Nothing is built.** Decision 118 authorizes the release, but the design changes the security boundary, which is his to accept: decision 119 leaves MD-10 open.

- **The design:** `docs/plans/photo-request.md` on the branch `claude/release-5`, in the draft [294](https://github.com/einar6969/litljomi-cms/pull/294). An independent security review passed it as a proposal (`34e0c7c4`). It is one new file, so it merges cleanly with `main`. It isn't merged before his answer.
- **His four questions,** in full at the design's end:
  1. **The new kind of sender:** files from strangers, a bucket for them, and reading them on our server, with the changes of Guarantee text the design lists. Recommended: accept, on the condition that the judging runs in a process without the secret key. What remains either way: a file an editor has accepted is read in processes that hold the key.
  2. **The words to the sender:** that they have the right to the photos and allow their use, and what is kept and for how long. A legal statement in the client's name.
  3. **The limits:** 40 files to a request, ten requests to a site, 14 days (30 at most), and 30 days in the tray afterwards: 8 GB for one site at the worst.
  4. **Strangers' material in the project** for up to 60 days: whether the agreements with clients should say so, and what an editor does with something unlawful.
- **When he has accepted:** record the ruling as a decision, then **run the probes before anything is built** (the design, "How it would be built and checked"). Two can send it back to him: whether the judging can run without the secret key, and whether the hosted Storage refuses unfinished uploads or clears them. They run on `demo`.
- **Then as every release here:** one branch, the independent security review, the full browser suite once, one upgrade rehearsal, and a release behind a switch, `photo_request`, that is off.
- **What needs no answer** is the field's half (shape, smallest size, an example), which touches no boundary. It is part of the same record and has not been asked about on its own.

**Left open by what is released,** none of it begun:

| What | State | Waits on |
|---|---|---|
| **The friction record's figures** (SV-10) | Released and counting since 2026-12-29; not read yet | Einar runs `friction` ([operations.md](../operations.md), section 13) |
| **Letters stored in decomposed form are not found by the search** (increment 5) | Recorded in [status.md](../status.md), open issues; a fix was built and withdrawn | A fix of its own, for titles, texts and files together |
| **`confirmOnCopy` on clients' fields** (increment 6) | Only `demo` marks any; a client's prices or names kept as plain text are not asked about in a copy | A client's model, read per client |
| **Review intervals on clients' types** (increment 8) | Only `demo` has any (decision 117) | Einar's word, per client |
| **`publish_mail` and `help_request`** | **On for `demo` alone** since 2026-12-30, and tried there with real mail ([history.md](../history.md)). SendGrid's limit and where a request's words are held are settled (decision 113, addendum) | Einar's word for any other tenant ([operations.md](../operations.md), section 12) |
| **Two mails not yet seen delivered** | That the site has confirmed a publish after all, and that a withdrawal at a set time did not go through: run only against a stand-in | An occasion, or Einar's word to pause the demo site during a publish |
| **SV-11 and MD-04's phone test** (increment 0) | Not done | Einar's time: the session at DLD, and three photos from an iPhone |
| **A picture's smallest size and a rule between dates** (increment 3) | The notices are built; only `demo`'s fields name any | A client's layout, read per client |
| **A click on „Birta“ before the page is ready is lost** | An existing defect, found while explaining a browser spec in increment 4, on production before it too. Recorded in [status.md](../status.md), open issues; not changed | A fix of its own, at Einar's word |
| **Safari's engine and a replaced picture in a text** (increment 2) | Recorded in [status.md](../status.md), open issues | A try in real Safari before LABAK's editors are invited |

**Not tried anywhere but Playwright's engines:** real Safari and Firefox, a real phone, a screen reader, for any of it ([status.md](../status.md), "To verify when the occasion comes").

## In short

- **Eleven increments in three kinds,** and a small evidence step that starts at once: three refinements of the entry (no migration, no ruling), five extensions, three new capabilities.
- **Twelve shared foundations** carry most of the work. The three that save most: one set of field options with one field frame and notice (seven records), one function for editor mail (four mails and the help request), and one SDK version for everything the sites need (one deploy per client, not four).
- **No general content index is needed.** References are already stored and indexed (`cms.draft_refs`, `cms.revision_refs`); search in text needs one small sibling table.
- **One order, and a second lane where it pays.** About fifteen records change `EntryForm.tsx`, so the editor's surface is a sequence by necessity; the platform work beneath it can run beside it when that is faster, and need not.
- **Six premises in the inventory do not hold in the code,** and five changes go beyond what decision 113 named. Both lists are below.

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
| 4 | Mail and the studio's desk | Extension | **Released 2026-12-29,** behind two switches. SV-01, SV-02, SV-04. SV-10 was built afterwards, with increments 5 and 6 | M–L | First migrations; two Guarantees | B |
| 5 | Finding | Extension | **Released 2026-12-29.** NV-02, NV-03, NV-04, NV-05, ST-06 | L | Search across rows; security review | B |
| 6 | Copy, safety and history | Extension | **Released 2026-12-29,** with SV-10. WR-10, WR-12, WR-13 (second half), WR-16, TM-09 | L | Autosave and creation reworked | A |
| 7 | Images and files | Extension | **Released 2026-12-30.** MD-01, MD-02, MD-05, MD-07, MD-09, MD-12 (editor's half), SI-09. MD-03 waits for a client that has such a document | XL | Batch publishing | A |
| 8 | People and the start page | Extension | **Released 2026-12-30.** PP-04, PP-05, PP-06, PP-07, PP-10, NV-07, TM-03, TM-04 | L | Four tables; a design round | A |
| 9 | Scheduling | New | **Released 2026-12-30** (releases 2 and 3). TM-01, TM-02, TM-10 | XL | The draft lock; a read-only form | B |
| 10 | Preview and outside readers | New | **Released 2026-12-30, but for MD-10** (release 1, 2 and 4). PP-03, WR-05 (on the preview), NV-06, ST-01, PP-01, MD-12 (site's half). **MD-10 is Release 5** | XL | SDK 0.5.0; a new kind of actor | B |
| 11 | The site's health | New | **Released 2026-12-30** (releases 3 and 4). ST-03, SI-02 | M–L | Fetching addresses editors typed | B |

### 0. Evidence

Blocks nothing. **Done, 2026-12-29:** OB-06 and OB-07 are not defects (DLD's 58 thumbnails load; Markdown-style typing converts, and a browser test holds it). **Left, both Einar's:** SV-11, one watched session at DLD, and what it shows should be allowed to reorder increments 7 and 8; and MD-04's phone test (outside the 58, but an hour), which also tells MD-09 whether a phone photo's credit and caption survive.

### 1. Small things

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". The second half of WR-13 is in increment 6.

### 2. Links in text

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Left open: the focus after a picture in a text is replaced in Safari's engine ([status.md](../status.md), open issues).

### 3. The form that guides

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Left for later, each when a client's fields call for it: a picture's smallest size and a rule between dates in a client's module (the notices are built; only `demo` names any). Einar's choices recorded on #280: notices never refuse; only „XX“ standing alone is asked about; a postal address has no check; clearing a date or a choice has no undo.

### 4. Mail and the studio's desk

**Released and closed, 2026-12-29:** [history.md](../history.md), "Shipped initiatives". Its two switches are on for `demo` alone ("Where it stands" above). Its friction record, SV-10, was built with increments 5 and 6 after the ruling (decision 114).

- **Before a switch goes on for another tenant:** [operations.md](../operations.md), section 12. A request can be reported as failed while it was in fact sent, when the mail service is slow at every reply; the receipt tells the editor which arrived.

### 5. Finding

**Released and closed, 2026-12-29,** with increment 6 and the friction record: [history.md](../history.md), "Shipped initiatives". What it left open is in "Where it stands" above and in [status.md](../status.md).

### 6. Copy, safety and history

**Released and closed, 2026-12-29,** with increment 5 and the friction record: [history.md](../history.md), "Shipped initiatives". The rule its reviews arrived at for what was left unsaved is in [architecture.md](../architecture.md) §5.5, and Einar's ruling that the silent first-save failure is not reopened in decision 114's addendum.

### 7. Images and files

**Released and closed, 2026-12-30,** in two releases (decision 116): [history.md](../history.md), "Shipped initiatives". What it left open is in "Where it stands" above and in [status.md](../status.md).

MD-03 is not built until a client has such a document; its file type rides in SDK 0.5.0 so that it needs no site round of its own.

### 8. People and the start page

**Released and closed, 2026-12-30,** with PP-03 (decision 117): [history.md](../history.md), "Shipped initiatives".

### 9. Scheduling

**Released and closed, 2026-12-30,** in releases 2 and 3: [history.md](../history.md), "Shipped initiatives". How it works: [architecture.md](../architecture.md) §6.1. Each client's site opts in to the notice band when it is wanted.

### 10. Preview and outside readers

**Released and closed, 2026-12-30, but for MD-10:** PP-03 with increment 8, the SDK in release 2, and the shared preview, its answers and the share card in release 4: [history.md](../history.md), "Shipped initiatives". How it works: [architecture.md](../architecture.md) §7.5. The SDK goes to each client's site on Einar's word ([status.md](../status.md)).

**MD-10** is Release 5, with a security design of its own ("Where it stands" above). It reuses F11's helpers, not its tables.

### 11. The site's health

**Released and closed, 2026-12-30:** the link check in release 3 and the quiet start page in release 4: [history.md](../history.md), "Shipped initiatives". How it works: [architecture.md](../architecture.md) §8.1 and §8.4.

## Verification and delivery

The existing rules, applied by risk; nothing added.

| Increment | Review | Browser | Einar sees | Deploy |
|---|---|---|---|---|
| MD-10 | Security and architecture reviews; upgrade rehearsal | Full suite on the release's branch, and the demo site's own | The sender's page and the tray, in a design round | Migration first; dark behind a switch, tried on `demo`; the switch on his word |

- **One branch and one pull request per increment** (per step, for 7, 9 and 10), with one copy batch, one look and one deploy approval, asked for in one message. Work is not split into smaller pull requests than that without a reason, and no check is added beyond what this table and [working.md](../working.md) call for.
- **A design round only where several new things meet.** Everything else is shown running, at 1440 and 375 px.
- **Guarantees are amended in the change that makes them true** (decision 113.11).

## What needs Einar

### Now

1. **The four questions of the photo request** ("Where it stands" above).
2. **The seven switches, for each client,** and the SDK on each client's site: [status.md](../status.md), with what each needs first. And his word on the screens and the copy of releases 2 to 4, which went out on the session's judgement (decision 118).
3. **SV-11:** arrange the session at DLD.
4. **MD-04's phone test,** when convenient: a photo from an iPhone's picker, one from Files, one sent to a Mac first.

### Five changes beyond what decision 113 named

**The first two are settled by decision 114** (2026-12-29) and the third by decision 117, all built; the fifth by decision 119 for PP-01 and ST-03. For MD-10 it is open, and needs a ruling before that work. The fourth has not been needed: the notice band went out with no marker in the layout.

| Where | What changes | Recommendation |
|---|---|---|
| §4.5, for NV-04 | "A document's data is read one row at a time." Search reads derived text across rows | **Settled (114.1):** the text is derived, in no view, searched only through one function |
| §4.5 and §4.6, for SV-10 | The friction count is a new write by editors, outside "the complete set of an editor's writes" | **Settled (114.2):** enumerated kinds and reasons; no user, text, name or path, and as built no tenant |
| §4.4 and decision 111.6, for increment 8 and PP-07 | Who may be named grows: a note's author, who confirmed, who has an entry open | **Settled (decision 117)** and built |
| §7.3, for TM-10 | "An entry marker is never in a layout." A band on every page lives in one | Allow it for a band shown on every page; the home page proves it |
| §8.1 and §8.3, for PP-01, MD-10 and ST-03 | A new outside actor; reviewers' names and comments as personal data; the first server fetch of addresses editors typed | Accept with each increment's security design. **Settled for PP-01 and ST-03 (decision 119),** which were built before it was asked for, by an oversight of the session's. **Open for MD-10** |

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
