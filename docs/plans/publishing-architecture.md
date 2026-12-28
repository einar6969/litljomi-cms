# Publishing architecture: decision and staged plan

**Status: approved by Einar on 2026-12-20 (decision 107); completed on 2026-12-27 by decision 109. Every stage but 6 is live and on for every tenant (section 11); stage 6 is live since 2026-12-28 (decision 110), with `send_again` on for `demo` alone until Einar's word.** When the initiative closes, its outcome goes to the architecture, `status.md` and `history.md`, and this file is deleted.

The publication history and timeline redesign is a separate initiative. It reads what this one records and is not planned here.

**Sections:** 1 The decision · 2 Target architecture · 3 Details settled · 4 Whose decision · 5 How the work runs · 6 Stages · 7 Stop rules · 8 Activation gates · 9 Out of scope · 10 Evidence · 11 Progress

---

## 1. The decision (decision 107)

Recorded in [decisions.md](../decisions.md), in Einar's words where he gave them.

1. **An entry's content is published explicitly.** The commit of §6.2 is unchanged: every publish writes a revision.
2. **Shared website properties propagate by themselves:** a file's details that the build reads (focal point, caption, credit, default alt text where a use relies on it) and manual order. The saved change is the act of publication; a release follows.
3. **Four records are kept apart:** a revision is content; a publication event is a request and its outcome; a release is what was delivered for a tenant; a proof is what a site was shown to hold.
4. **„Send again“ is an operation of its own.** It writes no revision, moves no pointer and changes no publication time. It asks for a release and proves the entry's current content.
5. **Proof follows what changed.** After any release, every entry whose delivered record changed is proven on every active site, whoever or whatever caused the release. Order is proven on the pages a module declares.
6. **State is known, not inferred from time.** Shared state carries versions; a release records the versions it read. Pending and confirmed are derived from those and from proofs only. Unknown counts as pending.
7. **Replaced public content expires.** A superseded release, and the media only it used, leaves public storage after a one-hour grace period and within two hours, with no further release. Media that any still-public release refers to is kept.
8. **Editors get a narrow activity record** of their own tenant. The audit log stays console-only. Every publication stays individually recorded.
9. **Recovery of shared state** is an immediate undo that never overwrites a later change, and the operator's reading of the audit log. No per-file value history.
10. **Operational parameters, not guarantees:** a 30-second quiet period, a 120-second maximum batching wait, at most one automatic release per tenant per minute.
11. **Deferred until a concrete need:** release markers and any SDK change. Icelandic terms are settled with the interface work.

**What this amends.** Each amendment is made in the architecture in the same change as the code that makes it true.

| Where | Change |
|---|---|
| §4.3, §4.5 | New tenant tables and their grants (section 3.9); `assets` gains a version it cannot be given by a caller |
| §5.1, decision 89 | A move still needs no publish; it is detected by an order version, not from the audit log and a margin. A maximum wait is added |
| §5.6 | A file's details reach the site without a publish |
| §6 | „Send again“: its guarantee, beside publish and unpublish |
| §7.1 | A release records what it read and what it changed. The housekeeping release is retired (stage 3c) |
| §7.2, decision 51.4 | Retention by expiry, for all superseded content: one hour of grace, two hours at most |
| §7.4 | Proof by change, order proof, and a status that speaks of the content now delivered |
| §4.7 | The activity record, beside the audit log and never in its place |
| §4.1, §4.5 | `feature_switches`, which is no tenant table and which no API role can write (section 3.10) |

---

## 2. Target architecture

### 2.1 Records

| Record | What it is | Where |
|---|---|---|
| Content version | An entry's document at one draft version. Equal draft version means equal content | `drafts.version`, `revisions.draft_version` (exist) |
| Revision | An immutable copy made by a publish commit | `revisions` (unchanged) |
| Publication event | A request to publish, withdraw or send again, with its outcome | `publish_requests` (one new action) |
| Release | A snapshot of everything delivered for a tenant, with what it read and what it changed | `releases` (+ inputs), `release_changes` (new) |
| Proof | Per site and entry, the content the site was shown to hold; per site and type, the order | `site_entry_proofs`, `site_order_proofs` (new) |
| Shared state | A file's details; a type's manual order | `assets` (+ version), `type_orders` (new) |
| Activity | What editors may read of their tenant's operations | `activity` (new) |

### 2.2 Operations

| Operation | Revision | Event | Release | Proof |
|---|---|---|---|---|
| Publish | New | `publish` | At once (fast path) | The entry's pages show the new hash; other changed entries follow |
| Send again | None | `redeliver` | At once (fast path) | The entry's pages show the current hash |
| Withdraw | None | `unpublish` | At once | The entry's pages no longer show it |
| Restore from a publication | None (a draft save) | Activity | None until published | None |
| Move | None | Activity | By the sweep, batched | Order proof on declared pages |
| File details changed | None | Activity | By the sweep, batched | Changed entries' pages show their new hash |
| System retry | None | None: an attempt on a delivery or proof | Only if the build failed | As the original |

### 2.3 Lifecycle of a publication event

`pending` → `validating` → `committed` → released (in a delivered release) → notified (per site) → proven (per site).

- Before the commit it can end `failed_validation`, `superseded`, `rejected` or `failed`. None of these is a publication.
- After it, a delivery can be retrying, unconfirmed or exhausted (§7.4, unchanged).
- A system retry is never an event. An editor's „Send again“ is.
- A restoration is a draft operation. It shows as a publication only once published.

### 2.4 Guarantees, in their target form

1. **Commit.** As §6.2 today, unchanged.
2. **Send again.** Authorization is re-checked at its commit as for a publish. It commits only while the entry is published at the draft version the request names; otherwise it ends `superseded`. It writes no revision and changes neither the pointer nor a publication time. A newer request for the entry decides.
3. **Release inputs.** A release's snapshot reads values and versions in one statement, and the release records those versions. Only a delivered release's record counts.
4. **Shared-state status.** Pending: the saved version is above what the latest delivered release recorded, or that release recorded nothing. Delivered: it is not. Confirmed: every entry that release changed, or the order it carried, is proven on every active site.
5. **Proof.** An entry is shown as on the site only when, for every active site, the proven hash is the hash of its record in the latest delivered release. Order is confirmed only by the rule of section 3.1. A check that can't be made is never a confirmation.
6. **Automatic releases.** Only for a change in scope (decision point 2) to something a published entry uses. One build per tenant at a time. A publish is never delayed by one. Failure follows the existing retry schedule and alerts.
7. **Retention.** A superseded release and the media only it used are deleted when its successor was delivered at least an hour ago and every active site has proven the successor, and at two hours regardless, with one alert per unsettled site. Media that a release still public refers to is never deleted.
8. **Activity.** Tenant rows under the membership policy, written only by the database in the operation's own transaction, never updated or deleted by a role, the actor never taken from the caller. It holds no content values.

---

## 3. Details settled

### 3.1 Order proof

**Declaration.** For a manually ordered type, a module may declare ordered pages, computed from the release as its checks are: for each page, the exact sequence of entry ids it must show. Paging and partial lists ("the first six") are the module's to state as that exact sequence.

**The check passes only when all of this holds:**

1. The page answers 200 and the marker scan reached its end.
2. Among the page's markers, only those of the type's entries are read, in document order.
3. Repeats of one id directly after each other count once. The same id anywhere else twice is ambiguous: the check fails.
4. The resulting sequence equals the declared one exactly. A missing entry, an extra entry of the type, or another order fails.

**Document order and visual order.** The check proves document order. That it is what a visitor sees is the module's assertion, made once per page and verified when it is declared: a browser check on the site that compares the on-screen positions of the markers' elements with their document order, at desktop and phone widths. A page where the two differ, or that features an entry out of order, is not declared.

**States.** Confirmed · not confirmed, retried on the usual schedule · nothing declared, shown as delivered and not confirmed. A move never reads as confirmed without rule 4 passing.

### 3.2 Versions

- `assets.details_version`, raised by trigger whenever a field the build reads changes, with `details_changed_at` and `details_pending_since` for batching only.
- `type_orders (tenant_id, type, version, changed_at, pending_since)`, raised by a trigger on `entries` whenever a published entry outside the trash is moved, in the move's own transaction. `move_entry` is untouched, and so is its lock, which already serializes a type's moves; the upsert's row lock makes versions commit in order whoever writes `order_key`.
- `releases.inputs`: the versions the snapshot read, stored from the same statement's result. The files of an entry the build served from its previous projection, or left out, are then moved from `assets` to `left_out`: the release did not deliver them, so they stay pending. Stage 4a lists no tenant again for a version a delivered release already tried and left out: that entry's failure has its own alert, and its next release carries the change.
- **The pending marks** are cleared by the worker after a delivered release, for state at or below the version that release recorded (`worker_settle_release_inputs`, built in stage 1). They time the batching of stage 4 and decide nothing else.
- **Which file fields the build reads** is established by a test in stage 1 that changes each one and compares bundles. A field that never changes a bundle still raises the version; the release it causes changes nothing and is harmless. **Result (local, 2026-12-20):** an image field delivers the file's focal point, caption and credit, and its alt text is the use's own; rich text delivers none of the file's details. So the default alt text never changes a bundle today: no use relies on it.
- **Before stage 1,** a release has no inputs. That reads as unknown, so pending: each tenant gets at most one catch-up release when automatic releases are switched on.

### 3.3 Proof by change

- Once a build's bundle is verified, and before its pointer is written, the worker compares it with the delivered bundle it replaces and records, per entry, added, changed or removed, with the new hash (`release_changes`). Which types' order moved is the difference between the release's recorded order versions (`inputs`) and those of the delivered release before it.
- Entries of the release's own requests are proven as today, in the same time. Publishing latency does not change.
- Other changed entries get a proof row and are checked by the sweep, not in the delivery, a few a minute (10, of which at most half orders), pages fetched once however many entries share them, on the existing retry schedule. What is left of the ten goes to second looks (section 8). In shadow a miss resends nothing and alerts nobody; what 2b makes of an unconfirmed one is settled with it.
- A newer release that changes an entry again resets its proof to the new hash.
- **An older proof never overwrites a newer one.** A check is claimed with a token, as `site_entry_checks` does, and its result is recorded in one statement only while the row still names the hash that was checked.
- **`site_entry_checks` stays as it is** for entries published before a site was connected. A proof row supersedes it for an entry once a later release changes that entry.
- **A tenant without an active site proves nothing.** "Every active site" is never satisfied by there being none: the state stays „Enginn vefur tengdur“.
- Entries delivered before stage 1 have no change record. Their status falls back to today's request-based status until their next change.

### 3.4 Retention by expiry

- The claim's rule changes from "the second newer delivered release is an hour old" to "the next newer delivered release is an hour old and settled on every active site, or two hours old".
- The media rule is unchanged and already right: a file is deleted only when no unexpired release refers to it.
- "Settled" means an `ok` live status for some delivered release newer than the one deleted. A tenant with no active site is settled: nobody reads the old release. (For a proof the opposite holds, section 3.3.)
- **Nothing is confirmed for want of a deleted bundle.** What a check may ask of the replaced release isn't only what a withdrawal needs: LABAK's news checks that a published article is gone from the page it left. So what every check can see of it, its entries' ids, slugs and dates, is stored on the release just before its bundle is deleted (`releases.kept_entries`; at most one release of a tenant holds it). That serves a delivery's retry, the checks before a site and the proofs alike, and costs the publish nothing. Keeping it is tried three times, then alerted (`release.entries_not_kept`), and the deletion goes ahead. The withdrawal checks a delivery stored are the second source, when nothing was kept. The database goes on naming the deleted bundle: code that can't ask what was kept, after a rollback, must fail to read it. Given no path it would take the release for a first one and confirm with a check missing (point 4). An entry deleted for good leaves what was kept.
- **Dry run first:** a read-only function lists what the new rule would claim; the sweep records it, once per release when it is first named (`release_expiries`, which the worker only adds to), and logs that once. The preview and the claim read one function, so what is measured is what would be deleted. Nothing is deleted by the new rule until the gate in section 8.

### 3.5 Automatic releases

- The sweep lists an active tenant with pending shared state (section 2.4, point 4) when the last change is 30 s old, or the first pending change is 120 s old, and the tenant's last release began at least 60 s ago.
- The three numbers are constants in the worker, passed to the database, changed by an ordinary pull request.
- A tenant is listed this way only while the switch `shared_releases` is on for it (section 3.10). Without it the selection lists exactly what it lists today.
- **Before a version decides anything for an editor or a release (2b, 4b), the restore procedure carries it.** A restored database can hold versions below what its newer releases recorded, so a later change would read as delivered ([operations.md](../operations.md), section 7, path A; a restore isn't allowed today). Stage 4a amends that procedure: the restored tenant's releases lose their `inputs`, so no version reads as delivered. **Pending as a state (2.4, point 4) is read from versions alone; the marks only time a release.** A reader built for 2b doesn't take the selection's listing for the state.
- Moves use the same rule through `type_orders`. The audit-log read and the 15-second margin stay in place until stage 4b is proven, then leave in a later cleanup.
- Only the sweep starts an automatic release, never the fast path.

### 3.6 Send again

- `publish_requests.action` gains `redeliver`. `api.request_redeliver(entry)` asks; `api.worker_commit_redeliver(request)` commits under the same locks and re-checks as a publish, and names the published revision on the request.
- The build links it like any committed request. Its proof is the entry's current hash on its pages: the delivery's own live check, as for a publish. `site_entry_proofs` gets nothing new from it, since the content is the one already proven; a proof that had run out starts over (`worker_prove_again`) and is the sweep's to make, so no send again counts in the evidence for 2b.
- An old worker never creates one. If code is rolled back while one waits, it ends `failed` with one alert; the rollback step checks for that first. (Tried with production's code: [operations.md](../operations.md), section 8, "Rolling back", which also has what the old editor shows of one already sent.)
- `request_redeliver` refuses, in the database, while the switch `send_again` is off for the entry's tenant. The commit asks again.
- **It is refused while any request of the entry is undecided** (`in_flight`): §6.2's commit ends a publish that has a newer request, and is unchanged, so a send again asked meanwhile would cancel the publish. A publish or a withdrawal that began first but isn't visible yet is never the older one either: a send again is dated five seconds back, and refused while the entry's newest request is younger than that (the reasoning is in the migrations `20261220170200_send_again` and `20261221110000_send_again_dating`). An undecided unpublish also ends it at its commit, whatever their times.

### 3.7 Undo of a file's details

- A new save returns the version it produced. Undo sends the earlier values with that version; the database applies them only if the file is still at it, and answers a conflict otherwise. A later change by anyone is never overwritten.
- It restores only the five fields that raise the version (focal point, default alt text, caption, credit), so it can't overwrite a change the version doesn't show.
- The earlier values are held by the browser for that visit only. Nothing is stored.
- A save that changes nothing returns nothing, so no undo can be offered for it.
- The save is a function of its own, `save_asset_details`: the two existing ones return nothing, which can't be changed without dropping them, and a version read after the save could already hold another editor's.
- The conditional restore refuses, in the database, while the switch `asset_undo` is off for the file's tenant.

### 3.8 Activity

| Kind | Holds |
|---|---|
| `entry.created`, `entry.moved`, `entry.trashed`, `entry.untrashed` | Entry, type |
| `entry.deleted` | Type only |
| `draft.restored` | Entry, the source revision, the draft version that resulted |
| `asset.uploaded`, `asset.trashed`, `asset.untrashed`, `asset.deleted` | File (none for a deleted one) |
| `asset.details_changed` | File, which fields, the version reached |

- **Attribution:** the session's user, set by the database; none means the system. Names are resolved as decision 95 resolves a publisher's.
- **Restoration:** `api.restore_draft` saves through `save_draft` and writes the row in one transaction. A later publish of that same draft version is that restored content, unchanged. The source is what the application asserts; the record is attribution inside a tenant, not evidence.
- **Retention:** kept for the tenant's life. An item's rows go with its permanent deletion, except the deletion row.
- **Publications are not copied into it.** They are read from `publish_requests`, each one individually.
- **No consumer is built here.** What the history and the start page show is the UI initiative's.

### 3.9 New tables and grants (amend §4.3 and §4.5)

| Table | `authenticated` | `service_role` |
|---|---|---|
| `type_orders` | `SELECT`; `INSERT`, `UPDATE` of the version and its times, through the trigger of a move | `SELECT`; clears `pending_since`. Nothing more: it has no route to `order_key`, and the CLI's import moves entries signed in as an editor |
| `release_changes`, `site_entry_proofs`, `site_order_proofs` | `SELECT`, own tenants | Written by the worker |
| `activity` | `SELECT`, own tenants; `INSERT` through triggers and `restore_draft`, actor forced | `INSERT`, for a permanent deletion; no `SELECT` |
| `release_expiries` | Nothing: no editor reads it | `SELECT`, `INSERT`: the dry run's record (stage 3a) |
| `assets` | No new column grant: the trigger sets the version | `UPDATE (details_pending_since)` |

All are tenant tables under rule 3: `tenant_id`, composite keys, RLS by membership, no platform-admin clause. The catalog tests assert them. `feature_switches` (section 3.10) is the one table here that is not a tenant table.

### 3.10 Switches: dark means refused by the database

Behaviour that waits for an activation is not merely uncalled. The database refuses it.

- `cms.feature_switches (feature, tenant_id)`: a row with a tenant turns a feature on for that tenant; a row with no tenant turns it on for all. No row, which is how every migration leaves it, means off.
- **No API role can write it:** no `INSERT`, `UPDATE` or `DELETE` for `authenticated` or `service_role`. A member reads the rows of their own tenants and the rows for all; the worker reads every row.
- **Built in stage 1,** so that later stages can be built side by side. The question is `api.feature_enabled(feature, tenant)` for an editor's session and `api.worker_feature_enabled(feature, tenant)` for the worker: two functions with one body, because no `api` function is executable by both roles (the catalog tests hold that). A function that acts asks the one its own caller may execute, or reads the table.
- **Every dark operation asks it inside the database,** in the function that would act: a request to send again, a conditional restore of a file's details, the claim under the new expiry rule, the listing of a tenant for an automatic release, leaving a tenant out of housekeeping, and the status that speaks of delivered content. Off, each either refuses or behaves exactly as today, and a test holds each to that.
- **An activation is one statement by the database's owner,** shown to Einar as written and run on his word (`CLAUDE.md`), or since decision 109 run by the session whose step's revised criteria passed (section 8): one `insert`. Taking it back is one `delete`. Neither is a migration, and no deployment is needed.
- **A demo-only activation** is the same statement with `demo`'s tenant id. That is how automatic releases, expiry and the rest are verified on production before any client has them.

| Switch | Turns on | Activation |
|---|---|---|
| `status_by_content` | The editor's status requires proof of the content now delivered | 2b |
| `retention_expiry` | The sweep claims by the new expiry rule | 3b |
| `housekeeping_off` | The tenant is no longer listed for a housekeeping release. The database honours it only where `retention_expiry` is on too | 3c |
| `shared_releases` | The sweep releases pending shared state by itself | 4b |
| `send_again`, `asset_undo` | The two new editor operations | Stage 6 |

---

## 4. Whose decision

**Einar's:**

- Decision 107 and the amendments in section 1.
- Every production deploy, unless he authorizes them as part of this initiative (section 5.4).
- Every activation in section 8, on the evidence named there. Since decision 109, the activations of 2b, 3b, 3c and 4b and the cleanup are authorized on the revised criteria; the switches of stage 6 are still his.
- All editor-facing copy and the look of stage 6.
- What becomes of the worker's read of the audit log after the cleanup (below, "Cleanup"), since it changes a production grant. Settled by decision 109: it is revoked as "Cleanup" says, once no deployed code, the rollback target included, reads it.
- Anything a stop rule names.

**Engineering, settled by the session:** names of tables, columns, functions and files; whether a table is new or an existing one is extended; the fixed numbers of section 3.3; test design; the shape of the dry run's log; which pages each module declares, once verified; the order of work inside a stage.

---

## 5. How the work runs

### 5.1 Branches and landing

- Every stage brings a migration, so stages land one after another, each through its own pull request, up to date with `main`.
- Work inside a stage that is built side by side lands through that stage's one branch. Stages 3a, 4a and 5 may be prepared side by side, but each is brought up to date with the one that landed before it, rehearsed and tested on top of it, before it lands. If that can't be shown, they land through one integration branch.
- One worktree and one stack slot per session at a time. A slot another session holds is never stopped or reset.

### 5.2 Review, by risk

| Stage | Reviews |
|---|---|
| 0 | One independent review (an architectural decision) |
| 1 to 5 | Independent security review and independent check against the architecture, every stage: each has migrations, grants or RLS, and `privileged/` code |
| 6 | Einar's look and copy batch; an independent review of the behaviour behind the controls |
| Each activation | The stage's reviews already cover the switched-on behaviour; the activation itself is the one statement Einar approves, or since decision 109 the one the session runs once the revised criteria pass |

Three rounds without a PASS on one stage: stop.

### 5.3 Verification, per stage

- Unit, database (`pnpm db:test`) and integration tests of what changed; typecheck and lint.
- The upgrade rehearsal of [operations.md](../operations.md), section 8, in full: rows first, the new migrations without a reset, the old code on the new database, then the new code.
- The full browser suite once on the stage's branch, and the specs of what changed after fixes.
- CI green on the commit that merges.

### 5.4 Deploying

- By [operations.md](../operations.md), section 8, with nothing between `db push` and the push to `production`.
- **Dark by default.** New behaviour ships refused by the database until its switch is on (section 3.10). An activation is one statement, approved by Einar or written under decision 109, per tenant or for all, so taking it back needs neither a migration nor a deployment.
- After each deploy: one publish, one unpublish and one publish again on `demo`, each reaching its proven state; the security advisor clean; the next sweeps without a failed step.
- A deploy made while this plan's authorization is in force follows section 7 without exception.

### 5.5 Rollback

- **Code:** Vercel's Instant Rollback to the release just before, by [operations.md](../operations.md), section 8, "Rolling back", with its checks of the target. The `production` branch is never moved back. A correction forward is preferred when it is about as fast. Migrations stay; every stage's rehearsal has shown the previous code working on the new database.
- **Behaviour:** delete the switch's row.
- **When a session may roll back without asking first:** only in the case of stop rule 7, which Einar approved with this plan: the check after a deploy of an authorized stage fails. Only to the release just before, only when the target passes the procedure's checks, and it is reported at once. Any other rollback, and the promotion that ends one, waits for his word as that procedure says.
- **Never:** a migration undone, a row rewritten, a release pointer moved back.

---

## 6. Stages

### Stage 0: the decision

- **Does:** records decision 107 in `decisions.md` and commits this plan.
- **Accepted when:** the pull request has its review and is merged.

### Stage 1: what a release read and changed; the activity record

- **Depends on:** stage 0.
- **Migration:** `feature_switches` and its two questions (section 3.10); `assets` version columns and trigger; `type_orders` and the trigger on `entries` that raises it (`move_entry` is untouched); `releases.inputs`; `release_changes`; a new snapshot function that returns and stores versions; the worker's clearing of the pending marks after a delivered release; `activity`, its triggers and `api.restore_draft`.
- **Code:** the build calls the new snapshot, compares bundles, records changes and settles what it read; restore calls `restore_draft`. The editor's move is unchanged.
- **Editors see:** nothing new.
- **Compatible with:** the previous worker, which keeps calling the old snapshot. Its releases record no inputs and no changes, which read as unknown. A move raises the order version whichever code makes it, since the trigger is in the database; the audit-log rule stays until stage 4 is proven.
- **Accepted when:**
  - a test changes each file field in turn and the recorded version and the bundle agree on which matter;
  - concurrent moves and a build give a release whose recorded order version is exactly the moves it contains;
  - a write that commits during a build is above the recorded version afterwards;
  - `release_changes` equals an independent comparison of two bundles, for added, changed, removed and unchanged entries;
  - each activity kind is written once, by the right actor, in the operation's transaction, and no role can update, delete or forge one;
  - the catalog tests assert the new tables and grants; the security advisor is clean.
- **Checkpoint after deploy:** on `demo`, a publish records inputs and one change; a caption change raises the file's version; a move raises the type's; each writes its activity row.
- **Rollback:** code only.

### Stage 2a: proofs in shadow

- **Depends on:** stage 1 deployed.
- **Migration:** `site_entry_proofs`, `site_order_proofs` and the worker's functions to claim and record them.
- **Code:** proof rows for changed entries; the order check of section 3.1; module declarations for `demo` only. The status an editor sees is untouched.
- **Accepted when:**
  - for an entry with a request, the proof row and the existing live status agree in every integration case, misses and retries included;
  - a change from outside an entry (a caption, a referenced entry's title) produces a proof for that entry and no other;
  - the order check fails on each of: a missing entry, an extra one, a swapped pair, a non-adjacent duplicate, an incomplete scan, a page that isn't 200; and passes on an exact sequence, a declared partial list and a declared page of a paged list;
  - publishing time on the local stack is within noise of `main`.
- **Rollback:** code only.
- **`demo`'s partners are live-checked from this stage on,** which is the one thing an editor can see change, on `demo` only. A proof of order needs a page, so the module now declares `/partners`, and with it the existing delivery checks a published or withdrawn partner there: its status becomes real instead of „Birt, ekki staðfest á vef“, with the retries and alerts of any entry. The demo site must have `/partners`. Both projects deploy from one push, so a partner published in the minute between them can miss, and heals on the retry schedule.
- **An opening that is lost heals.** Proofs are opened once the delivery has recorded its own outcome, so that a publish takes as long as before. A worker killed first, or a failed call, leaves a release without them. The release then has no `proofs_opened_at`. The next release's opening covers it, and otherwise the sweep opens it 420 s after it was delivered, trying each minute for an hour and then early in each hour.
- **For 2b to settle before a status reads the proofs.** What a reader must treat each as:
  - **The latest delivered release has no `proofs_opened_at`:** unknown, so pending, for every entry and order of the tenant. It is so for the moment before opening, and for as long as a type's `ordered` throws (logged; the sweep tries the release again until it doesn't). A release without `inputs`, built by older code, says nothing of what it changed: unknown too.
  - **No row for an entry or an order:** not proven. An entry from before its site was connected is `site_entry_checks`'. An order has none on a newly connected site until the tenant's next release.
  - **A site that was switched off and on again:** its rows are from before, until the tenant's next release brings them up to date. Not proven until then. After more than a hundred releases away, its older rows stay although the release is marked opened: 2b reads a row older than its entry's newest change as not proven, whatever the mark says.
  - **An entry served from its previous projection, or left out** (`releases.error`): not proven by its old hash. Whoever reads a proof reads those too.
  - **A removed entry whose opening was lost, healed by a later release:** its checks can't be computed any more, so it ends `unconfirmed` though the site may be right.
  - **After a restore, an entry withdrawn since the backup:** the tenant's next release looks for it as the backup had it, so it ends `unconfirmed` though it is rightly gone, and no release clears that without publishing it, which nobody may do ([operations.md](../operations.md), section 7, "The records of decision 107"). An entry that isn't published, with a row that expects it on the site: the row says nothing of the withdrawal. Whether it is gone is the withdrawal's own check (§7.4).
  - **A site that never accepts the latest release** (its notification keeps failing): its rows stay `pending` without end, and no attempt is counted. Pending is what they are. The delivery's own alert says what is wrong.
  - **A declared page that shows the type's entries twice** (a featured list and the full one): the order check fails for good, as `entry_repeated`, though the page may be right. Such a page must not be declared; an `unconfirmed` order with that reason is a fault in the declaration.
  - **A page that shows one entry twice, once with old content:** the entry's check passes when any of its markers carries the new hash. So has every live check since the first; the proofs inherit it. A confirmed entry means that the page holds the new content, not that it holds no old copy.
  - **A present entry's checks read the release before the current one.** After 3b that bundle may be gone: stage 3a keeps what such a check can see of it (section 3.4), and one made with nothing kept is a miss, never a confirmation.
  - **An entry sent again while its proof is still being tried** (stage 5): the delivery can show it on the site while the proof waits for its own next turn, up to hours. The send again doesn't touch such a proof, so that nobody can keep one from ending by sending again. A status that needs the proof would read pending until then. 2b settles whether the delivery's pass is recorded on it.
  - **Ten checks that couldn't be made end a proof as `unconfirmed`,** a pointer that moved during the sweep included, though the site may be right. Proofs of entries nobody requested, and of an order, rest on the sweep's one look: the gate's second looks say nothing of them, so 2b gives them one or says so. A second look that couldn't be made, because the module threw, is recorded as `missed`, which reads as a disagreement: the gate explains such a row, or 2b tells the two apart.
  - **An order that stays the same is not looked at again for each release.** Its row moves forward and keeps `confirmed`, so its release number says "unchanged since", not "seen at this release"; `checked_at` says when it was seen. (Both from the reviews of #242.)

### Stage 2b: status by content (activation)

- **Depends on:** the gate in section 8. The module declarations need a deploy, which is part of what the activation asks for.
- **Does:** the editor's status requires the proof of the content now delivered; client modules declare their ordered pages, each verified for document and visual order on the live site, read-only.
- **Editors see:** an entry can read „Bíður eftir vefnum“ or „Ekki staðfest á vef“ after a change made elsewhere reached it. Existing words; a line in the editor changelog.
- **Accepted when:** the full browser suite passes, and every state an entry can reach has a test for the words it shows.
- **Rollback:** delete the switch's row.
- **Built** (migration `20261227100000_status_by_content_proofs`, dark): `api.publication_status` gains `content_proof`, null for every row until `status_by_content` has a row for the tenant or for all. With it on, for a committed publish or send again whose release was delivered: the latest delivered release since that one that added or changed the entry is the content to prove; on each active site first delivered to by that release or earlier, no proof row, or one about an earlier release, or a pending one, is `pending`, and an unconfirmed one is `unconfirmed`. The editor reads it only where it would show „Birt á vef“: pending is „Bíður eftir vefnum“ on the sweep's own check (`reconciling`: neither button waits, the request counts as decided, the start page doesn't count it as waiting), unconfirmed is „Ekki staðfest á vef“.
- **How 2b treats each case of stage 2a's list "For 2b to settle":**
  - *The latest delivered release has no `proofs_opened_at`:* not read, and no "unknown" is needed. A release's changes are recorded (`worker_record_release_changes`) after its bundle is verified and before its pointer is written; a failure there, the pointer deadline after it, a failed pointer write or a refused finish leaves the release failed, never delivered. So what a delivered release changed is always known: an entry it changed has no proof about it until its proofs are opened and reads pending by the rule above; an entry it didn't change is not held up, also while a type's `ordered` throws.
  - *A release without `inputs`:* passed over, and the tick stands, as before 2b. Only code from before stage 1 builds one, and such a release records no changes. Every one there is is older than any proof, so this settles the list's "unknown" for them. Only a rollback past stage 1's code could build another; [operations.md](../operations.md), section 8, "Rolling back", never goes past stage 3a's code once retention by expiry has been on.
  - *No row for an entry:* not proven, `pending`, on each site first delivered to by the change's release or earlier. A site first delivered to later was connected later: its own check is `site_entry_checks`', as before. *No row for an order:* orders are read by no status.
  - *A site that was switched off and on again:* a row older than the entry's newest change reads `pending` whatever the mark says. The tenant's next opening brings it up to date when the change is among the hundred releases it looks back over; a change further back is never opened for that site, and the entry stays pending there until a release changes it again. The site counts also before its delivery of the change is recorded (its notification still under way, a record that failed).
  - *An entry served from its previous projection, or left out:* the view's `omitted` (the request's own release or the latest) reads „Birting á vef mistókst“ before `content_proof` is read. A release that left an entry out records it `removed`, which asks no proof of its old hash; back in a later release, it is pending on that release's proof (`138_status_by_content_proofs`, section 6).
  - *A removed entry whose opening was lost, healed later, ending `unconfirmed`:* its row expects the entry absent, which the status passes over, and the request shown is a withdrawal, which never reads `content_proof`.
  - *After a restore, an entry withdrawn since the backup:* if it isn't published, its request shown is the withdrawal and `content_proof` is null; the withdrawal's own check decides (§7.4). If the restored records show it published and a release after the restore changed it, it reads „Ekki staðfest á vef“: what the records say, as [operations.md](../operations.md), section 7, "The records of decision 107", describes.
  - *A site that never accepts the latest release:* its rows stay `pending`, so the entries that release changed read „Bíður eftir vefnum“ for as long as that lasts, holding back no button. The delivery's own alert says what is wrong.
  - *A declared page that shows a type's entries twice:* an order proof; orders are read by no status.
  - *A page that shows one entry twice, once with old content:* inherited from every live check: confirmed means the page holds the new content, not that it holds no old copy.
  - *A present entry's checks read the release before the current one:* the status reads the proof's outcome; a check made with nothing kept is a miss, never a confirmation, and can end „Ekki staðfest á vef“.
  - *An entry sent again while its proof is still being tried:* the status doesn't read that proof: it names a release before the send again's, which changed no content, so the send again's own delivery decides, as a publish's does. The delivery's pass is not recorded on the proof.
  - *Ten checks that couldn't be made end a proof `unconfirmed`:* read as „Ekki staðfest á vef“, though the site may be right, as for a delivery's own check. *Proofs only the sweep made get no second look,* and that is accepted: the sweep's look is the check every live check makes (the page must carry the entry's marker with the new hash), the evidence the tick already rests on; the second look exists for the delivery's proofs because those only repeat the delivery's own look. A second look's `missed` is read by no status.
  - *An order that stays the same is not looked at again:* orders are read by no status.

### Stage 3a: retention in dry run

- **Depends on:** stage 2a deployed.
- **Migration:** the read-only preview of the new expiry rule; the new claim function beside the old, which claims by the new rule only for tenants whose switch is on and by today's rule for the rest. (`feature_switches` itself is stage 1's.)
- **Code:** the sweep records what the rule names (section 3.4); what a later check needs from the replaced release is stored before its bundle is deleted (section 3.4); the alert of an unconfirmed withdrawal gets a source of its own (below, 3c).
- **Accepted when:**
  - the preview never names the current release, a building one, or a release whose successor is under an hour old;
  - a file that a still-public release refers to is never in its media list, shown with two releases sharing a file;
  - at two hours with a site unsettled, it names the release and an alert is due once;
  - a retry of a delivery succeeds after the replaced bundle is gone;
  - with no switch row, the new claim returns exactly what the current one returns;
  - **rollback after real deletion:** on a local stack with the switch on, the sweep deletes a superseded bundle and the media only it used; then the code `production` runs today saves, publishes, unpublishes, builds, retries an unconfirmed delivery and runs its housekeeping against that database and storage. What it cannot do is written into the rollback procedure, and reported, before 3b is asked for.
- **Rollback:** code only.

### Stage 3b: expiry on; stage 3c: housekeeping off (activations)

- **Depends on:** the gates in section 8, in that order.
- **Before 3b,** settled or written with what is asked for:
  - the architecture's sentences that only the current and the previous release stay public (§7.2 "Retention", §5.6 "Withdrawal", and §7.2 "Housekeeping release" at 3c) are amended in the change that comes with the activation, as decision 107 has it. **Drafted** (2026-12-21), to be made true per tenant as its switch goes on:
    - §7.2 "Retention": „Only the current release stays public, and the one it replaced for at most two hours: that one is deleted an hour after its successor was delivered once every active site has confirmed something newer, and two hours after it regardless, with the public media only deleted releases used. The history stays in the database.“
    - §5.6 "Withdrawal": „A public file is deleted once no release still public refers to it (§7.2). Media that leaves a site is gone from public storage within two hours of the release that removed it, whether or not the tenant publishes again.“
    - §7.2 "Housekeeping release", at 3c: „Withdrawn content leaves public storage with the release that held it, within two hours of the withdrawal's release (§7.2 "Retention"); no further release is built for it. The hour's alert for a withdrawal still unconfirmed has a listing of its own (§7.4).“
  - how many `release.expired_unsettled` a site that is down would raise. **Settled by Einar, 2026-12-21:** "one expiry alert per site per outage, while retaining individual expiration records internally". Every release keeps its mark for each unsettled site, and `release_expiries` its row; only the email is sent once per site until it confirms a newer release;
  - how it is seen that no cached page points at a deleted file: a page the site rendered before the successor, and still serves after an hour, would show a broken image. The live checks cover the pages of changed entries, not every page. **Prepared** (2026-12-21): `site-media.sh` below reads every page a site lists and asks each media address it names; on `demo` it is run before 3b, then an hour and two hours after a replaced image, on the pages that show that image, and it must report 0 failed. Tried read-only on 2026-12-21: DLD's front page named 27 files and LABAK's 12, all answering; a page that doesn't answer is reported. Proposed after that: the same read-only for the clients' sites on the first days.
  ```sh
  # site-media.sh <site URL> <pages file, one path a line>: every public media file those pages name that doesn't answer.
  # Reads only. Finds Storage addresses as written or encoded in the site's image route, asks Storage itself for each.
  # Prints a line per page that failed to load or file that didn't answer, then a count; nothing else on success.
  set -fuo pipefail; site="${1%/}"; files=0; bad=0
  while read -r path; do
    page="$(curl -sf --max-time 20 "$site$path")" || { echo "PAGE $path did not answer"; bad=$((bad+1)); continue; }
    for url in $(printf '%s' "$page" | python3 -I -c 'import re,sys,html,urllib.parse
  t=html.unescape(sys.stdin.read()); s=r"(?:/|%2F)"
  for m in sorted({urllib.parse.unquote(m) for m in re.findall(r"https?(?::|%3A)"+s+s+r"[a-z0-9]+\.supabase\.co"+s+"storage"+s+"v1"+s+"object"+s+"public"+s+r"media-public[^\"&\s,)\\]+", t)}): print(m)'); do
      files=$((files+1)); code="$(curl -s -o /dev/null --max-time 20 -r 0-0 -w '%{http_code}' "$url")"
      case "$code" in 200|206) ;; *) echo "$code $path $url"; bad=$((bad+1)) ;; esac
    done
  done < "$2"
  echo "checked $files files, $bad failed"; [ "$bad" = 0 ]
  ```

- **3b** turns `retention_expiry` on, for `demo` first and then for all, while housekeeping still runs. **3c** turns `housekeeping_off` on the same way.
- **Before 3c** (found in stage 4a, closed in stage 3a): the alert that a withdrawal is still unconfirmed an hour after its release (§7.4, a Guarantee this plan doesn't amend) came only from the housekeeping listing as long as that release is the latest. It now has a listing of its own, asked every sweep for every active tenant (`worker_unconfirmed_withdrawals`), and is still raised once. The editor's word for it never came from that listing but from the stored withdrawal and the time; only a site for which no run had recorded anything would have gone on reading „Í birtingu…“, and the alert's mark now covers it. `retention-expiry.integration.test.ts` shows both, with the switch on and off.
- **Accepted when:** on `demo`, text removed by an edit, and a changed caption, are gone from public storage within two hours with no further release, and the entry's images still load.
- **Rollback:** delete the switch's row. Until 3c, housekeeping still covers withdrawals by itself. A rollback of the code goes no further back than 3a's once bundles have been deleted. Code from before 3a's recovered by itself, with one release per affected tenant built by its own sweep, only until the cleanup's second migration (`20261227120000_audit_log_grant`, #257) is in production: from then on, code is never rolled back past the cleanup's first release (#255), the floor in [operations.md](../operations.md), section 8, "Rolling back". At 3b the run is repeated against the target of that day.

### Stage 4a: automatic releases, built dark

- **Depends on:** stage 1 deployed.
- **Migration:** a new selection function that also lists tenants by pending shared state, with the three parameters, and leaves a tenant out of housekeeping where `housekeeping_off` is on (the switch of 3c). (The worker's clearing of the pending marks is stage 1's.)
- **Accepted when:**
  - quiet period, maximum wait and minimum interval each hold in a test that moves the clock;
  - a publish that builds first carries the pending change, and no second release follows;
  - a failed build leaves the change pending and it is built on the retry schedule;
  - a file no published entry uses, and a suspended tenant, cause nothing;
  - with no switch row, the function lists exactly what the current one lists, and with a row for one tenant, only that tenant is listed for shared state.
- **Rollback:** code only.

### Stage 4b: automatic releases on (activation)

- **Depends on:** 2b and 3b active; the gate in section 8.
- **Order:** `demo` alone first, by its own switch row, verified as the gate says; then all tenants.
- **Editors see:** a file's details and a new order reach the site within about two minutes. A line in the editor changelog.
- **The library's copy changes with the activation, not later.** It needs a deploy before the switch, asked for with the activation, with the sentences below approved. Two sentences about "the next publish" would mislead from that moment: the library's note under a file on the site (`library.detail.nextPublish`), and the focal point's help in an entry's image panel (`editor.gallery.focalShared`). **Prepared** as draft #251 (2026-12-21), not to merge before 4b. The interface shows the new sentence to a tenant whose switch is on and the old one to the rest. Proposed, for Einar's approval with the activation, in the words the order's help already uses:
  - „Þungamiðjan fylgir myndinni hvar sem hún er notuð og birtist á vefnum innan fárra mínútna.“
  - „Breytingar á myndatexta, ljósmyndara og þungamiðju birtast á vefnum innan fárra mínútna.“
- **Rollback:** delete the switch's row; changes then wait for the next publish, and the old sentence shows again. Once the cleanup's first part (#255) is deployed, that includes moves: the selection no longer finds them in the audit log, so with the row gone a move waits for the tenant's next publish too, as before decision 89.

### Stage 5: „Send again“ and undo, the back end

- **Depends on:** stage 2a deployed.
- **Migration:** the widened action; `request_redeliver`, `worker_commit_redeliver`; the file save that returns its version and the conditional restore.
- **Accepted when:**
  - „Send again“ writes no revision, changes no pointer or time, and ends `superseded` when the entry was withdrawn or published anew meanwhile;
  - it is refused for a non-member and for an inactive tenant, at request and at commit;
  - an undo after another editor's change answers a conflict and changes nothing.
  - with no switch row, a request to send again and a conditional restore are refused by the database for every caller.
- **Rollback:** code only, after checking that no `redeliver` request is waiting.
- **Found while building, for stage 6:**
  - New refusals to word: `feature_off`, `in_flight`, and `not_published` and `version_conflict` for a send again.
  - **What a send again that did nothing looks like on an entry still on the site.** With a publish's words, as built:
    - `rejected`: „Ekki heimilt að birta“, as an error.
    - `failed`: „Birting mistókst. Reyndu aftur síðar.“, as an error.
    - Both stand in place of „Birt á vef“, and the start page counts the entry as failed and waiting, until the next request. Nothing is wrong on the site, so stage 6 settles the words, and whether the publication's own state should show through.
    - `superseded`: not shown. The entry shows the request beside it, the publish or the withdrawal that decided.
  - A panel that waits for its own send again when another editor's newer request supersedes it goes on waiting, as it does for a publish today: neither id of the row it reads is its own.
  - An undo is offered only when the save returned a version, and that version is exactly one above the one the page read. Any other means that the page's earlier values aren't the ones the save replaced.

### Stage 6: the interface

- **Depends on:** stages 4b and 5.
- **Does:** „Birta“ only when something is unpublished; „Send again“ and a retry on a failed delivery; the pending and confirmed state on a file and for order; the undo; the library's copy.
- **Needs Einar:** the copy batch and the look, before it merges.
- **Settled** (decision 110, 2026-12-28): the design of the canvas page „V.2 · Birting, fágun“, with Einar's refinements: two lines and one action, retries as a state and „Reyna aftur“ only where it can help, the line under the field, badges for what is on its way or wrong, undo beside each changed field, no „Alt vantar“ pill on thumbnails. Built in two pull requests landed together; `send_again` and `asset_undo` are switched on only on Einar's approval of the result.

### Cleanup

After stage 4b has held for the period in section 8 (since decision 109: once the cleanup's revised criteria in section 8 are met), the selection of tenants stops reading the audit log for moves, and the 15-second margin goes. The old selection, `worker_tenants_to_release`, and the sweep's fallback to it go too, once no deployed code calls it.

**The grant goes with it.** The limit on invitation emails, which read the same four columns of `audit_log`, counts a record of its own since 2026-12-21 (`20261221103000_invitation_sends`; quotas carried over). So at the cleanup only the selection reads them, and the revoke is made once no deployed code, the rollback target included, does.

---

## 7. Stop rules

Stop, leave production as it is, and report, when any of these holds:

1. A change would break a Guarantee that section 1 does not amend, or the code is found to break one already.
2. A migration can't be additive: a drop, a changed signature, a lost column, a row rewritten.
3. Anything would change production data other than by ordinary use or an additive migration. No backfill is planned; if one seems needed, that is this rule.
4. The upgrade rehearsal fails, or the previous code fails on the upgraded database.
5. A security review finds a Critical or Major that the approved design can't absorb, or three rounds pass without a PASS.
6. A test fails and the cause isn't established. Nothing is skipped, loosened or rerun until green.
7. After a deploy, the check of section 5.4 fails: roll back first, then stop.
8. Production is not in a normal state before a deploy: a failed release unexplained, a sweep step failing, a failed run on `main`.
9. A shadow or dry-run result disagrees with the current mechanism and the cause isn't established.
10. The work would need a change in a client's site repository, a client's content, or a client's tenant.
11. The work would need new copy, or would change how a screen looks, outside stage 6.
12. No switch row is ever written by a session on its own judgement, on production, for any tenant, `demo` included. Since decision 109 a session writes the row of 2b, 3b, 3c or 4b, `demo` first and then for all, only when that step's revised criteria (section 8) have passed, and records it; `send_again` and `asset_undo` still wait for Einar.
13. Two rules that bind conflict, or the plan doesn't fit what the code turns out to be.

Trying things is done on `demo` or a local stack only.

---

## 8. Activation gates

**Superseded by decision 109 for 2b, 3b, 3c, 4b and the cleanup: see "Revised criteria" below; these were not met.** Each was Einar's to give, on this evidence, read from production as counts only. **The periods and counts were minimums, not deadlines:** an activation is asked for when its evidence is complete and convincing, however long that takes, and never because a period has ended.

| Activation | Evidence |
|---|---|
| 2b | 2a live for 48 hours and 30 delivered releases over at least two tenants; at least 30 second looks over at least two tenants, every one agreeing with the delivery, or explained; every proof of an entry nobody requested confirmed, or its miss explained; every proof row for a requested entry agreeing with its live status, or explained |
| 3b | 3a live for 72 hours and at least 10 releases recorded as due by the rule (`release_expiries`), over at least two tenants; the query below returns no row, or every row is explained; the rollback after a real deletion tried again against the target of that day, with no failed step of the sweep; the whole restore rehearsed locally on both paths ([operations.md](../operations.md), section 7) with the switches as they will stand (done 2026-12-21; repeat if section 7 changes); what is listed under "Before 3b" (stage 3b) settled |
| 3c | 3b live for 7 days; every replaced release gone within two hours of its successor, or alerted; no image missing on a checked page; the hour's alert for an unconfirmed withdrawal shown to come without a housekeeping release (stage 3a), on production's own code |
| 4b for `demo` | 2b and 3b active; the sweep's log shows no fallback to the old selection, which would leave the switch without effect |
| 4b for all | With `demo`'s switch on: a caption, a focal point and a move there each released within 150 s and proven; a publish made meanwhile carried the pending change; the new library sentence approved |
| `send_again`, `asset_undo` | Stage 5 live; stage 6's copy and look approved; on `demo`, with its own switch rows first, a resend is proven without a new revision and an undo after another editor's change is refused |
| Cleanup | 4b live for 14 days with no move or file change left pending beyond its release |

### Revised criteria (decision 109)

**The table above is no longer what an activation waits for, and its periods and counts were not met.** On 2026-12-27 Einar replaced them with the controlled verification below and accepted the shorter real-world observation explicitly. What production showed until then: 17 releases since 2a (`demo` 15, TORT 2), about six second looks, all agreeing, and 21 releases named by the expiry rule over four tenants, with no invariant broken but none naming a file.

**How each step runs.** `demo` first, with its own switch row, then for all tenants with a row for all. The section 8 queries (after this table) and the invariants' query are read again before each row for all and after it. **If a criterion fails after a row is written, that row is deleted at once** (its stage's rollback, section 6), the work stops there and is reported; the stages already passed stay. A criterion that fails before its row stops the work the same way. **2b and 4b together** (Einar, 2026-12-27): once #256 is deployed, on `demo` the 2b row is written first and its waiting state seen („Bíður eftir vefnum“, then „Birt á vef“, the second look agreeing) before the 4b row a few minutes later; both are verified in that one window, and 2b and 4b are then turned on for all clients together, once both `demo` checks and the section 8 queries pass. **The cleanup's first deploy (#255)** follows straight after 4b is on for all, which is its precondition; its second (#257) may follow tomorrow.

| Activation | Passes when |
|---|---|
| 2b | **Built and deployed dark** (stage 2b): the editor's status asks the switch, and how it treats each case of stage 2a's list "For 2b to settle" is written under stage 2b. Database tests that fail without the change for a proof missed, one not opened, one missing, one older than the entry's newest change, an entry left out, and the switch off; unit tests for every state an entry can reach with the words it shows; the full browser suite; a security review. #250's declarations deployed, re-checked against the live pages first. **Before the row for all:** the section 8 queries 1–4 return no row unexplained, every second look agreeing, and a read-only count of the clients' entries the rule would turn from „Birt á vef“ to waiting or not confirmed is none, or each explained. **On `demo`, with its row:** an entry that a later release changed through a file it shows reads „Bíður eftir vefnum“ until its proof is confirmed, then „Birt á vef“, and its second look agrees |
| 3b | **Before:** #252 deployed; the upgrade rehearsal and the rollback after real deletions against the rollback target of the day pass, with no failed step of the sweep; the whole restore rehearsed on 2026-12-21 still counts (section 7 has gained a note since, and a changed line in `hold.sh` that prints a refusal, no step; it is repeated if a step changes); the three passages drafted under stage 3b are amended in the change that records the activation. **On `demo`, before its row:** a replaced image's release named by the dry run with that file, the invariants' query empty, and `site-media.sh` 0 failed over every page the site lists. **With its row:** that release's bundle and the file only it used gone within two hours with no further release; removed text and a changed caption gone from public storage; the entry's images loading; `site-media.sh` 0 failed after the deletion; the invariants' query empty. **Before the row for all:** `worker_release_expiry_preview` read for each client tenant, naming nothing a current release refers to, and `site-media.sh` 0 failed over every page each client site lists (its baseline). **After it:** no failed sweep step, the invariants' query empty after the first real deletions, and `site-media.sh` 0 failed on every listed page right after the first real deletions and again an hour later (Einar, 2026-12-27: "run site-media.sh right after the first real deletions and again at one hour, and drop the two-hour run"; the expiry preview showed the first deletions remove only each client's previous release, with no files). **3b and 3c for all are turned on together**, once `demo`'s criteria for both have passed (Einar, the same message) |
| 3c | 3b active for the tenant. **On `demo`, with its row:** an entry withdrawn, and its content gone from public storage within two hours with no housekeeping release built. That the hour's alert for an unconfirmed withdrawal comes without a housekeeping release is shown by `retention-expiry.integration.test.ts` on the deployed code, as stage 3a says. **For all:** no failed sweep step; every release replaced since the row gone within two hours of its successor, or alerted; `site-media.sh` 0 failed on every listed page of each client site |
| 4b | 2b and 3b active for the tenant; #251 deployed, its two sentences taken as approved by Einar: on 2026-12-27 he wrote "Updating and merging PRs #250 and #251 at their appropriate stages", after the sentences were put to him for approval on 2026-12-21. **On `demo`, with its row:** a caption, a focal point and a move each released within 150 s and proven, a publish made meanwhile carrying a pending change, the library's new sentence shown, and the sweep's log with no fallback to the old selection. **For all:** the new sentence shown to a client tenant, and no failed sweep step |
| Cleanup | 4b active for all. Its code and migration reviewed, security-reviewed and rehearsed like any other. **After its deploy, on `demo`:** a move and a file change each released by the new selection, with no fallback. **The grant on the audit log** is revoked only once no deployed code, the rollback target included, reads those columns: in a later deploy than the code that stops reading them, and the rollback floor this sets written into [operations.md](../operations.md), section 8 |

**What 2b's evidence rests on.** A requested entry's proof is written from the delivery's own look at the page, so that it agrees with the live status shows only that it was recorded right. The evidence that the proofs are true is in two looks the delivery has no part in:

1. **The second look.** At least five minutes after a delivery proved a published entry, the sweep fetches its pages once, by itself, with the checks of the release the pointer names then. It records what it saw beside the proof (`second_status`, `second_checked_at`), with one retry after a miss, and never in its status. `retried` marks one that missed first: a pass on the retry is a page that was wrong for a while, so it is looked into as well.
2. **The entries nobody requested,** whose proofs are the sweep's alone.

A row is cleared when a later release changes its entry, so the tables show the newest per entry and the log every one (`[cms-worker] second look`). The statements only read.

```sql
-- 1. Second looks: what an independent look said of what the delivery confirmed.
select t.slug, coalesce(x.second_status, case when x.second_due_at is null then 'not made' else 'due' end) as second_look,
       x.second_error is not null and x.second_status = 'confirmed' as retried, count(*)
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id and d.live_status = 'ok'
where x.proven_by = 'delivery' and x.status = 'confirmed' and x.expect = 'present'
group by 1, 2, 3 order by 1, 2, 3;

-- 2. What releases changed and nobody requested, and why it missed.
select t.slug, x.expect, x.status, x.last_error ->> 'code' as code, x.last_error -> 'failures' -> 0 ->> 'reason' as reason, count(*)
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
where not exists (select 1 from cms.publish_requests q where q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id)
group by 1, 2, 3, 4, 5 order by 1, 2, 3;

-- 3. Requested entries: that the delivery's outcome is on the proof, and every miss with its reason.
-- `other_missed`: the delivery has one status for all its entries, and it was another that missed.
select t.slug, d.live_status as live, x.status as proof, x.proven_by,
       d.live_status = 'not_confirmed' and x.proven_by is not null
         and not (coalesce(d.last_error -> 'failures', '[]') @> jsonb_build_array(jsonb_build_object('entryId', x.entry_id::text))) as other_missed,
       x.last_error -> 'failures' -> 0 ->> 'reason' as reason, count(distinct (x.site_id, x.entry_id))
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
join cms.publish_requests q on q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id
join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id
group by 1, 2, 3, 4, 5, 6 order by 1, 2, 3;

-- 4. Releases whose proofs are not opened yet, or could not be: none but the newest few minutes'.
select t.slug, r.number, r.delivered_at
from cms.tenants t
cross join lateral (select * from cms.releases r where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1) r
where r.proofs_opened_at is null and exists (select 1 from cms.sites s where s.tenant_id = t.id and s.active);
```

In the third, `ok` beside a proof that isn't proven is a fault in the recording (also logged as an error). `not_confirmed` beside `confirmed` by the sweep is a delivery that a newer release superseded before it was confirmed, whose entry the sweep then proved.


**3b's evidence** is in `release_expiries`: one row per release, written when the rule first names it, with its successor, the reason, the sites not confirmed and the files it would delete. How many there are:

```sql
select t.slug, e.reason, count(*), sum(cardinality(e.asset_ids)) as files, min(e.named_at) as first, max(e.named_at) as last
from cms.release_expiries e join cms.tenants t on t.id = e.tenant_id group by 1, 2 order by 1, 2;
```

And whether stage 3a's three invariants held, judged against the other tables and not by the rule's own functions. **No row means that they did.** It only reads:

```sql
with named as (
  select e.*, t.slug, r.status, s.number as next_number, s.delivered_at as next_at
  from cms.release_expiries e
  join cms.tenants t on t.id = e.tenant_id
  join cms.releases r on r.id = e.release_id
  left join lateral (select n.number, n.delivered_at from cms.releases n
                     where n.tenant_id = e.tenant_id and n.status = 'delivered' and n.number > e.release_number
                     order by n.number limit 1) s on true
), started as (
  select min(created_at) as at from cms.release_expiries
)
-- 1. Never the latest or a building release, and never under an hour after its successor.
select slug, release_number, '1: latest or building, another successor, or under an hour' as broken,
       format('%s, next %s at %s, named %s', status, next_number, next_at, named_at) as seen
from named
where status = 'building' or next_number is null or (next_number, next_at) is distinct from (successor_number, successor_delivered_at)
   or named_at < next_at + interval '1 hour'
union all
-- 2. No file that a release still public at that moment refers to: made by then, its files not deleted, and not named itself.
select e.slug, e.release_number, '2: a file of a release still public', format('file %s, release %s (%s)', a.id, k.number, k.status)
from named e
cross join lateral unnest(e.asset_ids) as a (id)
join cms.releases k on k.tenant_id = e.tenant_id and k.id <> e.release_id and a.id = any (k.public_assets)
where k.created_at <= e.created_at and coalesce(k.cleaned_at > e.created_at, true)
  and not exists (select 1 from cms.release_expiries x where x.release_id = k.id and x.created_at <= e.created_at)
union all
-- 3. At two hours, and not before, for the deadline, with exactly the sites that had confirmed nothing newer.
select slug, release_number, '3: the deadline named early, late or without its sites', format('next at %s, named %s, sites %s', next_at, named_at, unsettled_site_ids)
from named, started
where reason = 'deadline' and (named_at < next_at + interval '2 hours' or unsettled_site_ids = '{}'
                               or created_at > greatest(next_at + interval '2 hours', started.at) + interval '5 minutes')
union all
select e.slug, e.release_number, '3: settled, or a site named, against what the site had confirmed', format('%s, site %s, confirmed %s', e.reason, s.id, c.at)
from named e
join cms.sites s on s.tenant_id = e.tenant_id and (s.active or s.id = any (e.unsettled_site_ids))
left join lateral (select min(d.live_confirmed_at) as at from cms.site_deliveries d join cms.releases n on n.id = d.release_id
                   where d.site_id = s.id and d.live_status = 'ok' and n.status = 'delivered' and n.number > e.release_number) c on true
where (s.id = any (e.unsettled_site_ids)) = coalesce(c.at <= e.named_at, false)
union all
select t.slug, r.number, '3: due for over two hours and never named', format('next at %s', s.delivered_at)
from started, cms.releases r
join cms.tenants t on t.id = r.tenant_id
cross join lateral (select n.delivered_at from cms.releases n
                    where n.tenant_id = r.tenant_id and n.status = 'delivered' and n.number > r.number order by n.number limit 1) s
where r.status <> 'building' and not exists (select 1 from cms.release_expiries e where e.release_id = r.id)
  and greatest(s.delivered_at + interval '2 hours', started.at) + interval '5 minutes' < least(coalesce(r.cleaned_at, now()), now())
order by 1, 2, 3;
```

Tried on a local stack on 2026-12-20: no row over eleven releases of four tenants, four of them recorded, and the right one for each row made wrong on purpose. **What can show without a fault,** and is then looked into: a site connected, or switched off, after a release was named (the third); a build that was running and recorded the file only after the release was named (the second; the claim itself waits for such a build); sweeps that didn't run for a while (named late).

---

## 9. Out of scope

The history and timeline redesign · release markers and any SDK or site change · a value history for files · splitting the bundle and targeted revalidation · schema changes that leave unchanged entries reading as changed · folding or hiding any publication.

---

## 10. Evidence (production, read 2026-12-20, counts only)

- 771 revisions; 163 of 520 consecutive pairs identical, 52 of them a client's publish straight after a library change.
- 797 releases, one failed; 130 delivered with no publish behind them. Builds take 1–2 s at the median; a publish is proven in 3–6 s.
- 9 of 724 site deliveries unconfirmed, none on DLD's 501.
- 334 library changes; on DLD the next release came after 20 s at the median, 16 waited over an hour, one on LABAK 18 days; 39 went out on someone else's or an automatic release.
- Housekeeping runs only after an unpublish or removed media, so text removed by an ordinary edit stays in the previous public bundle until the tenant's next release.

---

## 11. Progress

The pull requests hold what was done, the reviews and the checks. Stages 0–5 on 2026-12-20, the rest on 2026-12-21 and 2026-12-27; times are UTC.

| Stage | State |
|---|---|
| 0 | Merged (#240) |
| 1 | Live since 09:05, 56fa264b (#241): what each release read and changed, the versions, the activity record |
| 2a | Live since 11:10, 5ed721d7 (#242): proofs in shadow. **The gate for 2b counts from here** |
| 4a, 3a | Live since 11:40, 93b63d02 (#243, #244): the selection for automatic releases, dark; the retention's dry run, which records and deletes nothing. **The gate for 3b counts from here** |
| 5 | Live since 11:49, 544f07c5 (#245): „Send again“ and the undo, refused by the database |
| Hardening | Live since 2026-12-21, 04:36, bcd57b79 (#247): lock order, the newest request wins (decision 108), no publish into the trash, the invitation limit's own record, the rollback's repair release, retention off through a restore. Changes no gate's evidence |
| Send-again dating | Live since 2026-12-21, 06:51, 5fda009d (#248): a send again waits five seconds after the entry's newest request and never ties with one |
| Preparation | 2026-12-21. The whole restore rehearsed (#249). One expiry email per site and outage (#252, merged, **not deployed**: goes out before 3b). Drafts, not merged: 2b's order declarations for DLD and TORT (#250), 4b's two sentences (#251, copy for Einar). 3b's architecture passages drafted and `site-media.sh` written (section 6, stage 3b) |
| #252 and #250 | Live since 2026-12-27, 18:51, 7bbd60d8: one expiry email per site and outage; DLD's and TORT's ordered pages declared (order proofs in shadow) |
| 2b built, #251 | Live since 2026-12-27, 20:27, d8f7bdc7 (#254 and #251 through #256): the editor's status reads the proofs behind `status_by_content`; the library's and the image panel's sentences follow `shared_releases` |
| 3b, 3c | Decision 109's revised criteria. `demo` from 19:28:45 (3b) and 19:28:59 (3c): the dry run named a replaced image's release with that file (193) before the row, the invariants held; with the rows, releases 195–198 were deleted an hour after their successors with no further release, taking the removed text, the old caption, a withdrawn entry and the replaced image's file, the current image loading, and no housekeeping release built. **For all tenants since 20:31:47**, together (Einar): the first deletions at 20:32:07 were exactly each client's previous release (DLD 521, LABAK 81, TORT 22), with no files, as the preview said; `site-media.sh` 0 failed on every listed page right after (DLD 837 files, TORT 23, LABAK 171) and again an hour later, from 21:32 (the same counts, 0 failed). No client released anything after the row, so the rule that every replaced release goes within two hours had nothing new to show for them; `demo`'s releases did. The invariants' query returned no row after the first real deletions (20:47), and no worker call failed after either row (Supabase's API logs). On `demo` the site renders no images, so its `site-media.sh` runs named no file; the deleted and kept files were asked of Storage directly instead (`400` and `200`) |
| 2b, 4b | `demo`: 2b's row at 20:27:59; an event changed only through its image's caption by release 200 read „Bíður eftir vefnum“, then „Birt á vef“ once the sweep proved it (20:29:04); 4b's row at 20:30:45, the library's new sentence shown; a caption released by itself within 62 s and proven; a focal point carried by a publish made meanwhile (release 202), with no second release; a move released by itself within 87 s (203) and its order proven; the second look agreed (20:40:04); section 8's queries 1–4 with no row unexplained; no client entry the rule would change. **For all tenants since 20:41:41**, together (Einar); no client had shared state pending, so nothing was released by it. For each client `feature_enabled('shared_releases')` answers true, which is what shows the new sentence (seen on `demo`; no session enters a client's tenant); no worker call failed after the row |
| Cleanup | #255 live since 2026-12-27, 20:56, 46b40e12: the sweep's selection reads nothing of the audit log (`worker_tenants_to_release_v3`); on `demo` a move (204) and a file change (205) were each released by it within 72 s and proven. #257 live since 21:17, 535a2148: service_role's read of the audit log revoked and the old selections dropped; a publish on `demo` live afterwards. Code is never rolled back past 46b40e12 ([operations.md](../operations.md), section 8) |
| 6 | Live since 2026-12-28, 05:22, 21e7ba68 (#260 and #261 through #262; decision 110; migration `20261228100000_stage6_reads`): the publishing controls' two lines and one action, the phone's sheet, retries as a state; the line under a file's details, the badges, the order line; undo beside the field; no „Alt vantar“ on cards. On `demo`: a publish confirmed in 3.2 s and a withdrawal in 4.3 s (releases 207, 208, notified and live `ok`); `asset_undo`'s row at 05:26:15, an undo restored a caption, and an undo after a second tab's save was refused with both changes kept; then `asset_undo` for all at 05:27:18. `send_again`: `demo` only since 05:26:15. Its outlined „Reyna aftur“ shows only after a delivery the system gave up on, which no check on production can bring about; for all tenants on Einar's word |

**The activations ran in this order** (decision 109, with Einar's amendments): 3b and 3c on `demo`, 2b and 4b on `demo`, 3b and 3c for all together, 2b and 4b for all together. What came with each is under its stage in section 6: the client modules' order pages (#250) and the two sentences (#251) were deployed before the rows.

### Resuming

**Superseded on 2026-12-27 by decision 109.** What follows was written for the original gates, which were not met; the work now runs by section 8, "Revised criteria". Its list of what is settled still holds. One correction: 2b was not only a switch, its reader was never built (stage 2b).

Paused on 2026-12-21 at Einar's word until the gates are met. This is where a new session starts. Nothing below needs to be investigated again.

**The evidence when it paused** (2026-12-21, 08:03 UTC, the queries of section 8):

| Item | Reading |
|---|---|
| `feature_switches` | No row |
| Releases since 2a | 15, all on `demo` |
| Second looks | 4, all agreeing, all on `demo` |
| `release_expiries` | 19 over 4 tenants. The invariants' query returned no row |
| Failed releases in the last day | None |

The clients' editors hadn't published since 2a went live. DLD released 226 times in the week before, so 2b's count of 30 releases over two tenants waits on their ordinary use, not on any work. 2b's 48 hours end on 2026-12-22 at 11:10, and 3b's 72 hours on 2026-12-23 at 11:40.

**What a new session does:**
1. Read the evidence again with section 8's queries.
2. When one activation's evidence is complete, ask Einar in one message: the evidence, the deploy it needs, and the switch rows. Never write a row unasked (section 7, rule 12).
3. Begin nothing of stage 6 without his word.

**`production..main` holds #252**, which Einar asked to be left undeployed until 3b. Any deploy to production before then carries it along, so ask him first and say so. #252 is harmless while retention is off, but the choice is his.

**With each activation:**
- **2b:** update draft #250 from `main`, then merge and deploy it before the switch. Its description has each page's verification; check again that the live pages still list the same entries.
- **3b:**
  1. Deploy #252.
  2. Run stage 3a's rollback after a real deletion again, against that day's rollback target.
  3. Run `site-media.sh` on `demo` before the switch, then an hour and two hours after a replaced image.
  4. Amend the three passages drafted under stage 3b in the change that comes with the activation.
- **4b:** update draft #251 from `main`, and have its two sentences approved.
  - Its pictures were in a session's scratch folder and are gone. To make them again, run the look on the branch (`e2e/look/screens.look.ts`, `library-file` and `image-panel-about`) with the switch off, then on, for the tenant.
  - Merge and deploy it before `demo`'s switch.

**Settled while preparing, not to repeat:**
- **„Send again“ dated five seconds back** (#248).
  - The publication history reads revisions, and a send again writes none.
  - The audit log and the activity record keep the real time.
  - The start page reads when the content was asked for.
  - Only the console's list of requests shows the earlier date. Decision 108 holds exactly.
- **Tie order.** A probe that broke every tie in `requested_at` both ways showed that no test depends on the order between ties.
- **The restore.** Rehearsed on both paths (#249, [history.md](../history.md)).
- **The expiry alert:** one email per site and outage, settled by Einar (#252).
- **The cron's region.** Recorded as B13 in [status.md](../status.md), outside this work.
