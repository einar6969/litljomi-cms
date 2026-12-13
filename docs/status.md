# Status

What is true now: production, the clients, the work in progress and the open issues. This page is **rewritten, never added to**: when something changes, change its line; when it is over, take it out. What happened is in [history.md](history.md) and in Git. Verify a fact at its source before acting on it: GitHub, Vercel and Supabase are the evidence, this is the summary.

## Production

| | |
|---|---|
| The CMS | `https://vefstjorn.is`, from the `production` branch. What is deployed: `git log -1 origin/production`; what is waiting: `git log origin/production..origin/main` |
| The database | Supabase `rwpgpfsmhhtimauvpoyt`, **production**, on Supabase Pro with Micro compute ([environment.md](environment.md), section 1). **The database is backed up daily; the files in Storage are not. No staging** (decision 74). The applied migrations should equal `supabase/migrations/` (`supabase migration list`) |
| The demo site | `https://demo.vefstjorn.is`, tenant `demo`: the agents' playground, and the place to try publishing on production ([environment.md](environment.md), section 1) |
| Configuration | [environment.md](environment.md) |

Last compared with the live systems on 2026-12-11, after the deployment of `fde99a9`: no difference. Deployed since: `29adaa5` (#155) and `efecb27` (#156), neither with a migration. **Ahead of `production`:** the migration `20261212100000` (#159, R20) is applied to the database, pushed alone on 2026-12-11 by Einar's word with no application change, so the next advance of `production` finds nothing for `db push` to do. Waiting to be deployed: `agentRules: false` in both apps' `next.config.ts` (`3cd93a7`, which only stops `next dev` writing an `AGENTS.md`), the migration's file and tests, and documentation.

## Clients

| Client | Tenant | Site | State | More |
|---|---|---|---|---|
| **DLD** (Dagný Land Design) | `dld` | `dld.litljomi.is` | **Their editors publish here.** `dld.is` still serves their old WordPress site; the launch there is planned for 14–18 December 2026 | [modules/dld/README.md](../modules/dld/README.md) |
| **LABAK** (Landssamband bakarameistara) | `labak` | `labak.litljomi.is` | Live from the CMS. No LABAK editor is invited: the email, the invitation and the walkthrough are on hold at Einar's word | [modules/labak/README.md](../modules/labak/README.md) |

Each README says where the client's workspace and site repository are. Client business, correspondence, handbooks and walkthroughs are tracked in the workspace, not here.

## In progress

Nothing. Three initiatives ended on 2026-12-11, accepted by Einar ([history.md](history.md)): platform readiness, navigation performance (decision 85) and recovery from a backup (R18, decision 86). What is prepared or open, each on its own:

| What | State | Starts when |
|---|---|---|
| **A5,** the CMS's addresses for DLD | Rehearsed and accepted: [plans/dld-address.md](plans/dld-address.md) | `dld.is` serves the new site, and Einar approves the exact SQL statement |
| **S34,** limits on emailed links | A refined design, P2: [plans/link-verification.md](plans/link-verification.md) | Einar's word, after DLD's launch |
| **Media delivery** | Evidence gathered: [plans/media-delivery.md](plans/media-delivery.md) | Einar's word |
| R11, R15, R16, R17 | Below, independent of each other | Einar's word; R17 with the next migration at the latest |

## Coming up

### The content list's data (after the A2 modernization)

A follow-up initiative of its own, approved in principle by Einar on 2026-12-13 and kept out of #168 and #169: **thumbnails** (the type's `preview.media`), **type-specific columns** (Verk's categories, Starfsfólk's job title), and **counts** on the status tabs and in the sidebar. Thumbnails and columns need field data in `api.entry_list` (an additive view migration, with its security review); the counts need new queries. The approved A2 artifact shows the intended result.

### DLD's move to `dld.is`

Planned for 14–18 December 2026, and run from DLD's workspace (`docs/go-live-checklist.md`, LB-7, LB-8). **The Hub's part is one SQL statement,** with its conditions, checks and way back in [plans/dld-address.md](plans/dld-address.md). The order is what matters, because the CMS follows no redirect: first `dld.is` serves the new site, then the statement, and only then may `dld.litljomi.is` redirect. **Not on Tuesday 15 December between 14:15 and 15:15 UTC:** Supabase has announced maintenance, and its dashboard, where the statement is run, may not open. Running projects aren't affected.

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
| R16 | P2 | **Editors are refused a publish without understanding why.** In the week to 3 December, 25 of 87 requests by one DLD editor were refused for validation, the same error several times over: an empty image slot, a video without a title or from another host, a missing category. The message seems not to tell them what to fix. (LB-24 in DLD's workspace) | Reproduce the four cases on `demo`, then a clearer refusal shown where the fault is. New wording is for Einar's approval |
| R15 | P2 | `pnpm typecheck`, and so CI, never reads `apps/demo-site`, nor `packages/rich-text`'s tests and `tiptap.ts`: the root `tsconfig.json` uses `{ts,tsx}` globs, which TypeScript doesn't expand. Checked by hand on 2026-12-11, the demo site has no errors | In the root `tsconfig.json`, write each glob out twice, fix what that shows, and confirm with `tsc --listFilesOnly` |
| — | P3 | Two rare previews end on the site's error page: a draft that links to an unpublished entry, and one that lacks only its address. Recorded in November, not checked since | — |
| R17 | P2 | **The upgrade rehearsal's text in [operations.md](operations.md), section 8, still says nobody has run it.** It was run in full from that text on 2026-12-11 for #157 (R19's migration): production's code with rows, only the new migration applied without a reset, the old code and the new on the upgraded database, then the full suites. Every step worked as written. One trap met on the way is R9's: after the integration suites, the browser sign-in setup needs `pnpm db:reset` and `pnpm seed:local` again | A pull request that takes the "not yet run" line out of section 8, with its review |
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
| R2 | The files in Storage have no backup: a lost original can't be restored. The database can be, to its last daily backup; what was lost is taken from a copy where possible, and a restore of the whole project is the last resort (R18 below). No staging: migrations and Auth changes go straight to production after a local rehearsal. Revisit as more content of value arrives | Decision 74 |
| R18 | **The way back from a backup has been rehearsed on a local stack only** ([operations.md](operations.md), section 7; the evidence is in [history.md](history.md)), **and no whole-project restore into production is run until Einar ends that rule.** Not known: how long a restore takes, how long the sites are exposed before they are held, and whether the hosted roles may run every statement. No copy of clients' data is kept outside Supabase, so if the database is lost and can't be read, up to a day is gone, and a withdrawal nobody remembers is caught only by comparing with the sites | Decision 86 |
| R5 | One maintainer, and one machine that holds the production keys | — |
| S24 | GitHub doesn't protect `main`: that needs GitHub Pro for a private repository. `main-guard` raises an alert after the fact | Einar, 2026-12-11 |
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
| — | Review findings from November, rated Minor and **not checked again since**: draft mode on a site has no way out; `next/image` may cache signed draft media for hours; a failing preview breaks the site in that browser; signed upload addresses outlive a revocation; sign-in has no session time limit; no automated dependency updates. The full lists: `docs-1.0:docs/verification/m5-review.md`, `docs-1.0:docs/execution/deferred-minors.md`, `docs-1.0:docs/plans/2026-12-08-publish-latency-closure.md` §8 | Decisions 69, 79 |

### Not built

Ideas and deferred work. Each starts only at Einar's word.

| ID | What | Note |
|---|---|---|
| B3 | **Media delivery:** image sizes, caching, traffic and indexing, with a web-sized public copy of each image | A future initiative of its own: [plans/media-delivery.md](plans/media-delivery.md) |
| B2 | A corrected caption or focal point reaching the site without a publish | It touches the most delicate part of publishing |
| B5, B6 | Tags and folders in the library | The same design, §7. Documents (B4) are built for PDFs: decision 90 |
| A5 | Moving a site to another address, or retiring it, without SQL | Not needed for DLD's move to `dld.is`, which uses SQL once: [plans/dld-address.md](plans/dld-address.md) |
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
- **The editor's motion, and preview in a new tab,** haven't been tried by hand in Safari or Firefox.
