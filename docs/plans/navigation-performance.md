# Navigation performance: investigation and execution plan

**Status: closed on 2026-12-11 on Einar's instruction. Live: PR #151 (`29b356d`), #153 (`00db4eb`), #154 (`fde99a9`). The outcome is in `status.md`, `history.md`, the architecture and decision 85.**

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

**How every figure is taken.** T0–T3 as in section 3, from the same machine and browser pane, on production, with the page script of the appendix. At least 20 samples per pathway and tenant, 2.5 s apart, reported as median and p90, with the hour, the database's compute size and the deployed commit. Two conditions, reported separately: **warm** (cycling), and **after idle** (the first click after 60 s without a request, 10 samples). A target is met when the warm median and p90 both meet it on `demo` and on DLD (read-only).

**Workloads.** Made on `demo`, with made-up content, never published, and kept for the life of the initiative:

| Name | What |
|---|---|
| `perf-plain` | An event with text fields only |
| `perf-images-12` | An event with a main image, 12 gallery images, 2 images in rich text and 2 reference fields: 15 previews and 2 option lists, about DLD's home page |
| `perf-list` | The existing event list (42 entries) |
| Real check, read-only | DLD: „Verk“, one entry of it, „Forsíða“ (12 previews today) |

**Navigation (warm).**

| Pathway | Today, median | Target |
|---|---|---|
| List, any tenant | 387–616 ms | **median ≤ 350 ms, p90 ≤ 550 ms** |
| Entry (`perf-plain`, and DLD's) | 528–544 ms | **median ≤ 400 ms, p90 ≤ 600 ms** |
| Singleton that exists | 967–1170 ms | **within 50 ms of an entry on the same tenant;** no „Opna…“ |
| Previews of `perf-images-12` and of DLD's „Forsíða“ (T4) | 3.2–7.8 s | **all shown ≤ 1.0 s after the click at the median, ≤ 1.5 s at p90** |
| Previews, scaling | about 450 ms per image | **T4 for 15 images within 300 ms of T4 for 1** |
| First save after opening `perf-images-12` | behind the previews (Code) | **the save request leaves within 100 ms of autosave's own delay, previews loading or not** |
| Singleton opened straight after `perf-images-12` | 2.1–4.0 s before its request | **as any singleton** |

The after-idle figures get no target until they are explained; they are recorded at the acceptance measurement.

**The status read (B1).** Measured in the database, as section 4.1 was:

| Measure | Today | Target |
|---|---|---|
| Hosted: the list's status read for DLD, database time, median over a day's request log | 313 ms | **≤ 40 ms** |
| Hosted: the same at p90 | 371 ms (Micro, n = 13) | **≤ 100 ms** |
| Growth with history | grew with every delivery, per entry | **one pass over a tenant's deliveries per read,** whatever the number of entries |
| One entry's status (the panel's read) | 28 ms median, 103 ms seen | not worse; reported |

**Budgets,** checked by unit test where a page's calls can be counted, and from the request log on production:

| Budget | Today | After |
|---|---|---|
| Supabase calls in series in the function, list | 2 | ≤ 2 |
| The same, entry by id / by slug | 4–5 | ≤ 3 / ≤ 4 |
| `getUser` per request in the function (the proxy's is separate) | 1–2 | ≤ 1 |
| Requests started by a list view that the editor didn't ask for | 5–9 prefetches | 0 |
| Browser round trips to open an existing singleton | 3 | 1 |
| Server actions sent by mounting an editor | one per image and reference field | 0 |

## 9. Execution

**Streamlined on Einar's word (2026-12-11):** a few workstreams side by side, one integration pull request, reviews by risk, and one coordinated rollout. Reviewed changes merge to `main` by the ordinary rules; production changes on his approval. Decision 4 is read as section 7 says, and an existing singleton's editor renders at its type's address (both confirmed by him).

| Workstream | What | Review |
|---|---|---|
| **Editor reads** | Previews and reference options leave the server-action queue: one batched `GET` under `/t/[tenant]/` for previews, one for options (A2) | Security |
| **Pages** | Existing singletons render in place (A1); no prefetch of entry links (A3); one `getUser` per request in the function and reads started together (A4) | An independent look; Einar sees the singleton |
| **Status read** | `api.publication_status` replaced in place by an identical, cheaper definition (B1, R11): [the migration](../../supabase/migrations/20261211120000_status_first_delivery.sql) | Security |

**The status read, as built.** One expression changed: a site's first delivery is read once per tenant instead of once per entry and site. The view keeps its name, columns and grants, so no reader changes and no second view is needed; A5 falls away with it.

- **Hosted, read-only:** both definitions in one snapshot on production returned identical rows for every tenant (209 rows, 3 tenants), in 351 ms before and 11 ms after.
- **Local:** all 51 existing database test files pass against the new definition; a new one keeps the old definition and compares the two over a generated history (members of two tenants and of one, a single entry, a non-member). The migration was applied as an upgrade without a reset.

**The rollout (Hosted, 2026-12-11).** Both migrations pushed and listed as applied; old and new status definitions compared again on production in one snapshot: 209 rows, 3 tenants, no differing row, the view in 10 ms; `production` moved to `29b356d`, both deployments Ready; the sweep answering each minute and no 4xx or 5xx in Supabase's request log afterwards; a test publish on `demo` reached „Birt á vef“ within 10 s. Way back: `production` to `a43abef`; for the view, a forward migration with the previous definition, which the comparison test holds word for word.

**After the rollout (Hosted).** DLD, read-only, same machine and method as section 3, about ten minutes after the deployment, 4–5 cycles; the first cycle included, so the first clicks on new function instances are in these.

| Pathway | Before, median | After, median | n | Range after | Target (section 8) |
|---|---|---|---|---|---|
| List (sidebar and back) | 616 ms | **371 ms** | 19 | 311–987 | ≤ 350: close, not met |
| Overview | 778 ms | **420 ms** | 4 | 402–1027 | — |
| Singleton | 967 ms | **450 ms** | 12 | 401–537 | as an entry: met; no „Opna…“ |
| Singleton straight after an image-heavy editor | request sent after 2.1–4.0 s | **449 ms** | 4 | 439–457 | met |
| Entry | 544 ms | **560 ms** | 10 | 439–822 | ≤ 400: **not met** |
| All previews shown (T4) | 1.2–7.8 s | **1.18 s** | 14 | 0.84–2.34 s | ≤ 1.0 s: **not met,** by a little |
| Server actions sent by opening an editor | one per image and reference field | **0** | 14 | — | met |
| The tenant-wide status read, in the database | 313 ms | **10 ms** | 1 | — | ≤ 40 ms: met |

**What is left, and why.**

- **Entries didn't get faster.** A published entry's link carries its slug, so the page still goes tenant → slug lookup → entry → history ‖ status, four hops in series from Frankfurt; only an address with an id starts them together. And one entry's status still costs 28–100 ms in the database, most of it planning the view. The next gains here are the region (C1) and looking the slug up with the entry in one call.
- **Previews are one request now, and it takes 0.45–0.75 s:** the proxy's `getUser`, the route's `getUser`, the tenant, the files, the signing, five hops in series. Twelve images arrive together about 1.2 s after the click instead of 3–8 s. Under a second needs fewer hops (C1 again, or signing while the page renders).
- **The first click on a new function instance** is still slow (987 ms and 1027 ms in this run). Not examined further.

**The media library.** On Micro its reads are cheap in the database (`asset_usage` 11 ms, `asset_summary` 11 ms, `asset_list` 3–6 ms at the median; small samples). The multi-second figures of section 4.6 were Nano's. Its pages were not timed in the browser.

## 10. The region experiment and the remaining measurements (2026-12-11)

**Method (Hosted).** Preview deployments of this project carry no environment variables and no sign-in, so the signed-in CMS can't run there without changing the project's settings. Instead, two previews of the same commit, one with `"regions": ["fra1"]` and one with `["dub1"]`, carried a temporary probe route that times fixed public calls from inside the function: Supabase through its uncached origin route and through its CDN, each site's cached page, and each site's function (an unsigned webhook, refused there). Six runs on each, alternating, ten calls per target per run; then the whole thing again on a second pair of deployments. The branch was never pushed or merged.

| Call from the function | Frankfurt, median (p90) | Dublin, median (p90) | Difference |
|---|---|---|---|
| **Supabase, to its origin** (what every database, Auth and Storage call does) | 65 ms (104) · second pair 64 (121) | **34 ms (53)** · 32 (48) | **−31 ms a call** |
| Supabase through the CDN | 32 ms (48) · 37 (76) | 21 ms (44) · 23 (42) | −12 ms |
| A site's cached page (demo, DLD, LABAK) | 28–34 ms | 16–20 ms | −12 ms |
| **A site's function** (demo, DLD; in `fra1`) | 36 ms (52) | **52 ms (60)** | **+16 ms a call** |

n = 54 per cell. The publishable key was not used: calls to Auth and the Data API without it are refused at the gateway, so the origin figure is Storage's uncached route, which travels the same path.

**What it means for navigation (Estimate from these and section 9).** A list makes two calls in series from the function, an entry four, a previews request four; a visitor from Iceland also loses the Dublin–Frankfurt leg on the way in and out today.

| | Now (Frankfurt) | In Dublin, estimated |
|---|---|---|
| List | 371 ms | about 290 ms |
| Entry | 560 ms | about 410 ms |
| Singleton | 450 ms | about 330 ms |
| All previews shown | 1.18 s | about 0.95 s |

**What it means for publishing (Hosted for the counts, Estimate for the effect).** One publish on `demo` (one site), read from the request log: 5 calls to Supabase from the editor's action and 23 from the worker (13 database, 10 Storage), over 4.6 s from the click to the worker's last call. A site gets one webhook and a few page checks. Dublin would save about 31 ms on each of roughly twenty calls in series and cost about 16 ms on each of three to six: **about half a second faster per publish, at most.** How much of that an editor sees is uncertain, because the wait for „Birt á vef“ is mostly the site rebuilding its page and the checks' three-second rhythm. **A publish from a function in Dublin was not run:** it would need the project's secrets on a preview.

**Cost and reach.** Vercel prices function time by region, so Dublin's rate should be read on Vercel's pricing page before a move (not checked). The sites stay in `fra1` (decision 77.5); their own reads of the delivery pointer from Supabase's origin would gain the same 31 ms in Dublin, a separate question.

**Recommendation: move the CMS's functions to `dub1`.** It is one line in `apps/cms/vercel.json`, it gains on every call the CMS makes, and what it costs (calls to the sites' functions) is smaller and rarer. It amends architecture §2.2 and the sentence in operations section 2 that calls Frankfurt the CMS's own region, and it is a production change: Einar's decision. Acceptance after it: section 9's table repeated, and the time from „Birta“ to „Birt á vef“ on `demo`, DLD-sized, before and after.

**The slug's round trip.** An entry's address carries its slug once it has been published, and the page looks the slug up before it can read the entry: one call more than an address with an id. Two ways out, both feasible:

| | Change | Saves | Cost |
|---|---|---|---|
| **S1** | Start the slug lookup together with the tenant lookup, by type and slug alone under RLS, and keep the row whose tenant matches once the tenant is known | One call in series (about 60 ms in Frankfurt, 35 in Dublin) | Application code only; no migration |
| **S2** | A function `api.entry_detail_by_slug` that returns the same one document for a tenant, type and slug, the trashed fallback included | Two calls in series: an entry by slug becomes as short as one by id | A migration and a function at the security boundary; decision 65 still holds (one row) |

S1 is the proportionate step. S2 is worth it only if entries still miss their target after Dublin and S1. Changing the addresses to ids is not proposed: the slug address is Einar's ruling of 2026-11-16.

**Across tenants, after the rollout (Hosted;** same machine and method, five cycles each, warm).

| Pathway | demo | LABAK | DLD |
|---|---|---|---|
| List (sidebar and back) | 367 ms (n = 15; was 387) | 367 ms (n = 14; was 532) | 371 ms (n = 19; was 616) |
| Entry | 470 ms (n = 5; was 528) | 463 ms (n = 5) | 560 ms (n = 10; was 544) |
| All previews shown | 0.91 s | 0.95 s | 1.18 s |
| Singleton | 429 ms (n = 5; was 1170) | 514 ms (n = 4) | 450 ms (n = 12; was 967) |
| Overview | 415 ms | 424 ms | 420 ms (was 778) |

The tenants now cost the same: the difference between them was the status read.

**The media library (Hosted).** Not a problem. The library's list opens in 419 ms on demo (8 files), 397 ms on LABAK and 391 ms on DLD (361 files, 60 shown); a file's page in 410–455 ms; the trash in 305–327 ms (n = 4–5 each). Its database reads take 3–11 ms. No work is proposed.

## 11. After Dublin (Hosted, 2026-12-11, 12:04–12:11 UTC)

`production` at `00db4eb`, no migration. Page responses carry `x-vercel-id: dub1::dub1::…`; the demo site's function still answers from `fra1`. No 4xx or 5xx in Supabase's request log and no warning or error in Vercel's. Same machine and method as section 3, starting within two minutes of the deployment, five cycles per tenant, the first included.

| Pathway, median | | Before the initiative | After #151 | **After #153** | Target (section 8) |
|---|---|---|---|---|---|
| List | DLD | 616 ms | 371 | **260** (n = 20; p90 about 690) | ≤ 350, p90 ≤ 550: **p90 not met** |
| | LABAK | 532 | 367 | **234** (n = 15; max 354) | met |
| | demo | 387 | 367 | **253** (n = 15; max 325) | met |
| Entry | DLD | 544 | 560 | **289** (n = 10; max 480) | ≤ 400, p90 ≤ 600: met |
| | LABAK | — | 463 | **272** (n = 5; one of 852) | median met |
| | demo | 528 | 470 | **287** (n = 5) | met |
| Singleton | DLD | 967 | 450 | **321** (n = 10; one of 910) | within 50 ms of an entry: met |
| | LABAK | — | 514 | **289** (n = 5) | met |
| | demo | 1170 | 429 | **270** (n = 5) | met |
| Overview | DLD | 778 | 420 | **348** (n = 5) | — |
| Previews all shown | DLD, entries | 1.2–6.1 s | 1.18 s | **0.67 s** (n = 10; 0.55–1.84) | ≤ 1.0 s, p90 ≤ 1.5: median met |
| | DLD, „Forsíða“ (12) | 3.2–7.8 s | 1.2 s | **1.35 s** (n = 5; 0.88–1.56) | ≤ 1.0 s: **not met** |
| | LABAK · demo | — | 0.95 · 0.91 s | **0.58 · 0.50 s** (n = 5 each) | met |

The ambitious column of the first plan (lists ≤ 250 ms, entries ≤ 280 ms) is all but reached. Three of DLD's twenty list clicks took 684–698 ms, one of them the first after the deployment; the others are not explained.

**A call to Supabase from the function** (request log, median at the caller's edge): Auth 13 ms, `my_tenants` 11, `entry_list` 17, `entry_detail_by_id` 12, against 40–80 from Frankfurt.

**Publishing: delivered sooner, confirmed later.** The same small change to one event on `demo`, published from the editor:

| | Frankfurt (n = 4) | Dublin (n = 6) |
|---|---|---|
| Release delivered after „Birta“ | 1.9 s | **1.2 s** |
| „Birt á vef“ confirmed after „Birta“ | 3.2 s (2.9–4.1) | **4.8 s** (4.6–7.0) |

**Why.** The worker checks the page right after the webhook. Its check now enters Vercel's network at Dublin, which has not yet dropped the page the site's function expired in Frankfurt, so the first check gets the old page and the next comes 3 s later (`DEFAULT_POLL_MS`). Polling the page through the Dublin edge during two publishes showed the new version served 2.3 s and 2.0 s after „Birta“, 2.5 s before the confirmation. **So the site is not slower; the badge is late, and never early.** Section 10's estimate (half a second faster) was right for delivery and wrong for the badge. Not tried on DLD or LABAK; the same mechanism holds for them.

**The correction (#154, approved by Einar).** When the first check misses, it looks again after about 0.5, 1 and 2 s, as far as the site answers quickly enough, then every 3 s as before. The same proof, window and bound on resends; a recheck never counts towards a resend. Hosted, the same change to the same event on `demo`, 13:18–13:21 UTC:

| Median (range) | Frankfurt (n = 4) | Dublin (n = 6) | **Dublin with the correction** (n = 10) |
|---|---|---|---|
| Delivered after „Birta“ | 1.9 s | 1.2 s | **1.2 s** (1.0–2.4) |
| Then confirmed | 1.2 s | 3.8 s | **1.4 s** (0.7–2.4) |
| „Birt á vef“ after „Birta“ | 3.2 s (2.9–4.1) | 4.8 s (4.6–7.0) | **2.6 s** (1.9–4.5) |

Three of the ten took 4.3–4.5 s. In the one traced, Storage took 1.2 s to read the pointer back. A withdrawal: „Tekið af vef“ after 2.6 s. The webhook was not sent again in any. Not tried on a client's site. The sweep runs from Dublin too: every one since the move reached the database there.

## 12. Closed, and what stays

- **Accepted by Einar:** „Forsíða“'s twelve previews take 0.9–1.6 s, and an occasional click takes 0.7–0.9 s (5 of 105, unexplained).
- **Deferred (decision 85):** local session verification, one call per page (the slug function included), a client cache, a client data layer; streaming only where a measured slow read remains.
- **R17** stays an open issue of its own in `status.md`.
- **Not seen:** a busy day on Micro, other editors' networks and browsers.
- **Minor review remarks:** on the pull requests.

## Appendix: how to repeat the measurements

- **Browser.** In a signed-in tab on `vefstjorn.is`: find the link by its `href`, start a `MutationObserver` on the document, call `click()`, and take T3 at the first mutation where `location.pathname` is the destination's and its content selector matches. Read request timings from `performance.getEntriesByType('resource')`. Clear the buffer (`performance.clearResourceTimings()`) every few cycles: it holds 250 entries.
- **Per-call timings.** Supabase's unified log, `source = 'edge_logs'`: `response.origin_time`, `response.headers.x_envoy_upstream_service_time`, `request.cf.colo`, `request.path`, `request.search`, filtered by the token's subject. Ordered by timestamp, it gives the server-side sequence of one click.
- **Inside the status view.** As `authenticated` with the agents' user id in `request.jwt.claims`, in a read-only transaction that is rolled back: time groups of columns of `api.publication_status` with `clock_timestamp()` between materialized CTEs.
- **Regions.** `x-vercel-id` on any page response; the Supabase project's region from its settings.
