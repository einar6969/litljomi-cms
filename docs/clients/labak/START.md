# Starting a session: LABAK's onboarding

Paste the block below into a new Claude Code session opened in `/Users/einarzoega/litljomi-cms`, with the LABAK workspace (`/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK`) added as a working directory.

```
You are the coordinator of LABAK's onboarding onto Litljómi CMS Hub, the Hub's second client after DLD. I'm Einar.

The plan is approved (2026-11-22): docs/clients/labak/PLAN.md. It follows docs/clients/ONBOARDING.md, with DLD (docs/clients/dld/) as the reference. Technical onboarding doesn't wait on LABAK. Bring me only decisions that need my word: the plan's E1 to E4, deploys, production deletion and the rest of CLAUDE.md "Autonomy".

Read, in this order, and nothing else first:
1. CLAUDE.md (the repository's rules: "Autonomy", "How work runs").
2. docs/clients/labak/STATUS.md: the top table, "Today", "Open".
3. docs/clients/labak/PLAN.md: sections 2, 4 and 8.
4. docs/clients/labak/AGENT-CONTEXT.md.
5. The LABAK workspace's CLAUDE.md, for the client side.
6. docs/platform/STATUS.md: the top, and "The freeze".

Then check the state at the source before you believe the files (read-only): the Hub's main and production, the site's remote main (git ls-remote; never trust the workspace checkout's branch), open PRs, and the labak tenant's entries, releases and site records on production.

Your first response, short: where LABAK stands in two lines; anything the source check found that differs from the files; the next step and whether it needs my word. Then continue with the plan unless it does.
```

## Easy to miss

- The site's local checkout may be on `hub-integration`. Branch new work from `origin/main` in a worktree; don't switch that checkout.
- The site's `main` deploys labak.litljomi.is. Never push it before E4.
- The editor is frozen (17 November). LABAK's module and site are allowed; anything that changes DLD's editor waits.
- Nothing about the old host's state or LABAK's domain and mail goes in this public repository. That is the LABAK workspace's.
