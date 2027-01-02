# Litljómi's own site on Vefstjórn: the build

**Status (2027-01-02, after a restart of the machine): step 1 under way, every part built and in review or being fixed.** Decision [122](../decisions.md#122) is the ruling; this page is where the work stands and what the parts have agreed between them. It is deleted when the initiative closes, and its outcome goes to `status.md`, `history.md`, the architecture and `modules/litljomi/README.md`.

One session owns the whole initiative, the work in the site's repository included (122, "How it is built"). The site is `einar6969/litljomi.is` (private), checked out at `~/Litljómi/litljomi.is`; its `main` deploys production, so work there is on a branch in a worktree under `~/litljomi-site-worktrees/`, and its rulebooks (`docs/SEO_RULES.md`, `docs/editorial-design-system.md`) bind that work.

## What needs Einar

His review comes in pieces as each is settled, not as one look at the end (Einar, 2027-01-02): what he has approved is shown again only where it changed.

| When | What |
|---|---|
| As each is settled | The editor's new screens, the platform's new strings, and each amended Guarantee wording with its old and new text. The first piece (the address's and SVG's screens, the copy and the wordings of all four parts) is being assembled; rich text's screens follow its browser run |
| At once, if so | That the proxy would cost money on Vercel (measured on the preview of the site's `cms/read-layer`, whose push he authorized) |
| Before a third repair | That a part failed its re-review again, and whether it could move to a later release without holding up the launch |
| Step 3 | The site's new styles, the module's labels and help notes |
| Step 4 | The production session: the commands that are his, the secrets, the site's merge |

**The Hub's production deploy of the platform release is authorized** (Einar, 2027-01-02), with the commits already waiting between `production` and `main`, once all of these hold: he has approved the look, the copy and the Guarantee wordings; every part has passed its security and spec reviews; CI, the upgrade rehearsal and the full browser run are green on the commit to be deployed. It follows operations.md, section 8, and is verified afterwards. If one of them doesn't hold, he is asked.

**Approved by him on 2027-01-02:** the first piece, that is the address's and SVG's screens, the draft copy of the four platform parts and of the module, the module's structure, and the amended Guarantee wordings as they stood (address `6dcb4ae7`, SVG `878bf537`, rich text `10583930`). With it he ruled: the score's label is „LCP (ms)“; „Upplýsingar“ keeps the email address and the location; among works with the same performance, Vefskoðun's proof cards follow the order set by hand in „Verk“, with no new field (so the default three change at the cutover, as expected); SVG's final Guarantee states the limits that were measured and no more; and after the import, the rehearsal and the production session check that every entry is published at its exported address before anyone opens the editor, since the import doesn't mark an address as chosen. **Still owed to him, each shown as its own change:** rich text's screens; SVG's final §5.6 wording and numbers; the events card with more than three events; §10.1's sentence as changed at `322e5e2a`; one changed help string in the module; the site's styles; and the site's SEO rules that the proxy design makes stale (§1, §3.6, §3.7, §12.1, §13), with old and new text.

**The proxy is dropped** (Einar, 2027-01-02, reversing the probe ruling below): "I approve automatic rebuilds and dropping the proxy. Preserving performance, reliability and the existing SEO architecture takes precedence over avoiding automated deployments." The site is served as it is today: every page prerendered, an unknown address refused at the router, the SEO rulebook as it stands. An edit to an existing entry reaches it by the webhook; **a work or an article added or withdrawn triggers a rebuild** through a Vercel deploy hook, which is his to create. "Ensure the rebuild workflow is verified end to end, particularly publication confirmation, failed builds and scheduled withdrawals." What decided it: on the Vercel preview the proxied pages answered in about 650 ms against 45 ms in production (inflated by the preview's protection and region, but the team's other production proxies run 25 ms warm and about 540 ms cold, 5% to 43% of runs cold); the rewrite to the 404 page was never seen working on Vercel; and the security review found the proxy could be skipped with one request header, storing made-up addresses for a year. In money it was cents. He has also waived his own approval for rewordings of the site's SEO rulebook that only say how a rule is now fulfilled; a rule that would get weaker still goes to him. The chosen address stays in this release.

Done by him: the Umami website is in the team „Vefstjórn“, and the brand mark is supplied (its `viewBox` is tightened in the module's copy).

## The steps

| | Step | State |
|---|---|---|
| 0 | Decision 122 recorded; core's literal `litljomi` renamed to `operator` (122.9) | Merged: #313, #314 |
| 0 | Three probes in the site: the 404 rule against publishing without a deploy, the read path, the band of marks from another origin | Done 2027-01-02 (below). The site's branch `probe/cms-read-path`, never pushed, holds the probe code at `3d7dbfa`; it is evidence, not the integration |
| 1 | The platform release, four parts through the integration branch `claude/platform-122` | Three parts being built (below); the fourth, the events, is reviewed and merged into the branch (#315) |
| 2 | `modules/litljomi`; the export converter and the site's integration, in the site's repository | The module is being built on `claude/122-module`; the export converter on the site's branch `cms/export` (never pushed), taking its names from the module; the site's first part is on `cms/read-layer` (pushed for a preview on 2027-01-02, to measure the proxy there), its comparison being finished. The site's second part waits for the platform release |
| 3 | Local rehearsal in production's order; every page compared; `seo:check`; performance on a preview | Not started |
| 4 | Production: tenant, import, switches, the site connected and merged | Not started |
| 5 | Close: documents, clean-up | Not started |

## Where each piece stands (2027-01-02, evening)

The machine (16 GB) ran out of memory with about eight agents at work and was forced off; nothing was lost. macOS kept no record of the moment itself. What it did keep (one `node` and OrbStack's helper each writing 8.6 GB to disk within the hour, and a `node` process dying of its own out-of-memory) points at the sum of many test runners and builds with default worker counts beside two stacks, not at one leak. **Since then concurrency goes by the machine's readings, with no fixed number** (Einar, the same day): every agent reads memory, swap and load before a heavy step and waits if they are bad, caps its workers, runs one browser worker and no whole suite locally; a sampler wakes the coordinating session when free memory falls under a quarter, swap passes 1 GB or load passes 30.

| Piece | Where | State |
|---|---|---|
| Events (122.8) | #315, merged into `claude/platform-122` | Reviewed, done. Still owed: the card drawn with more than three events, in Einar's look |
| Address (122.6) | #319, `claude/122-address`, `8b1edd6c` | Both reviews' findings answered, the integration branch merged in, CI green. Re-reviews of `72c04ba5..8b1edd6c` under way |
| SVG (122.7) | #318, `claude/122-svg`, `878bf537` | Both reviews' findings answered in code with provisional bounds. Under way: the drawing-cost timings, then the merge of the integration branch (no CI runs until then), the stack's tests and the picture; then both re-reviews |
| Rich text (122.4, 122.5) | #317, `claude/122-rich-text`, `10583930` | Security PASS and spec PASS on `10583930`, CI green. Under way: its browser specs and pictures on slot 2 |
| The line-break fault (status.md, P1) | On the rich-text branch, `466b0e8c` and after | Fixed there; goes out with the release |
| The module (122.10 to 122.16) | `claude/122-module`, on `claude/platform-122-preview` | Being built. The preview is the integration branch with the three open parts merged in; they conflict only where each adds a line beside the others' (the schema's options, the help's facts, the look's screens, two documents), and the merged tree typechecks and passes the shared files' tests |
| The site's first part | The site's branch `cms/read-layer`, six commits to `3e0ec78`, never pushed as a branch (a copy is at `refs/backup/cms-read-layer`) | Committed. Its whole-file comparison and screenshots are being finished |

**Pictures for Einar's look** are in each worktree's `apps/cms/e2e-screenshots/look/` (git-ignored; take them out before a worktree is removed): nine screens of the SVG part, nine of the address part.

## Step 1's parts

Each is an option a module turns on; `modules/demo` turns each on so it can be tested, and no client's module or snapshot changes. Each part has a rule of its own in `docs/plans/` on its branch.

| Part | Branch | Migration | Review |
|---|---|---|---|
| An address chosen before first publication (122.6) | `claude/122-address` | `20270106100000_chosen_address.sql` | Security, and against the architecture |
| SVG files, a strict subset read by our own reader (122.7) | `claude/122-svg` | `20270106110000_svg_files.sql` | Security, and against the architecture |
| Rich text: inline code, a standard table, „Innskot“ (122.4, 122.5) | `claude/122-rich-text` | `20270106120000_code_in_search_text.sql` (one type added to the search text's list) | Security for the migration; an independent review of the rest |
| The events „Tölfræði“ shows, named by the module (122.8) | `claude/122-events` (#315) | None | One independent look |

The branch then gets a review of how the parts meet, one rehearsal of the three migrations as an upgrade, one full browser run, and CI.

**Shapes other work is written against** (the rich-text part's, to be confirmed once tried in the editor): a `code` mark, with a link and with nothing else; `table` with `attrs.caption`, `headingRow` and `headingColumn`, rows of `tableCell` holding text only, at most 12 columns and 100 rows; `component` with `attrs.name` and an optional `attrs.choice`; the field's options `code`, `tables` and `components: [{ name, label, choices?: [{ value, label }] }]`; the renderer's prop `components`.

**A chosen address and a scheduled publication:** the address can't be chosen, changed or given up while the draft is locked for a set time. If the build can't hold that, §6.1's Guarantee and 113.1 are touched and it goes to Einar first.

## What the first measurements say about the model

From the site's data on 2027-01-02: 31 works and 12 articles, all published. A work has 2 to 7 pictures beside its main one, 4 to 10 points, 2 to 11 paragraphs; two have outcome cards (three each) and four a challenge and solution (three lines each). Every work has a portrait picture, a mark and a live site. The articles' seven tables are at most 4 columns by 7 rows with plain text in every cell; five charts in two articles; no article has a cover, all have a share picture, none is featured, and several share a day, so the order within a day has to be carried.

## What the probes found (local `next start` on Next.js 16.4.6; nothing on Vercel)

**The 404 rule and publishing without a deploy can both be met,** by the pattern the other sites use, with one difference for this site. Measured on an unknown address under `/verkefni/`:

| Variant | Status 404 | The site's own 404 page in the HTML, `lang="is"`, one h1 | Not cacheable as a page | A new entry gets its page | A withdrawn entry gets a correct 404 |
|---|---|---|---|---|---|
| Today (`dynamicParams = false`) | Yes | Yes | Yes | **No: a new build** | Only after a build |
| Default `dynamicParams`, the page calls `notFound()` | Yes | **No:** Next.js's error shell, no `lang`, no h1 | **No:** `s-maxage=3600` | Yes | **No:** the shell |
| The same with `global-not-found` | Yes | **No** (it covers only addresses no route matches) | **No** | Yes | **No** |
| A proxy that sends an unknown slug to the 404 page, `global-not-found` and the sitemap rendered on request | Yes | Yes | Yes | Yes | Yes |

The last is the one to build. Its proxy reads the published slugs from a prerendered route whose own read carries the `cms` tag, so a publish replaces the list and no list is rendered per request (a `fetch` cached inside a proxy has no effect in this version). `canonical` appears nowhere in any variant's 404. The site's `seo:check` passes on it (1,722 checks) until content changes after the build, when four checks fail because its expectations come from the data files: it needs a new source of them. `vercel build` with the adapter, in a scratch copy, showed the sitemap and the 404 page as fixed files unless each is rendered on request (operations, Site 8c).

**What it costs the site, measured:** one proxy run for each request of a case page (1 to 2 ms locally; on Vercel a function call whose cost is not known), 404s rendered on request, a prerendered page's cache header of an hour with revalidation where it was a year, and an experimental Next.js setting (`globalNotFound`). Skip the router's prefetches in the proxy's matcher: the hub sends 33.

**Not measured, and to be tried on a preview deployment before production:** the proxy's latency and cost on Vercel, whether its request to its own origin passes deployment protection, and what the pages answer when Storage is down after a publish (locally every page that reads the release answered 500; architecture §7.3 says a rendered page on Vercel keeps its last good version).

**The read path:** with the data passed from the server as props on two surfaces, the markup of `/`, `/verkefni`, a case page and `/vefsidugerd` was identical outside scripts, each page about 1 KB larger compressed. No JavaScript is saved until the last client import of the data goes: the context menu looks a project up in the browser. The root layout becomes async, so every page regenerates after a publish. `/greinar` was not moved; its hub must also answer 404 with no article.

**The band of marks:** one line (`img.crossOrigin = "anonymous"` before `img.src`) keeps the canvas readable for marks from Storage; without it the whole band disappears. One failing mark removes the band today too, since all load in one `Promise.all`: make it skip a mark that fails. The site's CSP allows it.

**The site's SEO rulebook** (`docs/SEO_RULES.md` §2.5 and §5, and `seo:check`) describes the router's 404 and a sitemap built from the data files. Building the last variant changes how both are made, not what they answer; the rulebook's wording is Einar's to approve.
