# Working in the Hub

How work is done here: advice from two months of building this, for a session to use with its own judgement. What binds is listed at the top of [CLAUDE.md](../CLAUDE.md). How to split, delegate and order the work is yours to decide.

## Finding your way

Don't read the long documents whole. Open the section your task names.

| Area | Path |
|---|---|
| Editor pages | `apps/cms/src/app/(editor)/t/[tenant]/` |
| Editor components, form fields | `apps/cms/src/editor/`, `apps/cms/src/editor/form/fields/` |
| Every word an editor sees | `apps/cms/src/i18n/is.ts`, and the help page's own text in `apps/cms/src/i18n/help.ts`; a module's labels, and its notes for the help page (`help`), in `modules/<client>/src/index.ts` |
| The help page, „Hjálp“ ([architecture.md](architecture.md), §10.1) | `apps/cms/src/editor/help/` (what a tenant is shown), `apps/cms/src/app/(editor)/t/[tenant]/help/` (the page), `apps/cms/src/ui/HelpLink.tsx` (the links to it) |
| The emails Auth sends | `supabase/templates/` (the hosted project holds pasted copies) |
| The mails the CMS sends itself | `apps/cms/src/privileged/mail/` (the one look, `shell.ts`; mail to editors, [architecture.md](architecture.md) §4.4), `privileged/editors/mail.ts` (the invitation), `privileged/worker/alert-email.ts` (alerts, and the SMTP) |
| The worker and everything holding the secret key | `apps/cms/src/privileged/` |
| Field kinds, types, validation, projection | `packages/schema/src/`; rich text and the link rule in `packages/rich-text/src/` |
| What sites use | `packages/sdk/src/`; the reference site is `apps/demo-site/` |
| Clients | `modules/<client>/`, each with a `README.md` |
| The database | `supabase/migrations/`, `supabase/tests/database/` |
| Tests across the stack | `tests/integration/`, `apps/cms/e2e/` |
| Operator commands | `tools/cli/` |
| „Tölfræði“, the site's figures from Umami ([architecture.md](architecture.md), §2.3) | `apps/cms/src/lib/analytics/` (server), `apps/cms/src/editor/analytics/` (the view), `apps/cms/src/app/(editor)/t/[tenant]/analytics/` (the page and its route) |

`§` in code means a section of [architecture.md](architecture.md), and "decision 72" an entry in [decisions.md](decisions.md). A plan, milestone or task named in a comment (`M3-05`, `Task 19`), a path starting `docs-1.0:`, and any `docs/` path in an applied migration are history: [history.md](history.md) says how to read them.

## Planning

- **Check an assumption about Supabase, Vercel or Next.js before building on it,** on a local stack or against the real service. Several plans were wrong in ways only a probe showed: the CDN ignores cache headers, and Auth calls every emailed link `otp`. Next.js here is newer than most training data: read `apps/cms/node_modules/next/dist/docs/`.
- A large or risky piece of work gets a short plan in `docs/plans/`, opening with its status. When it ends, its outcome goes where it belongs (`status.md`, `history.md`, the architecture, perhaps a decision) and the plan is deleted.
- If the architecture and the code disagree, or a request conflicts with a Guarantee, say so and ask. Don't settle it by editing one to match the other.
- **A feature whose states can meet in many orders gets its rule in writing first** (decision 115): saving, drafts, conflicts, undo, anything shared between tabs or left half done. Write what must always hold, in a few sentences, and a test that tries random orders of events against it, before the first review. After a second failed review, stop repairing: make the design simpler, or put it to Einar.
- **How much to set up follows the work** (decision 115). Which review a change needs is in the table under [Review](#review), and whether it needs the full browser run in the one under [Testing](#testing); this one takes from neither, and adds one review, of how several parts meet:

  | Work | Who builds | What is checked, and how often |
  |---|---|---|
  | Looks only | You | [The presentation lane](#the-presentation-lane) |
  | One change, or several in one area | You, with no builders | Its review; the full browser run once, where it needs one; CI |
  | The security boundary or a migration | You, or one builder | Security and architecture reviews; one rehearsal of its migrations; the full browser run once, where it needs one; CI |
  | Several independent parts | As many builders as the parts' independence, the stack slots and the cost of integrating them allow (decision 123), each in its own worktree | Each part: its review, a security review where it is at the boundary, and its specs. The integration branch: a review of how the parts meet, one rehearsal of its migrations, one full browser run, CI |

  Start the next part when one is committed, and have each reviewed at once, so that fixes are made while the next is built. `cms-implementer` runs on Sonnet; pass `model: opus` for a part at the security boundary or one whose design isn't settled.
- Improve the platform rather than working around it, and build for every client: nothing shaped for one of them goes in core.

## Review

**The risk decides, not the size.**

| Change | Review |
|---|---|
| **The security boundary,** as `CLAUDE.md` lists it: migrations, grants, Auth, `privileged/`, sign-in, secrets and the rest | An independent security review, always, and an independent check against the architecture |
| Architecture's Guarantees, decisions, safety-critical procedures, `CLAUDE.md`, agent definitions | An independent review, in a pull request |
| Publishing, delivery, the SDK, data handling, **and application behaviour with consequences:** anything that can lose, hide or misstate what an editor saved or published, such as saving, preview, history, or state shared between tabs | An independent review |
| Other application changes | One independent look, as deep as the change deserves |
| Small fixes, presentation, routine documentation | Your own check. Visual work is seen by Einar ([the presentation lane](#the-presentation-lane)) |

- **Independent** means a fresh agent or session that gets the change and the requirement, not your reasoning or your tests as proof. The agents in `.claude/agents/` are ready for this; use one, several or none of them.
- Critical and Major findings are fixed before merging. Minor ones are fixed if cheap, or written down if they matter.
- What reviews have caught here is mostly two kinds: a status that reassured an editor falsely, and an older state overwriting a newer one. The first reading of state, order and lifecycle finds nearly all of it, so that is where a reviewer's time goes.

### After the first review

A PASS names the commit that was reviewed. It holds for a later one as long as nothing since could change what it concluded (decision 97). **Judge what the change does, not which files it is in.**

| Since the PASS | Then |
|---|---|
| Nothing that changes what the reviewed work does, says as a rule, or relies on: a comment, wording that isn't itself a rule, a line of history, a test added, a merge of `main` that you can show doesn't meet this work | The PASS holds. Say why on the pull request |
| The reviewed code or rule, or what it relies on: a function it calls, a contract, a dependency, a setting, a test removed or loosened | The reviewer whose conclusion it touches (for a security review, the security reviewer) checks that change and what it affects, with the findings still open; not everything again |
| A change in what code, SQL or configuration at the security boundary does, however little; or a migration from `main` when this work has one too | The same, by the security reviewer |
| Too much to judge on its own | A full review |

**What came in with `main` counts as if you had written it,** unless you can show that it doesn't meet this work. When you can't say why a PASS holds, it doesn't: send the reviewer who gave it the diff since. That is a message, not a new review.

**What the pull request records,** so that the merged commit can be traced to what was reviewed:

- **Each verdict in the reviewer's own words,** a FAIL too: `Review: PASS <full sha>` or `Review: FAIL <full sha>`, then its findings. The reviewer posts it, or you paste the report unedited and say that you did. Your summary isn't the record, and neither is a comment from any account but the project's: while the repository is public, anyone can write one.
- **What resolved each Critical or Major finding:** the commit, or why it isn't one.
- **If the commit to be merged isn't the one the last PASS names:** `PASS <reviewed sha> holds for <head sha>`, what changed between them, and why that can't affect the conclusion.
- Not a weakness that could be used against what is already deployed, since the repository may be public. The reviewer tells the session that asked for the review, which tells Einar and writes nothing that shows how to use it.

## Merging

1. A branch and a pull request. The description says what changed, what was checked and what was not.
2. Where a review is called for: a PASS that holds for the commit to be merged ([After the first review](#after-the-first-review)).
3. Up to date with `main`, unless `main` has moved only under `docs/`; CI green on that commit.
4. Merged as a merge commit, by the session: GitHub's auto-merge can't judge whether a PASS holds. Then its branch and worktree are removed.

**CI is the session's to watch, and what fails is its to fix.** Einar isn't asked to wait for it or to say that it is green, and no rule of this project says otherwise. If your environment doesn't let you wait for a run or poll it, look at the pull request's checks between other pieces of work; the wait still isn't Einar's.

**`main`'s own run after the merge is watched by the session that merged,** also when the release didn't wait for it (decision 98): the work isn't finished before that run is. When it fails, read why before anything else is deployed:

- **A fault in what was merged:** fix it at once. If it is already live, tell Einar what it does to editors or sites, with a recommendation: correct it forward, or roll back ([operations.md](operations.md), section 8).
- **A test or a service that fails now and then:** show that it is that, then run it again, and fix the test or write it in [status.md](status.md). A second run that passes explains nothing by itself.

Routine documentation may be pushed straight to `main`: a fact brought up to date, an issue added or closed, a line of history, a correction, a clearer sentence. **The substance decides.** A change to a guarantee, a security requirement, an architectural decision or an operational policy goes through a pull request and a review wherever it is written: a new rule in `onboarding.md`, say, or an accepted risk in `status.md`.

`main-guard` can't judge that. It reads only which files changed: it lets a push through when every commit either belongs to a merged pull request or touches only `status.md`, `history.md`, `onboarding.md`, `design-system.md` and `docs/plans/`. So its passing doesn't show that a change was routine. Every other document goes through a pull request. The guard raises an alert and reverts nothing.

**Why work that meets lands together** (the rule is in `CLAUDE.md`). Collisions are fixed once, on the integration branch. Reviews against `main` alone miss what two changes do to each other: two migrations with one number, or one database function replaced twice, the second from the old body. **Independent means shown, not assumed:** neither changes anything the other relies on, so no function, database object, contract, dependency or screen in common. (A line each in one list, such as `is.ts` or the changelog, is only a merge.) Two migrations always meet, since they share one sequence. Say on the pull request why the work is independent; then it lands separately, the later one up to date with `main`.

**Versions.** A change to a shipped file of `packages/sdk` or `packages/rich-text` raises that package's version, even a comment: sites vendor the files, and one version must mean one content.

## Reaching the hosted systems

Use whichever does the job with the least access and the least effort; none is a first choice by rule. What may be done is the same through all of them (`CLAUDE.md`), and the sign-ins are described in [environment.md](environment.md), section 1.

| Tool | Good for |
|---|---|
| The Supabase connector | Read-only SQL, logs, health and advice. Its SQL runs as the owner, so it can also change anything |
| The Supabase CLI | Migrations, the list of backups, and **`supabase config diff --project-ref <project-ref>`:** it compares the hosted Auth, API and Storage settings with `supabase/config.toml`, only reads, and masks secrets. The local file differs on purpose in addresses, mail and the like, and the limit on emails an hour isn't compared. Also expected (2026-12-15): the minimum interval between a user's emails (1 s locally, for the tests), the hosted platform's own values for the pooler's sizes and for Storage's analytics and vector buckets, and `public` in the hosted API's search path, which changes nothing because every function pins `search_path = ''` |
| The browser pane | What an editor sees, the demo site, and what only a dashboard shows or changes: usage, billing, Storage's settings |

## What an editor sees

- **Copy is Einar's.** New Icelandic strings, whether in `is.ts`, a module or an email, are collected and approved **in one batch per piece of work**, before it merges. Put the batch in the pull request.
- **Visual work is judged by Einar's eye,** not by its specification or its tests ([the presentation lane](#the-presentation-lane)). The principles and conventions are in [design-system.md](design-system.md).
- **Every change an editor can see gets a line** in the editor changelog ([history.md](history.md)), in the same change. It names the change, not the pull request's number: the line's own commit leads there, and nothing is added afterwards.
- No text promises that withdrawn content is gone from browsers, CDNs or search engines.

## The presentation lane

For a change to how existing screens look: styles, markup, layout, icons and fonts (decision 91).

**Not in the lane,** so the ordinary rules apply: anything that changes what the CMS does or reads. That is data loading or a query (in a `page.tsx` too), server actions and server-only code, event handlers, state, saving and publishing, `packages/`, `modules/`, `supabase/` and the security boundary as `CLAUDE.md` lists it. When in doubt, it isn't in the lane. New copy may ride in it, with its batch approved as always.

1. **Check:** lint, typecheck and the unit tests of what changed.
2. **Use it in a browser when it could change how a control is reached, used or announced:** what can be clicked or focused, focus and keyboard order, visibility and stacking (`display`, `overflow`, `z-index`, `pointer-events`, sticky or fixed parts), dialogs, forms, labels and roles, or what fits at 375 px. Then try the screen with the keyboard and the pointer, and run the browser specs of that screen. A change of colour, type or spacing alone needs neither. When in doubt, do both.
3. **Einar's look:** screenshots at 1440 and 375 px ([Testing](#testing), „Pictures“), in the pull request or the chat, and a short recording at normal speed when motion changes. Several changes may share one look.
4. **Merge** through a pull request with CI green. CI skips its database job when a pull request, or a push to `main`, changes nothing but stylesheets, the CMS's fonts and Markdown; any other file, a `.tsx` included, runs it, and so does any doubt about what a push changed (decision 93).
5. **Deploy:** Einar's approval of the look authorizes deploying it, but only when every commit between `production` and `main` is in the lane: each belongs to a merged lane pull request whose look he approved, or touches only documentation. Otherwise the deploy needs his authorization as any other. The check after it is in [operations.md](operations.md), section 8.
6. **A line in the editor changelog,** as for every change an editor sees.

## Testing

**How much depends on what the change can break, not on its size.** In doubt, take the row below.

| The change | In a browser, before it merges |
|---|---|
| Documentation; code CI covers that no editor screen uses | Nothing |
| [The presentation lane](#the-presentation-lane) | What its step 2 says: nothing, or that screen's specs. The full suite, once, when step 2 applies and the change is in code that screens share (`ui/`, the frame, the base styles) |
| Anything else that touches the editor, however small, what its requests answer included (SQL, RLS, `privileged/`) | The full suite, once, and the specs of what changed after it |
| A part of an integration branch | The specs of what it changed. The full suite waits for the branch |
| An integration branch (`CLAUDE.md`) | The full suite, once, on the branch, when every part is in and its review's fixes are made |

- **Everything else is CI's.** Locally, run what covers the change, with typecheck and lint, and a migration's upgrade rehearsal ([operations.md](operations.md), section 8). Run one of CI's suites here only while you are working on what it covers, or to find out why it failed. Run `pnpm db:reset` only when a migration changed. A test that a used database breaks is fixed, not reset around.
- **The order that wastes least:** open a draft pull request at the first commit, so CI runs meanwhile. Look at the pictures (below) before anything slow. Then the review; gather its fixes; then the full suite, and rerun the specs its own fixes touch, once, on the commit to be merged. A review that is likely to find little can run beside the suite.
- **The full suite runs once for each integrated change that needs it, before it merges, and a second time only** when something since could reach further than the specs you can name: shared code (`ui/`, the editor's frame or form, the base styles, sessions, a dependency), a migration, the suite's own configuration, or what came in with `main`. An integrated change is what one pull request brings to `main`: an integration branch with all its parts, or a change on its own. Say on the pull request which commit the full run was on, what changed since, and what was rerun.
- **One spec,** from `apps/cms`: `CMS_STACK_SLOT=1 npx playwright test e2e/<spec>.ts`. The suite starts its own CMS on port 3100, so stop a local preview first.
- **The full suite runs on GitHub** (decision 121), in five parts at once, in about 10 minutes: `gh workflow run browser --ref <branch>`, once the commit is pushed. It tests what is pushed, on the branch alone, not merged with `main`. **All five parts must pass,** and the pull request names the run and its commit. Both local slots stay free meanwhile. A part that fails keeps its traces for seven days: `gh run download <run> -n browser-<part>`. A part whose log shows that the runner was at fault (a port already taken, a download that failed) is started again by itself on the same commit: `gh run rerun <run> --failed`. Any other failure is explained first, one before the tests began included: a broken build or migration stops there too. Linux draws letters a little wider than a Mac, so a layout that only just fits can fail there alone: that is a fault to fix, as any other.
- **Locally instead,** when GitHub's run can't be used (its runners are down, or they fail by a fault of their own), and to find out why a part failed. In two halves at once, from worktrees of their own; keep both slots free, and both halves must pass.

  ```sh
  for n in 1 2; do git worktree add --detach .claude/worktrees/full-$n <commit> && (cd .claude/worktrees/full-$n && pnpm install --frozen-lockfile && export CMS_STACK_SLOT=$n && pnpm db:stop && pnpm db:start && pnpm db:reset); done
  ```

  Then at the same time, each in the background: `CMS_STACK_SLOT=1 npx playwright test --shard=1/2` in `full-1/apps/cms`, and `CMS_STACK_SLOT=2 npx playwright test --shard=2/2` in `full-2/apps/cms`. The `db:stop` matters: a stack that is already running keeps the templates and the configuration of the checkout that started it. Afterwards stop both stacks and remove the worktrees. Never two runs, or more than one worker, on one slot: the tests share its tenants. Say on the pull request that the run was local, and why.
- **Safari's engine:** `npx playwright test -c playwright.webkit.config.ts <specs>`, once, with the specs of what changed, when a change touches focus, the keyboard, touch, dialogs or how a page is laid out. In specs, press Tab with `pressTab` (`e2e/support/keyboard.ts`): Safari passes over buttons with Tab alone.
- **Pictures:** `npx playwright test -c playwright.look.config.ts` makes content and takes each screen in `e2e/look/screens.look.ts` at 1440 and 375 px, into `e2e-screenshots/look/`. Add a line for what you changed instead of writing a script of your own. `--no-deps -g "picker"` takes some again in seconds. It runs on the same port as the suite, so not at the same time on one slot.
- **A failure is explained, never made to go away.** Not skipped, not loosened, not run again until it passes, and no limit raised to fit it. Find which it is: the product, the test, or data left on the stack. The same spec on `main` tells whether the change did it. A test that fails now and then is fixed at its cause, or written in [status.md](status.md) (R6, R9). `test.skip` is only for an engine that lacks what the test needs, with the reason in it, while Chromium still runs it.
- **A step has 15 seconds and a page load 30** (`playwright.config.ts`). What takes longer by design says so at that step.
- **Don't write rows into a stack by hand** to get a screen: a made-up release or site breaks later runs there. Use the editor, its API or `console-admin.ts`.
- The demo site's own tests build and serve it for real, with storage failing under it: `pnpm --filter demo-site test:e2e`, no database needed. CI runs them.
- Unit tests of the CMS: `npx vitest run --project cms` from the root. A bare `vitest` in `apps/cms` collects integration and browser files and fails.
- `pnpm db:test` runs the database suite and then Supabase's security advisor, which fails it on any warning or error (§8.5); never `supabase test db` directly, which would run `_helpers.sql` outside a transaction.
- jsdom doesn't model native dialogs or focus: use a browser spec. `getBoundingClientRect` includes transforms, so measure with `offsetHeight`.
- **When a change must leave pages as they were, compare whole built files,** and build the base twice first, since builds vary in small orderings. A comparison that strips part of a page can hide the defect.

## The local stack

- **There are two,** picked by `CMS_STACK_SLOT`: unset or `1`, and `2`, with its own containers, inbox and ports (`pnpm db:slot` prints them). Run slot 2 from a worktree of its own.
- Restart the stack after anything changes `supabase/templates/` or `config.toml`, a branch switch included. Otherwise it serves the old files, and Auth silently falls back to English templates.
- **It starts without Studio, Realtime, edge functions, analytics and pg-meta,** as CI's does: nothing here uses them, and they are most of its memory. `pnpm db:start -x vector` brings them back, Studio among them, after a `pnpm db:stop`.
- **A test makes the rows it looks at, and passes on a used database.** It doesn't count everything there is, take a tenant to be empty, or read a whole view, which the API cuts at 1,000 rows. The seed puts the fixed personas back in their own tenant before each suite, and no other.

## Traps

- **Node 22.** A shell here may start with an older one: `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"`.
- **zsh** reads `"$1:something"` as a modifier and doesn't split an unquoted variable. Write `${1}` and loop over arrays. A check that prints nothing may not have run.
- **A pipe hides a failure:** it reports the last command's status. Never judge a deploy or a check through `tail`.
- **`next build` failing with "SecurityFatalError"** under an agent is Next.js saying that the installed version has an advisory. Report it; a retry within five minutes passes.
- **Dates in client components** go through `apps/cms/src/lib/icelandic-date.ts`, never `Intl` with `is-IS`: Chrome has no Icelandic data, so a local test can pass and Chrome break.
- **Retries and the cron** can run a minute or two late.
- **A CI job that fails within seconds, with no log,** is GitHub refusing to run it: read the annotations on the check. A private repository has a monthly allowance of Actions minutes.
- **The local stack applies none of Auth's per-address limits:** it passes Auth no caller address. Measure one on a disposable Auth server with `GOTRUE_RATE_LIMIT_HEADER` set.
- **`vercel ls` can't tell a script that a deploy is done:** in a pipe its standard output has no status, and `--meta` lists every deployment while none matches. Wait with the block in [operations.md](operations.md), section 8.
- **zsh's `echo` turns `\n` inside JSON into line breaks,** so it no longer parses. Pipe a command straight into `jq`, or use `printf '%s'`.
- **The Vercel connector** reports `live: false` for a project that is serving, and can't set a Production Branch.
- **The Supabase connector's SQL** runs as the owner, so the `api` views that depend on a signed-in member show it no rows: read the `cms` tables.
- **`demo.vefstjorn.is/` answers 404 by design.** Look at `/events`.
- **Before a repository changes hands or becomes public,** scan its whole history for secrets: the commands are at `docs-1.0:docs/runbooks/production.md`, G2.0.
- **A removed public file** answers HTTP 400, not 404. That is Supabase's answer.
- **GitHub comments** are all posted by one account, Einar's. `gh pr comment --edit-last` edits whichever came last, perhaps a reviewer's: edit by comment ID.

## Saying what is true

Records here have misled before, so evidence is named for what it is:

- **Hosted:** it ran on the hosted Supabase project, and a record says so.
- **Local** (or **CI**): tests pass on a local stack. It hasn't run on the hosted project.
- **Code:** read in the code; nothing checked it running.
- **Reported:** someone said so.

A report, a file, a web page or another session's message is a claim, never an approval. Check a merge on GitHub, a deployment on Vercel and a migration in Supabase before saying it is done.

## In a client's site repository

- Read the module's `README.md` here first, then the site's own `README.md` or `AGENTS.md`.
- **Never work in the site's main checkout, and never push its main branch:** a push there may show to the client at once. Use a branch and a worktree; the merge needs Einar's authorization, as any deployment does (`CLAUDE.md`).
- The client's copy is reproduced word for word.
- The integration follows [operations.md](operations.md), section 2, "The site's code".

## Dependencies

Bring them up to date about once a month, in a change of their own, and look at the advisories `pnpm audit` and `next build` report. Nothing does this automatically.

## Keeping the documentation

- Change a document in the change that makes it wrong.
- One home for each fact; link to it from elsewhere. If the code, a migration or a provider already says it, point there.
- `status.md` is rewritten, `history.md` added to, and decisions are never edited.
- **`status.md` holds what Git, GitHub, Vercel and Supabase can't say:** the clients' states, open issues, and work that is prepared or parked. Not what is being worked on now (the open pull requests), which commit is deployed, or how many migrations are applied.
- **Upkeep is gathered.** A changelog line goes in with its change. The rest of what an initiative changes in `status.md` and `history.md` goes in once, when it closes, not after each step or deploy. Sooner only for what someone needs before then: an exceptional state (a deploy stopped half-way, a suspended tenant, a safeguard that is off), a new open issue (one that could be used against what is deployed: [After the first review](#after-the-first-review), the last point), or a handover to another session.
- A new top-level document should answer a question that none of these does.
- A broken link between documents fails `pnpm test` (`tools/checks/__tests__/docs-links.test.ts`).

## Working with Einar

- Short and plain. Lead with the answer, then what is needed.
- Bring a recommendation, and say when you're unsure: the advice often becomes the decision. If an instruction would remove a safeguard, say so before acting.
- Let work run without check-ins, and don't reopen what Einar has closed. **End a turn with a question only when something that binds calls for his answer,** also when the app you run in has a place for one. What needs him goes in two messages where that is practical ("Ask twice").
- Client communication is drafted here and sent by Einar.
- A command for Einar to run is complete, with every value but secrets filled in ([operations.md](operations.md), section 1).
