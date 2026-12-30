# Litljómi CMS Hub: architecture

How the platform works, why it is built this way, and what it guarantees.

**What binds here.** A passage marked **Guarantee** is a requirement on the system: an invariant, a security boundary or approved behaviour. It changes only by Einar's decision, recorded in [decisions.md](decisions.md) and amended here in the same change. The rest describes the system and is corrected when it is wrong.

**When the code disagrees.** The code, the migrations, the configuration and the hosted services are the evidence of what the system does. If they break a Guarantee, that is a defect: investigate it, record it as an open issue and report it to Einar. Never edit the Guarantee to match. Column lists, function signatures and versions are in the code; this document doesn't copy them.

**Section numbers are addresses.** Code, tests and migrations cite them (`§7.4`), so a section keeps its number when its text changes, and a retired number isn't reused.

---

## 1. Purpose and scope

### 1.1 What the Hub is, and why it exists

Litljómi is a small web studio run by one person, Einar Zoega. Several client websites need a CMS. The Hub is one **Litljómi-owned CMS platform**, built and maintained once, that gives each client an isolated editing environment in Icelandic. It is an internal platform, not a product sold to others.

The alternatives were weighed on 2026-11-01. Sanity was recommended for the first client, with Keystatic as runner-up, and a shared kit (shared code, separate data per client) was argued for against a central hub, because a schema-driven admin competes with Sanity and Payload and one platform is one shared risk. Einar chose the Hub, for reasons that still stand:

- An improvement reaches every client through one deployment, with no upgrade per client.
- All clients are administered from one Litljómi-controlled platform.
- Ownership: "I don't want Litljómi CMS Hub to be built around a third-party CMS such as Sanity or Payload."
- It is a long-term platform, not a way to finish one site.

The trade-off was accepted knowingly: one platform, one maintainer, shared risk.

### 1.2 Objectives

1. Authentication, editing, media, publishing and delivery are built once.
2. Clients are customised by configuration, never by exceptions in shared code.
3. A simple, polished editor in Icelandic for people who are not technical.
4. Strong isolation between clients, enforced by the database.
5. A client's site stays up, serving its last published content, when the CMS is down.
6. Predictable cost, and infrastructure one person can run.
7. Publishing is never reported as successful before it has been verified.

### 1.3 Scope

The Hub holds editorial content (news, pages, people, events, projects, galleries and similar) for Litljómi's client sites, which are built with Next.js.

**Guarantee.** **Application data is out of scope:** bookings, member portals, form submissions, shops, LABAK's recipe and nutrition system. Such data belongs in an application of the client's own, with its own data model, never in the Hub's document store.

**Guarantee: a site's figures are not stored in the Hub** (decision 100). A tenant whose module names its website in Litljómi's Umami (§3.2) has „Tölfræði“, whose figures the CMS's server reads from Umami each time the page is opened, or a period on it is read, and shows. They are kept in no table, so they are not application data in the Hub, and no shared cache holds them: adding one is Einar's decision, after performance has been measured (decision 100). The page's view may hold what it read in the editor's browser, in memory and for that view alone, while it is open: each period's own figures, read again when chosen after two minutes (a freshness threshold, not an expiry: nothing is re-read or dropped on a timer, so what is on screen stays while the view is open); it is never stored, shared or kept after the view closes or a sign-out in any tab, and each read is authorized afresh (decision 101).

### 1.4 Terms

| Term | Meaning |
|---|---|
| **CMS app** | The one Next.js application at `vefstjorn.is`: editor, console, worker routes, preview endpoint |
| **Tenant** | One client's environment. All its data carries a `tenant_id` |
| **Module** | The compiled-in TypeScript package describing one tenant: content types, editor navigation, site integration |
| **Content type** | A schema, defined in TypeScript, for one kind of document |
| **Field kind** | A reusable field (text, image, rich text…): editor component, validators, projection |
| **Entry** | One document's identity: tenant, type, slug, publication pointer |
| **Draft** | An entry's single mutable working copy |
| **Revision** | An immutable copy of a draft, made only when it is published |
| **Publish request** | An editor's request to publish a specific draft version, to unpublish, or to send again what is published (§6.2; a send again only where its switch is on: every tenant since 2026-12-28) |
| **Worker** | Trusted server code in the CMS app that validates, commits and delivers |
| **Privileged zone** | `apps/cms/src/privileged/`: the only code in the app that holds the Supabase secret key |
| **Release** | One complete, immutable bundle of a tenant's published content, numbered per tenant |
| **Bundle**, **pointer** | `releases/{N}.json`, the file holding a release; `current.json`, the small file naming the current one |
| **Site** | A client's website, deployed on its own, that reads releases through the SDK |
| **Projection** | What a site receives for an entry: references resolved, internal fields removed |
| **Content hash** | A hash of an entry's complete projected record (§7.2) |
| **Entry marker** | A hidden element beside an entry's content on the site, carrying its `id` and content hash: the proof behind live confirmation (§7.4) |
| **Release marker** | `<meta name="cms-release">` in the site's layout. Diagnostic only |
| **Platform admin** | A Litljómi operator. Has the console, never implicit access to content |
| **Editor** | A tenant member who edits and publishes that tenant's content |

---

## 2. The platform

```
                  vefstjorn.is · one Next.js app · one Vercel deployment
┌──────────────────────────────────────────────────────────────────────────┐
│ Editor (one tenant at a time) │ Platform console (platform admins, MFA)   │
├───────────────────────────────┴──────────────────────────────────────────┤
│ Core: schema engine · field registry · forms · editor shell              │
├───────────────────────────────┬──────────────────────────────────────────┤
│ Module registry               │ Privileged zone (secret key)             │
│ modules/<tenant>, compiled in │ worker · preview · permanent deletion    │
└───────────────┬───────────────┴──────────────────┬───────────────────────┘
                │ editor's JWT → api.* under RLS    │ secret key → worker_* and
                ▼                                   ▼ other service_role functions
   Supabase · Postgres: api (exposed) / cms, private (not exposed)
            · Auth · Storage: media-private · media-public · delivery
                                │
            releases/{N}.json + current.json, public media
                                ▼
   Client sites (own repositories, own Vercel projects)
     read pointer + bundle at build/ISR ◄── signed webhook
     render entry markers               ──► worker confirms "live"
```

### 2.1 Who does what

| Component | Responsibility | Privileged credentials? |
|---|---|---|
| Editor | Editing one tenant at a time; lenient validation; publish requests; status | No: the editor's session |
| Platform console | A read-only operational view across tenants; requires MFA | No: the admin's session |
| Core | Schema engine, field registry, forms, editor shell. Never imports a module | No |
| Modules | A tenant's content types, navigation and site integration | No |
| Worker | Strict validation, commit, release build, media publication, webhooks, live confirmation, retries, clean-up | Yes |
| Preview | Mints preview tokens after an editor's own access check, or for the key of a shared link; serves one draft, or a link's frozen copy, to a site against a token; takes the answers of a link's readers (§7.5) | Yes |
| Permanent deletion | Deletes a trashed item for good, for an editor the session names (§4.3 "The trash") | Yes |
| Editors and invitations | Shows a tenant's editors to one another; sends, cancels and accepts invitations, for an editor or invitee the session names (§4.4) | Yes |
| CLI (`tools/cli`) | Provisioning, incident operations, import, type generation, schema checks. Run on an operator's machine, never deployed | Yes, except `import`, which signs in as an editor |
| Postgres | The source of truth; enforces isolation, integrity and privileges | n/a |
| Storage | Private originals, public media, releases | n/a |
| Sites | Render published content; never call the CMS or the Supabase API except for preview | No. A webhook secret and a preview secret |
| Analytics page | „Tölfræði“: reads a tenant's figures from Umami for an editor of that tenant, on request, through its page and its read route (§2.3). The start page reads its 30 days' summary the same way (§2.4). The loader is server-only, outside the privileged zone, and used by nothing else in the editor | No Supabase secret. The Umami API key (§8.2) |

### 2.2 Hosting

- **CMS app:** Vercel (Pro: commercial use, and a cron every minute, §8.4), functions in Dublin (`dub1`), beside the database (decision 85), at `vefstjorn.is`. The `production` branch is the deploy switch.
- **Supabase:** one project, which is production (decision 74), on the Pro plan with Micro compute, in an EU region (`eu-west-1`, Ireland). **The database is backed up daily; the files in Storage are not** (§8.4). **Accepted risk: no separate staging project.** One stays the intended later step.
- **Sites:** each in its own Vercel project and repository. New sites vendor SDK 0.3.0 or later and run functions in Frankfurt (decision 77.5).
- **Umami:** Litljómi's self-hosted web analytics at `e.litljomi.is`, which the sites report to: the Vercel project `litljomi-umami` in Dublin (`dub1`, Fluid compute), beside a Supabase project of its own (Litljómi Analytics), separate from the CMS's. It is run from the Litljómi Analytics workspace, not from this repository ([environment.md](environment.md), section 1). Only „Tölfræði“ reads it, and nothing else in the CMS depends on it (§2.3).

### 2.3 Site analytics: „Tölfræði“

A platform feature that a module opts into (§3.3): a tenant's editors see their site's figures from Litljómi's Umami (decisions 100 and 101). This section is how it works. What it may hold is the Guarantee in §1.3, the manifest's field is in §3.2, and the key's place in §8.2. How it looks is in [design-system.md](design-system.md), "Tölfræði". The account, the key and the variables are in [environment.md](environment.md), sections 1, 8 and 9. Giving a tenant analytics, and rotating the key, are in [operations.md](operations.md), sections 11 and 4.

**Where the figures come from.** The sites report page views and three contact events to Umami (§2.2). The CMS reads them through Umami's API as the Umami user `vefstjorn`, which is view-only and a View-only member of Umami's team „Vefstjórn“. **The CMS can read a website only if the website is in that team.** Umami itself, its database, its upgrades and its own onboarding of sites belong to the Litljómi Analytics workspace. That workspace's dashboard at `analytics.litljomi.is` is a separate, internal application and no part of this feature.

**Who has it.** A tenant whose module names its website (`analytics.umamiWebsiteId`, §3.2). Today that is DLD alone (decision 100.5). The sidebar links „Tölfræði“ only for such a tenant, and only while it is active. The page and its route answer 404 to any other tenant, and to a suspended tenant, a tenant the editor isn't a member of and a tenant that doesn't exist, before Umami is asked anything.

**The parts**, under `apps/cms/src/`:

| Part | Where | What it does |
|---|---|---|
| Page | `app/(editor)/t/[tenant]/analytics/page.tsx` | Resolves the tenant through `api.my_tenants` with the editor's session, and reads the website id from that tenant's module, never from the request. Starts reading the period that `?dagar=` names (7, 30 or 90; anything else is 30) without waiting for it. The frame renders at once, and the view gets the period's figures as a promise, its pages titled (below) |
| Read route | `app/(editor)/t/[tenant]/analytics/data/route.ts`, `GET ?dagar=` | The other periods, for the view. It is authorized like the editor's other read routes (`editor/server/read-route.ts`): 403 for a request another site started, 401 without a verified session, and 404 for the tenant cases above. The tenant is resolved through `api.my_tenants`, and the website id comes from the module. It titles the period's pages as the page does, and answers `private, no-store`, with a `Server-Timing` entry for how long Umami took |
| Loader | `lib/analytics/umami.ts`, server-only | Reads one period from Umami (below), and the start page's summary (§2.4). Only the page, the route and the start page import it |
| Shared | `lib/analytics/range.ts` | The periods, the date window of each, and the shape of the figures. It has no `server-only`, so the browser computes the same windows the server asks for |
| Services | `lib/analytics/sources.ts` | Which service a referring host is (a generic table, the same for every tenant), and the gathering of a service's hosts under it. Only the loader imports it |
| Titles | `editor/server/top-pages.ts` (`withPageTitles`) | Matches a period's page addresses to the tenant's published entries, as the start page's most viewed are matched (§2.4). The page and the route call it, and nothing else |
| View | `editor/analytics/`: `AnalyticsView.tsx`, `lines.ts`, `store.ts`, `fetch-range.ts`, `DailyChart.tsx` | The periods, the figures, the chart, what each row of a list is called, and what the browser holds (below). Only the page imports it. `HomeCard.tsx` beside them is the start page's card (§2.4), a server component that holds nothing |
| Old address | `apps/cms/next.config.ts` | `/t/<tenant>/tolfraedi` redirects (308) to the page before any check, and the page then checks as always. The route's first address wasn't redirected. `analytics` and `tolfraedi` are reserved and can't be content type names (`RESERVED_TYPE_NAMES`, `packages/schema/src/module.ts`) |

**The loader.** A period is one result. The loader sends five GET requests to Umami at once: `stats`, `pageviews` by day, and `metrics` by path (10 rows), by referrer (100 rows, gathered by service and then cut to 10: below) and by event (100, so that the three contact events are never cut off). Umami's instance serves the five together. Each request:
- carries `UMAMI_API_KEY` as its bearer token;
- uses `no-store` and `redirect: 'error'`, and may take 10 s;
- is checked against the expected shape with zod.

If any of the five fails, times out or answers in another shape, the period is an error, and the page says so in the figures' place. If the browser abandons the route's request, the loader asks Umami nothing more. A failure is logged as which request failed and why, never with Umami's answer or the key. Nothing from the browser's request reaches Umami but the period, so no filter and no other website can be asked for. Without `UMAMI_API_URL` or `UMAMI_API_KEY` the page says that the figures aren't connected.

**The lists in plain words** (decision 113.5, which lets 103.7's wording and grouping change, with no new figures).
- **Pages by title.** Once Umami has answered, the page and the route alike match the period's page addresses to the tenant's published entries, by the address the module writes for each from what is published, never a draft (`withPageTitles`; the start page's match, §2.4). It is one read of `api.revision_list` under the editor's session, scoped to the tenant. It asks Umami nothing, and a failure leaves the addresses as they are, so it can't fail the period. A row stays one address with Umami's own figure: two addresses of one entry are two rows of one title, never one row. An address that is no entry's is shown as it is, and `/` as „Forsíða vefsins“.
- **Sources by service.** Umami lists each referring host on its own, and one service has several (its website, its mobile site, a link shortener, an Android app's identifier). `sources.ts` gathers a service's hosts under one plain name. **No figure is made by the gathering** (Einar, 2026-12-29: "Ensure grouping analytics sources does not introduce misleading visitor figures. Approximate wording alone is not sufficient."). Umami v3.5.1's figure for a host is the distinct visitors with an event from that host in the period (`count(distinct session_id)` grouped by `referrer_domain`, `src/queries/sql/pageviews/getPageviewMetrics.ts`), so one visitor who came by two hosts of a service is counted once for each, and the hosts' figures do not add up to the service's visitors. A service with several hosts is therefore shown as its name with no figure, over its hosts, each with the figure Umami gave it; the row stands where its largest host stands. A service with one host carries that host's figure, but only when Umami answered with fewer rows than were asked for, so that no other host of it can be among rows not given. Nothing is added, averaged or estimated, and no sum is shown under any wording.

The windows copy Umami v3.5.1's own "Last 7/30/90 days": today and the 7, 30 or 90 whole days before it, in `Atlantic/Reykjavik` (UTC+0 all year). So the figures equal what Umami's own interface shows. The contact actions are the custom events `form-submit`, `tel-click` and `mailto-click`, which the sites send. Bounces and visit time are left out: v3.5.1 counts custom events in them.

**In the browser** (decision 101). Each open view has one store (`store.ts`), in memory and nowhere else:
- **Each period holds its own figures,** as Umami calculated them, never derived from another period.
- **Two minutes is a freshness threshold, not an expiry** (`FRESH_MS`). A period chosen again within two minutes shows with no request. A period chosen later shows with „Uppfæri…“ while it is read again. Nothing is re-read or dropped on a timer.
- **Order.** At most one request per period is under way, and asking again joins it. An answer fills only its own period, so a late answer never replaces the period in view. If refreshing stale figures fails, they are dropped rather than shown as current. A failure isn't kept: choosing that period again asks again.
- **Forgetting.** The store forgets everything, and stops what is under way, when the editor leaves the view, chooses another tenant (the page keys the view by the tenant's id) or signs out in any tab of the browser (`onSignOut` in `editor/unsaved.ts`; the page then loads again). S36 in [status.md](status.md) is the gap that remains.
- **What is read, and when.** The first period is read on the server, as above. Another period is read only on intent, when the pointer or the focus comes to its tab, or when the editor chooses it. Nothing is read in the background.
- **Changing period.** While a chosen period that isn't held is read, the period in view stays on screen if it has figures, and the chosen tab is marked as pending. After 400 ms (`PENDING_MS`) the view turns to the chosen period with placeholders. A period's figures, tab, dates and address (`replaceState`) change together, so figures never show under another period's tab.

**Isolation** (decision 100.4). Nothing in editing, publishing, preview, the worker or the console uses it (the start page's card, §2.4, is the one other reader), and `lib/analytics/__tests__/boundary.test.ts` holds the imports to that. A slow or failing Umami affects only the page's own panel.

**Load.** Each period read is five requests to Umami, and one read of the Hub's own database for the titles, when the period has pages and the module writes addresses. A visit that only looks makes five. Each view of the start page of a tenant with analytics makes three more (§2.4). Each other period the editor points at, focuses or chooses makes five more, unless its figures are held and under two minutes old. No server cache holds the figures (§1.3), so the load grows with editors' visits across tenants. Einar will reconsider scaling only when actual usage across more tenants justifies it. What was measured is in [history.md](history.md), under Shipped initiatives.

**Tests.** Unit tests only (`npx vitest run --project cms`): the page, the route, the redirect, the view, the chart, the store, the loader against a mocked `fetch`, the windows, the table of services and its gathering, the titles, and the boundary. No integration or browser test covers it. Locally the page can read a mock Umami: `UMAMI_API_URL` may be plain `http` on a loopback address only.

**Umami's version.** The endpoints, their shapes and the windows are Umami v3.5.1's (`compare=prev` on `pageviews` too, for the start page). An upgrade of Umami is checked against the loader: its tests' shapes, and one period's figures compared with Umami's own interface.

### 2.4 The start page and universal search

A tenant's start page, `/t/<tenant>` (decision 102; how it looks: [design-system.md](design-system.md), "The start page"). Every tenant has it; what it shows comes from the tenant's module and its own data. Nothing on it is a client's: the reference tenant is DLD only because it has the most.

**What it reads.** `editor/server/tenant-overview.ts`, with the editor's session, in two rounds. The first runs at once and in parallel: the site and its band (as before), the waiting entries' count and status rows, the first page of the tenant's activity (`api.tenant_activity`, §4.6), up to two drafts never published (one row more tells whether more exist, and „Sýna allar“ reads them), and the trash's reminder. A further page of the activity is read at once only when the first 100 events hold no place to end the page. The second reads only what the first named: the waiting rows shown, one `draft_asset_refs` read for every picture on the page, and the published counts. Nothing else is read: no counts per type, no single pages.
- **The timeline, „Virkni“** (`editor/activity.ts`; decision 111.5), is a diary by Reykjavík day, as far back as the records go: committed **publications**, **withdrawals**, the latest **save** of a draft or of unpublished changes, entries **moved**, **put in the trash** and **taken out**, and changes to **files' details**. One person's actions of one kind, on one day and within one hour of the newest, are one line that opens; a withdrawal always has a line of its own, and a publication before one never shares a line with a publication after it. A publication is shown from its commit with its true state: the newest one of an entry as `publication_status` has it (§7.4), an older one as proven only with a confirmation of its own (§4.6). A save of an entry listed in „Bíður þín“ or as a draft is left out; its other events are shown. The server groups and words the lines. The page shows at most 12, and „Sýna eldri“ reads the next: a page ends only where no group is open, so a later one never changes a line already shown (after 500 events without such a place it is cut there, and only then may a group go on as another line). Nothing is inferred or back-filled: moves, files and the trash are recorded from 2026-12-20, but for entries still in the trash from before.
- **Who did it.** `privileged/editors/people-route.ts` gives the page the tenant's editors' names (`tenantPeople` in `privileged/editors/editors.ts`). **The session is verified and the tenant confirmed as the caller's active tenant first; only then is the secret key used** to read the members and invitations. It returns names only, never an address, and the count of open invitations. An account marked as Litljómi's is named „Litljómi“ for a publication and for a withdrawal, as in the history panel (decisions 95 and 111.6); its other acts name nobody (94.5), and the browser gets the line's words without the account. Names without addresses here are §4.4's second exception (decision 102.4). It is streamed apart, so a slow read never holds the page.
- **Inline publishing** on a waiting row uses the entry page's own `usePreview` and `usePublication`: the same request, the same checks, the same refusal.

**„Á dagskrá“** lists what is set to happen by itself (§6.1), the soonest first, up to fifty, and is gone when nothing is. **What waits besides entries** (decision 117; `editor/server/home-people.ts`), read with the editor's session, each part failing on its own into a line the page shows: the dated notes whose day has come, the types of the module's `review` gone stale, the links that don't work (§8.4), and what others changed since the reader's last visit (`api.changes_since_visit`), read before the page notes the visit (`editor/here.ts`). The newest note of each listed entry is one read more. Names on notes and changes come from the same lookup as the timeline's and stream in where they stand; the lists of a type read the changes too, for their dots, and look names up only where a row has one. „Allt er rétt“ calls `confirmTypeAction` alone, which asks for no publication and revalidates nothing.

**The figures.** Where the module names its website (§2.3), the page starts `loadSummary` before it reads anything else, and its card streams in on its own (`Suspense`). It is three GET requests to Umami at once, under the loader's rules (§2.3): `stats`, `pageviews` by day with `compare=prev` (the 30 days before, in the same answer), and `metrics` by path (10). Each day carries both figures of both periods, so the card's one client part (`editor/analytics/HomeChart.tsx`, on „Tölfræði“'s `LineChart`) switches between visitors and page views with no request. If one fails, the card says so; the rest of the page is untouched. **The most viewed** (`editor/server/top-pages.ts`) match Umami's paths to **published** entries only: for each path that could be an entry's, one read of `revision_list` (published, not in the trash, of the module's types), and the module's own `site.<type>.path` computed from the **published** slug and order, so a draft's new title or slug never changes a match; the title shown is the published revision's. A path that matches nothing is shown as the path.

**Universal search.** `GET /t/<tenant>/search` (`app/(editor)/t/[tenant]/search/route.ts`), authorized like the editor's other read routes before anything is read (403, 401, 404, as §2.3's route), answering `private, no-store`. It answers two questions, one at a time, and anything else with 400:

- **`?q=`,** 2 to 200 characters: the tenant's entries by title and text through `api.search_entries` (§4.6; decision 113.4), eight at most, and whether there are more, with one read of their pictures; and its files by what the library's own search reads (`asset_list.search_text`), newest first, five at most, and whether there are more. Neither has what is in the trash. The two are read at once, and if one fails the answer is 500, since half an answer would say that the other found nothing. Where the line found is exactly a select's stored value, the answer has that choice's label.
- **`?recent=1`:** the five entries this editor was the last to save, latest first. Whose they are comes from the verified session, never from the address. An entry a colleague has saved since is not among them.

**The palette** (`ui/SearchPalette.tsx`) is loaded only when it first opens (Cmd/Ctrl+K, or „Leita“ in the sidebar). With nothing typed it lists the last entries, asked for once as it opens (a failed read leaves them out), and the tenant's places. It narrows the places in the browser with no read, and searches 200 ms after the last key, aborting the request before. No search is kept: each asks afresh. `search` is reserved and can't be a content type's name.

**An open entry's actions are found there too** (`editor/entry-actions.ts`), by their buttons' words and by others an editor may use („fela“, „henda“). The entry's bar registers what each does and whether it can be done now; an introduction edited above its list, and a form with no entry yet, register none. An action starts once the palette has closed. **None of them publishes, withdraws or deletes:** „Birta“ opens „Birting“, and „Taka af vef“ and „Eyða færslu“ open the question their buttons open. „Afrita færslu“ makes an unpublished draft; it stands after „Afrita slóð“, which „afrita“ finds too. Named where no entry is open, or where the entry doesn't have it now, the palette says so. A new action is a line in the registry, its words in `is.ts` and a line where the bar registers.

**What the shell does.** Nothing new on navigation: the sidebar reads nothing, and search reads only when asked.

---

## 3. Core and modules

### 3.1 Packages and dependency rules

| Package | Contains | May depend on |
|---|---|---|
| `packages/schema` | `defineType`, field kinds, the shared type library, validators, projection, type generation | Zod; `@litljomi/rich-text`'s main entry, never `/editor` |
| `packages/rich-text` | The rich-text format, link rule, plain text, projection, React renderer. The Tiptap configuration sits on its own entry, `@litljomi/rich-text/editor` | Zod; MIT Tiptap core packages, imported only by the editor entry; React as peer |
| `packages/sdk` | What a site needs: release reading, webhook handler, markers, preview | Nothing (Next.js as peer) |
| `apps/cms` | Editor, console, worker, preview | `schema`, `rich-text`, the module registry; `sdk` for the contracts both sides read (bundle types, markers, preview tokens) |
| `modules/<tenant>` | One tenant's manifest, types and fixtures | `schema` |

**Guarantee.** Lint and CI enforce these boundaries:

- Core never imports from `modules/`, except through `apps/cms/src/modules/registry.ts`.
- No tenant slug appears in core code (`pnpm check:slugs`).
- The secret-key client is imported only under `apps/cms/src/privileged/`. The routes that may import from there are named one by one.
- Only the CMS app imports the rich-text editor entry, so a site never loads Tiptap.
- A site depends on the SDK, the renderer and its own generated types, never on a module or on core.

### 3.2 The module manifest

A module exports one typed manifest (`packages/schema/src/module.ts`):

| Field | Purpose |
|---|---|
| `tenant` | The slug in `cms.tenants` |
| `locale` | The content's locale, one per tenant. The editor's interface is Icelandic for every tenant |
| `branding` | The tenant's name and an optional `mark`: the tenant's brand mark as SVG markup, shown in place of its initial in the sidebar, the tenant chooser and the account page. `defineModule` accepts one `<svg>` with a `viewBox`, at most 8 KB, with no script, `foreignObject`, embedded image or event attribute; the editor shows it through an `<img>` of a data URI. Logos are Einar's: they live in the module, with no upload |
| `types` | Content types: library types with overrides, and the tenant's own |
| `structure` | Editor navigation: groups, order, singletons, and workspaces: single pages worked on side by side, or lists that belong together, one item in the sidebar and a tab for each (never pages and lists in one). A list may name its `intro`: a single page with one text field that is edited above it (§5.5). It may also name its `views` (`table`, `grid`, `cards`; the first is the default, and without them it is a table), and, for the buttons that make an entry, `create` (the whole phrase, „Nýtt verk“) and `icon` (one of a closed set); `empty` is what the list says while it holds no entry, whole („Engin verk ennþá.“), in place of the editor's own „Engar færslur ennþá.“ `createOnHome: false` leaves the list out of the start page's „Ný færsla“; its own button and the search still make one. `defineModule` refuses these on a single page, and any value it doesn't know (decision 103) |
| `analytics` | Optional: `{ umamiWebsiteId }`, the site's website in Umami, a canonical lowercase UUID (`defineModule` refuses any other). With it the tenant has „Tölfræði“ (`/t/<tenant>/analytics`); the page reads the id from here for the tenant resolved for the request, never from the request (decision 100). The id is public: the site's pages carry it |
| `help` | Optional: `{ notes }`, the module's own notes on the editor's help page (`/t/<tenant>/help`, §10.1): one to eight, each one paragraph in Icelandic about this client's site or its editing, at most 400 characters, under an optional `title`. A note with a `topic` (one of `HELP_TOPICS`) stands beside that task; the others in a part of their own. `defineModule` refuses a topic the module's editors are not shown (`helpTopics`), an option it doesn't know, a note twice, and a note that holds what looks like an email address, a telephone or identity number or a price: this repository is public, and an agreement's terms, prices and people's contact details are never in a note. The check is a guard against a slip; what a note says is for its reader to judge |
| `review` | Optional: the types whose content goes stale, each with the whole months (1 to 60) it may stand before the start page asks whether it is still right (§2.4; decision 117.14). `defineModule` refuses a type that isn't the module's. A type not named is never asked about and has no „Allt er rétt“ |
| `site` | Per type shown on the site: `checks(entry, release, previousRelease)`, the pages where the entry must be present or absent (§7.4); and `path(entry)` for a type with a page of its own, which is also why its entries need a slug. A type shown only on shared pages has no `path`, and its entries need no slug. A manually ordered type may also declare `ordered(release)`: the pages that list it, each with the exact sequence of entry ids it must show, which is how a new order is proven (§7.4). Declaring a page says that its document order is the order a visitor sees; a page where the two differ isn't declared. `defineModule` refuses it on any other type |

Operational settings (editors, site addresses, secrets, status) are in the database, not the manifest.

### 3.3 Where per-client needs go

A client's needs are met by its module's configuration. A need the shared field kinds and types can't express is built as a platform feature, for every tenant and opted into by the module. **Guarantee.** Nothing client-specific is built into core, the worker or the SDK; there is no runtime-loaded code and no tenant-specific table, page or lifecycle hook.

The original design also named two extension points for modules, custom field kinds and document actions. Neither was built, and no client has needed one.

---

## 4. Data model, isolation and access

This section is the security boundary between clients. The database enforces it, whatever code is running.

### 4.1 Governing rules

**Guarantee.** All seven hold:

1. **The database knows tenants, entries, drafts, revisions, references, assets and publishing. It never knows a client's fields.** Field data is JSONB; its structure lives in TypeScript.
2. **Content stores references by ID, never URLs.** Delivery resolves them.
3. **Every tenant-scoped row has `tenant_id NOT NULL`,** and every foreign key between tenant tables is composite with `tenant_id`. A cross-tenant reference is impossible, and the covert channel of foreign-key checks, which bypass RLS, is closed.
4. **Every write by an editor goes through an `api.*` function.** Editors have no other path to the tables.
5. **Integrity that matters is enforced by Postgres,** whichever code writes.
6. **Tenant data stays movable** to a project of its own. Core never joins across tenants, except in the console's read-only views, and every storage path starts with the tenant. Moving editors' identities is out of scope. *(No tenant resolver exists in the code: every client is built from one Supabase address. That part of the original rule was never implemented; see the note at the end of §11.2.)*
7. **Tenant slugs are immutable** once provisioned: they are in public storage paths and site configuration.

### 4.2 Schemas

| Schema | Exposed through the Data API? | Contains |
|---|---|---|
| `api` | Yes, the only one | `SECURITY INVOKER` functions and `security_invoker` views |
| `cms` | **No** | All platform tables |
| `private` | **No** | Trigger functions, internal helpers, the Auth hook |

**Guarantee.**

- **There are no `SECURITY DEFINER` functions.** The rule covers the functions the Hub creates; Supabase's own Vault functions are outside it (decision 32). Adding one needs a decision of its own, a place outside the exposed schema, `search_path = ''` and catalog tests.
- **Every function sets `search_path = ''`** and schema-qualifies every name.
- **Supabase's custom-schema recipe, which grants `ALL` to `anon` and `authenticated`, is never applied to `cms`.** Grants are exactly those of §4.5.
- `public` stays unexposed (decision 44). GraphQL is disabled (decision 1).

### 4.3 Tables

All in `cms`. Columns are in `supabase/migrations/`; this table holds what each is for and what the database guarantees about it.

**Guarantee.**

| Table | Holds | Enforced by the database |
|---|---|---|
| `tenants` | A client: slug, name, status | Status is `active` or `suspended`. The slug never changes |
| `memberships` | Who may edit which tenant | One role, `editor` |
| `platform_admins` | Who may open the console | — |
| `entries` | Identity, slug, publication pointer, trash time, manual order | The slug is unique among a type's live entries in a tenant. **It is immutable once the entry has been published** (decision 81), and `first_published_at` is written once. The published revision belongs to the same entry and tenant. `trashed_by` is set by trigger only. `creation_key`, the random key of the form an entry was made in, is unique for its maker in its tenant, is set on insert only and is in no view: a create that is sent twice makes one entry, while that entry exists, and a key tells nobody else anything. `type` is at most 100 characters, `slug` 200, `order_key` 1,000 decimal places |
| `drafts` | The one working copy | `data` is a JSON object of at most 1 MB; `title` at most 500 characters; `preview_detail`, the list's contextual fact derived from `data` by the writer, at most 300. `version` rises by exactly 1 on every update, and `data` can't change without it. `same_as_published` is set by trigger only |
| `replaced_drafts` | A draft that something else replaced, for seven days (§5.5): its document, versions, when it was last saved, and how it was replaced. No account | Written by trigger in the replacing write's own transaction. Nobody updates one; only the sweep deletes one, once it has expired by the database's own clock; the times are the database's. They go with their entry's permanent deletion, by cascade |
| `copy_checks` | What a copied entry still has to have looked over (§5.5): a place in its document, and a hash of the value that was copied there, never the value. It doesn't say which entry was copied | Written with the copy, at most 200, and deleted as they are settled. Nobody updates one, and no other role than the tenant's editors has anything on them. They go with their entry |
| `revisions` | What was published | **Append-only:** no API role may update or delete. They go only with their entry's permanent deletion. `title` is at most 500 characters |
| `draft_refs`, `revision_refs` | Every reference in a document | Written by trigger from the document; same-tenant targets only. For each image a draft uses, `draft_refs.alt_state` says whether that use has an alt text (`text`), lacks one (`none`) or is marked a decoration (`decorative`), never the text (decision 116) |
| `draft_text` | The searchable text of a draft (§4.6, `search_entries`): one line per value and per block of rich text, so a phrase is found across bold, a link or a line break. Left out: rich text's types, references, item keys, addresses (`href`, `url`), dates, numbers and yes/no | Written by trigger from the document (`private.extract_text`), in the transaction of the save, and after the references' trigger has refused what §4.3 refuses. One row per draft, in its tenant; it goes with its draft, and so with its entry. No API role may delete one |
| `assets` | A file: storage path, metadata, texts, trash time, and the version of its details (§7.1) | `filename` at most 255 characters, `original_path` 400, `default_alt` and `caption` 1,000, `credit` 300. **`filename` is part of the file's path, private and public, and never changes;** `display_name` (at most 200, null for the file's own) is the name editors see and may change, and is part of no path and no bundle (a link to a document made with no text selected starts with it as its words, which are the entry's text from then on). `pages` and `has_text` are a PDF's, set at registration: its page count, and whether text was found in it (null when that isn't known). A thumbnail's path can only be in the file's own folder. **`details_version` rises by exactly 1 whenever the focal point, the alt text, the caption or the credit changes, and by nothing else.** It, `details_shown_version` (§7.1), the time of the change and the pending mark are set by trigger only; the worker can clear the mark and nothing more |
| `publish_requests` | Each request and its outcome, and the time it was set for when a schedule made it (`scheduled_for`) | Editors insert and read; only the worker updates, and inserts nothing but what a waiting schedule asks for (`entry_schedules`). An `error` over 64 KB is cut to its code before it is stored or audited |
| `releases` | Each build, the versions of shared state its snapshot read (`inputs`, §7.1), when all its proofs were opened (`proofs_opened_at`, §7.4), and what is kept of a bundle that expiry deletes (`kept_entries`, §7.2) | Numbers are unique per tenant; **at most one `building` release per tenant** |
| `type_orders` | The version of a type's manual order in a tenant (§7.1) | Raised by exactly 1, by trigger and in the move's own transaction, whenever a published entry outside the trash is moved, and by nothing else. Nobody deletes it |
| `release_changes` | The entries whose delivered record a release added, changed or removed, with the new content hash (§7.1) | Only the worker writes it, while the release is building; nobody updates or deletes it. A removed entry has no hash, every other has one |
| `release_expiries` | A release that retention by expiry named (§7.2): its successor, when, why, the sites not confirmed, the files | One row per release. The worker adds it; nobody changes or deletes it, and no editor can read it. It decides nothing |
| `sites` | A site's addresses and references to its secrets | The secrets themselves are in Vault (§8.2) |
| `site_deliveries` | Each release's delivery to each site | — |
| `site_entry_checks` | The live check of an entry published before its site was connected (§7.4) | Only the worker writes it; nobody deletes it, except with its entry |
| `site_entry_proofs` | Per site and entry, the content the last release that changed the entry gave it, or that it is gone, and whether the site was shown to hold that (§7.4) | Only the worker writes it; nobody deletes it, except with its entry. An entry expected there has a hash, one expected gone has none and has its checks |
| `site_order_proofs` | Per site and manually ordered type, the sequences the module declares for its pages, and whether the site was shown to hold them (§7.4) | Only the worker writes it; nobody deletes it |
| `entry_schedules` | An entry's publication or withdrawal that is still to come: when, who set it and when, and the draft's version a publication is of (§6.1; decision 113.1). **A row means it is waiting, and nothing else:** it goes when its request is made, when an editor cancels it, when the entry reaches the site or leaves it by any other way, and with the entry | One of each an entry, the publication before the withdrawal. The time is a member's to set, to the minute, ahead of now and at most five years; the account and the moment are the database's. Members read and delete their tenant's |
| `purged_items` | The tombstone of a permanently deleted entry or file | Members read their tenant's; only the purge writes; nobody deletes |
| `invitations` | An editor's invitation of an address to their tenant (§4.4) | One open invitation per tenant and address. The address is there exactly as long as the invitation is open. Only `service_role` reads or writes it; nobody deletes |
| `revoked_editors` | Whose editing of a tenant was ended, by account and by address (§4.4) | Written by trigger whenever a membership ends, and by `admin_revoke_editor` with the address. (The trigger can read the address only for the owner, so for `service_role` the function requires it.) It outlives the account. Only `service_role` reads or writes it |
| `audit_log` | Who did what, when (§4.7) | **Append-only.** The actor and the time are set by the database |
| `activity` | What editors may read of their own tenant's operations (§4.7) | **Append-only:** no API role may update or delete. The actor and the time are set by the database. Each kind of row names its subject and nothing else, and `ref` is a small object |
| `feature_switches` | Which behaviour that waits for an activation is switched on, for one tenant or for all (decision 107) | **No API role can write it.** One row per feature for all tenants and one per feature and tenant, of a known feature only. No row means off |
| `editor_mails` | Each mail the CMS was asked to send an editor about something they started (§4.4, decision 113.3): the tenant, the account, the kind, the id of what it is about, how the sending went and when. **No address, subject or text** | One row per kind, subject and account, so a mail is given out once. The kind and the state are each one of a known few, and at most three attempts. Only `service_role` reads or writes it, through its functions; it can't set the time the limits count, and nobody deletes |
| `entry_notes` | A note on an entry or on one of its fields, by its key: at most 1,000 characters, its author, when it was written and, for a review reminder, a day (decision 117). Never part of a document: in no draft, publication, release, preview or search | The author and the time are the database's. Its text and day are changed by the author alone; anyone who edits the tenant may remove one. At most 100 an entry, by `add_entry_note` |
| `type_confirmations` | „Allt er rétt“: who last confirmed that a type's content is right, and when | One row a type: the latest, never a history. The account and the time are the database's |
| `editor_visits` | For each editor of a tenant, since when their present visit counts what is new to them, and the last sign of them in it | Read and written by that editor alone |
| `editor_seen` | The draft versions an editor has had open in that visit | The same. Emptied when the next visit begins |
| `entry_presence` | Who has an entry open now | A row counts for 90 seconds, and the sweep deletes it after five minutes. The database never stores one for an account whose session is marked as Litljómi's |
| `presence_windows` | Which entries an editor has asked about in their present window of ten minutes, for the limit of 10 on whom `open_entry` answers for (§4.6). **No history** (decision 117.17) | One row an editor, at most 10 ids, written over when the next window begins. The sweep deletes it once its ten minutes are over, whether or not the editor comes back. `open_entry` reads the caller's own, to count; nothing shows it |
| `link_checks` | Each address that a tenant's latest delivered release links to, once: the entries it is in, what is known of it (`unchecked`, `works`, `failing`, `broken`, `uncertain`), the last HTTP status, and since when (§8.4). **Results only:** nothing else of an answer, and nobody's name | Members read their tenant's; only the worker writes. A row goes when its address leaves the site, or when the switch `link_check` is taken back. `entry_ids` has no foreign key: the page leaves out an entry its reader can't see |
| `link_reads` | Which release those addresses were last read from, by its number | One row a tenant, the worker's alone. The number only rises, so an older release never overwrites a newer one |
| `shared_previews` | „Deila forskoðun“ (§7.5): a link to one frozen copy of an entry's draft, for somebody without an account: the question, the SHA-256 of its key, the copy with its version and its number, who made it and when it ends (seven days). **Nothing records that one was opened** (decision 117.3) | One open link an entry. The maker, the copy and the times are the database's: no role can write them, and a trigger takes the copy from the draft. It is open exactly as long as it has its copy: closing it deletes the copy, and nothing opens it again. The trash and the end of the maker's membership close it in the same transaction, and the sweep does when its days are over. Closed without an answer, the row goes |
| `shared_preview_answers` | What the readers of such a link answered: a name **as it was typed**, „Í lagi“ or „Þarf að breyta“, a comment, and which copy and draft version it was about | A name of at most 80 characters and a comment of at most 2,000, needed with „Þarf að breyta“. At most 20 a link, by `worker_answer_shared_preview`. Nobody changes one; anyone who edits the tenant may remove one. It goes with its entry |
| `friction_counts` | The friction record: how often editors were refused, by reason (§4.6). **Strictly anonymous: a day, a kind, a reason and a count.** Nothing of any user, tenant, entry, file, path, address, search, message or text, and no time finer than the day (Einar, 2026-12-29); a reason says only which kind of refusal it was, such as a photo in HEIC | Every kind and reason is one of a fixed list of pairs, so nothing free-form can be stored, whoever writes. One row per day, kind and reason. Nobody deletes |

**Tenant tables** (rule 3 and the catalog tests): `memberships`, `entries`, `drafts`, `revisions`, `draft_refs`, `revision_refs`, `assets`, `publish_requests`, `releases`, `sites`, `site_deliveries`, `site_entry_checks`, `purged_items`, `invitations`, `invitation_sends`, `revoked_editors`, `type_orders`, `release_changes`, `activity`, `site_entry_proofs`, `site_order_proofs`, `release_expiries`, `editor_mails`, `draft_text`, `replaced_drafts`, `copy_checks`, `entry_notes`, `type_confirmations`, `editor_visits`, `editor_seen`, `entry_presence`, `presence_windows`, `entry_schedules`, `link_checks`, `link_reads`, `shared_previews`, `shared_preview_answers`. Not tenant tables: `tenants`, `platform_admins`, and `audit_log` and `feature_switches`, whose `tenant_id` may be null and which have their own policies; nor `friction_counts`, which has no `tenant_id` and names no tenant.

**References inside JSON.** **Guarantee.** Every reference in a document, at any depth, has the shape `{ "_ref": "<uuid>", "_kind": "entry" | "asset", … }` plus properties of the use, such as `alt`. A trigger walks the document and records each one with its location; tests check that the walk finds exactly what the recursive path `strict $.**._ref` finds. A write fails when a `_ref` is not a canonical lowercase UUID (the schema and rich-text validators require the same form), or when the target is missing or in another tenant. Data is refused, before the walk and in linear time, when it is nested deeper than 128 levels, holds an object key that doesn't match `^[A-Za-z0-9_-]{1,64}$`, or holds more than 1,000 references. That bounds the worst case at about 10 MB of temporary space per statement (decisions 27–29).

**Status is derived, never stored on the entry.**

| Condition | Status |
|---|---|
| `archived_at` is set | in the trash |
| `published_rev_id` is null | draft |
| The draft is at the published version, or holds the published content again (`same_as_published`) | published |
| Otherwise | published, with unpublished changes |

`same_as_published` compares the schema version and the data, leaving out keys that hold null, `""`, `[]` or `{}` at any depth. So an edit that is undone, or a field opened and left empty, isn't a change.

**The trash** (Einar, 2026-12-03). „Eyða“ moves an entry or a file into the trash, where it stays for 30 days (`private.trash_window()`). An editor restores it or deletes it for good; after 30 days the sweep deletes it. (The column kept its earlier name, `archived_at`.)

**Guarantee.**

- Trashing a published entry withdraws it exactly as „Taka af vef“ does. **A restore never publishes,** and **a publish never commits while the entry is in the trash:** one asked from a panel that hadn't seen the trash ends `superseded` (`trashed`), as a send again does (migration `20261221102000_publish_trashed`).
- **A file in use can't be trashed.** It is in use when the current draft of an entry outside the trash refers to it, or the current published revision of any entry does. Older revisions don't count: history only grows, so counting it would keep every file ever published for good.
- Permanent deletion is refused for the same use, while a request for the entry is pending or validating, and **while a public copy may remain:** for a file, while it has a public path or a release not yet cleaned lists it; for an entry ever published, until its withdrawal is in a release and every earlier release of the tenant is cleaned.
- Deletion takes what the item owns with it (draft with its searchable text, replaced drafts, revisions, references, requests, checks, what a copy still has to have looked over, its notes, who has it open and who has seen it, its rows in the activity record and in the releases' changes) and leaves a tombstone. A draft that still names a deleted item saves, with that reference skipped and shown as missing; a publish refuses it. A reference to any other missing id, or to another tenant's row, still fails the write.

**What is stored about people serves the editors' own use of the editor, and nothing else** (decision 117.3). **Guarantee.** No view, function, command, report, count or export shows of a person when they were here, what they opened or how much they did, to a colleague, a client or Litljómi. Four things keep it so. Presence has no view: its one reader, `open_entry`, answers for the entry its caller has open, with accounts and never a time, and for at most 10 different entries in a window of ten minutes. Visits and what they saw are readable by that editor alone, and `changes_since_visit` answers for its caller. Notes and confirmations are given by the day, never the time of day. And `service_role` reads none of it: it may delete a presence, and a window that is over, by its age, and has nothing on the other four tables. A new reader of any of it is a new decision of Einar's. **What the limit doesn't close:** an editor who asks about one entry learns who is in it, so a script run by a member could follow 10 entries of its choosing, which on a site of 10 or fewer is all of them. The visit and what hangs on it go with the membership. The list that counts the 10 is no history either: it is gone within minutes of its window (`presence_windows`).

**Query columns.** `title` and `sort_at` are copied out of the document by the type's `preview.title` and `orderBy`, on drafts by the save and on revisions by the worker. A title past the limit is cut, so a long heading is never refused. Everything else is filtered inside the JSON, within a tenant and type. A type's manual order is `entries.order_key` (§5.1), which belongs to the entry and isn't versioned.

### 4.4 Authentication

Supabase Auth, with one pool of users for editors and platform admins.

**Guarantee.**

- **Sign-in is by email and password** (decision 72). Magic links and emailed codes sign nobody in. Accounts are by invitation only; self sign-up is off.
- **The only emails that sign anyone in** are the invitation, the password reset and the email change. Each link opens the confirm page, which verifies it only when the visitor presses the button (a POST), so a scanner that opens links uses nothing up. An invitation or a reset then goes straight to choosing a password.
- **The Auth hook allows only what the CMS uses.** `private.sign_in_access_token` issues a token for `password`, `otp` (what Auth calls every emailed link), a TOTP step-up and a refresh. A refresh or step-up also requires every method in the session to be one of those. Everything else is refused, failing closed: sign-up, anonymous, phone, OAuth, SSO, web3, a PKCE exchange. The hook is checked on the hosted project after any change to Auth's settings (decision 20).
- **The templates for a magic link and for sign-up confirmation carry no link, no token hash and no code,** because no hook can tell a magic link from an invitation. Auth still makes a code for such a request and accepts it, and every link is built from one, so **codes are 10 digits,** the longest Auth allows. Links and codes live 24 hours (Einar, 2026-11-17).
- **Password sign-in, the reset request and session refresh count against the visitor's own address.** They run in the browser, straight to Auth with the publishable key (decision 72.4), so one visitor can't use up the limit for everyone, and the password never passes through the CMS server. The CMS server never refreshes a session.
- **An email change needs confirmation from both the old and the new address.** The editor doesn't offer one.
- **A password change needs a recent sign-in:** `secure_password_change` is on (decision 21), so from a session more than 24 hours old Auth refuses one without a code emailed to the account, and it wants `aal2` where the account has an authenticator.
- **A link never swaps accounts silently.** A visitor who is already signed in is told so and keeps that session until they choose to replace it. No email address goes in a URL. (One narrow gap is open, S31: a session whose access has just expired is replaced without the question.)
- **The console requires `aal2`:** platform admins enrol TOTP.
- **A failed sign-in gives the same answer whether or not the account exists.**
- **An expired session loses no work.** Drafts autosave, and a save that fails keeps the local copy until the editor has signed in again. The copy is kept per user, and signing out clears it.

**Accepted limits** (decisions 38, 62, 72, 72.4 and 113.8): no CAPTCHA; no password rule beyond a minimum of 10 characters and Auth's check against known leaked passwords, both for a password as it is set, so one chosen before them still signs in; guesses spread over many addresses aren't limited; TOTP guesses have only Auth's rate limit; and Auth's own public `/otp` endpoint reveals whether an address has an account, though the CMS's forms don't. From one address, Auth allows about 150 password attempts per 5 minutes, shared with session refresh, and about 8,700 code attempts a day.

**Changing a password when signed in.** The account page asks for the current password and proves it by signing in with it from the browser, then sets the new one, after the TOTP code where the account has one. That check belongs to the form, not to the server: Auth itself accepts a change from any session under 24 hours old (`aal2` where there is an authenticator). `update_password_require_current_password` stays off because it would break „Gleymt lykilorð?“, whose session Auth reports as `otp`. Changing a password ends the account's other sessions. For someone who has forgotten the current password, the same form asks for the sign-in page's reset email, to the account's own address and from the browser; it ends no session, and the link then goes the ordinary way, the TOTP code included.

**The account's name.** Auth's `user_metadata.full_name`: written by the editor when accepting an invitation (with the password, in one call to Auth) and on the account page, both from the browser with the account's own session, and by Einar with `provision editor-name`. The set-password step records whether the link was an invitation, so a reset never asks for it; that mark decides nothing else. Every reader and writer normalises it by one rule (`packages/schema/src/account-name.ts`). It is presentation only: the account can write its own metadata, so nothing reads the name for access, and it carries no role, membership or tenant. **Guarantee.** It is seen by the account itself and by the editors of its tenants, and to them with the account's address beside it, since anyone may call themselves anything (decision 94). The exceptions are an entry's publication history, which shows the name alone (decision 95), the tenant's start page, whose timeline and „Ritstjórar“ show names alone (decision 102), and a note, a last change and who has an entry open, on the start page, in the lists and in an entry (decision 117.15; below).

**Who published, who withdrew, and who last saved the draft,** in an entry's history (decisions 95 and 111). Read when the panel opens and with each page of it, from the accounts as they are now; nothing is stored with a revision. For a publication or a withdrawal an account marked as Litljómi's reads „Litljómi“, whether or not it has a name; any other editor reads by name, or „Annar ritstjóri“ without one. That is of those who edit the tenant now: an account that no longer does, Litljómi's too, or that is deleted reads „Annar ritstjóri“. The draft's last saver is for the line „{Nafn} vistaði síðast“ where a restore would replace unpublished changes; the line isn't shown when nobody may be named. **Guarantee.** The request names an entry and a place in its history, never an account, and the answer holds only accounts that this history names, as the editor's own session reads it, and that edit the tenant now. It never holds an account's address, Litljómi's account that neither published nor withdrew the entry, or the name of one that did; of a draft last saved by Litljómi's account it says no more than of one whose saver can't be named. It is never stored or shared (`private, no-store`).

**Names on notes, on a last change, and of who has an entry open** (decision 117.1). Read as the start page reads them (§2.4): names alone, for the pages of a type and an entry too. An editor is named on a note they wrote, on a confirmation they gave, on an entry they were the last to save, and while they have an entry open. Litljómi's account is named, as „Litljómi“, on its notes, its confirmations and an entry it was the last to save. **Guarantee.** Litljómi is never said to have an entry open: the database stores no such row for a session that carries the mark, and the page leaves out an account that is marked, for a session from before the mark. (Marked while it has an entry open, it can still be named on a page read before the mark, until its session renews, within the hour.) When the names can't be read, nobody is said to be there or to have saved last, and a note has its day alone. An account that no longer edits the tenant, or that has no name, reads „Annar ritstjóri“.

**Inviting an editor** (decision 94). **Guarantee.**

- **Every editor may invite others to their own tenant,** and only there. Whoever accepts becomes an `editor` like any other: there is still one role. Ending a membership is Einar's alone.
- **An invitation gives no access.** The membership is made when the invited person accepts it, signed in to an account whose address Auth has verified and which is the invited one. They accept one named tenant at a time: an invitation to one never gives access to another. Everything is checked again at that moment: the invitation is open and not expired, the tenant is active, and the inviter still edits it.
- **An editor whose membership was ended is not reached by an invitation,** by account or by the address they had then or have now. Cancelling and inviting again, a changed address or a deleted account don't get around it. Only an operator's `provision editor` gives them access again. Every revocation is recorded by both: `admin_revoke_editor` requires the address, the owner's SQL reads it, and the older `admin_remove_membership`, which isn't given it, refuses. **Accepted limitation** (decision 94): an editor whose access ended before the migration `20261215120000_editor_invitations` and whose account was deleted before it is recorded by account alone, so an editor could invite that person's address.
- **At most 10 invitation emails per tenant in any 24 hours,** resends and cancelled invitations included, counted in the database from a record of its own (`invitation_sends`, written by triggers beside the audit events; migration `20261221103000_invitation_sends`), not from the audit log. An invitation is valid for 7 days from its last email; Auth's own link in it for 24 hours.
- **The inviter isn't told whether an address has an account.** They see only that an invitation was sent, and the new editor's name once that person has accepted. (The two kinds of address are mailed by two services, so while one of them fails the answer can differ. It is no more than Auth's own `/otp` says, below.)
- **Cancelling ends the invitation and never a membership.** A cancelled invitation's link still opens an account with no tenant while Auth's link lives.

**Mail to an editor about what they started** (decision 113.3; migration `20261229120000_editor_mail`). The CMS mails someone only about the outcome of something they started themselves, when they would otherwise miss it. Four such mails are built, behind two switches that are off (§4.6): that a publish is still unconfirmed an hour after its commit, and once more when the site confirms it (§7.4); that a withdrawal they set a time for did not go through, or is still unconfirmed an hour after its commit (§7.4); that somebody answered a preview they shared (§7.5); and that a request for help was received, with the request itself, which goes to Litljómi. Any other mail is a new decision; there is no setting for them and no summary. All of them go through one function of the privileged zone (`privileged/mail/editor-mail.ts`), and these hold for each:

- **The database names the recipient,** from the row the mail is about: the account that asked for the publish, that set the withdrawal's time, that made the shared link, or that sent the request. No caller passes an address. The address is read from Auth at sending, by that account's id, and a mail goes only to an address Auth has confirmed.
- **It goes only if that account is a member of that tenant and the tenant is active at that moment,** and the switch is on: the database checks all three when it gives the mail out.
- **Once.** The mail is recorded before it is sent (`editor_mails`, §4.3) and given out one time. A sending that definitely failed is tried again by the sweep, three times in all (ten and then twenty minutes apart), and then the platform admin is alerted, with ids and a code. A request for help itself is tried once: its words aren't kept, so nothing could send it again, and its failure is alerted at once. A mail whose outcome isn't known (the process ended in between) is never sent again.
- **A mail that fails never fails what it reports:** not the sweep, and not a publish.
- **The record holds no address, no subject line and no text,** and nothing logs one. Litljómi's own accounts are editors like any other here: the mark above decides nothing for mail.

**A request for help** („Hjálp“, where the switch `help_request` is on). The editor's words, plain text of at most 2,000 characters, go to Litljómi's help address as one mail with the editor's own address as Reply-To, so it is answered from a mail program; the editor gets one short receipt. With it goes its context. **The browser sends the page's path and the window's size, and its user agent is the request's header:** they help whoever answers, and nothing is decided by them. The server resolves the tenant and the sender from the session itself. It keeps the path only when it is a page of that tenant's, also once it is resolved as an address (an encoded `..` is refused), and looks up the entry it names with the editor's own session, by type and id, never its title or content. **The words are in the mail and stored nowhere in the Hub;** when the mail fails the form says so and keeps them. At most 5 requests per account in an hour and 20 per tenant in 24 hours, counted in the database from `editor_mails`. The 20 always hold; an account that asks in several tenants at the same instant can pass its 5 by one for each further tenant it is an editor of. Its state in the CMS and a mail when it is done are deferred (decision 113).

**A known weakness.** Emailed links and the console's TOTP code are verified by a server action, so Auth's limits on those attempts count the CMS server's addresses and not the visitor's (S34 in [status.md](status.md)). An outsider can use up the links' limit; only a signed-in platform admin reaches the TOTP code.

Mail goes through Litljómi's own SMTP, in Icelandic and Litljómi's branding. The hosted settings are in [environment.md](environment.md), with how to verify them.

### 4.5 Authorization: who checks what

| Layer | Responsibility | Security boundary? |
|---|---|---|
| CMS app, editor routes | Session, tenant from the address, interface permissions, lenient validation; and, as advice only, what a saved draft still lacks (§5.5) and what to ask before a publish is requested (§6.1) | No: convenience |
| `api.*` functions | Perform the operation, derive the tenant from the data, check expected versions | Yes, with RLS |
| RLS | Every row read or written belongs to a tenant the user is a member of, with these exceptions: the `feature_switches` rows for all tenants, which are only read; `friction_counts`, for which any membership will do; a user's own `platform_admins` row, which is only read; and the console's reads, below | **Yes** |
| Grants | Which tables and columns a role may touch at all | **Yes** |
| Constraints and triggers | Integrity and length limits, whoever writes | **Yes** |
| Privileged zone | Strict validation, authorization re-checked at commit, all privileged writes | Yes: trusted code |

**Guarantee: the access rules.**

- Every `cms` table has RLS. Access to a tenant's row requires a membership, **read from the table on every request** and never cached in a token, so revoking an editor takes effect at once. A user reads only their own memberships; who else edits their tenant is shown by the privileged zone alone (§4.4).
- **A function never trusts a tenant parameter** where an ID in the data determines the tenant.
- **Platform admins have no implicit access to content.** To work on a tenant they hold an explicit, audited membership in it.
- Editor routes never use the secret key themselves. What an editor may do only through it is done by a named entry in the privileged zone, which verifies the session and the editor's right first: minting a preview token, permanent deletion, a tenant's editors and invitations, the names of an entry's publishers and of the tenant's people, and a request for help (§4.4).
- Editors read their own tenants' operational data: requests, releases, deliveries, and the non-secret columns of `sites`.
- **A document's `data` is read one row at a time** (decision 65). No view in `api` carries it, so the Data API can neither return it in bulk nor filter across it. An editor reads one entry's, revision's or replaced draft's data by id, under RLS. **Beside the title and the list's fact, one thing derived from it is searched across rows** (decision 113.4): the text of each draft, in `cms.draft_text`. It is in no view and is searched only through `api.search_entries`, which runs as its caller under RLS, asks for the caller's own membership first and answers nothing without it, and returns at most 20 entries, each with at most one short line around the match. **And one derived state is listed across rows** (decision 116.3): for each image a draft uses, whether that use has an alt text, lacks one or is marked a decoration (`cms.draft_refs.alt_state`, listed by `api.image_use_list` under the drafts' own membership policies). It holds no text. **An empty alt text is unanswered** unless the use is marked decorative.
- **`authenticated` runs with a 3 s statement timeout, `service_role` with 10 s.** The 3 s bounds a slow filter an editor can still send over one document (accepted, decision 67).

**Console reads.** **Guarantee.** Read-only policies across all tenants exist on `tenants`, `publish_requests`, `releases`, `sites` (non-secret columns), `site_deliveries` and `audit_log` only. They require a `platform_admins` row **and** `aal2`. No content table has a platform-admin clause.

**Grants for `authenticated` on `cms`.** **Guarantee.** Exactly these, per column where columns are named, so an editor can never set what the worker owns. Catalog tests assert them.

| Table | Grant |
|---|---|
| `entries` | `SELECT`; `INSERT (tenant_id, type, slug, singleton, created_by, creation_key)`; `UPDATE (slug, archived_at, order_key)` |
| `drafts` | `SELECT`; `INSERT (entry_id, tenant_id, schema_version, data, title, sort_at, updated_by, preview_detail)`; `UPDATE (data, schema_version, title, sort_at, updated_at, updated_by, preview_detail)` (`preview_detail` by decision 92) |
| `replaced_drafts` | `SELECT`, own tenants; `INSERT (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at)`, under the membership policies: the trigger that copies a replaced draft runs as the editor who saves (§5.5) |
| `copy_checks` | `SELECT`, `INSERT`, `DELETE`, under the membership policies: what a copied entry still has to have looked over (§4.3) |
| `entry_notes` | `SELECT`, `DELETE`, own tenants; `INSERT (tenant_id, entry_id, field, text, remind_on)`; `UPDATE (text, remind_on, written_at)`, own notes |
| `type_confirmations` | `SELECT`; `INSERT (tenant_id, type)`; `UPDATE (confirmed_by, confirmed_at)`, own tenants, and only in their own name |
| `editor_visits` | `SELECT`; `INSERT (tenant_id)`; `UPDATE (since, last_at)`, own rows of own tenants |
| `editor_seen` | `SELECT`, `DELETE`; `INSERT (tenant_id, entry_id, draft_version)`; `UPDATE (draft_version)`, own rows of own tenants |
| `entry_presence` | `SELECT`, own tenants, which only `open_entry` asks (§4.3); `INSERT (tenant_id, entry_id)`, `UPDATE (seen_at)` and `DELETE`, own rows |
| `presence_windows` | `SELECT`; `INSERT (tenant_id, asked)`; `UPDATE (began_at, asked)`, own rows of own tenants |
| `draft_refs` | `SELECT`, `INSERT`, `DELETE`, under the drafts' policies: the reference trigger runs as the editor |
| `draft_text` | `SELECT`, `INSERT`, `UPDATE`, under the drafts' policies: the text trigger runs as the editor |
| `revisions`, `revision_refs` | `SELECT` |
| `assets` | `SELECT`; `INSERT (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, default_alt, display_name, pages, has_text, created_by)`; `UPDATE (focal_x, focal_y, default_alt, archived_at, caption, credit, thumb_path, display_name)` |
| `publish_requests` | `SELECT`; `INSERT (tenant_id, entry_id, action, draft_version, requested_by)` |
| `entry_schedules` | `SELECT`, `DELETE`; `INSERT (tenant_id, entry_id, action, due_at, draft_version)`; `UPDATE (due_at, draft_version, set_by, set_at)`, own tenants, in their own name |
| `memberships`, `platform_admins` | `SELECT`, own rows |
| `tenants` | `SELECT`, own tenants; `UPDATE (name)` as a **lock-only** grant: its policy refuses every update, and the grant only lets a function lock the row while it reads the tenant's status |
| `releases`, `site_deliveries`, `site_entry_checks`, `purged_items`, `release_changes`, `site_entry_proofs`, `site_order_proofs` | `SELECT`, own tenants |
| `type_orders` | `SELECT`; `INSERT`; `UPDATE (version, changed_at, pending_since)`, under the membership policies: the trigger that raises a type's order version runs as the editor who moves the entry (§7.1) |
| `activity` | `SELECT`, own tenants; `INSERT (tenant_id, actor_id, kind, entry_id, asset_id, entry_type, ref)`, through its triggers and `restore_draft` (§4.7), and only a row whose actor is the signed-in user |
| `feature_switches` | `SELECT`: the rows for all tenants and those of their own tenants |
| `friction_counts` | `SELECT`; `INSERT (day, kind, reason, count)`; `UPDATE (count)`, for a user with a membership, whichever it is: what `record_friction`'s upsert needs (§4.6). No view reads it |
| `sites` | `SELECT (id, tenant_id, base_url, preview_url, active)`. Secret references are never readable |
| `audit_log` | `INSERT`, through the audit triggers (§4.7); `SELECT` for platform admins at `aal2` |
| `link_checks` | `SELECT`, own tenants |
| `shared_previews` | `SELECT (id, tenant_id, entry_id, question, copy, draft_version, ends_at, closed_at)`; `INSERT (tenant_id, entry_id, question, key_hash)`; `UPDATE (copy, closed_at)`; `DELETE`, own tenants. **The hash of a key, the frozen copy and who made the link are never readable** |
| `shared_preview_answers` | `SELECT`, `DELETE`, own tenants. An editor can't write one |
| `invitations`, `invitation_sends`, `revoked_editors`, `editor_mails`, `link_reads`, and everything else | none |

**The other roles.** **Guarantee.**

- `anon` has nothing on `cms`.
- `service_role` has what the worker and the CLI need, and **never `UPDATE` or `DELETE` on `revisions`, `audit_log`, `activity` or `release_changes`**. Of the release record (§7.1) it may insert into `release_changes`, set a release's `inputs` and `proofs_opened_at`, and clear the pending marks (`assets.details_pending_since`, `type_orders.pending_since`); it can't set a version. Of the proofs (§7.4) it may insert rows and update all but the site, the entry or type, and the tenant. Into `activity` it may only insert, and it reads none of it. Of `invitation_sends` it may read, and insert a tenant and an invitation but never a time. Of `editor_mails` it may read, insert whom a mail is to, its kind and what it is about, and update how its sending went, but never the time the limits count. Of `friction_counts` it may only read. **It writes nothing to `feature_switches`, which it reads: a switch is the database owner's statement.** Of `audit_log` it reads nothing, since the cleanup (decisions 107.7 and 109.3; migration `20261227120000_audit_log_grant`): the selection finds a move by its order version (§5.1), and the limit on invitation emails counts `invitation_sends` (§4.4). (From decision 89 until the cleanup it read `tenant_id`, `action`, `target_id` and `at`, for the moves.) It may delete only from `entries` and `assets` (permanent deletion), `draft_refs` (the reference trigger during the CLI's draft migration), `memberships` and `platform_admins` (the CLI), `revoked_editors` (an operator giving access again), and `replaced_drafts` (expired copies), whose `data` it cannot read: of that table it reads the id and the expiry only, and inserts what an editor may (the CLI's draft migration fires the same trigger), and `entry_presence` and `presence_windows`, of which it reads `seen_at` and `began_at` alone. From `entry_schedules` it may read and delete, and never write one. **It can't ask for a publication or a withdrawal of its own:** of `publish_requests` it may insert the tenant, the entry, the action, the draft's version, the requester and `scheduled_for`, and a trigger refuses any such row that doesn't match, in all six, a waiting schedule whose time has come (`20270102100000_timed_withdrawal`, `20270103100000_timed_publication`). `link_checks` and `link_reads` it reads and deletes; it makes a row with its tenant, its address and its entries, or its tenant and its release, and never changes the tenant or the address of one. `shared_previews` it reads, closes and deletes, and can neither make one nor change what one shows; into `shared_preview_answers` it inserts, never with a time, and it reads them, but never changes or deletes one. On `entry_notes`, `type_confirmations`, `editor_visits` and `editor_seen` it has nothing. It may read, insert and update `draft_text`, for the text trigger during the CLI's draft migration. It has no `DELETE` on `revisions`, `revision_refs`, `drafts`, `draft_text`, `publish_requests`, `releases`, `sites`, `site_deliveries`, `site_entry_checks`, `purged_items`, `invitations`, `type_orders`, `release_changes`, `site_entry_proofs`, `site_order_proofs`, `activity`, `feature_switches`, `editor_mails`, `friction_counts` or `audit_log`; what goes with a deleted entry goes by cascade, as the table's owner. It can't change a tenant's id or slug (decision 33).
- `EXECUTE` is revoked from `PUBLIC` by default privileges and granted per function. `worker_*`, `admin_*`, `purge_*`, `invitation_*` and `editor_mail_*` are executable by `service_role` only. The secret key bypasses RLS, so `worker_*`, `purge_*`, `invitation_*` and `editor_mail_*` check authorization themselves (but `invitation_delivery` and `editor_mail_finish`, which only note how a mail's sending went, for the attempt their caller has just made); `admin_*` rest on the operator holding the key.
- Removing history (offboarding, §8.3) needs an owner-run procedure, never the API.

**Auth hook grant.** **Guarantee.** `supabase_auth_admin` has `USAGE` on `private` and `EXECUTE` on the sign-in hook, and nothing else in `api`, `cms` or `private`. The hook is not executable by `PUBLIC`, `anon` or `authenticated`, and reads no tables.

**Reference-extraction grant, and the rest of `private`.** **Guarantee.** `authenticated` and `service_role` have `USAGE` on `private` and `EXECUTE` on `extract_refs`, `image_alt_state`, `extract_text`, `trash_window` and `trash_uses`; `service_role` also on `purge_refusal` and `purge_item`. Nothing else. All run as their caller.

### 4.6 Functions and views in `api`

Signatures are in the migrations. **Guarantee.** This is the complete set of an editor's writes. For a suspended tenant, a publish request, a send again, a move, a trash, a restore, setting a time for a withdrawal or a publication, and every change to a registered file are refused, and an unpublish request ends `rejected` at its commit. Creating an entry, saving a draft (a restore, `save_draft_over` and `take_back_draft` included), settling a copied entry's checks (`confirm_copied`), setting a slug, uploading into the tenant's private folder, writing and removing a note, confirming a type, noting a visit or an open entry, cancelling a time that was set, and adding to the friction record (which names no tenant) are not refused by the database; the editor's pages are closed.

| Editor function | What holds |
|---|---|
| `create_entry`, `create_singleton_entry` | Creates an entry with an empty draft. A singleton type has one live entry: opening it returns that one, or creates it |
| `create_entry_with_draft` | Creates an entry with its first draft, once for each `creation_key` of its maker in the tenant: a key used before answers that entry, while that entry exists, and writes nothing; once it is deleted for good, the same key makes a new one. By `create_entry`'s rules. **What it makes is always an unpublished draft at version 1:** the id, the slug, the place in a manual order and everything of publication are not the caller's to give. For a copy it also records what is to be looked over |
| `confirm_copied` | Settles what a copied entry has to have looked over, by place or all of it, by deleting the rows. The draft is not touched |
| `save_draft` | Saves only if the draft is still at the version the editor last saw; otherwise a conflict |
| `restore_draft` | `save_draft`'s save, for a restore from a publication (§5.5): refused unless the revision named is one of that entry's that the editor can see, and the restore is recorded (§4.7) in the same transaction as the save. `save_draft`'s errors pass through unchanged |
| `save_draft_over` | „Halda minni útgáfu“ after a conflict: `save_draft`'s save, over the newer version the editor was shown, by the same version rule. The draft it replaces is copied first (§5.5) |
| `take_back_draft` | A replaced draft becomes the draft again (§5.5), by `save_draft`'s version rule: refused unless the copy named is one of that entry's that the editor can see and has not expired. What it replaces is copied in its turn. Not recorded as a restoration (§4.7) |
| `add_entry_note`, `change_entry_note`, `remove_entry_note` | A note on an entry, or on one of its fields: at most 100 an entry. The editor's own action refuses a new one on an entry in the trash (`isEntryOf`). Changing one is its author's, and removing one anybody's who edits the tenant; one that is gone already is no error. The draft is not touched, and nothing is released |
| `confirm_type` | „Allt er rétt“ for a type the tenant has an entry of. It writes that one row (§4.3): **no request, no release and nothing on a site** (decision 117.11). Returns the day |
| `note_visit` | A sign of the caller in a tenant: goes on with their visit or, after six hours without one, begins the next |
| `open_entry`, `close_entry` | The caller has an entry open, at a version: notes the visit, what they have seen and that they are there, and answers with the other accounts that have it open now. Within a window of ten minutes it answers for 10 different entries and says nobody for any other, whether or not they were left in between. `close_entry` ends the caller's own |
| `set_slug` | Refused once the entry has been published. Only the server's autosave calls it, to keep the slug in step with the title (decision 81). That includes a slug an import set, until the entry is first published |
| `move_entry` | Moves one entry just before or after another of the same tenant and type (§5.1) |
| `trash_entry`, `restore_entry` | §4.3 "The trash". Trashing requests the withdrawal first when the entry is, or is about to be, published. A singleton can't be trashed. On restore, a slug that a live entry has since taken is cleared on an entry never published, and refuses the restore of one that has been |
| `register_upload` | Records an uploaded file; refuses a path outside the file's own folder. In the same insert: its name, the alt text the file itself carried, and a PDF's page count and whether it holds text (§5.6). `register_asset` is the same without those four, for the operator's import |
| `rename_asset` | Sets a file's `display_name`; an empty name, or the file's own, gives it its own again. **`details_version` stays, so nothing is released** |
| `update_asset`, `update_asset_text`, `set_asset_thumbnail` | Focal point and texts; a thumbnail only at the file's own path, and only if the object exists |
| `save_asset_details` | The five details of the two above in one save. It returns the version (`details_version`, §7.1) that the save produced, or nothing when it changed nothing: the file is then at somebody else's version. Nothing in the editor calls it |
| `save_asset_detail_fields` | The same save of only the details named (`focal`, `default_alt`, `caption`, `credit`): every other keeps the row's own value, in the same statement under the row's lock, so a concurrent change to a detail the editor didn't touch is never overwritten. Refused (`no_fields`, `unknown_field`) for an empty list or a name it doesn't know. Returns the version, or nothing, as above. A file's panel saves through it, and an image's panel in an entry saves the focal point through it, naming only what the editor changed, with nothing read first |
| `fill_asset_alt` | Gives an image its own alt text **only where it has none**: the update names that condition itself, so a text saved meanwhile by somebody else is kept. Returns whether it wrote. Refused for an empty text and a suspended tenant (decision 116.4) |
| `restore_asset_details` | The undo of such a save: puts five earlier values back, only while the file is at exactly the version named, checked under its row's lock; otherwise a conflict, and nothing changes. So a later change by anyone is never overwritten. The earlier values are the caller's; none are stored. A file's panel offers it per field, guarded by the latest version the panel itself produced, and withdraws every undo when a save returns any other version than the next, until it has read the file again (`editor/media/undo-chain.ts`). **Refused (`feature_off`) until the switch `asset_undo` is on** |
| `trash_assets`, `restore_assets` | Up to 200 files at once, with one answer per file |
| `request_publish`, `request_unpublish` | Insert a request, nothing more. An unpublish is refused when there is nothing to withdraw |
| `schedule_unpublish`, `unschedule_unpublish` | Sets, moves or cancels the time an entry leaves the site (§6.1), in the caller's name. No request is made. A time is to the minute, ahead of now and at most five years; refused for an entry that isn't published or is in the trash. **Setting is refused (`feature_off`) until the switch `scheduled_withdrawal` is on;** cancelling never is |
| `schedule_publish`, `unschedule_publish` | Sets, moves or cancels the time a draft is published, as it is at the version the caller saw (§6.1). Refused while a request of the entry is undecided (`in_flight`), at another version (`version_conflict`), of what is on the site already (`no_changes`), at or after the time the entry is to leave (`due_order`), and where the draft refers to an entry that won't be on the site by then (`reference_waits`). Cancelling it for an entry that isn't on the site cancels the withdrawal that was to follow. **Setting is refused (`feature_off`) until the switch `scheduled_publishing` is on;** cancelling never is |
| `share_preview`, `update_shared_preview`, `close_shared_preview` | „Deila forskoðun“ (§7.5). The first makes a link to the draft at the version the caller had on the screen, with a question and the hash of a key, and ends the one there was; the second puts the draft as it is now in the open link, under the same key and until the same time, and does nothing when it is there already; the third ends it. The first two are refused in a suspended tenant, for an entry in the trash, at another version (`version_conflict`) and **until the switch `shared_preview` is on (`feature_off`)**; ending one never is |
| `remove_preview_answer` | Deletes an answer, for anyone who edits the tenant |
| `request_redeliver` | Asks for what is published of an entry to be sent again (§6.2). It names the published draft version, not the draft's: an entry with unpublished changes goes out as it is on the site. Refused when nothing is published or the entry is in the trash, when another version is published than the one named, and while any request of the entry is undecided (`in_flight`). **Refused (`feature_off`) until the switch `send_again` is on.** A trigger refuses the last two for every insert of such a request, by any role |
| `record_friction` | Adds one to the friction record's count for today (UTC), a kind and a reason: **it stores a day, a kind, a reason and a count, nothing else,** and refuses any pair outside the fixed list (§4.3). It takes no tenant and answers nothing. Refused for a user without a membership, of which it stores nothing |
| `entry_detail_by_id`, `revision_detail_by_id`, `replaced_draft_by_id` | One document, as one JSON value; a replaced draft only until it expires |
| `asset_summary` | A tenant's library counts |

For `service_role` only: `purge_entry` and `purge_assets` (the acting editor is named by privileged code and must be a member of the item's tenant), `invitation_*` (§4.4: list, create, record the sending, cancel, what waits for an account, accept; the acting editor or invitee is named by privileged code, and a function that acts for an editor checks that they are a member of the tenant), `editor_mail_*` (§4.4: what is due, claim a mail whose recipient the data names, claim a request for help for the editor privileged code names, record the sending; every claim checks the switch, the tenant's state and the membership), `worker_*` (§6, §7), and `admin_*` (provisioning, editors, secrets, suspension, draft migration, the friction record's counts, §8.4). `archive_entry` and `archive_asset` remain in the database, callable by nobody.

A site's preview address must be `https:`, or `http:` only to a loopback host.

**The friction record** (SV-10; `20261230120000_friction`) shows the studio where editors are refused, so that later work is ranked by use. The words are in `apps/cms/src/editor/friction.ts`, whose types let no other value through, and a test holds them equal to the table's check:

| Kind | Counted | Reasons |
|---|---|---|
| `publish_refused` | By the publish action when it answers a refusal; and, for what the worker refuses after that, by the page that asked, when it reads the outcome (a page closed before then counts nothing). A service that failed refused nothing and isn't counted: the action's generic error, and a request that ended `failed` | `version_conflict`, `superseded`, `trashed`, `missing_value`, `too_long`, `invalid_value` (the validator's first problem, by its kind), `invalid_reference`, `slug_required`, `asset_missing`, `asset_mismatch`, `projection_failed`, `other` |
| `upload_rejected` | By the browser's check before upload, files refused together once per reason; and by the registration, when its own inspection of the file refuses it (`type`, `size`) or `register_asset` itself does (`P0001`, counted as `other`). A constraint's refusal and a service that failed aren't counted | `type_heic` (a photo in HEIC or HEIF, told by the browser's check alone, which passes on this one word), `type` (every other wrong type, a locked PDF too), `size`, `other` |
| `search_empty` | By the search route, when a typed question finds no entry and no file | `none` |
| `page_error` | By the error page (`app/error.tsx`, the one error boundary) | `page` |

A reason that only some clients can produce (a file used as the wrong kind), or that tells a tenant's or a membership's state (a suspended tenant, a membership that ended), is `other`, or the nearest one that all share, so that the table points at nobody. The question before a publish (§6.1) is no refusal. A lost session isn't counted: only a signed-in editor can write. The count is made after the answer is sent, with the editor's own session; one that fails is lost, and nothing is logged. An editor could raise a count by calling the function in a loop, which is accepted: nothing depends on the numbers. The operator reads them with `friction` ([operations.md](operations.md), section 13), and no screen shows them.

Two reads are functions, `SECURITY INVOKER` and for `authenticated` only (`20261228100000_stage6_reads`, with `save_asset_detail_fields` above): `asset_publication` and `type_order_publication` say, for a tenant's files and hand-ordered types, where a change is on its way to the site, from the versions and the proofs of §7.1 and §7.4 read under the caller's membership policies: on its way (`pending`) until a delivered release has read the version and every proof of what that release changed that shows it is confirmed on each active site; not seen five minutes after the change while the system still tries (`problem`); not seen, and tried no more (`unconfirmed`: a proof ran out, or the release left the file out); on the site only when no state comes with `confirmed_at`, that is once no such proof is pending or unconfirmed and at least one is a real confirmation. A proof of `nothing_checked` confirms nothing by itself, but may stand beside a confirmation: whether a page is checked depends on the entry's type, so the change is still proven by the entry that is checked. Read, with nothing confirmed, is `unchecked`, and the editor then says only that the change was saved. A proof that a published entry is absent, and an active site no release has reached yet, count as not proven. No state without `confirmed_at` says nothing (the change is older than seven days). A file or an order a site doesn't show (no published entry uses the file, or the tenant has no active site) claims nothing. Without a file or a type named they list those with a change waiting or made in the last seven days. The library's badges, the line after a file's save, and the line after a move read them, where `shared_releases` is on.

Two more, for „Fyrri útgáfur“ and „Virkni“ (`20261228120000_history_reads` and `20261230112000_history_on_site`; decision 111), are the same kind of function. `entry_history` gives an entry's committed publications and withdrawals a page at a time, newest first: the names of the fields that differ from the publication before (never a value), whether it was published as a recorded restoration left it, when it was confirmed, when it was first seen on the site, whether that sight says when it came, and whether it was held there; and beside them who last saved the draft and the last committed request in `publication_status`'s own columns (§7.4). `tenant_activity` gives the tenant's publications, withdrawals, latest saves and what the activity record (§4.7) holds of moves, the trash and files' details. **Guarantee.** Both ask for the caller's own membership of the tenant first and answer nothing without it: the console's policies let a platform admin at `aal2` read every tenant's requests, releases, sites and deliveries, and being one gives nothing here. **A publication's confirmation** needs evidence about that very publication, since a release is delivered and confirmed as a whole: its request was the entry's last in the release; the release records the entry neither as left out, nor as served from its older version, nor as having no page checked; every delivery is confirmed and every active site has one; the confirmation came before the release with the entry's next publication or withdrawal began; the release was delivered on 2026-11-14 or later, since when unchecked pages are recorded; and the confirmation came before the tenant's next release was delivered, since after that only a release's withdrawals are checked again (§7.4), and a withdrawal's request is gone once its entry is deleted for good. A send again of the same version is evidence by the same rules. **When a version was on the site** (`20261230112000_history_on_site`) goes by them too: `seen_at` is the earliest such confirmation of the publication, and of a withdrawal the time its own request was seen to be carried out; `held` says that no delivered release from the publication's own on, up to the one with the entry's next publication or withdrawal, is recorded as having left the entry out, served an older version of it or removed it (removals are recorded since migration `20261220101000`). `seen_own` says that `seen_at` tells when the change came, and not only that it had come by then: it is the item's own request's confirmation (not a send again's), within five minutes of the delivery by a release that neither left the entry out nor served its older version. „Á vefnum frá … til …“ is said of a version only when its beginning was seen, what came after it was seen by its own request in that way, and it was held throughout: a successor confirmed by a late retry or a send again may have been up long before, so then the version says nothing at all. A late sight of the beginning only shortens what is said; of the newest, „Á vefnum frá …“ only while its state is confirmed now. Without the evidence there is no time, and the editor says nothing.

`search_entries` (`20261230102000_draft_text`; decision 113.4) is the same kind of function, and the one way to search `draft_text`: the entries of the types named, in one tenant and outside the trash, whose title or text holds the question as it is written, whatever the case. It asks for the caller's own membership of the tenant first and answers nothing without it, as the two above. The question is 2 to 200 characters, and `%`, `_` and `\` in it are themselves. Entries with it in the title come first, then the latest change; at most 20. Where the title doesn't hold it, a row carries the line of the text that does: at most 60 characters before the match and 160 in all.

`changes_since_visit` (`20270101100000_people`; decision 117) is another: for the caller's own visit, the entries outside the trash whose draft somebody else was the last to save after it began, at a version the caller has not had open, newest first: at most 100 by default (the start page asks for 50; the lists ask for 1,000, the most it gives). A draft that no person saved last is not among them. Nobody can ask it for another account.

`entry_uses` (`20261230100000_entry_uses`) is another: the entries that refer to an entry, each with its type, its title and whether its draft or its current published revision does, by the rule that refuses a permanent deletion (`private.trash_uses`, §4.3). It takes the tenant from the entry's own row under RLS, so an entry the caller can't see is `not_found`. An entry's page shows them as „Færslur sem vísa hingað“, and says nothing there of the site, since a reference is no proof that a page shows it (§7.4).

The editor's other reads are `security_invoker` views, `SELECT` for `authenticated` only. `replaced_draft_list` gives an entry's replaced drafts that have not expired, never the document, and leaves out those a schema change made (§5.5). `copy_check_list` gives what a copied entry still has recorded to be looked over: places and hashes, never a value. `entry_note_list` gives the notes and `type_confirmation_list` the confirmations, both with a day and not a time. `entry_schedule_list` gives the times that are set and still to come (§6.1), and `scheduled_request_list` the requests that a time set beforehand made, with how each stands. `entry_list` carries who last saved a draft (`updated_by`); four columns a list is ordered and searched by (`20261230101000_entry_list_order`): the title and the contextual fact under Icelandic collation (`title_order`, `detail_order`), the status as a rank (`status_rank`), and the title, the fact and the slug in one (`search_text`), which holds nothing the view doesn't show; `asset_list` gives a file's shown name with the same collation (`name`, `name_order`), its hash and a PDF's two facts; `asset_use_list` is `asset_usage` with each file as `asset_list` has it, for the library by entry; `image_use_list` gives each image use of an entry outside the trash with its place in the document, its alt text's state (§4.5) and whether the published version shows the same file: never the document, and never the alt text; and `revision_list` carries whether a publication's release was delivered (`delivered`) with the revision's type, slug, order and the entry's trash time, for the start page (§2.4). One of them, `draft_asset_refs`, gives the content list each draft's file references with their place in the document (from `cms.draft_refs`): reference ids, never the document, so a document's data is still read one row at a time. The console reads through `console_*` views, which return rows only to a platform admin at `aal2`.

`link_list` (`20270103110000_link_check`) is one of those views: the addresses that are broken, uncertain, or repaired within the last seven days, for a member of the tenant and only while its switch is on. An address that failed once is not in it (§8.4). The worker's four, for `service_role` only: `worker_begin_link_check` forgets the tenants whose switch is off and names the releases to read; `worker_store_links` puts a release's addresses in place of the ones held, with the tenant taken from the release; `worker_claim_link` gives out one address that is due, and none while another is out; `worker_record_link` takes what it answered, under that claim alone, and decides the state.

`shared_preview_list` and `preview_answer_list` (`20270104100000_shared_preview`) are two more of those views: the entry's open link, never its key, its copy or its maker; and the answers of all the entry's links, each with the question it answered, by the day and not the time. For `service_role` only, `worker_shared_preview` is **the one place that says whether a link is open**, for whoever has its key's hash or its id, and gives what it shows in the shape of `worker_preview_draft`; `worker_answer_shared_preview` takes an answer, under the link's own row; and `worker_end_shared_previews` closes those whose days are over.

Whether a switch (decision 107; `feature_switches`, §4.3) is on for a tenant is asked through `feature_enabled` by an editor's session, which sees the rows for all tenants and for its own, and through `worker_feature_enabled` by the worker. The sweep's selection of tenants (`worker_tenants_to_release_v3`) asks for `shared_releases` and `housekeeping_off` (§7.1), and its claim of releases to delete (`worker_claim_release_cleanup_v2`) for `retention_expiry` (§7.2). What that switch would delete is read, for every tenant and whatever its switch, by `worker_release_expiry_preview`, and recorded once per release by `worker_record_release_expiry`. `request_redeliver` asks for `send_again`, and its commit asks again; `restore_asset_details` asks for `asset_undo`. The media library's pages, and every page with an entry's form, ask `feature_enabled` for `shared_releases` once per page, with the editor's session, to word what they say about when a file's changes reach the site (the note under a file on the site; the focal point's (i) in an image's panel); an error is taken as off (`editor/server/feature-switch.ts`). `publication_status` reads `status_by_content` from the table itself, as its caller (it runs as whoever reads it, and `feature_enabled` is for editors only). Every switch of decision 107 is on for every tenant, by a row for all: `status_by_content`, `retention_expiry`, `housekeeping_off` and `shared_releases` since 2026-12-27 (decision 109), `asset_undo` since 2026-12-28, 05:27:18 UTC, and `send_again` since 05:35:04 that day (decision 110). `demo` also keeps rows of its own from its trials, which change nothing while the rows for all stand. Each still asks its switch: taking one back is deleting its row for all (and any row for a tenant), with no deployment ([operations.md](operations.md), section 12). The proofs of §7.4 are written through `worker_*` functions. An editor's `publication_status` reads the entries' proofs, under RLS, only for a tenant where `status_by_content` is on (`content_proof`, §7.4), and `entry_history` in the same way for the last committed request; `asset_publication` and `type_order_publication` read the entries' and the orders' proofs, under RLS, whatever the switch (the editor shows them only where `shared_releases` is on); no other function or view an editor has reads them. The media library's pages ask `feature_enabled` for `asset_undo` too, with the file's panel, to offer the undo.

Two more switches are of decision 113.3, and **both are off: neither has a row** (migration `20261229120000_editor_mail`). `publish_mail`: `editor_mail_due` lists a publish only for a tenant where it is on, and `editor_mail_claim` refuses one elsewhere (`feature_off`). `help_request`: `editor_mail_claim_help` and the receipt's claim refuse without it, and a tenant's layout asks `feature_enabled` for it once, with the editor's session, to offer the form in „Hjálp“; an error is taken as off, and the dialog is then the address alone. Turning either on is Einar's word ([operations.md](operations.md), section 12).

One switch is of Phase V, and **it is off: it has no row** (migration `20270102100000_timed_withdrawal`; decision 118). `scheduled_withdrawal` decides whether a time can be **set** for an entry to leave the site: `schedule_unpublish` refuses without it (`feature_off`), and an entry's page and the help page ask `feature_enabled` for it once, with an error taken as off. It decides nothing of a time already set: that one still fires, and can still be cancelled, since an editor relies on it. Its mail is under `publish_mail`.

`scheduled_publishing` (migration `20270103100000_timed_publication`; off, no row) decides the same of a time to be **published**, and nothing of one already set.

Another is **off too, with no row** (migration `20270103110000_link_check`; decision 113): `link_check`, the weekly link check (§8.4). Without it no address is read, asked, listed or shown: every worker function and the view ask for it themselves, „Tenglar“ is no page, and the help page says nothing of it. The start page asks for it only when the view can't be read, to tell „not read“ from „off“.

And `shared_preview` (migration `20270104100000_shared_preview`; decision 118; **off, no row**), „Deila forskoðun“ (§7.5): `share_preview` and `update_shared_preview` refuse without it, `worker_shared_preview` calls no link open, and an entry's page and the help page ask for it once, with an error taken as off. Taken back, it closes every way in at once and deletes nothing: turned on again within a link's seven days, the link works again. It goes on for a tenant only when that tenant's site runs SDK 0.5.0 ([operations.md](operations.md)). Its mail is under `publish_mail`.

### 4.7 Audit

**Guarantee.** Audit events are written by **triggers**, never by an editor's call. The one exception is alerts, which two `service_role` functions write as `system.` events. The trigger sets the actor from the session, or from the person the row records when trusted code acts for them (a request's editor, an invitation's inviter or invitee), and the time from the database. An event with no person behind it has no actor and is prefixed `system.`. Nobody can record an event as someone else: actor columns an editor may insert are overwritten with their own id (decision 11).

Audited: entries created, moved, trashed, restored and deleted, and slug changes; files registered, edited, renamed, trashed, restored and deleted; publish and unpublish requests, commits, rejections and supersessions; releases delivered or failed; memberships; invitations created, renewed, sent, not sent, cancelled and accepted, without the address; a tenant's status; alerts. Autosaves, thumbnails and changes to `platform_admins` are not. Nor is any of what decision 117 stores (notes, a colleague's removed among them, confirmations, visits and who has an entry open), and it writes no row in the activity record: a log of it would be the record of people that 117.3 rules out. Mail to editors isn't either: `editor_mails` is its record (§4.3), and a mail given up on is an alert.

**The activity record** (decision 107). Beside the audit log, and never in its place, `cms.activity` holds what editors may read of their own tenant's operations: an entry created, moved, put in the trash, taken out of it or deleted for good; a file uploaded, its details changed, put in the trash, taken out or deleted; a draft restored from a publication. **The audit log stays console-only,** and its triggers are untouched.

**Guarantee.**

- **Rows are written only by the database,** in the operation's own transaction: by triggers on the same conditions as the audit events above, and by `restore_draft` together with its save. No role updates or deletes one.
- **The actor is never taken from the caller.** It is the signed-in user; for a permanent deletion, which runs in the privileged zone, the editor it was made for, as the audit log names them; and nobody for the system. The time is the database's.
- **It holds no content values.** A row names an entry or a file by id and an entry by its type. Beyond that it holds only which of a file's detail fields changed and the version reached, or the source revision of a restore and the draft version that resulted.
- **Only members of the tenant may read it,** under the membership policy. Platform admins have no clause on it, and the worker can't read it. In `api`, `entry_history` reads the restorations and `tenant_activity` the moves, the trash and files' details (§4.6).
- **An item's rows go with its permanent deletion,** except the deletion's own row, which keeps a deleted entry's type and nothing of a deleted file. Otherwise the record is kept for the tenant's life.

Publications aren't copied into it: each is a row of `publish_requests`. A restore's source is what the application names, checked to be a revision of that entry that the editor can see; the record says who restored from which publication, not what was saved. „Virkni“ (§2.4) and an entry's history show it. Both functions of §4.6 give the acting account's id, as `entry_list` gives a draft's saver: an id is no name, and what the editor may call it is decided on the server (§2.4, §4.4).

---

## 5. Content, editing and media

### 5.1 Content types

A type is defined once, in TypeScript, with `defineType`. From that one definition come the lenient draft validator (editor), the strict publish validator (worker), the form, the projection, the delivery types a site uses, and the `title` and `sort_at` columns.

**Adding a field needs no database migration.** Older documents lack the field, so it is optional or has a default.

**Three field names are reserved:** a `text`, `select`, `date` or `datetime` field, also inside a group, can't be named `type`, `href` or `url`. A plain string under those names is a rich-text node's type, a link or a video's address, which the search in entries' text leaves out (`draft_text`, §4.3), so such a field would never be found. `defineType` and `group` refuse it. A field that stores an object there, such as a link named `url`, is fine.

**Sections.** A type may group its fields under headings for the editor's form (`sections`). They are the editor's alone: not in the content, the schema snapshot or the delivery, so they change with no version bump. Fields no section names follow the last one, without a heading.

**How the editor shows a field** is as little a part of the content. A list goes by what it holds, with nothing said in the module: images are a `gallery`, one-line texts are `lines`, references are `cards` when every type they may lead to has a list picture (`preview.media`), and any other list shows each item in a box (`editor/form/descriptors.ts`). A module names the `view` itself where words go with it (`firstLabel`, `words`). The rest is the module's choice: an image's `frames` (the shapes the site cuts it to) and `slot` (its fixed place on the site, and what stands there while it is empty), a type's `columns`, and its `shortcuts` to an image of another single page. `frames` repeat what the site's own layout does, so a change there is a change in the module.

**What guides the editor at a field** is the module's too, and the same for every field kind (`FieldDisplayOptions`, `displayOf` in `packages/schema/src/field-kind.ts`): `help`, one line under the field, and `helpWhen`, lines that stand only while a sibling field holds a value, as data (`{ field, equals, help }`), since a function does not cross to the browser. A sibling is a field of the same object: the entry, a group, or a list item that is a group. `defineType` and `group` refuse a line that names no sibling, a sibling whose kind has no one plain value, or a value that kind cannot hold (for a select, one that is not a choice). `confirmOnCopy` says whether a copied entry asks to have the field looked over (§5.5): `true` adds a field that wouldn't be, `false` leaves out one that would, with all it holds. A text may also name its `format` (`email`, `phone`) and a `target` length (so many words or characters); an image its `minWidth` and `minHeight`, the smallest file that looks right in its place, in pixels, measured on the site as `frames` are; a type or a group its `rules` across fields (`notBefore`: one date not before another); and a list (`empty`), a reference (`words`) and a list in the navigation (`empty`, §3.2) their own words, always whole phrases, so that core declines no name. None of this is in the content, the schema snapshot or the delivery, so all of it changes with no version bump.

**A notice informs and never refuses.** What `format`, `target`, `rules`, `minWidth` and `minHeight` find is said under the field as a notice, in the warning's colour, or as quiet text: it is no part of either validator, so it blocks neither a save nor a publication (`editor/form/guide.ts`). A file's size in pixels comes with its preview, from the same read of `api.asset_list` under the editor's session and the tenant filter (§5.6).

**Order.** `orderBy` names the field a type's entries are listed by; a date also fills `sort_at`. `orderBy: 'manual'` lets editors put the entries in order instead:

- The order is `entries.order_key`: not in the document, not versioned, changed only by `move_entry`. A move writes one row, a number strictly between its new neighbours, so nothing is ever renumbered. Moves of a type are serialized.
- An entry nobody has moved takes its place from its creation time, newest first. A type that becomes manually ordered therefore starts newest first with nothing written.
- The editor moves an entry by dragging, by keyboard or with buttons. The bundle carries the order (§7.2). **A move needs no publish** (decision 89), where the tenant's switch `shared_releases` is on: a move of a published entry outside the trash raises the type's order version (`type_orders`, §4.3), and the per-minute sweep builds a release once that version is above what the latest delivered release read and the moves have stopped for 30 s, or the first has waited 120 s, so a run of moves gives one release, typically 30–90 s after the last (§7.1, "Automatic releases"). A move committed while a release is built is above what that release read, so it is never lost, whatever role made it; a failed release counts for nothing, and the move is built on its retry schedule. **Since the cleanup** (decisions 107 and 109; migration `20261227110000_selection_without_audit`) the selection no longer reads moves from the audit log, and its 15 s margin is gone: **where the switch is off, a move waits for the tenant's next release,** as before decision 89. (From decision 89 until then a move was also found in the audit log, `entry.moved` or `system.entry.moved`, migration `20261212110000_move_release`.)

### 5.2 Field kinds

`text`, `number`, `boolean`, `date`, `datetime` (ISO strings), `select`, `link`, `image` (with alt text per use), `video`, `reference`, `list` (of any kind, reorderable), `group`, `richText`. The slug is a column of the entry, not a field: no editor sees one (decision 81).

**A text's length limit binds publishing, not the draft** (Einar, 2026-12-29: pasted text is not lost where that can practically be avoided). `text({ max })` is the longest value the publish validator accepts, as "must not be empty" is the publish validator's; the snapshot records it, and lowering it is a breaking change as before (§5.3). A draft keeps a text that is over it, up to a bound of its own (`draftLimit`: ten times the limit, at least 2,000 and at most 100,000 characters), so the form no longer cuts what is typed or pasted at the limit: it shows the length in the last fifth before the limit and, past it, how much is over, and publishing refuses the entry at that field. The same holds for a text inside a list or a group, and for a video's title (200 characters), except that the title's bound as a draft is the input's alone: the draft validator sets it no length. Preview validates as publishing does (§7.5), so an entry with a text over its limit is not previewed until it is shortened. Where a limit is a column's own (a file's alt text, caption and credit, §4.3), and at the draft's bound, the input still stops, and a paste that does not fit is cut with what was left out shown under the field to copy, never silently. Every value that was a valid draft or a valid publication before is one still: the draft validator only accepts more.

**A link's `href`.** **Guarantee.** One rule covers link fields and links in rich text, kept in `packages/rich-text`. An `href` is one of two things, stored in canonical form:

- an **address:** absolute `https:`, `http:` or `mailto:`, with no user name or password and no surrounding whitespace;
- a **path on the site:** starting with exactly one `/`, with no backslash, no whitespace or control character, and, once resolved, still on the site's own origin **with a path that doesn't start with `//`** (so `/.//host` is refused).

Everything else is refused, `javascript:`, `data:`, `//host` and relative addresses among them. An address is rendered with `rel="noopener noreferrer"`; a path is a plain link.

**How a link opens** (decision 99). The address alone decides, in rich text and in a site's own links from link and video fields alike; never the text's formatting, the block it stands in or the type of content. The rule is `linkAttributes` in `packages/rich-text`, which the renderer uses itself:

| Address | Opens |
|---|---|
| `http(s)` on another site, a PDF of the library among them (its public copy is on the CMS's storage) | In a new tab |
| A path on the site, an anchor, a file on the site | In the same tab |
| `http(s)` on the site's own address, with or without `www.` | In the same tab, when the site has named its addresses (`siteUrls`). Otherwise it counts as another site |
| `mailto:`, `tel:` | No tab is opened |

Only the site knows its own addresses, so it names them, past and future ones too. They aren't in the content or the delivery.

**`video`** is a YouTube or Vimeo address with a title and a still image, never an uploaded file. The provider and the video's id are derived from the address, not stored. Publishing requires an `https:` address of a known form, a title, and the still where the type requires one.

### 5.3 Schema evolution

**Guarantee.**

- Every draft and revision records the schema version it was written with.
- A **breaking** change (a rename, a restructure, a new required field with no default) ships with a transform and a version bump. CI compares each module with its recorded snapshot and fails without them (`pnpm check:schema`).
- Transforms are applied to **drafts**, each as an ordinary versioned save. **Revisions are never rewritten;** the build upcasts them when it reads them.
- **A draft is published only at the current schema version.** The worker refuses an outdated one.
- A field name is never reused with another meaning. Unknown keys are dropped on save and tolerated on read.

### 5.4 Rich text

ProseMirror JSON, made with Tiptap (MIT packages only, no paid extensions).

**Guarantee.** The format holds paragraphs, headings (levels 2 and 3), bold, italic, links (§5.2, an entry, or a PDF of the library), bulleted and numbered lists, quotes, hard breaks and images. Any other node is rejected, which also cleans text pasted from Word. The build resolves references, so a site's renderer maps nodes to components and never renders raw HTML.

Inserting images in the editor is opted into per field (`richText({ images: true })`). The option governs the editor only; the format is the same either way. An image's caption, like its alt text, is the use's own: the editor starts it from the file's caption when the picture is chosen, and a later change to the file's does not reach it (§7.1). When the picture is replaced, both follow one rule: what the editor wrote for this use stays, and what was left as the previous file gave it becomes the new file's, or nothing.

**Links in the editor.** A link has one target. Setting one where a link already is goes through one command, which clears the other two (the link control, and an address pasted over selected words; a copied link pasted over them gives its own address, never one made of its words). An address that is typed becomes a link of itself only where no link is. One that is pasted with nothing selected becomes a link of itself also inside a link, which it divides in two; words copied with a link of their own keep it. With nothing selected and the caret outside a link, the link control puts in the target's own words (the address, the entry's title, the file's name) and links those, so no target is left waiting for the next letter typed. An address is stored as the one rule gives it (§5.2), with `https` where it has no scheme; where an address is guessed at in running text, typed or pasted, a host without a scheme or `www.` that has letters beyond a to z, or an ending that starts with a capital, is taken for words („það.Er“). One written into the link control on purpose is not held to that. Tiptap's own `autolink` and `linkOnPaste` stay off, since as they are they would check the address before it is normalised, make every link inclusive, and merge a pasted address into an entry or a file link, which the format refuses. **The editor offers a link to an entry only of a type with a page of its own on the site** (a `path` in the module's site integration). The format takes a link to any entry, and the commit one to any published entry of the tenant (§6.2); for a type without a path the projection finds no address and takes the link off the words, with nothing said, so the editor doesn't offer it. Entry and file targets are never read from pasted HTML: a passage cut and pasted in the editor keeps its words and its address links, and loses its links to entries and files.

**Links to documents** (decision 90). A field opts in with `richText({ documents: true })`. Unlike `images`, it is enforced: on publish a field without it refuses a link to a file. A module takes PDFs only when one of its fields has the option (`supportsDocuments`): its library is „Myndir og skjöl“, with filters for images and PDFs, and the CMS server refuses a PDF upload, and the picker for documents, everywhere else. Before the commit the worker refuses a link to anything but a PDF, and an image use of anything but an image. The site receives a link to the public copy's address, and with it the file's size and page count (`attrs.file`), each null where it isn't known and both absent where neither is (MD-12, decision 113.6). The size is the original's (`assets.bytes`). The public copy is written anew (§5.6) and its own size is recorded nowhere: it is as a rule a few percent smaller, and much smaller where a design program had left its working data in the file. The three reads that content is projected from return both (`worker_read_request`, `worker_release_snapshot_v2`, `worker_preview_draft`). The renderer says them after the link's words, „(PDF, 2,4 MB, 18 síður)“, inside the link so that its name says them too; a site can turn that off. Whether the file has a text layer is never sent to a site. A renderer from before 0.2.8 passes over them.

### 5.5 Drafts, autosave and concurrency

**Guarantee.** A stale save is refused. The editor shows that someone else changed the entry, and local changes are kept until the editor resolves it. Restoring a revision copies its data into the draft as an ordinary save; the revision isn't touched.

**A restore starts from a comparison** (decision 111.2). The version, the published one and the draft are brought to the current schema and validated by the same function that the restore saves through, so what is shown is what is saved. The editor's pending edits are saved first. The comparison names the draft version and the schema version it was made from, and the restore sends both back: if either has changed, nothing is written and the comparison is read again. A version that can't be brought to the current schema can't be restored. A file it refers to is said to be gone only when the library has no row for it; one in the trash and one whose picture couldn't be shown are said to be that.

**One field of a version** (TM-13). The comparison also offers each field of the version that differs from the draft by itself („Sækja bara þennan reit“). That is no restore. The browser sets that one field of the open form to the value the comparison holds for the version, which was brought to the current schema and validated as a restore's is; from there it is an edit like any other: the autosave saves it, a stale save is refused, and nothing records a restoration, so the history never says „Endurheimt frá“ for it. A field that refers to a file or an entry that is deleted is not offered, because a draft that named it could not be saved (`cms.draft_refs`, §4.3); one in the trash is, and is said to be there.

There is one draft per entry. History is the published revisions. **A draft that something else replaces is kept for seven days** (decision 113.7) unless its content is already a published version, or it is the empty document of an entry never published. The database takes the copy in the write's own transaction; only a write declared as an ordinary edit takes none.

**What takes a copy** (`cms.replaced_drafts`, migration `20261230111000_replaced_drafts`): a restore, „Halda minni útgáfu“ over a newer save, taking a copy back, any change of a draft's schema version (a transform can drop a field), and every write that declares nothing, the owner's SQL included. Each replaced draft is a row of its own for its own seven days, so a second replacement never destroys the first copy. An editor is offered all but the ones a schema change made: taking one back would run the same transform and drop the same text, so those serve recovery alone ([operations.md](operations.md), section 10). The declaration is a setting of the transaction (`cms.draft_write`) that `save_draft`, `restore_draft`, `save_draft_over` and `take_back_draft` make: a net against forgetting, not a security boundary. A copy keeps no file out of the trash: a reference to one deleted since is skipped when the copy is taken back, and shown as missing (§4.3).

**A form of another version of its type saves nothing** (`editor/server/save-draft.ts`, `outdated`). Every save names the type's version that the form was rendered with. After a deploy that changed the type, a form left open holds a document of the old shape, which would be stored as one of the new and lose what the new has no field for. The editor is told so; what was typed stays on the screen to copy, and the page must be loaded again. The tab's copy carries the version too, and one of another version is never put into the form. (A form of code from before this names none, and is saved as before.) That is the one rule for every way a form saves, the closing tab's and a new entry's first save included: the version the draft is stored at refuses nothing, so after a rollback of code a draft newer than the type can still be edited. The database's own net stands behind it: a draft whose schema version changes is copied first.

**Taking a replaced draft back** goes by a restore's rules (`editor/server/replaced-drafts.ts`): it starts from a comparison, of the copy and the draft, and is bound to the draft version and the schema version that was made at. It is offered in „Fyrri útgáfur“, above the versions, also for an entry never published. The list is read with the page and again each time the history opens, since a colleague may have replaced a draft meanwhile. The form says that a draft is kept only when the list, read after the replacing, holds the very version that was replaced.

**What a save says of publishing** (WR-05). The answer to a draft save carries what the publish validator has against the document that was just saved: the validator the worker runs (`lib/publish-validation.ts`), on the parsed draft, under the editor's session, as codes and paths only (`editor/publish/gaps.ts`). The page computes the same where it reads the draft. The form shows it as the readiness line (`editor/publish/readiness.ts`). Three things keep the line honest. It is of the saved draft, a beat behind what is typed, and an answer is taken only when it is of a newer draft version than the one held. When the form takes a version that no save of its own answered (the newer one after a conflict), what it held is forgotten until the next save. And it never says that an entry is ready: the validator knows nothing of a referenced entry that is not published, a missing file or the entry's address, which the worker checks at the commit (§6.2), so with nothing to say the line is absent. It decides nothing: a save is never refused or failed for it, and publishing is as strict as before.

**Undo beside a field** (WR-15; `editor/form/undo.ts`). An explicit removal in the form (an image field's image, a video's still, a reference, an image in a text, an item of a list) can be taken back from a line beside the field, as can a field set from outside itself (the one field of a version, above). Nothing is stored for it and there is no history of undos. One rule holds for all of them: the way back stands only while the field still holds exactly what the change left; once it holds anything else, by the editor, by the newer version after a conflict or by a restore, it is gone. So taking back never puts an older value over a newer one, and it is itself an ordinary edit of that field, saved by the autosave (decision 107.8).

**A workspace's pages stay entries of their own:** each has its address, draft, version, history, preview and publishing, and nothing publishes or previews two of them together. Going from one tab to another saves first and then goes; a save that fails keeps the editor where they are, and a second click goes all the same, with the changes kept in the browser tab (`editor/form/leaving.tsx`). Edits held for a publish request are waited for, never sent early.

**A list's introduction is an entry of its own too** (`intro`, §3.2). The list's page shows that entry's own form above the rows, in a compact frame (`editor/form/IntroFrame.tsx`): the same saving, conflicts, history, preview and publishing as at its own address, which goes on working. Publishing it publishes nothing of the list. The list's links leave it as any link leaves a form: the last edits are sent, and a save that then fails is kept in the browser tab. Opening the list creates nothing; an introduction without an entry is made when the editor asks for it. One that can't be read leaves the list as it is.

**A page the browser brings back** (Back, Forward) comes from Next.js's cache as it was when it was left. Its form opens only once its draft is no older than one this browser tab has saved or read, and no save of it is on its way from this tab; otherwise the page is read again first (`editor/form/CurrentEntryForm.tsx`). This spares the editor a false conflict; what a save may replace is still the database's decision alone.

**After a reload** the form goes on from what this tab has saved, never from what was there before it. The save of a page that is reloaded and the reading of the new one reach the server together, so the new page may have been read just before that save landed. Nothing can be overwritten by it: such a page names an old version, and the database refuses its save and its publish request. But it would show the older text, and tell the editor that somebody else had changed the entry. Two rules prevent that:

- **The page that is left heard that its words were saved.** Every answered save leaves its version in the tab (`editor/seen-versions.ts`, `sessionStorage`: a number for each entry, no content, removed at sign-out). A page older than that is read again before anything can be typed in it. The number is taken out as it is read, so it asks for one new reading and no more. The old page's form is there for a moment before it is put aside; it leaves the tab's copy and its notes alone, for the form that follows.
- **It was gone before the answer came.** Then the tab still has its copy of the words, and offers it. That copy counts as a save that may have landed: when the draft turns out to be the next version and to hold exactly the copy, it was this form's own, and no conflict is shown.

What is left: a save that landed unheard is known only by its exact text, so the false conflict still comes when the form no longer has that text to compare. That is so when more was typed after the save was sent and before the page was left, when the editor types on in an offered copy and then reloads again or the save fails on the way, and when an offered copy that had in fact landed is thrown away. Nothing is lost or replaced in any of them without the editor's choice. `editor/__tests__/stale-reload-search.test.ts` tries orders at random, with only the save sent on leaving held up.

**A new entry is made by its first save** (WR-12; `editor/new-entry.ts`, `editor/form/NewEntryForm.tsx`). Each way to make one leads to `/t/<tenant>/<type>/_new`, the type's empty form, and reading that page makes nothing. The first save that has something in it makes the entry and its draft in one call (`create_entry_with_draft`, §4.6), from the autosave, „Birta“, a link followed or a closing tab alike; what was typed and taken away again before it makes nothing. Until then nothing says „Vistað“, and the preview, the history and the entry's actions, in ⌘K too, are not there to be used. Single pages and introductions are made as they are opened, as before.

- **Once.** The page's own random id is the entry's `creation_key`. It goes with every try, also from the tab's copy after a reload, so a create whose answer was lost makes no second entry: the next try is answered with the first one's entry and writes nothing, and the form then saves into it at version 1, where anything saved since is an ordinary conflict. A try that is held up on the way and arrives last therefore never puts older text over newer.
- **The address** becomes the entry's under the open form, by `window.history.replaceState`, which Next.js follows: the form, the focus and the caret stay. It would also drop a page Next.js is on its way to, so while a navigation started from the form has not arrived, the address is left (`src/instrumentation-client.ts` tells when one starts). To Next.js the page stays `_new`: Back brings it back as the server made it, empty, and the form then opens the entry that was made there instead (kept in the tab's memory). **Every new form has an address of its own:** `_new?n=<random>`, which the page sends a visit without one on to, so another new entry is another page, also after a full page load, and a reload is the same form.
- **What could not be saved** is kept in the tab under that form's own address, and offered there alone, when it is loaded again or Back leads to it: what is written in one new form is never offered in another, or saved by it. A reload in the middle of the first save can offer what was in fact made: saving it then goes to that same entry, and dropping it leaves the entry that was made in the list. A form with no entry leaves no note in the browser, having no page to say it on; one whose entry is made after it was left does, for what was typed after.

**„Afrita færslu“** (WR-10; `editor/server/copy-entry.ts`) makes a new entry with the text of another's saved draft, after what waits in the form is saved. The server reads the draft with the editor's session and brings it to the type's current schema as a save would; the browser sends the entry and a random key, never data. Files and linked entries stay the same ones. **A copy is always an unpublished draft** (Einar, 2026-12-29): it is made by `create_entry_with_draft` (§4.6) as any new entry is, so it has version 1, a slug of its own from its title, and nothing of its source's publication, versions, requests, dates, place in a manual order, activity or replaced drafts. It doesn't say what it was copied from. A single page can't be copied, nor an entry in the trash.

- **What is to be looked over** is recorded with the copy (`cms.copy_checks`; `editor/form/copy-checks.ts`): the title, every date, number and rich text with a value, at any depth, and what the module marks (`confirmOnCopy`, §5.2), each by its place and a hash of the value. Over 200, the fields they are in stand for them.
- **A place is open** while its row is there and the value at it still has that hash. So changing a value settles it with nothing sent, a colleague's change too, and putting the old value back opens it again. (The form follows this only for the places that were open as the page was read, since the page knows of the others a hash alone: one changed, read again and then put back is not named in the form, and „Birta“ asks about it.) „Á enn við“ deletes the row, and the form says it is settled only once the server has answered. The form names what is open over its fields and asks under each. Any other entry has none of it.
- It informs and holds nothing back: publishing asks first (§6.1).

**Publishing while the autosave has work to do** (2026-12-11). „Birta“ first saves what is waiting or being saved, and the request carries the version that save got back, never one older than the screen. If that save fails (an error, a conflict, a lost session), nothing is requested and the save's own notice says why. Edits made after the click are kept, on the screen and in the tab's copy, but not sent until the worker has decided the request, or for 30 s at most: a save during the commit would make it end `superseded` (§6.2). Leaving the page sends them at once, so nothing is lost, and the request may then end `superseded`. The button sends one request however often it is pressed (`editor/autosave.ts`, `prepareToPublish`).

**On the way out** (`editor/autosave.ts`, `flushNow` and `leave`). A tab that is hidden (a laptop closed, another tab chosen) sends what waits for the autosave's pause at once, and so does ⌘S. The browser asks before a tab is closed or reloaded only while something typed is not yet saved. None of these starts a second save beside one on its way or decides a conflict. Hiding a tab does not send edits held for a publish request; closing it does, as leaving the page does. **A closing tab sends its changed fields in a request that outlives it, by the same version rule. What is known not to have been saved is said to be lost at the next visit, and what is not known is said to be uncertain, with the exceptions below.** A note that is being written is no part of the draft and is saved only when its author asks: until then it is held in the tab's memory alone, by its editor and entry, so it is there when they come back from another page of the CMS, the browser asks before the tab is closed or reloaded, and signing out drops it, as does their moving the entry to the trash from its form (`editor/form/together/open-notes.ts`; decision 117).

- **The request** is `POST /t/<tenant>/save-draft` (`editor/exit-save.ts`), sent by a tab that is hidden or closed, with `keepalive`. It carries the top-level fields that changed since the version it names, since a browser lets such requests carry 64 KB in all; when they are more, the ordinary save is sent and may be cut short. From a new entry's form it carries everything written, and the key. **Guarantee.** It is a save like the autosave's: with the editor's own session, which must be of the user the form was opened for, in a tenant they are a member of, validated whole, and only over the very draft version it names, or, from a form that has no entry yet, as that entry's first draft. The server puts the fields into the draft it reads at that version; at any other it writes nothing, and the database checks the version again as it saves. Only the CMS's own pages may send it: a request from any other origin, another subdomain included, is refused, and nothing is read or written for it.
- **What was not known to be saved** as a page or a form was left is noted in the browser without content (`editor/left-unsaved.ts`: when, the last draft version the form knew the server held, and a digest of the document typed), under the user's id and the entry's, and signing out removes it. That version is the one its page was read at, or its own last save's that was answered; an unanswered save doesn't change it, nor does being shown a colleague's version. Each open form has a note of its own, which goes when its own save lands and not when another tab saves. Nothing is noted when the form holds only what the draft held already (a letter typed and taken away), unless a save of something else is on its way or was never answered. What the draft held is compared as a document, not as what the editor sees: a switch never set that is turned on and off again, a text stored empty that is typed in and cleared, and a letter typed and removed after a rich text's last heading, list, quote or image (which adds an empty paragraph) each leave a document that differs, so each is noted, and can be said to be lost though no words are missing.
  - **How it is decided.** The form that next opens the entry decides the notes and says each once, on the draft as it is read then and never as the page was rendered, which the browser may have kept from before the save landed. If that read fails, nothing is said and the notes are kept for the visit after. In order: the draft holds exactly what was typed, and nothing is said; the note is younger than 15 s, so a save may still be landing, and it is decided at the visit after; the draft is still at the version the form last knew, and it is said to be **lost**; anything else is said **not to be known**, since it may have been refused, or saved and changed since.
  - **What "lost" rests on.** It is said only by a form whose own text and what it knows the draft held come from the same place, a page's load or its own answered save, and only when a fresh read finds the draft still at that version. Nothing has then been saved since, so what was typed beyond it is not there. What was sent proves nothing.
  - **What is therefore said not to be known, and never to be lost,** though it may be: a copy the tab kept (§4.4), offered after a reload and left again, until a save of it is answered; a copy made in another version of the type, which can't be offered (one with a note is decided by its note; one from a new entry's form is said without a read, since that page has no entry to read); a new entry whose first save was not answered as made; and anything typed when somebody has saved since. For a draft that holds a key its type doesn't define (after code is rolled back, say), a closing save that did land is also said not to be known when its answer was lost, since what is stored is not the document the form digested.
  - What the same tab still has it offers instead of saying anything. An edit typed while another save was on its way can't be sent by a closing tab: the browser asks first, and the note says it. A tab the system ends without a word (a phone's, say) leaves no note. A new entry whose first save fails after the editor leaves inside the CMS shows no error: its text is offered only at that form's own address (Back).
- **A save whose answer never came** may have landed. When its retry is refused and the newer draft is the next version and holds exactly what was sent, it was this form's own, and no conflict is shown.

### 5.6 Media

**Guarantee.**

| Bucket | Read by | Path | Written by |
|---|---|---|---|
| `media-private` | Members of the tenant in the path (Storage RLS) | `{tenant_id}/{asset_id}/{filename}`, and `thumb/480.webp` beside it | Editors, into their own tenant's folder |
| `media-public` | Everyone | `{tenant_slug}/{asset_id}/{filename}` | The worker only |
| `delivery` | Everyone | `{tenant_slug}/releases/{N}.json`, `{tenant_slug}/current.json` | The worker only |

- **`media-private` is never public.** A file becomes public only when a release refers to it: the worker then writes a copy of it to `media-public`.
- **The public copy is the same picture without its metadata** (decision 82). It holds the image data, the colour profile and colour parameters, the pixel density, transparency, animation and the orientation, and nothing else: no EXIF, GPS, XMP, IPTC, comments, embedded thumbnails or second images, and nothing after the end of the image. What isn't on that list is left out, so an unknown kind of metadata is too. (It is no defence against data hidden on purpose in the compressed image or the profile, which are kept as they are.) No pixel is decoded or compressed again. The private original is never changed. A file the worker can't make such a copy of is refused before the commit (§6.2).
- **A public file never changes;** replacing an image makes a new asset. This was set aside once, by decision 82: in December 2026 the files published before it were replaced, at their own address, by their copy without metadata.
- **Uploads are JPEG, PNG or WebP, at most 20 MB, and PDF, at most 50 MB, for a module that takes documents** (decision 90). The server reads the file and derives its type, size and hash; the worker derives them again at publish rather than trusting what was registered. The `media-private` bucket takes all four types up to 50 MB, which is also the project's upload limit; the per-type limits are the server's, the asset row's checks and the worker's.
- **A PDF's public copy is its pages, without what the file says beside them** (decision 90). `apps/cms/src/lib/public-pdf.ts`, with pdf-lib (`@cantoo/pdf-lib`), and pdfjs (`pdfjs-dist`) as a second reader of the copy: every `/Metadata`, `/PieceInfo` and `/AF` removed, in nested dictionaries too; image and form XObjects, fonts, font descriptors and graphics states keep only how they are drawn, resource dictionaries only their kinds of resource, optional-content groups only their name; every JPEG image through the images' own copy (no EXIF, GPS, XMP, IPTC or comments); each page keeps only what it draws (its resources, contents, boxes, rotation, group) and links to an address passing §5.2's rule, with no references from a kept link; then the pages copied into a new document, which leaves behind the document's information and XMP, earlier versions kept in the file, document-level scripts and actions, attachments, forms, bookmarks and signatures. **Hostile input is bounded before it is read:** pdf-lib first reads the file in a worker thread of its own, ended after 8 s or 512 MB more memory, and a file of more than 2,000 pages is refused; only then is it read again to make the copy. pdfjs never reads the original: it opens the copy, which pdf-lib wrote, and must find the number of pages pdf-lib read. The worker parses a PDF only when it was registered as one in a module that takes documents. An encrypted file, or one whose copy pdfjs reads differently, is refused at upload and before the commit. The copy is what pdf-lib reads in the file; a file crafted to read differently in another viewer is published as pdf-lib reads it. **Not removed:** metadata inside images that aren't JPEG and inside fonts, colour profiles, and data hidden on purpose in what a page draws. A PDF has no thumbnail and no width or height.
- **Media are delivered at `https:` addresses only.** The one exception is a local stack, recognised by the worker's own Supabase address being `http:` on a loopback host, never by a setting.

**How the copy is made.** `apps/cms/src/lib/public-image.ts` follows the file's own structure and copies the parts on its list, in time and memory linear in the file's size. Before a commit, sharp must read the copy as the same picture (`privileged/worker/public-copy.ts`). It isn't a library's because the candidates looked at in December 2026 keep what they don't recognise. A wide-gamut profile is kept; an HDR gain map, which is a second image, is not, so such a photo shows as it does on an ordinary screen. Photographers are credited by the library's credit field, not by the file.

**Thumbnails.** One per file, at most 480 px, WebP, upright and without metadata, made by the CMS server from a file it has already identified, one at a time and within limits on pixels, memory and time (`apps/cms/src/editor/server/thumbnail-maker.ts`). A file registers whether or not its thumbnail can be made. Thumbnails are never published.

**In the editor and in preview** files are shown through short-lived signed addresses.

**Withdrawal.** **Guarantee.** A public file is deleted once no release still public refers to it (§7.2). Media that leaves a site is gone from public storage within two hours of the release that removed it, whether or not the tenant publishes again, as long as the tenant is active (decision 107, retention by expiry, on for every tenant since 2026-12-27). Copies in browsers, CDNs and search engines can't be recalled, and **no text in the editor promises that they are.**

**What a file says of itself, read at registration** (decision 116). `apps/cms/src/editor/server/alt-metadata.ts` reads one field of an image's XMP, IPTC's „Alt Text (Accessibility)“, the Icelandic text first: it becomes the file's default alt text, and a use's own where the editor has written none. **Credit, caption, title and description are never read or suggested.** `lib/pdf-text.ts` looks for text in a PDF, page by page within limits on time and memory; none on any page is said as a notice, with what it can limit. It informs, blocks nothing, and is no judgement of a document's accessibility.

**A file the library already has** is recognised before it is uploaded, by the SHA-256 the browser computes and `asset_list.sha256` under the editor's session. The editor is asked: use the one there is, or upload another copy. Nothing is merged or replaced. It is a help and no rule: where the hash or the read fails, the file is uploaded.

**Alt texts, one image at a time** (decision 116; `/t/<tenant>/assets/alt`, `editor/server/alt-round.ts`). The images whose use lacks an alt text (`image_use_list`), ten to a round: those on the site first, then the entries changed last. An answer is a text, „Skrautmynd“ or „Sleppa“, which writes nothing. It is saved in that use's place in the draft, by `save_draft` under its version rule, only while the place still holds the same file and still has no answer (`editor/server/draft-edits.ts`); a text also becomes the file's own where it has none (`fill_asset_alt`). **The session publishes nothing.** At its end the entries can be published together (below).

**One file in another's place** (MD-02; `editor/server/replace-file.ts`). Files never change, so „Skipta um skrá“ points the drafts that use a file to another file of the same tenant and kind. Each use keeps what is its own: its alt text or mark, and in a text its caption. The older file's caption and credit don't follow. Entries in the trash and published versions are left as they are, the older file stays in the library, and nothing is published. Each entry is saved by itself, and one that can't be is named. It is offered in a file's panel, and at an upload in the library whose name a file in some entry's draft has (but for the names a clipboard gives every picture). **A file of the same name is not an identical file:** the two are found and worded apart.

**Several entries published together** (decision 116.5 to 116.7; `editor/publish/several.ts`). Each entry is requested by itself, by the route and the checks of „Birta“ (§6.1), so one that is refused stops no other and is named with why. Entries whose only unpublished change is the one just made are chosen from the start; those with other unpublished changes stand in a group of their own, to be opened and read first. The result counts apart what is confirmed on the site, on its way, unproven and refused, from `publication_status` (§7.4): what is still on its way is never counted as on the site.

**The library** lists all of a tenant's files: search, filters, where each is used, name, alt text, caption and credit. It can also be seen by the entries that use the files (`asset_use_list`), the one changed last first, with no folders or tags to keep. An object in `media-private` that no file names is removed by the sweep after a day.

---

## 6. Publishing

### 6.1 Flow

```
Editor           CMS app (editor route)       Worker (privileged)                Postgres
  │ „Birta“ ──►  api.request_publish(entry, V) ─────────────────────────────►  request (RLS)
  │              trigger the worker (internal call, request id only)
  │                                    claim the request ──────────────────►  validating
  │                                    read the draft; version = V, schema current;
  │                                    strict validation; project it
  │                                    worker_commit_publish ──────────────►  one transaction (§6.2)
  │                                    build the release · media · pointer (§7)
  │                                    notify the sites · confirm live (§7.4)
  │ ◄── polls the status
```

**Guarantee.** An editor's request never runs publishing's privileged code. The route calls an internal endpoint with a shared secret and passes the request's id, nothing else; the worker trusts only what it reads from the database. A sweep every minute picks up whatever the fast path missed, so a worker that dies loses nothing.

**Asking first** (WR-17, WR-10; `requestPublishAction`). Before it calls `api.request_publish`, the route reads the saved draft at the version to be published, with the editor's own session, and looks it over with the editor's checks, two of them: a standalone „XX“ left where a fact was missing (`editor/publish/checks.ts`, a pure function of the data and the form's fields), and what a copied entry still has unconfirmed (§5.5). With findings it requests nothing and answers with where they are, and the editor is asked in a dialog; a request that names that very draft version as confirmed is then made as any other, and settles what the copy had open. A draft's data never changes within a version, and the worker commits only a draft still at the requested one (§6.2), so what was looked over is what would be published. **This is advice, not a boundary:** the database and the worker know nothing of it, it refuses nothing, and a request made any other way is published as always. A draft that can't be read, or whose open places can't, is answered as not sent, never published unasked. The open places are read before every publish, of an entry that was never copied too, so a failure of that read stops the request for any entry, as an unreadable draft does.

**A withdrawal at a chosen time** (TM-01; decision 113.1; `scheduled_withdrawal`, §4.6; migration `20270102100000_timed_withdrawal`). An editor says when an entry is to leave the site (`schedule_unpublish`), and nobody need be signed in when it does. The sweep, before it looks for requests to process, asks the database for the times that have come (`worker_fire_schedules`), and the database makes an ordinary `unpublish` request for each, in the name of whoever set the time.

- **Firing decides nothing. Guarantee.** The request goes the way of one made by hand, and its commit re-checks what it always checks (§6.2): the tenant is active, the requester is still a member, and the newest request wins. So an editor who has lost access withdraws nothing by a time set before: the request is `rejected` as it is made, so nothing ever counts on it as one on its way, the tenant's editors see it, and the operator is told. The worker can make no request that isn't a member's own waiting one (§4.5).
- **It waits for what is undecided.** While any request of the entry is undecided, its time stays and fires afterwards: so a time set by somebody who has since lost access cancels no colleague's publication, and a withdrawal by hand that ends up refused takes no waiting time with it. A request that begins in the same moment as the firing, and that the firing can't see yet, is the one case left: the newest then wins, as between any two (§6.2).
- **A publication at a chosen time** (`scheduled_publishing`, §4.6; migration `20270103100000_timed_publication`) goes the same way: the sweep makes an ordinary `publish` request, in the name of whoever set the time, for the version it was set for, and the worker validates and commits it like any other.
  - **The draft is locked from then until the request is decided or the time is cancelled. Guarantee.** A trigger on `drafts` refuses every change of it (`draft_locked`), whoever makes it, the worker and the CLI included: what is published is what the editor saw when they set the time. Cancelling opens it at once.
  - What a publish would be refused or asked for is asked as the time is set, while somebody is there to answer: what the draft lacks, its placeholders, what a copy still has open, and an entry it refers to that won't be on the site. The worker asks all of it again.
  - Of an entry with both due, the publication is asked for first and the withdrawal once that is decided. A draft that refers to an entry which is itself due or on its way waits for it, for ten minutes at most.
  - **One that is more than 24 hours late is not published** (`schedule_late`): the sweep was away, or the tenant suspended. The editor sees why on the entry.
- **One run fires what the worker takes in one,** three a tenant and ten in all, in turn. A request that isn't taken within the hour fails; a time waits for as long as it has to.
- **A late withdrawal still happens.** A time that passed while the sweep was away, or while the tenant was suspended, fires at the first chance. The editor is therefore shown the time that was set, told that the entry leaves within minutes of it, and never told that it is gone from anywhere (§7.4 says what was seen). Who set the time is not shown while it waits; a withdrawal that was carried out has its name in the history, as any other (§4.4).
- **It ends with the publication it was set for.** An entry that leaves the site by any other way has nothing left to wait for, so a later publication never meets an old time. A new publication of an entry that is on the site keeps it.
- **It holds nothing back.** The entry can be edited and published meanwhile, and any editor of the tenant may change the time or cancel it. The one who set it last is the one whose request it is.

### 6.2 The commit: the exactness guarantee

**Guarantee.** What was validated is exactly what is published. `worker_commit_publish` does all of this in one transaction:

1. Locks the request, the tenant, the entry and its draft.
2. Checks that the draft is at the requested version; if not, the request ends `superseded`. **The content is copied from the `drafts` row inside the transaction, never taken from a parameter.**
3. Checks that the draft's schema version is the one the worker validated against.
4. Re-checks authorization: the tenant is active and the requester is still a member. (A revocation within milliseconds of a commit can lose the race: accepted, decision 33.)
5. Checks every reference in the copied data, extracted afresh rather than read from `draft_refs`, which editors can write: entries of the same tenant that are published (or the entry itself), files of the same tenant not in the trash, each locked.
6. Inserts the revision: data, schema version, draft version, title, sort date and requester.
7. Moves the entry's publication pointer, and sets `first_published_at` if it is null, which locks the slug.
8. Marks the request `committed`, with its audit event.

**How it locks** (20261212090000_publish_entry_lock.sql). The entry is locked `FOR NO KEY UPDATE`, the draft `FOR UPDATE`. `save_draft` locks the draft and then, through its `draft_refs` foreign key, takes `FOR KEY SHARE` on the entry; with the entry `FOR UPDATE` the two deadlocked (2026-12-09, R19). `FOR NO KEY UPDATE` still excludes every other writer of the entry (a commit, an unpublish, trash, a slug change), and a save of the draft either commits first, so step 2 sees it, or waits for the commit.

**The same order for every writer of an entry** (20261221100000_lock_order.sql). A move, a trash, a restore, a slug change and an archive lock the entry `FOR NO KEY UPDATE` too, so none of them, queued on the entry, holds back a save's or a request's foreign key. A restore takes the tenant and its type's order lock before the entry, as a move does. A permanent deletion runs one at a time per tenant, and locks the referring entries' drafts that name the item before the item itself, so an autosave that holds such a draft finishes first. Two sessions with each order forced are in `tests/integration/src/lock-order.test.ts`.

**Before the commit** the worker validates strictly, checks the files the entry needs (each exists, is what was registered, and has a public copy, §5.6), and projects the draft as the build would. A draft that can't be projected is never committed, so what is committed is known to be deliverable. A type with a page of its own also needs a slug.

**Unpublish.** **Guarantee.** The same locks and checks. It is **never refused because other entries refer to the entry: withdrawal takes precedence,** and in releases such a reference becomes `null`. (Publishing new content that refers to an unpublished entry is still refused.) A repeat unpublish with nothing to withdraw ends `superseded`. An older publish can never overwrite a newer withdrawal.

**The newest request wins** (decision 108). **Guarantee.** Of an entry's requests, the newest by `requested_at` (when its transaction began), then by `id`, decides, whatever order the worker commits them in, and every reader orders them the same way (the editor's status, the withdrawal's checks, §7.4). A publish or a send again ends `superseded` (`newer_request_id`) when a newer request of any status exists, as before; an unpublish ends so when a newer request has committed, so that a withdrawal is never lost to a newer publish that is later refused; one that commits first is overtaken by the newer one when it commits. So the entry's state is always the one its newest committed request asked for. A send again is also ended by an undecided unpublish (below), which its dating makes the newer of the two.

**Send again** (decision 107; `send_again`, §4.6, on for every tenant since 2026-12-28; migration `20261220170200_send_again`). **Guarantee.** `worker_commit_redeliver` takes a part of a publish's commit's locks, in the same order: the request, the entry and the tenant, never the draft, which it doesn't read. It re-checks authorization as that commit does, and the switch with it (`rejected`). It commits only while the entry is published at the draft version the request names; otherwise it ends `superseded`. **It writes no revision and changes neither the publication pointer nor a publication time:** it names the published revision on the request, and the next release links it. A newer request for the entry decides.

- **A withdrawal always wins.** Besides a newer one, an unpublish that is still undecided ends a send again whatever their times: otherwise a send again could commit first and be the entry's latest committed request, which the withdrawal's checks go by (§7.4).
- **It never cancels a publish.** The publish's commit ends any publish that has a newer request. So a send again is refused while a request of the entry is undecided. Nothing is lost: a publish on its way delivers the entry. A publish or a withdrawal that began just before and isn't committed can't be seen, and must not count as the older of the two: so the trigger dates a send again (`requested_at`) five seconds back, longer than an editor's statement can run (3 s), and refuses it (`in_flight`) while the entry's newest request is younger than that (migration `20261221110000_send_again_dating`). A request it didn't see therefore began after its date, by seconds, and decides; one it saw is older. No tie with a send again is possible, so `id` never decides between them. The request locks the entry as the commits do (`FOR NO KEY UPDATE`), which holds back no other request and no save.
- The worker validates nothing for it: there is no draft in it. The build projects the published revision, as it does for every entry, and an entry it must leave out fails its delivery as after a publish.

### 6.3 Request states

`pending` → `validating` → one of `committed`, `failed_validation` (with the fields at fault), `superseded`, `rejected` (authorization failed at commit), `failed`. A request whose worker died is claimed again after 5 minutes. It ends `failed`, for good, after 5 attempts or an hour, and the platform admin is alerted.

---

## 7. Delivery and site integration

### 7.1 Releases

**Guarantee.**

- **One bundle holds all of a tenant's published content,** read in one consistent snapshot. It is built from the committed state, not from a request, so a later release always supersedes an earlier one and requests close together share a build.
- **One build at a time per tenant.** A request committed during a build is picked up by the same worker, which builds again, at most three times and only with time left in its run (decision 78). The sweep is the backstop.
- **The switch is atomic.** The worker writes the bundle, reads it back, then writes the pointer. A site never sees half a release.
- **The pointer never moves backwards.** Before it writes, the worker checks that its release is still building and that no newer one is delivered or named by the pointer, and it writes no pointer once 270 s have passed since the build began. A pointer already written is never repaired by writing an older one. There is no rollback of a tenant: an entry is rolled back by restoring a revision and publishing it.
- **Withdrawal always wins.** An entry is in a release if and only if it is published and not in the trash, in the database, when the release is built. No fallback can add one.
- **One failing entry doesn't block the tenant, and the fallback fails closed.** If an entry can't be projected, its projection from the previous release is reused only if it came from the **same revision** and everything it refers to is still allowed. Otherwise the entry is left out and its page answers 404. Either way the platform admin is alerted and the editor sees „delivery failed“, never „live“.
- **A release records what it read and what it changed** (decision 107). The snapshot reads, in the same single statement as the content, the version of each referenced file's details and of each type's manual order, and those versions are stored on the release (`inputs`) from that statement's result. Before the pointer is written, the worker records every entry whose delivered record differs from the previous delivered release's: added, changed or removed, with its new content hash (`release_changes`). A release whose changes can't be recorded is not delivered. **Only a delivered release's record counts.**

**The build:** published revisions → upcast → validate → project (references to addresses and summaries, internal fields removed) → publish new media without its metadata (§5.6) → write and verify the bundle → record what changed → write the pointer → mark delivered → notify.

**Versions of shared state** (decision 107). A file's details and a type's manual order reach a site with a release and belong to no revision, so each carries a version, raised by trigger in the transaction that changes it (§4.3): `assets.details_version` and `type_orders.version`. Because the snapshot is one statement, a change is either in the release with its version, or it is not and its version is above what the release recorded. So "the saved version is at most what a delivered release recorded" means exactly that the release read it. A pending mark beside each version says since when a change has waited; the worker clears it once a delivered release has read that version, and it decides nothing. A file's own alt text is on no site (below), so a change to it alone raises the version, which guards the undo, and marks nothing as waiting; `assets.details_shown_version` then keeps the last version a site had reason to read, which is what `asset_publication` asks a release for. A release built before these records has none, which reads as unknown. **What a release could not carry it doesn't claim:** an entry served from the previous release's projection (the fallback above) keeps the file details that projection had, and one left out carries none, so the files those entries use are recorded apart (`inputs.left_out`), and a change to them stays pending: its pending mark stays set, and the editor sees it as not seen on the site (`unconfirmed`, §4.6). The proofs of §7.4 are opened from these records. **Since 2026-12-27 every tenant has automatic releases** (below, decision 109): a change to a file's details, and a move, reach the site by themselves within about two minutes. Should `shared_releases` be taken back (the row for all tenants, and any row for a tenant, deleted), the tenants go back to the earlier rule: a file's details with its next release, a move as §5.1 says.

**Automatic releases** (decision 107; `shared_releases`, §4.6, on for every tenant since 2026-12-27 by decision 109; migration `20261220130000_auto_releases`). For a tenant whose switch is on, the sweep also builds a release when shared state is pending: a file that a published entry outside the trash uses, or a type's order, at a version above the one the latest delivered release recorded (or that it has no record of), and marked as waiting since it was changed.

- **When:** 30 s after the tenant's last such change, or 120 s after the first one still waiting, and at least 60 s after its latest release began. The numbers are constants of the sweep (`sweep.ts`).
- **What lists nobody:** a file no published entry uses, and a version the latest release tried and left out (`left_out`), whose entry has its own alert.
- **A failed build** is tried again on the usual schedule; a change made after it may build at once.
- A move is found by this rule alone since the cleanup (§5.1): the selection reads nothing of the audit log. A publish that builds first carries whatever was waiting.
- `housekeeping_off` works the same way: where it is on, and `retention_expiry` too, the tenant isn't listed for a housekeeping release (§7.2). Both are on for every tenant since 2026-12-27. The hour's alert for an unconfirmed withdrawal doesn't depend on that listing (§7.4).

With no switch on, the selection lists the tenants that the one before decision 107 listed, except a tenant listed only for a move: since the cleanup a move waits for its switch like any other shared change.

**Which of a file's details a site receives** (local, 2026-12-20: `release-record.integration.test.ts` changes each in turn and compares the bundles). An image field delivers the file's focal point, caption and credit; its alt text is the use's own, never the file's default. An image in rich text delivers none of them: its alt text and caption are the block's own. So a change to the default alt text alone changes no bundle, and asks for no release (migration `20261231110000_image_use_alts`).

### 7.2 The bundle and the pointer

```
releases/{N}.json
{ "format": 1, "tenant": "…", "release": 42, "generatedAt": "…",
  "entries": { "news": [ { "id", "revisionId", "contentHash", "slug", "title", "sortAt",
                           "firstPublishedAt", "lastPublishedAt",
                           "schemaVersion", "data": { …projected… } } ] } }

current.json
{ "format": 1, "tenant": "…", "release": 42, "bundle": "releases/42.json", "generatedAt": "…" }
```

**Guarantee: the contract with sites.**

- **`contentHash`** covers everything a site receives for the entry, resolved media addresses and summaries of referenced entries included. Whatever changes what the site receives changes the hash. The worker computes it; a site only echoes it.
- **Format 1 only grows.** New fields are optional for readers. A breaking change is a new format, written beside the old one until every site has moved.
- **The pointer's fields are also written as the object's metadata, in the same upload,** so the two can't name different releases. Sites read the release from there (§7.3).
- A bundle is immutable and cached for a year. The pointer is sent with `max-age=30`, which only browsers honour: Supabase's CDN keeps the old pointer for up to about 53 s after a write (§11.1).
- **Order.** A manually ordered type is listed in the editors' order. Other types are in no promised order. An order isn't in any record, so a move changes no hash.

**Retention.** **Guarantee.** Only the current release stays public, and the one it replaced for at most two hours: that one is deleted an hour after its successor was delivered once every active site has confirmed something newer, and two hours after it regardless, with the public media only deleted releases used. The history stays in the database. (Decision 107, stage 3b, on for every tenant since 2026-12-27 by decision 109; until then only the current and the previous release stayed public, and the one before the previous was deleted an hour after a release.)

**Housekeeping release.** **Guarantee.** Withdrawn content leaves public storage with the release that held it, within two hours of the withdrawal's release ("Retention" above); no further release is built for it. The hour's alert for a withdrawal still unconfirmed has a listing of its own (§7.4). Expiry runs for a suspended tenant too; what suspension stops is building, so a withdrawal whose release was never delivered stays public until the tenant is active again. (Decision 107, stage 3c, on for every tenant since 2026-12-27 by decision 109, replacing decision 51's housekeeping release: until then, when a release withdrew something the sweep built the next one at once, so that the release still holding the withdrawn content became the one deleted.)

**Retention by expiry, how it works** (decision 107; switches `retention_expiry` and `housekeeping_off`, §4.6, on for every tenant since 2026-12-27; migration `20261220150000_retention_expiry`). The switches are on through a row for all tenants (`tenant_id` null), so taking one back means deleting that row (and any row for a tenant); then the tenants go back to the earlier rule and, for `housekeeping_off`, to its housekeeping release, without a deployment. Bundles and files already deleted don't come back. A release is deleted by itself, without a newer one having to follow:

- **When:** an hour after the next newer delivered release, once every active site has been confirmed on some release newer than the deleted one; and two hours after it regardless, with an alert for each release and site not confirmed (`release.expired_unsettled`), every one recorded, and **one email per site and outage** (Einar, 2026-12-21): the email's incident is the site and the last release it confirmed (`worker_sites_last_confirmed`, migration `20261221120000_expiry_alert_per_outage`), so a site that confirms nothing newer is emailed once however many of its releases go, and again only after it has confirmed one. Every such release is still marked for the site, and `release_expiries` keeps its row. The alert comes before the mark, so a worker that stops between the two raises it again on the next claim, and the email isn't sent twice. The latest delivered release and a building one never expire. A failed release follows the same rule. A tenant with no active site waits for nobody.
- **Its files** go by today's rule: only those that no release still public refers to.
- **The dry run.** When the new rule first names a release, of any tenant and whatever its switch, the sweep records it in `release_expiries`: the release and its successor, when and why, the sites not confirmed and the files it would delete. It is logged then, once, and never again. A failure to record is logged and changes nothing.
- **What is still asked of a deleted release.** A retry of the latest release, the checks of entries published before their site, and the proofs (§7.4) compute a module's checks from the release before it, too. So before that release's bundle is deleted, the ids, slugs and dates of its entries are stored on its row (`kept_entries`), which is all such a check can see. Should nothing have been stored, a withdrawal is checked as its own delivery stored it, and a check that needs the missing release fails. None is ever confirmed without it. Storing them is tried three times; then the platform admin is alerted (`release.entries_not_kept`) and the release is deleted all the same. An entry deleted for good is taken out of what is stored.

One bundle per tenant is adequate up to a few hundred entries.

### 7.3 What a site does

The SDK (`packages/sdk`) does most of it; `apps/demo-site` is the reference, and the steps are in [operations.md](operations.md), section 2.

**Guarantee: a correct integration.**

1. **It reads the release from Storage's uncached origin route,** which the SDK derives from the Supabase delivery address (`…/storage/v1/object/public/delivery`; never a proxy or another domain), with the fetch cache tagged `cms` and an hourly expiry, then the bundle the release names.
   - **If that read fails, it throws. It never falls back to the CDN's copy,** which could name an older release and bring back something withdrawn. The same goes for metadata that is partial, or names another tenant or path, and for a bundle of another release.
   - Only a pointer with no metadata at all (written before this scheme) is read through the CDN, and never to a lower release than that server has already seen.
   - Every read gives up after 10 s.
   - It is never `no-store`, which would make routes dynamic.
2. **Its revalidation route verifies the signature** (HMAC-SHA256, a timestamp within 5 minutes) and then expires the tag **at once** (`{ expire: 0 }`). A replay within those minutes is accepted as harmless (decision 50.5). The answer says `pointer: "origin"`, which tells the worker the site doesn't wait for the CDN.
3. **It renders an entry marker wherever it renders an entry,** inside the component that renders the content and from the same object, never in a layout. It renders no raw, hand-written markup around markers, which could mislead the check (decision 36). It also renders the release marker in its root layout, which is diagnostic only.
4. It allows the `media-public` host for images.
5. It implements preview (§7.5).

**The SDK supports the Next.js majors that Litljómi's sites use,** currently 15 and 16, whose `revalidateTag` signatures differ.

**Independence from the CMS.** **Guarantee.** A site reads only Storage, so an outage of the CMS or the database changes nothing on it but preview. A read that fails is never cached and never rendered as empty or partial content, and a deployment fails rather than go out empty.

**When Storage itself is down** (measured 2026-11-16 and 2026-12-03): pages already rendered keep serving. Right after a publish, a rendered page on Vercel keeps its last good version while a page never rendered answers 500 until Storage returns. If Storage hangs, a request waits about 10 s instead of the host's own limit. Giving up the CDN fallback was accepted for the certainty that nothing withdrawn returns.

### 7.4 Publication states and what proves them

**Guarantee. Success is never shown before its proof exists.**

| State | Proven by | The editor sees |
|---|---|---|
| **Requested** | The request is committed | „Í birtingu…“ |
| **Committed** | The commit of §6.2 | „Í birtingu…“ |
| **Delivered** | The bundle and the pointer were written and read back | „Í birtingu…“ |
| **Revalidated** | Each active site verified the webhook, expired its cache and answered 2xx | „Bíður eftir vefnum“ |
| **Live** | Every page check the module declares passed, and every public media address of the entry answers 200 | „Birt á vef“ |
| **Delivered, nothing checked** | Revalidated and media reachable, but the module declares no page for this kind of content | „Birt, ekki staðfest á vef“ (unpublish: „Tekið af vef, ekki staðfest á vef“) |
| **Published before the site, not checked yet** | Delivered before the site was connected; the sweep hasn't checked it there | „Bíður athugunar á vefnum“ |
| **Published before the site, not checked** | As above, and the sweep's checks ran out | „Birt, ekki athugað á vef“ |

**After a request that ended before its commit** (refused, failed or superseded) the view shows that request, which says nothing of the site. The editor then reads the last committed one through `entry_history` (§4.6), in the same columns, and decides what it means by the same rules (`editor/publish/status.ts`), when the page opens and after a refusal on it (decision 111.4). When the view shows a committed request, the two say the same of the site.

**A send again** (§6.2, refused until its switch is on) goes through the same states as a publish, is proven by the same checks with the entry's current content hash, and is retried and alerted the same way. One that ended `superseded` changed nothing, so `publication_status` shows the request beside it. `content_requested_at` there is when the content was asked to be published, which a send again doesn't change. Its own date, five seconds back (§6.2), shows only in the console's list of requests: the publication history reads revisions, of which it writes none, and the audit log and the activity record keep the real time.

**What a check proves.** **Guarantee.**

- `present`: the page answers 200 and holds an entry marker with the entry's id **and the new content hash**. A newer release marker, or a page partly from cache, can't satisfy it.
- `absent`: the page holds no marker for the entry. The entry's own page must also answer 404; any other page must answer 200. A page that can't be scanned to its end never passes.
- An unpublish is live when all its `absent` checks pass.
- „Revalidated“ is not „live“: the first response after the cache is expired may still be the old page.
- An entry nothing checks is never shown as live or as withdrawn. It isn't a failure either: nothing is retried and nobody is alerted. One exception: an unpublish of an entry no delivered release ever held is confirmed, because nothing was on a site to withdraw.
- **The worker's requests to a site are bounded.** Webhooks and page checks go only to the site's recorded address and to root-relative paths on it, follow no redirect, time out, and read at most 5 MB of a page.

**Limits.** Live proves that the declared pages render exactly this version and that its media is reachable. It doesn't prove how the page looks, or that other entries' pages showing this entry's title have been refreshed. A site behind deployment protection can't be confirmed.

**Delivery order.** **No site is notified before the release is recorded as delivered.** The worker then waits until the origin route names the new release, typically within 0.1 s and at most 10 s, then notifies every site at once and checks it, about every 3 seconds for up to 60. When the first check misses, it looks again after about 0.5, 1 and 2 seconds, as far as the site answers quickly enough for that: the same checks, which can confirm sooner but never count towards a resend. A site that still reads the CDN (an SDK before 0.3.0) is notified again once the CDN serves the release. If the origin route doesn't name the release in time, or the pointer has no metadata, the worker waits for the CDN first, up to 120 s after the write. A site can be slow this way but never shown as live without proof.

**Resends.** If a page still shows the old content, the worker sends the webhook again within the same minute: at most 3 times per site and delivery, at least 10 s apart, counting only a miss seen on a poll that began 2 s or more after the last notification. For a site that reads the CDN, the notification after the CDN wait is the first of the three, and the next waits until 31 s after the pointer was written. On the CDN-first path every site gets one, not before those 31 s; on a sweep's retry and on a withdrawal's re-check there is one, at once (decisions 48 and 77). A resend makes the site read the current pointer again, so it never takes a site back.

**Retries.** **Guarantee.** A delivery that fails is retried after 1, 2, 4… minutes for 24 hours. Then the platform admin is alerted and the editor sees that delivery failed. A newer release replaces pending work for older ones, with one exception:

**An unconfirmed withdrawal is checked until it is confirmed,** even after newer releases. **Guarantee.** While the entry's latest committed request is still that unpublish, the sweep keeps running its checks against each site that hasn't confirmed, until they pass or the retries run out. Publishing the entry again stops them, without an alert. If a site is still unconfirmed an hour after the withdrawing release, the platform admin is alerted once and the editor sees that the withdrawal isn't confirmed. These checks never hold back the housekeeping release or retention.

That alert has a source of its own (`worker_unconfirmed_withdrawals`): the sweep raises it at the hour for every active tenant whose latest release withdrew something, whether or not a housekeeping release is due, and marks it on the delivery, also for a site with no record of the release, when an earlier one reached it. The editor's words come from the stored withdrawal and the time, not from the housekeeping release.

**An entry published before its site was connected** (or before a second site was added) was never checked there. Once the site has accepted the tenant's latest release, the sweep checks such entries, 10 at a time, with the same proof and against the release the site reads. Nothing is published again. After 10 misses or 24 hours the entry is shown as not checked, and the platform admin is alerted once for the site. An entry whose delivery went missing on a site that already had deliveries, and an unpublish made before the site was connected, stay „live not confirmed“.

**What a release changed is proven too** (decision 107). A release changes entries nobody asked to publish: a caption reaches every entry that shows the file, a title every entry that refers to it. So once a release is delivered, the worker opens a proof on every active site for each entry the release changed (`release_changes`), whatever caused it, and for each manually ordered type whose declared sequences it changed. **The editor's status reads the entries' proofs per tenant, where the switch `status_by_content` is on** (stage 2b, on for every tenant since 2026-12-27; `api.publication_status.content_proof`); elsewhere the states above come from the request and its delivery alone, as before. Where it is on, „Birt á vef“ also needs the newest content a later release gave the entry to be proven on every active site first delivered to by that release or earlier: until then the entry reads „Bíður eftir vefnum“, pending on the sweep (neither button waits, and nothing counts as waiting to be published), and „Ekki staðfest á vef“ once its proof ran out. A delivered release's changes are always recorded before it is delivered, so none is unknown; a release built by code from before stage 1 records none, and is passed over. Order proofs are read by no entry's status; `type_order_publication` reads them for the line after a move (§4.6). (A module that declares a page for a type that had none, as `demo` does for its partners, gives that type's entries the live check and the states of any other.) A failure here is logged, no webhook is sent for it, and nobody is alerted.

- **The entries of the release's own requests** are proven by its delivery, in the same time as before: once the delivery has recorded its own outcome, each entry's outcome is recorded on its proof. While the delivery will still check an entry, nothing else does.
- **The second look.** Such a proof repeats the delivery's own look, so at least five minutes later the sweep fetches the published entry's pages once, by itself, and records what it saw beside the proof, with one retry. It never changes the proof: it is the evidence of whether the proofs can be trusted, and it takes only what the checks below leave of the ten.
- **Everything else is checked by the sweep,** at most 10 a minute, once the site has accepted the tenant's latest release, and with the same proof: the module's checks, computed at that moment from the release the pointer names, the entry's hash, and its media. A removed entry is checked by the checks stored when it was removed.
- **Order.** A declared page proves it only when the page answers 200 and was read to its end, every marker on it is of an entry the release holds, and the markers of the type's entries, in document order, are exactly the declared sequence. Repeats directly after each other count once; the same entry anywhere else twice fails. This proves document order; that a visitor sees the same is the module's assertion.
- **An older proof never overwrites a newer one.** A proof names the release it is about and only moves forward. A result is recorded in one statement, and only while the proof still names the release and the hash that were checked.
- **The end.** Misses follow the schedule below; ten, or 24 hours, end a proof as unconfirmed. A proof whose content the site's release no longer holds counts as a miss too, an hour apart, so that none is checked for ever. A check that can't be made (a release that can't be read, a module that throws) is a miss, never a confirmation, and an entry no page is checked for is recorded as such.
- **An opening that is lost heals.** A release is marked once all its proofs are opened (`proofs_opened_at`); without the mark nothing is known of what it left unproven. Opening a release also opens what earlier ones should have, and the sweep opens a tenant's latest release that has no mark 420 s after it was delivered.
- **A send again changes no content,** so it opens no proof, and one already made stands: the same hash seen again is no new evidence. A proof of that content that had run out starts over once (`worker_prove_again`), when the release's proofs are opened, and the sweep makes it. One still being tried keeps its schedule and its count, so that sending again can't keep a failing page from ending as unconfirmed. If the delivering process ends before that, the release has no mark, and the sweep does both.
- **No site, no proof.** A tenant without an active site gets none, and that proves nothing. `site_entry_checks` stays as it is for entries published before a site was connected.
- **What a proof can't tell.** These read as they do with no fault on the site. A site switched off and on again: a proof older than the entry's newest change reads pending there; the tenant's next opening brings it up to date when the change is among the hundred releases it looks back over, and a change further back is never opened for that site again, so the entry waits until a release changes it. A site that never accepts the latest release: what that release changed reads „Bíður eftir vefnum“ for as long as that lasts, and the delivery's own alert says why. Ten checks that couldn't be made end a proof unconfirmed, though the site may be right. A page that shows one entry twice, once with old content, passes when any of its markers carries the new hash: confirmed means the page holds the new content, not that it holds no old copy. A declared page that shows a type's entries twice fails its order for good (`entry_repeated`); such a page must not be declared. Proofs only the sweep made get no second look: the sweep's look is the one every live check makes. A second look whose module throws is recorded `missed`, so it reads as a disagreement. A removed entry whose opening was lost, healed by a later release, ends `unconfirmed` though the site may be right. An order that stays the same isn't looked at again for each release: its row moves forward and keeps `confirmed`, so its release number says "unchanged since", not "seen at this release" (`checked_at` says when it was seen). After a restore, what the backup's records name is looked for as it was ([operations.md](operations.md), section 7).

**A publish still unconfirmed after an hour is mailed to its editor** (decision 113.3; where the switch `publish_mail` is on, §4.6; the rules every such mail keeps are in §4.4). The sweep asks the database for the committed publishes that are still their entry's newest request (§6.2) and whose commit is at least 60 minutes and less than 3 hours old, and gets `publication_status`'s own columns for each (`editor_mail_due`, which the tests hold to the view). The database lists only those whose state calls for a mail, before it applies its limit, and takes the tenants in turn, each from its oldest: so neither publishes that were confirmed nor one tenant's many mails keep another's waiting. The worker reads them with the editor's own code (`displayState`), so mail and page say the same. The mail goes when the site has not confirmed that publish's own delivery, while the system still tries or after it stopped. It names the entry by its published title and the site by the tenant's name, says what the system does, and links to the entry in the CMS; it promises nothing of browsers, CDNs or search engines. **Once more, when that same publish then reads „Birt á vef“,** within 72 hours of its commit and only if the first mail went out. No mail for a state that is final and no failure of that delivery (no site, nothing checked for the type, an entry published before its site was connected, content a later release gave the entry), for a publish refused before its commit, for a send again or a withdrawal, or once a newer request of the entry exists. A sweep that was away for more than two hours leaves the publishes of that time without the first mail: the upper bound is what keeps a state that changes later from mailing about old publishes.

**A withdrawal by a time that did not go through is mailed to whoever set the time** (decision 113.3; the switch `publish_mail`; `editor_mail_withdrawals_due`): that it could not be carried out, or that the site has not confirmed it an hour after its commit. One mail for each, and none when it is later confirmed. None of one that was refused, because whoever set it had lost access or the tenant was suspended just then: the editors see it, and the operator is alerted. Nothing is mailed of a withdrawal asked for by hand.

**So is a publication by a time that was refused or failed** (`editor_mail_publications_due`), with the draft's title and where to see why. One that was committed and that the site hasn't confirmed has the publish's own mail.

**An answer to a shared preview is mailed to the person who made the link** (decision 113.3; the switch `publish_mail`; `editor_mail_answers_due`): that one came, for which entry, and the way to it. One mail an answer, within three hours of it. **Nothing the reader typed is in it,** nor what they answered: whoever has the link decides those words, and the mail is ours.

**Failures are shown plainly:** validation failed, delivery or revalidation retrying, delivery failed for this entry, live not confirmed. The exact rules are in `apps/cms/src/privileged/worker/` and `api.publication_status`.

### 7.5 Preview

**Guarantee.**

- **Minting a token is the authorization check for preview,** and there are two ways to one: an editor's own access, and the key of a shared link („Deila forskoðun“, below), which gives a token for that link's frozen copy alone. For an editor, the token route verifies the editor's session and reads the entry **with the editor's own access, under RLS**. Only then does it mint a token with the site's preview secret, for one tenant and entry, valid 10 minutes. **An editor's token covers that entry's draft as it is saved at the time of each request, later saves included, until it expires** (decision 96), and a link's token covers the link's frozen copy, whatever is saved later; the draft version in it only records what it was made from. An editor of one tenant can't obtain a token for another's, and editor routes never see a preview secret. The route accepts POST only.
- **An unfinished draft is previewed with its gaps marked; one with anything else wrong is not** (decisions 113.2 and 117.8). A gap is a text, a rich text or a picture that publishing requires and the draft lacks, inside groups and lists too, and the title or the still that a video lacks: a text gives „[Vantar: Titill]“, with the field's own label, and a picture a plain grey frame. Nothing else is filled and nothing written is changed: a missing date, number, choice, link, video or reference, or a value that is there and won't do, is refused by its field, as a refused publish names it, and no token is minted. The token route and the preview endpoint judge by one function (`privileged/preview/draft.ts`), whose last word is the publish validator's, so neither accepts a draft the other refuses. The endpoint judges the draft on every request, so a later save that doesn't pass is refused, and shown again once it does.
- **The marks are the preview's alone, and publishing is as strict as without them.** They are put into the projected form while a request is answered, and are never in a draft, a revision, a release, the search text or a proof. No code outside `privileged/preview/` may import what makes them (lint).
- **The preview endpoint returns only what its token covers:** the published content overlaid with that one draft, projected like a release, with media at short-lived signed addresses; and, of that entry, its page's address in the CMS, its gaps, and which of its places are text. For a link's token the page's address and those places are left out: somebody outside gets no address in the CMS and no „Breyta“. **Responses are never cached.**
- Preview is a site's only live dependency on the CMS, and only in draft mode.

The editor opens the preview in a new tab that has no access to the one it came from. **Guarantee.** The site verifies the token before it turns on draft mode, and follows only a validated path on itself. It redirects to the entry's own page, or the first page its checks show it on, or the home page; or to another page the editor chose, which the token route takes only when it is exactly one of the pages the module declares for that entry: its own, and those its checks show it on in this preview, which is the delivered release with the draft in it (`lib/preview-pages.ts`).

**The pages offered beside „Forskoða“** are computed by the same function over the type's published entries, which the editor's page reads with the editor's own session (`editor/server/preview-pages.ts`), and again when the entry's saved date or its published version changes. While a publish isn't delivered yet the two can differ: the route then refuses the page with those the entry is on, and the editor says so and offers them instead.

**„Deila forskoðun“** (PP-01; the switch `shared_preview`, §4.6; migration `20270104100000_shared_preview`). An editor makes a link in the entry's „Meira“ and sends it themselves to somebody without an account. It opens a page of the CMS with the editor's question, the way to the preview, and „Í lagi“ or „Þarf að breyta“ with a comment. It is one entry, for seven days, and closed at any time. Publishing never waits for an answer.

- **The key.** 32 random bytes, made on the server and given to the editor once, in the address; the database has only its SHA-256, which no editor can read. The address is `/shared-preview#<key>`: a fragment is sent to no server and is in no log or `Referer`, and the page puts the key in the body of a POST. Neither the key nor what a reader types is logged. A lost key is replaced by a new link, which ends the old.
- **The copy.** The database freezes it from the draft itself, under the entry's lock and at the version the editor had on the screen; no content comes from the caller. A later save changes nothing in it until an editor chooses „Sýna nýjustu útgáfuna“. It is judged, marked and projected by the same functions as every draft. An entry never published gets its temporary address (below), since its slug would follow a later title.
- **A shared link opens nothing but its copy, and only while it is open.** A token made from a link carries **the link's own id** where an editor's carries the entry's. The endpoint asks first whether the id is a link's; if it is, it serves that copy or refuses, and never goes on to the entry. Whether the link is open is asked of the database at every request (`worker_shared_preview`), the endpoint's included, so that closing a link stops an open preview at its next request.
- **A link works only while** it is not closed, its seven days are not over, the entry is not in the trash, the tenant is active, the switch is on, and the person who made it is a member of the tenant. Anything else, and a key there never was, gets one and the same answer.
- **A GET does nothing.** The page is the same for everybody and reads nothing by itself, so a program that opens links learns nothing and answers nothing. Its three routes (`/api/shared-preview/read`, `open` and `answer`) take a POST with a JSON body from the CMS's own origin alone; no session is needed or read there, and nothing is cached. The page sends no referrer and is kept out of search engines.
- **An answer** is to the copy the reader had: one to a copy replaced since is refused, and the reader asked to look again. It has a name as it was typed, which proves nothing, and the editor says so. It is shown as plain text, and says when the draft has changed since. At most 20 to a link. Answers stay with the entry until an editor removes them, or it is deleted for good.
- **A link proves access, not who somebody is:** it can be forwarded. Pictures already handed out, at addresses that live ten minutes, outlive a link that is closed by as much, and what a browser has already drawn stays drawn.
- **A site on an SDK older than 0.5.0** may show its published page in place of a preview that has ended after a deploy (below), which an outsider can't tell from the draft. So the switch goes on for a tenant only when its site runs 0.5.0.

**A hand-ordered entry not published yet** is previewed first in its list, where a new one goes. One moved elsewhere before its first publication has its own place once it is published.

**An entry with no address yet** has a temporary one in its preview, `forskodun--<id>`, where its type has a page of its own. It is computed, never stored, and can't be another entry's: the database refuses two hyphens together in a slug. Once the entry has its real address, a tab still at the temporary one finds no page, and „Forskoða“ opens the new one.

**What publishing checks outside the validator** (§6.2) doesn't stop a preview. A reference to an entry that isn't on the site gives what a release gives for one: nothing, and a link in a text becomes plain text. The reference's field says that the entry isn't published. A chosen picture whose file can't be used is left out, unmarked.

**When a preview can't go on** (SDK 0.4.0). A preview that has expired, or that the endpoint refuses (a bad token, an entry that is gone, a draft with something wrong that can't be marked), sends the browser to the site's preview route, which says on a page of its own that the preview has ended. That changes nothing by itself: every open tab says the same, and once a draft that was refused is put right, its page shows it again (at the page's own address or by a new „Forskoða“; a reload of the notice only repeats it). The page's link leaves the preview (draft mode off, the token deleted), and the site is then as any visitor sees it. The published page never stands in for a preview the editor hasn't left, on a site with SDK 0.5.0 and its `CmsPreview` also after a deploy (below). A failure that may pass (a 5xx, a timeout, no connection) fails that page, and a reload tries again. **One case is left:** a browser holds one preview per site, so opening a second entry's preview turns an older tab to that one. On a site without `CmsPreview` there is a second: deployed while a preview is open, it may show its published pages there until a new one is opened. A site on 0.3.0 fails on every page instead, until the token expires.

**In the preview itself** (SDK 0.5.0; `CmsPreview` in the site's root layout). A small bar says that it is a preview, how many gaps are left, leads from one to the next, and leaves. By a text that is pointed at, tapped or reached with the keyboard stands „Breyta“, which opens the entry in the CMS in a new tab, at that field.

- **How a text knows its field.** The endpoint names the places in the previewed entry that hold text a visitor reads; the type decides it, never the shape of a value (`privileged/preview/site-places.ts`). A field with a `format`, and a text that is only an address or a number, are left out, since a site may compute with those. The SDK puts an invisible mark at the end of each such text: a fixed prefix and 32 bits made from the field's path, in U+200C and U+200D, the only invisible characters that take no width under letter-spacing in every engine. It marks nothing in a release, another entry, an entry's own title, slug or hash, or an image's texts. A mark is no reference and no secret: the fields it can stand for are in the preview's own answer.
- **The marks stay out of the CMS.** What is copied or dragged from a preview goes without them, and the form takes them off a paste too (`ui/LostText.tsx`, `RichTextField.tsx`).
- **The site's own links and buttons are never intercepted.** The overlay stands in a shadow root, reads the page and changes nothing in it.
- **The entry's address** is made on the server from `CMS_PUBLIC_URL`, never from a request. The browser takes only an http(s) address. In the CMS `#reitur=<path>` is checked for its shape, looked up among the form's own fields and used once (`editor/form/field-address.ts`); one that names no field does nothing.
- **A deploy under an open preview.** It changes the id of Next.js's draft mode, so the site serves its published pages while the preview was never left. The preview route therefore also sets `cms-preview-open`, a cookie the page's script can read, which says only that a preview is open and lasts as the draft-mode cookie does. On https its name begins with `__Host-`, so that no other host under the site's domain can set it. `CmsPreview` on a page rendered outside draft mode that finds it goes to the page that says the preview has ended. The server reads no cookie for this, so pages stay static.

---

## 8. Security, operations and testing

### 8.1 Security boundaries

**Guarantee.** The whole, in one place:

1. **Editors → database:** only `api.*` invoker functions and views; `cms` isn't exposed; narrow grants; RLS on every table; history immutable by privilege.
2. **Privileged code → database:** the secret key is held only by the privileged zone (worker, preview, permanent deletion, editors and invitations, an entry's publishers, the names of the tenant's people, mail to editors and a request for help) and the operator's CLI, and lint enforces it. Functions for `service_role` are executable by nobody else.
3. **Sites** hold no Supabase credentials. They receive public files and signed webhooks, and hold a webhook secret and a preview secret of their own.
4. **Public data:** only published projections and published media, without the media's metadata (§5.6), are ever public.
5. **Platform admins:** MFA for the console; content only through explicit, audited memberships.
6. **The CMS's pages** send a content security policy with a nonce per response (no inline script, no framing), `nosniff`, HSTS and a same-origin referrer policy. Session cookies are readable by the page's own script, as the Supabase browser client needs, so that policy is what protects them. A redirect after sign-in or into preview goes only to a validated path on the same site.

**Three routes of the privileged zone answer somebody without a session:** those of a shared preview's page, by the key of an open link alone (§7.5).

**Threat model** (Einar, 2026-11-02). Outsiders and effects across tenants are held to the full standard. Editors are trusted staff of paying clients acting in their own tenant, so resource use that needs one is serious only above about 100 MB of temporary space or 5 seconds per statement. Litljómi writes every site and is trusted as their author.

**The link check asks addresses that editors typed** (ST-03; §8.4). It is the only place where the CMS's server does so, and one module does it: `askLink` in `apps/cms/src/privileged/links/ask.ts`. What it has to prevent is that such an address leads the server to something the public can't reach, or that its answer tells anyone about it.

- **Only public addresses.** `http` and `https` on their default ports, with no user or password in the address. The name is resolved by the fetcher itself, and **unless every address it leads to is public unicast, nothing is sent.** Refused in IPv4: private, loopback, link-local (the metadata address with it), carrier-grade NAT, multicast, reserved and documentation ranges, and one cloud's own virtual address (168.63.129.16). In IPv6 only `2000::/3` is let through, without its special blocks, documentation and 6to4, so that mapped, NAT64, Teredo, unique-local and link-local addresses are all refused. A host written as a number, in octal, in hex or in short form is read as the address it is, by the same parser that makes the request, and then judged.
- **The address that was checked is the one connected to.** The connection is given it (a pinned `lookup`) and never resolves the name again, so a name that answers differently a moment later gains nothing. TLS is still verified for the name, whatever the environment says.
- **Each redirect is an address like any other** and goes through all of it, five at most. The whole takes 10 s at most.
- **Nothing is given away.** No cookie, credential or referrer is sent, and the user agent names neither the CMS nor the client. A body is never read. Of the answer the status is kept, and **a refused address, a name that isn't there and a server that doesn't answer look the same** to an editor: uncertain, with no status. Nothing of an address, an answer or an error is logged; the log has counts.
- **What it can't be used for.** An editor can't start a request, choose its method or time it: the sweep asks, one address at a time on the whole platform, at most five in a run, each once a week. An address is asked only once it is published.
- **What is left.** An editor can have the server send a few empty requests to a public address of their choosing, as any visitor's browser would, from the hosting service's own addresses. The resolver and the connector can be replaced only by a caller's parameter; the sweep passes neither, and no variable or setting does it.

### 8.2 Secrets

**Guarantee.**

| Secret | Where it is, and nowhere else |
|---|---|
| Supabase secret key | The CMS app's server environment; the operator's local environment. Never in a browser, a site or a module |
| Internal worker secret, cron secret | The CMS app's server environment |
| The heartbeat's address (§8.4) | The CMS app's server environment; the monitoring service that issued it. Vercel's record of outgoing requests, seen by its team's members only, may show it too: an accepted risk (decision 88) |
| A site's webhook and preview secrets | Supabase Vault, read only by the privileged zone; and the site's own environment |
| Mail credentials | Supabase Auth's settings; the CMS app's server environment, for alerts and the CMS's own mail to editors (an invitation to an existing account, decision 94; the mails of decision 113.3, §4.4) |
| Umami API key (`UMAMI_API_KEY`) | The CMS app's server environment, entered by Einar; read only by the analytics loader (`lib/analytics/umami.ts`, for „Tölfræði“ and the start page's summary), sent only to Umami, never logged. A key of a dedicated, least-privileged Umami account, revocable in Umami (decision 100) |

Every secret can be rotated. A site accepts two webhook secrets during a rotation, for which the operator reads the current one into a variable in their own terminal (decision 63). Einar creates and enters every key; agents never read, print or store one.

### 8.3 Data protection

**Guarantee.** Data is held in an EU region, under data processing agreements with Supabase and Vercel. The personal data held is editors' names and addresses, the address of an invited person while the invitation is open, the address of someone whose editing was ended, the audit history, the record of mail to editors (which account, which kind of mail, about which publish or request, and when: no address, subject or text), who wrote a note or last confirmed a type, each editor's own latest visit with what they have had open in it, who has an entry open now and which entries an editor just asked that about (each for minutes), who made a shared preview's link, the name and the comment its readers typed (§7.5), and whatever a client enters or uploads, published or not, a draft that something else replaced included, for seven days (§5.5). Litljómi is the processor for each client.

**Guarantee: a revoked editor's address** is kept only so that they aren't invited back, and only while the tenant is here; offboarding deletes it. No editor or client ever sees it: only `service_role` and the owner can read `revoked_editors`, and the functions answer with account ids and yes or no, never with an address from it.

**The friction record holds no personal data** (§4.3): it counts refusals by day and reason and names nobody and no tenant. Three things lie outside the table. The hosting services' request logs may show, as for any request, that a signed-in user made a call and when, though not the kind or the reason, which are in the request's body. But a search's words are in its address, and the call that follows it can tell that it found nothing, so logs that keep query strings could show who searched for what without result. The table itself holds none of it. A member who bypasses the app and calls the function with free text has it refused, and the database's own error log may then hold that text; the table never does. And on a day when other records show a single active editor, a count read beside them can suggest whose it was, never what was written or searched for.

**What is held of visits and open entries is used for nothing but the editor's own screens** (§4.3). Three things lie outside those tables. The hosting services' request logs show, as for any request, that a signed-in user's page called `/t/<tenant>/here` and when, but not which entry: that is in the body, never in the address, and the request carries no referrer. The database service's logs can show the ids of entries whose notes a page reads, as they do for its other reads. An entry's own page is an address with its id or slug, as it was before. And a daily backup holds the tables as they stood, for as long as it is kept.

**The link check holds nothing personal of its own** (§4.3): the addresses are those the client has published, with a status and a time. The servers they lead to see a request from the hosting service with a general user agent, and a video's provider which video was asked about; neither sees whose site it is for. The hosting service's own record of outgoing requests, seen by its team's members only, may show the addresses.

**A shared preview's reader** (§7.5) leaves a typed name and a comment, beside the entry, for the editors of that site alone, until an editor removes them or the entry is deleted. Nothing records that a link was opened, by whom or how often. The hosting services' request logs show, as for any request, that the page and its routes were called and when, but neither the key nor the answer: those are in the body.

**A request for help is not kept in the Hub** (§4.4). Its words and its context are in the mail to Litljómi's help address, which the mail service carries and Litljómi's mailbox keeps, outside the Hub; `editor_mails` records only that the account sent one, and when.

**Offboarding a client is designed but not built** (decisions 53 and 56): export its content and media, hand them over, remove its memberships, then delete its storage and, by an owner-run procedure, its rows, `invitations`, `revoked_editors`, `editor_mails` and `type_confirmations` among them (removing the memberships writes the second; those last two have no cascade from `tenants`, so their rows are deleted before the tenant's own). The record of mail to editors is kept for as long as the tenant is here: nothing removes it before. Deleting an Auth user who still has a membership fails, on purpose. Until it is built, no tool exports one client's data.

### 8.4 Operations

- **The sweep** runs every minute (Vercel Cron). It makes the requests of the withdrawals whose time has come (§6.1), finishes publishes the fast path missed, fails builds older than 420 s, retries deliveries, re-checks withdrawals, cleans up releases and orphaned files, empties the trash, deletes the copies of replaced drafts past their seven days (§5.5), closes the shared previews past theirs (§7.5), deletes who had an entry open and what was asked of it once they are over (§4.3) and, after the alerts for its failed steps, sends the mail to editors that is due (§4.4, §7.4): at most five in a run, none begun with less than 60 s of it left, stopping at the first the mail service doesn't take (one with nobody to go to is passed over), and never as a failed step. Last comes the link check.
- **The weekly link check** (ST-03; decision 113; the switch `link_check`, §4.6; `apps/cms/src/privileged/links/`). The sweep's last step, for each active tenant with the switch on.
  - **What is asked.** The links in the tenant's latest delivered release: in texts, in link fields, and videos. They are read from the bundle, so it needs no module's knowledge. Not asked: a path on the site, which is also how a link to an entry is delivered; the tenant's own files; `mailto:` and the like. A fragment is left off. A video is asked about at its provider's public oEmbed address, since the page of a video that is gone still answers 200.
  - **The list follows the site.** When a newer release has been delivered, its addresses are read before anything is asked for that tenant. So a link that an editor has corrected or removed leaves the list with the next sweep, without a request.
  - **When it is broken.** 404 and 410 are the one failure. A first one is shown to nobody; the same again at least 20 hours later makes the address broken. Every other outcome (no such name, no answer, a certificate that isn't valid, 401, 403, 429, 5xx, too many redirects, a refused address) is **uncertain, never broken**, also for an address that was broken before. A broken address that works again is said to be repaired for seven days. After its first two answers an address is asked once a week.
  - **Its manners.** At most five addresses in a run, one at a time on the whole platform, two seconds between two to the same host in one run, the tenant asked longest ago first, and none begun with less than 32 s of the run left. HEAD first, and GET where HEAD doesn't settle it. It is never a failed step. A result that couldn't be written is asked for again: a claim runs out after five minutes.
  - **What an editor sees.** A line in „Bíður þín“ for what is broken and what is repaired, and „Tenglar“ (`/t/<tenant>/links`), where each address stands once with every entry it is in, the uncertain ones too. An uncertain address makes no line on the start page.
- **Alerts** go to the platform admin by email, and are in the audit log and the server log. A failing step of the sweep raises one too, with a short code of what failed: the database's own (`57014`), `http_521`, `cloudflare_1001`, `network`, `storage_544` or `unknown`, never a message. **An alert needs the database:** it is recorded there, and its email is claimed there so that it goes out once. While the database can't be reached, an alert is only in the server log.
- **The heartbeat** covers that, and a sweep that doesn't run at all (decision 88). After a sweep in which no step failed, production calls a secret address at Healthchecks.io, a service outside the platform. It emails the platform admin when no call has come for about ten minutes. The call goes out after the sweep has answered, waits 3 s at most, and its failure is one line in the log. An outage shorter than that raises nothing. **It says that the sweep ran and that no step failed, not that every publish succeeded.** What a step handles by itself doesn't hold the call back: a release that failed, a request left for another attempt, a check or an alert that couldn't be recorded. Releases and requests that fail for good have alerts of their own.
- **The console** shows requests, releases, deliveries and the audit log per tenant, read-only.
- **Backups: the database, daily, kept 7 days** (Supabase Pro, since 2026-12-11). A restore takes the whole project back, every tenant with it, and loses what was written since the backup; restoring one tenant isn't supported (decision 55). It also undoes revocations and withdrawals, and puts a site back on an older release by itself. **So what is lost is recovered from a copy of a backup where that is possible, and a whole-project restore is the last resort.** Its procedure has been rehearsed on a local stack only, and **none is run on production until Einar ends that rule** ([operations.md](operations.md), section 7; decision 86). What is deleted for good stays in the backups for up to 7 days more.
- **A release number is never used twice for a tenant.** A site keeps every bundle it has read under its address, and would show the old one again. Numbers only rise while the database is whole; after a restore the procedure raises them.
- **The files in Storage have no backup:** a database backup holds only their rows. Storage finds a file's bytes by its row's version, so a file added or written over since a backup can't be reached after a restore, though the bytes may still exist. What protects an original is that deleting it goes through the trash, where it waits 30 days unless an editor deletes it for good (§4.3), and that the worker never changes one (§5.6). (An upload that was never registered isn't a file of the library; the sweep removes it after a day.) An original that is lost can't be brought back.
- **Migrations are additive and forward-only. Guarantee.** With no staging, and backups that can be a day old and take every tenant back with them, a migration is first rehearsed on a local stack as an upgrade of a database that holds rows, with the full suite, then pushed to production **before** the code that needs it.
- **In an incident:** suspend a tenant (stops its publishing and closes its editor pages; its site keeps serving the last release, and the sweep skips it, so withdraw content first, **wait until it has left public storage** (§7.2), and only then suspend); revoke an editor (immediate, apart from what was already handed out: a preview token or a media address signed by the CMS lasts up to 10 minutes, and one an editor signed directly with Storage can last longer); restore an older revision and publish it; unpublish, which also removes the content from public storage (§7.2); rotate a secret. The steps are in [operations.md](operations.md), section 5.

### 8.5 Testing

The database is the main boundary, so most security tests run there: pgTAP against a local stack, impersonating each kind of user. **Guarantee.** These suites exist, and CI runs all but the browser suite, which runs locally before a merge that touches the editor (for a change of looks alone, decision 91 says when). **The database suite gates every migration and every deploy, and Supabase's security advisor is run alongside it.**

- **What a deploy needs:** the suite passed on the files that are deployed: in a run of the commit itself, or in its pull request's run when the commit is shown to hold exactly the files that run tested (decision 98). Where that can't be shown, only a run of the commit counts. A run that skipped the suite is enough only when the commit differs from the one in production by nothing but Markdown, stylesheets and the CMS's fonts, which can't reach the database (decision 93).
- **Alongside** means in the same run, on the same database: `pnpm db:test`, in CI as locally, fails on any warning or error the advisor gives. A local database can't show everything, so the production project's own advisor, which knows the exposed schemas and Auth's settings, is read after each deploy that brings a migration and each change to Auth's settings. A notice that isn't among the accepted ones ([environment.md](environment.md), section 5) is a finding, to be fixed or put to Einar (decision 97).

| Suite | Covers |
|---|---|
| **Catalog** | RLS on every `cms` table; `anon` has nothing; `authenticated` has exactly §4.5's grants; no `SECURITY DEFINER`; `api` holds only invoker functions and views; every function pinned and not executable by `PUBLIC`; `worker_*` executable only by `service_role`; every tenant table has `tenant_id` and composite keys; no update or delete on `revisions`, `audit_log`, `activity` and `release_changes`; no write to `feature_switches`; secret columns unreadable |
| **Personas** | Anonymous, an editor of each of two tenants, a user with no membership, a revoked member, a platform admin with and without `aal2`: each against every function, table and bucket, allowed or denied |
| **Integrity** | Malformed or oversized data; bad references; a slug change after publish; an update of a revision; a data change without a version bump |
| **Concurrency** | Two saves at one version; a draft changed, or a membership revoked, between request and commit; two builds for one tenant; the pointer never going back |
| **Escalation** | An editor adding a membership, changing a role, calling `worker_*`, moving an entry to another tenant, mixing tenant and entry ids, forging an audit actor, obtaining another tenant's preview token |
| **Delivery** | Fallback never includes an unpublished, archived or never-published entry; fallback refused when the published `revision_id` differs from the previous projection's; fallback refused when a referenced asset is archived or a referenced entry unpublished; an omitted entry's page returns 404; a `present` check fails while the page shows the old hash, even when the layout's release marker is newer; `absent` checks after unpublish; media URLs return 200 only after publish; unpublishing an entry that another published entry references succeeds, and the reference resolves to `null` |
| **Worker and schema** | Strict validation, upcasting, projection, the bundle format; each module's fixtures; the schema snapshot |
| **Lint** | The import boundaries of §3.1 |
| **Browser** | The editor's flows at phone, tablet and desktop widths, publishing to **Live** on the demo site, and preview |

A test reads the Delivery row above and requires a test for each of its cases, word for word.

---

## 9. Repositories and onboarding

### 9.1 Repositories

`litljomi-cms` is a monorepo (pnpm, Turborepo): `apps/cms`, `apps/demo-site` (the reference site and a test fixture), `packages/`, `modules/`, `tools/`, `supabase/` and `docs/`.

**Each client's site has a repository of its own.** It holds the SDK and the renderer as vendored package files with real versions, packed by `pnpm pack:sdk`, and delivery types generated from its module. There is no package registry (decision 42; Einar, 2026-11-12).

One tenant in the repository is a fixture, not a client: `demo`, deliberately unlike the real ones.

### 9.2 Onboarding a client

**Guarantee: content first, then the site.**

1. **Module:** copy `modules/demo`, define the types and the site's checks. Review, merge, deploy.
2. **Tenant:** provision it. A rerun finishes the job and changes nothing already done.
3. **Import** existing content through the same functions an editor's browser uses, signed in as an editor, rehearsed on a local stack first, and compared with the source word for word.
4. **Site:** integrate it (§7.3), create its record and secrets, and connect it **last:** its build fails while the tenant has no release, and the sweep then checks what was published before (§7.4).
5. **Smoke test:** publish, edit, preview and unpublish one entry, and see each state proven.
6. **Hand over** to the client's editors, with a short guide in Icelandic.

The order of work around these steps is in [onboarding.md](onboarding.md).

---

## 10. What the Hub does and doesn't do

### 10.1 What an editor has

An interface in Icelandic; password sign-in by invitation, a reset by email and a password change; one `editor` role; universal search of entries by title and text, of files, and of an open entry's actions (§2.4); list views with title search, a status filter, sorting by any column in Icelandic order, up to 1,000 rows shown 200 at a time and, where the module asks for it, manual ordering (entries are moved only while the list stands in that order); singletons (a type with exactly one entry, opened as a page); generated forms with autosave, conflict handling and session recovery; rich text; a media library with captions, credits and usage; an entry made when something is written in it, or as an unpublished copy of another that says what to look over; revision history with restore, and a replaced draft taken back within seven days; notes on an entry or a field, with a day to be reminded of them, who else has the entry open, and what others changed since the last visit (decision 117); where it is switched on, a weekly check of the links in what is published (§8.4); publishing, unpublishing and preview, with a status that says what is proven; a trash with a 30-day restore; a help page („Hjálp“, `/t/<tenant>/help`) with short instructions for the tasks this tenant's editors have, the module's own notes on its site (`help`, §3.2), whom to contact and what is included; and, where the module names its website in Umami, „Tölfræði“: visitors, visits and page views over 7, 30 or 90 days against the period before, a chart by day, the ten most viewed pages and referring sites, and contact actions (decision 100). **Guarantee.** A client has one tenant (decision 80), and slugs are never part of the editor (decision 81).

The help page (opportunity SV-02 in [opportunities.md](opportunities.md)) is one page for every tenant and holds no tenant's content. Which tasks and lines it shows is decided from the module's manifest (`helpTopics` in `packages/schema`, `helpFacts` in `apps/cms/src/editor/help/`) and from four switches read with the editor's session (`shared_releases`, `scheduled_withdrawal`, `scheduled_publishing` and `link_check`, which fail closed). Its instructions name the interface's controls by their keys in `is.ts`, never by a retyped word, so they can't name a control that isn't there. It holds no agreement's terms: what is included is said in general, the same for every client.

The platform admin has the read-only console, alerts by email and the CLI.

### 10.2 What was left out deliberately

Scheduled publishing · approval workflows and more roles · several languages per tenant · real-time collaboration · history inside a draft · changing a slug after publishing, and redirects · cropping per use · uploaded video, and documents other than PDF (decision 90) · ranked full-text search, and search across a word's forms (the text of entries is searched as it is written: §2.4) · tenant self-service and web-based provisioning · branding of emails per tenant · copyable public file addresses · runtime-loaded modules, custom pages and tenant tables · more than one bundle per release · a separate artifact host outside Supabase · a database role of the worker's own · `pg_jsonschema` and GIN indexes · application data of any kind (§1.3).

These are decisions, not gaps. Each is reopened when a client needs it. **Decision 113 has reopened three:** scheduled publishing (its first half is built: a withdrawal at a chosen time, §6.1), search in the text of entries (built: §2.4, §4.6), and a safety copy of a replaced draft (built: §5.5). The database's part of the second is built (`draft_text` and `search_entries`, §4.3 and §4.6), and what stays out of it is search across word forms and ranked full-text search. A publication at a chosen time is not built, and this section holds for it until it is. A replaced draft is still no history inside a draft: only what something else replaced is kept, and for seven days.

---

## 11. Assumptions, risks and hard-to-reverse choices

### 11.1 What the design relies on

The numbers (A1–A15) are cited by tests and by the `boundary-check` tool.

| # | Relied on | Checked by |
|---|---|---|
| A1 | `cms`, `private` and `public` are unreachable through the Data API; GraphQL is off | HTTP tests; `boundary-check` on the hosted project |
| A2 | Invoker functions write `cms` under RLS and column grants, triggers included | HTTP persona tests; `boundary-check` |
| A3 | `worker_*` answers the secret key and refuses an editor | HTTP tests; `boundary-check` |
| A4 | Storage RLS by tenant folder; public buckets refuse editors | Storage tests; `boundary-check` |
| A5 | *No longer relied on:* server-side copies across buckets. The worker writes its own copy (§5.6) | — |
| A6 | *Found false:* Supabase's CDN ignores the pointer's `max-age` and keeps the old one for 1.5–53 s after a write. Delivery no longer depends on it (§7.3) | Measured 2026-12-03; recorded whenever a site still reads the CDN |
| A7 | On Vercel, an expired tag shows the new content within 60 s | Live confirmation, on every publish |
| A8 | Vercel Cron runs every minute on Pro | Observed |
| A9 | Vault is readable by the worker through `service_role` | SQL test; observed |
| A10 | iPhones hand file inputs a JPEG | By hand |
| A11 | Litljómi's SMTP delivers the Icelandic Auth mail | Real mail on the hosted project |
| A12 | The SDK works on Next.js 15 and 16 | Its unit suite on both; the demo site on 16 |
| A13 | Reference extraction finds `_ref` at any depth | pgTAP |
| A14 | Impersonation in pgTAP matches the Data API closely enough | HTTP tests cross-check it |
| A15 | The live check can read the sites: no deployment protection in the way | Live confirmation |

**Observed, not documented by Supabase:** the origin route staying uncached; an overwrite replacing an object's metadata, in one transaction with the object. Both fail safe: a cached route would only bring the CDN's delay back, which the live check measures, and every write sets the release anew. A third explains what a restore does to the files (§8.4): a file's bytes are found by the version in its `storage.objects` row. Nothing relies on it. The worker logs the route's cache status with each publish.

### 11.2 Risks

| Risk | What holds it |
|---|---|
| One shared project: a mistake in RLS or a grant could expose another tenant | Composite keys, no definer functions, the catalog and persona suites, security review of every change to the boundary |
| The secret key opens every tenant | Held in two places only, by rule and by lint; rotatable |
| Sign-in depends on hosted Auth settings that no migration holds | Verified after any change ([environment.md](environment.md), section 4); the hook fails closed |
| One deployment updates every tenant, regressions included, with no staging | The full suite, the upgrade rehearsal, the demo tenant, and a quick return to an earlier deployment of the code, never of the database ([operations.md](operations.md), section 8) |
| The database can be lost back to its last daily backup, for every tenant at once, and a restore undoes revocations and withdrawals | Daily backups, 7 days; migrations rehearsed as upgrades; section 7 of [operations.md](operations.md), which has not been run on the hosted project |
| A file lost from Storage can't be restored | The trash's 30 days. No backup of files exists |
| An agent with repository and CLI access can reach production | Accepted (decisions 65 and 75); what needs Einar's word is in `CLAUDE.md` |
| Rich text and media cost the most to maintain | A narrow node set, Tiptap's core, images only |
| Client-specific code creeping into core | §3.1's lint, §3.3's rule, and a fixture tenant unlike the clients |
| One maintainer | This documentation, and tests that state the rules |
| A supplier changes its price or behaviour | Standard Postgres; a release format of our own |

**Known differences between design and code.** Clients' sites were to check their tenant's fixture bundle in CI, and no client site has CI, so a break between the SDK and a module shows at build time or in the live check. And rule 6 of §4.1 was written with a *tenant connection resolver*: every database and storage client would be obtained per tenant, so that moving one tenant to its own project would need no change in core. It was never built. The rest of the rule holds. Building it is worth doing only if a tenant is to be moved.

### 11.3 Hard-to-reverse choices

JSONB documents with schemas defined in code · ProseMirror JSON for rich text · references by ID · `tenant_id` and composite keys everywhere · one pool of identities · compiled-in modules · bundle format 1.

---

## 12. Rejected and replaced ideas

Read this before proposing a change. **Each was considered and rejected or replaced; none may be brought back without a decision.**

| Idea | Why not, and what there is instead |
|---|---|
| `SECURITY DEFINER` functions in the exposed schema | Against Supabase's guidance. Invoker functions over an unexposed schema |
| A definer function that publishes on the editor's JWT, with attestation from the server | Publishing by request: the worker validates and commits |
| Running the worker inside the editor's request | Publishing's privileged code never runs there (§6.1) |
| Editing a revision in place and freezing it on publish | Mutable drafts, append-only revisions |
| A delivery API in the CMS with read tokens | Snapshots in public storage, so a site doesn't depend on the CMS |
| A file per entry with a manifest, and a cache tag per entry | One bundle and one tag per tenant |
| One public media bucket with unguessable paths | Private originals, public copies at publish |
| Keeping the last 20 releases public, and rolling back to one | Unpublished content would stay reachable for months. Only two releases stay; rollback is per entry |
| A newer release marker as proof that a change is live | It proves nothing about the entry. Entry markers with the content hash |
| Refusing to unpublish an entry that others refer to | Withdrawal takes precedence; the reference becomes `null` |
| Falling back to an entry's older projection whenever it fails | It could bring back what an editor changed or removed. Only the same revision, still valid |
| An `events` outbox table | Committed requests with no release are the queue |
| A `tenant_admin` role | One `editor` role |
| A shorter `max-age`, or a cache-busting address, for the pointer | The CDN ignores both. The release comes from the origin route |
| Falling back to the CDN's pointer when the origin read fails | It can bring back something withdrawn. The read throws |
| One resend for every site 31 s after the write; waiting for the CDN before notifying anyone | Only for a site that still reads the CDN, or when the origin route isn't ready (decision 77) |
| Warming a site's pages after a publish | Measured and not adopted: about 0.3 s, not repeatable (decision 78) |
| Platform admins reading every tenant's content | Explicit, audited memberships |
| Sign-in by magic link | Passwords (decision 72) |
| Emails branded per tenant | One Litljómi sign-in |
| Exports per tenant, nightly or on demand; restoring one tenant | Dropped (decisions 53, 55 and 56) |
| Files reachable only from an image field | A media library per tenant (Einar, 2026-11-12) |
| An archive with no deletion | A trash with a 30-day restore, then permanent deletion (Einar, 2026-12-03) |
| A private package registry | Vendored package files (decision 42; Einar, 2026-11-12) |
| A cache of a site's figures on the server, or a table of them | Read from Umami on each request; the view alone holds what it read, while it is open (§1.3, decisions 100 and 101). A shared cache is Einar's decision, after measuring |
| A shorter period's figures derived from a longer one | Each period is Umami's own figures for that period (decision 101) |
| „Tölfræði“'s workarounds for Umami on Netlify: its five requests one at a time, the totals and chart before the rest, the other periods read ahead in the background | Replaced on 2026-12-18 when Umami moved to Vercel: five requests at once, one result per period, read on intent (decision 101, its addendum; §2.3) |

---

## 13. Retired

This section held the build sequence and the milestones M0 to M6, all completed. They are at the tag `docs-1.0`. Where an applied migration still cites §13.2, the requirement is in §7.5 (preview) or §4.4 (sessions).
