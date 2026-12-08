# Publishing latency initiative: closure record

| | |
|---|---|
| Status | **Closed on 2026-12-08.** Einar accepted Phases 0–5, the LABAK correction, the Frankfurt move and R13, and the two reviewed deviations of R13 (decision 78). R12 (acceptance monitoring) was closed the same day for both tenants, and the remaining items deferred (decision 79). |
| Covers | 2026-12-03 to 2026-12-08. PRs #118–#140; decisions 77 and 78 (`docs/plans/2026-11-01-m0-m1.md`) |
| Detail | `docs/plans/2026-12-03-publish-latency.md` (investigation, Phases 0–4), `docs/plans/2026-12-04-phase3-rollout.md` (client sites, Frankfurt), `docs/plans/2026-12-04-phase5-plan.md` (Phase 5, R13), `docs/platform/STATUS.md` (deploy log, editor changelog), spec `docs/architecture.md` §7 |
| This record | One page to read first. It reconciles the plans, the code and production as read back on 2026-12-08, and lists what is left. It changes no earlier record; where those disagree, the notes added to them point here |

## 1. Objective and outcome

**Objective:** „Birta“ → „Birt á vef“ took about a minute (server-side medians: demo 55.9 s, DLD 59.4 s over 92 publishes, LABAK 74.5 s over 13). Einar asked for seconds, then for an editor-visible median below 5 s, with better consistency under load, without new infrastructure, paid services or weaker guarantees.

**Outcome:**
- **Normal publishing:** the editor-visible median is 4.05 s, measured with an in-page timer over 5 normal publishes on DLD and LABAK, 2026-12-04.
- **Overlapping publishes:** they no longer wait for the per-minute sweep.
- **Database load:** database time per minute is about halved.
- **Not a guarantee:** the 5 s target is met for normal publishing, not for every publish (§4.6).

## 2. What was built

| Item | PR (merge) | Production | What it does now |
|---|---|---|---|
| Phase 0: instrumentation | #118 (`8b7496e`) | 2026-12-03 | `[cms-worker] build`, `origin pointer`, `live check` log lines with step timings |
| Phase 1a: pointer metadata | #119 (`a5960e4`) | 2026-12-03 | The pointer's fields are also its Storage user metadata |
| Phase 1b: origin first, bounded resends | #120 (`ac87c20`) | 2026-12-03 | §3 below |
| Phase 2: SDK 0.3.0, demo | #123 (`8ec060e`) | 2026-12-03 | Sites read the release from Storage's uncached origin route; the demo site first |
| Phase 3: DLD and LABAK on 0.3.0 | site repos; records #125–#127, #129 | 2026-12-04 | DLD `f5419dc`, LABAK `bfe0016`; rollback tag `pre-sdk-0-3-0-2026-12` |
| LABAK news live check on the right `/frettir` page | #128 (`eb36802`) | 2026-12-04 | The check follows the listing's pagination (broken since the site paginated on 2026-11-23) |
| Frankfurt | site repos; record #130 | 2026-12-04 | `"regions": ["fra1"]` in each site's `vercel.json` (DLD `2150db6`, LABAK `b047d84`); rollback tag `pre-fra1-2026-12` |
| Phase 4: CDN poll only where needed | #131 (`38499a7`); spec and decision 77 in #132 | 2026-12-04 | §3 |
| Phase 5 P1: adaptive panel polling | #134 (`ac95930`) | 2026-12-04 | §3 |
| Phase 5 P2: side-by-side build reads | #135 (`9f84e05`) | 2026-12-04 | The previous release beside the snapshot; the origin read from the pointer upload. Every read-back and order unchanged |
| Phase 5 P3: the sweep's claim | #136 (`fdbebf8`), migration `20261204120000` | 2026-12-04 | Candidates derived once per call, settled checks skipped, a cached generic plan |
| Phase 5 P4: site warm-up | none (experiment only) | not adopted | §6 |
| R13: the follow-on build | #139 (`4339aa2`), migration `20261208120000` | 2026-12-08 | §3 |

Docs-only PRs: #121, #122, #124–#127, #129, #130, #132, #133, #137, #138, #140, and this record's PR.

## 3. How publishing works now (authoritative: spec §7.1–§7.4; code on `main` `09d6c9e`)

**Build** (`build-release.ts`):
- **One build per tenant at a time:** a database constraint, so a second worker gets `busy`.
- **The build's steps:**
  - read and project the content (the previous release is read beside the snapshot);
  - write the bundle, then read it back;
  - check that the pointer moves forward only (decision 37.1);
  - write the pointer with its metadata, then read it back;
  - finish.
- **Deadline:** no pointer is written more than 270 s after the build began.
- **Follow-on builds (R13):** after a delivered build, the same worker run builds again while committed requests remain in no release (`api.worker_has_unreleased_commits`).
  - At most 3 times, and only with at least 180 s of its 300 s run left.
  - `busy`, `failed` or an error stops it, and the sweep picks up what is left.
- **Linking:** a request is linked to exactly one release (`worker_finish_release`).

**Delivery** (`deliver.ts`, `live-check.ts`, `pointer-fresh.ts`):

| Case | Pointer wait | Notification | Resends (live check window 60 s) |
|---|---|---|---|
| Origin route names the release within 10 s; the site answers `pointer: "origin"` (SDK ≥ 0.3.0) | None for this site | Once, at once | Up to 3, ≥ 10 s apart, a miss counted only on a poll begun ≥ 2 s after a send; no 31 s floor |
| Origin route names it; the site answers anything else (an older SDK, a site rolled back) | One shared CDN poll, about every 1 s, ≤ 120 s after the write, within the run's deadline; lag recorded (`pointer_lag_ms`) | Once at once, then again after the CDN poll ("renotify", the first of its 3 sends) | The remaining 2; the first no sooner than the write + 31 s (decision 48) |
| Origin route does not name it within 10 s, or the pointer has no metadata | The CDN poll first, for every site | Once, after the poll | One, no sooner than the write + 31 s (decision 48.1) |
| Sweep retry of a delivery | None | Once | One, as soon as a check misses (no 31 s floor) |
| Withdrawal re-check (W1) | None | Once | One |

- **When the CDN poll runs:** only in rows 2 and 3. With every current site on 0.3.0 it normally never runs, and `pointer_lag_ms` stays null ("not measured").
- **Live confirmation:** the live check fetches each page an entry is on and compares the entry's content hash and markers. "Birt á vef" is shown only after that check passes. A resend never takes a site back (each one expires the tag, and the next render reads the current pointer).
- **Unconfirmed withdrawals:** each site's delivery stores the withdrawals that site has not confirmed. They are checked again until confirmed, even after a newer release (M5-01, W1).

**SDK 0.3.0** (`packages/sdk/src/client.ts`, `revalidate-handler.ts`):
- **Reading the pointer:** the SDK reads it from `…/storage/v1/object/info/public/delivery/<tenant>/current.json` (Next.js fetch cache, tag `cms`, revalidate 3600 s):
  - **The origin read fails** (network, timeout, a status other than 200, not JSON): it throws. The render fails and Next.js keeps the last good page. There is no CDN fallback, so a page never rendered answers 500 during a Storage outage.
  - **Valid metadata of this tenant:** used.
  - **Invalid metadata, or an answer that is not the pointer's own row:** it throws.
  - **No metadata:** the SDK reads the CDN pointer.
  - **A pointer older than one this instance already read from the origin:** it throws (forward-only in the client).
- **The bundle:** its tenant and release must match.
- **The webhook:** it answers `pointer: "origin"` and calls `revalidateTag('cms', { expire: 0 })`. That works the same on Next.js 15 and 16 (tested against each major).
- **Compatibility:** an older SDK, a mixed deployment, or a site rolled back on its own keeps working through rows 2–3, only slower. Rolling the CMS's metadata write back is safe too: 0.3.0 falls back to the CDN pointer.

**Panel** (`poll-schedule.ts`, `PublishPanel.tsx`):
- **After its own request:** nothing for 2.5 s, then every 0.5 s until 15 s, every 2 s until 60 s, then every 5 s.
- **Opened on a state that is not final:** every 2 s for 60 s, then every 5 s.
- **After failed reads:** it waits 4, 8, 16, then 30 s.
- **Discipline:** one read at a time, and a newer run replaces an older one. A hidden tab stops reading and reads at once when shown.

## 4. Results

Server-side means from the request row to the site's recorded live confirmation (`site_deliveries.live_confirmed_at`). Editor-visible means from the click to the panel showing „Birt á vef“; it adds the click-to-request time and the panel's read gap. All are production figures, from controlled unchanged republishes unless stated.

### 4.1 The CDN bottleneck and origin-first delivery (Phases 1–3)

| Site | Before (CDN wait, SDK 0.2.x) | SDK 0.3.0, `iad1` | SDK 0.3.0, `fra1` |
|---|---|---|---|
| Demo | median 55.9 s, p90 88.1 s | n/a | median 3.85 s, p90 4.37 s (11 publishes: edits, new, withdrawals) |
| DLD | median 59.4 s, p90 61.2 s (92 editor publishes) | cold 10.86 s; warm 5.42, 5.19 s | cold 6.04 s; warm 3.60, 4.01 s |
| LABAK | median 74.5 s (13 publishes) | 5.75, 5.96, 5.41 s | cold 3.72 s; warm 4.26, 3.07 s |

- **The cause:** Supabase's Smart CDN served the old pointer until its own invalidation, measured at about 52 s, range 1.5–53 s, whatever `max-age` said. The worker waited for it before notifying, and some publishes needed a second resend.
- **Frankfurt:** the live check after a notification took 2.0–2.9 s warm in `iad1` (7.5 s cold on DLD), and 0.6–1.3 s in `fra1` (1.8 s cold).

### 4.2 Phase 5 (editor-visible)

| | Before (§1 of the Phase 5 plan) | After P1 and P2 |
|---|---|---|
| Editor-visible median | ≈ 6.1 s (5.1–9.2 s), 10 publishes, derived from edge logs | **4.05 s** (3.24–5.03 s), 5 publishes, in-page timer |
| Live → the panel shows it | 1.45 s mean (0.17–2.67 s) | 0.35 s mean (0.11–0.58 s) |
| Build | 1.5–2.4 s (3.7–7.8 s contended) | 1.26–1.63 s |
| Origin read after the pointer write | 0.35–0.87 s | 58–109 ms |
| Request → live, server-side | 3.1–6.1 s | 2.63–4.11 s (5.20 s cold) |

- **One excluded publish:** a sixth publish, clicked while the page was still loading, took 8.73 s. That adds about 3 s, from the page's own data requests. With it included, the median is 4.26 s.
- **After P3, demo:** 2.0–2.4 s server-side; editor-visible 3.35 s warm and 6.13 s for the first publish after an idle hour.

### 4.3 Overlapping publishes (R13)

- **Before:** in the 2026-12-04 burst, two publishes went into one release, live in about 2.6 s. The third was committed 0.9 s after that build began, found the tenant busy and waited for the sweep: live after **53.34 s**. That is a single publish, not a median.
- **After, on 2026-12-08 (LABAK):** five three-publish bursts, 15 publishes in 12 releases.
  - All 15 went live 2.53–8.31 s after the request, median 4.31 s.
  - Eight were carried by six follow-on builds (releases 72, 74, 76, 79, 80, 82); one worker run built two in a row.
  - The sweep built nothing. No release was empty or failed, and no error was logged.
  - The front tab's panel showed „Birt á vef“ 3.8–9.1 s after its click.

### 4.4 Database (P3)

| `worker_claim_entry_checks` | Before (30.6 min) | After, short window (84 min) | After, long window (4.3 days) |
|---|---|---|---|
| Time per call | 71.5 ms | 36.6 ms | 39.5 ms |
| Buffers per call | 5,328 | 2,783 | 3,514 |
| All statements, time per minute | 184 ms | 108 ms (**−41%**) | 89 ms (−51%) |

- **The windows don't match in activity.** The short window holds the measurement publishes, and the long one is mostly idle. So the figure is "about half", not a precise percentage.
- **Most calls pay a first-call cost.** The cached plan pays off only on a reused connection, and PostgREST reopens its connections, so most calls pay about 37 ms. Every statement together now costs about 0.1 s of database time a minute. The 2026-12-04 migration's header says connections "live for days"; the Phase 5 plan §7.3 corrects that.

### 4.5 Genuine editor activity (R12 evidence; R12 closed by decision 79)

- **DLD:** the first 10 genuine editor publishes after the move came on 2026-12-04, 15:34–17:42 UTC, from one DLD editor. Request → live: median 4.8 s, p90 7.4 s, max 11.3 s. All were confirmed live, each delivery with one notification attempt.
- **LABAK:** none yet.

### 4.6 What is not guaranteed, and what the method did not cover

**Not guaranteed:**
- **No upper bound below the live check's 60 s window.** Measured exceptions:
  - a cold first publish, about 6–9 s;
  - a click while the page loads, +3 s;
  - a publish carried by a follow-on build, up to 8.3 s server-side and 9.1 s in the panel;
  - a site that reads the CDN, about a minute;
  - the CDN-first path when the origin misses its 10 s.

**Not covered by the method:**
- **Samples are small:** 3–6 per scenario, plus 15 in the bursts.
- **Phase 5 timed unchanged republishes only.** Media-heavy publishes (the build copies new images one at a time), large tenants and long idle periods were not measured.
- **Phase 5's 6.1 s baseline was derived from edge logs,** while its 4.05 s comes from an in-page timer: two methods.
- **Background-tab timings are unreliable:** in the bursts the panel timer is reliable only in the front tab, because a hidden tab stops reading by design.
- **Two in-page timer results of the demo republishes were lost** (their server-side figures stand).
- **The P4 experiment had three trials per condition.**

## 5. Production as read back on 2026-12-08

- **CMS:**
  - `production` = `4339aa2`. `vefstjorn` and `vefstjorn-demo` are Ready on it, deployment `regions` `["fra1"]`.
  - `main` = `production` plus docs only.
- **Client sites:**
  - DLD `main` `e5f0c8d` and LABAK `main` `e9b2ef1` are Ready, `regions` `["fra1"]`, `x-vercel-id` `fra1::fra1::…`.
  - Both vendor SDK 0.3.0 (the same tarball, sha256 `bdebfb92…`) and read `CMS_DELIVERY_BASE_URL`. LABAK's README documents the Supabase form. DLD's value was not read, but its live checks pass in seconds with `pointer: "origin"`, which only the origin route gives.
  - The rollback tags `pre-sdk-0-3-0-2026-12` and `pre-fra1-2026-12` are on GitHub for both.
- **Runtime log region:** Vercel's runtime log lines for DLD carry `region=dub1`. That appears to be the request's entry region, not the function's: the deployment and `x-vercel-id` both say `fra1`. Vercel's docs do not define the field.
- **Database:**
  - 55 migrations, the same as the repository.
  - The checked `api.worker_*` functions, including `worker_has_unreleased_commits`, `worker_entry_check_candidates` (generic plan) and `worker_claim_entry_checks`, are security invoker with an empty `search_path`, and EXECUTE goes to `service_role` only.
  - No build was running and no committed request was unreleased. Each site's latest delivery is notified and live `ok` (demo 67, DLD 160, LABAK 82).
- **Rollback paths:**
  - CMS: each PR reverts on its own. The two migrations are forward-only, and each file's header says how to restore the previous function bodies.
  - Sites: revert the one commit, or use the tags.
  - Runbook §2 (Site 1, Site 9, 11a) and §8.

**The P3 deployment incident.** On 2026-12-04, #136's `supabase db push` stopped to ask for consent on the hosted database. Its output went through `tail`, which hid the failure, and `production` was advanced at 05:14:04 UTC, 18 s before the migration applied at 05:14:22. It was harmless because #136 has no app code. The deploy log records it as it happened. The runbook (§8, "The two pushes") now says:
- run each command on its own;
- never pipe `db push`;
- treat a consent prompt as a failure;
- push `production` only after `db push` exits 0 and `supabase migration list` shows the new version on both sides.

## 6. Accepted deviations, rejected approaches, limitations

**Deviations Einar accepted (decision 78):**
- R13 allows up to 3 follow-on builds, not the 1 proposed, because a publish can arrive during the follow-on itself.
- R13 adds a small read-only database check, because no existing call tells committed requests apart from the sweep's housekeeping listing.
- Both sit under the 180 s guard, the one-build rule and the sweep's recovery.

**Rejected, and why:**

| Approach | Why |
|---|---|
| Realtime push to the panel | New infrastructure for a gain P1 got without it |
| Paid compute, always-on instances, a bigger database | Cost. A bigger database is R11 item 5, Einar's decision |
| Cron pings or a warm-up GET to keep sites warm (P4) | Measured: about 0.3 s, not repeatable (one of three trials gained nothing), and it only moves the cold cost. Every publish's notification already warms the site |
| `no-store`, or bypassing the CDN on every read | Makes routes dynamic. The origin route gives freshness without it (latency plan §5, B–D) |
| `getClaims` instead of `getUser` | 0.1–0.2 s, for a change to the session boundary |
| Dropping a read-back, or the etag instead of the bundle read-back | Removes verification |
| Merging the worker's pre-build calls | About 0.2 s for four migrated functions |
| Collapsing bursts into fewer releases | Delays every publish. R11 item 3 stays only as a capacity option |

**Known limitations, and behaviour that rests on observation, not on Supabase's documentation:**
- **Undocumented, and the design depends on it:**
  - the origin `object/info` route is uncached;
  - an upsert replaces user metadata;
  - the object and its metadata are written in one transaction;
  - the Smart CDN runs on this Free-plan project, which Supabase documents for Pro.

  Each fails safe: the live check is the proof, and the worker logs the route's `cf-cache-status` (spec §11.2).
- **No CDN fallback:** a page never rendered answers 500 while the Storage origin is down. Pages already rendered keep being served.
- **The in-memory forward-only guard** is per instance.
- **A delivery base URL of any other form** reads the CDN copy while answering `origin`, so its publishes show live not confirmed until a sweep retry (spec §7.3). Never configure one.
- **A follow-on build can, in principle, build an unneeded release** in a millisecond window: harmless.

## 7. Reviews and tests

**Reviews:**
- Every code PR was reviewed at its tier. Boundary work had spec and security reviews, then quality; app logic had one combined review.
- Each carries a `Review: PASS <sha>` on its exact head, and CI was green on every one.
- R13's review passes: spec and security at `85ff239`; one fix round (`3050977`, the guard 120 → 180 s); quality at `3050977`.

**Tests run before R13's PR:**
- the browser suite, 123 of 123;
- the full integration suite;
- pgTAP, 51 files;
- the unit workspace.

**Regression tests in the repository:**
- R13 has an integration test that reproduces the 53 s wait. It fails on the old code and passes without the sweep.
- P3 has pgTAP for final, superseded, reopened and pending checks (119).
- P1 and P2 have unit tests that fail if their safeguards are removed: the hidden tab, the backoff, `allSettled`.

## 8. Review Minors (consolidated backlog; none blocks)

**Open, deferred by Einar (decisions 77.6 and 79.7), for a later quality pass:**
- **#118:**
  - the failed build line logs `tenantId` where the delivered line logs `tenant`;
  - older build tests print log noise;
  - durations use `Date.now()`, not the injected clock.
- **#119:**
  - the integration test builds a URL by string replace;
  - the adapter's metadata forwarding is covered only by integration tests.
- **#120:**
  - the settle is not measured from the first notification for origin sites;
  - a target's budget can be spent on a send that `bounded` swallowed;
  - a failed renotify is only logged;
  - the long-window test can't tell the interval from the settle;
  - each kill window is tested in one order only;
  - docblock wording.
- **#123:**
  - the row check could be a named helper;
  - some `rejects.toThrow()` calls don't match a message;
  - a comment on fixed test tenants.
- **#128:**
  - the same-day tie order assumes a date-only `sortAt`;
  - an undated article is listed last (pre-existing);
  - the guard for a moved article on a shrinking page count has no test;
  - `positionIn` placement;
  - `JOOMLA_SAME_DAY_ORDER` is mirrored from the site and could drift;
  - the `labakNewsPage` lookup.
- **#131:** the `{ poll }` holder could be a plain variable.

**Accepted as they are:**
- #119: `pointerMetadata` lists its fields by hand.
- #123:
  - the handler always answers `origin` (the misconfiguration limitation in §6);
  - memoization is covered by the browser run only.
- #139:
  - there is no log line when a run has no deadline;
  - a follow-on's throw is logged, not alerted (the sweep alerts on persistent failures);
  - sweep step 2 waits for its tenant's follow-ons.

**Fixed in their PRs:**
- #119: the `originEtag` name.
- #123: security A and B.
- #131: a stale comment.
- #134: one Major and five Minors.
- #135: spec, security and quality Minors.
- #136: spec Minors.
- #139: the guard value and the changelog row.
- #118's early probe findings are obsolete: Phase 1b replaced the probe.

**Not recorded in detail:**
- the contents of #136's security Minor ("fails closed") and its quality Minors;
- #139's two quality Minors (test-fixture tidiness, and the order of the deadline and database checks).

## 9. What stays open after closure (as settled by decision 79)

- **R12, acceptance monitoring: closed** for both tenants.
  - DLD on genuine editor activity (§4.5).
  - LABAK on controlled verification only: the Phase 3 republishes and R13's bursts. It has no genuine editor publish yet.
  - No dedicated monitoring follows.
- **R11, the database load of 2026-11-23:**
  - Items 1 and 2a are done.
  - 2b and 4 are deferred, to revisit when production evidence or increased usage justifies them.
  - 5, a database instance upgrade, is not approved; 3 was not pursued.
  - The stale `pending` entry check of 2026-11-23 stays untouched.
- **R14, a build-versus-adopt audit of open-source libraries:** an independent future initiative, not begun.
- **Client-side text:**
  - The DLD site's README §Deployment quotes `vercel.json` without `regions`. It is deferred to the next scheduled site change, with no deploy of its own (DLD workspace `docs/open-items.md`, LB-26).
  - The DLD handbook's publishing-time paragraph carries Einar's wording of 2026-12-08, in the Markdown source only. The PDF must be rebuilt from it before sending, and it is not to be sent yet (LB-25).
- **The SDK has no README or CHANGELOG of its own;** the spec §7.3 and this record describe 0.3.0.
- **The release-108 tail** that the latency plan §9 said to watch was not followed up separately. The later measurements show no such tail.

## 10. Closure checklist

| Item | Status |
|---|---|
| Phase 0, instrumentation (#118) | Done, deployed, in use (log lines read on 2026-12-08) |
| Phase 1a, pointer metadata (#119) | Done, deployed, verified |
| Phase 1b, origin first and bounded resends (#120) | Done, deployed, verified; spec §7.4 matches the code |
| Phase 2, SDK 0.3.0 and the demo (#123) | Done, deployed, verified |
| Phase 3, DLD and LABAK on 0.3.0 | Done, deployed, verified; deployed commits read back |
| LABAK `/frettir` live check (#128) | Done, deployed, verified; releases 57–59 keep their `not_confirmed` records; 59's scheduled recovery intentionally not verified (superseded) |
| Frankfurt for both sites | Done; `regions` and `x-vercel-id` read back |
| Phase 4, CDN poll only where needed (#131) | Done, deployed, verified |
| Phase 5 P1 (#134) | Done, deployed, measured, accepted |
| Phase 5 P2 (#135) | Done, deployed, measured, accepted |
| Phase 5 P3 (#136) | Done, deployed, measured, accepted; R11 2a closed |
| Phase 5 P4 | Measured, not adopted, accepted |
| R13 (#139) | Done, deployed, five bursts verified, accepted; closed |
| Decisions 77, 78 | Recorded; 48, 49.1 and 50.5 cross-referenced |
| Spec, runbooks, onboarding, client records | Reconciled on 2026-12-08 (this record's PR) |
| Deploy guard after the P3 incident | Runbook §8 amended; the incident stays in the deploy log |
| R12 | Closed by decision 79 (DLD: genuine activity; LABAK: controlled verification) |
| Deferred Minors, R11 rest, R14 | In §8, §9 and `OPEN-ISSUES.md` |
