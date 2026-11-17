# Context for agents working in the Hub

Read this instead of exploring. `CLAUDE.md` is already in your context; this adds where things are and how a task ends. Don't read `docs/architecture.md` whole: open the sections your task names.

## Where things are

| Area | Path |
|---|---|
| Editor pages | `apps/cms/src/app/(editor)/t/[tenant]/` |
| Editor components, form fields | `apps/cms/src/editor/`, `apps/cms/src/editor/form/fields/` |
| Editor strings (Icelandic, one file) | `apps/cms/src/i18n/is.ts` |
| Dates shown in the editor's client code | `apps/cms/src/lib/icelandic-date.ts` |
| The emails Auth sends | `supabase/templates/` (the hosted project holds pasted copies) |
| Worker and everything holding the secret key | `apps/cms/src/privileged/` |
| Field kinds, types, modules, snapshot, type generation | `packages/schema/src/` |
| SDK for client sites | `packages/sdk/src/` |
| Rich-text format and renderer | `packages/rich-text/src/` |
| Tenant modules | `modules/<tenant>/src/index.ts`; registry `apps/cms/src/modules/registry.ts` |
| CLI (`provision`, `import`, `gen-types`, `check-schema`, …) | `tools/cli/src/` |
| Packing the SDK and renderer for a site | `tools/pack/pack-sdk.ts` (`pnpm pack:sdk`) |
| Migrations, database tests | `supabase/migrations/`, `supabase/tests/database/` |
| Integration tests, local seeds | `tests/integration/` |
| Browser tests | `apps/cms/e2e/` |
| Reference site integration | `apps/demo-site/` |

**The spec by section** (`docs/architecture.md`): §3 modules and the manifest · §4.1 governing rules · §4.3 tables · §4.5 grants · §4.6 `api` functions · §5.1 content types and manual order · §5.2 field kinds · §5.3 schema evolution · §5.4 rich text · §5.6 media · §6 publishing · §7.2 bundle · §7.3 site integration · §7.4 what proves "live" · §7.5 preview · §10.2 exclusions · §11.3 hard to reverse.

**Plans:** `docs/plans/media-library.md` (library slices L1–L12), `docs/plans/import.md` (the import command and its manifest). **The editor's look and motion:** `docs/design/editor-craft.md`; its reference is the Motion Lab, `docs/design/motion-lab/`.

**Records.** The platform (production's state, the deploy log, the editor changelog): `docs/platform/STATUS.md`. A client's onboarding: `docs/clients/<client>/STATUS.md` (what is true, and Einar's rulings in his words) and `PLAN.md`; the steps of an onboarding are in `docs/clients/ONBOARDING.md`. Operations: `docs/runbooks/operations.md`. These records are the coordinator's: cite them, and report what you think is wrong in them instead of editing them, unless your brief says otherwise.

## Rules that are easy to miss

- **Generic.** No tenant or client name in `apps/cms/src` or `packages/` (`pnpm check:slugs`). Client-specific things live in `modules/<tenant>` and in the client's own site.
- **Production has no backups.** Migrations are additive and forward-only: no dropped object, no changed signature, new checks only on new nullable columns.
- **The local stacks are shared.** There are two slots: slot 1 (`CMS_STACK_SLOT` unset) and slot 2 (`CMS_STACK_SLOT=2` on every `pnpm db:*`, `pnpm test:integration`, `pnpm test:delivery`, seed and browser command, run from your own worktree; `pnpm db:slot` prints its ports). Use a slot only if your brief says you hold it, and never stop, reset or reconfigure the other. Without one you may run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:slugs`, `pnpm check:schema`. Not `pnpm db:*`, `pnpm test:integration`, `pnpm test:delivery` or the browser suite. Write the browser spec anyway and say it was not run.
- **Never** read `.env*`, touch the hosted project, run anything `--linked`, deploy, or merge.
- **Editor-facing strings** go in `is.ts` in Icelandic and are listed in your report as DRAFT, each new or changed one. Einar approves them in his own words, string by string, before the change merges.
- **A change an editor can see** needs a line in the editor changelog in `docs/platform/STATUS.md`. Say in your report what an editor will see differently, in one or two sentences, so the coordinator can write it. While the editor is frozen (that file's top table says so), build nothing an editor can see unless your brief names the exception.
- **Visual work** is seen running by Einar before its PR opens: a local build and short recordings at normal speed. Don't open the PR for it; report that it is ready to show.
- **No client's details in this repository.** It is public: no contact details, prices, payment terms or correspondence, and no client's name in generic docs.
- **Dates in client components** are formatted through `apps/cms/src/lib/icelandic-date.ts`, never `Intl` with `is-IS`: Chrome has no Icelandic locale data, while Node, Safari and Firefox do, so a local test can pass and Chrome break.
- **Versions.** A PR that changes a shipped file of `packages/sdk` or `packages/rich-text` raises that package's version (`docs/runbooks/operations.md` §2, step 11).
- After editing a `package.json` version, run `pnpm install` before any script.

## Commands that trip agents

- **Node 22.** The shell's default is Node 20. pnpm 11, `pnpm db:*` and `tools/stack/supabase.ts` need 22: prefix such commands with `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"`.
- **Unit tests for the CMS:** `pnpm test` in `apps/cms` (or `npx vitest run --project cms` from the root). A bare `npx vitest run` in `apps/cms` collects integration and browser files and fails.
- **One browser spec,** holding slot 1: from `apps/cms`, `CMS_STACK_SLOT=1 npx playwright test e2e/<spec>.ts`. The suite starts its own CMS on port 3100, so stop any local preview first.
- **The CLI:** `pnpm --silent --filter ./tools/cli cli <command>` from the repository root.
- **`next build` stopping with "SecurityFatalError"** under an agent is Next.js 16's upgrade nudge: the installed version has an npm advisory. A retry passes within five minutes. Report the advisory; don't work around it.
- **zsh** doesn't split an unquoted variable into words, and reads `"$1:something"` as a modifier. Write `${1}` and loop over arrays. A check that prints nothing may not have run.
- **jsdom** doesn't model the native modal dialog. Focus and dialog behaviour need a browser spec.
- **Measuring a size** in a browser spec: `getBoundingClientRect` includes transforms, and a button just pressed is still springing back. Use `offsetHeight`.

## Work in a client's site repository

A client's `AGENT-CONTEXT.md` names the repository, its checks and its invariants. These hold for every site:

- **Never work in the site's main checkout, and never push its main branch.** A push there may show to the client at once. Use the branch and worktree your brief names; the merge is Einar's word.
- Read the site's own `AGENTS.md` or `README.md` first, and check the installed Next.js's docs (`node_modules/next/dist/docs/`) before relying on an API.
- **The client's copy is reproduced verbatim.** Never reword, correct or translate it.
- The site's integration follows `docs/runbooks/operations.md` §2, "The site's code" (Site 1 to Site 9); `apps/demo-site` is the reference.
- **Compare the whole output.** When a change must leave pages unchanged, compare complete built files against a build of the base, and build the base twice first: site builds vary run to run in the order of a few tags and rows. A comparison that strips part of the page can hide the defect; a second agent checks it.
- Atomic commits, one logical change each, each building on its own. Tag a rollback point before the first change if your brief says so.

## How a task ends

1. Work on the branch your brief names, in your own worktree. Tests first where there is logic.
2. Run the checks your brief allows. Leave full suites to CI.
3. Commit; push the branch; open a PR against `main`. The PR body says what changed, what was not run, and ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Commit messages end with the `Co-Authored-By` line your harness gives you.
4. Report: PR URL and full head sha, files changed, commands with pass and fail counts, choices the brief left open, new strings, what remains to run on the stack.

Reviewers: review the diff against `main`, judge it against the brief and the spec, not against its own tests. Findings as `file:line`, each Critical, Major or Minor; Minors don't block. On PASS post exactly `Review: PASS <full head sha>` as a PR comment, with `gh pr comment --body-file`, and say in your report whether the comment is there: a permission check sometimes refuses it, and the coordinator never posts a pass itself.
