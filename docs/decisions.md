# Decisions

Einar's numbered decisions: what he ruled, in his words where he gave them. The register is the authority for a ruling; other documents cite a decision by its number and don't repeat it.

**How to read it.** Use the index, then read the one entry you need. An **active** decision binds. One **active in part** binds only as its note says. **Superseded** and **history** bind nothing: they record what was decided and why. Paths, branches, tools and roles named inside an entry are those of its day; a document that has since been retired is at the tag `docs-1.0` (`git show docs-1.0:docs/<path>`).

**Adding one.** A number is for a ruling that governs future work: architecture, security, operations or strategy. Approving a plan, a batch of copy or a one-off step needs none. Einar approves the wording. An entry's text is never edited afterwards; when a later decision changes it, its note and the index say so. A decision that changes a guarantee in [architecture.md](architecture.md) amends it in the same change.

## Index

| No. | Decision | Force | Note |
|---|---|---|---|
| [1](#1) | GraphQL is disabled | Active |  |
| [2](#2) | Slugs | Active |  |
| [3](#3) | Errors from `api` functions | Active in part | More messages have been added since, for singletons among others; the migrations hold the list |
| [4](#4) | Worker reads | Active |  |
| [5](#5) | Provisioning in M1 | History | The full CLI came with M4 (58) |
| [6](#6) | The fixture site | Active |  |
| [7](#7) | The live-check marker parser | Active |  |
| [8](#8) | Concurrency tests | Active |  |
| [9](#9) | Publish triggering | Active |  |
| [10](#10) | Alerts in M1 | Active in part | Alerts also go out by email since M3 (50.5, M3-2) |
| [11](#11) | Actor columns cannot be spoofed | Active |  |
| [12](#12) | Audit actor for system events | Active |  |
| [13](#13) | SDK packages for the LABAK staging build | Superseded | Replaced by 42.4: vendored `npm pack` files |
| [14](#14) | The execution-state tool is dependency-free | History | Build process |
| [15](#15) | Execution state is repository data | History | Build process |
| [16](#16) | Bootstrap Data API exposure | History | Build process |
| [17](#17) | Corrections to Task 2 after its security review | History | Build process |
| [18](#18) | Passwordless sign-in enforced by a Custom Access Token hook | Superseded | Replaced by 72: the hook now allows passwords and refuses the rest |
| [19](#19) | Email changes need both addresses to confirm | Active |  |
| [20](#20) | Verifying that the passwordless hook stays active | Active in part | Still checked after every Auth change; what is checked is inverted by 72 |
| [21](#21) | `secure_password_change` enabled as additional protection | Active | Additional protection; a password now signs in (72) |
| [22](#22) | The hook's execution as `supabase_auth_admin` is proven over HTTP, not by a role switch in pgTAP | Active in part | Still how execution is proven; since 72 a password signs in, and what the hook refuses is listed in §4.4 |
| [23](#23) | Rich-text dependencies and the editor entry point | Active |  |
| [24](#24) | `packages/schema` may depend on `@litljomi/rich-text`'s main entry point | Active |  |
| [25](#25) | Reference extraction by a recursive walk; canonical UUIDs | Active |  |
| [26](#26) | `private.extract_refs` executable by `authenticated` and `service_role` | Active in part | `private` has since gained the trash's four helpers (§4.5) |
| [27](#27) | Nesting-depth limit and a lean reference walk | Active |  |
| [28](#28) | Key-length and reference-count limits on reference extraction | Active in part | The key-length rule is replaced by 29; the depth and reference limits stand |
| [29](#29) | Object keys restricted to `^[A-Za-z0-9_-]{1,64}$`; a documented ~10 MB worst case | Active |  |
| [30](#30) | Asset-ID existence oracle accepted | Active | Accepted limitation |
| [31](#31) | `service_role` UPDATE on one `cms.drafts` column, so the commit can lock the draft | Active in part | `service_role` later got more columns on `drafts`, for the CLI's draft migration only; the worker still never edits drafts |
| [32](#32) | Rulings at checkpoint C1 | Active in part | Item 1 is replaced by 34.1 |
| [33](#33) | Tenant grant narrowed and tenant lock at commit | Active |  |
| [34](#34) | Rulings on the Phase 3 pre-check | Active in part | Item 5 now applies only to a type with a page of its own. Item 6 is replaced by 37.3: Playwright runs the browser tests |
| [35](#35) | Settled points from the Phase 3 pre-check | History | Implementation notes of Phase 3 |
| [36](#36) | Rulings at checkpoint C2 | Active in part | Item 1 (fixed retry interval) is replaced by exponential backoff since M3. Item 5's "confirmed with nothing to check" is replaced: such an entry is never shown as live (§7.4) |
| [37](#37) | Rulings on the Phase 4 pre-check | Active in part | Items 1 (the pointer only moves forward) and 6 (editor actions resolve the tenant only through `api.my_tenants` and refuse a type outside its module) stand. The rest is build history |
| [38](#38) | Rulings on Task 22's security review | Active in part | Item 2's accepted limitation stands: Auth's own `/otp` endpoint reveals whether an address has an account; the CMS's forms don't. Item 3's form is replaced by 72 |
| [39](#39) | Phase 4 rulings | History | Carried out |
| [40](#40) | Editor design | History | The first editor design, built; the current look is in the design-system document |
| [41](#41) | The finish line to C3 | Active in part | Item 3's trusted site author stands. Of item 1, the rules for emailed links stand: verified only by the button's POST, usable in any browser, redirecting only to a validated path. Signing in by magic link is replaced by 72 |
| [42](#42) | Rulings at checkpoint C3 | Active in part | Item 2, Q1 stands: a visitor already signed in is told so and keeps the session until they choose, and no address goes in the URL. Item 4's vendored SDK stands; its hosted plan is replaced by 43 and 74 |
| [43](#43) | The stretch to C4: Task 28 and Task 29 | Active in part | Credentials rule stands: Einar does every login and enters every key. Sign-in is replaced by 72, hosting by 74 and 76, the CMS's region by 85, link lifetime is 24 hours, the sender address by 112 |
| [44](#44) | Sitting 2 rulings: auto-expose, `cms provision`, G6 | Active in part | `public` stays unexposed. Item 2's refusal of a rerun is replaced (see 60): a rerun succeeds and changes nothing |
| [45](#45) | Before P-1: build order, first articles, link files, hosts | Active in part | Item 1 stands: publish first, then deploy the site |
| [46](#46) | The A1–A4 adapter for staging | Active | The `boundary-check` tool |
| [47](#47) | Sitting 4: finish Task 29, close C4 | History | Build process: closing M1 |
| [48](#48) | Clear the M1 blockers: the live check's resend timing | Active in part | 48.1 (resend on any miss) and 48.2 (`{ expire: 0 }`) stand. The single resend at +31 s is superseded in part by 77.2, which says where it remains |
| [49](#49) | Sitting 6: clear the M1 blocker and accept M1 | Active in part | 49.1 is superseded in part by 77.2, which says where the CDN wait remains |
| [50](#50) | M2 environment, the `main` guard, and the M2 and M3 plans | Active in part | 50.3 stands, without its exempt pusher, and so does 50.5 (its pointer lag is resolved by 77.4). 50.2's merge gate is replaced by 61 and 75. How tasks run is replaced by 75 |
| [51](#51) | Hosted acceptance of M2 and M3, and the rulings of 2026-11-04 | Active in part | Item 4, the two-hour withdrawal bound, stands. The rest is acceptance history |
| [52](#52) | Rulings on C5's four "Decisions for Einar" | Active in part | Items 1 and 3 stand; item 4 was built |
| [53](#53) | M4's scope and where it runs | Active in part | Item 1 is replaced by 56. Offboarding stays parked; suspend and revoke stand |
| [54](#54) | Rulings of 2026-11-05 on the repo, W1 and docs | Active in part | Item 1: the repository is public or private at Einar's word, and has been both since (97). Items 5 and 6: routine documentation may be pushed straight to `main` with no further word, and consequential documentation goes through a PR (Einar, 2026-12-11) |
| [55](#55) | Single-tenant restore dropped | Active |  |
| [56](#56) | On-demand export dropped | Active |  |
| [57](#57) | M4 unfrozen, and how GitHub is used | History | How M4 ran; replaced by 75 |
| [58](#58) | M4 plan approved | History | Approval of M4's plan, carried out |
| [59](#59) | Read-only `git` and `gh` rules in `.claude/settings.json` | Superseded | Replaced by 60, then 75 |
| [60](#60) | Full git autonomy in `.claude/settings.json` | Superseded | Replaced by 75. Its note on 44.2 stands: a `provision` rerun succeeds and changes nothing |
| [61](#61) | KING merges, and M4 runs without stopping | Active in part | The merge conditions stand (a review PASS, up to date, CI green), but the PASS may name an earlier commit whose conclusions still hold (97). The KING role is retired (Einar, 2026-12-11) |
| [62](#62) | TOTP rate limit accepted | Active | Accepted risk |
| [63](#63) | M4 hosted acceptance approved, and §8.2 amended | Active in part | The operator's read of a webhook secret (§8.2) stands; the approval ended with 64 |
| [64](#64) | M4 accepted | History | Acceptance |
| [65](#65) | M5 fix plan approved, and agent access accepted | Active in part | Items 2 and 4 stand, and so do the spec changes of item 1, `data` read one row at a time among them; the plan was carried out |
| [66](#66) | Finding 7 parked until a password system | Superseded | Resolved by 72: password sign-in runs in the browser |
| [67](#67) | Residual regex slowdown accepted | Active | Accepted risk |
| [68](#68) | M5 hosted verification approved | History | One-time approval, ended |
| [69](#69) | M5 accepted | History | Acceptance |
| [70](#70) | PR #60 merged before CI finished | History | One-time exception |
| [71](#71) | Restrictions dropped for UI work | History | UI build rules of November; replaced by 73 and 75 |
| [72](#72) | Password sign-in replaces the magic link | Active | 72.1 changes the hook described here: it allows `otp`, and magic links are stopped in the email. 72.3's one-hour link lifetime is now 24 hours (Einar, 2026-11-17). "No password rules" is changed by 113.8, in force since 2026-12-29: a new password needs 10 characters and is checked against known leaked ones ([environment.md](environment.md), section 2) |
| [73](#73) | Working rules for speed | Active in part | Working practice, now kept in `CLAUDE.md` and the working guide; the staging gates (item 2) are replaced by 75. Item 5 stands: no auto-merge, because it is the session that judges whether a PASS holds for the commit merged (97) |
| [74](#74) | Production: the current project, a new domain, and a new client before M6 | Active in part | LABAK is no longer parked: it was onboarded in November 2026. The project is on Supabase Pro since 2026-12-11, with daily backups of the database. The rest stands |
| [75](#75) | Agent autonomy; the original restrictions removed | Active in part | GitHub's ruleset holds only while the repository is public or on GitHub Pro: treat `main` as unprotected; force-pushing or deleting it stays forbidden (Einar, 2026-12-11). Production deployments need his authorization, which may cover a whole approved scope: `CLAUDE.md` (Einar, 2026-12-11) |
| [76](#76) | Production plan approved | History | Plan carried out on 2026-11-12 |
| [77](#77) | Publishing latency: origin-first delivery is the standard; the initiative closes | Active in part | Items 1 to 5 stand. Item 6 was taken up by 78; item 7 is closed by 79 |
| [78](#78) | Publishing latency, Phase 5: adaptive polling, overlapped build reads, a cheaper sweep claim and the follow-on build; closed | Active in part | Items 1 to 5 stand. Item 7 is closed by 79 |
| [79](#79) | Publishing latency: the initiative accepted; R12 closed; the remaining items deferred | Active | The deferred items are tracked as open issues |
| [80](#80) | One tenant per client | Active |  |
| [81](#81) | Slugs are never part of the editor | Active | Amended by 122.6 once it is built: an address may be chosen before first publication, on a type whose module allows it. Until then, and everywhere else, it binds as written |
| [82](#82) | Public images carry no metadata | Active | The one-time exception was used on 2026-12-11 and is over |
| [83](#83) | Agents have their own CMS account | Active |  |
| [84](#84) | `demo` is the agents' playground | Active |  |
| [85](#85) | Navigation performance: remove the waste first; the CMS's functions run in Dublin | Active | C2, B2, D1 and D2 are deferred |
| [86](#86) | Recovery from a backup: documented and rehearsed locally, with its limits accepted | Active |  |
| [87](#87) | The check after a deploy follows what changed; `demo`, its site and its tests stay; `m4-probe` is retired | Active | Point 5 corrected: a skipped Vercel status can appear on a pull request (2026-12-15) |
| [88](#88) | A heartbeat at an outside service watches the sweep; a failed step's alert carries an error code | Active | Retrying a failed call to the database is deferred |
| [89](#89) | A move reaches the site without a publish: the sweep builds a release 30 s after the last move; the worker reads four columns of the audit log | Active in part | The behaviour stands where `shared_releases` is on. How a move is found is replaced at the cleanup by 107.5: by its order version, no longer from the audit log (migration `20261227110000_selection_without_audit`). Point 2's grant is revoked at the cleanup's second part (109.3; migration `20261227120000_audit_log_grant`) |
| [90](#90) | PDF documents: opt-in per rich-text field, linked from text; a public copy without metadata; 50 MB | Active | A page count and a text-layer check come with 116's first release; a document field is to come by 113.6, once built. The exclusions stand |
| [91](#91) | The presentation lane: verification follows the risk of a visual change | Active | CI's skip of the database job also applies to pushes to `main` (93) |
| [92](#92) | The list's contextual column: `preview_detail` on drafts, writable by `authenticated` and `service_role` | Active |  |
| [93](#93) | CI: no run on `production`, the lane's skip on pushes to `main`, superseded PR runs cancelled; the check before a deploy reads `main`'s run | Active in part | Point 2 is widened by 98: a pull request's run can be the check before a deploy. `main` is still tested after each merge (point 5), but a deploy needn't wait for it. Architecture §8.5 says what a deploy needs |
| [94](#94) | Editors invite editors | Active | The history and the start page may show a name without its address, and Litljómi's mark also chooses what they say of a publication (95, 102) |
| [95](#95) | Publication history names who published, without addresses | Active | Extended by 111: also who withdrew, and who last saved the draft |
| [96](#96) | A preview follows its entry's latest saved draft until its token expires | Active | A link shared with someone outside is to show the version shared, by 113.2, once built |
| [97](#97) | Agent Workflow 2.0: agents finish what is authorized; a PASS holds while its conclusions do; the advisor runs with the database suite | Active | Point 7: what counts as the suite having passed is widened by 98. Points 2, 4 and 8 amended by 115, and point 6 by 121 |
| [98](#98) | A release doesn't wait for CI to test the same files twice; waiting for a deployment by its commit; rolling back | Active |  |
| [99](#99) | Links to other sites open in a new tab; the destination alone decides | Active |  |
| [100](#100) | The site's figures in the editor: read from Litljómi's Umami on request, for DLD as the pilot | Active in part | Point 2's "no cache" is narrowed by 101: the view may hold what it read in the browser's memory while it is open. Point 4 is narrowed by 102: the start page reads a 30 days' summary. Point 5 is widened by 122.16, when Litljómi's module names its website. The rest stands. How it works now: architecture §2.3 |
| [102](#102) | The start page I.2, a shared visual foundation, and universal search | Active in part | That lists and editing keep how they work is narrowed by 103: lists gain views, and the editor's pages a new layout. The rest stands. How it works now: architecture §2.4; how it looks: design-system.md. Search is to reach beyond titles (102.5) by 113.4, once built |
| [101](#101) | „Tölfræði“ may hold its figures in the view's memory, briefly, while it is open | Active in part | Points 1 and 2 stand. Point 3's read-ahead is superseded by the entry's addendum of 2026-12-18: each period is one result, read on intent or choice. How it works now: architecture §2.3 |
| [103](#103) | Phase II: every page in the start page's design; a list's views are the module's; order by hand in every view | Active | Released 2026-12-18. How it looks: [design-system.md](design-system.md); a module's `views`, `create` and `icon`: [architecture.md](architecture.md) §3.2. „Tölfræði“ (103.7) has pages by title and sources by service since 2026-12-29, by 113.5, with no new figure and nothing summed ([architecture.md](architecture.md) §2.3). 103.7, which left out more figures in „Tölfræði“, is amended by 122.8 when built: a module may name the events its page shows |
| [104](#104) | Phase II.1: three kinds of overlay, the pickers in the library's design, icons on questions, solid red for what can't be undone | Active | How it looks: [design-system.md](design-system.md), "Overlays" |
| [105](#105) | The sidebar, P.2 · A: the tenant in type with its website, the wordmark above the foot, 288 px, an account menu | Active | Changes the sidebar of 102 and 103; the platform console is out of scope. How it looks: [design-system.md](design-system.md) |
| [106](#106) | The account page in three cards, D „Þrjú spjöld“ | Active | How it looks: [design-system.md](design-system.md), "Account" |
| [107](#107) | The publishing architecture: content published explicitly, shared properties by themselves, „Send again“, proof by what changed, retention by expiry, an activity record for editors | Active | Completed, and the initiative closed on 2026-12-28: every stage live and every switch on for every tenant (109, 110). Amends 51.4 and 89. How it works now: architecture §4.6, §6.2, §7.1, §7.2 and §7.4; the switches and the records' queries: [operations.md](operations.md), section 12. The plan: `docs/plans/publishing-architecture.md`, deleted at the close and kept at commit `42111ac2` |
| [108](#108) | The newest request wins | Active | For publish, unpublish and „Send again“ alike (§6.2) |
| [109](#109) | Decision 107 completed by controlled verification in place of the observation periods | Active | Amends 107.10 and 107.11: the gates' periods and counts give way to the revised criteria in the plan's section 8; sessions write the switch rows that pass them. Stage 6 stays out. Carried out on 2026-12-27: every activation and the cleanup passed (history.md) |
| [110](#110) | Stage 6, the editor's publishing: the site and the draft as two lines, recovery without „Senda aftur“, feedback in the line, badges for what is on its way or wrong, undo beside the field | Active | The design on the canvas pages „V · Birting (stig 6)“ and „V.2 · Birting, fágun“. Released 2026-12-28; on Einar's approval `asset_undo` is on for every tenant since 05:27:18 UTC and `send_again` since 05:35:04 (the entry's addendum). How it looks: [design-system.md](design-system.md) |
| [111](#111) | Stage 7, „Fyrri útgáfur“ and „Virkni“: versions by what changed, a restore from a comparison, a diary with „Sýna eldri“, nothing claimed that isn't recorded | Active | Extends 95 and 102.4 (item 6) and amends the Guarantee in architecture §4.4 (item 7); lifts the exclusion in 107.11 |
| [112](#112) | The platform's mail addresses at `vefstjorn.is`: one each for mail to clients' people, internal mail, its recipient, and correspondence | Active | Switched in production on 2026-12-28 ([environment.md](environment.md), section 6) |
| [113](#113) | The product evaluation: what "Pursue" means, the rulings it reopens (scheduling, preview, search, „Tölfræði“, PDF documents, a replaced draft, passwords), the principle for mail, and three initiatives set apart | Active | The changed rulings take effect as each is built; until then the earlier ones bind as written. **Built and in force since 2026-12-29: items 4, 5, 7 (as 114 has it) and 8. Item 1 is built since, each half behind a switch (`scheduled_withdrawal`, `scheduled_publishing`). Item 3's mails are built, behind two (`publish_mail`, `help_request`). Which tenant has one on: [status.md](status.md). Item 2's „never silently display published content“ has exceptions: 119.4.** Item 5's "no new figures" is amended by 122.8 when built. The dispositions: [opportunities.md](opportunities.md); what was built of them, in the Phase V programme, which closed on 2026-12-31: [history.md](history.md), "Shipped initiatives" |
| [114](#114) | Phase V resumed with increments 5 and 6 and the friction record: search in text inside the tenant boundary, a strictly anonymous friction record, uses as references only, a replaced draft kept seven days, a copy that is always an unpublished draft | Active | Carries out 113.4 and 113.7 and amends the Guarantees in architecture §4.3, §4.5, §4.6, §5.5 and §8.3. Released 2026-12-29 on Einar's approval (the entry's addendum), with six further rulings: among them, each replaced draft kept as its own copy, where 113.7 said one |
| [115](#115) | The same rigour, spent once: one full browser run and one rehearsal for a release, the look apart from the release, a written rule for features with many states, at most three builders, and a trial of the browser suite on GitHub | Active in part | Amends 97.2, 97.4 and 97.8. Point 7, the trial, is ended and point 2 replaced by 121. Point 6's limit of three builders is removed by 123; the rest of the point stands |
| [116](#116) | Phase V, increment 7, images and files, in two releases: only alt text is read from a file, credits and captions stay the editor's; a derived record of each image use's alt text; an answer fills a file's default only where there is none; publishing several entries may succeed in part | Active | Both releases live since 2026-12-30. Narrows MD-09. Amends the Guarantee in architecture §4.5 with the second release, and extends its lists of what an editor may write, and §4.6's set of functions, with the first |
| [117](#117) | Phase V, release 1: increment 8, people and the start page, with the preview of an unfinished draft; who is named, what is stored and what it may never become; the programme's order in five releases | Active | Amends 94.4, 94.5, 102.4, 111.6 and 111.7 on who is named and how, and architecture §4.4, §4.5, §4.6, §7.5 and §8.3, each when built (113.11) |
| [118](#118) | Phase V, releases 2 to 5: carried out in Einar's absence, on one authorization | Active | Authorizes the releases that 117.9 left waiting. Its points are the session's reading, which he hasn't seen |
| [119](#119) | An outside reader of a shared draft, what they type, and the server asking addresses that editors typed | Active | Settles §8.1 and §8.3 for PP-01 and ST-03. Excepts three cases from 113.2's "never silently display published content". Changes a Guarantee of §7.5: what a preview's answer holds (point 6) |
| [120](#120) | A photo request link: somebody without an account sends photos into a bucket of their own; nothing of ours decodes one before an editor has taken it; the tray's pictures are the editor's browser's to draw; image transformations stay off | Active | Settles §8.1 and §8.3 for MD-10, which 119 left open. Changes Guarantees in architecture §4.3, §4.5, §4.6, §5.6, §8.1, §8.3 and §8.5, each when built (113.11). No client gets the switch before point 9 is answered and point 12 is ruled on |
| [121](#121) | The browser suite's full run is GitHub's, in five parts; the local run is the fallback | Active | Ends the trial of 115.7, replaces 115.2, amends 97.6. Changes a Guarantee in architecture §8.5 |
| [122](#122) | Litljómi's own site on Vefstjórn, and what it brings for every tenant as options a module turns on: inline code, tables and site-drawn components in rich text, an address chosen before first publication, SVG files, and the events „Tölfræði“ shows | Active | Amends 81, 100.5, and 113.5 with 103.7, each when built. Changes Guarantees in architecture §5.4 and §5.6, and the lists in §4 its new column or function belongs in, each when built (113.11). Enabled first for Litljómi's tenant alone |
| [123](#123) | How many builders work at once is the session's judgement, by the parts' independence, what there is to build with and what integrating them costs; no fixed number | Active | Amends 115.6: the limit of three is gone, the rest of the point stands. Every review and verification requirement is unchanged |

## The decisions

### 1

*Active.*

1. **GraphQL is disabled** (`drop extension if exists pg_graphql`). The Hub does not use it, and dropping it removes a surface. A1 still tests the endpoint.

### 2

*Active.*

2. **Slugs** must match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, enforced by a check constraint. Icelandic characters are transliterated in the editor (þ→th, ð→d, æ→ae, ö→o, á→a, é→e, í→i, ó→o, ú→u, ý→y). This matches the LABAK repository's existing slug rule ("lowercase ASCII with hyphens").

### 3

*Active in part. More messages have been added since, for singletons among others; the migrations hold the list.*

3. **Errors from `api` functions** use `raise exception` with SQLSTATE `P0001` and one of these messages: `version_conflict`, `not_found`, `slug_locked`, `slug_taken`, `forbidden`, `invalid_reference`, `published_reference`, `tenant_inactive`, `not_published` (M5-01). Integrity checks enforced by constraints and AFTER triggers raise their own SQLSTATEs, which the editor maps to a generic error: `23514` for check constraints and the AFTER checks (`drafts.version must increase by exactly 1`, `<table>.<col> must equal auth.uid()`, write-once `first_published_at`), `23503`/`23505` for keys, `22P02` for a malformed `_ref`, `54000` for the reference-extraction limits (decisions 27–29). The editor maps each `P0001` message to its own Icelandic text, and the integrity SQLSTATEs to one generic Icelandic error.

### 4

*Active.*

4. **Worker reads** go through `service_role`-only functions in `api`, because `cms` is not exposed even to the secret key's REST client.

### 5

*History. The full CLI came with M4 (58).*

5. **Provisioning in M1** is a minimal CLI over `service_role`-only `api.admin_*` functions: tenant, site, editor. The full CLI is M4.

### 6

*Active.*

6. **The fixture site** is `apps/demo-site` in the monorepo. It is test infrastructure, not a client site (§9.1 does not place it).

### 7

*Active.*

7. **The live-check marker parser** lives in the SDK and is shared by the worker and the sites' tests, so both sides read the same contract.

### 8

*Active.*

8. **Concurrency tests** use a Node harness with several real Postgres connections (`tests/integration`), because pgTAP runs in one session.

### 9

*Active.*

9. **Publish triggering:** the server action calls `request_publish`, then uses Next.js `after()` to POST the request ID to the internal worker route. The worker route sets `maxDuration = 300`.

### 10

*Active in part. Alerts also go out by email since M3 (50.5, M3-2).*

10. **Alerts in M1** are written to `audit_log` and logged with `console.error` under the prefix `[cms-alert]`. Email alerts are M3.

### 11

*Active.*

11. **Actor columns cannot be spoofed.** The spec grants editors `INSERT` on actor columns (`entries.created_by`, `drafts.updated_by`, `assets.created_by`, `publish_requests.requested_by`). A trigger, `private.force_actor()`, overwrites them with `auth.uid()` whenever `auth.uid()` is not null. That keeps the spec's grants and enforces its intent that editors cannot choose what is recorded (§4.7). `requested_by` matters most, because the worker re-checks the requester's membership at commit.

### 12

*Active.*

12. **Audit actor for system events.** `audit_log.actor_id` is nullable. Provisioning through `api.admin_*` and worker events with no requester record `actor_id` null and an action prefixed `system.`. Editors still cannot write another user's ID.

### 13

*Superseded. Replaced by 42.4: vendored `npm pack` files.*

13. *(Replaced by decision 42.4: vendored `npm pack` files on the LABAK branch until a second site arrives.)* **SDK packages for the LABAK staging build.** Spec §9.1 says sites use the SDK and renderer from a private registry (GitHub Packages). The LABAK staging project on Vercel cannot resolve local `link:` paths, so publishing the two packages to GitHub Packages moves forward into Task 28 (under G2 and G6). This is earlier than M4, but it is the spec's own mechanism.

### 14

*History. Build process.*

14. **The execution-state tool is dependency-free.** `tools/harness/state.mjs` is a Node 22 ES module tested with `node --test`, so Task 0 needs no package installation and runs before the monorepo exists.

### 15

*History. Build process.*

15. **Execution state is repository data.** `docs/execution/state.json` is authoritative; `progress.md` is generated from it. Conversation history is never a source of truth for progress.

### 16

*History. Build process.*

16. **Bootstrap Data API exposure (implementation sequencing, not an architectural change; Einar, 2026-11-01).** PostgREST fails its health check when an exposed schema does not exist, and `api` is created only by Task 4's migration. So Task 2 sets `[api] schemas = ["graphql_public"]` (Supabase's own schema only; no application schema) as a temporary bootstrap value, and Task 4 sets `["api"]` in the same commit as the migration that creates `api`, `cms` and `private`, then verifies that the API works and that `cms`, `private` and `public` are not exposed. At no point is anything exposed beyond §4.2. *Corrected 2026-11-01 (decision 17, F2): the first version of this decision used `[]`, but PostgREST then falls back to exposing `public`; `["graphql_public"]` rejects `public`.* Evidence: `docs/verification/m1-gates.md` (pre-flight, 2026-11-01) and `docs/execution/reviews/task-02-r1-security.md`.

### 17

*History. Build process.*

17. **Corrections to Task 2 after its security review (corrections to this plan, not architectural changes; Einar, 2026-11-01).** F1: `tests.act_as_owner()` resets the role **and** clears `request.jwt.claims`, so `auth.uid()` is null in owner context and the actor triggers of decisions 11 and 12 behave as for system events. F2: the bootstrap Data API value is `["graphql_public"]` (decision 16). F3: `[auth.email] enable_signup = true` keeps the email provider (magic link and one-time code, §4.4) enabled, while self-registration stays off through `[auth] enable_signup = false`; with `[auth.email] enable_signup = false` the whole email provider is disabled, which contradicts §4.4. Minor: `_helpers.sql` fails at once outside a transaction; the `db:test` wrapper reports a missing Supabase CLI; the Task 3 runbook states that `enable_confirmations = false` is local-only. *Corrected 2026-11-02 (decision 19): calling `enable_confirmations = false` harmless for local use was wrong. With it off, `double_confirm_changes` has no effect and one click on the new address's link moves an account; confirmations are now on locally and on hosted.* Evidence: `docs/execution/reviews/task-02-r1-security.md`.

### 18

*Superseded. Replaced by 72: the hook now allows passwords and refuses the rest.*

18. **Passwordless sign-in enforced by a Custom Access Token hook (N1; approved by Einar on 2026-11-02 as an architectural and implementation decision; spec §4.2, §4.4, §4.5, §11.2 revised).** Einar in chat, 2026-11-02: "I approve the hardened Custom Access Token hook as the solution to N1, and I approve correcting the email-confirmation configuration." Supabase Auth allows password sign-in whenever the email provider is on; the Password Verification Attempt hook needs Teams or Enterprise, the Custom Access Token hook is available on Free and Pro. `private.passwordless_access_token(event jsonb) returns jsonb`: `plpgsql`, `stable`, `SECURITY INVOKER`, `search_path = ''`, reads no tables. It issues a token only when `authentication_method` is `magiclink`, `otp`, `totp`, `recovery`, `invite`, `email_change` or `token_refresh`; for `token_refresh` and `totp` the session's `amr` must be a non-empty array of objects whose every `method` is in the email list or `totp`; otherwise it returns `{"error": {"http_code": 403, "message": "Only email sign-in is allowed"}}`. Grants: `usage` on `private` and `execute` on the function for `supabase_auth_admin` only; `execute` revoked from `public`, `anon`, `authenticated`. Enabled by `[auth.hook.custom_access_token] enabled = true`, `uri = "pg-functions://postgres/private/passwordless_access_token"`. Implemented in Task 4 (function, pgTAP tests, local config), regression-tested over HTTP in Task 12, set up on hosted by the Task 3 runbook (executed in Task 28), verified on staging in Task 29. Known limitations: a user can still set a password (it never signs in); the password endpoint returns 403 for a correct and 400 for a wrong password; the hook can be switched off in hosted settings, so every hosted project is checked; access tokens issued before it is enabled stay valid until they expire (at most `jwt_expiry`, one hour), so all sessions are revoked when it is first enabled (refresh then fails, and the fail-closed `amr` rule refuses any earlier password session on refresh); the hook must answer within 2 seconds and fails closed, so a slow or unavailable database blocks sign-in rather than allowing passwords; refused password attempts leave no row in `auth.audit_log_entries` and appear only in the Auth logs; the password endpoint also reveals `user_banned` and `email_not_confirmed` (Supabase default); a configuration push or dashboard change without the hook switches it off; with `secure_password_change = false`, anyone holding an editor's session can set a password, which revokes the editor's other sessions (the editor signs in again by email); holders of the JWT secret or the secret key can issue tokens without it (by design, §8.1); enabling sign-up, MFA recovery codes, WebAuthn, phone MFA or passkeys needs the allowlist revisited; verified on local GoTrue v2.197.0 only until Task 29. No other authentication service or custom login system. Evidence: `docs/verification/n1-passwordless-investigation.md`, `docs/execution/reviews/n1-investigation-security.md`, and the investigation's probes, copied unchanged into `docs/verification/n1-probes/` (HTTP probe 25/25, hook unit test 30/30, adversarial scripts, email-change script); Tasks 4 and 12 reproduce them as tests.

### 19

*Active.*

19. **Email changes need both addresses to confirm (N2; security correction to decision 17, approved by Einar on 2026-11-02).** Einar in chat, 2026-11-02: "I approve the hardened Custom Access Token hook as the solution to N1, and I approve correcting the email-confirmation configuration." `[auth.email] enable_confirmations = true` and `double_confirm_changes = true`, locally and on hosted. With confirmations off, GoTrue skips the double confirmation: one click on the new address's link moved an account (reproduced 2026-11-02). Task 2's configuration is corrected with a regression test; Task 12 adds the HTTP regression; Task 29 verifies it on staging.

### 20

*Active in part. Still checked after every Auth change; what is checked is inverted by 72.*

20. **Verifying that the passwordless hook stays active (Einar, 2026-11-02).** Einar in chat: "Authentication monitoring: Include a procedure for verifying that the passwordless Auth hook remains active, particularly after changes to hosted Auth settings. Defer recurring automation until the staging environment exists." The Task 3 runbook includes a manual verification procedure, run after enabling the hook, after any hosted Auth configuration change or configuration push, and before each acceptance; recurring automation is deferred until staging exists (Task 28 or later, by a separate decision).

### 21

*Active. Additional protection; a password now signs in (72).*

21. **`secure_password_change` enabled as additional protection (Einar, 2026-11-02).** Einar in chat: "Secure password changes: I approve enabling `secure_password_change`, subject to verifying the exact configuration and behavior locally. Document its limitations accurately; it is additional protection, not a substitute for the passwordless Auth hook." `[auth.email] secure_password_change = true`, locally and on hosted, after local verification. Behaviour, read in Supabase Auth v2.197.0 (`internal/api/user.go`) and verified locally on 2026-11-02 (`docs/verification/decision-21-secure-password-change.md`): a password change needs a reauthentication nonce (`GET /auth/v1/reauthenticate` emails a 6-digit code, then the update carries it as `nonce`) only when the session is missing or more than 24 hours old (HTTP 400 `reauthentication_needed` otherwise); a session under 24 hours old changes the password without one; a user with MFA enrolled needs an `aal2` session (HTTP 401 `insufficient_aal`); every password change revokes the user's other sessions, while the session that made it stays valid. It is not a requirement for fresh email verification on every password change, and the passwordless hook (decision 18) remains the control that keeps passwords from signing in. The runbook records this verified behaviour.

### 22

*Active in part. Still how execution is proven; since 72 a password signs in, and what the hook refuses is listed in §4.4.*

22. **The hook's execution as `supabase_auth_admin` is proven over HTTP, not by a role switch in pgTAP (correction to Task 4 Step 4b; Einar, 2026-11-02).** The pgTAP role `postgres` is not a superuser and cannot `set role supabase_auth_admin` (permission denied), and supautils reserves that membership, so it cannot be granted (verified on the local stack, 2026-11-02). Einar chose, in chat, "Static grants + HTTP (Recommended)": the allowed and refused cases run in pgTAP as the test role; pgTAP proves exactly what `supabase_auth_admin` may do (execute on the hook, the `aclexplode` grantees, `usage` on `private`, nothing else in `api`, `cms` or `private`); execution as that role is proven by Supabase Auth itself, which connects as `supabase_auth_admin` and whose hook fails closed: Step 4b's HTTP spot check (magic link succeeds, password sign-in 403) and Task 12's HTTP regression. No harness change.

### 23

*Active.*

23. **Rich-text dependencies and the editor entry point (spec §3.1 revised; Einar, 2026-11-02).** Task 14's security review found that the plan gave `packages/rich-text` dependencies on Zod and Tiptap while spec §3.1 said "none (React as peer)". Einar chose, in chat, "Amend spec, split entry": §3.1 now allows Zod and the MIT Tiptap core packages, and the Tiptap configuration (`richTextExtensions()`) is exported only from a separate entry point, `@litljomi/rich-text/editor` (`src/tiptap.ts`, package `exports` `"./editor"`), used only by the CMS app. The main entry point `@litljomi/rich-text` (schema, plain text, projection, renderer) imports nothing from Tiptap, so sites never load it. He also chose "Rule now; continue both" (Lane A continued while Task 14 was fixed).

### 24

*Active.*

24. **`packages/schema` may depend on `@litljomi/rich-text`'s main entry point (spec §3.1 revised; Einar, 2026-11-02).** Task 15's implementer stopped before writing anything: the plan has `schema`'s `richText` field consume `richTextDocSchema` and `projectRichText`, while §3.1 allowed `schema` only Zod. Einar chose, in chat, "Allow rich-text main entry": `packages/schema` may depend on Zod and `@litljomi/rich-text`'s main entry point, never `@litljomi/rich-text/editor`. There is no cycle (`rich-text` does not depend on `schema`), and sites already import that entry point.

### 25

*Active.*

25. **Reference extraction by a recursive walk; canonical UUIDs (spec §4.3 revised; Einar, 2026-11-02).** Task 7's implementer stopped before editing: `jsonb_path_query(p_data, 'strict $.**._ref')` returns matched values but not their locations, so `private.extract_refs` cannot produce the `path` that `draft_refs`/`revision_refs` need and that Task 11 compares. Einar chose, in chat, "Recursive walk + cross-check": `private.extract_refs(p_data jsonb) returns table(path text, ref uuid, kind text)` walks the document recursively (`jsonb_each`, `jsonb_array_elements with ordinality`) and returns each reference's location as jsonpath text pointing at the reference object (keys quoted, e.g. `$."list"[0]."link"`); the A13 test also asserts that the walk finds exactly the references `jsonb_path_query(…, 'strict $.**._ref')` finds. He also chose "AFTER on every update": the draft refs trigger is `AFTER INSERT OR UPDATE ... WHEN (old.data IS DISTINCT FROM new.data)`, re-checked in the function; and "Canonical UUID strings only": a `_ref` that is not the lowercase hyphenated 8-4-4-4-12 form, or is JSON `null`, raises `22P02`. In his words: "Make sure packages/schema's refSchema also requires the canonical lowercase 8-4-4-4-12 form, so all three layers reject the same references." So `packages/schema`'s `refSchema` and `packages/rich-text`'s reference schema require the same form.

### 26

*Active in part. `private` has since gained the trash's four helpers (§4.5).*

26. **`private.extract_refs` executable by `authenticated` and `service_role` (spec §4.5 revised; Einar, 2026-11-02).** Task 7's implementer stopped before editing: the reference triggers run as the invoking role, and a call from a trigger function to `private.extract_refs` needs `USAGE` on `private`, which `authenticated` and `service_role` did not have (rolled-back probe: "permission denied for schema private"). Einar chose, in chat, "Grant usage + one function": `grant usage on schema private to authenticated, service_role` and `grant execute on function private.extract_refs(jsonb) to authenticated, service_role`, nothing else in `private`; `anon` has nothing; the Auth hook stays executable by `supabase_auth_admin` only. Task 4's catalog assertion "authenticated has no usage on private" and Task 5's service_role/private assertions are replaced by assertions of exactly these grants (Task 7). Also accepted by the controller: `draft_refs` and `revision_refs` primary keys start with `tenant_id` (`(tenant_id, entry_id, path)`, `(tenant_id, revision_id, path)`), so a duplicate key cannot reveal another tenant's rows; `cms.revisions` gains `unique (tenant_id, id)` as the `revision_refs` FK target; `_ref` is validated before `_kind`.

### 27

*Active.*

27. **Nesting-depth limit and a lean reference walk (spec §4.3 revised; Einar, 2026-11-02).** Task 7's security review found that the recursive walk in `private.extract_refs` carried each subtree and its growing path on every level, so its cost grew with the square of the nesting depth: one editor's ~930 KB, 10,000-deep draft wrote 3 GB of temp files in 8 s, and without a timeout (service_role) it filled the disk. Einar approved "Cap at 128 + lean walk" in chat: "reject draft and revision data nested deeper than 128 JSON levels, checked in linear time before the walk, with error 54000, and make the walk skip ref-free subtrees without carrying full subtrees. Amend spec §4.3 accordingly, and add the regression test bounding run time on a deep ~1 MB document. 'Any depth' was meant as 'the extractor misses no nested reference', not unlimited nesting. 128 leaves room for rich text's ~100 levels inside list or group fields." He also asked to park a note for Task 11: consider a statement timeout on the worker's `service_role` functions as defence in depth, since `service_role` currently has none.

### 28

*Active in part. The key-length rule is replaced by 29; the depth and reference limits stand.*

28. **Key-length and reference-count limits on reference extraction (spec §4.3 revised; Einar, 2026-11-02).** Task 7's fix for decision 27 (`a730140`) bounded the depth but not the path length: every reference stores its full path, so long keys under the 128-level limit (for example 100 levels of 900-character keys with 13,000 references, about 1 MB) still wrote gigabytes of temp files. Einar ruled in chat: "Bound reference extraction by key length and reference count, in addition to the 128-level depth limit: reject draft and revision data that contains any JSON object key longer than 64 characters, or more than 1,000 references in one document. Both are checked in linear time before the walk, with error 54000. Real keys come from our schemas and the rich-text format and are short, and 1,000 references is far above any real document, so the worst case is bounded at a few MB. Add regression tests bounding the temp-file and run time for the long-key probe and for a document at each limit. Also park for Task 11: a statement timeout on the worker's service_role functions as defence in depth." A key of exactly 64 characters and exactly 1,000 references are allowed; 65 and 1,001 raise `54000`. The statement timeout is recorded for Task 11 in `docs/execution/deferred-minors.md`.

### 29

*Active.*

29. **Object keys restricted to `^[A-Za-z0-9_-]{1,64}$`; a documented ~10 MB worst case (spec §4.3 revised; Einar, 2026-11-02).** Task 7's security review round 3 found that decision 28's limits did not bound extraction at "a few MB": keys were measured in characters, but paths store each key in its JSON-escaped form (a control character becomes `\u0001`), so a 117 KB document inside every limit wrote 48.8 MB of temp files; with plain 64-character keys the worst case is about 8.5 MB. Einar ruled in chat: "object keys in draft and revision data must match ^[A-Za-z0-9_-]{1,64}$. All our keys come from schema field names and the fixed rich-text format, so no stored path ever contains an escaped character. Check it in the same linear pre-walk pass, with error 54000, and verify that every existing schema, fixture and test document still passes. Accept the documented worst case of about 10 MB of temp files per statement, keep the 10 MB test bound, and add a regression test with a control-character key. No total-path-size cap." This replaces decision 28's 64-character key rule (an empty key is also refused); the depth and reference-count limits stay.

### 30

*Active. Accepted limitation.*

30. **Asset-ID existence oracle accepted (known limitation; Einar, 2026-11-02).** `cms.assets` is keyed by the client-generated `id` (§4.3), so an editor inserting an asset with another tenant's asset ID gets `23505` on `assets_pkey` (Task 8 test). Einar in chat: "accepted, not a key-design change. Using it requires already knowing another tenant's asset ID. Unpublished IDs are random UUIDs that can't be guessed, and published IDs are already public in media URLs, so it reveals nothing new." In Task 10, `api.register_asset` may map the collision to a generic error message; no further work is needed. Recorded as an accepted Minor in `docs/execution/deferred-minors.md`.

### 31

*Active in part. `service_role` later got more columns on `drafts`, for the CLI's draft migration only; the worker still never edits drafts.*

31. **`service_role` UPDATE on one `cms.drafts` column, so the commit can lock the draft (Einar, 2026-11-02).** Spec §6.2 step 1 has `worker_commit_publish` lock the draft, but Postgres allows `FOR UPDATE`/`FOR SHARE` only to a role holding UPDATE on at least one column, and Task 6 gave `service_role` only SELECT on `cms.drafts`. Einar chose, in chat, "Grant one column" (the controller's recommendation, under §4.5: "`service_role` is granted what the worker and CLI need"): `grant update (updated_at) on cms.drafts to service_role`, used only to take the lock; Task 11's migration adds it and Task 6's catalog assertion is updated to exactly that grant. The worker never updates drafts.

### 32

*Active in part. Item 1 is replaced by 34.1.*

32. **Rulings at checkpoint C1 (Einar, 2026-11-02).** Einar in chat: "I approve checkpoint C1 (Einar, 2026-11-02)." and on the seven open questions: "1. Worker statement timeout per statement on the worker's own connection, in Task 19. 2. §4.2: the no-definer rule covers functions v1 creates; Supabase's own Vault functions are outside it. 3. Align §6.2 step 5 with the implementation. 4. Keep Auth-user deletion failing closed; offboarding removes memberships first. 5. Reject links with credentials (user or password in the URL) in the shared link validator. 6. Apply the plan wording updates as one documentation change with one combined review. 7. Acknowledged." So: (1) Task 19's worker sets `SET LOCAL statement_timeout` on its own connection before each statement; no role setting. *Replaced by decision 34.1: `alter role service_role set statement_timeout = '10s'`, no own connection.* (2) spec §4.2 amended. (3) spec §6.2 step 5 amended: the commit checks the references in the copied draft data, never `draft_refs`. (4) deleting an Auth user who still has a membership fails closed (pinned by Task 12); the M4 offboarding command removes memberships first. (5) the shared href rule (`packages/schema` `link` and `packages/rich-text`) rejects URLs with a non-empty username or password.

### 33

*Active.*

33. **Tenant grant narrowed and tenant lock at commit (Einar, 2026-11-02).** Einar in chat: "(1) Narrow service_role's UPDATE on cms.tenants to (name, status). (2) The worker commit locks the tenant row FOR SHARE. Don't lock the membership row and don't add a grant on cms.memberships: a revocation that races a publish by milliseconds is an accepted, documented race under the threat model. Implement both as one small change in the next phase's first task (Task 19 owns the commit path; the grant change can go with it)." So: `service_role` UPDATE on `cms.tenants` becomes column-level `(name, status)` (it can no longer change `tenants.id`, the storage-path prefix); `worker_commit_publish` and `worker_commit_unpublish` lock the tenant row `FOR SHARE` before the status re-check, so a concurrent suspension waits for the commit; membership rows are not locked and no grant is added on `cms.memberships` — a revocation that races a publish by milliseconds is an accepted, documented race. Both are implemented as one small change in Task 19, with tests and a security review.

### 34

*Active in part. Item 5 now applies only to a type with a page of its own. Item 6 is replaced by 37.3: Playwright runs the browser tests.*

34. **Rulings on the Phase 3 pre-check (Einar, 2026-11-02).** Einar in chat: "1. Worker timeout: don't add a login role, secret or direct connection. Set it on the role instead: `alter role service_role set statement_timeout = '10s'` in Task 19's migration (and reload PostgREST's configuration). Verify over the REST API that a `service_role` request runs with that timeout, and that a statement exceeding it is cancelled. This replaces "the worker's own connection" in decision 32; the goal is unchanged. If verification shows PostgREST doesn't apply role settings on this stack, stop and ask me. 2. Approve all the new worker functions as recommended (claim by request ID, the extended read, `worker_record_alert` in Task 19; the two sweep functions in Task 21), all `service_role`-only, invoker, security-reviewed. 3. Keep HTTPS-only image URLs; prove media publication locally at the storage level, with real reachability proven on staging in Task 29. 4. If Storage can't set `immutable`, amend spec §7.2 to `max-age=31536000`. 5. The worker refuses entries without a slug with `failed_validation { code: 'slug_required' }` when the type has site pages. 6. Task 26 uses Vitest HTTP tests against `next start`. Don't install Playwright now; that decision comes with the editor tasks in Phase 4." So:
    1. **Timeout on the role** (replaces decision 32 item 1's "worker's own connection"): Task 19's migration runs `alter role service_role set statement_timeout = '10s'` and reloads PostgREST's configuration (`notify pgrst, 'reload config'`). Task 19 proves over the REST API that a `service_role` request runs with `statement_timeout = 10s` and that a statement exceeding it is cancelled (SQLSTATE `57014`). If PostgREST does not apply role settings on the local stack, the implementer stops and the controller asks Einar. No login role, secret or direct connection.
    2. **New worker functions**, each `service_role`-only, `SECURITY INVOKER`, `search_path = ''`, with catalog and grant tests and a security review: in Task 19, `api.worker_claim_request(p_request_id uuid)` (the claim rule of `worker_claim_requests` for one request: pending, or validating with a claim older than 5 minutes; skip locked; returns the claimed row or a null row), `api.worker_read_request` extended with `tenant {id, slug, status}` and, per reference, the target's `type`, `slug` and published `title` (entries) and `filename`, `mime`, `width`, `height`, `focal_x`, `focal_y`, `default_alt`, `public_path` (assets), and `api.worker_record_alert(p_tenant_id uuid, p_event text, p_details jsonb)` (inserts `system.alert.<event>` into `audit_log` with a null actor, decisions 10 and 12); in Task 21, `api.worker_tenants_to_release()` (active tenants with committed requests without `release_id`) and `api.worker_deliveries_to_retry(p_max_attempts int)` (deliveries of each tenant's latest delivered release whose notification is not `ok`, or whose live status is pending, below the attempt cap, with the release's linked requests).
    3. **HTTPS-only image URLs stay.** Locally, media publication is proven at the storage level (the object exists in `media-public` and `public_path` is set) and with `https` stubs in unit tests; reachability of real media URLs is proven on staging (Task 29).
    4. **Bundle cache header:** Task 20 probes whether Storage can set `public, max-age=31536000, immutable`; if it cannot, spec §7.2 is amended to `max-age=31536000` (bundle paths are never reused) and the result is recorded in `docs/verification/m1-gates.md`.
    5. **Slug required:** the worker refuses a publish of an entry whose `slug` is null when its type has site pages (`site[type]` in the module) with `failed_validation { code: 'slug_required' }`.
    6. **Task 26 tests** are Vitest HTTP tests against `next start` (parsing markers with `parseEntryMarkers`); Playwright is not installed now (decided with Phase 4).

### 35

*History. Implementation notes of Phase 3.*

35. **Settled points from the Phase 3 pre-check (approved by Einar, 2026-11-02: "The items you'll apply without asking are approved.").**
    - **Task 17:** an ESLint block exempts exactly `apps/cms/src/app/api/internal/worker/route.ts` and `apps/cms/src/app/api/cron/sweep/route.ts` from the `privileged/` import ban (not from the secret-key or module rules), with a lint test that the exemption covers only those paths. `apps/cms` is wired into the Vitest workspace (unit project; files `*.integration.test.ts` excluded), `pnpm typecheck` (own `tsconfig.json`, `moduleResolution: bundler`) and `pnpm test:integration` (an apps/cms integration config reusing `tests/integration`'s global setup). The package is named `cms`. `next.config.ts` sets `transpilePackages` for the `@litljomi/*` packages. Both Supabase clients use `db: { schema: 'api' }`. `verifyCronSecret` also compares in constant time. The cron route sets `maxDuration = 300`.
    - **Task 19:** `triggerWorker` lives in `apps/cms/src/lib/worker-trigger.ts` (`import 'server-only'`; it needs only `CMS_INTERNAL_SECRET` and `CMS_PUBLIC_URL`), outside `privileged/`, so Task 25's editor action can call it. `processRequestById` claims with `worker_claim_request`. An unexpected error leaves the request `validating`, so the 5-minute re-claim retries it; at 5 attempts (the claimed row's `attempts`) the worker calls `worker_reject_request(id, 'failed', …)` and alerts (§6.3). `forbidden`/`not_found` from a commit function (a concurrent re-claim) is reported as outcome `skipped`, not thrown. `RequestOutcome` gains `entryId`, `action`, `type` and `tenantSlug` (status `'skipped'` added). `title`/`sortAt` come from the type's `queryColumns(data)` method. The pre-commit projection uses a context built from the extended read (decision 34.2), sharing Task 20's context builder. The `revoked` test inserts its request as owner. The exactness test also asserts that `revision_refs` equal `draft_refs`. Task 19's Files add a migration (`supabase/migrations/20261102001100_worker_phase3.sql`) and updates to the affected pgTAP files.
    - **Task 20:** `worker_begin_release` and `worker_previous_release` return a row of nulls, not null; test `result?.id == null`. Right after `worker_begin_release` succeeds, the worker reads `worker_previous_release` and downloads that bundle; `buildRelease` also returns `bundle` and `previousBundle`. A media copy whose destination already exists counts as success. Any failure up to and including the pointer read-back (step 8) → `worker_finish_release('failed', …)`, with an error recording whether the pointer was written. All requests from the snapshot are linked to the release; `releases.error` records `{ omitted: [{ entryId, requestIds, error }] }`. An entry omitted from this build resolves to `null` for other entries, and only assets referenced by included entries are copied. `Pointer.bundle` is tenant-relative (`releases/N.json`); `p_bundle_path` is `{slug}/releases/N.json`. (For Task 25: `api.publication_status` will need the omitted state; a view change in Task 25.)
    - **Task 21:** `live_status` is recorded as `'ok'` (confirmed, the value `worker_record_delivery` expects) or `'not_confirmed'`; when only the live status is recorded, `p_notify_status` is null. `runLiveChecks` takes `ownPath: string`. After any delivered build (fast path or sweep), every request linked to that release is live-checked (publishes `present` with their new hash, unpublishes `absent`), and a site's `live_status` is `'ok'` only when all pass, failures in `last_error`. `notifySite` refuses an empty secret list (recorded as failed) and sets a request timeout. Poll and timeout values are injectable through `processAndDeliver`'s options. Pipeline tests run on `labak` with one idempotently created fake site at a fixed port (other active sites deactivated around the test as owner); port 3101 is for the real demo site. The local end to end is an opt-in script, `pnpm test:e2e-local` (stack, a first demo release, build and start both apps with `NEXT_TELEMETRY_DISABLED=1`, publish through `editorClient('editor_demo')` and `POST /api/internal/worker`, assert `live_status = 'ok'`, stop the CMS, re-fetch).
    - **Task 26:** fixture bundle files under `apps/demo-site/e2e/fixtures/delivery/demo/`, served by a small `node:http` server for `next build` and `next start`. `src/types/cms.ts` is generated by a minimal `tools/cli` command (`gen-types --module demo --out …`; sites may not import modules, §9.1), which the demo-site's `gen:types` script invokes. The package is named `demo-site`. `transpilePackages` for the `@litljomi/*` packages.
    - **All tasks:** each open row of `docs/execution/deferred-minors.md` goes to its owning task's implementer.

### 36

*Active in part. Item 1 (fixed retry interval) is replaced by exponential backoff since M3. Item 5's "confirmed with nothing to check" is replaced: such an entry is never shown as live (§7.4).*

36. **Rulings at checkpoint C2 (Einar, 2026-11-02).** Einar in chat: "C2 rulings (Einar, 2026-11-02). C2 is approved. Record these as decisions: 1. Amend §7.4 to the M1 fixed interval (one retry per sweep, up to 10 attempts), with backoff later. A delivery that runs out of attempts must raise an alert and show as "delivery failed" in Task 25. 2. Fix it in Phase 4 Lane B, before Task 25: a sweep step fails a `building` release older than the worker's maximum duration plus a margin. Finishing a release must succeed only while it is still `building`, so a late worker can't revive a failed release. 3. Defer to M3 retention, which reconciles by listing Storage against ready releases. 4. Fix it in Phase 4 Lane B with item 2: a missing private file fails the request that needs it, with a clear error code, and raises an alert. Entries already live are never dropped as a side effect. A previous bundle that can't be read fails with an alert, as now. 5, 6, 9. Accepted. Document them in the spec ("Limits" and §7.3). 5. Accepted for local tests only. 6. Task 28 verifies the role timeout on hosted Supabase first. If it is refused, stop and ask me. Fast-forward `main` to `m1/phase-1` (local only, no push). Then close Phase 3. Phase 4 starts in a fresh session." The item numbers refer to the "Unresolved issues" of `docs/execution/checkpoints/C2.md`; the second "5." and "6." are read by content as the report's items 7 and 8. So:
    1. **Delivery retries (C2 item 1):** spec §7.4 amended: in M1 a delivery is retried once per sweep, up to 10 attempts; exponential backoff for up to 24 hours later. A delivery that runs out of attempts raises an alert (Task 21 already raises `delivery.retries_exhausted`) and Task 25 shows it as "delivery failed" ("Birting á vef mistókst").
    2. **Stale `building` releases (C2 item 2):** Task 30 (Phase 4, Lane B, before Task 25): a sweep step fails a `building` release older than the worker's maximum duration (300 s) plus a margin; `worker_finish_release` succeeds only while the release is still `building`, so a late worker cannot revive a failed release.
    3. **Objects left by failed builds (C2 item 3):** deferred to M3 retention, which reconciles by listing Storage against ready (that is, `delivered`) releases.
    4. **Whole-tenant build failures (C2 item 4):** Task 30: a missing private file fails the request that needs it, with a clear error code, and raises an alert (checked before commit, so the request is never committed); entries already live are never dropped as a side effect (no projection fallback: that stays M3, §7.1); a previous bundle that cannot be read still fails the build with an alert.
    5. **Accepted and documented in the spec (C2 items 5, 6, 9):** entries with no declared checks are confirmed with nothing to check, and the two stricter live-check rules (§7.4 "Limits"); sites must not render raw author markup around entry markers (§7.3).
    6. **The end-to-end script reads the local secret key (C2 item 7):** accepted for local tests only (`tests/integration/scripts/cms-next.sh`, loopback-only).
    7. **Hosted role timeout (C2 item 8):** Task 28 verifies `alter role service_role set statement_timeout` on hosted Supabase first; if it is refused, it stops and asks Einar.

### 37

*Active in part. Items 1 (the pointer only moves forward) and 6 (editor actions resolve the tenant only through `api.my_tenants` and refuse a type outside its module) stand. The rest is build history.*

37. **Rulings on the Phase 4 pre-check (Einar, 2026-11-02).** Einar in chat: "Pre-check answers (Einar, 2026-11-02). Approve all, with two changes: 1. Task 30: drop step 4 (the pointer repair). The rule is that the pointer only ever moves forward. Steps 1–3 stay: the 270 s deadline, the database check right before the write, and never writing a pointer that names an older release than the current one. If the finish is refused or fails after the pointer was written, leave the pointer as it is and raise an alert; the release's requests stay unlinked, so the next sweep builds a newer release. A repair that writes an older release could race with a newer build and bring back a withdrawn entry. The local-only window you describe is accepted. 2. The label for `failed` is "Birting mistókst. Reyndu aftur síðar." A `failed` request is final after 5 attempts, so the label must not promise an automatic retry. Everything else is approved as recommended: Playwright 1.64.1, `sharp@0.35.5`, `@tiptap/react@3.32.2`, the C2 row triage, the local Auth config (port 3100, `email_sent = 60`, local only), `pnpm seed:local` (local only), the `publication_status` view change, and the "applying unless you object" list." So:
    1. **Task 30, pointer only moves forward.** (a) Deadline: the worker writes no pointer once 270 s have passed since `worker_begin_release` (it fails the build with an alert instead); the sweep fails a `building` release older than 420 s (`maxDuration` 300 s + 120 s margin). (b) Immediately before the pointer write, a new `service_role`-only function (invoker, `search_path = ''`) returns whether the release is still `building` and the tenant's highest `delivered` release number; the worker writes the pointer only if the release is still `building` and no delivered release has a number ≥ its own. (c) The worker reads `current.json` before writing and refuses (fails the build, alert) if it already names a release ≥ N. (d) No pointer repair: if the finish is refused or fails after the pointer was written, the pointer is left as it is and an alert is raised; the requests stay unlinked, so the next sweep builds a newer release. `worker_finish_release` already refuses a release that is not `building` (`forbidden`, Task 20); Task 30 tests that and handles it. Accepted residual window, local only (`next start` has no `maxDuration`): a worker whose storage upload hangs past the checks and completes later can leave an older pointer until the next build. Migration `20261102001400_worker_recovery.sql`.
    2. **Task 30 also owns** the deferred rows on the pointer, on `finish('delivered')` after the pointer moved, the `build-release` parts of the Task 20 quality row, and the `deliver`/`sweep` parts of the Task 21 quality row (`docs/execution/deferred-minors.md`). The remaining cheap C2 rows go to one Lane B cleanup after Task 30 (combined review, plus a security review because it touches `cms-next.sh`); the rest are accepted with a reason each.
    3. **Playwright:** `@playwright/test@1.64.1`, a dev dependency of `apps/cms` only; Einar installs its Chromium himself (`pnpm dlx playwright@1.64.1 install chromium`). This is a project test dependency and does not widen G1.
    4. **Task 22, local Auth config** (local only; hosted is Task 28's runbook): `site_url = "http://localhost:3100"`, `additional_redirect_urls = ["http://localhost:3100/auth/callback"]`, `[auth.rate_limit] email_sent = 60`, with the config tests updated. Tasks 23–25 reuse one signed-in Playwright session. The sign-in action shows one neutral message for success, an unknown email and a rate limit alike.
    5. **`pnpm seed:local`** (local only, loopback): runs the existing `seedIntegration()` so the fixed personas exist after `pnpm db:reset`; the Playwright global setup and Einar's walkthrough use it. It reads the local secret key as the integration setup does (extends decision 36.6, local only).
    6. **Task 23** gets a security review (server actions are endpoints any signed-in user can call, with the editor's session). Its actions reject a `type` not in the tenant's module and resolve the tenant only through `api.my_tenants`. A field kind without a component yet shows a notice and its value is kept unchanged. The demo module's English labels stay (deliberately different fixture tenant).
    7. **Task 24:** `sharp@0.35.5` and `@tiptap/react@3.32.2` (MIT) in `apps/cms`. The rich-text toolbar covers the v1 marks and nodes; inserting an image inside rich text is M2. It owns the two Task 14 Tiptap rows.
    8. **Task 25:** a migration (`20261102001500_publication_status.sql`) changes `api.publication_status` to one row per entry's latest request with `omitted` (from `releases.error.omitted`), `notify_attempts` and per-site counts, so "Birt á vef ✓" appears only when every site's `live_status = 'ok'`. `MAX_NOTIFY_ATTEMPTS` moves to `apps/cms/src/lib/delivery.ts` (outside `privileged/`). Labels beyond the task text: `rejected` → "Ekki heimilt að birta"; `failed` → "Birting mistókst. Reyndu aftur síðar."; a release still building, or one that failed before delivery → "Í birtingu…". `triggerWorker` stays in `apps/cms/src/lib/worker-trigger.ts`.

### 38

*Active in part. Item 2's accepted limitation stands: Auth's own `/otp` endpoint reveals whether an address has an account; the CMS's forms don't. Item 3's form is replaced by 72.*

38. **Rulings on Task 22's security review (Einar, 2026-11-02).** Einar in chat: "Rulings (Einar, 2026-11-02). Accept both: 1. Add `update-notifier=false` to a project `.npmrc`. 2. Record the OTP account disclosure (`422 otp_disabled` for unknown addresses, plus the timing difference) as a known limitation next to decision 18's. Amend Task 22's text to: "the CMS's own sign-in form shows one neutral message, so the form does not reveal whether an account exists". Note CAPTCHA protection on Supabase sign-in as a possible M3 mitigation. The Task 22 fix round is approved as you described it. Continue." So:
    1. **pnpm update check:** the project `.npmrc` sets `update-notifier=false`, so the unsandboxed `pnpm --filter cms e2e *` run does not check for pnpm updates (part of Task 22's fix round). *Amended 2026-11-02 (Einar, in chat: "pnpm-workspace.yaml"):* pnpm 11.1.3 ignores `update-notifier` in a project `.npmrc` (only auth, registry and network keys are read there; verified by the Task 22 fix implementer and the round-2 security review), so the setting is `updateNotifier: false` in `pnpm-workspace.yaml`. Also `verifyDepsBeforeRun: error` there (Einar, in chat: "Yes, add it"), so a `pnpm run` with `node_modules` out of sync with the lockfile fails instead of starting an install outside the sandbox (pnpm 11's default is `install`; until now only the user-global config prevented it). Implemented with Task 24, with a config test.
    2. **Known limitation, next to decision 18's:** Supabase Auth's public OTP endpoint (`POST /auth/v1/otp` with `create_user: false`, reachable with the publishable key) answers `422 otp_disabled` ("Signups not allowed for otp") for an address without an account and 200 for one with an account, and the response time differs because mail is sent only to known addresses. So whether an address has an account can be learned from Auth itself; the CMS's own sign-in form shows one neutral message for every outcome. Mitigated by invitation-only accounts, disabled self sign-up and the Auth rate limits. Possible M3 mitigation: CAPTCHA protection on Supabase sign-in.
    3. Task 22's text is amended accordingly ("the CMS's own sign-in form shows one neutral message, so the form does not reveal whether an account exists").

### 39

*History. Carried out.*

39. **Phase 4 rulings (Einar, 2026-11-02).** Einar in chat: "Phase 4 rulings (Einar, 2026-11-02). Phase 4 is accepted. Authorisation, under G0 and G1 only: one small follow-up in this session before Phase 5, with the usual reviews: Open question 1: agreed. The e2e exclusion is removed before any G2 work. Open question 2: accepted, deferred to M3. Open question 3: add the suspended-tenant check to `register_asset` and `update_asset`. Open question 4: show "Enginn vefur tengdur" and stop polling when the tenant has no active site. Open question 5: accepted, deferred to M3. It was tested by hand in a walkthrough on the local stack. Two clicks a moment apart were batched into one release. Two publishes 1.5 s apart gave overlapping releases (release 10 started before release 9 was confirmed), and both reached "Birt á vef ✓". So normal back-to-back publishing doesn't get stuck. Slug field: an editor typing into the prefilled slug must not produce a doubled slug. Select the suggestion on focus, or make it a placeholder, whichever is simpler. From the walkthrough (sign-in, create, autosave, publish, edit and republish, unpublish: all worked as specified): The rich-text area has no accessible name (read_page shows a bare `textbox`). Give it its field label (`aria-labelledby` or `aria-label`), with a test. Typing a date into a date field with the keyboard (14112026) left it empty in the walkthrough browser; setting the value directly worked. Check it with Playwright keyboard input. Fix it only if it's a real bug, and report what you find. Don't style anything. The CMS has no visual design yet (no stylesheet, no classes in `apps/cms`), and no plan task covers it. A separate editor design task is coming with my brief; just record the gap in the handoff notes. Stop when this is done and merged. `main` stays where it is. Don't start Task 27." So:
    1. **Before any G2 work** the `sandbox.excludedCommands` entry `pnpm --filter cms e2e *` is removed (a `.claude/**` change shown to Einar as a diff).
    2. **Deferred to M3:** the worker re-deriving or verifying asset metadata at publish (`api.register_asset` accepts editor-declared metadata), and entries left at "Í birtingu…" when a newer release supersedes theirs before every site confirms.
    3. **Phase 4 follow-up** (one change, high-tier reviews because it touches SQL, the editor actions' error mapping and e2e code): `api.register_asset` and `api.update_asset` refuse a non-active tenant with `tenant_inactive` (P0001, decision 3), in a new migration with pgTAP tests; the publish panel shows "Enginn vefur tengdur" and stops polling when the tenant has no active site; the slug field cannot produce a doubled slug (suggestion selected on focus, or a placeholder); the rich-text editor gets its field label as its accessible name, with a test; keyboard date entry is checked with Playwright and fixed only if it is a real bug, with the finding reported. No styling: the missing visual design is recorded in the handoff notes for a separate editor design task.

### 40

*History. The first editor design, built; the current look is in the design-system document.*

40. **Editor design (Einar, 2026-11-02).** Einar in chat: "Editor design (Einar, 2026-11-02). Authorisation, under G0 and G1 only: add Task 31, editor design, to the plan and `plan-index.json` (after Task 25, before Task 29, low tier; it doesn’t block Task 27), and run it. Record it as a G0 extension quoting these words." and "Goal. The CMS has no styling. Give it Litljómi’s look, so it is pleasant and obvious for a non-technical editor. Desktop first, fully usable on a phone. The look is the same for every client; the tenant’s name shows in the header." and "Two steps, with a stop between" and "Reviews: one combined review per round. The reviewer also looks at the screenshots for layout breaks, contrast and the accent rule. Run your boundary check as usual; a security review only if the diff touches the security boundary. A round with only Minors passes." and "Stop when Task 31 is done and merged. `main` stays where it is. Don’t start Task 27." So:
    1. **Task 31** (Phase 4, Lane A, low tier, dependsOn 25; Task 29 also depends on it; Task 27 does not) carries the full brief: tokens, the accent rule, the two self-hosted fonts with the SIL OFL notice, Tailwind 4 at an exact version at least two weeks old, the CMS's own components, the specific needs, and the two steps with Einar's screenshot approval between them.
    2. **Recorded, not fixed:** sign-in fails when the magic link is opened in a different browser or device from the one that requested it (`pkce_code_verifier_not_found`; Einar hit this). An open issue for Einar's decision in the handoff notes; not part of Task 31. *Resolved by decision 41 (Task 32).*

### 41

*Active in part. Item 3's trusted site author stands. Of item 1, the rules for emailed links stand: verified only by the button's POST, usable in any browser, redirecting only to a validated path. Signing in by magic link is replaced by 72.*

41. **The finish line to C3 (Einar, 2026-11-02).** Einar in chat: "Authorisation (Einar, 2026-11-02), under G0, G1 and G7 only, through C3. Record each item as decisions, quoting these words." So:
    1. **Task 32, cross-device sign-in and status tones.** Einar: "New Task 32: cross-device sign-in and status tones. High tier. It runs in parallel with Task 27, in a CMS worktree. C3 follows both Tasks 27 and 32, and Task 29 also depends on Task 32; update the plan and `plan-index.json` accordingly." and "Sign-in: a magic link must work in any browser or device, not only the one that requested it (today a different browser fails with `pkce_code_verifier_not_found`; I hit this myself). Use Supabase’s server-verified link. The `magic_link` template links to a CMS route with `token_hash` and `type`, and the server calls `verifyOtp`. Email security scanners open links automatically, so the link opens a page with one “Halda áfram” button, and only that button’s POST verifies the token. Any redirect target after sign-in is a validated relative path. Update the Icelandic templates in `supabase/templates/` and the hosted-template section of docs/runbooks/production.md. Prove with a test that decision 18’s passwordless hook still issues the token. Add an e2e test that requests the link in one browser context and opens it in a separate one, ending up signed in." and "Status tones: “Tekið af vef” gets the neutral tone, and “Enginn vefur tengdur” gets the warning tone. Update `status.ts`, its tests and the screenshot spec." Task 32 (Phase 5, Lane B in `.worktrees/lane-b`, high tier, dependsOn 31) comes before Task 27 in the execution order, so C3 needs both; Task 29 depends on 28, 31 and 32.
    2. **G7 for Task 27.** Einar: "G7, for Task 27: I approve G7 with `branch=hub-integration` and `push=false`. Create `hub-integration` from LABAK’s `main` at `aec9f95`, and commit locally on that branch only. Never commit to, merge into or push `main`; no push at all; no Vercel, DNS or hosting action. I’ll add the LABAK folder to this session when you ask. Before touching that repository, read the LABAK workspace’s `CLAUDE.md` (in the folder above it) and the repository’s `README.md`. Their rules apply there: copy stays verbatim, and the existing pages, layout and copy are unchanged. Task 27 uses a fixture bundle and needs no database, so it can run at the same time as Task 32. Use ports that don’t clash with 3100 and 3101. Task 27’s visual comparison needs Playwright in the LABAK repository, and Chromium can’t run inside the sandbox. When you get there, propose one exact, narrow `excludedCommands` entry for that single command and wait for my approval. Don’t chain it, and remove it again at C3." Recorded in `gates.json` (G7 approved, `branch=hub-integration`, `push=false`, base `aec9f95`).
    3. **Lighter review rules from now on.** Einar: "Add to the threat model: “Litljómi, as the author of every site, is trusted.” Findings that need hostile markup written by the site’s author are Minor. A review round with only Minors passes. Collect questions for C3 instead of stopping, unless something is blocking: a gate, a contradiction with the architecture, a sandbox or network change, a new dependency from outside npm, or an escalation after three rounds. Everything else is unchanged: tiers, Critical and Major block, independent security reviews where the tier requires them, fix-diff re-reviews, one state commit per task, the full suite after every merge." So "Findings, deferred Minors and escalation" gains the site-author threat model, and the controller collects non-blocking questions for C3 ("Phase-level authorization" stop list narrowed accordingly).
    4. **Boundaries.** Einar: "No external actions, no push anywhere (`litljomi-cms` has no remote), and `main` moves only when I approve C3. Nothing in LABAK’s `main`, its Vercel project, labak.litljomi.is or labak.is. The network stays npm-only, and any `.claude` change is shown to me as an exact diff first. Bypass mode stays disabled." and "Don’t start Task 28."

### 42

*Active in part. Item 2, Q1 stands: a visitor already signed in is told so and keeps the session until they choose, and no address goes in the URL. Item 4's vendored SDK stands; its hosted plan is replaced by 43 and 74.*

42. **Rulings at checkpoint C3 (Einar, 2026-11-02).** Einar in chat: "C3 rulings (Einar, 2026-11-02). C3 is approved. Record these as decisions:" So:
    1. **Exclusion and `main`.** "Apply the exclusion-removal diff exactly as shown (sha256 `9d62ac1e…b8ed`). Then fast-forward `main` to `m1/phase-1` (local only, no push)." Done (`fb43e8c`).
    2. **The C3 questions.**
       - Q1: "session swap: accepted as a known limitation. Add one hardening: when a visitor is already signed in, the confirm page says so (“Þú ert þegar skráð/ur inn”), and the button replaces that session only after they press it. Don’t put the email address in the URL."
       - Q2: "add an optional `sourceLabel` text field to the labak news type (additive), and render LABAK’s existing source button with it on the branch."
       - Q3: "remove the 6-digit code paragraph from the magic-link template (local and the runbook’s hosted copy)."
       - Q4: "confirmed. A LABAK article without a public image uses the existing fallback. The Hub-side warning is an M3 item."
       - Q5: "fix the README command on the branch."
       - Q6: "not M1. Record it as an existing LABAK issue to check in a real browser before launch."
       - Q7: "add a favicon to the CMS."
    3. **Authorisation for the C3 follow-up.** "Authorisation, under G0, G1 and G7 (`branch=hub-integration`, `push=false`), in this session: one small C3 follow-up covering Q1, Q2, Q3, Q5 and Q7, with the usual reviews under decision 41’s lighter rules. Merge it, run the full suite, and update C3.md with a short addendum. Then stop." The follow-up is recorded under Task 32 and Task 27 ("C3 follow-up" below each), not as a new harness task.
    4. **Hosted plan, decided now** ("each gate is still approved separately when it is reached, in the next session"):
       - G2: "a private `einar6969/litljomi-cms`, with Actions."
       - SDK for LABAK: "vendored `npm pack` files on the LABAK branch, with the §9.1 amendment. GitHub Packages waits until a second site arrives." Spec §9.1 amended; this **replaces decision 13** and the GitHub Packages steps of Task 28 Step 1 and of the runbook (G2.5, G6.2, the token rows of section 12 and the open item in section 14), which Task 28 revises before executing.
       - G3: "Supabase Free for staging; Pro when production is created (an approved deferral of spec §2.2)." Spec §2.2 annotated.
       - G4: "Resend Free, sending from a subdomain of litljomi.is." DECISION-SMTP is settled: Resend.
       - G5: "only the litljomi.is records listed in C3." (CNAMEs for `cms-staging`, `demo-staging`, `labak-staging`; Resend SPF, DKIM and bounce MX on the sending subdomain; DMARC.)
       - G6: "Vercel Pro. I’ll do the upgrade."
       - G7 push: "before the branch is ever pushed, I turn off branch previews on the existing project `landssamband-bakarameistara`."
    5. "Don’t start Task 28. The hosted work starts in a fresh session."

### 43

*Active in part. Credentials rule stands: Einar does every login and enters every key. Sign-in is replaced by 72, hosting by 74 and 76, link lifetime is 24 hours, the sender address by 112.*

43. **The stretch to C4: Task 28 and Task 29 (Einar, 2026-11-03).** Einar in chat: "My decisions for this stretch (Einar, 2026-11-03). Record them as decision 43, quoting this message. Where they differ from decision 42 or the runbook, they replace it, and the runbook is updated to match." The message, verbatim (headings and list markers as he wrote them):

    > The finish line. M1 complete at checkpoint C4: the CMS, the demo site and LABAK’s `hub-integration` branch running on hosted staging, accepted under Task 29. This session covers Task 28 and Task 29, through C4.
    >
    > 1. Local preparation (G0 and G1), all under one review (combined, plus security for the runbook and settings changes):
    >    * Fast-forward `main` to `m1/phase-1`.
    >    * Show me the diff removing `pnpm --filter cms e2e *` from `sandbox.excludedCommands`, and apply it after my approval. From then on, I run all browser tests myself in my own terminal: give me one exact command and read back what I paste.
    >    * Amend spec §4.4 to “magic link” only.
    >    * Update the runbook to these decisions. G6.0 must state the truth: `landssamband-bakarameistara` is connected to the LABAK repository and builds labak.litljomi.is from `main`.
    >    * Pin hosted “Email OTP Expiration” to 3600 seconds and check it.
    >    * Superseded on 2026-11-17 (Einar): Email OTP Expiration is 86400 seconds (24 hours); see `docs/platform/STATUS.md` and `docs/runbooks/production.md` §6.
    >    * Prepare fresh staging secrets (webhook, cron, internal, preview). Set them through the CLIs without ever printing or committing them.
    > 2. G2, GitHub:
    >    * private `einar6969/litljomi-cms`; push `main` and `m1/phase-1` only;
    >    * Actions on: lint, typecheck, unit, and pgTAP on a local stack in CI, with no repository secrets; SHA-pinned actions.
    >    * Before the first push, scan the full history for keys, tokens and `.env` contents, and show me the findings. Supabase’s public local development keys are expected.
    >    * I’m signed in to `gh` as einar6969.
    > 3. The SDK for LABAK: `npm pack` `@litljomi/cms-sdk` and `@litljomi/rich-text` (0.1.0) into `vendor/` on `hub-integration`, and point `package.json` at them.
    >    * Add vendor/README.md with the source commit, version and checksum of each file.
    >    * Acceptance: a fresh clone of the branch, with nothing from my Mac, passes `npm ci` and `npm run build`.
    > 4. G3, Supabase:
    >    * I create a Free organisation “Litljómi” and a project “staging” in Frankfurt. Pro comes with production.
    >    * I run `supabase link` and `supabase db push` myself, with the exact commands you give me, so the database password never enters a session.
    >    * First check that the 10-second role timeout is accepted (decision 36.7); if not, stop.
    >    * Then configure per the runbook: exposed schema `api`; sign-ups off; the passwordless hook; confirmations; secure password change; Site URL and the `/auth/confirm` redirect for vefumsjon-staging.litljomi.is; the Icelandic templates; Vault site secrets.
    > 5. G4, email: my existing SendGrid, not Resend. litljomi.is is already authenticated there.
    >    * I create a key with Mail Send permission only, and enter Supabase’s SMTP settings myself: `smtp.sendgrid.net`, port 587, user `apikey`.
    >    * Sender: `innskraning@litljomi.is`, name “Litljómi vefumsjón”.
    > 6. G5, DNS: only three CNAMEs in litljomi.is, which I add: `vefumsjon-staging`, `demo-staging` and `labak-hub`, targets as Vercel gives them. No email records. labak.is is untouched.
    > 7. G6, Vercel:
    >    * I upgrade the team to Pro, run `vercel login` myself, and give Vercel’s GitHub app access to `litljomi-cms`.
    >    * Three new projects, built from GitHub:
    >       * `vefumsjon-staging` (CMS app, `main`) → vefumsjon-staging.litljomi.is
    >       * `demo-staging` (demo site, `main`) → demo-staging.litljomi.is
    >       * `labak-hub` (LABAK repository, `hub-integration` only) → labak-hub.litljomi.is
    >    * On all three:
    >       * functions in Frankfurt (`fra1`);
    >       * `noindex` (an `X-Robots-Tag` header);
    >       * custom domains public, with `*.vercel.app` behind Standard Protection;
    >       * environment variables per `.env.example`.
    >    * The sweep cron runs every minute on `vefumsjon-staging`.
    >    * Never touch `landssamband-bakarameistara`, labak.litljomi.is or labak.is.
    > 8. G7 push: `push=true` for `hub-integration` only. Never `main`, never a force-push.
    >    * Before the push I set, and confirm to you, an Ignored Build Step on `landssamband-bakarameistara`: `if [ "$VERCEL_GIT_COMMIT_REF" = "main" ]; then exit 1; else exit 0; fi`.
    >    * Give `labak-hub` the mirror image: build `hub-integration` only.
    > 9. Task 29:
    >    * Prove A6, A7, A8, A11 and A15 on staging, and re-run A1–A4 against hosted Supabase.
    >    * Automated sign-in uses the admin link route, with the staging key from my Mac’s environment only (never printed or committed). The browser tests are mine to run (item 1).
    >    * My staging account is `einsi@litljomi.is`, an editor in both LABAK and demo.
    >    * My manual check: request a link on my laptop, open it on my phone, press “Halda áfram”, publish a test article from the phone, and see it on labak-hub.litljomi.is.
    >    * No access for Sigurður in this session.
    >
    > Working rules:
    >
    > * Three sittings, with a stop and a short summary at the end of each:
    >    1. Local preparation, G2 and G3.
    >    2. G4, G5 and G6.
    >    3. The G7 push, Task 29 and C4.
    > Inside a sitting, each gate is still approved by me in my own words when reached, and recorded in `gates.json`. Approval for one gate never covers another.
    > * Network: the sandbox stays npm-only. For each gate, show me an exact .claude/settings.json diff adding only that gate’s hosts, and remove it when the gate is done. A command that can’t read its saved login is handed to me to run.
    > * Credentials: I do every login and enter every key. No password, token or key in chat, ever.
    > * Undo records: every hosted item is recorded with how to undo it, in docs/verification/m1-gates.md and the handoff notes.
    > * Cost: no cost beyond what I’ve approved. That’s Vercel Pro at $20 a month; SendGrid I already pay for; Supabase and GitHub are free.
    > * Reviews: decision 41’s lighter rules: the site author is trusted; a round with only Minors passes; questions are collected for C4 unless blocking (a gate, a contradiction with the architecture, a sandbox or network change, an unapproved cost, or an escalation).
    >
    > Stop at C4 with docs/execution/checkpoints/C4.md and a report in chat containing:
    >
    > * everything created, where, its monthly cost and how to undo it;
    > * the acceptance results, and anything that failed;
    > * how I can see it: the three staging addresses, signing in, and publishing an article that appears on labak-hub.litljomi.is;
    > * the open Minors, triaged once;
    > * LABAK’s go-live list from C3, updated with anything staging taught us.
    >
    > Boundaries throughout: nothing on labak.is, its DNS, FILMÍS, ISNIC, LABAK’s `main`, `landssamband-bakarameistara` (apart from the one build setting I change myself) or labak.litljomi.is. No production project. Bypass mode stays disabled.

    What it replaces (decision 42.4 and the runbook): G4 is SendGrid, not Resend (DECISION-SMTP: SendGrid, an existing paid account; litljomi.is already authenticated, so G5 adds no email records); G5 is three CNAMEs (`vefumsjon-staging`, `demo-staging`, `labak-hub`); the Vercel projects are `vefumsjon-staging`, `demo-staging` and `labak-hub` (not `litljomi-cms-staging`, `litljomi-demo-site`, `labak-hub-staging`); Supabase is a Free organisation "Litljómi", project "staging", Frankfurt (`eu-central-1`); the G7 safeguard is an Ignored Build Step on `landssamband-bakarameistara` that Einar sets (not turning off branch previews, and not runbook G6.0's "no Git connection" check, which cannot pass: that project is connected to the LABAK repository and builds labak.litljomi.is from `main`); browser tests (`pnpm --filter cms e2e`, the staging acceptance spec) are run by Einar in his own terminal; spec §4.4 says "magic link" only.

### 44

*Active in part. `public` stays unexposed. Item 2's refusal of a rerun is replaced (see 60): a rerun succeeds and changes nothing.*

44. **Sitting 2 rulings: auto-expose, `cms provision`, G6 (Einar, 2026-11-03).** Einar in chat:

    > 1. Auto-expose: leave it as you recommend. Add to the runbook: “`public` stays unexposed. If it ever must be exposed, turn off ‘Automatically expose new tables’ first.” Task 29 A1 confirms `public` answers 406.
    > 2. `cms provision`: approved as proposed (Task 28 Step 5, high tier). Also:
    >    * A re-run must refuse an existing tenant slug or site cleanly, with no duplicate.
    >    * If `provision editor` sends the invitation but a membership step fails, it prints the user id and which memberships are missing, so the step can be finished.
    >    * The staging editor is `einsi@litljomi.is`.
    > 3. G6: approved, with hosts diff `95b0b897…70d8`. My part first: Pro on the existing team, `vercel login`, and adding `litljomi-cms` to Vercel’s GitHub app under selected repositories only.
    > Limits:
    >    * Which projects: every `vercel` command names one of `vefumsjon-staging`, `demo-staging` or `labak-hub` (through `--cwd ~/vercel-link/<project>` or `--project`). Never touch `landssamband-bakarameistara`, its domains, or labak.litljomi.is.
    >    * Never run: no `vercel dns`, `rm`, `remove` or `alias` commands, and no deletes of any kind.
    >    * In the pane: never open tokens, billing, team members or other team settings.
    >    * Secrets: I enter every secret myself, as in section 12.
    > When G6 is done, remove the host and tell me to sign out of vercel.com in the pane. I keep the CLI login until C4, for P-2, and log it out then.

    The proposal approved in item 2 (controller, in chat): a `provision` command in `tools/cli` with `provision tenant <slug> --name <name>` (`api.admin_create_tenant`, prints the id), `provision site --tenant-id <id> --base-url https://… --revalidate-path /api/cms/revalidate` (webhook secret on standard input only; `api.admin_create_site`, Vault; prints the id) and `provision editor --email <address> --tenant-id <id> [--tenant-id <id>]` (one Auth admin invitation, then `api.admin_add_membership` per tenant); reads `.env.staging.local` without executing it under the section 7.2 rules, requires `--expect-ref` and refuses any URL other than `https://<ref>.supabase.co`; prints only ids and statuses; contacts only that host; unit tests with an injected fetch; no migration; run by Einar. It is Task 28 Step 5's tool (the step assumed a `cms provision` that no task built).

### 45

*Active in part. Item 1 stands: publish first, then deploy the site.*

45. **Before P-1: build order, first articles, link files, hosts (Einar, 2026-11-03).** Einar in chat:

    > 1. Build order: publish first, as you recommend. Put it in the runbook as the standard order for any new tenant: provision, publish once, then deploy the site. Keep the SDK failing the build on a missing release; don’t treat it as empty.
    > 2. First `labak` article: one of the old site’s articles, copied word for word from `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK/legacy-site/`. Tell me which one you suggest.
    > 3. Vercel link files: after the link step, I’ll delete the `.env.local` files in `~/vercel-link/*`.
    > 4. Sandbox hosts: remove `api.vercel.com`, since it’s unused. Show me the diff.

    Controller's suggestion for item 2: "Brauð ársins 2024" (24 Jan 2024, `2026-04-11-news-articles/Brauð ársins 2024.md`, image `2026-04-17-news-images/braud-arsins-2024.jpg`, a real photo, not a placeholder).

### 46

*Active. The `boundary-check` tool.*

46. **The A1–A4 adapter for staging (Einar, 2026-11-03, C4 question 1).** Einar in chat: "Approve adapter", to the controller's proposal in `docs/execution/checkpoints/C4.md`, question 1: a small standalone script, run by Einar with `.env.staging.local` (same reader and `--expect-ref` as `provision`), over HTTP only, that creates two never-invited test editors (`einsi+a-labak@litljomi.is`, `einsi+a-demo@litljomi.is`, created confirmed through the Auth admin API, no email) with one membership each, checks A1 (schemas 406 for anon, editor and secret key), A2 (own-tenant draft write succeeds, cross-tenant refused), A3 (a read-only `worker_*` call: secret key 200, editor refused) and A4 (own-prefix upload succeeds; the other tenant's prefix, `media-public` and `delivery` refused), and leaves the two users, two drafts and two tiny test objects on staging until production (they cannot be removed without SQL). Security review only. It replaces Task 29's "re-run `http-boundary.test.ts` and `storage-boundary.test.ts` against staging", which needs the local seed and owner SQL; the local suite keeps its loopback-only rule.

### 47

*History. Build process: closing M1.*

47. **Sitting 4: finish Task 29, close C4 (Einar, 2026-11-03).** Einar in chat, to the controller (ninth controller session), as "Sitting 4 of decision 43: finish Task 29, close C4 and M1. Work fully autonomously: no questions, no check-ins." The decisions, verbatim:

    > 1. Mark Task 28 done on the C4 evidence.
    > 2. Defer the phone check and the staging key rotation to before LABAK’s go-live, on the go-live list.
    > 3. Run A6, A7 and Task 29 items 2–11 now, with the connectors. Defer any item that can’t be done within these rules, with the reason. Don’t widen access.
    > 4. Push `m1/phase-1` to `origin` at the end, never forced. `main` stays local.
    > 5. Remove the three lane worktrees with `git worktree remove` (no `--force`), after confirming each branch is merged into `m1/phase-1`. Keep the branches.

    Connector authority, verbatim:

    > Supabase MCP connector:
    >
    > * Before any call, confirm it targets project `rwpgpfsmhhtimauvpoyt`. If not, stop.
    > * Reads: any `execute_sql` `SELECT`, `get_logs`/`query_logs` and `get_advisors`.
    > * Writes: only by calling `api` functions as the `demo` test editor `einsi+a-demo@litljomi.is`, created by `boundary-check`. Do it in one transaction: `begin; set local role authenticated; select set_config('request.jwt.claims', '<that user's claims>', true); select api.…; commit;`. Look the user id up with a read.
    > * The `demo` tenant only. LABAK’s content stays exactly as it is.
    > * Never: direct `insert`, `update` or `delete` on tables; DDL, `apply_migration`, writes to `auth.*`, `vault.*` or `storage.*`; `create_branch`, `confirm_cost`, `create_project`, `pause_project` or `restore_project`; edge-function deploys; reading or printing any key or secret.
    >
    > Vercel MCP connector:
    >
    > * Reads (deployments, logs, runtime logs, `web_fetch_vercel_url`, project and domain info) on `vefumsjon-staging`, `demo-staging` and `labak-hub`. `landssamband-bakarameistara` is read only.
    > * The only writes: `pause_project`, then `unpause_project`, on `vefumsjon-staging` for the “CMS paused” item. Unpause right after, and verify the CMS answers again and the cron resumes.
    > * Never: deploys, environment variable changes, domain, alias or DNS calls, deleting anything, or any write to `landssamband-bakarameistara`.

    Rules, verbatim: "Decision 43’s boundaries and credential rules apply unchanged. Change no code. Docs and state files only. If a test reveals a defect, record it as a failure with its evidence. Don’t fix it." Email change is deferred (it needs an inbox).

    Consequences recorded by the controller: (a) Task 28 is marked done in `state.json` by this decision, not by `state.mjs done` (no task-level reviews exist; its tools were reviewed separately: `cms provision` under decision 44, `boundary-check` under decision 46); (b) Task 29 ran its items 2–11 in `demo` through the connectors (`m1-report.md`, "sitting 4"); A6, A7 and item 2 **failed** on staging, so Task 29 stays blocked and C4 stays unrecorded in `state.json` (`state.mjs checkpoint C4` needs Task 29 done); `checkpoints/C4.md` is final and states that M1 is not accepted; the plan's fallback for A6 and A7 is "report", and no workaround was applied; (c) the connector authority above is recorded as amendments to G3, G6 and (for the push) G2 in `gates.json`; (d) the phone check, the staging secret-key rotation and the failed gates join the go-live list.

### 48

*Active in part. 48.1 (resend on any miss) and 48.2 (`{ expire: 0 }`) stand. The single resend at +31 s is superseded in part by 77.2, which says where it remains.*

48. **Clear the M1 blockers: the live check's resend timing (Einar, 2026-11-03).** *(Superseded in part by decision 77: the resend at the pointer write + 31 s remains only for a site that reads the CDN pointer.)* Einar in chat, to the controller (tenth controller session): "Task: clear the M1 blockers and accept M1 (record C4). … Record this task as decision 48." The defect and fix, verbatim:

    > * `current.json` is written with `max-age=30` (`POINTER_CACHE_CONTROL`), so the CDN can serve the old pointer for up to 30 s.
    > * `runLiveChecks` calls `resend()` on the second poll, about 3 s in, while the CDN still serves the old pointer (apps/cms/src/privileged/worker/live-check.ts, the `stale && round > 1 && !resent` branch).
    > * The site then caches that stale pointer under `revalidate: 3600`, and `not_confirmed` is final.
    >
    > Fix, per §7.4:
    > * The single re-send happens no earlier than the pointer's max-age plus a 1 s margin after the pointer was written. Derive it from the constant, not a literal.
    > * It stays inside the 60 s window, and still only once.
    > * If that moment is already past when the page is first seen stale, re-send at once.
    > * Pass the pointer-write time into the live check from `deliver.ts`.
    > * Change nothing else: no SDK change, no change to the cache header.

    Steps, in short: test first, then the fix; one `cms-quality-reviewer` review scoped to the diff and §7.4, fixes and one re-review; deploy the commit to `vefumsjon-staging` production ("The Vercel connector may create that one deployment. If it needs my terminal, give me the one command and wait."); re-run A6, A7 and criterion 2 in `demo` with decision 47's connector method, three cycles ("If any cycle fails: stop, record the evidence and report. No second code change."); then Einar's LABAK scenario (criterion 3); then close (Task 29 done, C4, push). Rules, verbatim: "Decision 43's boundaries and credential rules apply unchanged. Connector limits are decision 47's." and "The only extra write allowed is that one `vefumsjon-staging` deployment. No pause, no environment variable changes, nothing on `landssamband-bakarameistara`."

    Outcome recorded by the controller: fix `c193b70` and `0ca5aee` (quality r1 PASS with five Minors, fixed; r2 PASS), pushed by Einar (`git push origin m1/phase-1`, 4c04e58..0ca5aee), deployed `dpl_D41E52Fvuga3qT5D1zDCL3xr494s`. **Cycle 1 failed** (`m1-report.md`, "sitting 5"): the entry was being published from unpublished, so the page regenerated from the old pointer showed a 404 and no marker at all, never a stale hash, and the resend (which the fix, as specified, still triggers only on a stale hash) was never sent. Stopped there per the rules; no second code change; Task 29 stays blocked, C4 not recorded, nothing pushed after the fix.

    **48.1 (Einar, 2026-11-03).** To the controller's report of the cycle-1 failure and its question "How should the first-publish case be fixed?", Einar in chat: "Resend on any miss". Implemented as: any page check still failing after the first poll (old hash, no marker, a 404, a marker that should be gone, or any other failure) triggers the same single resend at the same moment; a failing media URL alone does not. `2d0e09a`, tests `840d3d2`; quality r1 PASS (three test Minors, fixed), r2 PASS. A second deployment and the re-run wait for Einar's push and his approval of that deployment.

    **48.2 (Einar, 2026-11-03).** After the 48.1 re-run failed, Einar in chat: "proceed how you would do for targeting optimal solutions". The controller diagnosed the sites' `revalidateTag(tag, 'max')` (Next.js 16 stale-while-revalidate: the regeneration after a webhook renders from the cached pointer) and reported the plan/spec conflict (§7.3 `revalidateTag('cms')`, immediate; Task 26 `'max'`). To the question "Approve following the spec: { expire: 0 } in the demo route now, LABAK's under G7 later?", Einar: "Approve, demo first". The demo site's route uses `revalidateTag(tag, { expire: 0 })` (`888cf6b`); LABAK's `hub-integration` route waits for a G7 approval of its own.

### 49

*Active in part. 49.1 is superseded in part by 77.2, which says where the CDN wait remains.*

49. **Sitting 6: clear the M1 blocker and accept M1 (Einar, 2026-11-03).** *(49.1, waiting for the CDN before notifying, is superseded in part by decision 77: it remains only for a site that reads the CDN pointer.)* Einar in chat, to the controller (eleventh controller session): "Sitting 6: clear the M1 blocker and accept M1." and "My decisions (record them as decision 49):" The decisions, verbatim:

    > 1. Build the recommended fix for issue 1. After writing and reading back the pointer, the worker polls the pointer’s public URL (`no-store`) until it serves release N, and only then notifies the site.
    >    * Bound the polling so the polling plus the 60 s live check fit within the worker route’s maximum duration. Check that value; don’t raise it.
    >    * If the bound runs out, notify anyway and let the live check report the truth.
    >    * Log one info line per publish with the pointer lag, one per resend, and one per live-check result (issue 5).
    >    * Keep 48, 48.1 and 48.2.
    > 2. G7: apply the same `revalidateTag(tag, { expire: 0 })` change to LABAK’s revalidation route on `hub-integration` only, in `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK/landssamband-bakarameistara`. Commit there; I push. Never `main`.
    > 3. Issue 4: set the Ignored Build Step `if [ "$VERCEL_ENV" = "production" ]; then exit 1; else exit 0; fi` on `vefumsjon-staging` and `demo-staging` through the Vercel connector (`update_project`). Change nothing else on them.
    > 4. Push the docs commits with the rest.

    Steps, in short: fix 1 test first (fake clock, fake public fetch: fresh at once, fresh after a lag, never fresh within the bound), typecheck, lint, unit and worker integration tests, one `cms-quality-reviewer` review scoped to the diff and §7.4 with one re-review, commit; fix 2 committed on `hub-integration`; Einar pushes both; set the two Ignored Build Steps and deploy `m1/phase-1` to `vefumsjon-staging` production through the connector; confirm `labak-hub` built `hub-integration` and `landssamband-bakarameistara` cancelled its build and still serves `aec9f95`; re-run three cycles in `demo` with decision 47's method ("If a cycle fails: stop and report. No further code change."), recording the pointer lag as A6's measurement; Einar's LABAK test ("M1 prófun – eyða", ends unpublished), verified "every state reached Live within 60 s of the notification", "the edit moved Live to the new hash", "the image was in `media-public` only after publishing, and answered 200 once Live" and "the unpublish passed every `absent` check"; close (Task 29 done, C4). Rules, verbatim: "Decision 43’s boundaries and credential rules apply unchanged; connector limits are decision 47’s." "The only extra writes: the one CMS deployment, the two Ignored Build Step settings, and the LABAK `hub-integration` commit." "In `labak`, only the one test item, and it ends unpublished."

### 50

*Active in part. 50.3 stands, without its exempt pusher, and so does 50.5 (its pointer lag is resolved by 77.4). 50.2's merge gate is replaced by 61 and 75. How tasks run is replaced by 75.*

50. **M2 environment, the `main` guard, and the M2 and M3 plans (Einar, 2026-11-03).** Einar in chat, to the controller (twelfth controller session): "Task: record the M2 environment decision, add a `main` guard, and draft the M2 and M3 plans." and "My decisions (record them as decision 50):" The decisions, verbatim:

    > 1. Execution environment:
    >    * M2 and M3 run as Claude Code Project cloud threads, one task per thread, with a pull request into `main`.
    >    * M4, M5, M6 and every hosted acceptance run stay local and gated.
    >    * Record in docs/execution/environment.md: the Project “CMS” settings (repository `einar6969/litljomi-cms` only; device access off; no secrets or variables; “Limited” network with package managers plus `ghcr.io`, `pkg-containers.githubusercontent.com`, `github.com`, `objects.githubusercontent.com` and `release-assets.githubusercontent.com`; a setup script that starts Docker and installs Supabase CLI 2.121.0).
    >    * Record both evaluation passes. Pass 1: images not pullable. Pass 2: db 1,405, integration 110 and unit 1,381 all pass; images from `ghcr.io`; `example.com` refused; nothing written to GitHub.
    > 2. No GitHub Pro. `main` has no branch protection. Gate: Project instructions, Einar merges every pull request, and the advisor checks each one. Record the instruction text as I give it (the paste below).
    > 3. `main` guard: add a workflow .github/workflows/main-guard.yml.
    >    * On every push to `main`, it fails unless each new commit belongs to a merged pull request (`gh api repos/{owner}/{repo}/commits/{sha}/pulls`) or is pushed by `einar6969`.
    >    * It has read-only permissions, no secrets beyond the default `GITHUB_TOKEN`, and pinned action SHAs as in `ci.yml`.
    >    * A failure is the alert; it reverts nothing.
    >    * Test its logic with a unit-testable script and a fixture.
    > 4. Plans: draft docs/plans/m2.md and docs/plans/m3.md from architecture §13.2 (M2 and M3 rows), the C4 go-live list, and `deferred-minors.md` (only the items that belong to M2 or M3).
    >    * Each task fits one pull request and has an id (`M2-01` …), a spec reference, scope, a dependency list, acceptance tests runnable on the local stack, and a `security` flag where it applies.
    >    * Mark which tasks can run in parallel.
    >    * Put hosted acceptance (A6, A8, A9, A10, A12 and the staging E2E at 375, 768 and 1440 px) in a separate final “local acceptance” section for each milestone, not as cloud tasks.
    >    * Include in M3: retries after `not_confirmed` (today final); the measured pointer lag; making CI pull Supabase images from `ghcr.io` (CI hit Docker Hub’s rate limit on 2026-11-03).
    >    * Mark the plans draft, for Einar’s approval. Don’t start any task.

    Rules, verbatim: "decision 43’s boundaries and credential rules apply. No hosted systems. Change no code outside .github/workflows/main-guard.yml, its test script, and docs." The Project instruction text is recorded verbatim in `docs/execution/environment.md` ("Decision 50").

    Consequences recorded by the controller: (a) this supersedes "Future execution environment (M2 onward)" below for M2 and M3: the C4 evaluation ran (two passes, Einar's), and M2 and M3 tasks are not executed through `state.mjs` or this plan's per-task loop; the controller does not dispatch them; (b) the guard's logic is `tools/checks/main-guard.ts` (Node standard library and the runner's `gh` only), tested by `tools/checks/__tests__/main-guard.test.ts` with fixtures in `tools/checks/__tests__/fixtures/main-guard/`; the trusted account is compared with the push event's `sender.login`; beyond the brief, a force-push or deletion of `main` by any other account also fails (an alert, nothing reverted); (c) the plans are `docs/plans/m2.md` and `docs/plans/m3.md`, status **draft**, waiting for Einar's approval; no task was started.

    **50.5 Answers to the plans' nine open questions (Einar, 2026-11-03).** Einar in chat, "My answers to the nine open questions", verbatim:

    > M2-1 Playwright in the cloud: Add its download host. UI tasks should catch regressions in their own pull request, not at the end of the milestone. The first UI thread reports the exact host it’s refused.
    > M2-2 Merge commits to update branches: Yes. No force-pushes.
    > M2-3 Singletons enforced by the database? Yes, a unique index. The architecture’s principle is that the database enforces invariants.
    > M2-4 Focal point in the bundle? Yes, additive to format 1. A focal point is only useful if sites can crop with it.
    > M3-1 The registry setting: There was none. The setup script set no registry; the CLI fell back to ghcr.io because Amazon’s registry couldn’t be reached. M3-01 must find the CLI’s own setting and cite it. It’s also not urgent: CI’s rate limit hit once and passed on re-run.
    > M3-2 Alert email: SendGrid, which is already paid for and set up for litljomi.is.
    > M3-3 Re-check asset details at publish? Yes. The worker already reads each file when it copies it, and editor-declared metadata is a gap in trust.
    > M3-4 Pointer lag: Keep it as a measured limitation. The CDN ignored the 30 s setting, so shortening it wouldn’t help, and the worker already waits out the lag.

    *(Resolved by decision 77.4: the lag remains at the CDN, but no site on SDK 0.3.0 or later waits for it.)*
    > M3-5 Webhook replay within 5 minutes: Accept it as harmless. Revalidation is idempotent and changes nothing.

    Applied to both plans (still **draft**). The Project's network list is Einar's to change; the exact Playwright host is reported by the first UI thread.

    **50.6 Plans approved (Einar, 2026-11-03).** Einar in chat: "approved." The M2 and M3 plans (`docs/plans/m2.md`, `docs/plans/m3.md` at `10b2825`, with 50.5 applied) are approved; their status lines say so. Playwright 1.64.1 downloads browsers from `cdn.playwright.dev`, falling back to `playwright.download.prss.microsoft.com` (read from `playwright-core`'s registry code); the controller gave Einar both hosts to add to the Project's network list.

### 51

*Active in part. Item 4, the two-hour withdrawal bound, stands. The rest is acceptance history.*

51. **Hosted acceptance of M2 and M3, and the rulings of 2026-11-04 (Einar, 2026-11-04).** Einar in chat, to the local controller: "You are the local controller for Litljómi CMS Hub. Run M2 and M3 local acceptance on hosted staging, as far as you can without me." The approvals, verbatim (also in `gates.json`, G3 and G6 extensions): "Approvals. Record these in `gates.json`, quoting this paragraph: I approve, for hosted staging only: G3, applying the migrations on `main` to Supabase `rwpgpfsmhhtimauvpoyt`; G6, deploying `vefumsjon-staging` and `demo-staging` by advancing the `staging` branch to the `main` merge commit, plus the environment changes this acceptance needs; and publishing test content to tenants `demo` and `labak`. You may use the Supabase and Vercel connectors on those staging projects. These approvals end when this acceptance ends." and "Hands off: `labak.is`, its DNS, FILMÍS, ISNIC, the LABAK repository, `landssamband-bakarameistara`, labak.litljomi.is, and any production project. `labak-hub` stays at `376402b`; LABAK adopts preview in M6. No new cost beyond what I’ve approved. Don’t read or write any secret values. I do every login and enter every key, and no secret goes in chat." and "Don’t mark M2 or M3 accepted; only I do that, in my own words."

    The rulings Einar asked to have recorded here. His words on each were given in pull requests and threads this session cannot read (the sandbox refuses GitHub and `gh` has no valid login), so these are taken from what `main` holds at `b73582e`; where `main` carries his words they are quoted.

    1. **Merge rule (Einar, 2026-11-04; `environment.md`, Project instructions, verbatim):** "Implementing threads never merge. Only the coordinator merges, one pull request at a time, when the branch is up to date with `main`, CI is green on that commit, and any `security` pull request has a review PASS from a separate thread for that exact commit. Nobody force-pushes, touches the `staging` branch or deploys." `environment.md` and `RESUME.md` state the gate as: a separate review thread posts `Review: PASS <full sha>`, and the coordinator merges as a merge commit when the PASS names that exact commit. The `main` guard has no exempt pusher (#43).
    2. **Security fixes, Threads A to F, all merged:** A, publishing truth ([#39](https://github.com/einar6969/litljomi-cms/pull/39)); B, preview and sign-in redirects, preview token hardening ([#37](https://github.com/einar6969/litljomi-cms/pull/37)); C, unsaved work kept per user and dropped on sign-out everywhere ([#38](https://github.com/einar6969/litljomi-cms/pull/38)); D, housekeeping release after a withdrawal, with the spec amendments ([#36](https://github.com/einar6969/litljomi-cms/pull/36)); E, withdrawal retries kept alive through the housekeeping release ([#41](https://github.com/einar6969/litljomi-cms/pull/41)); F, `api.admin_set_preview_url` and `provision preview-url` ([#40](https://github.com/einar6969/litljomi-cms/pull/40)). Their open items are in `deferred-minors.md` with owner M5.
    3. **[#42](https://github.com/einar6969/litljomi-cms/pull/42):** `api.admin_create_site` checks the preview URL (migration `20261104170000_create_site_preview_url.sql`). [#43](https://github.com/einar6969/litljomi-cms/pull/43) is the acceptance tidy.
    4. **The two-hour withdrawal bound (spec §5.6, §7.2, as amended by Threads D and E):** withdrawn content leaves public storage "within about an hour of the release that withdraws it, or about two hours when a site's live check keeps failing, whether or not the tenant publishes again". The housekeeping release waits at most one hour for the withdrawing release's retries, and then the older release expires an hour after the housekeeping release is delivered.
    5. **Copy approved by Einar, no longer drafts.** In #38 (`i18n/is.ts`, `editor`): `restoredCopy` "Óvistaðar breytingar sóttar"; `restoredCopyBody` "Þessi flipi geymdi breytingar sem höfðu ekki verið vistaðar og þær eru nú komnar í formið. Þær vistast ekki fyrr en þú velur að vista þær."; `restoredCopySave` "Vista breytingarnar"; `restoredCopyDiscard` "Henda þeim og opna vistuðu útgáfuna". In #41: `notConfirmedUnpublishDetail` "Beiðnin var send á vefinn en ekki tókst að staðfesta að færslan sé horfin þaðan." From the acceptance tidy-up in #43, not Thread E (Einar's correction, 2026-11-04), marked approved in the code: `notConfirmedRetryingUnpublishDetail` "Beiðnin var send á vefinn en færslan hefur ekki enn horfið þaðan. Kerfið reynir aftur sjálfkrafa." The comment above `notConfirmedUnpublishDetail` in `is.ts:259` still says "draft for Einar"; that is a stale comment, not a change to the ruling.

    **51.1 (Einar in chat, 2026-11-04), verbatim:** "1. Run the image-unpublish and image-replacing checks on `labak`, with a new test news item that ends unpublished. Don’t touch anything already published on `labak`." "2. The temporary Vercel Firewall rule on `demo-staging` is approved, limited to the test entry’s path. Confirm it adds no cost first, record it, remove it when the checks finish, and confirm it’s gone in C5. No firewall rule or other change on `labak-hub`. The hold after a missed check runs on `demo` with an unpublish; say in C5 that an image replacement with a missed check is covered by integration tests only." and, on the region: "the project is in `eu-west-1`: correct the records in C5 and don’t try to move it."

    **51.2 (Einar in chat, 2026-11-04):** asked "May the staging suite use the secret key in your terminal, staying off `main` for now?", Einar answered "Yes, run it". So `apps/cms/e2e-staging/` runs from Einar's terminal only, reading `SUPABASE_SECRET_KEY` from `.env.staging.local` in process, and stays on `acceptance/m2-m3`. The lint rule is unchanged, so `pnpm lint` keeps its one error on that branch (`support/auth-admin.ts:13`). If the suite is wanted on `main`, its key handling moves to `tools/cli` through a normal pull request.

    **51.3 (Einar in chat, 2026-11-04):** the draft Icelandic copy is approved. Asked to approve the 103 strings in `docs/verification/m2-m3-copy.md` (from #10, #13, #16, #17, #19, #20, #21, #25, #27, #28, #31 and #33) or to name any he would change, Einar answered: "APPROVAL DONE. RECORD IT AS SUCH." All 103 stand as written, with no change named. The `draft for Einar` comments above these strings in `i18n/is.ts` are now stale; they change no text, and tidying them is a small code change for a later pull request.

    **51.4 (Einar in chat, 2026-11-04):** "do the Vercel side!", answering the controller's offer to create `demo-next15-staging` through the Vercel connector (project, settings, three non-secret variables, domain, final deploy). Einar keeps the CNAME, `vercel link`, and `provision site` with the webhook secret. Recorded in `gates.json`, G6.

    **51.5 (Einar in chat, 2026-11-04): M2 and M3 accepted.** Asked "Do you accept M2 and M3?", after checkpoint C5, Einar answered: "accepted." The approvals of decision 51 end here. C5's four questions (fallback cases local-only, keeping `demo-next15-staging` active, HTTP 400 for a removed file, "Ekki staðfest á vef" after a confirmed removal) were not answered in that word and stay open.

### 52

*Active in part. Items 1 and 3 stand; item 4 was built.*

52. **Rulings on C5's four "Decisions for Einar" (Einar, 2026-11-04).** Einar in chat, verbatim: "Decision 52, my rulings on C5's four questions (Einar, 2026-11-04):"

    1. The four §8.5 fallback cases are accepted as local-only for M3.
    2. `demo-next15-staging`: deactivate site `280f4415-1c17-46ab-b1f3-d6da151e5d99` and keep the Vercel project. The local session does this, not a cloud thread.
    3. HTTP 400 with `NoSuchKey` is accepted for a removed file. It is Supabase's response.
    4. "Ekki staðfest á vef" must clear once a withdrawn entry is confirmed gone. Task W1 fixes this.

    Ruling 2 done by the local session, 2026-11-04, on a separate approval for that one action, by one direct update through the connector and read back: `demo-staging` is the only active `demo` site. Nothing was published and the Vercel project was not touched. Recorded in `docs/execution/gates.json`, G3.

### 53

*Active in part. Item 1 is replaced by 56. Offboarding stays parked; suspend and revoke stand.*

53. **M4's scope and where it runs (Einar, 2026-11-05).** M4 stays frozen: this decision changes its scope and does not start it. Einar in chat, verbatim: "I think the nightly export system is overkill for M4. i really dont care about it."; "I agree that M4 should focus on making CMS Hub operable by one person, with the smallest implementation that satisfies the three acceptance tests in §13.2."; "Keep the console minimal. Don't expand M4 into a general administration platform."; "offboarding doesnt need so much attention, i dont see me offboarding a client in the near future, lets just park it." Asked whether suspend and revoke-editor stay in M4: "Keep both in M4". Asked to approve the spec amendment and to agree that M4 runs locally, as decision 50 says: "GO AHEAD."

    1. Per-tenant exports run on demand from the CLI. The nightly job and the external provider are dropped, and the provider decision falls away. §13.2's restore test still uses an export. Accepted consequence: in production, recovery between exports rests on Supabase's daily whole-project backups.
    2. Offboarding is parked: it leaves M4 and no milestone owns it. §8.3 keeps the design for when it is needed.
    3. Tenant suspension and editor revocation stay in M4, through the CLI.
    4. Spec §4.6 gains `admin_set_webhook_secret`, `admin_set_tenant_status` and `admin_remove_membership`. Site deactivation gets no function, because only offboarding needed it.
    5. M4 runs locally, as decision 50 already says. Hosted actions stay gated.

### 54

*Active in part. Item 1: the repository is public or private at Einar's word, and has been both since (97). Items 5 and 6: routine documentation may be pushed straight to `main` with no further word, and consequential documentation goes through a PR (Einar, 2026-12-11).*

54. **Rulings of 2026-11-05 on the repo, W1 and docs (Einar).** Einar in chat, verbatim: "i made the repo public so i dont have to pay for extra CI billing."; "github billing is not an issue, since the repo is public. drop it."; "no secrets are in the repo."; "no need for the gated staging advance, W1 was a part of M3 which is completed and verified."; asked whether to defer or drop W1's staging run: "Drop it"; "CI IS ACTIVE AND WORKS. DONT THINK ITS NOT."; "THERE IS NEVER A NEED TO OPEN A PR WHEN THE COMMIT ONLY INTRODUCES DOCUMENTS."; "lets go, youre the new king!"; "one thing that needs attention is the github repo approach, like here youre just gonna update some docs and stuff, that could just be local stuff."

    1. The repository is public by Einar's choice. GitHub's event feed shows it public since it was created.
    2. GitHub billing is dropped as a concern. For the record: GitHub refused jobs on 2026-11-04 and 2026-11-05, and CI ran and passed on `eb4e85c` on 2026-11-05.
    3. No secrets scan has been run. The statement that the repo holds no secrets is Einar's.
    4. W1 gets no gated staging run. For the record: W1 merged after M3's hosted acceptance and is not on `staging`. It reaches `staging` when M4's acceptance advances it, because migrations apply in order, with no dedicated test of its own.
    5. A docs-only commit needs no PR, review PASS or CI. The KING applies "docs-only" as `docs/**`; `CLAUDE.md` and `.claude/**` stay under the merge rule. That boundary is the KING's reading, not yet confirmed by Einar.
    6. Docs-only commits can stay local. Pushing still needs Einar's OK. A direct push fails `main-guard` by design; that failure is expected and reverts nothing.
    7. The candidate of 2026-11-05 is the KING.

### 55

*Active.*

55. **Single-tenant restore dropped (Einar, 2026-11-05).** Einar in chat, verbatim: "restoring a tenant is bullshit, drop that from the plan." Spec §8.4, §12 and §13.2 are amended: M4 no longer delivers restore, and its acceptance has two tests, the fresh tenant and the secret rotation. This changes decision 53, item 1: §13.2's restore test is gone. For the record: recovering one tenant from a mistake now means a whole-project restore from Supabase's daily backups, which affects every tenant. M4 stays frozen.

### 56

*Active.*

56. **On-demand export dropped (Einar, 2026-11-05).** Asked whether the on-demand export should come out of M4 too, Einar in chat, verbatim: "Drop export too". This replaces decision 53, item 1: no per-tenant export exists, nightly or on demand. Spec §2.1, §8.4, §9.1, §10.1, §11.2, §12 and §13.2 are amended, and §8.3's offboarding design keeps its export step for when offboarding returns. For the record: until then, no tool pulls one client's data out. M4 stays frozen.

### 57

*History. How M4 ran; replaced by 75.*

57. **M4 unfrozen, and how GitHub is used (Einar, 2026-11-05).** Einar in chat, verbatim: "github approach okay. m4 can be unfrozen." M4 is no longer frozen, and work on it starts once Einar approves `docs/plans/m4.md`. The approach Einar accepted: GitHub is for code and CI. Docs commits stay local with no push of their own and reach GitHub in the next code PR. Code goes by branch, PR, separate review PASS and green CI. `.claude/**` changes need Einar's approval of the exact diff and go in with the next code PR.

### 58

*History. Approval of M4's plan, carried out.*

58. **M4 plan approved (Einar, 2026-11-05).** Asked "Do you approve the M4 plan, with test 1 run without a live site?", Einar in chat, verbatim: "Approve plan". `docs/plans/m4.md` is approved, and test 1 runs without a live site. Spec §4.5, §4.6 and §4.7 are amended as that plan lists: `console_*` views, audited tenant status changes, and an idempotent `admin_create_tenant`. Hosted acceptance needs its own approval.

### 59

*Superseded. Replaced by 60, then 75.*

59. **Read-only `git` and `gh` rules in `.claude/settings.json` (Einar, 2026-11-05).** Shown the exact diff each time, Einar in chat, verbatim: "Approve, apply locally", then "Approve the diff", then "Approve it". Reviews found the first two diffs left write and network paths without a prompt. The third diff stands: all of `gh` is back on `ask`, and only listed plain `git` reads and `git fetch origin` skip the prompt. Accepted limit: `git diff` on two outside paths reads them with no prompt, inside the sandbox. Replaced by decision 60.

### 60

*Superseded. Replaced by 75. Its note on 44.2 stands: a `provision` rerun succeeds and changes nothing.*

60. **Full git autonomy in `.claude/settings.json` (Einar, 2026-11-05).** Einar in a side session, relayed: "i want this session and project to have full git autonomy", "full autonomy". Offered a narrower option in this session and told that the draft takes `git` out of the sandbox, Einar in chat, verbatim: "Approve the full draft". Einar applied the file himself. It allows `git *` and `gh *` with no prompt, excludes both from the sandbox, and denies pushes to `staging` by pattern. Accepted risk: `git` can run any command outside the sandbox, including through aliases, so the sandbox and the prompts no longer bound it; those patterns may miss `HEAD:refs/heads/staging`. `CLAUDE.md`, `environment.md` and the merge rule are unchanged: PRs, a separate review PASS, green CI, Einar's word on merges (until decision 61), and every hosted gate still apply, now as rules only.

    Decision 44 item 2 said a `provision` rerun must refuse an existing slug or site. Spec §9.2's "idempotent" and `docs/plans/m4.md` supersede it: a rerun now succeeds and changes nothing.

### 61

*Active in part. The merge conditions stand (a review PASS, up to date, CI green), but the PASS may name an earlier commit whose conclusions still hold (97). The KING role is retired (Einar, 2026-12-11).*

61. **KING merges, and M4 runs without stopping (Einar, 2026-11-05).** Einar in chat, verbatim: "Merging: you don't need my approval. Merge each PR yourself once it has a separate review PASS on its exact head, is up to date with main, and CI is green on that commit." and "Stop and ask me only for: a hosted action, anything touching staging, a spec conflict you can't settle, or a failure you can't fix after the review loop." and "When M4-06 is done, send me the hosted acceptance request." The merge rule in `environment.md` and `BRIEF.md` is updated to say so. Hosted gates are unchanged.

### 62

*Active. Accepted risk.*

62. **TOTP rate limit accepted (Einar, 2026-11-05).** The security review of M4-04 found that TOTP guesses have no account lockout, only Supabase Auth's rate limit, which it found defaults to 15 attempts a minute. Asked "Do you accept the TOTP rate-limit risk for the console?", Einar in chat, verbatim: "Accept the risk". An attacker needs a live signed-in session first, and the console is read-only. Hosted acceptance checks the hosted limit, and M5 reviews this again before real clients.

### 63

*Active in part. The operator's read of a webhook secret (§8.2) stands; the approval ended with 64.*

63. **M4 hosted acceptance approved, and §8.2 amended (Einar, 2026-11-05).** Asked "Do you approve hosted acceptance and the §8.2 amendment?", after the request listing its nine steps and exclusions, Einar in chat, verbatim: "Approve both". The approval is recorded in `gates.json` under G3 and G6 and ends when Einar accepts M4. Spec §8.2 now names the operator's read of a site's webhook secret for rotation.

### 64

*History. Acceptance.*

64. **M4 accepted (Einar, 2026-11-05).** Asked "Do you accept M4?", after checkpoint C6, Einar in chat, verbatim: "Accept M4". The approval of decision 63 ends here, and a later hosted action needs a new approval.

### 65

*Active in part. Items 2 and 4 stand, and so do the spec changes of item 1, `data` read one row at a time among them; the plan was carried out.*

65. **M5 fix plan approved, and agent access accepted (Einar, 2026-11-05).** After M5's report and a fix plan with three decisions, Einar in chat, verbatim: "plan apprioved, except for finding number 10: i want to maintain agent access to the fullest."

    1. `docs/plans/m5.md` is approved, with its spec changes. The KING reads this as also approving the recommended §7.4 reading: checks stop on the entry's latest committed request.
    2. Finding 10 is accepted: `git` and `gh` stay unprompted and outside the sandbox, and sandboxed commands keep the Docker socket. An agent can therefore read the secret key or push to `staging`; the gates rest on agents following them.
    3. M5's fixes run under decision 61. Getting them to staging needs a new approval.
    4. Under this approval, M5-01 amends the spec in two places: §4.6's `request_unpublish` row gains the `not_published` refusal, and §6.2 gains the `superseded` end of a repeat unpublish.

### 66

*Superseded. Resolved by 72: password sign-in runs in the browser.*

66. **Finding 7 parked until a password system (Einar, 2026-11-05).** Einar in chat, verbatim: "i plan to remove the IP auth tactics and introduce a password system later." Asked whether to park finding 7 as an accepted risk until then, with no M5-04, Einar: "yes". No browser sign-in change and no Firewall rule for now. The password system needs its own decision: spec §4.4 and decisions 18, 20 and 43.

### 67

*Active. Accepted risk.*

67. **Residual regex slowdown accepted (Einar, 2026-11-05).** After M5-02, a signed-in editor can still send a slow regex filter on one document or on short text, up to the 3 s statement timeout, and several together slow the editor app for other tenants. Published sites aren't affected. Asked "Do you accept the remaining regex slowdown risk for now?", Einar in chat, verbatim: "Accept the risk". Revisit it if editing opens to many or less trusted accounts.

### 68

*History. One-time approval, ended.*

68. **M5 hosted verification approved (Einar, 2026-11-05).** Asked "Do you approve M5's hosted verification on staging?", after the request listing its ten steps and exclusions, Einar in chat, verbatim: "please go ahead and try to close this M5 task out by yourself. You have full autonomy. I just want to finish this as effectively as possible." Recorded in `gates.json` under G3 and G6. It ends when Einar accepts M5. Production stays outside it.

### 69

*History. Acceptance.*

69. **M5 accepted (Einar, 2026-11-05).** Asked "Do you accept M5?", after checkpoint C7, which listed what stays open, Einar in chat, verbatim: "Accept M5". The approval of decision 68 ends here, and a later hosted action needs a new approval. S26 stays open: the hosted MFA rate limit can't be read in the dashboard. The email-change test didn't run on hosted.

### 70

*History. One-time exception.*

70. **PR #60 merged before CI finished (Einar, 2026-11-05).** One exception to decision 61, for a docs-only PR. Ten checks had passed, none had failed, and `database` was still running. Asked "Merge PR #60 now, without waiting for the database job?", Einar in chat, verbatim: "Merge now". The merge rule is otherwise unchanged.

### 71

*History. UI build rules of November; replaced by 73 and 75.*

71. **Restrictions dropped for UI work (Einar, 2026-11-05).** Einar in chat, verbatim: "Change of plan. I'm dropping the restrictions for the UI work. This message is my approval for everything below." Phase 0 as proposed is dropped: no ui-lane check, CI job or setup PR. The rules are the "Frontend work" section of `CLAUDE.md` on `ui/level-up`.

### 72

*Active. 72.1 changes the hook described here: it allows `otp`, and magic links are stopped in the email. 72.3's one-hour link lifetime is now 24 hours (Einar, 2026-11-17). "No password rules" is changed by 113.8, in force since 2026-12-29: a new password needs 10 characters and is checked against known leaked ones ([environment.md](environment.md), section 2).*

72. **Password sign-in replaces the magic link (Einar, 2026-11-12).** Einar in chat, verbatim: "i want to implement account passwords auth, instead of the current system." Asked whether sign-in should include a CAPTCHA (Cloudflare Turnstile) or rely on Auth’s per-IP limit alone: "no CAPTCHA. also, no password rules." Asked "Do you approve the spec change and the plan?" after both were drafted on `auth/passwords` (`8c5d024`): "Approve both". Spec §4.4, §4.5, §10.1, §11.1 and §11.2 are amended; the plan is `docs/plans/passwords.md` (PW-01 to PW-04, run in order, security review on PW-01 to PW-03, the KING merges under decision 61). The hook of decision 18 is replaced by `private.sign_in_access_token`, which refuses `magiclink` and `otp` instead of `password`; decision 20’s check is inverted; decision 43’s "magic link only" is withdrawn; M5 finding 7, parked by decision 66, is resolved by keying Auth’s limits on the editor’s address. Accepted: no CAPTCHA, no password rules beyond Auth’s minimum of 6, the leaked-password check off, and unlimited guesses spread over many addresses. Hosted rollout needs its own approval.

72.1. **Magic links stopped in the email, not the hook (Einar, 2026-11-12).** PW-01's implementer found, on the local stack (GoTrue v2.197.0), that Supabase Auth reports every link verified by token hash, invite, recovery, email change and magic link alike, as `authentication_method = "otp"` with `amr` `[otp]`; only a PKCE exchange reports `recovery` or `magiclink`. So the approved hook could not refuse magic links without breaking invites, resets and email changes. Offered five options (allow `otp` and strip the link and code from the sign-in email; the Send Email hook; PKCE links; a hook that reads Auth's tables; `otp` allowed only for a new sign-in), Einar in chat, verbatim: "go with option 1". The hook allows `password`, `otp`, `totp` and refresh only; `supabase/templates/magic_link.html` carries no link, token hash or code; the hosted template is verified with the hook; hosted sessions are all signed out at the switch. Spec §4.4 and §11.2 and `docs/plans/passwords.md` are amended to match.

72.2. **Sign-in email copy approved (Einar, 2026-11-12).** The body of `supabase/templates/magic_link.html` from PW-01 (`09b2ae9`), subject and heading unchanged: "Innskráning í Litljómi vefumsjón er með netfangi og lykilorði á {{ .SiteURL }}." and "Ef þú baðst ekki um innskráningu geturðu hunsað þennan póst." Einar in chat, verbatim: "approve the email text".

72.3. **PW-01 fix round: 10-digit codes and a link-free confirmation email (Einar, 2026-11-12).** The security review of `09b2ae9` failed on two Majors. F1: `POST /otp` still makes a 6-digit code, valid for an hour and accepted by `POST /verify`, though no email carries it; guesses spread over many addresses would find it within hours and bypass the password (M5 finding 6, now sharper); reset and invite links are built from the same code. F2: for a pending invitee, anyone can trigger Auth's default English sign-up confirmation, whose GET link hands over a session and kills the invite. F3 (Minor): the template check could be bypassed with `{{ . }}` or `index`. Proposed: `otp_length` 10 with expiry unchanged at an hour, a link-free and code-free confirmation template reusing decision 72.2's text, and an allowlist check that permits only `{{ .SiteURL }}`; accepted that an outsider can still spoil a pending invite, which is then re-sent. Asked "Approve the three-item fix round for PW-01?", Einar in chat, verbatim: "Approve the fixes". Spec §4.4 and §11.2 and the plan are amended. The reviewer also noted that Auth's default reset email has the same GET exposure as F2: PW-03's recovery template covers it, and PW-03 must land before any hosted rollout.

Superseded on 2026-11-17 (Einar): Email OTP Expiration is 86400 seconds (24 hours); see `docs/platform/STATUS.md` and `docs/runbooks/production.md` §6.

72.4. **Password sign-in runs in the browser (Einar, 2026-11-12).** PW-02's first step investigated, on the local stack (GoTrue v2.197.0, by disassembly and throwaway Auth processes), how a server call could make Auth's per-IP limit count the editor's address. Auth honours `Sb-Forwarded-For` only when the hosted setting `security_sb_forwarded_for_enabled` is on, and then trusts it from any caller with no key check; whether the hosted gateway restricts it to the secret key is unknown, and the secret key is forbidden in editor routes (§4.5). So server-side forwarding is either fakeable or forbidden. Signing in from the browser straight to Auth with the publishable key needs nothing new: the browser client already writes the session cookies, and the CSP allows the Supabase origin. The investigation also found that password attempts are limited by `token_refresh` (about 150 per 5 minutes per address, shared with refresh), not by `sign_in_sign_ups`, and that local Auth applies no limit at all, so the limit can only be proved on staging. It noted that the CMS proxy refreshes sessions from the server's address (unproven risk, recorded for OPEN-ISSUES). Asked "Approve browser sign-in, with the rate-limit test moved to staging?", Einar in chat, verbatim: "Approve browser sign-in". Spec §4.4 and §11.2 and the plan are amended.

72.5. **Sign-in page copy approved (Einar, 2026-11-12).** `t.login` in PW-02 (`f72ca7e`): `submit` "Skrá inn" (was "Senda innskráningarhlekk"); new `passwordLabel` "Lykilorð", `failed` "Innskráning tókst ekki. Athugaðu netfang og lykilorð og reyndu aftur." and `rateLimited` "Of margar tilraunir í bili. Reyndu aftur eftir nokkrar mínútur."; `intro` and `sent` removed. Einar in chat, verbatim: "approve the sign-in text".

72.6. **PW-03 copy approved (Einar, 2026-11-12).** In `6e5f0d2`: `t.login.linkInvalid` "Hlekkurinn er ógildur eða útrunninn. Veldu „Gleymt lykilorð?“ til að fá nýjan." and `t.login.forgotLink` "Gleymt lykilorð?"; `t.forgot` (title "Gleymt lykilorð", intro "Sláðu inn netfangið þitt og við sendum þér hlekk til að velja nýtt lykilorð.", submit "Senda hlekk", sent "Ef netfangið er skráð færðu póst með hlekk innan skamms. Ef enginn póstur berst skaltu athuga netfangið og reyna aftur.", back "Til baka í innskráningu"); `t.password` (title "Veldu lykilorð", account "Þú ert skráð/ur inn sem", intro "Veldu lykilorð til að halda áfram. Framvegis skráir þú þig inn með netfanginu og lykilorðinu.", label "Nýtt lykilorð", help "Að minnsta kosti 6 stafir.", submit "Vista lykilorð", tooShort "Lykilorðið þarf að vera að minnsta kosti 6 stafir.", same "Veldu annað lykilorð en það sem þú ert með núna.", stale "Of langt er liðið frá því að hlekkurinn var opnaður. Biddu um nýjan með „Gleymt lykilorð?“.", failed "Ekki tókst að vista lykilorðið. Reyndu aftur."); `invite.html` ("…samþykkja boðið og velja þér lykilorð.", "Eftir það skráir þú þig inn með netfanginu þínu og lykilorðinu."); `recovery.html` (subject and heading "Nýtt lykilorð í Litljómi vefumsjón", body "Beðið var um nýtt lykilorð fyrir aðganginn þinn í Litljómi vefumsjón. Smelltu á hnappinn til að velja nýtt lykilorð.", button "Velja nýtt lykilorð", "Hlekkurinn virkar einu sinni og í eina klukkustund.", "Ef þú baðst ekki um nýtt lykilorð geturðu hunsað þennan póst. Lykilorðið þitt breytist þá ekki."). Einar in chat, verbatim: "Approve the copy".

72.7. **Platform admins reset with TOTP; its copy approved (Einar, 2026-11-12).** The PW-04 runbook work found, and a local probe confirmed (GoTrue v2.197.0), that Auth refuses a password change from a reset link’s `aal1` session with `401 insufficient_aal` when the account has a verified TOTP factor, so a platform admin could never reset a password. Fix `e1bb357`: `/auth/password` asks such an account for its TOTP code first (challenge and verify in the browser, straight to Auth), then the password. New `t.password` strings: `codeIntro` "Aðgangurinn þinn er varinn með auðkenningarappi. Sláðu inn sex stafa kóðann sem appið sýnir áður en þú velur lykilorð.", `codeLabel` "Sex stafa kóði", `codeSubmit` "Staðfesta", `codeRefused` "Kóðinn virkaði ekki. Reyndu aftur.". Einar in chat, verbatim: "Approve them".

### 73

*Active in part. Working practice, now kept in `CLAUDE.md` and the working guide; the staging gates (item 2) are replaced by 75. Item 5 stands: no auto-merge, because it is the session that judges whether a PASS holds for the commit merged (97).*

73. **Working rules for speed (Einar, 2026-11-12).** From a list of efficiency suggestions Einar forwarded, the controller proposed these rules; Einar in chat, 2026-11-12, asked "Do you approve rules 1–9, 11, 13 and 14 as written?" after the rules were set out: "Approve them all". They replace earlier practice where they differ; gates G0–G7 and decision 61's merge rule otherwise stand.
    1. **Review scales to risk.** Boundary work (migrations, the Auth hook and Auth settings, grants and RLS, `privileged/`, sign-in and session flows, the proxy): implementer, then spec and security review in parallel, then quality review. App logic: implementer, then one combined review. Presentation and docs: the UI fast lane (decision 71), with screenshots as the review.
    2. **Standing staging approval.** Within a plan Einar has approved: advancing `staging`, `supabase db push` to staging, hosted Auth settings and templates on staging, and the plan's hosted checks need no new approval; each is recorded in `gates.json` (G3 and G6). Production, DNS, LABAK, anything that costs money, and anything outside the plan still need Einar's word each time.
    3. **Einar approves three outcomes per milestone:** the plan and its risks; copy and screenshots together; acceptance on staging.
    4. **The controller settles technical calls within Einar's intent**, and brings him only new risks, cost, copy, and anything that weakens security or changes what editors see.
    5. **Copy is approved in one batch per milestone.** Auto-fix may be on for PRs; GitHub auto-merge is not used, because it could merge a head the review PASS doesn't name. The controller merges under decision 61.
    6. **Probe before planning:** every assumption about Supabase, Vercel or Next.js behaviour in a milestone plan is checked on the local stack, in parallel, before the plan goes to Einar.
    7. **Parallel work only where it doesn't share the local stack** (code-reading reviews, docs, cloud sessions).
    8. **Reviews may overlap the next build** under rule 7.
    9. **Fewer PRs:** a docs task rides in the last code PR of its milestone.
    11. **The controller runs the browser suite** before every merge that touches the UI.
    13. **One agent on the local stack at a time**, and the stack is restarted (`pnpm db:stop`, `pnpm db:start`) after any change to `supabase/templates/` or `config.toml`.
    14. **Less bookkeeping:** decisions plus PR history; verbatim quotes only for gate approvals, accepted risks and copy.
    Not decided here: the `~/.supabase` sandbox write (suggestion 10, Einar's `/sandbox` call), scripting hosted checks (12, a task for the hosted rollout), Supabase's Team plan (15, a cost decision) and the definition of finished (16).

### 74

*Active in part. LABAK is no longer parked: it was onboarded in November 2026. The project is on Supabase Pro since 2026-12-11, with daily backups of the database. The rest stands.*

74. **Production: the current project, a new domain, and a new client before M6 (Einar, 2026-11-12).** Einar in chat, verbatim: "the spec is no holy bible. for example, i dont see a reason for not using the current supabase free plan and staging project as the prod project. M6 is parked for now, i want to onboard a new client of mine first. here is how i see the next steps: 1. production 2. connect new client. ive decided on using a new domain for the production: vefstjorn.is". So: the Supabase project `rwpgpfsmhhtimauvpoyt` (Free plan) becomes production instead of a new Pro project (replacing spec §2.2’s Pro organisation and decision 42’s deferral); the CMS’s production domain is `vefstjorn.is`, not `cms.litljomi.is`; M6 (LABAK) is parked, and the next work is (1) production, (2) onboarding a new client. The spec is amended once the details are settled.

### 75

*Active in part. GitHub's ruleset holds only while the repository is public or on GitHub Pro: treat `main` as unprotected; force-pushing or deleting it stays forbidden (Einar, 2026-12-11). Production deployments need his authorization, which may cover a whole approved scope: `CLAUDE.md` (Einar, 2026-12-11).*

75. **Agent autonomy; the original restrictions removed (Einar, 2026-11-12).** Einar in chat, verbatim: "i am tired of these project settings deny rules that were put there in the beginning. i want to remove all of these constraints and realign the agent workflow for optimal power. that can be split into: A) removing the current restrictions B) optimizing mcp connectors the coding agent should have git autonomy and mcp intelligence where it benefits us. sandbox should be removed." Offered three things to keep (no reading of the secret files, a prompt before `supabase db reset --linked`, `config push` and `migration repair`, and a GitHub ruleset against force-pushing or deleting `main`), and to turn off unused connectors, Einar: "sounds cool. skip turning off connectors for this project. let them be. go ahead." Done: `.claude/settings.json` has no sandbox, allows `git`, `gh`, `vercel`, `supabase` and `pnpm`, denies the `.env`, `.env.local` and `.env.*.local` files, and asks before the three Supabase commands (bypass mode is no longer disabled); GitHub ruleset 27105747 blocks force-pushes and deletion of `main`; `CLAUDE.md` replaces the gates (G0–G7, now history in `gates.json`), the role restrictions and decision 73’s staging rule with a short list of what still needs Einar’s word. Connectors stay as they are. Also noted that day: the old `git push *:staging*` deny rule never matched `origin/main:refs/heads/staging`, the form the controller used for its three approved staging pushes; the rule is now gone. Backups: on hold by Einar’s word ("it shouldnt play any part in the production to start with").

### 76

*History. Plan carried out on 2026-11-12.*

76. **Production plan approved (Einar, 2026-11-12).** `docs/plans/production.md` (`ca97907`): the CMS moves to `vefstjorn.is`, the secret key is rotated (and the legacy JWT keys disabled if unused), test accounts are removed once Einar confirms the list, and the result is verified on the new host. Asked "Do you approve docs/plans/production.md, so the fresh session can execute it?", Einar in chat, verbatim: "Approve the plan". It runs in a fresh session.

### 77

*Active in part. Items 1 to 5 stand. Item 6 was taken up by 78; item 7 is closed by 79.*

77. **Publishing latency: origin-first delivery is the standard; the initiative closes (Einar, 2026-12-03 and 2026-12-04).** The investigation, the phases and the measurements are in `docs/plans/2026-12-03-publish-latency.md` and `docs/plans/2026-12-04-phase3-rollout.md`. Einar approved each phase in chat. The last approval, verbatim:

    > Excellent results. The Frankfurt optimization is approved as complete.
    > Proceed with Phase 4:
    >
    > * Eliminate unnecessary background CDN polling for origin-capable sites while preserving backward compatibility with legacy SDKs and site rollbacks.
    > * Preserve historical timing metrics and genuine live confirmation.
    > * Update the specification, architectural decisions, onboarding runbook, client records and relevant documentation.
    > * Make SDK 0.3.0 or later and fra1 the standard for future client integrations.
    > * Follow the established review workflow and verify the final deployment.
    >
    > Defer Phase 5 and non-blocking review Minors. Further performance optimization is not warranted by the current results.
    > Close the implementation initiative after Phase 4 is verified, while retaining formal acceptance monitoring for DLD and LABAK as a separate operational follow-up.

    What this settles:
    1. **Sites read the release from the origin route** (spec §7.2, §7.3). The worker writes the pointer's fields as its user metadata. SDK 0.3.0 reads them from Storage's uncached `object/info` route, never falls back to the CDN copy, and answers the webhook with `pointer: "origin"`.
    2. **Delivery is origin first, with bounded resends** (spec §7.4). This **supersedes in part decision 48** (one resend at the pointer write + 31 s for every site) **and decision 49.1** (every delivery waits for the CDN before notifying). Both remain only for a site that reads the CDN: an SDK before 0.3.0, a site rolled back to one, or a pointer without metadata. *(Clarified at closure, 2026-12-08, from the code: also when the origin route does not name the release within 10 s. On that CDN-first path, and on a pointer without metadata, every site is notified once after the CDN wait and gets decision 48's single resend no earlier than the write + 31 s. On an origin-first delivery, a site that does not answer `origin` waits for the shared CDN poll and is notified again, which counts as the first of its 3 sends; its first resend keeps the 31 s floor. The spec's §7.4 states the whole rule.)*
    3. **The CDN poll runs only for such a site** (Phase 4, #131). `releases.pointer_lag_ms` is recorded only when the poll ran; null from then on means not measured. Rows recorded before are unchanged.
    4. **Decision 50.5's M3-4 "Pointer lag: Keep it as a measured limitation" is resolved.** The lag still exists at the CDN (§11, A6), but no origin-reading site waits for it.
    5. **New client sites** vendor SDK 0.3.0 or later, use the Supabase public delivery URL (`…/storage/v1/object/public/delivery`), and run functions in `fra1` (`"regions": ["fra1"]` in `vercel.json`). See runbook `docs/runbooks/operations.md` §2, step 11. DLD and LABAK moved to `fra1` on 2026-12-04.
    6. **Deferred:** Phase 5 (build round trips, the overlapping-publish snapshot, the panel-poll backoff) and the non-blocking Minors recorded in #118–#123, #128 and #131. *(Phase 5 was reopened at Einar's request and closed by decision 78. The Minors are consolidated in `docs/plans/2026-12-08-publish-latency-closure.md` §8.)*
    7. **Kept open, as operations:** acceptance monitoring for DLD and LABAK over each tenant's first week or 10 editor publishes: median ≤ 10 s, p90 ≤ 15 s, no staleness failures (`docs/king/OPEN-ISSUES.md`).

### 78

*Active in part. Items 1 to 5 stand. Item 7 is closed by 79.*

78. **Publishing latency, Phase 5: adaptive polling, overlapped build reads, a cheaper sweep claim and the follow-on build; closed (Einar, 2026-12-04 and 2026-12-08).** Phase 5 reopened decision 77's initiative at Einar's request. The investigation, plan and results are in `docs/plans/2026-12-04-phase5-plan.md`. Einar approved the plan in chat on 2026-12-04: "Phase 5 is approved with the following scope: P1: Implement adaptive polling as proposed. … P2: Implement the independent-operation parallelization. … P3: Implement the R11 sweep optimization. … P4: Authorized as an isolated demo-site experiment only. … The main performance objective is an editor-visible median below 5 seconds, with improved consistency under load. Keep R12 acceptance monitoring independent." After the results, on 2026-12-08, verbatim:

    > Excellent results. P1–P3 are accepted, and I agree with not adopting P4.
    >
    > Proceed with the R13 fix before closing the initiative.
    >
    > Use the proposed bounded follow-on build approach, preserving the one-build-per-tenant guarantee and the scheduled sweep as a recovery mechanism.
    >
    > Pay particular attention to race conditions, requests arriving during or immediately after a build, worker execution deadlines, interrupted workers and duplicate processing.
    >
    > Follow the full boundary review workflow and add regression tests that reproduce the original 53-second delay.
    >
    > After deployment, repeat the three-publish burst test several times and verify that all requests are successfully delivered without unnecessarily waiting for the scheduled sweep.
    >
    > Keep the solution focused, with no additional infrastructure or unrelated refactoring.
    >
    > Once verified, formally close Phase 5 and R13, update the documentation, complete housekeeping and present the final closure report. Keep R12 acceptance monitoring open independently.

    What this settles:
    1. **The publish panel polls adaptively** (#134): every 0.5 s from 2.5 s after its own request until 15 s, then every 2 s, then every 5 s after a minute. It stops in a hidden tab and backs off after failed reads (4, 8, 16, then 30 s). This is R11 item 1.
    2. **The build reads the previous release beside the snapshot, and the origin read starts once the pointer is uploaded** (#135). Every read-back, forward-only check (37.1) and ordering a site or editor sees is unchanged.
    3. **The sweep's entry-check claim derives its candidates once and skips settled checks** (#136, R11 item 2a), and the candidates query caches a generic plan.
    4. **No site warm-up** (P4). Measured on the demo site and not adopted: about 0.3 s, not repeatable. Each publish's notification already warms the site.
    5. **The follow-on build** (#139, R13). After a delivered build, the same worker run builds again while the tenant has committed requests in no release (`api.worker_has_unreleased_commits`). It does this at most 3 times (`MAX_FOLLOW_ON_BUILDS`), and only with at least 180 s of the run left (`FOLLOW_ON_MIN_REMAINING_MS`: the run's budget for a build, the live check and the finish). This applies on the fast path and after the sweep's builds. A `busy`, `failed` or failed check ends it.
       - Every build still goes through `worker_begin_release` (one building release per tenant).
       - Every request is still linked once (`worker_finish_release`).
       - The sweep stays the recovery for a worker that was stopped, ran out of time, or whose build failed.
       - This departs from the proposal as Einar approved it in two ways, both settled by the boundary reviews:
         - up to 3 follow-ons, not 1, because a request can arrive during the follow-on build itself;
         - a read-only migration, because no existing check tells committed requests apart from the sweep's housekeeping listing.
    6. **Results on production.**
       - Editor-visible median 6.1 s → 4.05 s (P1 and P2).
       - The sweep claim's database time per call −49%, and all database time per minute −41% (P3).
       - Five three-publish bursts on LABAK: all 15 requests were live 2.5–8.3 s after their request (median 4.3 s), with no release built by the sweep. Before, the overlap case took 53 s.
    7. **Kept open, as operations:** R12, acceptance monitoring for DLD and LABAK (decision 77.7). *(Closed by decision 79.)*

### 79

*Active. The deferred items are tracked as open issues.*

79. **Publishing latency: the initiative accepted; R12 closed; the remaining items deferred (Einar, 2026-12-08).** After the closure record (`docs/plans/2026-12-08-publish-latency-closure.md`, PR #141), Einar in chat, verbatim:

    > Excellent. I have reviewed the final closure report and formally accept the entire initiative and its results.
    >
    > **R12 — Acceptance monitoring:** I formally accept the results for both DLD and LABAK and approve closing R12 in its entirety. DLD's genuine editor activity, combined with LABAK's successful production verification and concurrent publishing tests, provides sufficient evidence for acceptance. Record the distinction between genuine editor activity and controlled verification accurately. No additional dedicated acceptance monitoring is required beyond normal platform operations.
    >
    > **DLD handbook:** Please update the outdated publishing instructions using the following wording: „Þegar smellt er á „Birta“ tekur yfirleitt aðeins nokkrar sekúndur þar til breytingarnar birtast á vefnum. Þegar staðan breytist í „Birt á vef“ hefur birtingin verið staðfest. Stundum getur birting tekið aðeins lengri tíma.“ Do not send the handbook to DLD yet.
    >
    > **DLD site README:** Defer the Frankfurt configuration documentation correction until the next scheduled website change. Make sure it is explicitly recorded in the DLD workspace so it is not forgotten. No separate deployment is necessary.
    >
    > **R11:** Keep the remaining database optimizations open as deferred work. I do not approve a database instance upgrade at this point. Leave the historical pending entry check untouched. Revisit the remaining optimizations when production evidence or increased platform usage justifies them.
    >
    > **R14:** Keep the build-versus-adopt open-source library audit recorded as an independent future initiative. Do not begin it as part of this closure.
    >
    > The remaining non-blocking review findings shall stay deferred.
    >
    > […] The publishing latency initiative is now fully accepted and formally closed.

    What this settles:
    1. **The initiative is closed and accepted in full:** Phases 0–5, the LABAK `/frettir` correction, the Frankfurt move, R13, and decision 78's two deviations.
    2. **R12 is closed for both tenants.** The evidence is of two kinds, and the two stay distinct:
       - **DLD:** genuine editor activity. The first 10 publishes by DLD's editor after the move, on 2026-12-04, went live in a median of 4.8 s (p90 7.4 s), all confirmed.
       - **LABAK:** controlled verification only. No genuine LABAK editor publish exists yet. The evidence is the Phase 3 republishes and the five R13 bursts on 2026-12-08 (15 publishes, all live in 2.5–8.3 s), all from Einar's account.
       - No dedicated monitoring follows; normal platform operation watches publishing as it watches everything else.
    3. **The DLD handbook's publishing-time paragraph** carries the wording above. Only the Markdown source has changed (DLD workspace, `drafts/2026-11-17-handbok-vefstjorn/handbok-vefstjorn.md`). The PDF is rebuilt from it before it is sent, and it is not sent yet (DLD workspace `docs/open-items.md`, LB-25).
    4. **The DLD site README's `regions` line is deferred** to the next scheduled site change, with no deploy of its own (DLD workspace `docs/open-items.md`, LB-26).
    5. **R11 is partly resolved; the rest is deferred:**
       - Items 2b and 4 are revisited when production evidence or increased platform usage justifies them.
       - Item 5, a database instance upgrade, is not approved.
       - The pending entry check of 2026-11-23 stays untouched.
    6. **R14,** the build-versus-adopt audit, is an independent future initiative, not begun.
    7. **The non-blocking review Minors stay deferred** (closure record §8).

### 80

*Active.*

80. **One tenant per client (Einar, approved 2026-12-11; first ruled 2026-11-05).**

    > No client has more than one tenant. A client who signs in goes straight to their tenant's home, and the editor has no tenant picker or switcher for clients.

### 81

*Active. Amended by 122.6 once it is built: on a type whose module allows it, an editor may choose the address before first publication. Until then, and for every other type, it binds as written.*

81. **Slugs are never part of the editor (Einar, approved 2026-12-11; first ruled 2026-11-05).**

    > Editors never set, edit or manage a slug, and the editor has no slug field. The system derives the slug from the title until the entry is first published. From then on it is permanent: changing the title, unpublishing or republishing never changes it. An import may set a slug explicitly to preserve an existing address. Addresses that contain the slug may be shown and copied.

### 82

*Active. The one-time exception was used on 2026-12-11 and is over. The procedure the entry cites is at commit `a43abef`.*

82. **Public images carry no metadata (Einar, 2026-12-11).** On the assessment of S35, which found GPS positions in 22 published photos and other metadata in most. Einar in chat, verbatim:

    > - Preserve private original images unchanged.
    > - Remove unnecessary metadata from publicly delivered images, including GPS coordinates, camera identifiers, embedded thumbnails, photographer names and copyright metadata.
    > - Preserve image data, visual quality, orientation, colour profiles and other information genuinely necessary for correct rendering.
    > - Retain the existing CMS photographer credit field.
    > - Prevent future metadata exposure and remediate existing publicly accessible images.
    >
    > I can confirm that none of the relevant images has specific licensing or attribution requirements that necessitate preserving embedded metadata.

    And: "I approve in principle the one-time exception to the public-file immutability guarantee, allowing existing public images to be replaced at their existing addresses for this remediation." Architecture §5.6, §6.2, §7.1 and §8.1 are amended. The rule covers what cameras, phones and programs write; it is no defence against someone hiding data on purpose in the compressed image or its colour profile, which are kept as they are. The exception ends when the files published before this decision have been cleaned ([operations.md](operations.md), section 11).

### 83

*Active.*

83. **Agents have their own CMS account (Einar, 2026-12-11).** Einar in chat, verbatim: "I would prefer Claude Code to have its own dedicated CMS editor account rather than relying on my personal account." And on the proposal: "I approve the proposed dedicated CMS editor account with standing access to Demo, DLD and LABAK", with these considerations:

    > - Agent access should be considered as part of standard client onboarding.
    > - MCP, CLI and browser usage should remain a pragmatic choice rather than a rigid hierarchy.
    > - Existing production authorization boundaries must remain unchanged.
    > - The dedicated account should serve as a shared operational identity across Claude Code sessions and worktrees.

    The account is an editor and never a platform admin. The same approval covers what an agent may do in a client's tenant, and that the Browser pane keeps its sign-ins, shared by every session on the machine: both are in [environment.md](environment.md), section 1.

### 84

*Active.*

84. **`demo` is the agents' playground (Einar, 2026-12-11).** Einar in chat, verbatim: "Formally designate the `demo` tenant as Claude's playground, where agents have full autonomy to experiment, modify, publish and delete test content without prior approval, provided other tenants and shared infrastructure remain unaffected." What that leaves outside is in [environment.md](environment.md), section 1.

### 85

*Active.*

85. **Navigation performance: remove the waste before changing the model; the CMS's functions run in Dublin (Einar, 2026-12-11).** On the investigation in `docs/plans/navigation-performance.md`. Einar in chat, verbatim, on the strategy:

    > 1. Approve the proposed implementation strategy covering roadmap steps 0–4 (A1–A5 and B1), subject to the existing testing, review and operational safeguards.
    > 2. Incorporate R11's publication-status read optimisation into this initiative. Preserve the existing publication guarantees and require comprehensive equivalence testing against the current status logic.
    > 3. Retain the Dublin region experiment as a subsequent investigation, after measuring the results of the application and database optimisations. Evaluate its impact on both editorial navigation and publishing performance before recommending a production change.
    > 4. Defer C2, local session verification. I approve eliminating redundant authentication checks where existing security semantics are preserved, but I am not authorising a change to session invalidation behaviour at this stage.
    > 5. C3, progressive rendering of publication statuses and secondary editor information, is an acceptable option if justified by subsequent measurements. First optimise the underlying operations. Any progressive rendering must preserve correct HTTP semantics, avoid misleading statuses and follow the existing visual acceptance process.
    > 6. Disable entry-row prefetching initially, rather than introducing hover-based prefetching.
    > 7. Defer B2, D1 and D2. Reconsider them only if the initial improvements reveal a demonstrated need.

    And, after the region experiment: "I approve moving the CMS functions to Dublin (`dub1`)." "I also approve the application-level slug-resolution optimisation, provided it preserves tenant scoping, existing authorisation guarantees and correct URL semantics. Defer the new database RPC." "Do not change the client websites' regions, authentication semantics or other unrelated infrastructure."

    What this settles:
    1. **Reads the editor's form needs are not server actions.** Next.js sends server actions one at a time, so a read sent as one holds back saves and publishes. Previews and reference options are `GET` routes under `/t/[tenant]/`, with the authorization the actions had.
    2. **An existing singleton's editor is shown at its type's address** (`/t/<tenant>/<type>`); the entry's own address keeps working. Rendering never creates an entry.
    3. **Links to entries are not prefetched.**
    4. **A function asks Auth who the editor is at most once per request,** and still asks Auth: no check is replaced by reading the token locally (C2 is deferred), and the proxy's own check stays.
    5. **The CMS's functions run in `dub1`** (`apps/cms/vercel.json`), beside the database: each call to Supabase measured 34 ms from there against 65 ms from Frankfurt, and a call to a site's function 52 ms against 36. Architecture §2.2 is amended. **The sites stay in `fra1`:** decision 77.5 stands.
    6. **Deferred:** local session verification (C2), one database call per page (B2, the slug function included), a client cache of visited pages (D1) and a client-side data layer (D2). Streaming (C3) only where a measured slow read remains, with correct status codes and Einar's look.

### 86

*Active.*

86. **Recovery from a backup is documented and rehearsed locally, and its limits are accepted (Einar, 2026-12-11).** On R18. Einar in chat, verbatim, on the proposals:

    > I approve temporary local storage of the recovery ledger, provided it is adequately protected, excluded from backups and deleted after recovery.
    >
    > I do not want a daily copy of client data or the recovery ledger maintained outside Supabase. Respect this decision when refining the recovery strategy and document the resulting limitations.

    And: "I've decided to keep this initiative proportionate to the current scale of Litljómi CMS Hub." "Replace direct Storage table modifications with supported API operations and rehearse the revised procedure locally." "We will not create temporary Supabase or Vercel projects, pursue SDK modifications or maintain external recovery copies. Any remaining limitations should be documented rather than becoming new implementation tasks."

    What this settles:
    1. **No whole-project restore into production** until he ends that rule himself. The procedure is [operations.md](operations.md), section 7, and no part of it has been run on the hosted project.
    2. **Storage's tables are never written:** the recovery uses Storage's API.
    3. **During a recovery, and only then,** the ledger and the files added since the backup may lie on his Mac, in an encrypted image of their own that no backup copies, deleted when the recovery is accepted.
    4. **Accepted, and not work to do:** up to a day can be lost; if the lost database can't be read, what was withdrawn in that day is known only from people and from the sites; and a site by itself follows a release that has rolled back.

### 87

*Active.*

87. **The check after a deploy follows what the deploy changed (Einar, 2026-12-11).** On an audit of the demo environment. Einar in chat, verbatim: "I agree with retaining all three demo assets." "Adopt the change-dependent policy and integrate it into existing agent workflows without introducing unnecessary tooling or bureaucracy." And on the plan: "Approved, including the production deployment and all three proposed defaults."

    What this settles:
    1. **The table in [operations.md](operations.md), section 8, says what to check after a deploy,** in place of a publish on `demo` after every one.
    2. **The `demo` tenant, `apps/demo-site` and `demo.vefstjorn.is` stay.** Nothing else shows the whole way from "Birta" to a live page without touching a client.
    3. **The demo site's own tests run in CI.**
    4. **The `m4-probe` module is retired.** The overview of a tenant with nothing waiting is tested without a browser.
    5. **Vercel creates deployments from Git only for `production`.** *Corrected 2026-12-15:* nothing is built or deployed from any other branch, but Vercel may still record a preview of `vefstjorn-demo` for a push to `main` or a PR branch and cancel it at once ("the commit didn't affect this project"), and a pull request may show that as a status, `Vercel – vefstjorn-demo: Skipped - Not affected`. The configuration stays as it is.

### 88

*Active. Retrying a failed call to the database is deferred.*

88. **The sweep is watched from outside, and its alerts say what failed (Einar, 2026-12-11).** On the investigation of the `release_cleanup` alert of 2026-12-10. Einar in chat, verbatim, on the priorities: "I consider the database dependency of the existing alerting mechanism and the absence of independent sweep monitoring more significant than the original incident." "Defer for now. The scheduled sweep recovered as designed, and I want to avoid introducing unnecessary complexity or retry risks across privileged database operations." And on the proposal: "The refined proposal is approved, including Healthchecks.io as the independent monitoring service." "The heartbeat is emitted only following a fully successful production sweep, with a bounded timeout and no adverse effect on worker execution." "The heartbeat URL is treated as a secret and never exposed in logs." And when the security review found that Vercel may show it: "I accept the identified Vercel runtime telemetry exposure as a bounded security risk specific to the heartbeat URL." "I approve decision 88 and the associated architectural amendment."

    What this settles:
    1. **After a sweep in which no step failed, production calls an address at Healthchecks.io** (free plan). When the calls stop for about ten minutes, that service emails the platform admin (§8.4).
    2. **The address is a secret** of the CMS app's server environment (§8.2). No log of ours holds it. Vercel's record of a function's outgoing requests, seen by members of the Vercel team only, may show it. **That risk is accepted for this address alone.** Whoever has it can send false signals both ways, a healthy sweep or a failed one, and reaches nothing else.
    3. **`worker.step_failed` carries a short code** of what failed, never a message (S25).
    4. **A failed call to the database isn't retried within a sweep.** The next sweep is the retry. Reopen it if such failures become common.

### 89

*Active in part. The behaviour stands where `shared_releases` is on. How a move is found (point 1, from the audit log with a 15 s margin) is replaced at the cleanup by 107.5: by its order version (migration `20261227110000_selection_without_audit`). Point 2's grant is revoked at the cleanup's second part (109.3; migration `20261227120000_audit_log_grant`). How it works now: architecture §4.5 and §5.1.*

89. **A move reaches the site without a publish (Einar, 2026-12-12).** On DLD's report that the order set in the CMS wasn't what `/verk` showed (ED-32). Einar in chat, verbatim: "I would also like ordering changes to reach the website without requiring an unrelated entry publication. Investigate the simplest reliable way to achieve this using the existing release infrastructure, avoiding unnecessary releases during consecutive moves. Do not redesign the existing ordering mechanism." On the proposal (the per-minute sweep lists a tenant whose published entries were moved, read from the audit log, once the moves have stopped for 30 s): "Proceed with the proposed sweep-based approach and the 30-second quiet period. Ensure that moves occurring concurrently with release generation cannot be permanently missed and that failed releases remain recoverable." "You are authorized to implement, merge and deploy all approved changes once the relevant checks and reviews pass."

    What this settles (migration `20261212110000_move_release`, architecture §4.5 and §5.1):
    1. **The sweep builds a release for a tenant whose published entries were moved** since its latest building or delivered release began, less 15 s, once the last move is 30 s old. A failed release counts for nothing; a move after it lets the tenant build at once, as a publish does.
    2. **`service_role` reads four columns of `cms.audit_log`:** `tenant_id`, `action`, `target_id`, `at`. Not `actor_id` or `details`, and still no `UPDATE` or `DELETE`. Until then it read none, which `070_audit` asserted. This follows from reading the moves from the audit log, which the approved proposal named; Einar is told of it in the report.

### 90

*Active. A page count and a text-layer check come with 116's first release; a document field is to come by 113.6, once built. The exclusions stand.*

90. **PDF documents in the library, linked from text (Einar, 2026-12-12).** On DLD's request to put several-page PDFs on their pages (LB-32). Einar in chat, verbatim: "I agree with the proposed scope: PDF assets within the existing media library, incorporated into content through native file references in rich-text links. No viewer, page extraction, thumbnails or unnecessary SDK changes." "D1: Approve PDF support only." "D2: I agree in principle with the proposed metadata-handling policy, including the documented limitation regarding embedded-image metadata. Establish a reliable and proportionate PDF validation and rewriting approach. A file signature check alone is insufficient. Avoid developing custom PDF processing infrastructure." "D3: Recommend a sensible PDF-specific file size limit based on actual storage and processing constraints. Do not automatically inherit the existing 20 MB image limit." And on the proposal: "Approve the proposed libraries, processing approach, metadata policy and 50 MB PDF limit. Verify the production storage configuration and resource consumption near that limit. Retain the existing 20 MB image limit." "PDF support should, however, be an opt-in module capability, following the existing conventions for rich-text images." "Enforce these capabilities server-side, not merely through conditional UI controls." "Keep this generic and lightweight, without tenant-specific logic or a broader capability-management framework."

    What this settles (migration `20261212120000_pdf_documents`, architecture §5.4, §5.6 and §10.2):
    1. **PDF is the one document type.** Other documents stay out (§10.2).
    2. **Opt-in per rich-text field** (`documents: true`); a module takes PDFs when one of its fields has it. Enforced by the CMS server (upload, picker) and the worker (publish), not by the interface alone. The database and the bucket allow PDFs for every tenant, since the database knows no modules (§4.1).
    3. **The public copy** as §5.6 describes it, with pdf-lib and pdfjs; the limitation on metadata inside non-JPEG images and fonts is accepted.
    4. **Hostile files are bounded** (after the security review of #161): a first reading in a worker thread, ended after 8 s or 512 MB more memory, and at most 2,000 pages; pdfjs reads only the copy, never the original. Measured: small files that inflate to 1 and 3 GB and a 20,000-page file are refused in under a second, and a 1 GB stream only pdfjs would inflate costs nothing.
    5. **50 MB for a PDF,** the project's upload limit; 20 MB for an image, as before. Measured on a 48.9 MB PDF of ten photographs (2026-12-12, local): the upload's check 0.3 s, the check before the commit 0.1 s, the build's copy 0.1 s, at most about 230 MB more memory.

### 91

*Active. Point 3 is widened to pushes to `main` by 93.*

91. **The presentation lane (Einar, 2026-12-12).** On a proposal to replace the UI rules of November with one that fits the CMS today. Einar in chat, verbatim: "make routine visual improvements significantly faster and easier, with verification proportional to the actual risk of a change." "Preserve all functional and security guarantees. Propose the simplest practical workflow, not another elaborate governance framework." On the proposal: "I approve the presentation-lane proposal in principle, with two refinements: Ensure CI classification is conservative and does not rely solely on file extensions, particularly given that TSX files can contain consequential server-side logic. Targeted browser verification should depend on the potential impact on interactions and accessibility, not merely whether existing test locators change." "Keep the implementation of this workflow exceptionally simple."

    What this settles ([working.md](working.md), "The presentation lane"; [operations.md](operations.md), section 8):
    1. **A change to how existing screens look** is checked with lint, typecheck and its unit tests, and judged by Einar from screenshots, with a recording when motion changes. Anything that changes what the CMS does or reads is outside the lane.
    2. **The browser is used when a change could alter how a control is reached, used or announced,** whatever the specs' locators; a change of colour, type or spacing alone doesn't need it.
    3. **CI skips its database job only for a pull request that changes nothing but stylesheets, the CMS's fonts and Markdown.** A `.tsx` always runs it.
    4. **Einar's approval of the look authorizes the deploy, but only when every commit between `production` and `main` is in the lane:** each belongs to a merged lane pull request whose look he approved, or touches only documentation. Otherwise the deploy needs his authorization as any other. Such a lane-only deploy is checked by its Ready deployment and the changed screens on `demo`.

### 92

*Active.*

92. **The list's contextual column (Einar, 2026-12-13).** On PR B of the content list's data, which needs a derived column that editors' own saves write. Einar in chat, verbatim: "I also approve the narrowly scoped addition of preview_detail to the authenticated and service_role update grants, with the corresponding §4.5 amendment." "Preserve the existing security guarantees, ensure the derived values remain synchronized, and keep the migration and backfill approach as simple as possible." "Present the completed implementation and exact production backfill procedure for approval before deployment."

    What this settles (migration `20261213020000_preview_detail`, architecture §4.3 and §4.5):
    1. **`cms.drafts.preview_detail`,** at most 300 characters, is derived from the draft's own data by its writer, as `title` and `sort_at` are: a type's `preview.detail` (a text field, a select's label, a list of selects' labels).
    2. **`authenticated` and `service_role` may update that column,** and nothing else changes in their grants. The §4.5 Guarantee's `drafts` row names it.
    3. **The deployed `save_draft` and `admin_migrate_draft` clear it;** their overloads with `p_preview_detail` write it. A draft saved by older code never keeps a detail from before the save.
    4. **The backfill writes it once,** through `api.admin_set_preview_detail` (`service_role` only), at the version read and only when it differs. Each write raises the draft's version by one, as any draft update does (§4.3).

### 93

*Active in part. Point 2 is widened by 98: a pull request's run can be the check before a deploy. `main` is still tested after each merge (point 5), but a deploy needn't wait for it. Architecture §8.5 says what a deploy needs.*

93. **CI runs less, on what it hasn't already checked (Einar, 2026-12-15).** On an investigation of CI's cost: about half of all runs tested again what had already passed, mostly pushes to `main` and every push to `production`. Einar in chat, verbatim: "Approve R1, R2 and R4." "Drop R3 entirely. Its additional complexity is not justified by the projected savings." "Ensure successful CI validation covers the exact revision being deployed, without requiring an individual successful run for every intermediate commit introduced by a multi-commit push or superseded by a later successful validation. Keep this simple and procedural; do not introduce custom deployment-gating infrastructure." "Ensure change classification defaults to running the database job whenever the push comparison cannot be established reliably." "Retain the existing conservative file classification."

    What this settles (`.github/workflows/ci.yml`; [operations.md](operations.md), section 8; [working.md](working.md), "The presentation lane"):
    1. **No CI run on a push to `production`.** It is always a commit of `main` that ran there, and its run started as Vercel deployed, so it gated nothing.
    2. **The check before a deploy reads the run of the exact commit pushed,** on `main`: it succeeded, with its database job, or with the job skipped when nothing between `production` and `main` but Markdown, stylesheets and fonts changed. Otherwise a full run of that commit (`workflow_dispatch`) comes first.
    3. **Decision 91's skip of the database job also applies to a push to `main`,** judged on everything the push brought, from the branch's previous tip. The file classes are unchanged. The job runs whenever that comparison can't be trusted: a new branch, a previous tip that is unknown or isn't an ancestor (a force-push), an empty diff. A `workflow_dispatch` run always runs it.
    4. **A new commit on a pull request cancels the run of the one before.** Runs on `main` are never cancelled.
    5. **The merge commit on `main` is tested again in full** when it brings more than the lane's files. An exact way to skip it, from the PR run's tested tree, was weighed and dropped.

### 94

*Active. Items 4 and 5 are extended by 95, 102 and 117: an entry's history and the start page show a name without its address, and the mark also decides that a publication by Litljómi's account says „Litljómi“.*

94. **Editors invite editors (Einar, 2026-12-15).** On an architectural review Einar asked for. His decisions in the request, verbatim: "Every editor may invite additional editors to their own tenant." "Invited editors receive the existing `editor` role, including invitation authority." "Editors may view their tenant's editors and pending invitations, and cancel pending invitations." "Revocation of existing editor memberships remains exclusively under my control." "Retain the existing single-role model. No additional roles, permission hierarchy or generalized RBAC system." On the review: "I approve the proposed architecture and two-PR implementation strategy", with: "Editors cannot re-invite someone whose membership I have revoked. Only I can restore their access through the existing provisioning mechanism." "The CMS may email existing accounts through the existing SendGrid infrastructure." "Litljómi-controlled accounts must not appear in the client-facing editor list. Use an explicit, operator-controlled identification mechanism rather than relying solely on the email domain. This affects display only, not memberships, permissions or auditing." "I want an email notification whenever a self-service invitation is successfully accepted and membership is granted." "A notification failure must not invalidate an otherwise successful invitation acceptance." "Do not introduce a generalized notification system." "Seven-day invitation validity and a limit of ten invitation emails per tenant per rolling 24 hours are approved." "Revocation protection must survive invitation cancellation, renewal, email-address changes and backup restoration." "Accepting an invitation for one tenant must not silently grant membership in another." "Invitation limits must include resends and cannot be circumvented by cancelling and recreating invitations." "Keep S34 outside this initiative."

    What this settles (migration `20261215120000_editor_invitations`; architecture §4.3 to §4.7):
    1. **An invitation is a record of its own and gives no access;** accepting it makes the membership. Every invited person, with a new account or an old one, accepts one named tenant on a page of its own.
    2. **Revocation is a record of its own too,** by account and by address, written whenever a membership ends. `provision editor` is what clears it.
    3. **Nothing is granted to `authenticated`.** The tables and functions are `service_role`'s, reached through one entry in the privileged zone.
    4. **An account's name is seen by the other editors of its tenants,** with its address. §4.4 said it was seen by its own account alone.
    5. **An account Litljómi controls is marked so by an operator,** in Auth's `app_metadata`, which no account can write for itself, and is left out of the list editors see. The mark decides nothing else.
    6. **Every revocation from now on holds by account and by address;** a function that isn't given the address refuses.
    7. **Accepted limitation: accounts revoked and deleted before this,** whose addresses nobody knows any more. Einar, on the release, verbatim: "Do not pursue historical email-address recovery from backups. These accounts were predominantly my own temporary development and import accounts, and reconstructing their addresses is not worth the operational effort." "Retain the historical revocation records already available." "I explicitly accept the limitation concerning previously deleted accounts whose email addresses are unknown, including the former DLD editor."
    8. **A revoked editor's address is kept** while the tenant is here, restricted (§8.3): "Retain appropriate restrictions on access to revoked editors' addresses and delete these records as part of tenant offboarding."
    9. **The answer to an inviter may differ while one of the two mail services fails** (§4.4), accepted with the rest.

### 95

*Active. Extended by 111 (items 6 and 7): the history also names who withdrew the entry and who last saved its draft.*

95. **Publication history names who published (Einar, 2026-12-15).** The history said only „af þér“ or „af öðrum ritstjóra“. Einar approved the design: the date and time, and under them, muted, who published. On the review, which found that it went against §4.4's Guarantee that a name is always shown with its address, and against 94.5, verbatim: "I agree with your recommended implementation and both Guarantee amendments." "Publication history may display names without email addresses. The account page retains names alongside addresses, and the audit log remains authoritative." "Extend decision 94.5 to allow the Litljómi account marker to determine publication attribution." "Accept „Annar ritstjóri“ for former, unnamed and deleted accounts. No historical reconstruction or backfill." "ensure the new endpoint is narrowly scoped to actual publishers of the relevant entry, verified through the existing tenant-scoped revision history. It must not become a general-purpose identity lookup or expose hidden Litljómi memberships unrelated to the publication history. Ensure responses cannot be shared or publicly cached."

    What this settles (architecture §4.4 and §4.5):
    1. **The history says** „Þú“ of the reader; „Litljómi“ of an account marked as Litljómi's (94.5) that edits the tenant now; the present name of any other who edits it; and „Annar ritstjóri“ of everyone else: no name, no longer an editor, or deleted. Nothing is stored with a revision.
    2. **A name stands there without its address.** Accepted: an editor may call themselves anything, „Litljómi“ included, and the history of their own tenant shows it. The account page, with the addresses, and the audit log, with the account ids, say who it is.
    3. **What the privileged zone answers is bound to one entry.** The caller names an entry, never an account. The accounts are those its revisions name, read with the editor's own session in the tenant of the address, and only those who edit the tenant now. The account's address isn't in the answer, no name for an account of Litljómi's, and no such account that didn't publish the entry. The answer is never stored or shared.

### 96

*Active. A link shared with someone outside is to show the version shared, by 113.2, once built.*

96. **A preview follows the latest saved draft (Einar, 2026-12-15).** A token named one version of a draft, so the first save after „Forskoða“ made it invalid, and the site then failed on every page in that browser (R21). On the investigation he asked for, verbatim: "Approved. Amend the architectural guarantee to allow a valid preview token to access the latest eligible saved draft of its designated entry. I explicitly accept that this includes subsequent edits until the token's original expiration." "Retain the existing token format, ten-minute lifetime, tenant and entry scope, validation requirements and caching safeguards. Do not introduce token renewal or additional session infrastructure."

    What this settles (architecture §7.5):
    1. **A valid token shows its entry's draft as it is saved at the time of each request.** Whoever holds the link sees later saves of that one entry, by any editor, for at most ten minutes from when it was made. That includes an editor revoked in those minutes, whose token already outlived the revocation (§8.4).
    2. **Eligible means publishable:** each request runs the publish validator. There is one working copy of a draft (§4.3), so when the latest save doesn't pass, the preview is refused; no older version is shown instead.
    3. **The token keeps its four fields.** The sites' SDK accepts exactly those, so `draft_version` stays in it and limits nothing.

### 97

*Active. Point 7: what counts as the suite having passed is widened by 98. Points 2, 4 and 8 are amended by 115: the look goes to Einar apart from the release, what an integration branch's parts are tested with, and two changes to CI. Point 6 is amended by 121: the browser suite no longer stays local.*

97. **Agent Workflow 2.0 (Einar, 2026-12-15).** After an investigation by Codex, a separate architectural assessment and a counter-review by Claude Code, whose measurements showed that Einar's attention, not CI or the documents' size, was what the workflow spent most of. His brief, verbatim where it rules: "Agents own authorized initiatives through completion, including implementation, verification, CI monitoring, failure resolution, authorized merging, deployment verification and housekeeping." "Eliminate unnecessary permission requests, artificial checkpoints and routine progress questions. Interrupt the owner when a genuine decision, authorization boundary or blocker requires intervention." "Allow authorization to cover a complete initiative, including multiple related PRs and deployments where explicitly authorized. Consolidate related visual acceptance, editor-facing copy and release decisions where practical. Preserve existing consequential approval boundaries." "Remove volatile current-state information from governing documents." "Eliminate routine duplication of information authoritatively available from Git and infrastructure providers." "Remove the requirement for subsequent changelog corrections solely to insert PR numbers." "Consolidate ordinary documentation maintenance into meaningful initiative closeouts. Preserve durable decisions, exceptional operational states, recovery information and necessary handovers." "Preserve existing worktrees, stack slots and resource ownership conventions." "Amend the universal integration-branch requirement so that combined integration is required where changes interact materially through shared functionality, migrations, contracts, dependencies or application behaviour. Allow demonstrably independent initiatives to land separately. Where uncertainty remains, preserve combined verification." "No additional coordination infrastructure." "Preserve mandatory independent security reviews and independent first reviews of consequential application behaviour." "Reuse existing review evidence where subsequent changes demonstrably preserve its conclusions." "Review affected changes and dependencies where renewed verification is necessary." "Preserve traceability to the final merged commit." "Account for semantic interactions beyond file-path classifications." "Preserve reviewers' actual verdicts, material findings and resolutions." "Avoid unnecessary repetition of complete reviews." "Eliminate unjustified duplication of CI-covered verification locally." "Preserve targeted local testing, appropriate browser verification and migration upgrade rehearsals." "Reconcile conflicting database verification requirements, including Decision 93 and architecture §8.5." "Ensure the Supabase security-advisor guarantee has a clear, operationally supported interpretation." "Preserve the intended protections of existing architectural guarantees." "Existing GitHub visibility strategy retained, including temporary public visibility during active development. Visibility changes remain owner-controlled." "Production Storage backups remain a separate initiative."

    What this settles (`CLAUDE.md`; [working.md](working.md); architecture §8.5; the agents in `.claude/agents/`):
    1. **An authorized initiative is the agent's to finish,** CI and what fails in it included. What needs Einar is unchanged: the list in `CLAUDE.md`, and what any other rule that binds gives to him, such as publishing in a client's tenant. A turn ends with a question only when one of those, or a real decision or blocker, calls for it.
    2. **One authorization may cover an initiative's pull requests, and its deployments where Einar says so.** The look, the copy and the release go to him together where that is practical. Authorizing work never authorizes a production deploy by itself.
    3. **`CLAUDE.md` holds no current state,** and `status.md` only what Git, GitHub, Vercel and Supabase can't say. A line in the editor changelog goes in with its change and needs no pull request number. The rest of the upkeep of `status.md` and `history.md` is one push when an initiative closes; an exceptional state, a new open issue or a handover is written at once.
    4. **Changes that affect each other land through one integration branch; independent ones may land separately.** Two that each bring a migration are taken to affect each other, since migrations share one sequence (the session's reading of "migrations"), and so is any pair that can't be shown not to. This replaces Einar's rule of 2026-11-13, under which all work built side by side did.
    5. **A review PASS holds for a later commit while nothing since could change its conclusions,** judged by what the change does. Otherwise the reviewer whose conclusion it touches, the security reviewer for a security review, checks the change and what it affects, not everything again. A change to what the security boundary does always goes back to the security reviewer, and what comes in with `main` counts as any other change unless it can be shown not to meet the work. The pull request records each verdict in the reviewer's words, a FAIL too, what resolved it, and why the last PASS holds for the commit merged. This amends decision 61, which wanted a PASS on the exact head.
    6. **What CI runs isn't run in full locally first.** The browser suite and the upgrade rehearsal stay local.
    7. **§8.5's Guarantee is kept, and says what it means.** A deploy needs the database suite to have passed on its commit, with decision 93's exception for Markdown, stylesheets and fonts. The security advisor runs with the suite and fails it, in CI too, and the production project's own is read after a migration or a change to Auth's settings, against a list of accepted notices.
    8. **Settled and unchanged:** whether the repository is public is Einar's to change; CI stays as it is; no new Supabase or Vercel integration, hosted environment, staging or subscription; a backup of Storage is an initiative of its own.
    9. **Looked into, and not authorized:** commands that run several privileged steps at once, a read-only check before a deploy, and agents testing on a client's tenant before launch.

### 98

*Active.*

98. **A release doesn't wait for CI to test the same files twice (Einar, 2026-12-16).** On an investigation of release time, after #205 took nine minutes from its merge to the end of its checks. Since decision 93 a release had waited about five minutes for `main`'s run, and a finished deployment was often noticed minutes late, because most waits looked for a word that could never come. Einar had considered giving up the `production` branch, and chose to keep it: about three of every four updates of `main` change nothing the apps are built from, and the branch itself costs a release seconds. In chat, verbatim: "I agree with your recommendation to retain the production branch and eliminate the unnecessary waiting around it." "Reuse successful PR CI evidence when the final merged Git tree is demonstrably equivalent to what CI actually tested and all verification requirements for the complete release scope are satisfied. Account for GitHub's simulated merge commit, accumulated changes since production and conditional database verification. Where equivalence is uncertain, fall back to the existing main CI requirement." "Keep main CI running as a secondary safeguard, with agents responsible for observing and addressing failures." "Standardize reliable deployment readiness detection using vercel inspect --wait, with deployment identification by commit, bounded waiting and explicit success verification. Eliminate unreliable polling patterns and arbitrary deployment sleeps." "Correct the rollback procedure using Vercel's native Instant Rollback capabilities, preserving existing authorization requirements, database compatibility considerations and subsequent deployment recovery." "Keep the implementation proportionate. Prefer documentation and procedural improvements without custom infrastructure or unnecessary tooling."

    What this settles (architecture §8.5; [operations.md](operations.md), section 8; [working.md](working.md), "Merging"):
    1. **The `production` branch stays the deploy switch.** Merging to `main` still deploys nothing, and a migration still goes between the merge and the push to `production`.
    2. **The pull request's run is enough before a deploy when the release commit holds exactly the files it tested:** the branch held the commit that the run merged it into, the real merge changed nothing, the run passed, and its database job covers everything since `production` (run, or skipped under decision 93's rule for the whole of it). In any doubt `main`'s run decides, as before. This widens decision 93's point 2 and amends §8.5's Guarantee.
    3. **`main` is still tested after every merge** (93.5). The session that merged watches that run and deals with what fails, and nothing is deployed while a failure there is unexplained.
    4. **A deployment is found by its commit and waited for with Vercel's own wait,** with a limit. It has succeeded when the public address serves it.
    5. **Rolling back is Vercel's Instant Rollback,** on Einar's word each time. The database and the branch stay where they are, and promoting the corrected release ends it.
    6. **What needs Einar's authorization is unchanged.**

### 99

*Active.*

99. **How links open on the clients' sites (Einar, 2026-12-16).** A link to YouTube in an article of DLD's opened in the same tab, because the shared renderer named no tab for an address on another site. Einar's ruling, verbatim: "External HTTP(S) links open in a new tab across all Litljómi CMS client websites. Internal links, including absolute same-site addresses, remain in the same tab. Email and telephone links retain their native behaviour. Link behaviour is determined by the destination, regardless of formatting or content type."

    Architecture §5.2, "How a link opens", has the rule by kind of address, and [operations.md](operations.md), section 2, Site 8e, what each site does for it.

### 100

*Active in part. Point 2's "no cache" is narrowed by 101: the view may hold what it read in the browser's memory while it is open. Point 4 is narrowed by 102: the start page reads a 30 days' summary, in a panel of its own. Point 5 is widened by 122.16, when Litljómi's module names its website. The rest stands. How it works now: architecture §2.3.*

100. **The site's figures in the editor (Einar, 2026-12-17).** After an assessment of bringing the figures of Litljómi's self-hosted Umami (`e.litljomi.is`) into the CMS, which Einar approved with an upgrade of Umami to v3.5.1 first. His rulings on the CMS integration, verbatim: "Use the CMS module manifest for the tenant-to-website mapping." "Use a dedicated, least-privileged Umami account and revocable API key." "No caching initially. Measure actual performance before considering it." "DLD remains the sole pilot tenant." On the pilot: "Direct server-side Umami API access. Existing CMS tenant authorization patterns. Server-resolved website identifiers from the module manifest. On-demand analytics retrieval. No shared caching, additional database tables or external dependencies. Complete isolation from editing, publishing and preview workflows. A focused, Icelandic-language analytics interface consistent with the existing CMS design system." "Keep the implementation scope lean."

    What this settles (architecture §1.3, §2.1, §2.2, §3.2, §8.2 and §10.1; [environment.md](environment.md), sections 8 and 9):
    1. **A module may name its site's website in Umami** (`analytics.umamiWebsiteId`). That tenant's editors then have „Tölfræði“, and no other tenant has it. The id is read from the module of the tenant resolved for the request, never from a request.
    2. **The figures are read from Umami by the CMS's server when the page is opened, and never stored:** no cache, no table. They are not application data in the Hub (§1.3).
    3. **The key is a revocable API key of a dedicated, least-privileged Umami account,** in the CMS app's server environment alone, entered by Einar.
    4. **The page stands apart:** nothing in editing, publishing, preview, the worker or the console uses it, and a slow or failing Umami holds up nothing but its own panel.
    5. **DLD is the only tenant with the page** until Einar decides otherwise.

### 101

*Active in part. Points 1 and 2 stand. Point 3's read-ahead is superseded by the addendum of 2026-12-18 at the end of this entry: each period is one result, read on intent or choice. How it works now: architecture §2.3.*

101. **Short-lived figures in the analytics view (Einar, 2026-12-18).** On the loading of „Tölfræði“, after its first measurements in production. In chat, verbatim: "I want to reconsider our original no-caching decision, specifically to permit short-lived, in-memory client-side caching within the authorized analytics view." "Previously loaded periods are displayed immediately when revisited. Each period retains its own correctly calculated dataset. Cached data has a sensible, short freshness window. Duplicate requests are avoided. Rapidly switching between periods cannot result in outdated responses overwriting the currently selected period. Cached data is isolated by tenant and authorized session, with appropriate invalidation when leaving the view, switching tenants or signing out." "Preserve the existing server-side authorization guarantees. Every network request must independently authorize the requesting user and resolve the correct Umami website identifier. Do not introduce persistent browser storage, shared server-side caching, additional database tables or external caching infrastructure. Umami remains the sole source of analytics data." On reading ahead: "Never delays or competes unnecessarily with the initial visible request. Does not generate duplicate requests. Does not unnecessarily increase Umami's computational load or free-tier usage. Retrieves correctly calculated analytics for each period rather than deriving potentially inaccurate aggregates from a longer period."

    What this settles (architecture §1.3; narrows 100.2):
    1. **The page's view may hold the figures it read in the editor's browser memory,** for that view alone and while it is open: each period's own. **Two minutes is a freshness threshold, not an expiry** (Einar, 2026-12-18: "The two-minute freshness threshold does not appear to constitute a hard eviction deadline. … avoid introducing unnecessary complexity or periodic network requests solely to enforce an arbitrary eviction deadline."): a period chosen again within two minutes is shown without a request; chosen later, it is shown with „Uppfæri…“ while it is read again, authorized afresh. Nothing is re-read or dropped on a timer, so figures on screen stay while the view is left open and untouched, as on any open page. Nothing is stored in the browser or shared, and leaving the view, another tenant or a sign-out in any tab of the browser forgets it.
    2. **Every read is authorized on its own,** by the page or its read route, with the website id from the tenant's module; the server still holds nothing.
    3. **The other periods may be read ahead,** one at a time after the first, and each is Umami's own figures for that period.

    *Addendum, 2026-12-18 (Einar, in chat, after Umami moved to Vercel and the page was measured again):* "Remove two-stage loading and consolidate each period into a single result. Replace automatic background prefetching with read-on-intent. Retain the in-memory store, including request deduplication and race safety. Retain server-initiated fetching for the initial period. Introduce no additional caching infrastructure." So the read-ahead point 3 permits is no longer used: a period is read when the page opens on it, or when the editor points at, focuses or chooses its tab, and each period's figures come as one result. Points 1 and 2 stand.

### 102

*Active in part. That lists and editing keep how they work is narrowed by 103: lists gain views, and the editor's pages a new layout. „Virkni“ (102.4) is extended by 111: more events, and Litljómi named for a withdrawal too. The rest stands. Search is to reach beyond titles (102.5) by 113.4, once built.*

102. **The start page I.2, a shared visual foundation, and universal search (Einar, 2026-12-18).** After design directions A to I on the canvas „DLD start page: three design directions“, Einar approved I.2 „Vefstofa — hlutlaus“ as the reference for the start page, and the same foundation across the editor: the floating white sidebar with a quiet active state, the neutral grey ground with white surfaces, Bricolage Grotesque beside Geist for headings, the editor's tooltips, and data colours of their own, on „Tölfræði“ too, with the publishing, pending, warning and error colours kept apart from them. Editing, lists and workflows keep how they work; the platform console is out of scope. The start page: a greeting with the site's status, shortcuts to a new entry, what waits with publishing in place, the activity timeline, the figures against the period before, the most viewed content, the editors when there are several, reminders about alt text and the trash, help, and universal search. Refinements he asked for, in chat (summarised): subtle date and value axes, both series with enough contrast, the featured entry kept apart from the ranking, no time of last publication among the editors, the signed-in editor's real identity, no changelog or handbook. On performance: no new dependency, no reads added to the shell's navigation, search loaded and queried only on demand, the figures streamed on their own from three parallel Umami requests, no manufactured history, no speculative caching or database tuning, publishing as fast as before. Approving the plan, verbatim: "Use `/search` instead of `/leit`, consistent with our English route naming convention." "Ensure timeline publication events represent confirmed successful publications, not merely publication requests." "Match analytics paths against published content and published URLs, accounting for unpublished changes to titles or slugs." "Ensure tenant authorization precedes all privileged editor lookups."

    What this settles (architecture §2.1, §2.3, §2.4, §4.6; [design-system.md](design-system.md)):
    1. **The start page reads the 30 days' figures** where the module names the website: three requests to Umami, in a panel of its own that nothing else waits for. It narrows 100.4; the rest of 100 and 101 stands.
    2. **The timeline shows delivered publications only,** saves by who saved, and moves to the trash; nothing before the data has it.
    3. **The most viewed are matched to published entries** by the module's own addresses, from the published slug and order, never a draft's.
    4. **Who the editors are is read only after the session and the tenant are confirmed,** and the start page may show names without their addresses: its timeline and „Ritstjórar“ are §4.4's second exception, beside the publication history (95). An account marked as Litljómi's reads „Litljómi“ for a publication and is named for nothing else; its saves and moves to the trash name nobody, and „Ritstjórar“ leaves it out. This extends 94.4 and 94.5 as 95 did.
    5. **Universal search** is `/t/<tenant>/search`, by title, under the editor's session; `search` can't be a type's name.
    6. **The featured entry keeps its numbered place in the ranking** of „Mest skoðað“.

    *On the approval batch, 2026-12-18 (Einar, in chat, verbatim):* "The homepage, site-wide visual foundation, universal search and Icelandic copy are approved." "Names without email addresses: Option A is approved. Extend decision 95's exception to the homepage, including the proposed treatment of Litljómi accounts. Amend §4.4 and decision 94.5 accordingly." "Featured entry: Keep it in its numbered position within the ranking." "Decision 102: Approved in full." "Performance: The additional 105 KB of decoded JavaScript is acceptable given the functionality introduced. No speculative optimisation is needed."

### 103

*Active. Released 2026-12-18. How it looks: [design-system.md](design-system.md); a module's `views`, `create` and `icon`: [architecture.md](architecture.md) §3.2. „Tölfræði“ (103.7) has pages by title and sources by service since 2026-12-29, by 113.5, with no new figure and nothing summed ([architecture.md](architecture.md) §2.3). 103.7, which left out more figures in „Tölfræði“, is amended by 122.8 once it is built: a module may name the events its page shows.*

103. **Phase II: every page in the start page's design (Einar, 2026-12-18).** After the exploration „II · Sjónræn fágun“ and the final boards „II · Lokahönnun“ on 102's canvas, Einar approved the direction for all of the tenant-facing editor; the platform console stays out of scope. On the pages, verbatim: "Remove the full-height white main window and redundant top-level breadcrumbs." "Establish three shared page archetypes: dashboards, collections and editing workspaces." "Reserve white surfaces for actual content." On views: "Make multiple collection views available for all suitable content types through module-level configuration, rather than restricting the functionality to Verk." "Remember the editor's selected view locally, independently per tenant and collection, without additional server requests." "Use existing optimised thumbnails rather than full-resolution originals." "Preserve Fréttir's existing last-modified sorting behaviour." On order: "Retain permanently discoverable, visually subdued ordering controls. Do not make them hover-only." "Do not rewrite the table's existing drag implementation or introduce new server logic, database changes or dependencies specifically for this functionality." On the whole: "I want Phase II to represent a coherent evolution of Litljómi vefstjórn, not merely another layer of styling."

    What this settles:
    1. **Pages stand on the grey ground and white is for content.** There is no work panel and no breadcrumb trail; an entry keeps its way back. The start page stays 102's, but for its „Ný færsla“ menu and what shared components need.
    2. **A list's views are the module's to name:** a table, an image grid, compact cards. The first is the default, and a list that names none is a table. DLD: Verk and Fréttir a table, with the grid beside it; Starfsfólk compact cards alone. Every view shows the same entries, status, search and order.
    3. **The chosen view is remembered in the browser,** for each tenant and collection, in a cookie that holds the view's name and nothing else. It costs no request of its own.
    4. **Order by hand works in every view** of a list that has it, by dragging, by buttons and by keyboard, with its controls always visible.
    5. **A module says „Nýtt verk“ whole,** with the type's icon; the core never declines a name.
    6. **An entry's publishing controls stand in a column of their own** where the window is wide enough; the history is one step away, in its panel. In a workspace each page is still published by itself.
    7. **Left out:** markers for unpublished changes per section ("even where they appear in earlier mockups"), news grouped by year, category chips, and more figures in „Tölfræði“, whose functionality, request counts and loading stay as they are.

### 104

*Active. How it looks: [design-system.md](design-system.md), "Overlays".*

104. **Phase II.1: the dialogs in Phase II's design (Einar, 2026-12-18).** After the page „II.1 · Gluggar og val“ on 102's canvas, Einar approved direction A, „Safnið í glugga“, for the image picker, with the wider dialog refinements. Verbatim: "Adopt direction A for the image picker, including the optional mobile details step." "Resolve the underlying shared CSS and design-token issues rather than introducing component-specific overrides." "Preserve the restrained outlined destructive buttons for reversible actions, but explore a solid red confirmation button for permanent deletion, making the irreversible action visually distinct." "Use the same icons in the menu and corresponding confirmation dialogs." "Preserve existing functionality, data semantics and request patterns. No new dependencies or unnecessary abstractions."

    What this settles:
    1. **Three kinds of overlay:** "Collection dialogs: grey canvas with white content surfaces. Simple dialogs: self-contained white surfaces. Floating panels: contextual details and editing."
    2. **A phone's second step in the picker is optional:** an image is chosen without it, and the files keep the choices, their order, the search, the filter and the place scrolled to while it is open.
    3. **An icon says what a question is about:** eye-off for „Taka af vef“ and life-buoy for help, on grey; trash for „Eyða“ and the warning triangle for „Eyða endanlega“, on pale red.
    4. **Solid red is for what can't be undone,** and nothing else.
    5. **The library's „Alt vantar“ isn't on the picker's images:** the count on its filter says it.

### 105

105. **The sidebar, P.2 · A „Staðföst“ (Einar, 2026-12-20).** After the canvas pages „III · Hliðarstika“ to „III.3 · P.2 Leturstika“ on 102's canvas, Einar approved P.2 · A. The sidebar is 288 px wide (240 px from 1024 to 1099 px, where the lists' layouts are measured for it). At its top the tenant is its name in Bricolage, 26 px, with its website beneath it as a link that opens the site in a new tab; there is no tenant logo or initial tile in the sidebar (the marks stay on the tenant chooser, the account page and wherever else they are). A longer name wraps. „Yfirlit“ is an item; every item has an icon; the group headings are Geist, 12 px, and the module's groups keep their order, with no heading for the library, the trash and „Tölfræði“, which follow the content types after a hairline. The full Litljómi wordmark, confidently sized, stands at the foot above the divider that precedes „Hjálp“, and „Hjálp“ stays a row of its own. The account entry has a quiet chevron and opens a menu beside the sidebar (above it in the drawer) with the account page and „Skrá út“, without repeating the name and address. The sidebar shows no counts, status or second „Ný færsla“ button. Not taken: a collapsible sidebar, other widths, tenant-first and unified headers. The website's address is read from the tenant's active site, as „Afrita slóð“ reads it. This is one more database read in the tenant layout, so it narrows 102's „no reads added to the shell's navigation“: it is streamed through Suspense and does not block the sidebar or the page, and a failed read shows nothing. The drawer below 1024 px is inset and rounded like the sidebar beside the work (Einar, 2026-12-20). Verbatim: "Approve the clickable domain, reusing the existing website URL." "Remove the duplicated account details from the flyout and add a subtle chevron to the account row." "Allow longer tenant names to wrap naturally." "Preserve tenant logos elsewhere in the CMS."

### 106

106. **The account page in three cards, D „Þrjú spjöld“ (Einar, 2026-12-20).** From the page „IV · Aðgangur“ on 102's canvas, where four directions were drawn, Einar approved D: the reader's two cards, then one for the website with its editors. Verbatim: "Let the editor list occupy the available width when there are no pending invitations." "Keep „Bjóða ritstjóra“ consistently positioned near the website header, including on mobile." "Reuse our existing avatar styling and preserve tenant logos." "Preserve the sign-out row as designed, along with all existing account functionality, permissions and authentication behaviour. Invitation states must accurately reflect existing data." Not taken: four cards, a profile page, two columns. Who sees whom is unchanged (94): an editor's name stands with the address, and Litljómi's accounts are not listed. The page waits for the website's address, the sidebar's own read shared within the request, beside its slower reads; the sidebar still streams it (105).

### 123

*Active. Amends 115.6: the limit on how many builders work at once is gone; the rest of that point stands. The wording of what it settles is the session's.*

123. **How many builders work at once is a judgement, not a number (Einar, 2027-01-02).** During the build of 122, three builders were on the platform's parts and the site's integration, which is independent of them and in another repository, waited for one to finish because 115.6 said "Two or three builders at most". Verbatim: "I would like to amend decision 115.6 and remove the rigid limit of three parallel builders." "Going forward, exercise your engineering judgment regarding the appropriate degree of parallelism, based on task independence, available resources and integration complexity. Preserve all existing security, review and verification requirements." "There is no reason for independent website integration work to wait solely because three builders are already active."

    What this settles ([working.md](working.md), "Planning"):
    1. **No fixed number of builders.** The session decides how many parts are built at once, by whether the parts are independent, what there is to build them with, and how much their meeting will cost to integrate.
    2. **What still limits it is real:** a local stack slot has one holder at a time and there are two (`CLAUDE.md`); parts that meet land through one integration branch, with its review of how they meet, its one rehearsal and its one full browser run; and each part still gets its own review, a security review where it is at the boundary, at once when it is committed.
    3. **Nothing else of 115 changes,** and nothing of what a change must pass before it merges or is deployed. The rest of 115.6 stands: builders are for independent parts, a single-area change needs none, and the builder's agent runs on Sonnet unless the session names another model.
    4. **115.8 watches this too:** if faults found after integration or in production trace to parts built side by side, that is counted, and put to Einar.

### 122

*Active. Amends 81 (point 6), 100.5 (point 16), and 113.5 with 103.7 (point 8), each when built. Changes Guarantees in architecture §5.4 and §5.6, and the lists in §4 that a new column or function of points 6 and 7 belongs in, each amended in the change that makes its new wording true (113.11; Einar, 2027-01-02). Einar approved the sixteen points as a consolidated record in chat; the wording is the session's, and so is what point 7 says was read on Storage.*

122. **Litljómi's own site on Vefstjórn, and the capabilities it brings (Einar, 2027-01-02).** After a read-only assessment of litljomi.is and five groups of product decisions, each put to him with a recommendation. On what the initiative is, verbatim: "I see this initiative both as onboarding litljomi.is and as an opportunity to evolve Vefstjórn with reusable capabilities that benefit existing and future clients." "We want to evolve the CMS centrally without creating an ongoing frontend maintenance obligation for every client. Compatibility with existing client websites must remain an important consideration." On the rich-text capabilities, and who gets them first: "These capabilities should initially be enabled only for Litljómi, leaving all existing client workspaces and websites unchanged." He said the same of the address when he asked for it, and of the events when he approved them (points 6 and 8). On the record and the build: "I approve the consolidated record and the proposed Stage 3 implementation sequence." "Record decision 122 upfront, but amend the architectural Guarantees when the corresponding implementation makes their new wording true."

    What this settles:

    *Principles*
    1. **The initiative onboards litljomi.is and adds reusable capabilities to the platform.** Nothing in it is shaped for one tenant in core (§3.3).
    2. **Every new capability is an option a module turns on,** and Litljómi's module is the first to. An existing client's workspace and site are unchanged by it and owe nothing for it: no site takes a new package, and no field receives what its module has not asked for.
    3. **The site keeps its look, its functions, its performance and its SEO,** and its existing content is carried word for word. "Preserve the existing content source until the CMS-backed website is verified and ready for cutover."

    *Platform capabilities*
    4. **Rich text gains three options on a field, each refused at publish where the field lacks it** (as `documents` is, §5.4):
       - **inline code,** a mark, for literal text inside a line. No block of code;
       - **a standard table:** a caption, an optional heading row and an optional first column of row headings, and cells of one line of text with bold, italic, code and links. No merged cells, colours, widths, lists or images in a cell;
       - **„Innskot“,** a block that names a component the module declared for that field, with an optional choice from a closed list the module gives, and no content of its own. The site draws it. His direction, verbatim: "Native, reusable CMS capabilities for inline code and standard tables. Website-owned components for specialized charts, visualizations and interactive content."
    5. **The renderer draws inline code and tables as plain HTML,** so a site that takes those two writes styles and nothing else; an innskot is the site's own component. From that version the renderer keeps the words of a mark it doesn't know.
    6. **An address may be chosen before first publication,** on a type whose module allows it. Verbatim: "I'd like to explore optional customization before first publication, initially enabled only for Litljómi. Automatic generation remains the default, and addresses remain permanently locked after first publication." And, once it had been assessed: "I approve the custom address capability". Where a module doesn't allow it, decision 81 holds as written.
    7. **SVG files, as a strict subset.** What it is for, verbatim: "Investigate safe SVG support as a reusable CMS capability. Ideally, creating a new project should not require any website code changes or deployments." And, once it had been assessed: "I approve the proposed SVG support". The CMS's own reader takes a short list of elements and attributes and refuses a file that holds anything else; the public copy is written anew from what was read, and the worker checks again before a commit. It is an option on an image field, enforced at publish, so a tenant without such a field neither uploads nor receives one. (The session's reading, not a ruling: hosted Storage sent no header of its own that would stop a script in a file opened at its address, on the one public file read on 2027-01-02, so this check is the protection.)
    8. **A module names the events its „Tölfræði“ shows,** each with its label. Verbatim: "I also approve configurable, module-specific analytics events as a reusable CMS capability, initially enabled for Litljómi. Irrelevant metrics, such as telephone clicks for a website without telephone links, should not appear." A tenant whose module names none keeps the three contact actions as they are. No figures beside entries in the lists (100.4 stands).
    9. **The tenant's slug is `litljomi`.** Verbatim: "I favour `litljomi` as the permanent tenant slug and approve the proposed generic operator refactor." The literal by which core marks Litljómi's own accounts is renamed to a generic word, since a tenant's slug may not be a literal in core.

    *The tenant*
    10. **„Verk“,** a list ordered by hand, with an address of its own: the client's name and, optionally, its accusative form; one line about the client, the year, the live site and the service (a choice); the main picture, the pictures, an optional portrait picture for the site's menu and **an optional mark of the client's as SVG, for the site's band of marks** (point 7: with it a new work needs no code in the site); a statement, the points after it and a narrative as rich text; optional outcome cards and an optional challenge and solution; the technologies (choices); the search description; and, for the site's Vefskoðun, whether the work is a proof card and is in the average, its match words, and, optionally, its measured scores.
    11. **„Grein“,** a list by date, with an address of its own: title, category (a choice), excerpt, search description, date and an optional date of revision, an optional cover and an optional share picture, and a text with pictures, code, tables and innskot.
    12. **Three kinds of single page:** what is in front (the home page's lineup, each work with its line there, and one featured article, so that two can't be); questions and answers, as three pages of one shape worked on as tabs, with answers as rich text; and the studio's details (its address, its profiles, its own measured scores).
    13. **What stays in the site's code:** every page's own copy, the quote wizard and the forms, the Vefskoðun tool, the list of add-on services, navigation, the feature flags, and the search strings of the fixed pages.
    14. **What is not carried over:** `cardDescription` ("a redundant legacy key"), the `psi` placeholder, and, once the scores and the pictures' sizes come with the entries, the site's committed scores file and its script for the gallery's sizes.

    *Workflows and workspace*
    15. **How it is edited.** The agents' account (83) is an editor of the tenant and drafts in the editor; it publishes, unpublishes and deletes only on Einar's word, as in a client's tenant. Scores are measured by the site's script and entered in the entry. On previews, verbatim: "Keep shared previews enabled, but do not establish client sign-off as part of the publishing workflow. Clients are not involved in this process." Seven switches are on for the tenant (`scheduled_publishing`, `scheduled_withdrawal`, `link_check`, `shared_preview`, `share_card`, `publish_mail`, `help_request`); `photo_request` is not (120). The review is asked after twelve months for a work, the questions and the details, and never for an article.
    16. **The workspace.** „Efni“ holds the works, as a grid, and the articles, as a table; „Vefurinn“ holds the single pages. The module has help notes and a brand mark, and names the site's website in Umami, so the tenant has „Tölfræði“ (100.5's "until Einar decides otherwise").

    **Not part of it:** fields of an innskot's own, a command that writes values from a file into drafts, a handbook, an email to a client, invitations and a walkthrough, and any change to another client's site or module.

    **How it is built.** Verbatim: "This CMS session should retain ownership of the entire initiative, including all implementation work in the litljomi.is repository." "Respect the website repository's technical requirements, architectural conventions and SEO rulebook, but do not adopt its existing metaprompt-based separation of agent roles or orchestration methodology." "Apply the CMS's established engineering workflow consistently across both repositories." "Bring me any consequential findings from the technical probes, particularly concerning SEO." "Handle the eventual production onboarding autonomously wherever possible, reserving my involvement for genuine approvals and actions requiring my personal access." "Retain the proposed visual review and production approval gates." The platform's four parts (points 4 to 8) land through one integration branch and one release; the module, the content's export and the site's integration follow, then a local rehearsal, and production.

### 121

*Active. Ends the trial of 115.7, replaces 115.2, and amends 97.6 for the browser suite. Changes a Guarantee in architecture §8.5, and says in point 3 how the one in §8.4 is met; Einar approved the wording on 2027-01-02.*

121. **The browser suite runs on GitHub (Einar, 2027-01-02).** He was given the trial's twelve runs, none of which had passed, each for a list of ours a few pixels too wide, and the recommendation to let GitHub's run take the local one's place once it had passed. Verbatim: "I approve GitHub replacing local browser testing once the comparison passes on the same commit, with the local fallback retained." The comparison: on `7732479a`, GitHub's five parts passed in 9 min 20 s and the two local halves in 8 min 43 s and 12 min 7 s, the same 284 tests in both places and none failed. Shown the amendment of §8.5, point 3 and the list's look, he answered, verbatim: "I approve the visual changes and the exact Guarantee wording. The date-wrapping trade-off is acceptable." The other points are the session's wording.

    What this settles (architecture §8.5; [working.md](working.md), "Testing"; [operations.md](operations.md), section 8):
    1. **The full browser run that a change needs is GitHub's,** on the commit that is to be merged, started by hand, in five parts that must all pass. When one is needed, and when a second is, is unchanged (115.1).
    2. **The local run is the fallback,** for when GitHub's can't be used. It counts the same, and the pull request says why it was local.
    3. **What stays local:** the specs in Safari's engine, the pictures, one spec while it is worked on, and a migration's upgrade rehearsal. §8.4's "with the full suite" is met when the browser suite passed on GitHub on the commit that is rehearsed.
    4. **A failure on GitHub is explained as any other is,** and never set aside because the same test passes on a Mac.
    5. **The run has no secrets and reaches no hosted system.** Giving it either is a new decision.
    6. **115.8 stands:** a fault found late that a left-out full run would have found brings that run back. The figures so far are in [history.md](history.md).

### 120

*Active. Settles what 119 left open for the photo request (MD-10). Changes Guarantees in the architecture's §4.3, §4.5, §4.6, §5.6, §8.1, §8.3 and §8.5, each amended when built (113.11). The points are the session's wording.*

120. **Somebody without an account may send photos, and nothing of ours decodes one before an editor has taken it (Einar, 2026-12-31).** He was given the design of the photo request link (`docs/plans/photo-request.md`, deleted when the release closed: its content is in the architecture), read again against the code of that day, and its four questions with a recommendation each. The design's own condition, that a stranger's file be judged in a process without the secret key, was withdrawn by the session: the key is a variable of the whole deployment, and a process beside it is no boundary against code that runs. Supabase's image transformations were recommended in its place for the tray's pictures, and then found unsuitable (point 4), so three other ways were put to him. Verbatim, from three messages:

    "I agree with the revised direction and favor Supabase's managed image transformations over a custom isolation mechanism." "I approve the proposed limits and the general approach to all four decisions, subject to the practical security trials succeeding. If managed transformations prove unsuitable, let's discuss the alternatives rather than automatically adopting the privileged decoding fallback." "I'm also happy to proceed toward formal Phase V closure, provided all remaining verification gaps, defects and client rollout requirements are durably recorded in the appropriate documents."

    Then, on the three ways: "I approve option A. Keep image transformations off and preserve the existing spend cap." "Lazy-loading the originals seems perfectly reasonable given our expected usage. Let's assess the actual experience before introducing any additional image-processing mechanisms." "Regarding unfinished resumable uploads, I'd like the remaining uncertainty about storage consumption and availability risks addressed before client activation."

    What this settles:
    1. **A new kind of sender.** Somebody who holds a request's link, and has no account, may put photos into a bucket of their own, `media-inbox`, which has no policy: written through signed addresses the server makes, and read by the privileged zone alone (§5.6, §8.1).
    2. **Nothing of ours decodes a file before an editor has taken it.** Our own code reads its structure, and no image library is given it. The tray's pictures are drawn by the editor's browser, from addresses the server signs for a few minutes, for files that have passed that reading. This is option A, and it gives up one line of the proposal: that an original's bytes never reach an editor's browser from the tray.
    3. **A file an editor has taken is read as every upload is,** by the image library, in processes that hold the secret key. Moving those reads out is not part of this.
    4. **Image transformations stay off, and the spend cap stays on.** The setting is the whole project's: on, anybody can have any public image resized through a public address, and with the cap on an allowance that is used up can restrict the organisation.
    5. **No other image processing is added** for the tray (a smaller picture made by the sender's page, say) before the experience of loading originals has been assessed.
    6. **The limits:** 40 files to a request, ten requests to a site, 14 days and 30 at most, 30 days in the tray after a request is over; 20 MB to a file; JPEG, PNG and WebP.
    7. **The words to the sender** are one text for every site, with the site's name in it. His sentence: „Myndum sem ekki eru teknar í myndasafnið er eytt innan 30 daga frá lokun beiðninnar.“
    8. **Strangers' material in the project:** no mechanism is added for it. Each client is told when its switch goes on, and „Hjálp“ says what to do with something that may be unlawful: not to decline it, and to get in touch.
    9. **Unfinished resumable uploads.** A signed address can begin any number of them, and their parts are in no row (tried on a local stack). **`photo_request` is turned on for no client before what such parts can do to the project's storage and availability on the hosted service is known and written down.** `demo` is where that is found out.
    10. **Left out of the request:** a good and a bad example shown to the sender, which would be something read back through the link.
    11. **Phase V is closed with this release,** once every verification that is left, every open defect and what each client needs before a switch is written where it belongs ([status.md](status.md)).
    12. **The tray's address for reading, left open (Einar, 2027-01-02).** He was told that an address for reading can't be taken back for its five minutes, that what it can show then is wider than the sentence in architecture §5.6 says, and what accepting it or closing it would each take ([status.md](status.md), "Acknowledged limitations"). Verbatim: "Let's leave decision 120.9 pending Supabase's response and retain the viewing-address exception as an unresolved security ruling for photo request activation, without amending the existing Guarantee for now. Neither should delay the rollout of unrelated features." So: **`photo_request` is turned on for no client before he has ruled on it,** and none before point 9 is answered either; the Guarantee's sentence stays as it is until then; and neither holds back any other switch or release.

### 119

*Active. Cited in the architecture's §7.5, §8.1 and §8.3. Point 6 changes a Guarantee in §7.5.*

119. **The security ruling that Release 4 waited for (Einar, 2026-12-30).** The programme's plan asked for it before „Deila forskoðun“ (PP-01), the link check (ST-03) and the photo request (MD-10) were built. The first two were built before it was asked for, and the link check was deployed, switched off, on the same day: an oversight of the session's, which Einar was told of. He was given four points and what follows from approving them. Verbatim: "I approve it".

    What this settles (the session's wording, as it was put to him):
    1. **Someone without an account can open a shared draft and answer** (§7.5, §8.1).
    2. **Their name and comment are kept as long as the entry exists,** unless an editor removes them (§8.3).
    3. **The server may visit links that editors typed,** for the link check (§8.1, §8.4).
    4. **In three rare cases a preview tab can still show published text,** an exception to 113.2's "Ensure that expired or revoked previews never silently display published content." The message named the likeliest, an older preview's address typed into a new tab while a newer one is open. All three were in the pull request and are in §7.5: that one; an older tab loaded again, for a moment; and a page fetched ahead with `prefetch={true}`. **Two more in §7.5 were not put to him** and are not accepted by this: the newer preview's own tab taken to the older entry's page, which a link on the site can do, and an older tab loaded again in a browser that keeps nothing in `sessionStorage`. Asked about them the same day, he answered: "Fix them first". He was shown the bar and its words the same day: "Looks good". (The name on a phone while a gap is shown came after that, from the reviews; he was sent a picture of it, and his word on it wasn't asked for.) Since SDK 0.5.2 the bar says „Hér sést aðeins birt efni“ on a page that shows nothing of the draft, and always names the entry the preview is of. That covers both, and the first of the three as well.
    5. **Release 4 is released,** with `shared_preview` and `share_card` off. The quiet start page has no switch and is every editor's at once.
    6. **A preview's answer may also hold the entry's name, and a shared link's texts may end with a preview's invisible marks:** a change to the Guarantee "The preview endpoint returns only what its token covers" (§7.5), put to him on its own the same day, for the bar of SDK 0.5.2. He was told that the name is the title the reader already sees or the name of the entry's type, that a mark holds a scrambled form of the field's name, which could be guessed and opens nothing, and that a reader still gets no address in the CMS and no „Breyta“. Asked "Do you approve adding the entry's name and the marks to the preview Guarantee?", he answered: "I approve it".

    What it leaves open: every switch, `link_check` among them, waits for his word, and `shared_preview` also needs SDK 0.5.2 on the tenant's site; and the photo request (MD-10) isn't covered, since what it asks of him, files from strangers read on the server, was not among the points.

### 118

*Active. Authorizes releases 2 to 5, which 117.9 left waiting. The points are the session's reading of the brief, written in his absence: he hasn't seen them.*

118. **Phase V, releases 2 to 5, carried out in Einar's absence (Einar, 2026-12-30).** Verbatim: "I authorize you to continue through the remainder of the approved Phase V implementation programme autonomously, following the existing release sequence and scope." "Nothing changes about what we are building, the engineering standards, or the required security and verification procedures. The only change is that my routine involvement is no longer required at each step." "Exercise your own judgment on implementation, visual design, Icelandic copy and ordinary product details." "You have advance authorization to merge and perform routine, reversible production releases within the approved programme once their established verification requirements have been satisfied." "Only interrupt autonomous execution when you encounter something genuinely consequential: An irreversible or materially risky operation. A necessary change to the approved product scope or execution sequence. A new architectural or security ruling that cannot reasonably be resolved within the existing decisions. A production operation, external service configuration or client-specific activation that requires authorization beyond this brief." "If something cannot be completed safely, preserve it on a branch with a concise explanation." "Do not expand the scope, reopen settled decisions or introduce unnecessary engineering work."

    How it was read:
    1. **The order and the scope are 117.9's,** and every safeguard, review, test and deploy procedure stands.
    2. **For these releases, the session's judgement stands in for his look at the screens and the copy.** What was chosen is in the changelog and the pull requests, for him to change.
    3. **Merging and deploying are covered,** additive migrations with them, in the order of [operations.md](operations.md), section 8.
    4. **Nothing is switched on.** A feature that needs a switch goes out with the switch off, for `demo` too: a row in `feature_switches` changes production's data and waits for his word, as before.
    5. **A client's site is not touched:** taking the SDK 0.5.0 on one, and any activation for one, waits for him.

### 117

*Active. Built and released on 2026-12-30, on Einar's word („Release it“), which also approved the line for the notes that don't fit (point 19). Releases 2 to 5 waited for his authorization and got it with 118. Amends 94.4 and 94.5, 102.4, 111.6 and 111.7 on who is named and how (points 1, 15 and 16).*

117. **Phase V, release 1: people and the start page, and the preview of an unfinished draft (Einar, 2026-12-30).** Einar was given the state of increments 8 to 11, five questions on increment 8, three on the preview of an unfinished draft (PP-03, the first step of increment 10), and an order for the rest of the programme, each with a recommendation. Verbatim: "I approve the proposed execution sequence, including implementing Increment 8 and PP-03 concurrently and releasing them together." "All five recommendations for Increment 8 are approved." "Regarding decision 2, the stored editorial activity must serve the editorial experience exclusively. It must not become an activity-monitoring or employee-surveillance mechanism." "I also approve the proposed implementation of TM-04 as a dated note and all three remaining decisions for PP-03." "Bring me Increment 8's design before implementing its visual surfaces, as proposed." "Keep the remaining releases subject to separate authorization, and continue recording the workflow performance measurements." The points below are the session's wording of what he approved.

    What this settles:
    1. **Who is named.** An editor is named on a note they wrote, on a confirmation („Allt rétt“) they gave, and while they have an entry open. Litljómi is named, as „Litljómi“, on a note and a confirmation of its own, and on an entry it was the last to save; never for having an entry open. An editor is then not warned that Litljómi is in the entry, and the check against conflicting saves protects the text as before.
    2. **What is stored:** notes, confirmations, who has an entry open now (gone within minutes), and each editor's own last visit and the draft versions they have seen, which only that editor can read.
    3. **It serves the editorial experience only.** What is stored about people is there for the editors' own use of the editor. It never becomes a means of watching anyone's activity or work: there is no view, report, count, export or command that shows, for a person, when they were here, what they opened or how much they did, to a colleague, a client's management or Litljómi. A new use of it is a new decision of Einar's.
    4. **A note:** anyone who edits the site can remove one; only its author can change it.
    5. **Changes made by Litljómi (PP-07)** are marked by who saved the draft last, which is all a draft records. No log of saves is kept.
    6. **PP-10:** the nudge where only one person has access is built. The mark on an account unused for over a year is not, since no account can be that old before late 2027.
    7. **A review reminder (TM-04) is a note with a date,** not a mechanism of its own.
    8. **The preview of an unfinished draft (113.2):** an entry with no title gets a temporary address, in the preview only; a gap is written „[Vantar: Titill]“, with the field's own label undeclined; and a preview may open any page the module declares for the entry.
    9. **The rest of the programme, in five releases:** (1) this one; (2) timed withdrawal, the notice band and SDK 0.5.0; (3) timed publication and the link check; (4) „Deila forskoðun“, the share card's preview and „the quiet day“; (5) the photo request link, with a security design of its own. Each after the first waits for his authorization.

    **The design (Einar, 2026-12-30).** He was shown the start page, an entry, a list and the note's form as pictures over the real screens. Verbatim: "The overall visual direction and integration with the existing editor are approved." "Ensure „Bíður þín“ remains manageable when there are many outstanding items." "„Allt er rétt“ must not trigger a website publication." "Dated notes should remain visible after their due date until resolved." "Prefer a neutral unread indicator over blue, consistent with our existing visual identity." "The proposed content review intervals are approved for demo only. DLD and TORT remain unchanged until separately authorized." "I'll review the final Icelandic copy alongside the built screens."

    What this settles:
    10. **„Bíður þín“ stays short** however much waits: a few lines of each kind, and the rest behind „Sýna allar“.
    11. **„Allt er rétt“ records a confirmation and publishes nothing:** no request, no release, no deploy.
    12. **A dated note stays on the start page after its day** until someone removes it or moves its date.
    13. **The mark on an entry changed since you last opened it is neutral,** not blue.
    14. **Review intervals on `demo` only:** staff 6 months, contact details 12, a privacy policy 12; news, projects and the home page never. DLD and TORT get none until he says so.

    *Addendum, 2026-12-30 (Einar, in chat), on the built screens, the copy and five decisions put to him.* Verbatim: "I'm very happy with the built screens and the overall direction." "I approve all five decisions, with three clarifications: Confirm that the new functionality respects the existing suspension and authorization model. The 200-note limit is fine, but outstanding notes should not be silently hidden. The temporary presence rate-limiting data must not become a persistent or accessible editor activity history." On the copy: „Breytingar frá síðustu heimsókn“; "Use natural date and time phrasing, e.g. „Birkir Valsson breytti síðast í gær kl. 16:20“."; „Tenglar á færslur sem eru ekki á vefnum sjást ekki í forskoðun.“ "Otherwise, the design and copy are approved. Continue with the remaining verification and prepare the release for my approval. No additional scope is needed."

    What this settles:
    15. **A name alone,** without its email address, on a note, a last change and who has an entry open.
    16. **„Litljómi breytti síðast“** is said where Litljómi saved a draft last.
    17. **Whom an editor may ask about is limited** to 10 entries in a window of ten minutes. The list this needs is temporary: deleted when its window is over, and shown to nobody.
    18. **A suspended site's editor is closed** to notes, confirmations and visits as to everything else: its pages and every address they write through refuse. The database itself doesn't refuse them, as it doesn't refuse a draft (§4.6).
    19. **At most 200 due notes are listed,** and the start page says so when more are waiting.

    *Addendum, 2027-01-02 (Einar, in chat), on TORT.* Point 14 is lifted for TORT: `lawyer` and `staff` 6 months, `contact` and `privacy` 12, the others never. Verbatim: "I'm comfortable with the proposed content review intervals and email confirmation when duplicating staff entries." DLD and LABAK still get none until he says so.
    *Addendum, 2027-01-02 (Einar, in chat), on LABAK.* Point 14 is lifted for LABAK: `member`, `board` and `contact` 12 months, the others never. Verbatim: "I approve the LABAK rollout plan, including the seven proposed features, SDK upgrade, compatibility fixes, copy-confirmation fields and twelve-month content review intervals." DLD still gets none until he says so.
    *Addendum, 2027-01-02 (Einar, in chat), on DLD.* Point 14 is lifted for DLD: `person` and `contact` 12 months, the others never. Verbatim: "I approve the DLD rollout plan, including the SDK upgrade, image-related fixes, share-card clarification and proposed editorial settings." The same day, on the look: "I approve the visual review and the grouped „Staðreyndir“ confirmation. Keep the staff review interval at twelve months." And on the size and page count after a PDF link (the renderer's `fileFacts`): "I've decided to leave DLD's public-facing design unchanged. Exclude the visible PDF metadata from this rollout while retaining the underlying SDK capability."
    *The same day, on the look,* two refinements: "Member cards: option B, showing the whole logo on white" and, for an entry without a page of its own, the share card's „Færslan hefur ekki eigin síðu. Hér sést hvernig síðan sem hún birtist á kemur út.“

### 116

*Active. Both releases are live since 2026-12-30 ([history.md](history.md)).*

116. **Phase V, increment 7: images and files (Einar, 2026-12-29).** Einar was given the state of the increment, a plan in two releases, and three questions with a recommendation for each. He approved the plan, and changed one recommendation. Verbatim:
    - On what is read from a file: "Automatically populate alt text only, where explicit alt-text metadata exists and the destination field is empty. Image credits and captions must remain entirely manual, without automatic population or suggestions."
    - On the derived record: "Approved. Preserve tenant isolation and treat empty alt text as unanswered unless the image is explicitly marked decorative."
    - On a file's own alt text: "Approved. Populate the file's default only when none exists. Preserve the distinction between file-level defaults and context-specific descriptions. Existing descriptions must not be overwritten, and the accessibility session must not publish anything automatically."
    - On the session: "The dedicated alt-text experience should make even a large backlog feel approachable, intuitive and manageable."
    - "Proceed with implementation. I trust your engineering judgment regarding sequencing and execution under decision 115."

    What this settles:
    1. **Two releases.** The first is the upload and the library: renaming a file, alt text read from it, an identical file recognised, a PDF's pages and its missing text layer, and the library grouped by entry. The second is replacing a file, publishing several entries, and the alt-text session.
    2. **Only alt text is read from a file,** from the metadata field made for it, never from a caption, a title or a description, and only into a field that is empty. Credits and captions are the editor's alone: nothing fills them and nothing suggests them. This narrows MD-09.
    3. **A derived record of each image use's alt text:** has text, lacks it, or marked „skrautmynd“. It holds no text, and is read under the drafts' own tenant policies. **An empty alt text is unanswered** unless the use is marked decorative. This amends the Guarantee in architecture §4.5, in the second release. The first one extends §4.5's lists too, for point 1: an editor's session may write a file's shown name, and set its page count and whether it holds text at registration; and §4.6's complete set of an editor's writes gains the two functions that do it, `register_upload` and `rename_asset`. Einar approved both amendments the same day, before anything reached `main`.
    4. **An answer in the session is the use's own.** It also becomes the file's default where the file has none; an existing text is never overwritten. The session publishes nothing.
    5. **Publishing several entries may succeed in part:** where one is refused, the others publish and the refused one is named.

    The same day Einar saw the first release's screens and copy and the second one's design, and approved both, with changes to the copy (`i18n/is.ts` holds the first release's). Verbatim: "I approve the architectural amendments to §4.5 and §4.6 and the overall visual and functional direction of both releases." "Otherwise, I approve the proposed designs and behaviour." "No further design exploration is necessary." For the second release:
    6. **What several publications came to is said as it is.** Verbatim: "Ensure that batch publication results clearly distinguish requested, pending and confirmed publications. An entry that is still „Á leiðinni“ must not be counted as confirmed published."
    7. **Entries with only accessibility changes** (alt text and „skrautmynd“) **stand apart from those with other unpublished changes,** so nobody publishes another change by the way. Verbatim: "Preserve the separation between entries containing only accessibility changes and entries containing other unpublished changes."
    8. **An identical file and a file of the same name are two different things.** Verbatim: "Keep identical-file detection distinct from same-name file detection."
    9. **Copy:** „10 myndir yfirfarnar“ at the end of a round, and „Lýsing fyrir skjálesara“ over the text as it is read out.

    *Addendum, 2026-12-30 (Einar, in chat).* On the second release's screens and copy, verbatim: "I approve Release B's visual direction, functional behavior and the proposed deviations from the original mockups. I also approve the Icelandic copy, with a few minor refinements". The refinements: „Engar myndir bíða alt-texta“ in place of „Allar myndir hafa alt-texta“; „Þessi lýsing kemur úr safninu. Breyttu henni ef hún á ekki við hér.“ under a description taken from the library; „Ekki tókst að staðfesta birtingu {n} færslna.“ in place of „{n} óstaðfestar“ wherever there is room; and no „Það tókst ekki.“ by itself where an existing message says what failed. On merging and releasing: "Complete the outstanding independent reviews, Safari verification, upgrade rehearsal, full browser suite and CI checks. Address any genuine findings before merging. Once those checks pass, you're approved to merge Release B into `main`. Do not deploy it to production until I separately authorize the release."

    *Addendum, 2026-12-30 (Einar, in chat), later that day.* The release, verbatim: "I approve the production release of Increment 7, Release B." On what the last review had left open: "Record the misleading „Allt er vistað“ edge case as a focused follow-up, without expanding this release's scope. Preserve the existing safeguards against concurrent edits and deletion." And on page counts for PDFs already uploaded: "Leave DLD's four existing PDF records untouched. We'll assess that separate production-data change independently."

    *Addendum, 2026-12-30 (Einar, in chat), after the release.* On those PDFs, verbatim: "Also complete the PDF metadata backfill for DLD's four existing PDFs. I authorize this production-data update, limited to the missing page counts and text-layer information. Preserve the original files, public URLs and all other metadata. Verify the results without triggering publication." On the follow-ups: "„Allt er vistað“ must accurately reflect whether the editor's changes have been saved, regardless of how the session ends."

### 115

*Active in part. Amends 97 (points 2, 4 and 8) in how the work is carried out. Point 7, the trial, is ended and point 2 replaced by 121: GitHub's run decides, and the local one is the fallback. Point 6's "Two or three builders at most" is removed by 123; the rest of the point stands. The figures of point 8 are in [history.md](history.md).*

115. **The same rigour, spent once (Einar, 2026-12-29).** On two read-only examinations of how the work is done, after increments 5 and 6 (114). Of the time measured, the largest avoidable part was full browser runs of parts that were then run in full again together: eight repeats, about two and a quarter hours, found one outdated label in a test and no fault in the product, while first runs of new work did find faults. Einar's principles for the examination, verbatim: "Preserve meaningful engineering safeguards." "The objective is not to reduce engineering rigor. It is to reduce the cost of achieving that rigor." On the result, verbatim: "I approve your recommendations and proposed direction, including the revised approval workflow and the GitHub browser verification trial. Proceed with the optimization initiative, covering Packages A, B and C in your recommended sequence. I trust your engineering judgment regarding implementation, prioritization and validation. Keep things pragmatic and proportionate, and bring me any genuinely consequential decisions." The points below are the session's wording of what he approved.

    What this settles (`CLAUDE.md`; [working.md](working.md), "Planning" and "Testing"; [operations.md](operations.md), section 8):
    1. **One full browser run for each integrated change,** before it merges, where the change needs one. The parts get the specs of what they changed, and their reviews. A second run only when something since could reach further than the specs one can name.
    2. **That run has both stack slots and worktrees of its own,** and is split between them.
    3. **A migration is rehearsed once,** on the branch that will be released, and again only if a migration changes or comes in after that.
    4. **The look and the copy go to Einar when the screens are settled; the release goes to him by itself, when it is ready.** This replaces 97.2's one message. What needs his word is unchanged.
    5. **A feature with many states gets its rule in writing, and a test of random orders, before its first review.** After a second failed review it is simplified or put to him.
    6. **Two or three builders at most, and only for independent parts.** A single-area change needs none. The builder's agent runs on Sonnet unless the session names another model.
    7. **A trial: the full browser suite on GitHub's runners, beside the local run,** for about ten runs. It has no secrets and reaches no hosted system. It is not evidence for a merge or a deploy: architecture §8.5's Guarantee stands, and the local run decides. Replacing the local run is a new decision of Einar's, with the trial's figures before him. This is the one exception to 97.8's "CI stays as it is", with the split of CI's database job, which runs the same suites.
    8. **The check on all of this:** faults found after integration or in production are counted. If a full run that this decision left out would have found one, that run comes back for that kind of work. The figures and the targets are in `docs/plans/workflow-speed.md` until the trial ends.

### 114

*Active. Released on 2026-12-29 on Einar's approval of how it looks, its copy and the amended Guarantees (the addendum at the end of this entry; [history.md](history.md)).*

114. **Phase V resumed: finding, copying and safety, and the friction record (Einar, 2026-12-29).** After the pause that followed increments 1 to 4, Einar was given five recommendations on the rulings that increments 5 and 6 and the friction record (SV-10) needed. Verbatim: "I approve the proposed execution strategy: increments 5 and 6 developed in parallel, integrated and released together." "All five recommendations are approved, with the following clarifications: Full-text search must preserve existing tenant isolation and access guarantees. The friction record must remain strictly anonymous and contain no editorial content or identifying information. A duplicated entry must always begin as an unpublished draft, without inheriting publication state or history." "Keep the early-click publishing defect outside this wave, and leave both mail switches disabled." "You are authorized to implement increments 5 and 6, including SV-10, and conduct the corresponding integration, migration rehearsal, independent reviews and verification." "Bring me one consolidated visual and copy review, the architectural amendments and the release approval when everything is ready." So:
    1. **Search in text (113.4) reads a derived text beside the draft.** A draft's words are kept as a derived copy that no view returns. It is searched only through one function, which runs as the editor, requires membership of the tenant itself and answers with short excerpts. Tenant isolation and access are those of the draft it is derived from. This amends architecture §4.3 and §4.5.
    2. **The friction record is accepted, and is strictly anonymous.** An editor's session may add one to a count by day, kind and reason, both taken from fixed lists. It holds no user, text, name or path. As built it holds no tenant either, since a tenant with one editor would name a person. This amends §4.5, §4.6 and §8.3.
    3. **„Færslur sem vísa hingað“ lists references only:** the entries that refer to this one, not the site's pages that show it.
    4. **A replaced draft is kept for seven days,** which is 113.7's "a few days".
    5. **„Afrita færslu“ copies the draft,** not what is published. A copy is always a new, unpublished draft with nothing of its source's publication state or history.
    6. **Outside it:** the early-click „Birta“ defect, and the switches `publish_mail` and `help_request`, which stay off. Increments 7 to 11 wait for his word.
    7. **The authorization covers building, integrating, rehearsing, reviewing and verifying.** The release to production is his to approve.

    *Addendum, 2026-12-29 (Einar, in chat).* On the result, verbatim: "I approve all six proposed decisions, including the architectural amendments, decision 114, the amended operational procedures and the documented limitations." The six, as they were put to him:
    1. **Each replaced draft is kept as a copy of its own for seven days,** where 113.7 said "one safety copy"; nothing caps their number.
    2. **The editors' new writes** beyond what 113 named: an entry made with its first draft, settling a copy's checks, saving over a conflict, taking a replaced draft back, and the friction count, each as the editor under the membership policies (architecture §4.5, §4.6).
    3. **The friction record names no tenant,** and has a reason of its own for a photo in HEIC.
    4. **A copy asks before it is published and never refuses,** and carries its title over unchanged.
    5. **Letters stored in decomposed form are not found by the search,** for now ([status.md](status.md), open issues).
    6. **The procedures** ([operations.md](operations.md)): a restore also deletes the replaced drafts of entries published since the backup (section 7); putting back drafts that a wrong transform changed, on his word for the exact statement (section 10); the `friction` command, his to run (section 13).

    On a new entry whose first save fails after the editor has left its form, verbatim: "I accept this as a deliberately documented limitation, given the preceding review findings and the engineering rationale behind the current solution. Do not reopen the autosave implementation or initiate another review cycle for this behaviour unless a demonstrably superior approach emerges in the future." On the release: "Once the copy refinements are complete and the relevant checks pass, proceed with the established merge, migration, deployment and production verification procedures." "Keep both mail switches disabled, bring the documentation into alignment with the released product, and close increments 5 and 6 and SV-10." "Do not begin increment 7 until explicitly authorized."

### 113

*Active. Items 1, 2 and 4 to 8 change what earlier decisions and the architecture say only once each is built (item 11); until then the earlier text binds as it stands. Built and in force since 2026-12-29: item 4 (search in text), item 5 („Tölfræði“), item 7 (a replaced draft, as decision 114 has it) and item 8 (passwords). Of item 3's mails, the publish still unconfirmed with its resolution and the request received are built since the same day, each behind a switch (the addendum at the end of this entry); the failed scheduled publication since 118, behind the first of them; and an answer to a shared preview since 118, behind the same. Item 1 (a publication and a withdrawal at a chosen time) is built since 118, behind switches of their own. Item 2's "never silently display published content" has three exceptions, accepted in 119.4. Item 5's "with no new figures" is amended by 122.8 once it is built: a module may name the events its page shows.*

113. **The product evaluation, and the rulings it changes (Einar, 2026-12-29).** Einar evaluated the 103 opportunities in `docs/opportunities.md`, where each disposition is recorded. "Pursue" means that an opportunity belongs in the product. It starts no work: "Do not begin implementation or change architectural decisions without my explicit authorization."

    What this settles:
    1. **Scheduling is reopened (§10.2).** An entry can be published and withdrawn at chosen times, set alone or together. "Ensure that editing a scheduled draft never silently cancels its schedule." What was scheduled is exactly what is published.
    2. **Preview is widened (§7.5).** An unfinished draft can be previewed with its gaps marked; publishing stays as strict as it is. Someone without an account can be given a link to one entry, for seven days at most, which the editor can close. They see "the specific version intentionally shared with them, rather than automatically exposing every subsequent draft edit". "Ensure that expired or revoked previews never silently display published content." The site's token keeps its format and its ten minutes (96).
    3. **Mail.** The CMS mails someone only about the outcome of something they started themselves, when they would otherwise miss it. Approved: a failed scheduled publication or withdrawal, a publish still unconfirmed after an hour and its resolution, a reviewer's answer, and a request received. "This does not authorize a general notification system." Any other mail is a new decision.
    4. **Search** reaches the text of entries, files and actions (102.5, §10.2).
    5. **„Tölfræði“** may change its wording and grouping, with no new figures (103.7).
    6. **PDF documents** may have a field of their own, a page count and a check for a text layer (90). "Keep the existing exclusions regarding PDF viewers, thumbnails and page extraction. The presence of a text layer must not be represented as proof of accessibility."
    7. **A replaced draft** is kept as one safety copy for a few days, a narrow exception to §10.2's rule against history inside a draft.
    8. **Passwords** get a longer minimum for new ones and a check against known leaked ones, which changes 72's "no password rules". Einar approves the change to production's settings separately.
    9. **Presence** is "informational presence only, without locking or real-time collaboration". §10.2 stands on both.
    10. **Three initiatives of their own:** Editorial Intelligence & Assistance; Content Lifecycle & Freshness; and Data Resilience, Portability & Business Continuity. Their opportunities are kept, not rejected, and are planned there. Decision 56 on export stands until the third takes it up.
    11. **The present rules hold until each change is built.** The architecture, its Guarantees included, is amended in the change that makes the new statement true.

    *Addendum, 2026-12-30 (Einar, in chat).* On item 3's mail, after he looked at SendGrid's plan and what was used of it, verbatim: "I also approve the existing arrangement for help requests through SendGrid and iCloud. Let's proceed with both mail features on demo and verify them end to end. Keep client switches off for now." So the words of a request for help are held by the mail service and in the studio's mailbox (architecture §8.3), and `publish_mail` and `help_request` are on for `demo` alone. Any other tenant is his word again. On who receives a request, the same day: "I agree with keeping help requests directed to einsi@." That is 112's address for customer support; `ops@` stays the alerts'.

### 112

*Active.*

112. **The platform's mail addresses (Einar, 2026-12-28).** His words in chat: "I've established four new email addresses under `vefstjorn.is`: `notifications@vefstjorn.is` — customer-facing automated emails; `status@vefstjorn.is` — internal automated emails; `ops@vefstjorn.is` — operational notifications and alerts recipient; `einsi@vefstjorn.is` — human correspondence and customer support." Automated mail is sent through SendGrid; iCloud receives for the domain. It replaces the sender of 43.5, which the mails of 94 also used. Where each is set: [environment.md](environment.md), section 6.

### 111

*Active. Approved ("Approve and build") and released on 2026-12-28, after Einar approved how it looks; the sentences added while building (linked entries and documents that are away, links and formatting that differ) he approved the same day. The design: the canvas page „VI.2 · Saga og virkni, fágun“; how it looks: [design-system.md](design-system.md).*

111. **Stage 7: „Fyrri útgáfur“ and „Virkni“ (Einar, 2026-12-28).** It lifts the exclusion of the history and timeline redesign in 107.11.
    1. **The history lists versions, by what changed.** Each row names the fields that differ from the version before it. An unbroken run of identical publications folds into the version it repeats, never across a withdrawal, another version or a new schema version. Withdrawals have rows of their own. Folding is presentation: every publication stays recorded and can be opened. The first read is bounded; „Sýna eldri“ reaches the first publication.
    2. **A restore starts from a comparison.** The editor sees the version beside what is on the site, and first of all what would be lost from the draft. What is compared is what the restore would save: the version brought to the current schema and validated. The restore is bound to the draft version the comparison showed: if the draft has changed since, it is refused. It publishes nothing. A version that can't be brought to the current schema has no button.
    3. **Nothing is claimed that isn't recorded.** „Á vefnum núna“ needs the site's confirmation. „Síðast staðfest á vefnum“ needs evidence about that very publication, on every site; a release's delivery alone is not enough, and without the evidence there is no such line. „Endurheimt frá“ needs a recorded restoration whose draft was published unedited. A file is said to be gone only when it is; one in the trash, and one that couldn't be shown just now, are said to be that.
    4. **A request that ended before its commit doesn't hide the site's state.** The controls then show the state of the last committed request, by the same rules as any other (§7.4), when the page opens and after a refusal on it, whether or not the history is open.
    5. **„Virkni“ is a diary.** One person's actions of one kind, on one day and within one hour, are one line that opens. A withdrawal always has a line of its own. A committed publication is shown before the site confirms it, with its true state. It gains withdrawals, changes to files' details, manual reordering and restores from the trash. „Sýna eldri“ goes back as far as the records do. A save of an entry that „Bíður þín“ already lists is left out; its other events are shown.
    6. **Litljómi is named for a publication and for a withdrawal,** and for nothing else. This extends 95 and 102.4.
    7. **The history may name three kinds of account:** those that published the entry, those that withdrew it, and the one that last saved its draft. The last is for „{Nafn} vistaði síðast“, and is never given when it is Litljómi's. As before, only someone who edits the tenant now is named, the request names an entry and never an account, and no address is returned. This amends the Guarantee in §4.4 („Who published“).
    8. **Two read functions, no new stored data.** Both run as the editor, under the existing policies and grants, and both require membership of the tenant themselves: being a platform admin gives nothing. Files used only by older versions may still be deleted for good.

### 110

*Active. Released 2026-12-28; both switches on for every tenant since that day, on Einar's approval (the addendum at the end of this entry). How it looks: [design-system.md](design-system.md).*

110. **Stage 6: the editor's publishing (Einar, 2026-12-28).** After two rounds of mockups on the canvas („V · Birting (stig 6)“, then „V.2 · Birting, fágun“), Einar approved the second. Verbatim: "Publishing controls: Direction B.2, including the compact mobile bar and expandable publication sheet." "Recovery: Remove routine „Senda aftur“ from the editor. Retain contextual „Reyna aftur“ only when technically appropriate, distinguishing publication failures from delivery failures." "Automatic release feedback: Direction I." "Thumbnail badges: Variant 2 — pending changes and delivery problems only." "Undo: Direction U2, independently per field until that field changes again or the panel closes, provided the existing concurrency guarantees are preserved." "Ensure all publication indicators, including the mobile header pill, accurately reflect the actual proof state." "Verify that independent per-field undo does not weaken the existing file-version concurrency protection." "Remove the „Alt vantar“ pills from image thumbnails throughout the media library. Retain the existing „Vantar alt-texta“ filter and count, alt-text editing functionality and accessibility safeguards." Earlier, on the first round: "I would prefer not to expose „Senda aftur“ as a routine editor action. The publishing architecture should handle delivery and recovery without requiring editors to republish unchanged content." "Preserve the underlying send-again mechanism for operational recovery." So:
    1. **Two lines, one action.** An entry's publishing controls show „Vefurinn“, what visitors see and whether it is proven, and „Uppkast“, what is saved here. The one action is „Birta“ when the draft differs from what is published, otherwise „Opna á vef“.
    2. **Retries are a state, not an action.** While the system retries a delivery, the editor sees that it does. „Reyna aftur“ appears only when retrying can help: green at the draft after a failure before the publication was recorded (it publishes again), outlined at the site after the system has given up on a delivery (it sends what is published again, with no new version). Where the entry's content kept it out, or unpublished changes wait (then „Birta“ is the action), none is offered.
    3. **Indicators follow the proof.** Every status the editor sees, the phone's header pill included, says what the site is proven to show; the site's state comes first when it is not confirmed.
    4. **Shared changes report in the line** under the field, and a file's card in the library carries a badge only while a change is on its way or something is wrong. The „Alt vantar“ pill on thumbnails goes; the filter, the count and the fields' nudges stay.
    5. **Undo stands beside each changed field** of a file's details, for as long as that field is unchanged since and the panel is open, and only against the version the panel itself produced: a change by anyone else makes it a conflict and nothing is written.
    6. **The switches `send_again` and `asset_undo`** are turned on only when Einar approves the result; until then the outlined „Reyna aftur“ and the undo are not shown.

    *Addendum, 2026-12-28 (Einar, in chat).* On the result, verbatim: "Approve and release". It went live at 05:22 UTC; `asset_undo` was turned on for `demo` at 05:26:15 and for every tenant at 05:27:18, and `send_again` for `demo` alone, since no check on production can bring about the delivery it answers. Then, verbatim: "I authorize activating `send_again` for all tenants based on the existing verification evidence. Do not deliberately induce a production delivery failure or repeat completed testing." `send_again` is on for every tenant since 05:35:04. The evidence: the outlined „Reyna aftur“ appears only after a delivery the system gave up on, which was proven locally through the real worker and in the browser suite; no production delivery failure was induced. After the row for all, every active tenant resolved both switches on.

### 109

*Active. Carried out on 2026-12-27: every activation and the cleanup passed its revised criteria ([history.md](history.md)). The plan it cites is `docs/plans/publishing-architecture.md`, deleted at the close and kept at commit `42111ac2`.*

109. **Decision 107 completed by controlled verification (Einar, 2026-12-27).** After a week in which the clients hardly published, the readiness assessment found 2b's evidence far short (17 releases and about six second looks, against 30 and 30), 3b's dry run never yet asked to delete a file, and 2b's switch read by no code. Einar chose to finish the work the same day. Verbatim: "I approve replacing the remaining calendar-based observation gates with targeted, controlled verification. Accept the reduced real-world observation explicitly and document the revised acceptance criteria rather than treating the original gates as satisfied." "I authorize implementation, reviews, merges, production deployments and activations, provided each stage passes its revised verification criteria before proceeding." "Follow our risk-based testing workflow, retain security reviews and rollback safeguards, and use local environments and demo for controlled verification." "Do not bypass genuine safety requirements merely to finish today. Stop if a material defect or unresolved risk prevents safe progression." "Stage 6 remains out of scope." So:
    1. **The original gates are not met and are not said to be.** In their place each activation has revised criteria (the plan, section 8, "Revised criteria"): a deliberate test of the very behaviour on `demo`, the local suites and rehearsals, and the read-only queries of the plan's section 8 on production where each step names them. What real use would have shown over weeks is accepted as unobserved.
    2. **Sessions write the switch rows** whose revised criteria have passed, `demo` first and then for all, each by the plan's one statement, and record it. A row whose step then fails a criterion is deleted at once, the stage's own rollback. This amends 107.10 for these activations; a switch for `send_again` or `asset_undo` (stage 6) still waits for Einar.
    3. **The cleanup is part of it** ("final cleanup", in his list). The worker's access to the audit log, which 107.7 put to Einar, goes with it as the plan's Cleanup section has it, since the invitation limit counts a record of its own from 2026-12-21: only once no deployed code, the rollback target included, reads those columns.
    4. **What holds back an activation:** a criterion that fails, a defect, or a risk not settled. Then the work stops there and is reported; the stages already active stay as they are.

### 108

108. **The newest request wins (Einar, 2026-12-21).** An unpublish asked just before a publish, and committed after it, withdrew the entry while every reader took the publish for the entry's newest request: the editor could read „Birt á vef“ for an entry that was off the site, and the withdrawal's checks stopped. Einar chose, verbatim: "Adopt “newest request wins” as the architectural rule, applied consistently across publishing, withdrawal and redelivery." Of an entry's requests the newest decides, whichever the worker commits first; an older one that finds a newer committed ends `superseded`. Architecture §6.2.

### 107

*Active. Completed, and the initiative closed on 2026-12-28: every stage is live and every switch is on for every tenant (109, 110). How it works now: [architecture.md](architecture.md) §4.6, §6.2, §7.1, §7.2 and §7.4; the switches and the records' queries: [operations.md](operations.md), section 12. The plan it cites is `docs/plans/publishing-architecture.md`, deleted at the close and kept at commit `42111ac2`. The history and timeline redesign that 107.11 left out became stage 7 (111); with it released, Einar formally concluded the whole initiative on 2026-12-28.*

107. **The publishing architecture (Einar, 2026-12-20).** From an investigation of „Fyrri birtingar“ that found 163 of 520 consecutive publications identical, 52 of them a client's publish straight after a change in the media library, the only way a focal point, caption or credit could reach a site. After a reassessment of publishing and delivery and three rounds on a target architecture, Einar approved it. On the direction, verbatim: "Explicit publishing of entry content." "Automatic propagation of shared website properties, including relevant media-library changes and manual ordering." "Clear separation between content revisions, publication events, releases and delivery confirmation." "Delivery proof based on what actually changed." "Preservation of existing reliability, security, historical integrity and publishing performance." On „Send again“: "I particularly agree with introducing an independent „Send again“ operation rather than changing the existing publication commit." On the revised architecture, verbatim: "Order proof must account for completeness, legitimate subsets, pagination, missing or duplicate markers, and the distinction between document order and visual order. Avoid false confirmations." "Adopt version-based shared-state tracking as proposed." "Approve the activity record and retention model. Every publication remains individually recorded. Decisions about what appears in the editor's history and homepage timeline belong to the subsequent UI initiative." "Approve public-storage retention by expiry, with a one-hour grace period and a two-hour cleanup deadline. Ensure assets referenced by any still-public release are preserved. Validate the new mechanism in dry-run mode before retiring housekeeping." "Approve immediate undo and operator-assisted recovery without introducing per-file value history. Undo must not overwrite another editor's subsequent changes." "Start with a 30-second quiet period, a 120-second maximum batching wait, and at most one automatic release per tenant per minute. Treat these as operational parameters rather than permanent architectural guarantees." "Approve the revised roadmap. Defer release markers and SDK changes until a concrete need arises." "Finalize Icelandic terminology alongside the relevant interface work." On the plan, verbatim: "I have reviewed the full architecture plan and approve all five decisions, including decision 107, the proposed activation gates, Stage 6's inclusion, and the eventual removal of the worker's audit-log access." "Treat the production observation periods as minimum requirements, not deadlines." "Ensure dark functionality is genuinely inaccessible before activation, including at the database-operation level." "Update essential library copy when automatic releases are activated, rather than leaving misleading wording until Stage 6." "Verify rollback compatibility after the new retention mechanism has actually deleted superseded bundles, not merely after the migrations." "Provide a controlled demo-only activation mechanism to verify automatic releases before enabling them for clients." "I hereby authorize autonomous implementation, review, merge and production deployment of Stages 0, 1, 2a, 3a, 4a and 5, subject to the plan's verification requirements and stop rules." "All production behavior activations remain subject to my separate approval." So:
    1. **An entry's content is published explicitly,** and the commit of §6.2 is unchanged: every publish writes a revision.
    2. **Shared website properties propagate by themselves:** the details of a file that the build reads, and manual order. The saved change is the act of publication; a release follows.
    3. **A revision is content, a publication event is a request and its outcome, a release is what was delivered, and a proof is what a site was shown to hold.** „Send again“ is an operation of its own: no revision, no pointer change, no new publication time.
    4. **Proof follows what changed,** whoever or whatever caused the release, and order is proven on the pages a module declares, by an exact sequence. A check that can't be made is never a confirmation.
    5. **State is known, not inferred from time:** shared state carries versions, a release records the versions it read, and unknown counts as pending. This replaces decision 89's reading of the audit log and its 15-second margin when stage 4 is proven; 89's behaviour stands, with a maximum wait added.
    6. **A superseded release, and the media only it used, leaves public storage after an hour's grace and within two hours,** with no further release, for all replaced content. This replaces the housekeeping release and the two-hour bound of decision 51.4 when stage 3c is activated. Media that a still-public release refers to is kept.
    7. **Editors get a narrow activity record of their own tenant.** The audit log stays console-only. At the cleanup the worker stops reading it for moves. (The removal of its access was approved before it was seen that the limit on invitation emails, §4.4, reads the same columns: what becomes of the grant is put to Einar then.) Every publication stays individually recorded.
    8. **Shared state is recovered by an undo that never overwrites a later change, and by the operator from the audit log.** No value history per file.
    9. **Thirty seconds of quiet, 120 seconds at most, one automatic release per tenant per minute:** parameters, changed by an ordinary pull request.
    10. **What waits for an activation is refused by the database until its switch is on,** per tenant or for all. A switch is one statement by the database's owner, on Einar's word; no session writes one on its own judgement, on `demo` either. The observation periods before an activation are minimums.
    11. **The stages, their acceptance, the stop rules and the gates** are in `docs/plans/publishing-architecture.md`. The architecture is amended stage by stage, in the change that makes each statement true; the Guarantees this touches are listed in the plan's section 1 (§4.5, §4.7, §5.6, §6, §7.1, §7.2, §7.4). Stop rule 7 has a session roll back at once when the check after one of these deploys fails, by the documented procedure and only to the release just before; every other rollback waits for Einar. Release markers, SDK changes and the history and timeline redesign are outside it.
