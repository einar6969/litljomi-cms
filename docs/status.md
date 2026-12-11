# Status

What is true now: production, the clients, the work in progress and the open issues. This page is **rewritten, never added to**: when something changes, change its line; when it is over, take it out. What happened is in [history.md](history.md) and in Git. Verify a fact at its source before acting on it: GitHub, Vercel and Supabase are the evidence, this is the summary.

## Production

| | |
|---|---|
| The CMS | `https://vefstjorn.is`, from the `production` branch. What is deployed: `git log -1 origin/production`; what is waiting: `git log origin/production..origin/main` |
| The database | Supabase `rwpgpfsmhhtimauvpoyt`, **production**, Free plan. **No backups and no staging** (decision 74). The applied migrations should equal `supabase/migrations/` (`supabase migration list`) |
| The demo site | `https://demo.vefstjorn.is`, tenant `demo`: the place to try publishing on production |
| Configuration | [environment.md](environment.md) |

Last compared with the live systems on 2026-12-11: no difference, and nothing waiting to be deployed but documentation.

## Clients

| Client | Tenant | Site | State | More |
|---|---|---|---|---|
| **DLD** (Dagný Land Design) | `dld` | `dld.litljomi.is` | **Their editors publish here.** `dld.is` still serves their old WordPress site; the launch there is planned for 14–18 December 2026 | [modules/dld/README.md](../modules/dld/README.md) |
| **LABAK** (Landssamband bakarameistara) | `labak` | `labak.litljomi.is` | Live from the CMS. No LABAK editor is invited: the email, the invitation and the walkthrough are on hold at Einar's word | [modules/labak/README.md](../modules/labak/README.md) |

Each README says where the client's workspace and site repository are. Client business, correspondence, handbooks and walkthroughs are tracked in the workspace, not here.

## In progress

**Platform readiness** (Einar, 2026-12-11). Nothing of it is deployed.

| What | State | Needs Einar |
|---|---|---|
| **S35,** metadata in published images | The fix and the clean-up are in pull request #145 | The wording of decision 82, the deploy, then the clean-up of live files |
| **A5,** the CMS's addresses for DLD | Rehearsed: [plans/dld-address.md](plans/dld-address.md) | His approval of the run, once `dld.is` serves the site |
| **S34,** limits on emailed links | A design: [plans/link-verification.md](plans/link-verification.md). Not before DLD's launch | Approval of the design |
| **Supabase Pro** | Below | The upgrade, before DLD's launch |

**Media delivery** is a future initiative, gathered in [plans/media-delivery.md](plans/media-delivery.md) and not started. R15, R16 and R17 are future improvements, independent of each other.

## Coming up

### Supabase Pro

**The project is over the Free plan's storage:** 1.69 GB in files against 1 GB (read in Storage, 2026-12-11), growing by about half a gigabyte a week. Traffic is probably over too: by the logs, about 1.7 GB of images were sent in the 24 hours to 2026-12-11 05:30 UTC (an estimate, files times requests), against 5 GB cached and 5 GB uncached a month. No warning about this organisation was found in the `einsi@` mailbox; Supabase's own usage page needs Einar's sign-in and wasn't read. An organisation that stays over can be paused, made read-only or answered with 402 on every request, **images included**. Supabase does do it: another organisation on the same account had its requests dropped for quota in May, June, July and August 2026, about a month after its first warning. Einar has decided in principle to upgrade, and does it himself. **The organisation to upgrade is „Litljómi“ (`puvjgfuyrfuxokpxraqy`), not „einsi@litljomi.is's Org“.**

With the upgrade:

1. **Leave the spend cap on.** It covers storage, traffic and image transformations.
2. **Turn image transformations off** in Storage's settings. Pro turns on a public address that resizes any public image, billed past 100 source images a month; nothing here uses it.
3. **Compute** stays at its present size, billed as Micro and covered by the included credit, until it is raised to Micro by hand, which restarts the database.
4. **The CDN changes by itself** (Smart CDN): it drops a changed or deleted file within about a minute. Publish once on `demo` afterwards and see „Birt á vef“.
5. **Daily backups begin,** kept 7 days: the database only, **not the files in Storage.** Then R2 below, [environment.md](environment.md) section 1, the architecture's §2.2 and §8.4, and [operations.md](operations.md) section 7 are brought up to date.

### DLD's move to `dld.is`

Planned for 14–18 December 2026, and run from DLD's workspace (`docs/go-live-checklist.md`, LB-7, LB-8). **The Hub's part is one SQL statement,** with its conditions, checks and way back in [plans/dld-address.md](plans/dld-address.md). The order is what matters, because the CMS follows no redirect: first `dld.is` serves the new site, then the statement, and only then may `dld.litljomi.is` redirect.

**Before it,** the checks under "To verify when the occasion comes" that name a launch, and [environment.md](environment.md) section 4.

## Open issues

IDs are permanent: code, tests and migrations cite them. A closed issue leaves this page; what closed it is in [history.md](history.md). **P1** matters before more real use, **P2** before the platform grows, **P3** when convenient.

### Potential vulnerabilities

Reasoned from the code unless it says otherwise.

| ID | P | Issue | Next step |
|---|---|---|---|
| S34 | P2 | **An outsider can make emailed links fail some of the time.** The CMS server verifies them ([actions.ts](../apps/cms/src/app/auth/confirm/actions.ts)), so Auth's limit (30 at once, then one per 10 s) counts the server's address, not the visitor's. Reproduced on a disposable local server, 2026-12-11: 35 anonymous posts, and a valid invitation is called invalid; it works again shortly after. Production uses many addresses, so there it would be intermittent. Nobody has a link waiting. The console's TOTP code isn't open to outsiders | Einar approves the design: [plans/link-verification.md](plans/link-verification.md) |
| S31 | P3 | Three narrow gaps in sign-in: a confirm link can replace a signed-in session without asking when that session's access has just expired, and the replaced session isn't revoked at Auth; if `/auth/refresh` hangs, the link's token hash stays in the browser's history; and signing out from a machine whose clock is well behind may not revoke the session | — |
| S21 | P2 | Signing out, or signing in with a password, doesn't revoke a pending link's session: it stays valid until it expires | Revoke it at Auth |
| S25 | P2 | A failed build's error message can quote a fragment of published text into `releases.error`, the audit log and perhaps the alert email. In the same way, the schema's message for a duplicate item key quotes the key as given (`packages/schema/src/fields/list.ts`), so a draft crafted outside the editor can put its text into `publish_requests.error` | Never let a message quote a payload |
| S30 | P3 | An oversized `next` in a link makes the browser drop the cookie that asks for a password. Only the link's holder can do it, to themselves | Cap `next` |
| S19 | **P1** | Cloud sessions, if used again, hold connectors to hosted systems, kept in check only by instruction | Einar decides before they are used |

### Confirmed defects and weaknesses

| ID | P | Issue | Next step |
|---|---|---|---|
| S35 | **P1** | **Images are published with their EXIF and GPS data.** The worker copies the original byte for byte to public storage | Strip the metadata, or build the web-sized copy (B3) |
| — | P2 | Nobody is told if the sweep stops, so publishing could fall silent (B11) | An alert from outside the worker |
| R16 | P2 | **Editors are refused a publish without understanding why.** In the week to 3 December, 25 of 87 requests by one DLD editor were refused for validation, the same error several times over: an empty image slot, a video without a title or from another host, a missing category. The message seems not to tell them what to fix. (LB-24 in DLD's workspace) | Reproduce the four cases on `demo`, then a clearer refusal shown where the fault is. New wording is for Einar's approval |
| R15 | P2 | `pnpm typecheck`, and so CI, never reads `apps/demo-site`, nor `packages/rich-text`'s tests and `tiptap.ts`: the root `tsconfig.json` uses `{ts,tsx}` globs, which TypeScript doesn't expand. Checked by hand on 2026-12-11, the demo site has no errors | In the root `tsconfig.json`, write each glob out twice, fix what that shows, and confirm with `tsc --listFilesOnly` |
| — | P3 | Two rare previews end on the site's error page: a draft that links to an unpublished entry, and one that lacks only its address. Recorded in November, not checked since | — |
| R17 | P2 | **The upgrade rehearsal is written down but nobody has run it from the text** ([operations.md](operations.md), section 8). `CLAUDE.md` requires it of every migration, and there is no backup behind it | Run it once on a free stack slot, or with the next migration at the latest, and correct the text |
| S23 | P2 | After a newer release, a *replaced* image isn't checked again on the site, as a withdrawn entry is | — |
| — | P3 | The link field's help text gives a DLD address (`/verk/ingolfstorg`) as its example, to every client (`apps/cms/src/i18n/is.ts`) | New wording, for Einar's approval |
| — | P3 | „Endurheimta“ on the version that is live leaves „Óbirtar breytingar“ in some cases, and replacing a main image keeps the previous file's alt text. Seen 2026-11-23; check both again, since the status rule changed on 2026-12-03 | — |
| — | P3 | „Á vefnum núna“ stays under „Fyrri birtingar“ after an unpublish until the page is reloaded | — |
| — | P3 | An entry published again before the sweep checked it on a new site keeps a `site_entry_checks` row `pending` for good. Harmless. The row of 2026-11-23 stays untouched (decision 79) | — |
| — | P3 | `import` with a report path in a missing folder fails at its very end; everything before it has completed, and a rerun writes the report | — |
| R6, R9 | P3 | Flaky or order-dependent tests: one in `deliver.test.ts`, "publishing for real" in `design.spec.ts`, and two integration tests that need `pnpm db:reset` after the browser suite | — |

### Acknowledged limitations

Known, and accepted or bounded. Not work unless something changes.

| ID | Limitation | Accepted in |
|---|---|---|
| R2 | No backups: a lost database can't be restored (Supabase Pro changes this for the database, not for files: above). No staging: migrations and Auth changes go straight to production after a local rehearsal. Revisit as more content of value arrives | Decision 74 |
| R5 | One maintainer, and one machine that holds the production keys | — |
| S24 | GitHub doesn't protect `main`: that needs GitHub Pro for a private repository. `main-guard` raises an alert after the fact | Einar, 2026-12-11 |
| S26, S28 | No CAPTCHA and no account lockout; guesses spread over many addresses are unlimited; TOTP has only Auth's rate limit, whose hosted value isn't shown | Decisions 62, 72, 72.4 |
| — | Auth's `/otp` endpoint reveals whether an address has an account | Decision 38 |
| — | Someone who knows an editor's address can keep replacing that person's reset link, and use up the 100 emails an hour all tenants share. Read in Auth's code, not tried | Decision 72 (no CAPTCHA), confirmed by Einar, 2026-12-11 |
| — | A signed-in editor can slow the editor for others with a heavy filter, for up to 3 s at a time | Decision 67 |
| — | An agent with repository and CLI access can reach production | Decisions 65, 75 |
| — | Suspending a tenant before withdrawn content has left public storage keeps it public | Operations, section 5 |
| — | Changes to `platform_admins` aren't audited | — |
| — | Client sites have no CI, so a break between the SDK and a module shows at build time or in the live check | — |
| B5 | Four fallback cases are proven locally only | Decision 52 |
| — | Review findings from November, rated Minor and **not checked again since**: draft mode on a site has no way out; `next/image` may cache signed draft media for hours; a failing preview breaks the site in that browser; signed upload addresses outlive a revocation; sign-in has no session time limit; no automated dependency updates. The full lists: `docs-1.0:docs/verification/m5-review.md`, `docs-1.0:docs/execution/deferred-minors.md`, `docs-1.0:docs/plans/2026-12-08-publish-latency-closure.md` §8 | Decisions 69, 79 |

### Not built

Ideas and deferred work. Each starts only at Einar's word.

| ID | What | Note |
|---|---|---|
| B3 | **Media delivery:** image sizes, caching, traffic and indexing, with a web-sized public copy of each image | A future initiative of its own: [plans/media-delivery.md](plans/media-delivery.md) |
| B2 | A corrected caption or focal point reaching the site without a publish | It touches the most delicate part of publishing |
| B4, B5, B6 | Documents (PDF), tags and folders in the library | The same design, §7 |
| A5 | Moving a site to another address, or retiring it, without SQL | Not needed for DLD's move to `dld.is`, which uses SQL once: [plans/dld-address.md](plans/dld-address.md) |
| A9 | The editor in a second language | Only if a client asks |
| — | Links to other entries in rich text, in the editor | The format has them |
| B12 | An export of a tenant | Would reopen decisions 55 and 56. Offboarding a client needs it |
| R11 | Cheaper status reads, a retry of the snapshot step, a larger database | Deferred until production shows the need (decision 79). Evidence: `docs-1.0:docs/platform/STATUS.md`, "Follow-up: release 52's snapshot timeout" |
| R10 | Browser tests against the hosted project | None exist |
| R14 | An audit of what to build and what to adopt from open source | An initiative of its own (decision 79) |
| — | `migrate-drafts --local`; a separate staging project with Pro and backups; moving one tenant to its own database | The last needs the tenant resolver that was never built (architecture §11.2) |

### To verify when the occasion comes

- **B4, the sites with the CMS down:** proven on the hosted project once, in November. Repeat before a client's launch.
- **B6, before a launch:** an email change confirmed by both addresses on the hosted project; an image answering 404 before publication and 200 after; the DMARC record.
- **The verification of [environment.md](environment.md) section 4:** no full run is recorded since the link lifetime changed on 2026-11-17.
- **The editor's motion, and preview in a new tab,** haven't been tried by hand in Safari or Firefox.
