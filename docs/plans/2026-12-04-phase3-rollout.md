# Publish latency, Phase 3: SDK 0.3.0 on DLD and LABAK (plan for approval)

| | |
|---|---|
| Date | 2026-12-04 |
| Status | **Approved by Einar on 2026-12-04 (fra1 via `vercel.json`, after the SDK rollout; no client notification). DLD and LABAK done and verified, SDK 0.3.0 and functions in `fra1` (§9). Acceptance monitoring stays open for both tenants, as an operational follow-up (`docs/king/OPEN-ISSUES.md`, R12). The latency initiative closed on 2026-12-04 (decision 77), was reopened for Phase 5, and closed on 2026-12-08 (decision 78).** |
| Parent | `docs/plans/2026-12-03-publish-latency.md` (§8 Phase 3, §9 Phase 2 results) |
| Evidence | Fresh clones of `einar6969/dld` (`main` `8238bca`) and `einar6969/landssamband-bakarameistara` (`main` `f9d1fab`); Vercel project settings (API, read-only); production database (read-only); a dry-run upgrade of both sites in throwaway clones (below) |

## 1. What each site has today

| | DLD | LABAK |
|---|---|---|
| Repository, deploy | `einar6969/dld`; every push to `main` deploys Vercel project `dld` → dld.litljomi.is | `einar6969/landssamband-bakarameistara`; every push to `main` deploys `landssamband-bakarameistara` → labak.litljomi.is (staging; labak.is is still the old site) |
| Next.js | 16.4.6 | 16.4.6 (Node 22 from `engines`) |
| Vendored | `@litljomi/cms-sdk` **0.2.3**, rich-text 0.2.2 (`vendor/`, from Hub `67acb88`) | `@litljomi/cms-sdk` **0.2.4** (0.2.3 plus a version number), rich-text 0.2.2 (from Hub `0e74e02`) |
| SDK use | One `createCmsClient` wrapper (`src/data/source/cms-client.ts`), copied from the demo site; `createRevalidateHandler` in `/api/cms/revalidate`. `src/proxy.ts` reads `/api/slugs`, which is built from the SDK's bundle and refreshed by the same webhook | The same wrapper (`src/core/data/source/cms-client.ts`) and revalidation route |
| `CMS_DELIVERY_BASE_URL` | Documented as `https://<ref>.supabase.co/storage/v1/object/public/delivery`, the form SDK 0.3.0 derives the origin route from | Same |
| Function region | `iad1` (project default; `vercel.json` has only a header) | `iad1` (project default; no `vercel.json`) |
| Publish time now | median 59.4 s, p90 61.2 s (92 editor publishes, 14 days); the live check after notifying takes 2.7 s | median 74.5 s (13 publishes, 2026-11-23); live check 3.0 s |

Nothing in either site reads `current.json`, Storage or the Hub outside the SDK. Neither uses `unstable_cache` or `'use cache'`.

## 2. The upgrade, and what the dry run showed

Each site's own procedure (DLD README, "Refreshing the packages and the types"; LABAK README, "Content sources"):

1. From the Hub's `main`: `pnpm pack:sdk <site>/vendor`.
2. In the site: `package.json` points at `vendor/litljomi-cms-sdk-0.3.0.tgz`, `git rm` the old tarball, `npm install`.
3. Run `tsc --noEmit`, the site's tests and a build with the CMS variables set.
4. Commit `vendor/`, `package.json` and the lockfile together.

**Dry run** (2026-12-04, throwaway clones, nothing pushed):
- rich-text 0.2.2 packs byte-identically from today's `main` (same SHA-256 as both vendored files), so only the SDK changes.
- `gen-types --module dld` and `--module labak` produce files identical to each site's `src/types/cms.ts`, so the types don't change.
- The lockfile changes 4 lines in each site (the SDK entry only).
- Typecheck clean, site tests pass (DLD 98, LABAK 51), and production builds succeed against the live public delivery data.
- **Route rendering modes are identical before and after** (DLD 14 routes, LABAK 13; nothing static became dynamic).

The SDK's public API is unchanged apart from one added export (`REVALIDATE_POINTER`), so no site code changes. **Each site's change is 4 files: the new tarball, the manifest, `package.json`, the lockfile.**

## 3. Compatibility

- **The CMS already handles both SDKs** (Phase 1b). A site on 0.2.x keeps the CDN path; a site on 0.3.0 answers `pointer: "origin"` and is confirmed without the CDN wait. No CMS change and no migration is needed.
- **The base URL** must be the Supabase public delivery URL, as both sites document. If it were anything else, the site would still read the CDN pointer and be slower, never wrong (§4.5 of the parent plan). The first publish after deploy shows which: a live check passing in seconds, with no resend, means the origin route is in use. *(Corrected at closure, 2026-12-08: such a site's webhook still answers `origin`, so the worker does not wait for the CDN for it, and its publishes show live not confirmed until a sweep retry passes. Never wrong, but not only slower: spec §7.3.)*
- **Failure behaviour changes in one way** (accepted in Phase 2, parent §4.3). If Storage's origin is down, a page never rendered before answers 500, where 0.2.x might have rendered it from CDN copies. Rendered pages keep serving. For DLD, a slug published after the last build and never visited is such a page.
- **Preview** (draft mode) is unchanged: it reads the CMS's preview endpoint, as before.

## 4. Sequence (DLD, then LABAK)

Per site, on Einar's word for that site:

| Step | What | Who |
|---|---|---|
| 1 | Branch `cms/sdk-0-3-0` from the site's latest `main`. Apply §2's steps, re-run its checks, and diff the route table against `main`'s | coordinator |
| 2 | Push the branch. Vercel builds a Preview (the CMS variables are set for Preview); check it is Ready and its pages answer 200 | coordinator |
| 3 | One independent review of the 4-file change (the site-change rule used for DLD's SDK 0.2.3 upgrade): the vendored tarball matches the manifest and the Hub's pack, no other file changes, and the checks were run | reviewer agent |
| 4 | Rollback tag `pre-sdk-0-3-0-2026-12` on the current `main`, then merge to `main` (fast-forward or merge commit, as the site's history does). Vercel deploys production | coordinator, on Einar's word |
| 5 | Verify (§5) | coordinator |
| 6 | Hub records: deploy-log row and an editor changelog line in `docs/platform/STATUS.md` ("DLD: „Birt á vef“ in seconds"); the site's STATUS (`docs/clients/<site>/STATUS.md`) | coordinator |

**DLD first, as asked.** DLD has active editors, so its gain is real at once. LABAK follows once DLD's acceptance holds; it is a staging site with less traffic. Deploy DLD outside its editors' working hours: over the last 21 days their publishes ran from about 07:00 to 19:00 UTC, busiest at 17–18 UTC, so deploy after 20:00 or before 07:00 UTC.

## 5. Verification and acceptance

**At deploy:**
- Vercel production is Ready on the merge commit.
- The site's pages answer 200: DLD `/`, `/thjonusta`, a `/verk/<slug>`, a `/frettir/<slug>`; LABAK `/`, `/frettir`, `/um-felagid`.
- Each carries the current `cms-release`.
- No runtime error in the first hour.

**Publishes** (needs an editor's session; Einar's choice):
- **(a) Recommended:** 3 republishes of unchanged entries per site, in the browser pane with Einar signed in. They create releases with no content change, which the editors may see as a newer "Síðast birt".
- **(b)** Wait for the editors' own publishes.

Each publish must show:
- `[cms-worker] origin pointer` fresh with the release in `metadataRelease`;
- `live check` with `pointer: "origin"`, ok, and no `renotify`;
- `notify_attempts` 1 and `first_failed_at` null.

**Withdrawals** were proven on the demo site (Phase 2: two withdrawals, 404 and no marker). On the client sites I don't propose a test withdrawal of real content. The first natural withdrawal on each site is checked with the same query, and a test entry is possible only on Einar's word.

**Acceptance per tenant** (parent §8):
- Over the first week, or the first 10 editor publishes: request → live median ≤ 10 s and p90 ≤ 15 s.
- Zero `live_not_confirmed` caused by pointer staleness.
- Withdrawals confirmed.

**Expected:** about 6 s in `iad1`. That's delivered ~2.4 s + origin ~0.6 s + notify ~0.4 s + the site's live check ~2.7 s, the last two as measured for DLD now.

## 6. Rollback

- **Fastest:** in Vercel, promote the previous production deployment (seconds, no code). Then revert the merge on `main` (a new commit) so the next push doesn't redeploy 0.3.0.
- **By git:** revert the merge commit; Vercel redeploys 0.2.x. The tag `pre-sdk-0-3-0-2026-12` marks the point.
- **Effect:** the site stops answering `origin`, and the CMS goes back to the CDN path for it at once (about a minute per publish, as today). No CMS change, no data change.
- **Not to roll back** while any site runs 0.3.0: the CMS's metadata write (Phase 1a). See the parent plan §4.5 and Einar's note on the per-instance guard. *(Clarified at closure, 2026-12-08: a rollback of the metadata write is possible and safe, only slow. SDK 0.3.0 then reads the CDN pointer for every publish, and its per-instance guard fails a render, keeping the last good page, rather than accept a CDN pointer older than one it already read from the origin. The parent plan's "yes, slow; guarded" is the accurate summary. The note referred to is not recorded elsewhere.)*

## 7. Separate optimization: functions in Frankfurt

**Why it helps.** A publish ends with the site regenerating its pages: Next.js reads the origin route and the bundle from Supabase Storage (eu-west-1, Ireland), renders, and answers the CMS's live check (the CMS runs in fra1). From `iad1`, each Storage read crosses the Atlantic, and so does each live-check fetch.
- The demo site in fra1 confirms in 0.4–1.4 s after notification; DLD in iad1 takes 2.7 s.
- **Expected after the move:** publishes about 1.5–2 s faster (≈ 4 s instead of ≈ 6 s), and faster cache misses for visitors (Iceland and Europe), since uncached renders run nearer them and nearer Storage.
- Cached pages are served from Vercel's edge as before, so the move changes nothing for them.

**fra1 or dub1.** `dub1` (Dublin) sits beside Supabase's eu-west-1, and `fra1` beside the CMS. The difference is a few tens of milliseconds per read, far below the seconds measured here. **fra1 is recommended:** it matches the CMS, the demo site and the onboarding runbook (§2, 11a), so all Litljómi functions share one region.

**How.**
- **Recommended:** `"regions": ["fra1"]` in each site's `vercel.json` (DLD: one key added to the existing file; LABAK: a new three-line file). It's versioned, reviewable, and reverted like any commit.
- **Alternative:** the project setting (Settings → Functions → Region), with no code change, but it's account configuration, so it's Einar's to change.
- No cost change. Nothing region-specific in either site (no crons; no region-bound services; images are optimized by Vercel either way).

**Measured on its own:**
- Only after Phase 3 has met its acceptance on that site, with at least 10 publishes on 0.3.0 in iad1 as the before.
- Then one deploy with only the region change, and the same metrics over the next 10 publishes: request → live, the live check after notify, origin lag.
- Also, once each before and after: the time to first byte of one forced regeneration of a large page (DLD `/verk`, LABAK `/frettir`) right after a publish.
- **Rollback:** revert the commit, or the project setting.

## 8. For Einar to decide

1. Approve Phase 3 for DLD (steps 1–6), then LABAK after DLD's acceptance.
2. Verification publishes: (a) 3 unchanged republishes per site with you signed in, or (b) natural publishes only.
3. The region move as a separate step after Phase 3: approve fra1 via `vercel.json`, or prefer the project setting, or dub1.
4. Whether DLD's editors are told anything (no text or control changes; publishing just gets faster). A message to the client is yours to send.

## 9. Progress

**DLD, 2026-12-04:**
- Branch `cms/sdk-0-3-0` `f5419dc` touches exactly the 4 intended paths. Checksums match the manifest, typecheck is clean, `test:cms` passes 98, the build passes, and all 14 routes keep their rendering mode.
- Independent review: PASS `f5419dc`.
- Tag `pre-sdk-0-3-0-2026-12` → `8238bca`; merge `82094a7` pushed at 01:48:10 UTC; Vercel production Ready at 01:48:38. Pages answer 200 on the current release.
- The Preview build was Ready but behind Vercel's deployment protection, so it wasn't fetched. That would have meant creating a share link.

| Republish (unchanged) | Release | Delivered (s) | Notified (s) | Live (s) | Origin lag (ms) | Live check after notify (s) |
|---|---|---|---|---|---|---|
| „Landmannalaugar“ | 139 | 2.70 | 3.32 | **10.86** | 352 | 7.53 (cold function on the new deployment) |
| „Laugavegur“ | 140 | 2.12 | 2.54 | **5.42** | 466 | 2.90 |
| „Norrænahúsið“ | 141 | 2.84 | 3.23 | **5.19** | 432 | 1.95 |

- All three answered `pointer: "origin"`, with one notification, no resend and no failure.
- The CDN, still measured in the background, served these releases 20–52 s after the write, with nothing waiting on it.
- **Before:** median 59.4 s, p90 61.2 s.
- **Acceptance** (first week or first 10 editor publishes: median ≤ 10 s, p90 ≤ 15 s, no staleness failures) is measured on DLD's editors' own publishes from here.

**LABAK, 2026-12-04:**
- Branch `cms/sdk-0-3-0` `bfe0016` touches the same 4 paths. Checksums match the manifest, typecheck is clean, the tests pass 51, lint and the build pass, and all 13 routes keep their rendering mode.
- No branch preview: the Vercel project's Ignored Build Step builds `main` only, by design.
- Independent review: PASS `bfe0016`.
- Tag `pre-sdk-0-3-0-2026-12` → `f9d1fab`; merge `996e41a` pushed at 01:54:29 UTC; production Ready at 01:55:04. `/`, `/frettir`, `/um-felagid`, `/kaka-arsins` and the articles answer 200.

| Republish (unchanged) | Release | Delivered (s) | Notified (s) | Origin lag (ms) | Result |
|---|---|---|---|---|---|
| `nemakeppni-2017` | 57 | 6.11 | 7.09 | 868 | not confirmed: only `/frettir`, `marker_missing` |
| `adalfundur-labak-2017` | 58 | 11.97 | 12.59 | 716 | the same |
| `kona-i-stjorn-labak-2017` | 59 | 11.42 | 12.20 | 784 | the same |

**What works:**
- The site answered `pointer: "origin"`.
- The origin route named each release within 0.9 s.
- Every check but one passed, the articles' own pages included. So the SDK path works on LABAK.

**What fails is older than this work: the CMS's LABAK module and the site disagree about `/frettir`.**
- The module checks `/frettir` for every news item (`modules/labak/src/index.ts`, the news `checks`).
- Since the site's commit `14f6cc6` (2026-11-23 12:57 UTC), `/frettir` shows only the newest twelve; the rest are on `/frettir/sida/<n>` (`src/core/data/news/pagination.ts`). `nemakeppni-2017` is on `/frettir/sida/6`.
- LABAK's last publishes before today were at 07:32 that morning, so nothing exercised the mismatch until now.
- Any publish of a news item older than the newest twelve misses its listing check, whichever SDK the site runs. The three deliveries retry on M3-02's schedule and alert after 24 hours.
- The pages themselves are right.

**Proposed fix, for Einar's word (Hub, app logic: implementer and one combined review):**
- In the module, the listing check uses the page the item is on, `newsPageHref(Math.floor(position / 12) + 1)`, from the release's order. The module already uses that position for the home page. For a withdrawal, the position in the previous release is used.
- It mirrors the site's `NEWS_PAGE_SIZE`.
- After the CMS deploy, the sweep's retries of 57–59 recompute their checks and should confirm.

**Builds were slower on LABAK** (3.7–7.8 s): the snapshot took 1.0–3.6 s and the media record 0.3–1.6 s while three deliveries overlapped. This is input for Phase 5. Functions stay in `iad1` for both sites, as asked.

**LABAK, the listing fix and the baseline (2026-12-04):**
- #128 (CMS `eb36802`, deployed 02:33 UTC) makes the module check the article's page of `/frettir`, in the site's order with its imported same-day pairs. For a moved article it adds absent checks on the page it left (where that page still exists) and on `/`. For a withdrawal it checks absent on the page it was on, or the last page when that one is gone.
  - Combined review: PASS. CI green after the integration tests' fake LABAK sites were made to paginate too.
  - Cross-checked live: 64 of 64 articles on the computed page.
- **Releases 57–59 stay not confirmed as records.** 57 and 58 were superseded by 59, and on Einar's word 59's 03:31 retry wasn't waited for. The republishes below superseded it, so no record was altered by hand. Their articles are confirmed through releases 60–62.

| Sequential republish (unchanged, no overlap) | Release | Delivered (s) | Notified (s) | Live (s) | Origin lag (ms) | Live check after notify (s) |
|---|---|---|---|---|---|---|
| `nemakeppni-2017` (`/frettir/sida/6`) | 60 | 3.30 | 3.74 | **5.75** | 413 | 2.05 |
| `adalfundur-labak-2017` | 61 | 3.60 | 4.02 | **5.96** | 401 | 1.99 |
| `kona-i-stjorn-labak-2017` (`/frettir/sida/5`) | 62 | 2.77 | 3.21 | **5.41** | 610 | 2.16 |

- Builds took 1.96–2.93 s with no overlap, against 3.7–7.8 s when three overlapped earlier.
- **Before:** LABAK median 74.5 s.
- **Baseline for the Frankfurt step (both sites in `iad1`):** DLD warm republishes 5.2–5.4 s, LABAK 5.4–6.0 s, with the live check after notify at 1.95–2.9 s.

**Frankfurt (fra1), 2026-12-04** (Einar: "fra1 in vercel.json … separate, independently reversible commit"; the three-publish baselines approved in place of ten natural publishes):

| | DLD | LABAK |
|---|---|---|
| Commit | `2150db6`: `"regions": ["fra1"]` added to `vercel.json`. Review: PASS | `b047d84`: a new `vercel.json` with only that key, plus the README's one sentence. Review: PASS |
| Merge, deploy | `e5f0c8d`, pushed 03:14:44 UTC; Ready 03:15:08 | `e9b2ef1`, pushed 03:18:12 UTC; Ready 03:18:36 |
| Rollback | tag `pre-fra1-2026-12` → `82094a7`, or revert `2150db6` | tag `pre-fra1-2026-12` → `996e41a`, or revert `b047d84` |
| Effective region | Deployment `regions: ['fra1']`; `x-vercel-id` on the function routes `fra1::fra1::…` (was `fra1::iad1::…`) | the same |
| Pages | `/`, `/thjonusta`, `/verk`, a project, `/frettir`, `/um-okkur`: 200, release 141, `x-vercel-cache: PRERENDER`; `/api/slugs` `HIT` | `/`, `/frettir`, `/frettir/sida/5`, an article, `/um-felagid`, `/kaka-arsins`, `/hafa-samband`: 200, release 62, `PRERENDER` |

| Sequential unchanged republish | Release | Live (s) | Live check after notify (s) | Notify (ms) |
|---|---|---|---|---|
| DLD „Landmannalaugar“ (cold: first after the deploy) | 142 | **6.04** | 1.79 | 269 |
| DLD „Laugavegur“ (warm) | 143 | **3.60** | 1.19 | 92 |
| DLD „Norrænahúsið“ (warm) | 144 | **4.01** | 0.99 | 77 |
| LABAK `nemakeppni-2017` (cold: first after the deploy) | 63 | **3.72** | 1.26 | 293 |
| LABAK `adalfundur-labak-2017` (warm) | 64 | **4.26** | 1.24 | 123 |
| LABAK `kona-i-stjorn-labak-2017` (warm) | 65 | **3.07** | 0.61 | 95 |

All six had one notification, no resend and no failure, and the site answered `pointer: "origin"`.
