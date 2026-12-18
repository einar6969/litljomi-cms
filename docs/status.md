# Status

What is true now and no other source says: the clients, work that is prepared or parked, the open issues. This page is **rewritten, never added to**: when something changes, change its line; when it is over, take it out. What Git, GitHub, Vercel or Supabase already say isn't repeated here, only where to read it. When this is written, and what can't wait: [working.md](working.md), "Keeping the documentation". What happened is in [history.md](history.md) and in Git. Verify a fact at its source before acting on it.

## Production

| | |
|---|---|
| The CMS | `https://vefstjorn.is`, from the `production` branch. What is deployed: `git log -1 origin/production`; what is waiting: `git log origin/production..origin/main`; whether the deploy succeeded: Vercel |
| The database | Supabase `rwpgpfsmhhtimauvpoyt`, **production**, on Supabase Pro with Micro compute ([environment.md](environment.md), section 1). **The database is backed up daily; the files in Storage are not. No staging** (decision 74). What is applied: `supabase migration list`; it should equal `supabase/migrations/` at `origin/production` |
| The demo site | `https://demo.vefstjorn.is`, tenant `demo`: the agents' playground, and the place to try publishing on production ([environment.md](environment.md), section 1) |
| Configuration | [environment.md](environment.md) |

**Nothing out of the ordinary is known.** A state that those sources don't explain, such as a deploy stopped half-way, a suspended tenant or a safeguard that is off, is written here while it lasts.

## Clients

| Client | Tenant | Site | State | More |
|---|---|---|---|---|
| **DLD** (Dagný Land Design) | `dld` | `dld.is` | **Live on `dld.is` since 2026-12-16, and their editors publish here.** The CMS's three addresses are there since 15:07 UTC that day  „Tölfræði“, the site's figures from Litljómi's Umami (decision 100), is live for DLD alone since 2026-12-17: Umami user `vefstjorn` (view only) in team „Vefstjórn“, which holds only DLD's website, and its API key in Vercel's `UMAMI_API_KEY` (production). ⚠ Deleting that team in Umami deletes DLD's analytics. Since 2026-12-18 (#222, decision 101) the page's frame shows at once, the figures fill in (totals and chart first), and periods are held in the view's memory and read ahead. Measured on production that night: frame 0.2 s, totals 3.0–3.3 s, everything 5.5–5.7 s (before: 1.9 s if every Umami instance was warm, 9–10 s otherwise, which was the usual case), and every period change 1–4 ms. Umami runs on Vercel in Dublin since 2026-12-18; since #225 each period is one result, read when the page opens on it or the editor points at, focuses or chooses its tab, and a period not yet read keeps the one on screen until its figures arrive (placeholders after 0.4 s). Production, 2026-12-18: page warm 0.30–0.43 s (2.5 s on a fresh CMS deploy), an unread period 0.29–0.63 s, a held one 9–16 ms. **Requests per visit:** 5 to Umami for the period opened and 5 more for each other period the editor points at or opens (a look-only visit: 5, from 15). Einar wants scaling reassessed from actual usage as more tenants get it | [modules/dld/README.md](../modules/dld/README.md) |
| **LABAK** (Landssamband bakarameistara) | `labak` | `labak.litljomi.is` | Live from the CMS. No LABAK editor is invited: the email, the invitation and the walkthrough are on hold at Einar's word | [modules/labak/README.md](../modules/labak/README.md) |
| **TORT** (TORT lögmenn) | `tort` | `tort.litljomi.is` | **Onboarded: live from the CMS since 2026-12-15,** with 21 entries and 14 files. `noindex`, not launched. The firm's first editor was invited on 2026-12-16, with access from then (`provision editor`); whether they have signed in is read in Auth. **The rest of the handover is parked at Einar's word** (below) | [modules/tort/README.md](../modules/tort/README.md) |

Each README says where the client's workspace and site repository are. Client business, correspondence, handbooks and walkthroughs are tracked in the workspace, not here.

## Prepared and parked

What is being worked on now is in the open pull requests, and what is finished is under "Shipped initiatives" in [history.md](history.md). These wait, each on its own:

| What | State | Starts when |
|---|---|---|
| **Umami maintenance 1: retire Netlify and rotate the database password** (S37) | Approved by Einar 2026-12-18. Umami serves from Vercel (`litljomi-umami`) since 2026-12-18 ~03:00 UTC; the Netlify site `litljomi-analytics` is the untouched rollback. Steps: check Vercel has been stable (no ingestion gaps, CMS and dashboard fine); delete the Netlify site, which removes the readable copies of the secrets; Einar rotates the Supabase database password of `rtzefxbekbuhqjlveeyk` and enters the new `DATABASE_URL` (pooler, `connection_limit=5`) and `DIRECT_DATABASE_URL` in Vercel `litljomi-umami` and the dashboard's `litljomi-analytics`; redeploy both; verify ingestion, the CMS page and the dashboard | 2026-12-25, if Vercel has stayed stable |
| **Umami maintenance 2: rotate `APP_SECRET`** (S37) | Approved by Einar 2026-12-18 with its implications accepted: it signs logins (everyone signs in again; the dashboard re-logs itself), visit tokens (visits in progress restart) and share links (none exist), and salts visitor ids; API keys (the CMS's included) and stored data don't depend on it. Einar enters a new value (`openssl rand -hex 32`) in Vercel `litljomi-umami`, then redeploy; verify tracking, the CMS page and the dashboard | 2027-01-01 00:00 UTC, when visitor ids reset for the month anyway |
| **DLD's site on SDK 0.4.0** | TORT's and LABAK's sites and `demo` have it since 2026-12-15 (decision 96 and #201). Until DLD's does, a preview there follows later saves as everywhere, but one that has expired shows the published page, and one the CMS refuses fails on every page in that browser for up to ten minutes, with no way to leave it. Two lines and the new package ([operations.md](operations.md), section 2, „From 0.3.0 to 0.4.0“) | After DLD's launch, by Einar's word of 2026-12-15 |
| **TORT's handover** | Parked by Einar, 2026-12-15, but for the first editor's invitation, which he released and sent on 2026-12-16: the handbook, the contact form's mail settings, any other invitation, the walkthrough, deleting the site's older deployments, and the launch with the end of `noindex`. Tracked in TORT's workspace | Einar's word, for each |
| **S34,** limits on emailed links | A refined design, P2: [plans/link-verification.md](plans/link-verification.md) | Einar's word, after DLD's launch |
| **Media delivery** | Evidence gathered: [plans/media-delivery.md](plans/media-delivery.md) | Einar's word |
| **Account names** (#187) | Deployed. DLD's two editors were named on 2026-12-15 with `provision editor-name`, and Einar named his own account on the account page. An account without a name still shows „Aðgangur“ and „Góðan daginn.“ | Einar runs `provision editor-name` for any other account ([operations.md](operations.md), section 5), or its editor sets it on the account page |
| **Tenant brand marks** (#187) | Deployed. DLD's mark is live (#188). LABAK has none yet and keeps its initial, as does `demo` | Einar sends LABAK's SVG ([onboarding.md](onboarding.md), step 2, says what is needed); it goes in its module by pull request |
| R11 | Below | Einar's word |
| **Less operator work** (decision 97, item 9) | Looked into on 2026-12-15, nothing built: one command that connects a client's site, a read-only look at the facts before a deploy, and agents testing on a client's tenant before its launch | Einar's word, for each |

## Coming up

### DLD, after its launch

DLD launched on `dld.is` on 2026-12-16, and the CMS's addresses moved the same day ([history.md](history.md)). The preview address, `dld.litljomi.is`, was deleted that day on Einar's word, so the way back written for the move no longer applies.

**No run is recorded for this launch** of the checks under "To verify when the occasion comes" that name one, or of [environment.md](environment.md) section 4.

## Open issues

IDs are permanent: code, tests and migrations cite them. A closed issue leaves this page; what closed it is in [history.md](history.md). **P1** matters before more real use, **P2** before the platform grows, **P3** when convenient.

### Potential vulnerabilities

Reasoned from the code unless it says otherwise.

| ID | P | Issue | Next step |
|---|---|---|---|
| S34 | P2 | **An outsider can make emailed links fail some of the time.** The CMS server verifies them ([actions.ts](../apps/cms/src/app/auth/confirm/actions.ts)), so Auth's limit (30 at once, then one per 10 s) counts the server's address, not the visitor's. Reproduced on a disposable local server, 2026-12-11: 35 anonymous posts, and a valid invitation is called invalid; it works again shortly after. Production uses many addresses, so there it would be intermittent. The console's TOTP code isn't open to outsiders | Einar approves the design: [plans/link-verification.md](plans/link-verification.md) |
| S31 | P3 | Three narrow gaps in sign-in: a confirm link can replace a signed-in session without asking when that session's access has just expired, and the replaced session isn't revoked at Auth; if `/auth/refresh` hangs, the link's token hash stays in the browser's history; and signing out from a machine whose clock is well behind may not revoke the session | — |
| S21 | P2 | Signing out, or signing in with a password, doesn't revoke a pending link's session: it stays valid until it expires | Revoke it at Auth |
| S25 | P2 | A failed build's error message can quote a fragment of published text into `releases.error`, the audit log and perhaps the alert email. In the same way, the schema's message for a duplicate item key quotes the key as given (`packages/schema/src/fields/list.ts`), so a draft crafted outside the editor can put its text into `publish_requests.error` | Never let a message quote a payload |
| S30 | P3 | An oversized `next` in a link makes the browser drop the cookie that asks for a password. Only the link's holder can do it, to themselves | Cap `next` |
| — | P2 | **On Vercel, a site's 404 page and its `sitemap.xml` keep the content of the last deployment,** unless the site renders them on request. A footer's contact details stay on the 404 page after they are changed or withdrawn, and a sitemap keeps a withdrawn entry and lacks a new one. No live check looks at either. The cause and the remedy are in [operations.md](operations.md), section 2, Site 8c. Found and fixed on TORT's site on 2026-12-15. **LABAK's site has it:** that day its 404 page was from release 62 with the site on 82, and it has no sitemap. DLD's 404 page is prerendered too, by its own code, so it probably has it; neither it nor the demo site was checked live | The remedy in LABAK's site, and a look at the other two, each at Einar's word |
| — | P2 | **A site built soon after a withdrawal may start from the older release.** Next.js keeps fetched data in `.next/cache/fetch-cache` between builds, and the release pointer is cached there for up to an hour, so a new build can render content withdrawn meanwhile, until the next publish or the hourly refresh. Seen locally on TORT's site, 2026-12-15, whose `npm run build` now clears that folder. On Vercel, TORT's builds restored the earlier build cache (2026-12-15), the site's script cleared the folder after that, and the first read fetched anew; whether the restored cache held the folder wasn't visible. **Not checked for the other sites** | The same line in the other sites' build scripts ([operations.md](operations.md), section 2, Site 8d), at Einar's word |
| S36 | P3 | **„Tölfræði“ may keep showing figures it holds after the session changes without a sign-out.** The view forgets everything on „Skrá út“ in any tab (decision 101.1). A session that ends otherwise (expiry, revocation), followed by another user signing in from another tab, sends no such signal; the open view keeps what it holds (for at most two minutes without a request, and after that until a re-read the server refuses). Same browser only; nothing crosses the server's checks | Have sign-in announce itself too, or have the view listen to Auth's state |
| S37 | P2 | **Umami's production secrets were readable in Netlify.** The `dev` context of `DATABASE_URL`, `DIRECT_DATABASE_URL` and `APP_SECRET` on Netlify site `litljomi-analytics` holds them in plain form (only secret contexts are masked). Umami moved to Vercel on 2026-12-18 (project `litljomi-umami`, Sensitive variables); Netlify stays untouched as the rollback until 2026-12-25 | After 2026-12-25: delete the Netlify site, then Einar rotates the database password (Vercel `litljomi-umami` and `litljomi-analytics` read it). `APP_SECRET`: rotate at a month's start (2027-01-01 00:00 UTC), when visitor salts turn anyway: it also signs logins (everyone signs in again; the Analytics dashboard re-logs itself), visit tokens (open visits restart) and share links (none exist); API keys and stored data don't depend on it |
| S38 | P3 | **Umami's admin account has no second factor:** two-factor sign-in is unavailable until `TWO_FACTOR_ENCRYPTION_KEY` is set on Vercel (`litljomi-umami`) (U7, deferred 2026-12-17) | Einar sets the key and enrols the admin account; a separate task |
| S19 | **P1** | Cloud sessions, if used again, hold connectors to hosted systems, kept in check only by instruction | Einar decides before they are used |

### Confirmed defects and weaknesses

| ID | P | Issue | Next step |
|---|---|---|---|
| — | P3 | **DLD's „Stakar myndir“ is previewed on the home page only,** also when the Um okkur image is what changed. The draft does show on Um okkur once the preview is open. A publish is confirmed on both pages | Deferred by Einar, 2026-12-16: whether a preview may open another page than the first its checks name changes a Guarantee (§7.5) |
| — | P3 | **The token route makes a preview of two drafts that can't be published:** one that lacks only its address, and one that links to an unpublished entry. It runs the publish validator, as §7.5 says, but publishing also checks these two, outside the validator. Read in the code on 2026-12-15; in November both were seen to end on the site's error page, which isn't tried again since. Kept apart from R21 by Einar | Einar's word: check them in the token route, or say in §7.5 what the validator doesn't cover |
| S23 | P2 | After a newer release, a *replaced* image isn't checked again on the site, as a withdrawn entry is | — |
| — | P3 | „Endurheimta“ on the version that is live leaves „Óbirtar breytingar“ in some cases, and replacing a main image keeps the previous file's alt text. Seen 2026-11-23; check both again, since the status rule changed on 2026-12-03 | — |
| — | P3 | An entry published again before the sweep checked it on a new site keeps a `site_entry_checks` row `pending` for good. Harmless. The row of 2026-11-23 stays untouched (decision 79) | — |
| — | P3 | `import` with a report path in a missing folder fails at its very end; everything before it has completed, and a rerun writes the report | — |
| — | P3 | **Two traps in the release procedure** ([operations.md](operations.md), section 8), met on 2026-12-16. The query that reads the sweep from Supabase's logs counts a `204` as `not_ok`, and `worker_finish_release` answers `204` each time a release is finished: a publish during the check looks like a failure. And in zsh `"$SHA:refs/heads/production"` loses the `:r` (a modifier), so the push fails; the commit written out, as the procedure has it, or `${SHA}` works | Count every `2xx` as ok, and say the second in a line, with the next change to the procedure |
| R6, R9 | P3 | Flaky or order-dependent tests: the first `pipeline.integration.test.ts` test on a second run without `pnpm db:reset` (the fake site gets no hit), "publishing for real" in `design.spec.ts`, the rich-text link input in `links.spec.ts` (failed once in the full browser suite on 2026-12-14, the link not found in the text; passed three runs of its own), and two integration tests that need `pnpm db:reset` after the browser suite. „stays linear on …“ in the SDK's `parse-markers.test.ts` compares times: it failed once in CI (2026-11-12), and on a deliberately overloaded machine (2026-12-15) | — |
| — | P3 | **A failed live check can record `timeout` in place of its real reason,** such as `stale_hash`. Node can fire a timer just before its time, so one more look begins as the window closes and is never made. Rare, and only the recorded reason is affected, never whether the content was confirmed. Reproduced locally, 2026-12-15 | End the window with its last wait (`live-check.ts`), with the next change to the worker |

### Acknowledged limitations

Known, and accepted or bounded. Not work unless something changes.

| ID | Limitation | Accepted in |
|---|---|---|
| R2 | The files in Storage have no backup: a lost original can't be restored. The database can be, to its last daily backup; what was lost is taken from a copy where possible, and a restore of the whole project is the last resort (R18 below). No staging: migrations and Auth changes go straight to production after a local rehearsal. Revisit as more content of value arrives | Decision 74 |
| R18 | **The way back from a backup has been rehearsed on a local stack only** ([operations.md](operations.md), section 7; the evidence is in [history.md](history.md)), **and no whole-project restore into production is run until Einar ends that rule.** Not known: how long a restore takes, how long the sites are exposed before they are held, and whether the hosted roles may run every statement. No copy of clients' data is kept outside Supabase, so if the database is lost and can't be read, up to a day is gone, and a withdrawal nobody remembers is caught only by comparing with the sites | Decision 86 |
| R5 | One maintainer, and one machine that holds the production keys | — |
| S24 | GitHub refuses a force-push to `main`, or its deletion, only while the repository is public or on GitHub Pro. It never protects `production`, and never stops a direct push to either. `main-guard` raises an alert after the fact, for `main` | Einar, 2026-12-11; decision 97 |
| — | An outage of the database or the sweep shorter than about ten minutes raises no email: it is only in Vercel's log | Decision 88 |
| S26, S28 | No CAPTCHA and no account lockout; guesses spread over many addresses are unlimited; TOTP has only Auth's rate limit, whose hosted value isn't shown | Decisions 62, 72, 72.4 |
| — | Auth's `/otp` endpoint reveals whether an address has an account | Decision 38 |
| — | Someone who knows an editor's address can keep replacing that person's reset link, and use up the 100 emails an hour all tenants share. Read in Auth's code, not tried | Decision 72 (no CAPTCHA), confirmed by Einar, 2026-12-11 |
| — | A signed-in editor can slow the editor for others with a heavy filter, for up to 3 s at a time | Decision 67 |
| — | An agent with repository and CLI access can reach production | Decisions 65, 75 |
| — | Suspending a tenant before withdrawn content has left public storage keeps it public | Operations, section 5 |
| — | Changes to `platform_admins` aren't audited | — |
| — | Client sites have no CI, so a break between the SDK and a module shows at build time or in the live check | — |
| — | An editor with many images (DLD's „Forsíða“, twelve) shows them all 0.9–1.6 s after the click, and an occasional click takes 0.7–0.9 s, unexplained | Einar, 2026-12-11 |
| B5 | Four fallback cases are proven locally only | Decision 52 |
| — | Review findings from November, rated Minor and **not checked again since**: `next/image` may cache signed draft media for hours; signed upload addresses outlive a revocation; sign-in has no session time limit; no automated dependency updates. The full lists: `docs-1.0:docs/verification/m5-review.md`, `docs-1.0:docs/execution/deferred-minors.md`, `docs-1.0:docs/plans/2026-12-08-publish-latency-closure.md` §8 | Decisions 69, 79 |

### Not built

Ideas and deferred work. Each starts only at Einar's word.

| ID | What | Note |
|---|---|---|
| B3 | **Media delivery:** image sizes, caching, traffic and indexing, with a web-sized public copy of each image | A future initiative of its own: [plans/media-delivery.md](plans/media-delivery.md) |
| B2 | A corrected caption or focal point reaching the site without a publish | It touches the most delicate part of publishing |
| B5, B6 | Tags and folders in the library | The same design, §7. Documents (B4) are built for PDFs: decision 90 |
| A5 | Moving a site to another address, or retiring it, without SQL | DLD's move to `dld.is` was one SQL statement, 2026-12-16: `git show 647cb3cf:docs/plans/dld-address.md` (its way back needs the old address, which is deleted) |
| A9 | The editor in a second language | Only if a client asks |
| — | Links to other entries in rich text, in the editor | The format has them |
| B12 | An export of a tenant | Would reopen decisions 55 and 56. Offboarding a client needs it |
| R11 | Fewer releases in a burst, a retry of the snapshot step | **The status reads were made cheaper on 2026-12-11** (#151): the tenant-wide read of `api.publication_status` takes about 10 ms for DLD, from 313. One entry's read is unchanged (28–100 ms). The larger database came with Micro the same day. The burst is mostly handled by the follow-on build (#139). **Still deferred.** If the Postgres log shows `canceling statement due to statement timeout` again, read which statement it was first. Evidence: `docs-1.0:docs/platform/STATUS.md`, "Follow-up: release 52's snapshot timeout" |
| R10 | Browser tests against the hosted project | None exist |
| R14 | An audit of what to build and what to adopt from open source | An initiative of its own (decision 79) |
| — | `migrate-drafts --local`; a separate staging project; moving one tenant to its own database | The last needs the tenant resolver that was never built (architecture §11.2) |

### To verify when the occasion comes

- **B4, the sites with the CMS down:** proven on the hosted project once, in November. Repeat before a client's launch.
- **B6, before a launch:** an email change confirmed by both addresses on the hosted project; an image answering 404 before publication and 200 after; the DMARC record.
- **The verification of [environment.md](environment.md) section 4:** no full run is recorded since the link lifetime changed on 2026-11-17.
- **The editor in Firefox,** and preview in a new tab in Safari and Firefox, haven't been tried. The current editor passed keyboard, pointer, a refusal, a publish and a withdrawal at 1440 and 375 px in WebKit (Playwright's, 2026-12-14), and so did the library and the picker (the detail sheet, selection, the delete dialogs and focus, touch included), the dialogs, account and sign-in. Playwright's Firefox build still would not start on this Mac (2026-12-14), so none of it has run in Firefox.
