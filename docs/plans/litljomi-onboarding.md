# Litljómi's own site on Vefstjórn: the build

**Status (2027-01-02): step 1 under way.** Decision [122](../decisions.md#122) is the ruling; this page is where the work stands and what the parts have agreed between them. It is deleted when the initiative closes, and its outcome goes to `status.md`, `history.md`, the architecture and `modules/litljomi/README.md`.

One session owns the whole initiative, the work in the site's repository included (122, "How it is built"). The site is `einar6969/litljomi.is` (private), checked out at `~/Litljómi/litljomi.is`; its `main` deploys production, so work there is on a branch in a worktree under `~/litljomi-site-worktrees/`, and its rulebooks (`docs/SEO_RULES.md`, `docs/editorial-design-system.md`) bind that work.

## What needs Einar

| When | What |
|---|---|
| Step 0 | Any consequential finding of the probes, the SEO ones first |
| Step 1 | One look: the editor's new screens, the platform's new strings, and the wording of each amended Guarantee |
| Step 1 | His word for the Hub's production deploy of the platform release (other commits already wait between `production` and `main`) |
| Step 3 | One look: the site's new styles, the module's labels and help notes |
| Step 4 | The production session: the commands that are his, the secrets, the site's merge |
| Any time | The brand mark as SVG (onboarding.md, step 2), and the Umami website moved into the team „Vefstjórn“ |

## The steps

| | Step | State |
|---|---|---|
| 0 | Decision 122 recorded; core's literal `litljomi` renamed to `operator` (122.9) | Merged: #313, #314 |
| 0 | Three probes in the site: the 404 rule against publishing without a deploy, the read path, the band of marks from another origin | Running, on the site's branch `probe/cms-read-path` (never pushed) |
| 1 | The platform release, four parts through the integration branch `claude/platform-122` | Three parts being built (below); the fourth waits for a free builder |
| 2 | `modules/litljomi`; the export converter and the site's integration, in the site's repository | Not started: they wait for the parts' names and shapes |
| 3 | Local rehearsal in production's order; every page compared; `seo:check`; performance on a preview | Not started |
| 4 | Production: tenant, import, switches, the site connected and merged | Not started |
| 5 | Close: documents, clean-up | Not started |

## Step 1's parts

Each is an option a module turns on; `modules/demo` turns each on so it can be tested, and no client's module or snapshot changes. Each part has a rule of its own in `docs/plans/` on its branch.

| Part | Branch | Migration | Review |
|---|---|---|---|
| An address chosen before first publication (122.6) | `claude/122-address` | `20270106100000_chosen_address.sql` | Security, and against the architecture |
| SVG files, a strict subset read by our own reader (122.7) | `claude/122-svg` | `20270106110000_svg_files.sql` | Security, and against the architecture |
| Rich text: inline code, a standard table, „Innskot“ (122.4, 122.5) | `claude/122-rich-text` | `20270106120000_code_in_search_text.sql` (one type added to the search text's list) | Security for the migration; an independent review of the rest |
| The events „Tölfræði“ shows, named by the module (122.8) | `claude/122-events` | None | One independent look |

The branch then gets a review of how the parts meet, one rehearsal of the three migrations as an upgrade, one full browser run, and CI.

**Shapes other work is written against** (the rich-text part's, to be confirmed once tried in the editor): a `code` mark, with a link and with nothing else; `table` with `attrs.caption`, `headingRow` and `headingColumn`, rows of `tableCell` holding text only, at most 12 columns and 100 rows; `component` with `attrs.name` and an optional `attrs.choice`; the field's options `code`, `tables` and `components: [{ name, label, choices?: [{ value, label }] }]`; the renderer's prop `components`.

**A chosen address and a scheduled publication:** the address can't be chosen, changed or given up while the draft is locked for a set time. If the build can't hold that, §6.1's Guarantee and 113.1 are touched and it goes to Einar first.

## What the first measurements say about the model

From the site's data on 2027-01-02: 31 works and 12 articles, all published. A work has 2 to 7 pictures beside its main one, 4 to 10 points, 2 to 11 paragraphs; two have outcome cards (three each) and four a challenge and solution (three lines each). Every work has a portrait picture, a mark and a live site. The articles' seven tables are at most 4 columns by 7 rows with plain text in every cell; five charts in two articles; no article has a cover, all have a share picture, none is featured, and several share a day, so the order within a day has to be carried.
