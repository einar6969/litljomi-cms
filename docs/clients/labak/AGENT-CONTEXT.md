# Context for agents working on LABAK

Read `docs/agents/CONTEXT.md` first: where things are in the Hub, the rules that are easy to miss, and the rules for work in any client's site repository. This file adds only what is LABAK's.

## The repositories and folders

| | Hub | LABAK's site | LABAK workspace |
|---|---|---|---|
| Path | `/Users/einarzoega/litljomi-cms` | `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK/landssamband-bakarameistara` | `/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK` |
| Remote | `einar6969/litljomi-cms` (public) | `einar6969/landssamband-bakarameistara` (private) | None |
| Holds | `modules/labak`, these records | The site; the article dataset, the export script and the manifest's source | The client record (its own `CLAUDE.md`), correspondence, the Joomla extract (`legacy-site/2026-11-09-filmis-backup-extract/`), the content-review list |

The local site checkout may sit on `hub-integration`. Read the site's state from its remote (`git ls-remote`, `gh`), branch from `origin/main`, and never switch the checkout someone else is using.

## Rules that are LABAK's

- **The site's `main` deploys labak.litljomi.is**, which LABAK can see. Never push it without Einar's word (stage 9.4). Work on a branch from `main`.
- **`hub-integration` is history.** Don't merge, rebase, reuse or delete it.
- **The Joomla extract is the source for the 64 articles.** Read it; never change it. The full backup it came from is outside the workspace and off-limits: it holds credentials and must never be read, restored or served.
- **Copy is verbatim.** Nothing in an article, a member, the board, a cake or the contact details is corrected or added to. A difference that looks worth keeping is listed for Einar.
- **This repository is public.** No member contact details beyond what the site already shows publicly, no manifest, no media, no import report, no content-review list here.
- **The LABAK workspace's `CLAUDE.md` governs** what may be changed, pushed or sent on the client side: no client communication, no DNS, nothing on the old host.

## Where LABAK stands

- **State and rulings:** `docs/clients/labak/STATUS.md`. **The plan:** `docs/clients/labak/PLAN.md`. **To resume:** `docs/clients/labak/START.md`.
- **Onboarding done except the client-facing stages (2026-11-23).** Tenant `labak` on production holds LABAK's real content (97 entries, 124 files, release 56), and the site's `main` (`79dcdda`) reads it: labak.litljomi.is is live from the CMS. **Stages 12–14 (email, invitation, walkthrough) are on hold by Einar's word**; only a session he starts for them picks them up.
- **The site's `main` deploys labak.litljomi.is.** A push there redeploys it, which LABAK can see; it still needs Einar's word. The rollback point is the tag `pre-cms-2026-11-23`.

## What is decided (don't reopen)

- The plan's section 2, A1 to A18.
- Once E1 is approved: the content model and the legacy-URL map. Type and field names are final from then.
