# Stage 7: history and timeline

**Approved by Einar on 2026-12-28 ("Approve and build").** Part 1 is decision 111 in [decisions.md](../decisions.md); the rest guides the work. This file is deleted when the stage closes.

The design and the copy are approved: canvas page „VI.2 · Saga og virkni, fágun“ (16 boards, three of them the copy). Neither is repeated here.

## 1. The decision

Decision 111, in [decisions.md](../decisions.md).

## 2. What the reconciliation found

| Question | Finding |
|---|---|
| Does Stage 6 change the design? | No. The history takes its words and its state from `publishControls` and `siteTime` (`editor/publish/controls.ts`) |
| Are the records still there? | Yes. Restorations (`cms.activity`), deliveries' confirmations (`site_deliveries`), withdrawals (`publish_requests`), and moves, files and trash (`cms.activity`, from 2026-12-20). Stage 6 changed none of them |
| Are both functions needed? | Yes. `revision_list` gives neither changed fields, withdrawals, restorations nor confirmations, and no function or view in `api` reads `cms.activity` |
| Is anything new needed for the comparison? | No database object. `revision_detail_by_id`, `upcast.ts`, `form/conflict.ts` and `asset-previews.ts` cover it |

**„Ekki staðfest“ after a refused publication belongs here.** `publication_status` shows an entry's newest request only. When that one was refused, the page has no row for the committed one before it (`siteRow` is null in `use-publication.ts`), so it claims nothing. Section 3 says how that row is read.

## 3. The two functions, and the safeguards

One additive migration. `SECURITY INVOKER`, `search_path = ''`, executable by `authenticated` only. No grant, policy, table or column changes.

- **`api.entry_history(p_tenant_id, p_entry_id, p_before, p_limit)`**: publications and withdrawals, newest first. For each: time, actor, whether it is the published one, the names of the changed fields (never values), whether the schema version changed, whether it equals the one before, the restoration it came from, and its confirmation time. Beside them: the last committed request's site facts, and who last saved the draft.
- **`api.tenant_activity(p_tenant_id, p_before, p_limit)`**: committed publications and withdrawals, latest saves, and the activity record's rows, newest first.

**Tenant isolation.** RLS alone is not enough: `publish_requests`, `releases`, `sites` and `site_deliveries` each have a second policy that lets a platform admin with two-factor sign-in read every tenant's rows. Both functions therefore check `cms.memberships` for the caller and `p_tenant_id` first, as `publication_status` does, and return nothing without it. Every table they read is also filtered by the tenant. Tested with a platform admin at `aal2` who isn't a member, a member of another tenant, a removed member and `anon`, and with another tenant's entry id.

**The confirmation time of an older publication** is given only when all of this holds:

1. Its request is the entry's last one in its release, so the release carried this version.
2. The release doesn't record the entry as `omitted`, `fallback` (served from its older version) or `nothingChecked`.
3. Every delivery of the release has `live_status = 'ok'` with a `live_confirmed_at`, and every active site has a delivery. A time kept from an earlier attempt, on a delivery that is no longer `ok`, doesn't count.
4. The confirmation came before the release with the entry's next publication or withdrawal began, so a late retry can't have seen newer content.
5. The release was delivered on 14 November 2026 or later: unchecked pages are recorded in production since 13 November.

The time is the latest among the sites. A send again of the same version counts by the same rules. In production today, 609 of 794 publications are in a release whose every delivery is `ok`; **4 of those are recorded as omitted, served from an older version or unchecked, and rule 2 excludes them.** Rule 5 applies to at least 37 publications.

**After a refused publication.** The function returns the last committed request's facts in `publication_status`'s own columns, and the existing `displayState` and `isFinal` decide what they mean. There is no second definition of „confirmed“, and `publishControls` doesn't change: it gets the `siteRow` it lacks today.

- *On page load* the server reads it with the page, not when the panel opens.
- *After a refusal on the page* `usePublication` reads it itself, and keeps reading on its present schedule until it is final. An earlier publication still being checked thus becomes „Staðfest“ without a reload.
- *A database test* compares the two reads column by column, in each state where the committed request is also the one `publication_status` shows.

**Pages of the history.** 100 publications is the first read, not a limit. „Sýna eldri“ reads the next with a cursor on (time, id), so none is skipped or repeated. Each row is compared with the one before it in the whole history, also when that one is on the next page, and a page goes on to the end of a run of identical publications, so no fold is cut. Names are resolved for each page as it is read. The longest history in production has 72 publications and withdrawals, so nobody meets the second page yet; it is tested with a small page size.

**Pages of the activity.** The server groups and words the events. A page ends after about 25 events, at the first point where no group is open: an hour's quiet, or at the latest midnight. So a group is never cut, and a later page never changes one already shown. The state of an entry's newest publication is `publication_status`'s („á leiðinni“, „ekki staðfest á vef“). An older one is green only with a confirmation time by the rules above, and otherwise makes no claim.

**Missing media.** What the database says of a file and whether its picture can be shown are asked separately. Today `loadAssetPreviews` leaves a file out in both cases.

| What is found | What is said |
|---|---|
| The read succeeded and the file has no row | Gone (the approved copy) |
| The row has `archived_at` | In the trash, with the date it is deleted |
| The row is live, but its picture can't be signed or loaded | „Ekki tókst að sýna myndina.“, which the editor has already. It is not counted as missing |
| The read failed | „Ekki tókst að sækja útgáfuna“, and no restore is offered |

**The restore.** Upcasting and validation move out of `upcastAndSave` into one function that both the comparison and the restore call, so what is shown is what is saved. Pending edits are saved before the comparison is read. The comparison returns the draft version and the schema version it was made from, and the restore sends both back. `api.restore_draft` already refuses another draft version in the same transaction; another schema version (a deploy in between) is refused before it. Either way nothing is written, and the comparison is read again.

**Names.** `historyPublishers` still takes an entry and nothing else. It reads the entry's actors through `entry_history` with the editor's own session, and names only those among the tenant's members now; anyone else is „Annar ritstjóri“, as today. The browser sends no account id. A draft last saved by Litljómi gives no name and no sign of who it was, and activity reaches the browser already worded.

## 4. The work

**One branch, one pull request, one CI line, one release.** The lanes meet in `is.ts`, the editor's frame and one migration, so separate pull requests would only add an integration step.

| Step | What | Runs |
|---|---|---|
| 0 | The decision, the two functions' signatures and TypeScript types, the approved copy in `is.ts` | First, alone |
| A | The migration, its database tests, the upgrade rehearsal. The security review of the SQL starts when its tests pass | With B and C |
| B | „Fyrri útgáfur“: the list, folding, the comparison, the restore, missing media, names, the controls after a refusal | With A and C |
| C | „Virkni“: grouping, the new events, „Sýna eldri“ | With A and B |
| 1 | The lanes together. Pictures at 1440 and 375 px, looked at before anything slow | After A, B, C |
| 2 | **Einar sees the pictures.** Meanwhile: the full browser suite once, split over both stack slots; the security review (SQL, `privileged/`, server actions); one combined correctness and quality review | All at the same time |
| 3 | Every fix in one round, then only the specs those fixes touch, and CI on the final commit. A fix that changes the look is shown to Einar again | |
| 4 | Merge, `db push`, `production`, a check on `demo`, the documents closed | After his approval of the look |

**Reused:** the history panel and its focus handling, the restore action, the conflict comparison, the previews, the status words, the names' two routes, the start page's rows. **New:** the comparison view, two pure functions (folding, grouping) and the reads behind „Sýna eldri“ in both.

**Time.** About three hours of session work to a reviewed result, at the upper end of the earlier estimate because of the safeguards, with the pictures ready about half-way, then about half an hour for the merge and the release. Stage 6, of similar size and also in parallel lanes, took 2 h 36 min from its decision's commit to its merge.

**No feature switch.** The stage only reads. The way back is the previous code, which never calls the new functions.

**Not in it:** „í {n} köflum“, search or filters in the history, who edited which field, a history inside the draft, value history for files, other open issues. One fix comes with the approved copy: Litljómi's move to the trash no longer reads „Breytingar vistaðar á …“.

## 5. How it is verified

| | |
|---|---|
| **Database** | Isolation, the five confirmation rules one by one, the column-by-column comparison, paging with a small page, a run broken by a withdrawal, a restoration edited before publishing |
| **Unit** | Grouping across pages, folding, the four media states, the shared restore function, the controls after a refusal |
| **Browser** | Restore and its refusal, a refusal on load and on the page with the history closed, „Sýna eldri“, keyboard and focus in Chromium and WebKit |
| **Performance** | Both functions measured on the longest history and the busiest tenant's record. The comparison is read only when a version is opened |
| **Accessibility** | Rows are buttons with full names, focus goes to the comparison and back to its row, older activity is announced and takes focus |

**Stop and ask Einar** if a function would need a new grant, a policy or stored data, or if a Guarantee other than item 7's would change.
