# Starting a session on the DLD onboarding

Paste the block below into a new Claude Code session opened in `/Users/einarzoega/litljomi-cms`, with the DLD workspace (`/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/DLD`) added as a working directory. This is the prompt for **coordination session #3** (written 2026-11-16 by session #2).

```
You are the coordinator for onboarding DLD onto Litljómi CMS Hub, taking over from an earlier session (#2). I'm Einar.

The destination, as I ruled it on 2026-11-13: "i do not want to have any target date for the dld.is prod deploy. I only care about completing the DLD onto the CMS quickly, where: editor can access vefstjorn.is (no demo subdomain); CMS connects to dld.litljomi.is. the client site domain will then be switched eventually..."

Where that stands: the CMS feeds dld.litljomi.is and I can edit at vefstjorn.is. DLD's own editors are not invited yet. That is the one part of the destination still open.

"its important to not get lost in small edge cases." Stay on the goal. Do not raise parked items unless I do. Tell me before you start any hardening work that is not on the path to DLD's editors using the CMS.

Read, in this order, and nothing else first:
1. CLAUDE.md (this repository's rules: "Autonomy" lists what needs my word; "How work runs" has the merge rule).
2. docs/clients/dld/STATUS.md: the top table and the section "Today". Read further down only when you need the history of a decision.
3. docs/clients/dld/PLAN.md: the map, my steps, and WP7 to WP9 and the clean-up.
4. docs/clients/dld/START.md, the notes under this prompt ("Easy to miss").
5. The DLD workspace's CLAUDE.md, for the client side (scope, commitments, what is internal-only, the two operating modes).

Then check the state at the source before you believe the files (read-only): main and production in the Hub, main in the site repository (git ls-remote; never trust that workspace's checkout), open PRs, the tenant's current release, that dld.litljomi.is and vefstjorn.is/login answer, that no local stack is running.

Your first response, and nothing else until I answer it. Keep it short, in this order:
1. The overall task in three or four sentences: the destination, what is done, the one part still open.
2. Anything the source check found that differs from the files. One line if nothing does.
3. The next steps available, as a short list: which are mine, which are on hold at my word, which you could start without me.
4. Your recommendation: the one thing you would do next, and why.
5. If "My notes for this session" below has anything in it, say in one line each how you will apply it.
Start no work, no agent and no workflow before I reply. That includes the things listed under "You may start without me": name them, don't begin them.

How the work runs, from my rulings:
- Improve the platform, don't work around it. Generic only; nothing DLD-shaped in core. Track B is not approved.
- Give each agent a model sized to its task. You merge; agents never do. Settle technical choices yourself and record them.
- A pass on a PR's final head is always posted by a reviewer agent, never by you.
- Production has no backups: migrations are additive, rehearsed as an upgrade on a local stack, and pushed before production advances. You run the production deploys, by PLAN.md WP2's steps exactly. The three destructive Supabase commands stay mine.
- Every push to the DLD site's main shows at once on dld.litljomi.is and in the client's review frame. Site changes go on a branch, get a review, and merge on my word.
- Ask me first for: money, DNS, keys and anything that reads a secret, inviting editors, any message to DLD, deleting production data or accounts, publishing content, and editor-facing copy.
- Use workflows for sets of parallel lanes. Keep STATUS.md current at every merge and every ruling of mine, in my words.

On hold. Do not start any of these without my word:
- Approving the handbook (the draft is ready in the DLD workspace's drafts/).
- The email to DLD (one draft is ready; three decisions are mine).
- E7: inviting DLD's editors and the walkthrough.

You may start without me:
- WP9, the leave-behind docs for the next client.
- Clearing disk and finished worktrees and branches (the list is in the notes below). Disk was at 3.6 GB free.

After my reply, come to me only with my steps, each with its commands filled in, and with what is truly mine to decide.

My notes for this session (I fill these in before pasting; they override anything above they conflict with):
- 
- 
```

Einar: put any specific changes for the session on the dash lines above before pasting, for example a hold you are lifting or a different first priority. Leave them empty to run it as written.

## Easy to miss

Traps session #2 hit that are not written anywhere else.

**Running commands for Einar**
- Give him CLI commands as `cd /Users/einarzoega/litljomi-cms && pnpm --silent --filter ./tools/cli cli …`. The `@litljomi/cli` filter arrived in his shell with a full-width `＠` and matched nothing, and a Run button starts in the DLD workspace, where pnpm finds no packages.
- A Run button's shell does not keep variables. Anything that generates a secret and uses it must be one line.
- A password prompt needs his own terminal tab. A tab left at a prompt is a second process waiting to run: have him Ctrl+C it.
- Check an email address character by character before a `provision editor` command goes to him. One went to a mistyped domain.
- The import signs in with a password only and refuses an account with an authenticator. Einar's own account has one.

**Vercel**
- `vercel curl` silently creates a "Protection Bypass for Automation" secret on the project. It happened on `dld` and twice on `vefstjorn-demo`; all three are revoked. If you must read a protected preview, expect it and revoke afterwards with `scratchpad/scripts/bypass_list.py` and `bypass_revoke.py` (they never print the value; recreate them from STATUS.md's description if the scratchpad is gone).
- `vercel link` writes a `.env.local` with a token. Never read it.
- The demo and `dld` projects have the CMS variables for Production (and `dld`'s three plain ones for Preview). A preview build of the demo site needs them on the command line.
- Vercel stores `vercel env add` values as Secret by default. That is fine.
- `demo.vefstjorn.is/` answers 404 by design; check `/events`.

**Production facts that surprise**
- A publish reaches the site in about half a minute to a minute, not seconds. The 2.6 s figure was the local stack.
- Preview works only for a draft that could be published. Otherwise the editor says what is missing.
- The focal point lives on the library image, not on its use. Setting one changes it everywhere, at the next publish.
- A draft's version number moves on every save. Add and remove something and the entry reads „Breytt eftir birtingu" with identical content; only „Birta" clears it.
- The editor cannot remove a file from the library, nor restore an archived entry. Both need the database.
- `supabase db push` needs `--yes`. The Supabase connector's SQL runs as owner and sees no rows through `api.*` views that depend on a signed-in member.

**The browser pane (Einar's signed-in sessions)**
- It blocks new windows and clipboard writes. „Forskoða" falls back to the same tab there, and „Afrita netfang" shows no confirmation. Neither is a defect; Einar verified both in his own browser.
- Screenshot coordinates are in an 800-wide frame while the viewport is 1302. Click by `ref`, never by a coordinate read from a screenshot: one such click hit „Birta" instead of „Forskoða" (the CMS refused it).
- „Setja í skjalasafn" asks for a second click („Já, setja í skjalasafn").
- To put a file into an upload field, build it in the page and set `input.files` through a `DataTransfer`.
- The Supabase dashboard's email templates use a Monaco editor: read and set the model, and compare a SHA-256 with the file, as STATUS.md describes.

**Agents and workflows**
- A builder's own comparison can hide its defect. The focal point builder compared pages with script tags removed and missed `$undefined` props in the page data; a separate reviewer found it. Always have a second agent check, and compare the whole output.
- A fix built on a guess does not fix. The first preview fix went to the site; the cause was in the CMS (`422 draft_invalid`), found only in Vercel's runtime log. Read the log before building.
- jsdom does not model the native modal dialog. Focus and dialog behaviour need a browser spec.
- Agents sometimes cannot post a PR comment (a permission check). The reviewer must post the pass; tell it to use `--body-file` and to report whether it is there.
- A workflow's result is truncated in the notification. Read the run's `journal.jsonl` under `~/.claude/projects/…/subagents/workflows/<run>/`.
- Site builds vary run to run in the order of two head tags and of one RSC row. Build `main` twice before calling a difference real.
- Screenshots for documents come from a local copy of the CMS loaded from the export, never from production.
- Both stack slots are free. One agent per slot; slot 2 runs from its own worktree.

**Records**
- Two archived test drafts and Einar's archived empty draft are in `dld`'s archive, plus the archived test image. All deliberate.
- The DLD workspace is not a git repository. Its `CLAUDE.md` says nothing there is moved, renamed or deleted without Einar's word.
- The import export and reports are in the DLD workspace, `reports/2026-11-13-dld-import/`; the visual review in `reports/2026-11-16-visual-review/`.

## Left to clean up (session #3)

Nothing is running: no workflow, no agent, no local stack.

- **Hub worktrees** (all finished): `scratchpad/hub-rehearsal` (detached), and under `.claude/worktrees/` the ones on `feat/a3-sdk-version-and-site-procedure`, `feat/module-dld`, `fix/library-usage-live-proof`, `merge-dld-tmp`, `feat/import-order-and-thumbnails`. Remove with `git worktree remove --force`, then `git worktree prune`.
- **Hub remote branches**, all merged or superseded: the `feat/*`, `fix/*`, `chore/second-local-stack` and `integration/track-a` branches listed by `git branch -r`, and the local `pr76`. Deleting remote branches is routine here, but confirm each is merged first (`git branch -r --merged origin/main`).
- **Site** (`dld-is`): two worktrees from session #1's scratch (`cms/converter`, `cms/integration`); remote branches `cms/converter`, `cms/integration`, `cms/links`, `cms/preview-incomplete`, `cms/focal-point`, `cms/sdk-0-2-3`, all merged except `cms/converter` (the export tool; keep it, a re-import needs it).
- **Disk:** `docker image prune`, `npm cache clean --force`, the scratchpads of finished sessions, `.next` folders in worktrees.
- **Scratchpad of session #2** holds `scripts/` (the two bypass scripts), `a8-log.tsv`, `a8b-log.tsv`. Copy the logs to the DLD workspace's `reports/` if Einar wants them kept.
