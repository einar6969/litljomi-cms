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
| **DLD** (Dagný Land Design) | `dld` | `dld.is` | **Live on `dld.is` since 2026-12-16, and their editors publish here.** The CMS's three addresses are there since 15:07 UTC that day. **„Tölfræði“**, the site's figures from Umami ([architecture.md](architecture.md), §2.3), is live for DLD alone since 2026-12-17. Each period an editor reads is five requests to Umami; Einar will reconsider scaling only when actual usage across more tenants justifies it | [modules/dld/README.md](../modules/dld/README.md) |
| **LABAK** (Landssamband bakarameistara) | `labak` | `labak.litljomi.is` | Live from the CMS. No LABAK editor is invited: the email, the invitation and the walkthrough are on hold at Einar's word | [modules/labak/README.md](../modules/labak/README.md) |
| **TORT** (TORT lögmenn) | `tort` | `tort.litljomi.is` | **Onboarded: live from the CMS since 2026-12-15,** with 21 entries and 14 files. `noindex`, not launched. The firm's first editor was invited on 2026-12-16, with access from then (`provision editor`); whether they have signed in is read in Auth. **The rest of the handover is parked at Einar's word** (below) | [modules/tort/README.md](../modules/tort/README.md) |

Each README says where the client's workspace and site repository are. Client business, correspondence, handbooks and walkthroughs are tracked in the workspace, not here.

## Prepared and parked

What is being worked on now is in the open pull requests, and what is finished is under "Shipped initiatives" in [history.md](history.md). These wait, each on its own:

| What | State | Starts when |
|---|---|---|
| **DLD's site on SDK 0.4.0** | TORT's and LABAK's sites and `demo` have it since 2026-12-15 (decision 96 and #201). Until DLD's does, a preview there follows later saves as everywhere, but one that has expired shows the published page, and one the CMS refuses fails on every page in that browser for up to ten minutes, with no way to leave it. Two lines and the new package ([operations.md](operations.md), section 2, „From 0.3.0 to 0.4.0“) | After DLD's launch, by Einar's word of 2026-12-15 |
| **TORT's handover** | Parked by Einar, 2026-12-15, but for the first editor's invitation, which he released and sent on 2026-12-16: the handbook, the contact form's mail settings, any other invitation, the walkthrough, deleting the site's older deployments, and the launch with the end of `noindex`. Tracked in TORT's workspace | Einar's word, for each |
| **Account names** (#187) | Deployed. DLD's two editors were named on 2026-12-15 with `provision editor-name`, and Einar named his own account on the account page. An account without a name still shows „Aðgangur“ and a greeting without one | Einar runs `provision editor-name` for any other account ([operations.md](operations.md), section 5), or its editor sets it on the account page |
| **Tenant brand marks** (#187) | Deployed. DLD's mark is live (#188). LABAK has none yet and keeps its initial, as does `demo` | Einar sends LABAK's SVG ([onboarding.md](onboarding.md), step 2, says what is needed); it goes in its module by pull request |
| **Views of LABAK's and TORT's lists** | Tables, as before: their modules name no `views`. Einar looks at them again now that Phase II is live (decision 103) | Einar's word |
| **The Phase V programme** | **Paused by Einar on 2026-12-29, after increment 4.** Increments 1 to 4 are released. Nothing of increment 5 or later is begun. Where it stands and what it left open: [plans/phase-v-programme.md](plans/phase-v-programme.md), "Where it stands, and where it resumes" | Einar's word; increment 5 opens with his ruling on §4.5 for search in text |
| **Mail to editors:** `publish_mail` and `help_request` | Built and deployed on 2026-12-29 (#281), **both off:** neither has a row in `cms.feature_switches`, `cms.editor_mails` is empty, and the sweep's mail step lists nothing. No mail has been seen to arrive: every run used a stand-in for the mail service. The second mail, that the site has confirmed, comes only for that same publish while it is still its entry's newest request: not after „Reyna aftur“ (a send again) or a newer publish (architecture §7.4) | Einar's word for each switch and tenant ([operations.md](operations.md), section 12). In order: SendGrid's sending limit and where a request's words are held and processed, both his; then the switch on `demo`; then a mail seen to arrive there; then any other tenant |
| **SV-10, the friction record** | Built after Einar's ruling of 2026-12-29 (strictly anonymous), not deployed: migration `20261230120000_friction`, architecture §4.6 | The release of increments 5 and 6 |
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
| S34 | P2 | **An outsider can make emailed links fail some of the time.** The CMS server verifies them ([actions.ts](../apps/cms/src/app/auth/confirm/actions.ts)), so Auth's limit (30 at once, then one per 10 s) counts the server's address, not the visitor's. Reproduced on a disposable local server, 2026-12-11: 35 anonymous posts, and a valid invitation is called invalid; it works again shortly after. Production uses many addresses, so there it would be intermittent. The console's TOTP code isn't open to outsiders. Since decision 94 editors send invitations too, so more people rely on these links | Einar's word. The direction: verify from the browser, as sign-in does (decision 72.4), and let the server check the session it is handed. Set aside: passing the visitor's address on (needs the secret key in an editor route, §4.5), limiting the confirm page, raising Auth's limit. The design of 2026-12-11 was never approved and predates account names, whose invitation mark it doesn't carry: `git show 23867f2d:docs/plans/link-verification.md` |
| S31 | P3 | Three narrow gaps in sign-in: a confirm link can replace a signed-in session without asking when that session's access has just expired, and the replaced session isn't revoked at Auth; if `/auth/refresh` hangs, the link's token hash stays in the browser's history; and signing out from a machine whose clock is well behind may not revoke the session | — |
| S21 | P2 | Signing out, or signing in with a password, doesn't revoke a pending link's session: it stays valid until it expires | Revoke it at Auth |
| S25 | P2 | A failed build's error message can quote a fragment of published text into `releases.error`, the audit log and perhaps the alert email. In the same way, the schema's message for a duplicate item key quotes the key as given (`packages/schema/src/fields/list.ts`), so a draft crafted outside the editor can put its text into `publish_requests.error` | Never let a message quote a payload |
| S30 | P3 | An oversized `next` in a link makes the browser drop the cookie that asks for a password. Only the link's holder can do it, to themselves | Cap `next` |
| — | P2 | **On Vercel, a site's 404 page and its `sitemap.xml` keep the content of the last deployment,** unless the site renders them on request. A footer's contact details stay on the 404 page after they are changed or withdrawn, and a sitemap keeps a withdrawn entry and lacks a new one. No live check looks at either. The cause and the remedy are in [operations.md](operations.md), section 2, Site 8c. Found and fixed on TORT's site on 2026-12-15. **LABAK's site has it:** that day its 404 page was from release 62 with the site on 82, and it has no sitemap. DLD's 404 page is prerendered too, by its own code, so it probably has it; neither it nor the demo site was checked live | The remedy in LABAK's site, and a look at the other two, each at Einar's word |
| — | P2 | **A site built soon after a withdrawal may start from the older release.** Next.js keeps fetched data in `.next/cache/fetch-cache` between builds, and the release pointer is cached there for up to an hour, so a new build can render content withdrawn meanwhile, until the next publish or the hourly refresh. Seen locally on TORT's site, 2026-12-15, whose `npm run build` now clears that folder. On Vercel, TORT's builds restored the earlier build cache (2026-12-15), the site's script cleared the folder after that, and the first read fetched anew; whether the restored cache held the folder wasn't visible. **Not checked for the other sites** | The same line in the other sites' build scripts ([operations.md](operations.md), section 2, Site 8d), at Einar's word |
| S36 | P3 | **„Tölfræði“ may keep showing figures it holds after the session changes without a sign-out.** The view forgets everything on „Skrá út“ in any tab (decision 101.1). A session that ends otherwise (expiry, revocation), followed by another user signing in from another tab, sends no such signal; the open view keeps what it holds (for at most two minutes without a request, and after that until a re-read the server refuses). Same browser only; nothing crosses the server's checks | Have sign-in announce itself too, or have the view listen to Auth's state |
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
| — | P3 | **In Safari's engine (Playwright's WebKit), the focus is lost after a picture in a text is replaced,** and a click on an image in a text that does not have the focus selects it only some of the time. `rich-text-images.spec.ts`, „replace“ step, fails there for the first (focus on `BODY`, where „Skipta um mynd“ is expected); it failed one step earlier before 2026-12-29, when the focus after the picker closes was fixed for an inserted image. Once, in one WebKit run, the page after such a click showed the text without its image; not reproduced in 46 further clicks, and not known whether the image was removed. LABAK's news body has images in text | Try both in real Safari before LABAK's editors are invited |
| — | P3 | **A click on „Birta“ before the page is ready is lost.** After a full page load the button is drawn before React has attached to it, and a press in that moment does nothing: no request, no message. The window was about 110 ms on a local build, the same on production's code as on increment 4's (measured over 25 loads), and presumably longer on a slow connection, which was not measured. An editor presses again. Found on 2026-12-29 while explaining `restore.spec.ts`, which now waits for the page (`untilHydrated`, `e2e/support/entry-bar.ts`); the product is unchanged | A fix of its own, at Einar's word: the button inert, or the press kept, until the page is ready |
| R6, R9 | P3 | Flaky or order-dependent tests: the first `pipeline.integration.test.ts` test on a second run without `pnpm db:reset` (the fake site gets no hit), "publishing for real" in `design.spec.ts`, the rich-text link input in `links.spec.ts` (failed once in the full browser suite on 2026-12-14, the link not found in the text; passed three runs of its own), and two integration tests that need `pnpm db:reset` after the browser suite. „stays linear on …“ in the SDK's `parse-markers.test.ts` compares times: it failed once in CI (2026-11-12), and on a deliberately overloaded machine (2026-12-15) | — |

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
| — | **„Fyrri útgáfur“: a restore whose answer is lost** (the connection drops as it is saved) says „Ekki tókst að endurheimta.“, though the draft was restored. „Reyna aftur“ sorts it out; if the editor closes the panel instead, the form shows the old draft until the page is loaded again. Nothing is overwritten unseen: the next save is a conflict. The restore before stage 7 did much the same (`VersionComparison.tsx`) | Review of #264, Minor; recorded at Einar's word, 2026-12-28 |
| — | **„Virkni“: a publication the site hasn't confirmed loses „ekki staðfest á vef“ once a later publish of the same entry is refused.** The line then makes no claim, so nothing false is said, but decision 111.5 asks for the true state. `publication_status` shows an entry's newest request only (`editor/activity.ts`, `publicationState`). The entry's own page is right | As above |
| — | **„Fyrri útgáfur“: no „Útgáfan frá … er komin í uppkastið“ after restoring a version older than the history's first page** (100 publications and withdrawals); the restore itself is right. The version is looked up in the first page alone (`entry-page.tsx`, `restored`). The longest history had 74 on 2026-12-28 | As above |
| — | Review findings from November, rated Minor and **not checked again since**: `next/image` may cache signed draft media for hours; signed upload addresses outlive a revocation; sign-in has no session time limit; no automated dependency updates. The full lists: `docs-1.0:docs/verification/m5-review.md`, `docs-1.0:docs/execution/deferred-minors.md`, `docs-1.0:docs/plans/2026-12-08-publish-latency-closure.md` §8 | Decisions 69, 79 |

### Not built

Ideas and deferred work. Each starts only at Einar's word.

**The wider inventory is [opportunities.md](opportunities.md):** 103 product opportunities from the discovery of 2026-12-28, evaluated by Einar on 2026-12-28 and 29. Its dispositions say what belongs in the product; none of them starts work (decision 113). **The Phase V programme** ([plans/phase-v-programme.md](plans/phase-v-programme.md)) orders the approved ones into eleven increments; Einar approved it on 2026-12-29 and authorized increments 0 to 4. **Increments 1 to 4 were released that day, and he paused the programme there;** 5 to 11 each start at his word ("Prepared and parked", above). The rows below were named before it and keep their IDs. Some are also records there: links to other entries in rich text is WR-02, tags and folders (B5, B6) were rejected in favour of MD-05 (NR-04), and an export (B12) on SV-07.

| ID | What | Note |
|---|---|---|
| B3 | **A web-sized public copy of each image,** in place of the full-size one | The clients' sites resize what they show with Vercel's optimiser (DLD's since 2026-12-18), so page weight no longer calls for it; the full-size file is still public, without its metadata. Small leftovers: imported images last published before 2026-12-11 are served `no-cache`, and Storage marks its files `x-robots-tag: none`, which the resized copies don't carry. The design: `docs-1.0:docs/plans/media-library.md`, §7.2; the figures of 2026-12-11: `git show 23867f2d:docs/plans/media-delivery.md` |
| B2 | A corrected caption or focal point reaching the site without a publish | Done: on for every tenant since 2026-12-27 (decision 107, stage 4b) |
| B5, B6 | Tags and folders in the library (rejected 2026-12-29 in favour of a view grouped by entry, MD-05) | The same design, §7. Documents (B4) are built for PDFs: decision 90 |
| A5 | Moving a site to another address, or retiring it, without SQL | DLD's move to `dld.is` was one SQL statement, 2026-12-16: `git show 647cb3cf:docs/plans/dld-address.md` (its way back needs the old address, which is deleted) |
| A9 | The editor in a second language | Only if a client asks |
| B12 | An export of a tenant | Would reopen decisions 55 and 56. Offboarding a client needs it |
| R11 | Fewer releases in a burst, a retry of the snapshot step | **The status reads were made cheaper on 2026-12-11** (#151): the tenant-wide read of `api.publication_status` takes about 10 ms for DLD, from 313. One entry's read is unchanged (28–100 ms). The larger database came with Micro the same day. The burst is mostly handled by the follow-on build (#139). **Still deferred.** If the Postgres log shows `canceling statement due to statement timeout` again, read which statement it was first. Evidence: `docs-1.0:docs/platform/STATUS.md`, "Follow-up: release 52's snapshot timeout" |
| R10 | Browser tests against the hosted project | None exist |
| B13 | **The per-minute sweep runs in Washington (`iad1`),** not in Dublin like the rest of the CMS (decision 85): Vercel Cron calls the deployment's own address, and the function's region setting (`apps/cms/vercel.json`, `regions: ["dub1"]`) didn't follow there, seen in the logs on 2026-12-20 and 21. Editors' own publishes run in Dublin. It costs the sweep's round trips to the database, not correctness | A possible performance improvement, not pursued in decision 107's work |
| R14 | An audit of what to build and what to adopt from open source | An initiative of its own (decision 79) |
| — | `migrate-drafts --local`; a separate staging project; moving one tenant to its own database | The last needs the tenant resolver that was never built (architecture §11.2) |
| — | The section count „í {n} köflum“ | A possible follow-up of stage 6 (decision 110); not started, not designed |
| S38 | Two-factor sign-in for Umami's admin account (`TWO_FACTOR_ENCRYPTION_KEY` on Vercel `litljomi-umami`) | Not pursued at this stage, by Einar's word of 2026-12-18; not resolved. Umami's administration is the Litljómi Analytics workspace's |

### To verify when the occasion comes

- **Mail to editors, before either switch is turned on:** a mail delivered by the mail service to a real inbox (the unconfirmed-publish mail, its second, and the help request with its receipt), its sender and Reply-To as [environment.md](environment.md) section 6 says, and the form in „Hjálp“ on the hosted project. Nothing of it has run but against a stand-in. A request can be reported as failed while it was sent, when the mail service is slow at every reply: see whether it happens.
- **A caption on an image in a text, on each client's site** (increment 2): the format always carried it, and the editor now sets it. How each site styles a caption inside a text has not been looked at.
- **Phase V's increments 1 to 4 in real browsers:** tried in Playwright's Chromium and WebKit only. Not in real Safari or Firefox, on a real phone, or with a screen reader: links by paste, context menu and drag; the notices under fields; the readiness line; the question about „XX“; the help page and a held dialog with a phone's back gesture.
- **B4, the sites with the CMS down:** proven on the hosted project once, in November. Repeat before a client's launch.
- **B6, before a launch:** an email change confirmed by both addresses on the hosted project; an image answering 404 before publication and 200 after; the DMARC record.
- **The verification of [environment.md](environment.md) section 4:** no full run is recorded since the link lifetime changed on 2026-11-17.
- **The editor on a real phone** (Phase II): that the software keyboard covers the pinned „Forskoða“ and „Birta“ and never lifts them over the field being written in, and that they stand clear of the home indicator, on an iPhone and on Android. Checked so far by what the browsers document and with emulated insets. If it is wrong, the bar steps aside while the visible part of the window is much shorter than the window (`responsive.css`, `.bar-acts`). This Mac has neither Xcode nor an Android emulator. **And in the image picker** (Phase II.1): that the alt text stays in view over the keyboard in the details step, and that Android's back gesture there goes back to the images rather than close the picker, also a second time in a row.
- **The editor in Firefox,** and preview in a new tab in Safari and Firefox, haven't been tried. The current editor passed keyboard, pointer, a refusal, a publish and a withdrawal at 1440 and 375 px in WebKit (Playwright's, 2026-12-14), and so did the library and the picker (the detail sheet, selection, the delete dialogs and focus, touch included), the dialogs, account and sign-in. Playwright's Firefox build still would not start on this Mac (2026-12-14), so none of it has run in Firefox.
