# Context for agents working on DLD

Read `docs/agents/CONTEXT.md` first: where things are in the Hub, the rules that are easy to miss, and the rules for work in any client's site repository. This file adds only what is DLD's.

## The two repositories

| | Hub | DLD's site |
|---|---|---|
| Path | `/Users/einarzoega/litljomi-cms` | `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/DLD/dld-is` |
| Remote | `einar6969/litljomi-cms` | `einar6969/dld` |
| What lives there | `modules/dld` (five types: `project`, `news`, `person`, `home`, `contact`) | The site, reading its content from the CMS since 2026-11-16; branch `cms/converter` holds the converter that wrote the import's manifest |

The local `dld-is` checkout can be stale. Read the site's state from its remote (`git ls-remote`, `gh`), never from that checkout.

## Where DLD stands

- **State and rulings:** `docs/clients/dld/STATUS.md` ("Today" at the top). **The plan:** `docs/clients/dld/PLAN.md`.
- Tenant `dld` is on production and feeds `https://dld.litljomi.is`. Projects, news posts, staff, the home page's settings and the contact details have no copy in the site's repository any more: a content change goes through the CMS, not the site.
- The site's Vercel project is `dld`. **Every push to the site's `main` is live at once** on `dld.litljomi.is` and in the client's review frame.

## What is decided (don't reopen)

- **The content model:** `docs/clients/dld/content-model.md`, approved 2026-11-12. Type and field names are final.
- **The site runs on a server**, statically generated, with a revalidation route and a preview route. The static export is gone.
- **Rulings and their wording:** `docs/clients/dld/STATUS.md`.

## History (cite, don't re-derive)

Written before the site read from the CMS; true of the site as it was then.

- **The site's code and content before the CMS:** `docs/clients/dld/recon/site-map.md`.
- **Leaving the export:** `docs/clients/dld/probes/site-without-export.md`.
- **The editor with content of DLD's shape:** `docs/clients/dld/probes/editor.md`. Its findings became rows in `docs/clients/dld/ENHANCEMENTS.md`.

## Rules for work in `dld-is`, on top of the shared ones

- Its `AGENTS.md` says this Next.js (16) differs from older versions: read `node_modules/next/dist/docs/` before writing code.
- The DLD workspace's `CLAUDE.md` (one folder up from the site) holds the site's invariants and what is internal-only: one `<h1>` per page, the two noindex switches lifted only together and only for production, fixed copy in `src/content/`, the data layer in `src/data/` as the only reader of the CMS. Read "The repo: orientation and invariants" there; nothing else in that workspace is yours to change.
- **The checks:** `npx tsc --noEmit && npm run build && npm run test:cms`. There is no lint script and no CI. A build needs `CMS_DELIVERY_BASE_URL` and `CMS_TENANT` and fails by name without them.
- **No screenshots, pixel diffs or capture scripts** unless your brief asks for them.
- The vendored SDK and renderer are refreshed from the Hub by `docs/runbooks/operations.md` §2, "Refreshing the vendored packages"; the generated types (`src/types/cms.ts`) by Site 4. Neither is edited by hand.
