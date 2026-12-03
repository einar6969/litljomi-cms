# Publishing latency: investigation and recommendation

| | |
|---|---|
| Date | 2026-12-03 |
| Status | **Investigation complete. Recommendation awaits Einar's decision.** Nothing is implemented, and nothing was written to production. |
| Evidence | Production database (read-only SQL over every delivered release), anonymous HTTP probes of production Storage, storage-api source, Supabase docs, and the worker, SDK and spec |

## Summary

A typical publish takes **about 59 s** from „Birta" to „Birt á vef". **About 52.6 s of that is one step**: the worker waiting for Supabase Storage's CDN to serve the new `current.json`. Everything else together takes about 6 s.

The preliminary hypothesis is right about *where* the time goes. It is wrong about *why*. The project's Storage is served by **Supabase's Smart CDN** (every response carries `x-smart-cdn: true`). Smart CDN ignores `max-age` at the edge: it keeps an object "for as long as possible" and invalidates it when the object changes, which "can take up to 60 seconds". The `max-age=30` that the code, the spec (§7.2, assumption A6) and decision 48 reason from does not govern the edge at all. The near-constant 52.6 s is Smart CDN's invalidation time.

The pointer is the only mutable object on the delivery path. **Recommendation:** sites should read the current release number from an uncached origin route that Storage already serves (`GET /storage/v1/object/info/public/delivery/{tenant}/current.json`, carrying the release in the object's user metadata). Everything else stays as it is: the immutable bundles keep their CDN caching, live confirmation stays the proof, and sites still depend only on public Storage. Expected result: **about 6–8 s typical**, and under 5 s for a text edit once two smaller items are done. It adds no infrastructure, dependency or cost.

## 1. The current lifecycle

1. **Request** (`publish-actions.ts`): the editor's server action inserts a `publish_request` and fires the worker's fast path with `after()`. The per-minute sweep is the fallback.
2. **Process** (`process-request.ts`): claim, validate, commit the exact draft version as a revision.
3. **Build** (`build-release.ts`): begin the release (one build per tenant at a time), read the previous bundle, snapshot, project, record and copy media, upload the bundle (`max-age=31536000, immutable`), read it back, check the current pointer and the database, then write `current.json` (`max-age=30`, upsert) and read it back.
4. **Wait for the public pointer** (`pointer-fresh.ts`, decision 49.1): poll the public CDN URL about once a second until it names the new release. Capped at 120 s.
5. **Notify** (`notify.ts`): signed webhook to each site. The SDK handler (`revalidate-handler.ts`) expires the `cms` tag.
6. **Live check** (`live-check.ts`): poll each check page every 3 s for up to 60 s until the entry marker carries the new content hash. A single resend is allowed no earlier than pointer write + 31 s.
7. **Site render** (`client.ts`): the regenerating page reads `current.json` through the same CDN (Next.js fetch cache, tag `cms`), then the immutable bundle it names.
8. **Editor status** (`PublishPanel.tsx`): polls `api.publication_status` every 2 s until the state is final.

The safeguard that matters here is decision 49.1. When the CDN still served the old pointer (seen on 2026-11-03), a site notified at once rebuilt from the old release. So the worker waits until the CDN serves the new pointer, and that wait is now the whole delay.

## 2. Measurements

Source: `cms.publish_requests`, `cms.releases` (incl. `pointer_lag_ms`, M3-08) and `cms.site_deliveries` on production, all delivered releases (demo 47, dld 112, labak 55 at the time of reading).

**Normal editor publishes, DLD, 2026-11-26 to 2026-12-03 (single site, iad1):**

| Step | Median | Notes |
|---|---|---|
| Request → claimed | 0.3–0.4 s | The fast path works; the sweep is not involved |
| Claimed → release begins (commit) | ~0.5–1 s | |
| Build (begin → delivered) | 2.4 s (p90 4.6 s) | DLD bundle ≈ 300 KB; LABAK ≈ 200 KB |
| **Pointer wait (CDN)** | **52.6 s** | p90 53.1 s; 0 of 141 releases hit the 120 s cap |
| Notify + live check | 2.7 s (p90 5.6 s) | the site regenerates once; the first or second poll sees the hash |
| Editor status poll | ≤ 2 s | adds about 1 s on average |
| **Total, request → live confirmed** | **≈ 59 s** | demo ≈ 56 s, LABAK ≈ 78 s (bulk day) |

**Pointer-lag distribution** (141 releases with a measurement):

- **98** between 50 and 55 s: the edge held the old pointer, and the lag is the invalidation time.
- **8** under 5 s, at a median of ~18 hours since the tenant's previous release: the edge held no copy, so the first read went to the origin.
- **35** in between, all within ~1–2 minutes of the previous release: the new write landed while an earlier invalidation was already under way.

That shape is what an invalidation pipeline with a fixed delay produces. A TTL would spread lags evenly between 0 and 30 s.

**Tail: release 108 (DLD, 2026-12-03 08:04).** The pointer was fresh at the worker in 0.48 s. The live check still missed its 60 s window (`first_failed_at` = delivered + 60 s), and the sweep's retry confirmed it at **+163 s** (170 s for the editor). Releases 88, 89, 105 and 106 needed 19–24 s after notification for the same reason. Cause: the worker (Vercel fra1) and the DLD site (Vercel iad1) reach Storage through **different Cloudflare edges**, which invalidate at different moments. "Fresh at the worker" proves nothing about the site's edge. The single resend fires at write + 31 s (the `max-age=30` model), which is too early, and after it nothing is sent again.

**Bulk days** (DLD 2026-11-16, LABAK 2026-11-23): claims took a median of ~104 s. Those were onboarding imports drained by the sweep, one build per tenant at a time. That is not the editor path, so it is out of scope here; R11 covers the load side.

**HTTP probes** (anonymous, production, read-only):

| Request | `cf-cache-status` | Meaning |
|---|---|---|
| `GET …/object/public/delivery/demo/current.json` | MISS, then HIT | cached at the edge; `x-smart-cdn: true` |
| same with `?cb=<random>` | HIT | query strings are not part of the cache key, so they can't bust it |
| same with `cache-control: no-cache` request header | HIT | ignored |
| `GET https://<ref>.storage.supabase.co/…` (direct host) | MISS, then HIT | also cached |
| `GET …/media-public/…jpg` stored with `cache-control: no-cache` | MISS, then HIT | **Smart CDN caches even `no-cache` objects** |
| `HEAD …/current.json` | DYNAMIC | not cached (also documented), but has no body |
| `GET …/object/info/public/delivery/demo/current.json` | **DYNAMIC** | origin every time, ~140 ms from Iceland; returns the object row with `metadata` (user metadata) |
| `GET …/object/info/public/media-private/x.jpg` | refused (`NoSuchBucket`) | the public info route refuses private buckets |

storage-api source (`src/http/routes/object/getObjectInfo.ts`): `info/public` looks up the bucket, refuses anonymous callers on a non-public bucket, and returns the object's database row (`version`, `etag`, `user_metadata`, …) with `cache-control: private, no-cache`.

## 3. Root causes

1. **Confirmed, ~90% of the time:** Smart CDN invalidation of the overwritten `current.json` takes ~52.6 s. The worker rightly waits for it, because the site reads the pointer through the same CDN. `max-age=30` has no effect at the edge.
2. **Confirmed, the tail:** the freshness check is edge-local, and the resend is timed on the wrong model. A site behind another edge can miss the 60 s window, and the sweep then adds 1–2 minutes.
3. **Ruled out as material:** database persistence (claim < 0.5 s), validation and build (2–3 s), media copy (inside the build), webhook and revalidation (≪ 1 s), live-check timeout (it ends at success, typically 2–3 s), `POINTER_FRESH_MAX_MS` (never reached), the sweep fallback (not used on normal days).
4. **Minor:** the 2 s editor poll (about 1 s on average). The site's region (DLD and LABAK render in iad1 and read Storage in eu-west-1) adds a few hundred ms per regeneration. These are open in STATUS.md and are Einar's decision.

**Corrections to the preliminary findings.** "Delays exceeding 33 s despite a 30 s cache lifetime" is not a TTL anomaly. There is no TTL at the edge, and the steady state is 52–53 s. The 120 s cap and the 60 s live timeout are bounds, not delays. The fallback sweep matters only for the tail.

Docs vs observation: Supabase documents Smart CDN as "Pro Plan and above", yet this Free-plan project serves `x-smart-cdn: true`. A plan-dependent CDN mode is a risk in itself. The recommendation below works the same either way.

## 4. Alternatives

| # | Approach | Fixes the 52 s? | Cost / complexity | Verdict |
|---|---|---|---|---|
| A | Shorter timeouts or polls, or notify without waiting | No: the site still reads a stale pointer | none | Rejected: it hides the delay or fakes success |
| B | Upload the pointer with `no-cache` / `no-store` / `private` | Unlikely: `no-cache` objects are edge-cached (measured); `no-store` is untested and undocumented | trivial | Not a basis for a design; optional probe only |
| C | CDN purge API after each write | No: Pro plan only, and still "up to 60 s" | money + secret on another path | Rejected |
| D | Cache-busting query on the pointer URL | No: query strings are ignored (measured) | | Rejected |
| E | **Origin-read pointer via Storage's `info/public` route**, release in user metadata | **Yes**: measured uncached; the row is updated atomically by the upload | worker + SDK change, no infra, no keys on sites | **Recommended** |
| F | Database-backed pointer: an anon-callable `api` function over PostgREST | Yes | new anon grant on the boundary; sites need the publishable key; reads land on the database that saturated in R11; a new kind of public surface | Fallback if E fails |
| G | Pointer served by the CMS app (Vercel route) | Yes | sites would depend on CMS uptime, against §1.2 and §12 | Rejected |
| H | Vercel Edge Config, Blob or KV for the pointer | Partly: Blob is also CDN-cached; Edge Config needs per-site tokens | new service, secrets, quotas | Rejected |
| I | Supabase Realtime for editor status | Saves ≤ 1 s on average | websocket + RLS on Realtime | Not now; the 2 s poll with R11's backoff is enough |
| J | OpenTelemetry | Measurement only | dependency + exporter | Not needed: per-step timings on the release row cover it |
| K | Targeted Next.js revalidation (per-entry tags) | No: the render is already ~2 s; the pointer is the gate | SDK and site work | Later, if ever |

## 5. Recommended architecture

**The release number comes from the origin. The release content still comes from the CDN.**

- **Worker.** When it writes `current.json` (unchanged, kept for old SDKs), it also sets the object's user metadata to `{ format: 1, tenant, release, bundle }` in the same upload (storage-js `upload(…, { metadata })`). storage-api writes the object row, user metadata included, in one statement after the bytes are stored, and the bundle is written and verified before the pointer. So any release the info route names has a complete bundle behind it.
- **SDK** (`createCmsClient`). `getBundle()` reads `GET {deliveryBaseUrl-origin}/object/info/public/delivery/{tenant}/current.json` with the same Next.js fetch cache as today (tag `cms`, revalidate 3600; never `no-store`), validates `metadata` exactly as it validates the pointer today (format, tenant, safe integer release, `releases/{release}.json`), then reads the immutable bundle with `force-cache`. A bundle path is new for each release, so the CDN never holds a stale copy of it. If the info read fails (network error, timeout or non-200), it falls back to `current.json` through the CDN: today's behaviour, never older than what the CDN would give anyway. A successful but malformed answer is an error, as now.
- **Revalidation handler** answers `{ revalidated: true, pointer: "origin" }`. The worker now reads that JSON (≤ 1 KB, capped) and uses it to tell new sites from old ones. No migration and no new site record.
- **Worker delivery order.** Poll the **info route** (not the CDN URL) until it names release N. That normally takes one ~150 ms request, and it is the same read every new site makes, at any edge. Then notify. For a site that answers `pointer: "origin"`: run the live check as today. For an old site: the current CDN wait applies for that site only, followed by the fixed resend below.
- **Resend fix** (helps every site, the old ones included): while a page check keeps missing, resend at most every 10 s inside the window (up to 5 times), instead of one resend at write + 31 s. Replays are harmless by design (decision 50.5). This closes release 108's tail.
- **Unchanged:** immutable bundles, the pointer that never moves backwards (decision 37.1), one build per tenant, live confirmation by content hash, withdrawal checks, retries and alerts, 24 h exhaustion, sites depending only on public Storage, no keys on sites.

**Why this one.** It removes the 52 s at its cause (a mutable object behind an invalidating CDN) while keeping the mutable read tiny (a ~600-byte row), rare (once per tag expiry, not per visitor) and on infrastructure the sites already depend on. It needs no new service, grant, secret or cost. The proof of "Birt á vef" is unchanged, and the worker's freshness check becomes a check of exactly what sites read.

**Requirements check:** tenant isolation (public bucket, tenant-prefixed path, tenant field validated; private buckets refused); immutable releases and consistent snapshots (the bundle is still the unit); concurrency (monotonic pointer, metadata written with it); retries and recovery (unchanged; the resend fix improves them); live confirmation and withdrawal (unchanged proofs); site performance (unchanged per visitor; +1 origin read ≈ 150 ms per regeneration); compatibility (old SDKs keep working on today's path; new SDKs fall back to it).

## 6. Expected performance

| | Today | After phases 1–3 |
|---|---|---|
| Typical publish, request → „Birt á vef" (server) | ≈ 59 s | ≈ 0.4 + 0.8 + 2.4 + 0.2 + 2.7 ≈ **6.5 s** |
| What the editor sees (plus the poll) | ≈ 60 s | ≈ **7–8 s** |
| Tail (another edge, missed window) | up to ~170 s | bounded by the 60 s window, typically < 15 s |
| Old-SDK site (before its upgrade) | ≈ 59 s | ≈ 59 s, with the tail fixed |

Getting a text edit **under 5 s** then takes the two remaining seconds-sized items, each measured first (phase 5): the build's 2.4 s (per-step timings will show which round trips dominate), and site regeneration in iad1 against eu-west-1 Storage (moving DLD and LABAK to fra1/dub1, Einar's open decision). These are estimates from the measured steps, not a measurement of the new path. Phase 3 measures it on demo first.

## 7. Risks and compatibility

- **The info route as a delivery path.** It is a documented, public API (`storage.from().info()`), but Supabase built it for metadata, not hot reads. If Supabase ever cached it, the worker's check would show the lag again (as today) and the live check would still prove the truth: a slower publish, never a wrong one. If they rate-limited or removed it, the SDK fallback serves today's path. **Watch:** `releases.pointer_lag_ms` (now the info-route lag) and a daily probe of `cf-cache-status` in the sweep log.
- **Origin outage.** On info failure, sites fall back to the CDN pointer. The exposure is the same as today (spec §7.3 outage notes). A withdrawal is still proven only by the live check.
- **Metadata write.** It must be confirmed on the stack's storage-api (v1.82.1) and on production that `upload(…, { metadata, upsert: true })` replaces user metadata and that `info/public` returns it. The production probe showed `"metadata": {}` on the existing pointer, so the field is there and unused.
- **Old sites.** DLD's site and LABAK's `hub-integration` branch carry vendored SDK packs (decision 42.4). Nothing breaks before they upgrade; they just stay slow until then. Each upgrade is a deploy of a client site.
- **Boundary work.** `privileged/worker/*` and the SDK's reading path are boundary files: implementer, then the spec and security reviewers in parallel, then the quality reviewer. No migration is required. An optional `releases.timings jsonb` column (phase 0) would be one.
- **Spec amendments.** §7.2 (the pointer carries metadata; the CDN `max-age` is browser-only under Smart CDN), §7.3 (the read path), §7.4 (the resend schedule), §11 A6 (replaced by the measured Smart CDN behaviour), and decisions 48/49.1 noted as superseded in part.

## 8. Plan

| Phase | What | Review | Deploy | Done when |
|---|---|---|---|---|
| 0 | Per-step durations from `build-release.ts`'s `at()` and the delivery steps, in one log line per release (optionally stored on the release). Confirm the metadata round trip on a local stack slot. Optionally, with Einar's OK, a throwaway free Supabase project to probe Smart CDN with `no-store` (the only hosted test this plan would add; production stays untouched) | app logic | CMS | a release's log line shows each step's ms |
| 1 | Worker: write the pointer's user metadata; poll the info route; read the handler's reply; per-site old/new path; repeated resend | boundary | CMS (`production`) | unit + integration tests; on demo, the worker logs `pointer: origin` lag < 1 s |
| 2 | SDK 0.3.0: info read + fallback, handler capability; `next-compat` tests on 15 and 16; demo site upgraded in-repo | boundary | demo site | browser suite `publish` green; demo publish ≈ 6–8 s, measured over 10 publishes, each with its log line |
| 3 | DLD site, then LABAK branch: bump the vendored pack (`pnpm pack:sdk`), redeploy | site review | client sites (Einar) | `pointer_lag_ms` < 1 s and request → live median < 10 s on each tenant over a week |
| 4 | Remove the CDN wait for origin sites once every active site answers `pointer: "origin"`; keep the old path behind the handler reply. Amend the spec; editor changelog line in `docs/platform/STATUS.md` („Birt á vef" in seconds, not a minute) | docs + small worker change | CMS | |
| 5 | Measure-first trims: build round trips, site regions, the panel poll backoff from R11 (which also stops background tabs polling) | per item | | text edit < 5 s, if the numbers allow |

**Tests to add:** the metadata write and the info-route poll against the local stack (integration); SDK reading info, falling back on 5xx and timeout, refusing a foreign tenant or a malformed release, and never using `no-store`; handler reply shape; worker choosing the old or new path per site; the repeated resend's bound; a concurrency case where two releases' metadata writes keep the pointer monotonic; the §8.5 delivery suite unchanged and green.

**Rollout safety:** each phase is backward compatible. Phase 1 changes no site, and phase 2 sites fall back to today's path. Rollback is a revert of the CMS (sites ignore the metadata) or of a site's pack (it reads `current.json` again).

## Sources

- [Supabase Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn): "cached on the CDN for as long as possible"; invalidation "can take up to 60 seconds".
- [Supabase: Purge CDN Cache](https://supabase.com/docs/guides/storage/cdn/purge-cdn-cache): Pro plan; also up to 60 s.
- [Supabase KB: file not caching, `private, no-cache`](https://supabase.com/kb/troubleshooting/storage-file-not-caching): Smart CDN does not cache HEAD requests.
- `supabase/storage`, `src/http/routes/object/getObjectInfo.ts` (GitHub, read 2026-12-03).
