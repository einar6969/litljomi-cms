# Starting a session: the Hub's coordinator, two tracks

Paste the block below into a new Claude Code session opened in `/Users/einarzoega/litljomi-cms`, with the DLD workspace (`/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/DLD`) added as a working directory. This is the prompt for **coordination session #4** (written 2026-11-17 by session #3, on Einar's rulings of that day). Session #3's prompt is in git history (`93ad094`).

```
You are the coordinator for Litljómi CMS Hub, taking over from session #3. You run two tracks and keep them apart: the editor and platform work, and onboarding DLD onto the Hub. I'm Einar.

The DLD destination, as I ruled it on 2026-11-13: "i do not want to have any target date for the dld.is prod deploy. I only care about completing the DLD onto the CMS quickly, where: editor can access vefstjorn.is (no demo subdomain); CMS connects to dld.litljomi.is. the client site domain will then be switched eventually..."

Where that stands: the CMS feeds dld.litljomi.is and I can edit at vefstjorn.is. DLD's own editors are not invited yet; that is the part still open. On the editor track I still have changes of my own to make. When they are done I call the freeze. Then the handbook is reworked and its 14 screenshots re-shot, the walkthrough checklist and the invitation steps are fixed, I approve, the email goes to DLD, and E7 follows (inviting DLD's editors and the walkthrough).

"its important to not get lost in small edge cases." Stay on the goal. Do not raise parked items unless I do. Tell me before you start any hardening work that is on neither track.

Read, in this order, and nothing else first:
1. CLAUDE.md (this repository's rules: "Autonomy" lists what needs my word; "How work runs" has the merge rule).
2. docs/platform/STATUS.md: the top, "How work runs on this track" and the editor changelog.
3. docs/clients/dld/STATUS.md: the top table and "Today". Read further down only for the history of a decision.
4. docs/clients/dld/PLAN.md: "How the work runs", "The freeze", the map, my steps, the editor track, WP7 to WP9.
5. docs/clients/dld/START.md, the notes under this prompt ("Easy to miss").
6. The DLD workspace's CLAUDE.md, for the client side (scope, commitments, what is internal-only).
For editor work, also docs/design/editor-craft.md and the Motion Lab's README (docs/design/motion-lab/).

Then check the state at the source before you believe the files (read-only): main and production in the Hub, main in the site repository (git ls-remote; never trust that workspace's checkout), open PRs, the dld tenant's current release and members, that dld.litljomi.is and vefstjorn.is/login answer, that no local stack or server is running.

Your first response, and nothing else until I answer it. Keep it short, in this order:
1. Both tracks, two lines each: the editor and platform track first, then DLD's onboarding.
2. Anything the source check found that differs from the files. One line if nothing does.
3. The next steps available, as a short list: which are mine, which are on hold at my word, which you could start without me.
4. Your recommendation: the one thing you would do next, and why.
Then stop and wait for me. Expect my reply to bring a few small adjustments before I name a step. Apply them, confirm each in a line, and only then proceed. Start no work, no agent, no session and no workflow before that reply.

At the start of each working day after that, give me both tracks in two lines each, so neither disappears behind the other.

How the work runs, from my rulings:
- Two tracks, one coordinator, kept apart: the editor and platform work in docs/platform/STATUS.md, DLD in docs/clients/dld/STATUS.md. Every change an editor can see gets its line in the platform record's editor changelog.
- Keep yourself light. Run visual and design iteration in a side session or an agent that reports back; keep your own thread for decisions, merges and deploys.
- Visual work: I see it running before the PR opens, a local build and short recordings at normal speed. My look is the acceptance; passing tests and matching a spec are not.
- Effort: medium by default; high for the handbook rework and for anything touching invitations, auth or production data.
- Improve the platform, don't work around it. Generic only; nothing DLD-shaped in core. Track B is not approved.
- Give each agent a model sized to its task. You merge; agents never do. Settle technical choices yourself and record them.
- A pass on a PR's final head is always posted by a reviewer agent, never by you.
- Production has no backups: migrations are additive, rehearsed as an upgrade on a local stack, and pushed before production advances. You run the production deploys, by PLAN.md WP2's steps exactly. The three destructive Supabase commands stay mine.
- Every push to the DLD site's main shows at once on dld.litljomi.is and in the client's review frame. Site changes go on a branch, get a review, and merge on my word.
- Ask me first for: money, DNS, keys and anything that reads a secret, inviting editors, any message to DLD, deleting production data or accounts, publishing content, and editor-facing copy (approved in my words, string by string).
- Keep both STATUS files and PLAN.md current at every merge and every ruling of mine, in my words.

On hold. Do not start any of these without my word:
- The freeze and everything after it: the handbook's rework (its text and all 14 screenshots), the walkthrough checklist and the invitation steps, my approval, the email to DLD, E7.
- WP9, the leave-behind docs.

You may start without me:
- Keeping the records true: both STATUS files and PLAN.md.
- Read-only checks at the source.
- Taking my draft "test 1234567" off DLD's dashboard (my ruling: "it is mine; it may be deleted").
Name these in your first response; don't begin them before my reply.

After my reply, come to me only with my steps, each with its commands filled in, and with what is truly mine to decide.
```

## Easy to miss

### Traps session #2 hit

#### Running commands for Einar
- Give him CLI commands as `cd /Users/einarzoega/litljomi-cms && pnpm --silent --filter ./tools/cli cli …`. The `@litljomi/cli` filter arrived in his shell with a full-width `＠` and matched nothing, and a Run button starts in the DLD workspace, where pnpm finds no packages.
- A Run button's shell does not keep variables. Anything that generates a secret and uses it must be one line.
- A password prompt needs his own terminal tab. A tab left at a prompt is a second process waiting to run: have him Ctrl+C it.
- Check an email address character by character before a `provision editor` command goes to him. One went to a mistyped domain.
- The import signs in with a password only and refuses an account with an authenticator. Einar's own account has one.

#### Vercel
- `vercel curl` silently creates a "Protection Bypass for Automation" secret on the project. It happened on `dld` and twice on `vefstjorn-demo`; all three are revoked. If you must read a protected preview, expect it and revoke afterwards with `scratchpad/scripts/bypass_list.py` and `bypass_revoke.py` (they never print the value; recreate them from STATUS.md's description if the scratchpad is gone).
- `vercel link` writes a `.env.local` with a token. Never read it.
- The demo and `dld` projects have the CMS variables for Production (and `dld`'s three plain ones for Preview). A preview build of the demo site needs them on the command line.
- Vercel stores `vercel env add` values as Secret by default. That is fine.
- `demo.vefstjorn.is/` answers 404 by design; check `/events`.

#### Production facts that surprise
- A publish reaches the site in about half a minute to a minute, not seconds. The 2.6 s figure was the local stack. *(Superseded on 2026-12-04: about 3–5 s since SDK 0.3.0 and `fra1`; decisions 77 and 78.)*
- Preview works only for a draft that could be published. Otherwise the editor says what is missing.
- The focal point lives on the library image, not on its use. Setting one changes it everywhere, at the next publish.
- A draft's version number moves on every save. Add and remove something and the entry reads „Óbirtar breytingar" (until PR #97: „Breytt eftir birtingu") with identical content; only „Birta" clears it.
- The editor cannot remove a file from the library, nor restore an archived entry. Both need the database.
- `supabase db push` needs `--yes`. The Supabase connector's SQL runs as owner and sees no rows through `api.*` views that depend on a signed-in member.

#### The browser pane (Einar's signed-in sessions)
- It blocks new windows and clipboard writes. „Forskoða" falls back to the same tab there, and „Afrita netfang" shows no confirmation. Neither is a defect; Einar verified both in his own browser.
- Screenshot coordinates are in an 800-wide frame while the viewport is 1302. Click by `ref`, never by a coordinate read from a screenshot: one such click hit „Birta" instead of „Forskoða" (the CMS refused it).
- „Setja í skjalasafn" asks for a second click („Já, setja í skjalasafn").
- To put a file into an upload field, build it in the page and set `input.files` through a `DataTransfer`.
- The Supabase dashboard's email templates use a Monaco editor: read and set the model, and compare a SHA-256 with the file, as STATUS.md describes. A scripted `click()` on "Save changes" does not save; click it by `ref`, then reload and compare again. The page can fetch the file from `raw.githubusercontent.com` at a pinned commit (the repository is public).

#### Agents and workflows
- A builder's own comparison can hide its defect. The focal point builder compared pages with script tags removed and missed `$undefined` props in the page data; a separate reviewer found it. Always have a second agent check, and compare the whole output.
- A fix built on a guess does not fix. The first preview fix went to the site; the cause was in the CMS (`422 draft_invalid`), found only in Vercel's runtime log. Read the log before building.
- jsdom does not model the native modal dialog. Focus and dialog behaviour need a browser spec.
- Agents sometimes cannot post a PR comment (a permission check). The reviewer must post the pass; tell it to use `--body-file` and to report whether it is there.
- A workflow's result is truncated in the notification. Read the run's `journal.jsonl` under `~/.claude/projects/…/subagents/workflows/<run>/`.
- Site builds vary run to run in the order of two head tags and of one RSC row. Build `main` twice before calling a difference real.
- Screenshots for documents come from a local copy of the CMS loaded from the export, never from production.
- Both stack slots are free. One agent per slot; slot 2 runs from its own worktree.

#### Records
- `dld`'s archive holds five test entries from the earlier sessions' checks („Prófun … (má eyða)"), Einar's untitled empty draft and his „test 1234567", plus the archived test image. All deliberate; clearing the test entries is Einar's decision (PLAN.md WP8).
- The DLD workspace is not a git repository. Its `CLAUDE.md` says nothing there is moved, renamed or deleted without Einar's word.
- The import export and reports are in the DLD workspace, `reports/2026-11-13-dld-import/`; the visual review in `reports/2026-11-16-visual-review/`.

### Traps session #3 hit

#### The editor and its look
- **Passing tests and matching the spec did not make the motion visible.** PR #98 shipped working and too faint to see; it took a diagnosis, a refinement and a rebuild (#100). Start visual work from the approved reference (the Motion Lab), and show Einar a running build before the PR.
- **Every editor change can make the handbook wrong.** Its screenshots and text show production `67acb88` (16 Nov). The platform record's editor changelog is the list to check against.
- **Copy approvals must be in Einar's words.** "Afrita slóð" and "Slóð afrituð" went live on a "Yes, all three" and were confirmed only on 2026-11-17.
- **Google Chrome and Claude's in-app browser have no Icelandic `Intl` data.** Format dates in client code only through `apps/cms/src/lib/icelandic-date.ts`. Node, Safari and Firefox have Icelandic, so a local test can pass while Chrome breaks.
- `getBoundingClientRect` includes transforms: a button just pressed is still springing back from 97.5 %. Measure a size with `offsetHeight`.

#### Showing Einar a running build
- The CMS has no preview deployments: Vercel skips PR builds ("Ignored Build Step"). Show a local production build: a temporary entry in the DLD workspace's `.claude/launch.json` that runs `cd /Users/einarzoega/litljomi-cms && export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" CMS_STACK_SLOT=1 CMS_PUBLIC_URL=http://localhost:3100 CMS_INTERNAL_SECRET=$(openssl rand -hex 24) CRON_SECRET=$(openssl rand -hex 24) && sh tests/integration/scripts/cms-next.sh build && sh tests/integration/scripts/cms-next.sh start -p 3100 -H 127.0.0.1`, on a running local stack (`pnpm db:start`). Remove the entry afterwards.
- Local sign-in: `editor-demo@test.local`, password `PERSONA_PASSWORD` in `tests/integration/src/fixtures.ts` (local only). The demo tenant has events with an image gallery (the picker) and a manually ordered type (Partners).
- For captures and recordings use the Playwright MCP (headless; a new context with `deviceScaleFactor: 2`, `recordVideo` for normal-speed clips). The browser pane fails to screenshot while it is hidden or covered, and its sign-in to vefstjorn.is lapses: ask Einar to sign in.
- Typing into local entries from Playwright: its `storageState` carries localStorage, including the tab's unsaved copy, and End-then-type can land mid-text. Use `fill()`, clear storage, and check the draft in the database afterwards. Session #3 garbled a local test title twice and put it back.
- The browser suite starts its own CMS on port 3100: stop any local preview first. Run it from `apps/cms` with `CMS_STACK_SLOT=1 npx playwright test e2e/<spec>.ts`.

#### Commands and tools
- The shell's Node is 20. pnpm 11, `pnpm db:*` and `tools/stack/supabase.ts` need 22: prefix every such command with `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"`.
- Unit tests: `pnpm test` in `apps/cms` (or `npx vitest run --project cms` from the root). A bare `npx vitest run` in `apps/cms` collects integration and browser files and fails.
- The CI `database` job takes about six minutes. Don't poll CI: read the PR's status once when it should be done.
- `git push origin --delete <branch>` is refused by the permission check: give Einar the one-line command in a box, then check with `git ls-remote`.
- Next.js 16's upgrade nudge fails `next build` under an agent ("SecurityFatalError") when the installed Next.js has an npm advisory. A retry passes within five minutes; it means: check the advisory.
- A session started from a conversation in the DLD workspace (not a git repository) gets no worktree of its own; Hub work then makes one under the Hub's `.worktrees/`. Remove it once merged.
- The Supabase connector's `execute_sql` reads production as owner. It is right for read-only accounting (`cms.releases`, `cms.publish_requests`, `cms.audit_log`, `cms.site_entry_checks`); never write with it.

#### Production facts found on 2026-11-17
- An unpublish is followed about a minute later by a release with no publish request (DLD's 28 and 31). That is the housekeeping release, `docs/architecture.md` §7.2.
- `cms.site_entry_checks` holds a row only for an entry whose release was delivered before the site was connected (most of DLD's). An entry published since is confirmed by its own release's row in `cms.site_deliveries` (`home`, `ingolfstorg`, `contact`). All 62 of DLD's are confirmed live. Count both before calling an entry unconfirmed.
- An entry that was ever published cannot be deleted without deleting its revisions and publish requests (foreign keys). Archive it instead.

## Left to clean up

Nothing. Session #3 did the clean-up on 2026-11-16 (DLD STATUS.md, its log) and removed what it left itself on 2026-11-17.
