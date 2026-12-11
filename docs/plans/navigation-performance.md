# Navigation performance: investigation and execution plan

**Status: investigation complete; strategy decided by Einar on 2026-12-11 (section 7). The execution plan (section 9) waits for his review. Nothing is implemented, merged or deployed.**

Evidence is labelled as [working.md](../working.md) asks: **Hosted** (measured on production), **Code** (read in the code or in Next.js's bundled documentation, not measured), **Estimate** (derived from measured parts; not measured as a whole).

## 1. Executive assessment

Navigation is slow because **every click is paid for in a chain of small, sequential network round trips, plus one expensive database read**, and nothing is ever reused. No single layer is broken.

1. **One query dominates list pages on real tenants.** Every list page reads the publication proof of the *whole tenant* (`api.publication_status`). On DLD it takes 313 ms in the database at the median (690 ms in one traced click), against 2–11 ms for every other read on the page. It is 50–70 % of a DLD list navigation. Its cost grows with the tenant's publishing history, not with the list shown.
2. **A navigation is 4–7 round trips to Supabase in series,** each costing 40–60 ms although the database answers in 2–5 ms. The rest is distance: the functions run in Frankfurt, the database is in Ireland. Two or three of the hops are the same `getUser` check repeated.
3. **Singletons take three browser round trips instead of one:** the „Opna…“ page, a server action, then the editor. Median 0.97–1.17 s, against 0.43–0.60 s for an ordinary entry.
4. **Images and reference pickers in the editor load one at a time,** each through its own server action of about 450 ms. Next.js sends server actions strictly one after another. An entry with nine images finishes loading 6 s after the click, the DLD home page 7.8 s. **Autosave and opening a singleton wait in the same queue:** a singleton opened right after an image-heavy editor started loading 2.1–4.0 s after the click.
5. **Nothing is reused.** Every page is dynamic, so the router's cache keeps a page for 0 seconds, and a revisit costs what the first visit did. Prefetching happens but is wasted: for each visible row the server resolves the tenant, looks up the slug and reads the whole draft, only to produce a page title that is thrown away.

**Ruled out as causes:** the browser (rendering takes 10–30 ms after the data arrives), payload size (2–6 KB compressed for a list), JavaScript loading (cached after the first editor), row counts (an empty list is as slow as one with 42 rows), and the database's capacity for everything but the status view.

**The potential.** With the changes decided in section 7, list and entry navigations should land at **about 250–350 ms at the median** on every tenant, singletons at the same as entries, and an editor's images within a second of the click. That is an estimate from the measured parts.

**A caveat on the report that started this.** The database moved from Nano to Micro at 07:04 UTC on the day of these measurements. Over the 24 hours that include Nano, the tenant-wide status read took 293 ms at the median and 884 ms at the 90th percentile, across all tenants. What Einar saw before today was slower than what is measured here; lists on DLD would have been at or above a second.

## 2. Current navigation architecture

**Hosted** for the call sequences (read from Supabase's request log for traced clicks); **Code** for why.

All of this runs per navigation. Shared layouts are *not* rendered again on a client-side navigation, so their two `getUser` calls run on a full page load only.

**Every request** (page, prefetch, server action): browser → Vercel's Dublin edge → the proxy ([proxy.ts](../../apps/cms/src/lib/supabase/proxy.ts)) calls Auth `getUser` → the function in Frankfurt.

| Pathway | In the function, in order (‖ = in parallel) | Round trips in series |
|---|---|---|
| **List** | `my_tenants` → `entry_list` ‖ `publication_status` (whole tenant, exact count) ‖ `entry_list` (abandoned, whole tenant, exact count) ‖ `tenant_sites` | proxy + 2 |
| **Entry** | `my_tenants` → `getUser` ‖ slug lookup in `entry_list` → `entry_detail_by_id` → `revision_list` (then `getUser` again) ‖ `publication_status` (one entry) | proxy + 4 or 5 |
| **Singleton** | Page: `my_tenants`, renders „Opna…“. Then a server action: proxy `getUser` → `getUser` → `my_tenants` → `create_singleton_entry`. Then the entry pathway | 3 browser round trips; 11–12 Supabase calls in series |
| **Each image in an editor** | Server action: proxy `getUser` → `getUser` → `asset_list` → `my_tenants` → Storage `sign` | proxy + 4, and one image at a time |
| **Each prefetched row** | proxy `getUser` → `my_tenants` → slug lookup → `entry_detail_by_id` (for the title) | proxy + 3, result discarded |
| **Overview** | `my_tenants` → 7 reads in parallel plus two counts per list type → up to 3 more | proxy + 3 |

After the editor mounts, the browser itself reads `publication_status` and `entry_detail` straight from Supabase (the publish panel).

**Why revisits gain nothing (Code).** The root layout sets `dynamic = 'force-dynamic'` because each response carries its own CSP nonce. Next.js keeps a dynamic page in the client cache for 0 seconds (`staleTimes.dynamic`, default since v15), and prefetches nothing useful of a dynamic route that has no loading boundary. Back and forward are the exception: they restore the page from memory in 10–28 ms, with no request (Hosted, n = 6), showing what was there before.

**Why there is no loading boundary (Code).** [LinkPending.tsx](../../apps/cms/src/ui/LinkPending.tsx): a route-level `loading.tsx` starts the stream before the page knows whether the entry exists, so a missing entry would answer 200. That reasoning is correct and stays. Next.js's own documentation gives the way to have both: run the checks that decide the status *before* the first flush, and stream only what comes after.

## 3. Production baseline

**Hosted.** `https://vefstjorn.is` at `a43abef`, 2026-12-11 between 09:45 and 10:15 UTC, a quiet Friday morning. From Einar's Mac in Iceland, in the Claude app's browser pane (Chromium 156, tab visible), signed in as the agents' account. Vercel edge `dub1`, function `fra1` (`x-vercel-id: dub1::fra1::…`), Supabase `eu-west-1` on Micro. Warm throughout; no cold start was identified.

**Method.** A script in the page clicks the real link and records, from `performance.now()`: T0 the click; T1 the first DOM change; T3 the first DOM state where the address is the destination's and its content is present (the table, or a form input); T4 the end of the last request the page started. Navigations ran in cycles with 2.5–3 s between them. T2 and T3 coincide everywhere but on singletons, because the new page replaces the old in one step.

**T1 is 0–2 ms everywhere:** the glider and the spinner answer at once. The delay is all T1→T3.

| Pathway | Tenant | n | T0–T3 median | Range | T4 |
|---|---|---|---|---|---|
| List (sidebar, and back from an entry) | demo | 30 | **387 ms** | 331–1065; p90 499 | — |
| List | DLD | 16 | **616 ms** | 540–1059; p90 743 | — |
| List | LABAK | 8 | **532 ms** | 447–1334 | — |
| Back to list from an entry | DLD | 5 | **665 ms** | 642–703 | — |
| Overview | DLD | 4 | **778 ms** | 744–839 | — |
| Entry | demo | 8 | **528 ms** | 435–589 | 1.1 s |
| Entry | DLD | 11 | **544 ms** | 381–1581 | 1.2–6.1 s (2–9 images) |
| Singleton | demo | 8 | **1170 ms** („Opna…“ at 190–360) | 891–1427 | — |
| Singleton, home page | DLD | 6 | **967 ms** („Opna…“ at 200–390) | 867–1285 | 3.2–7.8 s (5–12 images) |
| Singleton opened right after an image-heavy editor | DLD | 3 | editor requested **2.1–4.0 s** after the click | — | — |
| Browser back / forward | LABAK | 6 | **20 ms** | 10–28 | no request |
| Full page load of the overview | DLD | 1 | DOM ready at 1.0 s | — | — |

Repeat visits are in these numbers: each cycle revisits the same pages, and the tenth visit costs what the first did.

**The floor.** A request that does nothing but pass the proxy and return an empty prefetch answers in 135–250 ms from this machine. No navigation can beat that without changing the proxy or the regions.

**Per call, from Supabase's request log** (server-side calls by the CMS since the move to Micro; "database" is the time inside Supabase, "origin" is what the caller's edge location waited):

| Read | n | Database, median | Origin, median | Origin, p90 |
|---|---|---|---|---|
| Auth `getUser`, from the proxy (Dublin) | 608 | 3 ms | 20 ms | 69 ms |
| Auth `getUser`, from the function (Frankfurt), 24 h | 1247 | 3 ms | 47 ms | 101 ms |
| `my_tenants` | 303 | 2 ms | 43 ms | 94 ms |
| `entry_list`, a list's rows, DLD | 78 | 4 ms | 82 ms | 123 ms |
| `entry_detail_by_id` | 101 | 3 ms | 41 ms | 95 ms |
| `publication_status`, one entry | 24 | 28 ms | 71 ms | 118 ms |
| **`publication_status`, whole tenant, demo** | 43 | **50 ms** | 93 ms | 150 ms |
| **`publication_status`, whole tenant, DLD** | 13 | **313 ms** | **375 ms** | 428 ms |
| `publication_status`, whole tenant, LABAK | 1 | 174 ms | 229 ms | — |

Over the previous 24 hours, Nano included, the tenant-wide status read had a median of 293 ms and a p90 of 884 ms in the database across all tenants (n = 229), with a worst case of 11 s on the day of the incident recorded under R11 in [status.md](../status.md).

## 4. Root causes and their share

### 4.1 The tenant-wide status read (lists and the overview)

**Hosted.** One traced click on DLD's „Verk“ list, 1059 ms in all:

| Since the click | Call | Origin time |
|---|---|---|
| 69 ms | proxy `getUser` (Dublin) | 14 ms |
| 158 ms | `my_tenants` | 40 ms |
| 231 ms | `entry_list` (the rows) | 44 ms |
| 233 ms | **`publication_status` (whole tenant)** | **731 ms** |
| 235 ms | `tenant_sites` | 103 ms |
| 252 ms | `entry_list` (abandoned) | 105 ms |

The rows were ready 275 ms after the click. The page waited another 690 ms for the status of all 97 of the tenant's entries, to decide whether each listed row may say „Birt“.

**Where the time goes inside the view (Hosted,** timed on production for DLD's 97 rows): the basic columns take 4 ms; the per-site delivery counts (`site_count` … `live_retrying`) take 169 ms; the check columns (`nothing_checked`, `sites_check_pending`, `sites_check_unconfirmed`) take 97 ms; planning takes about 17–30 ms per request. That is about 2.7 ms per entry, for a tenant with 310 publish requests and 257 releases. It will keep growing as editors publish. This is the same read R11 names.

**Share:** 375 of 616 ms on a DLD list at the median (about 60 %); about 95 of 387 ms on demo (25 %).

### 4.2 Serial round trips, and the distance each one covers

**Hosted.** A traced click on a DLD entry, 646 ms: proxy `getUser` at 60 ms → `my_tenants` at 167 ms (87 ms) → `getUser` (46 ms) ‖ slug lookup (61 ms) → `entry_detail_by_id` at 375 ms (40 ms) → `revision_list` (37 ms) ‖ `publication_status` for the entry (141 ms, of which 103 in the database).

- Each hop from Frankfurt costs about 40–60 ms while the database works for 2–5 ms. The same Auth call costs 20 ms from Dublin and 47 ms from Frankfurt, so **about 25–30 ms of each hop is the Frankfurt–Ireland distance**: 100–200 ms per navigation (Estimate).
- **`getUser` runs three times for one entry page** (proxy, page, revision history), and twice for every server action. Each is a network call to Auth that answers the same thing. The project's tokens are ES256, valid for an hour, so they could be verified locally (section 6, option C2).
- The tenant is resolved first and alone on every page, although it is a 2 ms read that everything else waits for.
- The status of a single entry takes 28–103 ms in the database: the same view, costly even for one row.

**Share:** about 250–350 ms of an entry navigation, and about 100–150 ms of a list.

### 4.3 The singleton detour

**Hosted.** Page with „Opna…“ (190–390 ms) → server action (310–345 ms) → the editor's page (370–530 ms). **Code:** the detour exists so that rendering or prefetching a page never creates an entry ([OpenSingleton.tsx](../../apps/cms/src/editor/OpenSingleton.tsx)). That requirement is sound, but it only concerns the *first* open. Every later open pays for it too.

**Share:** about 500–650 ms of every singleton open, more than half.

### 4.4 Reads sent as server actions, one at a time

**Hosted** for the timings; **Code** for the cause: Next.js's bundled guide says it "dispatches Server Actions one at a time per client", and that reads which should run in parallel belong in a server component or a route handler.

- Each image field ([ImageField.tsx](../../apps/cms/src/editor/form/fields/ImageField.tsx)), each image in rich text and each reference field calls a server action when it mounts. Each takes 310–940 ms (median about 450) and makes five Supabase calls in series.
- They queue. DLD's home page sent twelve; the last finished 7.8 s after the click.
- **Mutations wait behind them.** Autosave, publish and `openSingletonAction` are server actions in the same queue. Opening „Þjónusta“ straight after „Forsíða“ sent the request for its editor 2.1–4.0 s after the click (n = 3). An edit typed in the first seconds of an image-heavy page saves only when the images are through (Code; not measured).

This is the largest single contributor to how slow the editor *feels* on DLD, and the likeliest source of the worst cases.

### 4.5 No reuse, and prefetching that costs without paying

**Hosted.** After a list rendered, the log shows 5–9 prefetches, each running `getUser`, `my_tenants`, a slug lookup and `entry_detail_by_id`: the page's `generateMetadata` reads the whole draft to produce a title. The click that follows reads all of it again. This is load on the function and the database, shared by every client, for no gain.

**Code.** With every page dynamic and no loading boundary, the router has nothing it may reuse, by design of the framework's defaults.

### 4.6 Smaller, and unverified

- **Outliers.** 1065 ms (demo list), 1334 ms (LABAK list), 1581 ms (DLD entry, first byte after 1066 ms). One traced outlier was the status read at 690 ms. Whether the others were the database, a new function instance or the network is **not established**.
- **The media library** was not measured in the browser. The log shows `asset_usage` at a median of 1.4 s and `asset_summary` at 192 ms over 24 hours with multi-second tails (n = 21 and 30, Nano included). It needs its own baseline.

## 5. Architectural assessment

**Necessary, and to keep:**

- RLS and the membership check on every read. That is the security boundary (architecture §4.5), and it costs 2–5 ms. **Nothing proposed here caches a membership, a tenant or content across requests or users.**
- A missing entry answering 404, and success never shown before its proof (§7.4).
- Rendering never creating an entry.
- Autosave's order and the unsaved-work guarantees.

**Redundant:**

- The second and third `getUser` of a request. The proxy has verified the same token, and the database verifies it again on every read. `getUser` protects no data: PostgREST accepts a signed, unexpired token whatever Auth would say about its session.
- The whole singleton detour for an entry that exists.
- Prefetching entry pages.
- Reading the whole tenant's status to label one list.

**Dependencies that needn't block:**

- The list's rows wait for the status of rows that aren't listed.
- An entry's form waits for its history and its publication status, which the panel reads again in the browser anyway.
- Every read waits for the tenant lookup.
- Mutations wait for image previews.

**Limits of the present model.** A server-rendered, fully dynamic page per click has a floor of one browser round trip plus the proxy plus at least one database hop: about 200–250 ms here. Below that needs either data already in the browser, or a shell shown before the data. The present model can reach that floor; it is far above it today for reasons that are implementation choices, not invariants.

## 6. Options

Savings are **Estimates** from the measured parts unless marked.

### A. Within the application (no boundary change)

| | Change | Saves | Risk and cost |
|---|---|---|---|
| A1 | **Singleton: read the existing entry while rendering** (a plain select under RLS) and render its editor, or redirect to it. Keep the action only for the first open, when there is nothing to read | 500–650 ms per singleton open; „Opna…“ disappears except on first open | Low. Rendering still creates nothing |
| A2 | **Image previews and reference options off the action queue:** sign the thumbnails the draft refers to while rendering the entry, or fetch them in one batched request through a route handler | Images within about 0.3–0.5 s of the editor instead of 2–8 s; autosave and singleton opens no longer queue behind them | Medium. Touches Storage signing (signed URLs live 600 s; a re-sign path must stay). A security look |
| A3 | **No prefetch for entry rows** (`prefetch={false}`, or prefetch on hover) | Nothing per click; removes 4 calls per visible row from the function and the database | Low |
| A4 | **Entry page: one `getUser` per request,** passed down; history and status no longer block the form (stream them, or leave status to the panel's own read) | 100–200 ms per entry | Low to medium. An initial status of "not known yet" must never read as success |
| A5 | **List: ask for the proof of the listed rows only,** and drop the exact counts where the row limit already bounds the read | Part of 4.1, until B1 | Low. The "capped means failed" rule must stay true |

### B. In the database (migration, additive; independent security review)

| | Change | Saves | Risk and cost |
|---|---|---|---|
| B1 | **A cheaper status read for lists** (R11): a view or function that returns only what the list's pill needs, with the per-site and check aggregates computed once per release or site instead of once per entry | 250–650 ms per DLD list, and the growth with history | Medium-high. This is the most delicate status logic in the platform: what reviews have caught here is "a status that reassured an editor falsely". Needs equivalence tests against `api.publication_status` on real shapes of data |
| B2 | **One call per page:** an `api` function returning the tenant, the rows and their proof together | One or two hops (50–110 ms) per navigation | Medium. A wider API surface to guarantee; only worth it after B1 |

### C. Platform decisions (Einar's)

| | Change | Saves | Risk and cost |
|---|---|---|---|
| C1 | **Run the CMS's functions in Dublin (`dub1`),** beside the database | 25–30 ms per hop: 100–200 ms per navigation, and one edge-to-function hop for visitors from Iceland. The worker's own database calls gain the same | The worker's calls to client sites in `fra1` (decision 77.5) get about 25 ms slower each; publishing latency must be measured again. A production setting; measure on a preview deployment first |
| C2 | **Verify the session locally** (`getClaims`, ES256 through the project's public keys) in the proxy and the pages, in place of `getUser` | One hop per request, two or three per entry and per action: 50–150 ms | **Security boundary** (sign-in, sessions, the proxy). A signed-out or password-changed session would pass the *page* check until its token expires (at most an hour), as it already passes the database's. Membership revocation is untouched: RLS reads it per request. Needs Einar's decision and a security review |
| C3 | **Stream what is slow, keep the status code:** decide tenant, type and entry before the first flush, then stream status pills, history and panel state in `<Suspense>` | First content at about 250–300 ms on every page whatever the slow read costs | Medium. Visible: pills arrive after rows. Einar sees it running first (editor-craft). The 404 must be proven by test |

### D. A different execution model

| | Change | Gives | Risk and cost |
|---|---|---|---|
| D1 | **Keep visited pages in the router's cache** (`staleTimes.dynamic`, experimental) with explicit invalidation after every save, publish, move and trash | Revisits in about 20 ms | High. A list could show a status from before a publish, and other editors' changes arrive late: directly against "accurate publication status" and freshness. Experimental API |
| D2 | **A client-side data layer** (lists and entries read in the browser, cached and revalidated) | Instant revisits with background refresh | Very high. A second way of loading everything, new failure modes for unsaved work, and the 404 semantics have to be rebuilt |

## 7. Strategy, as decided

**Remove the waste before changing the model.** The measured delay is almost entirely work that needn't happen (4.3, 4.4, 4.5), work done in the wrong order (4.2), and one read that is too expensive (4.1). Fixing those reaches the floor of the present architecture without giving up a guarantee.

**Einar's decisions (in chat, 2026-12-11), verbatim:**

> 1. Approve the proposed implementation strategy covering roadmap steps 0–4 (A1–A5 and B1), subject to the existing testing, review and operational safeguards.
> 2. Incorporate R11's publication-status read optimisation into this initiative. Preserve the existing publication guarantees and require comprehensive equivalence testing against the current status logic.
> 3. Retain the Dublin region experiment as a subsequent investigation, after measuring the results of the application and database optimisations. Evaluate its impact on both editorial navigation and publishing performance before recommending a production change.
> 4. Defer C2, local session verification. I approve eliminating redundant authentication checks where existing security semantics are preserved, but I am not authorising a change to session invalidation behaviour at this stage.
> 5. C3, progressive rendering of publication statuses and secondary editor information, is an acceptable option if justified by subsequent measurements. First optimise the underlying operations. Any progressive rendering must preserve correct HTTP semantics, avoid misleading statuses and follow the existing visual acceptance process.
> 6. Disable entry-row prefetching initially, rather than introducing hover-based prefetching.
> 7. Defer B2, D1 and D2. Reconsider them only if the initial improvements reveal a demonstrated need.

Also his: the media library's baseline and the unexplained outliers belong to the initiative; the targets are to be made measurable, with defined image workloads and scalability thresholds for the status read; nothing is merged or deployed to production without approval; the plan is presented before implementation begins.

**What this means for scope.**

| | |
|---|---|
| **In scope now** | A1, A2, A3, A4, A5, B1 (which closes R11's first item), the measuring tools, the media library's baseline, the outliers |
| **After these are measured** | C1 as an experiment on a preview deployment, measured for navigation and for publishing; C3 where a slow read remains |
| **Deferred** | C2, B2, D1, D2 |
| **How decision 4 is read** | Every `getUser` that remains is the same call to Auth as today. Only repeats *within one request, on the same token* are removed: the result is passed down instead of asked for again. The proxy's check stays, each page's and each action's own check stays, and no check is replaced by reading the token locally. The limit on `getUser` per request is therefore the proxy's one plus one in the function |

## 8. Targets

**How every figure is taken.** T0–T3 as in section 3, from the same machine and browser pane, on production, with the script of package P0. At least 20 samples per pathway and tenant, 2.5 s apart, reported as median and p90, with the hour, the database's compute size and the deployed commit. Two conditions, reported separately: **warm** (cycling), and **after idle** (the first click after 60 s without a request, 10 samples). A target is met when the warm median and p90 both meet it on `demo` and on DLD (read-only).

**Workloads.** Made on `demo` in P0, with made-up content, never published, and kept for the life of the initiative:

| Name | What |
|---|---|
| `perf-plain` | An event with text fields only |
| `perf-images-12` | An event with a main image, 12 gallery images, 2 images in rich text and 2 reference fields: 15 previews and 2 option lists, about DLD's home page |
| `perf-list` | The existing event list (42 entries) |
| Real check, read-only | DLD: „Verk“, one entry of it, „Forsíða“ (12 previews today) |

**Navigation (warm).**

| Pathway | Today, median | Target after P1–P4 |
|---|---|---|
| List, any tenant | 387–616 ms | **median ≤ 350 ms, p90 ≤ 550 ms** |
| Entry (`perf-plain`, and DLD's) | 528–544 ms | **median ≤ 400 ms, p90 ≤ 600 ms** |
| Singleton that exists | 967–1170 ms | **within 50 ms of an entry on the same tenant;** no „Opna…“ |
| Previews of `perf-images-12` and of DLD's „Forsíða“ (T4) | 3.2–7.8 s | **all shown ≤ 1.0 s after the click at the median, ≤ 1.5 s at p90** |
| Previews, scaling | about 450 ms per image | **T4 for 15 images within 300 ms of T4 for 1** |
| First save after opening `perf-images-12` | behind the previews (Code) | **the save request leaves within 100 ms of autosave's own delay, previews loading or not** |
| Singleton opened straight after `perf-images-12` | 2.1–4.0 s before its request | **as any singleton** |

The after-idle figures get no target until P5 has explained them; they are recorded at every checkpoint.

**The status read (B1).** Measured in the database, as section 4.1 was:

| Measure | Today | Target |
|---|---|---|
| Hosted: the list's status read for DLD, database time, median over a day's request log | 313 ms | **≤ 40 ms** |
| Hosted: the same at p90 | 371 ms (Micro, n = 13) | **≤ 100 ms** |
| Local fixture, 100 entries, 3 requests each, 2 sites | to be recorded in P0 | **≤ one fifth of the present view on the same fixture** |
| Local, growth with entries: 100 → 500 → 1000 (the row cap) | — | **no worse than linear; 1000 entries under 500 ms** on the local stack, a sixth of the 3 s statement limit |
| Local, growth with history: the same 100 entries with 3, 10 and 30 requests and releases each | grows with history | **the 30-request fixture within 1.5 × the 3-request one** |
| One entry's status (the panel's read) | 28 ms median, 103 ms seen | not worse; reported |

**Budgets held by test** (P0's spec, on the local stack):

| Budget | Today | After |
|---|---|---|
| Supabase calls in series in the function, list | 2 | ≤ 2 |
| The same, entry by id / by slug | 4–5 | ≤ 3 / ≤ 4 |
| `getUser` per request in the function (the proxy's is separate) | 1–2 | ≤ 1 |
| Requests started by a list view that the editor didn't ask for | 5–9 prefetches | 0 |
| Browser round trips to open an existing singleton | 3 | 1 |
| Server actions sent by mounting an editor | one per image and reference field | 0 |

## 9. Execution plan

### 9.1 How the work runs

- **Branches and reviews.** One branch and pull request per package, from this worktree's `nav-performance` line. Reviews by risk ([working.md](../working.md)): P1 and P4 at the security boundary, the rest an independent look. `Review: PASS <sha>`, CI green, up to date with `main`.
- **Merging and deploying.** A reviewed package merges to `main`, which deploys nothing. **Production changes at three checkpoints, each on Einar's approval** (9.4). If he would rather approve each merge to `main` as well, the packages wait on their branches.
- **P1, P2 and P3 run one after another,** not side by side: P2 and P3 both change the type page. So no integration branch is needed. P5 only reads and can run beside any of them.
- **What Einar sees first.** P1 changes how previews arrive, and P2 removes „Opna…“ for an existing singleton: both are shown to him running, at normal speed, before their pull requests open, and each gets a line in the editor changelog. **No new copy is expected;** if a package needs a string, it goes in that package's batch for approval.
- **The local stack.** Slot 1, from this worktree, for the whole initiative. The R18 session holds slot 2 and its `recovery` worktree; neither is touched. Checked on 2026-12-11: slot 2's containers are up, slot 1 is free.
- **Shared records.** `status.md` gets one line under "In progress" when this plan is approved, and R11's row is rewritten when P4 is live; nothing else in it is touched while R18 edits it. The decisions above are entered in `decisions.md` by pull request in P0. A migration's number is checked against `main` and against R18's branch before P4's pull request opens.
- **Client tenants.** Measurements there only read. The workloads live on `demo`.

### 9.2 Packages

| | Package | Depends on | Review |
|---|---|---|---|
| **P0** | Measurement, budgets, workloads, records | — | An independent look |
| **P1** | Editor reads off the action queue (A2) | P0 | **Security,** and specification |
| **P2** | Singletons without the detour (A1); no prefetch of entry rows (A3) | P0 | An independent look; Einar sees it |
| **P3** | The entry's and the list's waterfalls (A4, A5) | P2 | An independent look |
| **P4** | The status read (B1, R11) | P0; code switch after P3 | **Security,** specification, quality |
| **P5** | The media library's baseline; the outliers | P0 | Its findings are reviewed with the plan they change |
| **P6** | Acceptance, the records, and what comes next | all | — |

**P0. Measurement, budgets, workloads, records.**

- `tools/perf/`: the page script of the appendix as a file, with a short README: how to run it in the signed-in pane, the pathways, the two conditions, and the log queries of section 3. It writes one JSON result per run.
- A browser spec, `apps/cms/e2e/navigation-budget.spec.ts`: the local CMS talks to Supabase through a small counting relay the spec starts (its address in place of the stack's), so the calls of one navigation are counted and ordered **without changing application code**. It asserts today's numbers first, as a baseline that later packages tighten.
- The local fixtures for the status read's thresholds (a seed script under `supabase/tests/` or `tools/perf/`), and today's timings on them recorded here.
- The three workloads on `demo`.
- `decisions.md`: the decisions of section 7 as a new entry, by pull request. `status.md`: the initiative's line.
- **Done when:** the script reproduces section 3 within its ranges; the spec passes at today's numbers; the fixtures' timings are in this document.

**P1. Editor reads off the action queue (A2).**

- A route handler beside the existing `assets/[assetId]/original/route.ts`, under `/t/[tenant]/`, so the proxy covers it as it covers pages: `GET` with up to 50 asset ids, answered with each one's signed thumbnail address, default alt text and focal point. One `getUser`, one `asset_list` read for all ids under RLS, the tenant from `currentTenant` and required active, and the addresses signed together. Authorization is exactly today's per asset: the editor's own session, never the secret key; an asset of another tenant is simply absent.
- A file with no thumbnail yet still gets one made (`ensureThumbnail`), as today, but outside the batch's fast path so one old file can't hold the rest.
- In the browser, one loader per editor page collects the ids that image fields and rich-text images ask for in the same moment and sends one request; a re-sign after an address expires (600 s) goes through the same loader. Reference fields get their options the same way, from a second `GET` handler, or from the page's render where the type's fields are already known.
- The server actions `assetPreviewAction` and `referenceOptionsAction` stay until nothing calls them, then go in the same change.
- **Tests.** Unit tests for the handlers: no session, another tenant's asset, a suspended tenant, an id that isn't one, more than 50. Browser specs: `thumbnails`, `rich-text-images`, `reference`, `library-picker` unchanged; a new one types into `perf-images-12`'s local twin while previews load and sees the save leave. The budget spec: 0 actions on mount.
- **Risk.** Signed addresses to private media are handed out by a new endpoint: hence the security review. A `GET` carries ids in its address; they are not secrets, and the response is `private, no-store`.
- **Done when:** the T4 and first-save targets of section 8 hold on the local stack, and Einar has seen it.

**P2. Singletons without the detour (A1); no prefetch of entry rows (A3).**

- The type page of a singleton reads the type's one live entry under RLS (`entry_list`, by tenant and type). **When it exists, the page renders that entry's editor itself,** with the form the entry page uses, moved into a shared server component; the entry's own address keeps working. When it doesn't, the page renders `OpenSingleton` as today, and only then does the action run. Rendering and prefetching still create nothing.
- If rendering in place proves to disturb the address-dependent parts (titles, crumbs, the return mark, the trashed and outdated views), the fallback is a redirect to the entry's address from the render, which costs one more round trip than the target allows; the package says which it took and why.
- `prefetch={false}` on the links to entries: list rows, the ordered table, and the overview's recent entries and pages.
- **Tests.** `104_singletons` and the page's unit tests: a prefetch or render of a singleton page with no entry inserts nothing; the first open creates one; two first opens agree. Browser: `titles-and-urls`, `shared-page`, `editing` unchanged. Budget spec: 1 round trip; 0 unasked requests.
- **Done when:** the singleton target holds locally, and Einar has seen it.

**P3. The entry's and the list's waterfalls (A4, A5).**

- **Entry.** `getUser` once per request, its result passed to the history loader. The tenant lookup, `getUser` and, for an address that carries the id, the entry's detail start together instead of in turn. History and the panel's first status start as soon as the id is known and no longer wait for each other's neighbours. Whether the form should stop waiting for them altogether is C3's question and is not done here.
- **List.** With P4 in place the status read is cheap; what remains is the read of abandoned entries with its exact count, and the site's address. Each is kept, merged into P4's read, or dropped only if the page's meaning is provably the same: a failed or capped read still closes the status, never opens it.
- **Tests.** The pages' unit tests for 404s (tenant, type, entry), the suspended tenant, the trashed and outdated views. `unchanged-status` and `publish` specs unchanged. Budget spec tightened to section 8's numbers.
- **Done when:** the budgets hold.

**P4. The status read (B1, R11).**

- **A new view beside the old one,** in one additive migration: the same columns and the same meaning as `api.publication_status`, restructured so that what belongs to a tenant or a site is computed once and not once per entry. Section 4.1 found the time in the per-site part: for every entry and every site it looks up that site's first delivery again, and re-reads the deliveries. `security_invoker`, `SELECT` for `authenticated` only, a catalog test for its grant, no change to any table, policy or existing object.
- **Equivalence is the acceptance, in three layers.**
  1. **The existing suites.** Every assertion in the ten database test files that read `api.publication_status` runs against both views.
  2. **A generated comparison.** A fixture builder makes tenants across the states of architecture §7.4 and their combinations: publish, unpublish, superseded and cancelled requests, omitted and fallback entries, several sites, a site added later (before-site checks in each state), deliveries pending, failed, retrying and exhausted, withdrawals within and past the hour, releases inside and outside the worker's run. The test asserts that the two views return identical rows, by `except` in both directions, as a member and as a non-member.
  3. **Production, read-only.** After the migration is pushed and before any code reads the new view, both are compared for every tenant as its editor would read them, and again on each of three days. One differing row stops the switch.
- **Then the switch,** in a second change: the list, the overview and the panel's server read move to the new view. The old view stays, unused, until a later release drops nothing that deployed code reads.
- **Rehearsal.** The migration is rehearsed as an upgrade of a slot-1 database holding rows, by [operations.md](../operations.md), section 8. That section's text has not been run as written (R17); what the run corrects is reported, not silently fixed.
- **Risk.** The highest in the initiative: a status that reassures an editor falsely is what reviews here have caught before. The design keeps one definition of each state; if the restructured view can't be shown identical, the package stops and reports instead of narrowing what is compared.
- **Done when:** all three layers pass, and section 8's thresholds hold.

**P5. The media library's baseline; the outliers.** Investigation, no code.

- **Library.** The script's pathways extended to the library, a file's page, the picker opening in an editor, and the trash, on `demo` and read-only on DLD; the calls of each from the request log; and where `asset_usage` and `asset_summary` spend their time, as section 4.1 did. The result is a short section here and, if it calls for work, a proposal: nothing is built without Einar's word.
- **Outliers.** (1) After-idle clicks at 5, 30, 120 and 600 s, 10 each, to see whether the first click pays for a new function instance or a new connection. (2) Vercel's function durations and start types for the slow requests, read from its observability. (3) Fifty list clicks an hour across a working day, to see whether the tail follows the database's load. (4) The traced status read of 690 ms against the database's CPU at that minute. Each outcome is "explained, with evidence" or "not explained".
- **Done when:** both are written up here.

**P6. Acceptance, the records, and what comes next.**

- Section 3 repeated in full after each checkpoint, by section 8's method.
- `status.md`, `history.md` (the editor changelog and the verification), the architecture where a described flow changed (§10.1's singleton, §4.6 if a function leaves), R11's row.
- A proposal for the Dublin experiment (C1) with its two measurements, and a recommendation on C3, both from the figures then in hand.
- This plan is deleted when its outcome is in those documents.

### 9.3 Order

```
P0 ──► P1 ──► P2 ──► P3 ──────────────┐
 │                                     ├──► P6
 ├──► P4: view + tests ──► pushed ──► compared on production ──► switch (after P3)
 └──► P5 (reads only, alongside)
```

### 9.4 Checkpoints, and what Einar approves

| | What goes to production | Before it | Accepted when |
|---|---|---|---|
| **K1** | P1–P3 (application only) | Reviews passed, CI green, the full browser suite on slot 1, Einar has seen P1 and P2 | Section 8's navigation targets, except what waits for P4, hold on `demo` and DLD; nothing in the editor reads differently; a day without new errors in Vercel's and Supabase's logs |
| **K2** | P4's migration: the new view, read by nothing | Security review passed, the upgrade rehearsal, layers 1 and 2 | Layer 3: identical rows for every tenant on three days. The applied migrations equal `supabase/migrations/` |
| **K3** | P4's switch | K2 accepted | Section 8's status thresholds and the list target hold; the publish, unpublish and before-site states of one test entry on `demo` read as before in the list, the overview and the panel |

Each deployment follows [operations.md](../operations.md), section 8, with its way back: K1 and K3 roll back by moving `production` to the previous commit; K2 leaves an unused view, which harms nothing if K3 never comes.

**A package stops and comes back to Einar** when it would change what a Guarantee says, needs a decision outside section 7, misses its estimate by more than a third, or finds the two status views differing.

## 10. Open

**For Einar, with this plan:**

1. **Merging.** Is it right that reviewed packages merge to `main` as they pass, and that his approval is asked at K1, K2 and K3?
2. **The reading of decision 4** in section 7: `getUser` at most once in the function per request, the proxy's check and every page's and action's own check kept as they are.
3. **P2's shape:** an existing singleton's editor at the type's address (`/t/<tenant>/<type>`), with the entry's own address still working.

**Not established** (P5 takes the first three):

- **Cold starts and the slow tail.** Three outliers of 1.1–1.6 s are unexplained.
- **A busy day on Micro.** All of section 3 is one quiet morning, hours after the upgrade.
- **The media library.** Not measured in the browser.
- **Other editors' conditions:** their networks, Safari and Firefox. Only this machine was measured.
- **Where the proxy runs.** Dublin is inferred from where its Auth calls enter Supabase's network; not read from Vercel.
- **The request log's completeness.** One expected `getUser` was missing from a traced entry.
- **Every saving in section 6 and target in section 8** is an estimate until the change is measured.
- **Whether the status view can be restructured to identical results at the target cost.** Section 4.1 says where the time goes; the rewrite itself is untried.
- **No local experiment has been run yet.** Slot 1 was free and not started during the investigation.

## Appendix: how to repeat the measurements

- **Browser.** In a signed-in tab on `vefstjorn.is`: find the link by its `href`, start a `MutationObserver` on the document, call `click()`, and take T3 at the first mutation where `location.pathname` is the destination's and its content selector matches. Read request timings from `performance.getEntriesByType('resource')`. Clear the buffer (`performance.clearResourceTimings()`) every few cycles: it holds 250 entries.
- **Per-call timings.** Supabase's unified log, `source = 'edge_logs'`: `response.origin_time`, `response.headers.x_envoy_upstream_service_time`, `request.cf.colo`, `request.path`, `request.search`, filtered by the token's subject. Ordered by timestamp, it gives the server-side sequence of one click.
- **Inside the status view.** As `authenticated` with the agents' user id in `request.jwt.claims`, in a read-only transaction that is rolled back: time groups of columns of `api.publication_status` with `clock_timestamp()` between materialized CTEs.
- **Regions.** `x-vercel-id` on any page response; the Supabase project's region from its settings.
