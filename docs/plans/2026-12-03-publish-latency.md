# Publishing latency: investigation and recommendation

| | |
|---|---|
| Date | 2026-12-03 (revised the same day after Phase 0) |
| Status | **Reopened for Phase 5 on 2026-12-04 at Einar's request. Phase 5's P1–P3 are deployed and measured: the editor-visible median is 4.05 s, down from 6.1 s. P4 was measured and not adopted. Awaiting Einar's acceptance: `docs/plans/2026-12-04-phase5-plan.md` §7.** Phases 0–4 closed on 2026-12-04 (decision 77). Phases 0–4 and the Frankfurt move are deployed and verified on production (§9, §10). Still open, as operations: acceptance monitoring for DLD and LABAK (`docs/king/OPEN-ISSUES.md`, R12). |
| Evidence | Production database (read-only SQL over every delivered release); anonymous HTTP probes of production Storage; storage-api v1.82.1 source; an isolated throwaway Supabase stack (its own project id and ports, not a CMS slot, since removed); Next.js 15.5.28 and 16.4.6 source as installed; the worker, SDK and spec |

## Summary

A typical publish takes **about 59 s** from „Birta" to „Birt á vef". **About 52.6 s of that is one step**: the worker waiting for Supabase Storage's CDN to serve the overwritten `current.json`. The project's Storage runs Supabase's **Smart CDN**, which ignores `max-age` at the edge and invalidates a changed object in about 52 s. Everything else together takes about 6 s.

**Recommendation, revised after Phase 0.** Sites read the current release number from Storage's uncached origin route for the pointer (`GET /storage/v1/object/info/public/delivery/{tenant}/current.json`). The worker writes the number into the pointer's user metadata in the same upload. **No fallback on a failed read:** a failed read fails the render, so Next.js keeps the last good page. The CDN pointer is read only while no metadata exists (the last writer was a worker without it), and then never below a release the server has already seen. Sites announce support in their revalidation reply, so old sites keep today's path. The single resend at +31 s becomes a bounded repeat. Expected result: **about 7–8 s for the editor, from about 60 s.**

Two things the review asked about were tested and ruled out:
- **`cacheNonce` doesn't bypass Smart CDN on public URLs.** A never-seen nonce comes back `HIT`.
- **The CDN fallback I proposed before could regress a site to an older release**, so it is removed.

## 1. The current lifecycle

1. **Request** (`publish-actions.ts`): insert a `publish_request`, fire the worker's fast path with `after()`. The per-minute sweep is the fallback.
2. **Process** (`process-request.ts`): claim, validate, commit the exact draft version.
3. **Build** (`build-release.ts`): begin (one build per tenant), previous bundle, snapshot, project, record and copy media, upload the bundle (`immutable`), read it back, forward-only checks, write `current.json` (`max-age=30`, upsert), read it back.
4. **Wait for the public pointer** (`pointer-fresh.ts`, decision 49.1): poll the public CDN URL about once a second until it names the release (cap 120 s).
5. **Notify** (`notify.ts`): signed webhook. The SDK handler expires the `cms` tag (`revalidateTag('cms', { expire: 0 })`).
6. **Live check** (`live-check.ts`): poll each check page every 3 s for up to 60 s until the entry marker shows the new content hash. One resend, no earlier than write + 31 s.
7. **Site render** (`client.ts`): the regenerating page reads `current.json` through the same CDN (Next.js fetch cache, tag `cms`), then the immutable bundle.
8. **Editor status** (`PublishPanel.tsx`): polls `api.publication_status` every 2 s.

Decision 49.1 exists because a site notified while the CDN served the old pointer rebuilt from the old release. That wait is now the whole delay.

## 2. Measurements (production, read-only)

**Normal editor publishes, DLD, 2026-11-26 to 2026-12-03:**

| Step | Median | Notes |
|---|---|---|
| Request → claimed | 0.3–0.4 s | fast path works; the sweep is not involved |
| Claimed → release begins | ~0.5–1 s | |
| Build | 2.4 s (p90 4.6 s) | bundles: DLD ≈ 300 KB, LABAK ≈ 200 KB |
| **Pointer wait (CDN)** | **52.6 s** | p90 53.1 s; never reached the 120 s cap |
| Notify + live check | 2.7 s (p90 5.6 s) | |
| Editor poll | ≤ 2 s | about 1 s on average |
| **Total** | **≈ 59 s** | demo ≈ 56 s; LABAK ≈ 78 s (bulk day) |

**Pointer lag over 141 releases:**
- 98 between 50 and 55 s.
- 8 under 5 s, after long quiet periods, when the edge held no copy.
- 35 in between, within 1–2 min of a previous release, while an earlier invalidation was already under way.

That shape comes from a fixed invalidation delay, not a TTL.

**Tail.** For release 108 (DLD, 2026-12-03) the pointer was fresh at the worker (fra1) in 0.48 s. The DLD site (iad1) sits behind another Cloudflare edge and missed the 60 s window. The sweep confirmed it at +163 s. Releases 88, 89, 105 and 106 needed 19–24 s after notification for the same reason.

**Bulk days** (DLD 2026-11-16, LABAK 2026-11-23): claims had a median of ~104 s while the sweep drained imports. That is not the editor path; R11 covers it.

**HTTP probes** (anonymous, production, read-only):

| Request | `cf-cache-status` | Meaning |
|---|---|---|
| `GET …/object/public/delivery/demo/current.json` | MISS, then HIT | edge-cached; `x-smart-cdn: true` |
| same, `?cb=<random>` | HIT | query not in the cache key |
| same, `?cacheNonce=<never used before>` (×5, and `=1` twice) | **HIT every time** | **`cacheNonce` isn't in the key for public URLs**; see §4 |
| same, request `cache-control: no-cache` | HIT | ignored |
| direct host `<ref>.storage.supabase.co` | MISS, then HIT | also cached |
| public media object stored with `cache-control: no-cache` | MISS, then HIT | **Smart CDN edge-caches even `no-cache` objects** |
| `HEAD …/current.json` | DYNAMIC | uncached (documented), no body |
| `GET …/object/info/public/delivery/demo/current.json` | **DYNAMIC** | origin, ~125–140 ms from Reykjavík |
| `GET …/object/info/public/media-private/…` | refused | the public info route refuses private buckets |

## 3. Root causes

1. **Confirmed (~90% of the time):** Smart CDN invalidation of the overwritten pointer takes ~52.6 s. `max-age=30` has no effect at the edge, so spec §7.2, A6 and decision 48 reason from the wrong model.
2. **Confirmed (the tail):** the worker's freshness check is edge-local, and the single resend is timed on the 30 s model.
3. **Ruled out as material:** database work, validation and build, media copy, webhook and revalidation, the live-check timeout (it ends at success), `POINTER_FRESH_MAX_MS` (never reached), the sweep on normal days.
4. **Minor:** the 2 s editor poll, and site regeneration in iad1 against eu-west-1 Storage.

Supabase documents Smart CDN as Pro and above, yet this Free project serves it. The recommendation behaves the same either way.

## 4. Phase 0 findings (the review's seven points)

### 4.1 `cacheNonce`

- **Documented:** the Smart CDN page says a unique query string such as `cacheNonce` bypasses the cache. Its example is a **signed URL** (`/object/sign/…`), where the token is already part of the cache key.
- **Observed on public URLs:** five never-seen `cacheNonce` values and `cacheNonce=1` twice all came back `HIT`. On a fresh key that can only mean the parameter is not in the cache key, so it bypasses nothing.
- **Signed URLs instead:** sites would need a signing key, or a long-lived token in their environment. Revoking a token doesn't purge its cached entry (Supabase's own doc). Both break "no keys on sites".
- **Even where a nonce works,** it must be unique per read. Every pointer read then gets a new URL, which loses Next.js's per-render request memoization: a layout and a page in one render could read different releases. It would also fill the data cache with one-off entries.
- **Verdict:** not a solution, and not simpler.

### 4.2 The metadata contract

| Property | Documented | Observed | How |
|---|---|---|---|
| `info` route exists, returns object details | yes: storage-js `info()` "Retrieves the details of an existing file" | anonymous `GET /object/info/public/{bucket}/{path}` answers 200 for a public bucket | production probe; source `getObjectInfo.ts` |
| Not CDN-cached | **no** (only HEAD is documented uncached) | `cf-cache-status: DYNAMIC`, `cache-control: private, no-cache` set by the renderer | production probe; source `renderer/info.ts` |
| Private bucket refused | no | `400`, body `{"statusCode":"404","code":"NoSuchBucket"}` | production + local |
| Missing object | no | `400`, body `{"statusCode":"404","code":"NoSuchKey"}` (not HTTP 404) | production + local |
| Response schema | no | `id, name, version, bucket_id, size, content_type, cache_control, content_encoding, etag, metadata, last_modified, created_at, archived_at, is_delete_marker, is_versioned`; `metadata` is the row's `user_metadata` | local + production + source |
| Setting user metadata | yes: `upload(…, { metadata })` (sent as `x-metadata`) | works with the worker's exact call shape (`upsert`, `contentType`, `headers['cache-control']`) | local |
| **Upsert replaces metadata** | no | a key present only in v1 is gone after v2: replaced, not merged | local |
| **Upload without metadata** | no | metadata becomes `{}`: a writer that sends none never leaves stale metadata behind (this explains production's `{}`) | local |
| Atomic with the object | no | one `INSERT … ON CONFLICT DO UPDATE` in the upload's transaction writes `metadata`, `user_metadata` and `version`; under 200 concurrent writes and 788 reads, metadata never went backwards for a reader and the object read right after never named an older release | source `uploader.ts` / `pg.ts`; local stress test |
| etag = MD5 of the bytes | no (S3 behaviour for single PUTs) | yes, on production (the demo pointer) and locally | probe |
| etag consistent with metadata in one answer | no | 3 mismatches in the first 788 reads under concurrent writes; 0 in 1,200 more; unexplained | local stress test. **The design does not use the etag** (Phase 0 measurement only) |
| Fresh from every region | **no** | uncached at the Reykjavík edge. By construction there is one origin (eu-west-1 storage-api over one primary database), so any edge forwards to it | Phase 0 instrumentation logs `cf-cache-status` from the worker (fra1); Phase 3's acceptance on DLD (iad1) proves it end to end |

The design relies on two observed, undocumented behaviours: the route stays uncached, and upsert replaces metadata. Both fail safe:
- **If Supabase ever cached the route,** reads would only lag again, as today, and the live check still proves the truth.
- **If upsert merged metadata,** the release field would still be overwritten on every write.

### 4.3 Fallback safety

The fallback I proposed before (read the CDN pointer when the origin read fails) **is unsafe and is withdrawn**. Here is how it fails:
1. A site has rendered release N+1 from the origin.
2. An origin read fails.
3. The fallback gets release N from an edge that hasn't invalidated yet.
4. The regenerated page is cached with N's content, so an entry withdrawn in N+1 reappears until the next revalidation.

The live check would catch this only for pages it checks, and only within its window.

**Revised rules for the SDK's pointer read:**

1. **Origin read fails** (network, timeout, non-200, malformed JSON): **throw**. The render fails and Next.js keeps the last good page (spec §7.3: nothing a failed read produced is cached).
2. **Metadata present and valid** (`format 1`, own tenant, safe integer ≥ 1, `bundle` = `releases/{release}.json`): use it, then read the immutable bundle.
3. **Metadata present but invalid** (partial, other tenant, wrong path): **throw**.
4. **Metadata absent** (`{}` or null): the last writer was a worker that doesn't write it, which runs today's protocol (CDN wait, live check, resend). Read `current.json` through the CDN as today, **but throw if it names a release lower than the highest release this server instance has read from the origin.** This in-memory guard is per instance. It closes the rollback window in the common case, and the old worker's live check covers the rest.

**Regression tests (Phase 2, SDK):**
- An origin error never reads the CDN.
- An origin 400 or 404 body never reads the CDN.
- A malformed or foreign-tenant metadata throws.
- With absent metadata, a CDN pointer older than a release seen from the origin throws.
- With absent metadata, an equal or newer CDN pointer renders.
- A bundle whose `release` differs from the metadata throws.
- No read uses `no-store`.
- One render's repeated `getBundle()` calls make one origin request (memoization kept).

**Trade-off accepted.** During a Storage origin outage, a page never rendered before answers 500, where today it might render from edge copies. Already-rendered pages keep serving. Spec §7.3 already describes this for a new release's bundle; it is amended to cover the pointer.

### 4.4 Next.js: immediate expiry vs stale-while-revalidate

- **Next 16.4.6** (installed source). `revalidateTag(tag, profile)`: with `{ expire: 0 }`, the tag gets `stale = now` and `expired = now`. A tagged page entry then reads as expired (`isStale = -1`): blocking regeneration. A tagged fetch entry is a miss. With `'max'` (or any profile with a later `expire`), the tag is only stale: Next.js serves the cached page and regenerates in the background. The SDK always passes `{ expire: 0 }` (`CMS_REVALIDATE_PROFILE`).
- **Next 15.5.28.** `revalidateTag(tag)` expires at once (the second argument is ignored). The file-system cache returns `null` for a page or fetch entry whose tag was revalidated after it was stored: also blocking.
- **Pinned today:** `next-compat.test.ts` asserts the profile recorded on 16 and the single tag on 15.
- **Vercel** uses its own cache handler. Production behaves as blocking: most DLD live checks pass on the first poll after notify (2.0–2.8 s). Stale-while-revalidate would show the old page first and pass at +3 s at the earliest.
- **For the new design:** the origin pointer read carries tag `cms`, so it expires with the tag. The bundle is a new URL per release. One webhook therefore makes the next request render the new release.
- **Phase 2 adds** a demo-site browser check (Next 16): the first request after the webhook shows the new hash. No Next 15 site exists (#94); 15 stays covered by the SDK's unit suite.

### 4.5 Mixed versions, capability, deploy order, rollback

**Capability discovery.** The new handler answers `{ "revalidated": true, "at": …, "pointer": "origin" }`. The worker reads the reply (at most 1 KB) and treats anything else as a legacy site. No migration, no site record, no extra request. A site that claimed `origin` wrongly would only be slow, never wrong: the live check is still the proof.

**Delivery for one release:**

1. Write the pointer with metadata.
2. Read the origin route until it names release N. This is normally one ~150 ms read, bounded at 10 s; if it runs out, every site is treated as legacy.
3. Notify every site.
4. A site whose reply says `origin`: live check now.
5. A legacy site: wait for the CDN as today (`waitForPublicPointer`), resend, then live check.

For a legacy site, step 3 costs one extra regeneration from the stale pointer. That render shows what the site showed before the publish: never older content, and nothing a legacy site doesn't already show during today's wait.

**States and rollback:**

| State | What a new-SDK site does | What an old site does | Correct? |
|---|---|---|---|
| Worker writes metadata, no site upgraded (Phase 1) | — | today's path | yes, unchanged |
| A tenant whose last pointer predates Phase 1 (`{}`) | rule 4: CDN pointer, guarded | today's path | yes; fast from that tenant's next publish |
| Site's SDK rolled back | — | legacy reply, so legacy path | yes |
| Worker's delivery change (Phase 1b) rolled back, metadata write kept | origin read (fresh); the worker waits for the CDN anyway | today's path | yes, slow |
| Metadata write rolled back | next write leaves `{}`, so rule 4 applies | today's path | yes, slow; guarded |
| Outdated metadata | can't happen: every upload replaces or clears it (§4.2) | — | — |

The metadata write is its own commit (Phase 1a) and is never part of a rollback unless it is itself the fault.

### 4.6 Retries

- **Idempotent:** the handler ignores the body and expires one tag (decision 50.5). A repeat makes the next request regenerate from the current pointer, never an older one, so concurrent publishes can't regress a site through a resend.
- **Bounded, replacing the one resend at write + 31 s:**
  - A resend only after a page check missed on a poll that began at least 2 s after the last notification, so a regeneration in flight isn't counted.
  - At most one every 10 s, at most 3 per site per delivery, inside the 60 s window.
  - A legacy site's first resend also waits until the CDN poll reports fresh (or ends).
- **No amplification:**
  - The sweep's own retries keep the database's exponential schedule (M3-02), and a newer release supersedes an older delivery.
  - Two overlapping deliveries to one site can send at most 2 × (1 + 3) webhooks in a minute.
  - Each one triggers at most one blocking regeneration of each page actually requested.
  - With the origin pointer, misses, and therefore resends, should be rare. The Phase 1 log counts them.
- **Tests (Phase 1b):** the bound, the 2 s rule, the legacy CDN gate, and two concurrent deliveries to one site.

### 4.7 Instrumentation (done; PR open)

On branch `cms/publish-latency-instrumentation`; no migration, no new dependency:

| Metric | Where | Durable? |
|---|---|---|
| CDN pointer lag at the worker | `releases.pointer_lag_ms`, `pointer_fresh` (M3-08), **meaning unchanged**, plus the `[cms-worker] pointer` line | yes |
| Origin pointer lag, and the `cf-cache-status` the worker sees | `[cms-worker] origin pointer` line (Phase 0 matches the origin row's etag against the MD5 of the bytes written; bounded at 5 s, never delays a notification, measured beside the CDN poll) | log |
| Build step durations | `[cms-worker] build` line: `totalMs` and `steps` per `at()` step, delivered or failed | log |
| Notify and live-check durations | `notifyMs`, `checkMs`, `msSincePointerWrite` on `[cms-worker] live check` | log |
| Site confirmation | `site_deliveries.notified_at` → `live_confirmed_at` | yes (existing) |
| End-to-end | `publish_requests.requested_at` → `site_deliveries.live_confirmed_at` | yes (existing) |

Once origin-only tenants no longer wait on the CDN (Phase 4), `pointer_lag_ms` keeps meaning the CDN lag: it stays measured while any legacy site exists, and is left null when not measured. If a durable origin lag is wanted later, it is one additive nullable column. That isn't needed for the acceptance below.

The end-to-end query (read-only):

```sql
select t.slug, count(*) n,
  percentile_cont(0.5) within group (order by extract(epoch from sd.live_confirmed_at - pr.requested_at)) p50_s,
  percentile_cont(0.9) within group (order by extract(epoch from sd.live_confirmed_at - pr.requested_at)) p90_s,
  percentile_cont(0.5) within group (order by r.pointer_lag_ms / 1000.0) cdn_lag_p50_s
from cms.publish_requests pr
join cms.tenants t on t.id = pr.tenant_id
join cms.releases r on r.id = pr.release_id
join cms.site_deliveries sd on sd.release_id = r.id
where pr.status = 'committed' and pr.requested_at > now() - interval '7 days'
group by 1;
```

## 5. Alternatives

| # | Approach | Fixes the 52 s? | Verdict |
|---|---|---|---|
| A | Shorter timeouts or polls, notify without waiting | no | rejected: hides the delay or fakes success |
| B | Pointer uploaded `no-cache` / `no-store` | `no-cache` is edge-cached (measured); `no-store` is undocumented | not a basis |
| C | CDN purge API | no: Pro plan, and still up to 60 s | rejected |
| D | Cache-busting query, `cacheNonce` included | no on public URLs (measured); per-read nonces break memoization | rejected |
| E | **Origin pointer via `info/public` + user metadata** | **yes** | **recommended** |
| F | Database pointer over PostgREST (anon function) | yes | fallback design if E fails: a new anon surface on the boundary, publishable key on sites, load on the database that saturated in R11 |
| G | Pointer served by the CMS | yes | rejected: sites would depend on CMS uptime |
| H | Vercel Edge Config, Blob or KV | partly | rejected: new service, secrets |
| I | Supabase Realtime for editor status | ≤ 1 s | not now |
| J | OpenTelemetry | measurement only | not needed (§4.7) |
| K | Per-entry Next.js tags | no | later, if ever |

## 6. Recommended architecture

**The release number comes from the origin. The release content still comes from the CDN.**

- **Worker:** the pointer upload adds `metadata: { format: 1, tenant, release, bundle }`. `current.json` itself is unchanged.
- **SDK 0.3.0:** `getBundle()` reads the origin route with the same Next.js caching as today (tag `cms`, revalidate 3600, never `no-store`, request memoization kept), applies §4.3's rules, and reads the immutable bundle.
- **Handler** replies with `pointer: "origin"`. The worker uses §4.5's delivery order and §4.6's resend rule.
- **Unchanged:** immutable bundles, the pointer that only moves forward (37.1), one build per tenant, content-hash live confirmation, withdrawal checks, M3-02 retries, 24 h exhaustion and alerts, public-Storage-only sites with no keys, preview.

## 7. Expected performance

| | Today | After Phase 3 |
|---|---|---|
| Request → live confirmed, typical | ≈ 59 s | ≈ 0.4 + 0.8 + 2.4 + 0.2 + 2.7 ≈ **6.5 s** (estimate) |
| What the editor sees | ≈ 60 s | ≈ **7–8 s** |
| Tail | up to ~170 s | inside the 60 s window; edge divergence is gone for origin sites |
| Legacy site before its upgrade | ≈ 59 s | ≈ 59 s (with the tail fixed in Phase 1b) |

Getting a text edit **under 5 s** then takes Phase 5 (build round trips, which the new step timings show; site regions), measured first.

## 8. Implementation plan (approved 2026-12-03)

| Phase | Change | Review (CLAUDE.md) | Deploy | Acceptance | Rollback |
|---|---|---|---|---|---|
| **0** (done) | Instrumentation (§4.7), PR open | boundary | CMS, on Einar's word | a week of `[cms-worker] build` / `origin pointer` lines; origin route DYNAMIC from fra1 | revert; nothing reads it |
| **1a** | Worker writes the pointer's user metadata | boundary | CMS (`production`) | after each tenant's next publish, `info/public` shows metadata naming the latest release; `pointer_lag_ms`, live checks and the delivery suite unchanged | revert, which leaves `{}` with no reader |
| **1b** | Worker: origin freshness read, notify-then-branch on the reply, §4.6 resend rule | boundary | CMS, with 1a or after | unit and integration tests (§4.6 list; the §8.5 delivery suite); on production with only legacy sites: same confirmation rate, release-108-style misses confirmed inside the window | revert 1b alone; 1a stays |
| **2** | SDK 0.3.0 (§4.3 rules, handler reply); demo site upgraded in this repo | boundary | demo site | SDK suites on 15 and 16; §4.3 regression tests; browser suite (`publish`, withdrawal); 10 demo publishes: origin lag < 1 s, request → live median ≤ 10 s, every live check passes on the first or second poll | demo site back to SDK 0.2.x |
| **3** | DLD site, then LABAK branch: vendored pack bumped (`pnpm pack:sdk`) | site review | client sites, **Einar's** | a week per tenant: median ≤ 10 s, p90 ≤ 15 s, zero `live_not_confirmed` from pointer staleness, withdrawal checks pass | site's previous pack |
| **4** | Remove the CDN wait and decision 48's +31 s rule for origin sites; spec §7.2, §7.3, §7.4 and §11 A6 amended; decisions 48 and 49.1 noted as superseded in part; editor changelog line in `docs/platform/STATUS.md` | docs + small worker change | CMS | | revert |
| **5** | Measure-first trims: build round trips, site regions (Einar's), the R11 panel-poll backoff | per item | | text edit < 5 s if the numbers allow | per item |

**Before the integrated PR merges** (CLAUDE.md): CI, the full browser suite on one stack slot, the delivery suite, and the boundary reviewers on every file more than one phase touches.

**Kept throughout:** tenant isolation (public bucket, tenant-prefixed path, tenant checked in the metadata; the private bucket is refused by the route); immutable releases; the forward-only pointer; one build per tenant; live confirmation by content hash; withdrawal checks; retries and alerts; sites depending only on public Storage; backward compatibility at every step.

## 9. Progress

| Phase | PR | Deployed | Verified on production |
|---|---|---|---|
| 0 | #118 | 2026-12-03 11:07 UTC | Demo release 48 (11:20). The new lines all appeared: `build` 2.1 s with per-step times, `origin pointer` fresh at 0.64 s and `DYNAMIC`, `live check` with durations. The CDN lag was 0.65 s that time, because the edge held no copy after 10 quiet days |
| 1a | #119 | 2026-12-03 11:16 UTC | Same publish. The anonymous `info/public` route returned metadata `{format 1, tenant demo, release 48, bundle releases/48.json, generatedAt}`, and the worker logged `metadataRelease: 48` |
| 1b | #120 | 2026-12-03 19:01 UTC | Demo release 49 (19:02:40). The origin route named 49 at 1.3 s after the write, and the site was notified at +4.3 s from the request. The site doesn't answer "origin" (old SDK), so it waited for the CDN (fresh at 53.3 s, 50 polls), was renotified at 54.4 s, then confirmed in 1.3 s with no resend. 58.0 s request → live, unchanged as expected for an old-SDK site. `pointer_lag_ms` 53 273 recorded as before |

| 2 | #123 | 2026-12-03 19:28 UTC (CMS and demo site, `8ec060e`) | 11 publishes on the demo site (19:28–19:32), see below: every one confirmed live on the first notification, median 3.85 s request → live |

**Phase 2 measurements** (demo, 2026-12-03, from `cms.publish_requests`, `cms.releases`, `cms.site_deliveries` and the worker's log lines):

| # | Release | What | Delivered (s) | Notified (s) | Live (s) | Origin lag (ms after write) |
|---|---|---|---|---|---|---|
| 1 | 50 | `test` republished unchanged (first publish after the deploy) | 3.59 | 4.30 | 5.75 | 453 |
| 2 | 51 | `test` Location edited | 2.32 | 2.91 | 3.97 | 495 |
| 3 | 52 | `test` Location edited | 2.33 | 2.72 | 3.27 | 451 |
| 4 | 53 | `test` Location edited | 2.06 | 2.38 | 3.12 | 506 |
| 5 | 54 | new event `maeling-1` published | 2.90 | 3.26 | 3.92 | 515 |
| 6 | 55 | `maeling-1` edited, republished | 2.41 | 2.86 | 3.85 | 634 |
| 7 | 56 | `maeling-1` withdrawn | 3.28 | 3.78 | 4.37 | 774 |
| 8 | 58 | new event `maeling-2` published | 2.08 | 3.45 | 4.37 | 1 612 |
| 9 | 59 | `maeling-2` withdrawn | 2.99 | 3.42 | 3.81 | 614 |
| 10 | 60 | `test` Location restored | 2.59 | 2.99 | 3.73 | 689 |
| 11 | 61 | `test` republished unchanged | 2.35 | 2.78 | 3.78 | — |

(Release 57 is the housekeeping release after the first withdrawal, §7.2, built by the sweep. It went the same way: origin lag 670 ms, confirmed 0.96 s after the write.)

- **Request → live confirmed:** median **3.85 s**, p90 **4.37 s**, mean 3.99 s, max 5.75 s (the first publish after the deploy, on a cold site function).
- **Same demo site before (baseline, §2):** median 55.9 s, p90 88.1 s. That's about 14× faster at the median and 20× at the p90.
- **The editor sees it** at the panel's next 2 s poll, so about **4–6 s**.
- **Origin pointer lag:** median 0.56 s, p90 0.86 s, max 1.61 s (release 58, one slow storage-api answer).
- **The CDN lag, still measured in the background, was 1.5–52 s.** Nothing waited on it.
- **Withdrawals** (56, 59) were confirmed by the live check's `absent` proofs in 4.37 s and 3.81 s. Checked independently afterwards: both pages answer 404 with no entry marker or content, and `/events` names neither.
- **No resend, no retry:** `notify_attempts` 1 and `first_failed_at` null on every delivery. Every live check passed on its first poll (`checkMs` 0.4–1.4 s). The site answered `pointer: "origin"` every time.

**Why faster than the 7–8 s estimate (§7).** The estimate used DLD's numbers: a 2.7 s live check, because DLD's site renders in iad1 and reads Storage in eu-west-1, and about 1 s from claim to release. The demo site renders in fra1, beside the worker and near Storage, so its regeneration and live check take 0.4–1.4 s. Expect DLD and LABAK (iad1) to land nearer **5–7 s** until their region moves (Phase 5). The remaining time is mostly the build, a median of 2.4 s from request to delivered; its step timings point at storage round trips.

**Changed in review (1b):**
- The renotify of a CDN-reading site is the first of its 3 sends, and the live check's interval and settle run from it (`lastSentAt`).
- The origin wait is bounded by the run deadline like the CDN poll.
- A `resendIntervalMs` test seam exists (routes never pass it), and the settle is `min(2 s, interval)`.
- The M5-01 kill tests cover both orders, with a new "killed in the CDN wait after notifying" window.

**Still to watch:**
- Release-108-style tails (a site behind another edge missing its window): they should now be confirmed inside the window by the repeated resend. Read it off DLD's natural publishes with §4.7's query, looking for `site_deliveries.first_failed_at` being null.
- The first measured build-step breakdowns (demo): the storage round trips (previous bundle, bundle read-back, current pointer read, pointer read-back, 0.1–0.4 s each) and `finish` (0.1–0.8 s) dominate. That is Phase 5's input.

**Minors left open:**
- For an origin site, the settle isn't measured from the first notification; pollMs is 3 s in production.
- A target's budget can be spent on a send `bounded` swallowed.
- A failed renotify is only logged.
- The 'live window' kill test runs only in the origin-first order.

## 10. Results and what remains (2026-12-04)

**Request → „Birt á vef“ confirmed, server side** (the editor sees it at the panel's next 2 s poll):

| Site | Before (CDN wait, 0.2.x) | SDK 0.3.0, functions in `iad1` | SDK 0.3.0, functions in `fra1` |
|---|---|---|---|
| Demo (fra1 throughout) | median 55.9 s, p90 88.1 s | n/a | **median 3.85 s, p90 4.37 s** (11 publishes: edits, new, withdrawals) |
| DLD | median 59.4 s, p90 61.2 s (92 publishes) | cold 10.86 s; warm 5.42, 5.19 s | **cold 6.04 s; warm 3.60, 4.01 s** |
| LABAK | median 74.5 s (13 publishes) | 5.75, 5.96, 5.41 s (first after an hour idle; after the #128 fix) | **cold 3.72 s; warm 4.26, 3.07 s** |

**Where the time went:**
- The site's page check after notification took 2.0–2.9 s warm in `iad1` (7.5 s cold on DLD), and 0.6–1.3 s in `fra1` (1.8 s cold).
- The origin route names a release 0.35–0.87 s after the write.
- The build takes 1.5–3 s from request to delivered when publishes don't overlap. That is now the largest part.
- The CDN still takes 1.5–53 s to catch up, and nothing waits on it.

**Found and fixed along the way:**
- The Smart CDN invalidation (~52 s) behind the minute-long publishes (§3).
- The edge-local freshness check and the single +31 s resend, behind the 170 s tail (bounded resends, Phase 1b).
- LABAK's `/frettir` listing check, broken since the site paginated on 2026-11-23 (#128).

**Remaining work to close the initiative:**
1. **Acceptance monitoring, open for both tenants:** over the first week or first 10 editor publishes, median ≤ 10 s, p90 ≤ 15 s, no staleness failures. Read with §4.7's query. DLD's editors publish most days; LABAK has no active editors yet.
2. **Phase 4: cleanup and spec. Done 2026-12-04** (#131, deployed as `38499a7`; docs on `main`). Verified with one unchanged demo republish (release 62): live 4.95 s after the request, `pointer_lag_ms` null, no `pointer` log line. The original items:
   - Stop the CDN poll on deliveries where every site answered `origin`. Today it still runs ~50 s in the background of each publish, only to record `pointer_lag_ms`. Keep it, and decision 48's +31 s rule, for any legacy site.
   - Amend spec §7.2 (pointer metadata; `max-age` is browser-only under Smart CDN), §7.3 (the origin read; a never-rendered page answers 500 during a Storage origin outage), §7.4 (bounded resends, origin-first delivery) and §11 A6 (replaced by the measured Smart CDN behaviour).
   - Note decisions 48 and 49.1 as superseded in part, and "Pointer lag stays a measured limitation" (50.5) as resolved.
   - The onboarding runbook (§2): a new site vendors SDK ≥ 0.3.0, uses the Supabase public delivery URL, and sets `"regions": ["fra1"]` in `vercel.json`.
3. **Phase 5: done the same day, at Einar's request.** P1–P3 are deployed; P4 was measured and not adopted. Results: `docs/plans/2026-12-04-phase5-plan.md` §7. Earlier, **deferred by Einar (2026-12-04): "Further performance optimization is not warranted by the current results."** Both sites already meet the original aspiration (under 5 s for a text edit) when warm. What's left:
   - The build's storage round trips: previous bundle download, bundle and pointer read-backs, 0.1–0.4 s each.
   - The snapshot when publishes overlap.
   - The R11 panel-poll backoff, which also trims what the editor waits for in background tabs.
4. **Minors recorded in the PRs (#118–#123, #128, #131), deferred by Einar,** none blocking. #131 adds one: the lazy poll's `{ poll }` holder could be a plain variable. For example: the settle isn't measured from the first notification for origin sites; `JOOMLA_SAME_DAY_ORDER` is mirrored from LABAK's site; the per-instance guard is in-process only.

## Sources

- [Supabase Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn): "cached on the CDN for as long as possible"; invalidation "up to 60 seconds"; `cacheNonce` example on a signed URL.
- [Supabase: Purge CDN Cache](https://supabase.com/docs/guides/storage/cdn/purge-cdn-cache): Pro plan; also up to 60 s.
- [Supabase KB: file not caching, `private, no-cache`](https://supabase.com/kb/troubleshooting/storage-file-not-caching): Smart CDN does not cache HEAD.
- `supabase/storage` v1.82.1: `src/http/routes/object/getObjectInfo.ts`, `src/storage/renderer/info.ts`, `src/storage/uploader.ts`, `src/storage/database/pg.ts`.
- Next.js 16.4.6: `dist/server/web/spec-extension/revalidate.js`, `dist/server/lib/incremental-cache/{index,file-system-cache,tags-manifest.external}.js`. Next.js 15.5.28: `dist/server/lib/incremental-cache/file-system-cache.js`.
