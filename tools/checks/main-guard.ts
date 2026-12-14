import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// The `main` guard (decision 50.3), run by .github/workflows/main-guard.yml on every push to `main`.
// `main` has no branch protection, so this check is the alert: it fails unless each new commit belongs
// to a pull request merged into `main` or changes only routine documentation (Einar, 2026-12-11), and a
// force-push or deletion of `main` always fails. There is no
// trusted pusher: every cloud thread acts as einar6969, so a pusher exemption would exempt them all.
// It reverts nothing.
// It needs only Node's standard library and the runner's `gh`, so the workflow installs no packages.

export type PushEvent = {
  ref: string;
  before: string;
  after: string;
  created: boolean;
  deleted: boolean;
  forced: boolean;
  repository: { full_name: string };
  sender: { login: string };
  commits: { id: string }[];
};

export type PullSummary = { number: number; merged_at: string | null; base: { ref: string } };

export type Verdict = { ok: boolean; lines: string[] };

const MAIN = 'refs/heads/main';

/**
 * The documents that may be pushed straight to `main` when the change is routine. Whether it is, the guard
 * can't tell: that is the author's to judge (docs/working.md, "Merging"). A list of what is allowed, so a
 * new document needs a pull request until it is named here. Not here on purpose: the architecture, the decisions,
 * how work is reviewed and merged, the operating procedures, the hosted configuration, CLAUDE.md and
 * the agent definitions.
 */
const ROUTINE_DOCS = /^docs\/(?:(?:status|history|onboarding|design-system)\.md|plans\/[^/]+\.md)$/;
/** GitHub lists at most this many files of a commit in one answer; a commit with as many is not judged by them. */
const MAX_LISTED_FILES = 300;

/** A commit as the guard reads it: how many parents it has, and every path it changed (a rename gives both). */
export type CommitFiles = { parents: number; files: number; paths: string[] };

/** True for an ordinary commit that changes nothing but routine documentation. */
export function isRoutineDocs(commit: CommitFiles | undefined): boolean {
  if (commit === undefined || commit.parents !== 1) return false;
  if (commit.files === 0 || commit.files >= MAX_LISTED_FILES) return false;
  return commit.paths.length >= commit.files && commit.paths.every((path) => ROUTINE_DOCS.test(path));
}
const ZERO_SHA = /^0{40}$/;

/** True when one of the commit's pull requests was merged into `main`. */
function mergedIntoMain(pulls: PullSummary[] | undefined): PullSummary | undefined {
  return pulls?.find((pull) => pull.merged_at !== null && pull.base.ref === 'main');
}

/**
 * Judges a push from its event, the new commits and each commit's pull requests. Pure.
 * A force-push or deletion of `main` always fails, whoever made it; a commit missing from `pulls`
 * counts as having no pull request (fails closed). `routineDocs` names the commits that change only
 * routine documentation, which need none.
 */
export function evaluatePush(input: {
  event: PushEvent;
  shas: string[];
  pulls: Record<string, PullSummary[]>;
  routineDocs?: ReadonlySet<string>;
}): Verdict {
  const { event, shas, pulls, routineDocs } = input;
  if (event.ref !== MAIN) return { ok: true, lines: ['not main: nothing to check'] };

  const lines: string[] = [];
  if (event.deleted) lines.push(`FAIL: main deleted by ${event.sender.login}`);
  if (event.forced) lines.push(`FAIL: main force-pushed by ${event.sender.login}`);
  for (const sha of shas) {
    const pull = mergedIntoMain(pulls[sha]);
    if (pull) lines.push(`${sha} pull request #${pull.number}`);
    else if (routineDocs?.has(sha)) lines.push(`${sha} routine documentation only`);
    else lines.push(`${sha} FAIL: no pull request merged into main`);
  }
  return { ok: !lines.some((line) => line.includes('FAIL')), lines };
}

type Gh = (args: string[]) => Promise<string>;

/** The commits this push added to `main`: the compare API, or the event's list when `main` was created. */
async function newCommitShas(event: PushEvent, gh: Gh): Promise<string[]> {
  if (event.deleted) return [];
  if (event.created || ZERO_SHA.test(event.before)) return event.commits.map((commit) => commit.id);
  const repo = event.repository.full_name;
  const out = await gh(['api', '--paginate', `repos/${repo}/compare/${event.before}...${event.after}`, '--jq', '.commits[].sha']);
  return out.split('\n').map((line) => line.trim()).filter(Boolean);
}

async function pullsOf(repo: string, sha: string, gh: Gh): Promise<PullSummary[]> {
  return JSON.parse(await gh(['api', `repos/${repo}/commits/${sha}/pulls`])) as PullSummary[];
}

async function filesOf(repo: string, sha: string, gh: Gh): Promise<CommitFiles> {
  const jq = '{parents: (.parents | length), files: (.files | length), paths: [.files[] | .filename, (.previous_filename // empty)]}';
  return JSON.parse(await gh(['api', `repos/${repo}/commits/${sha}`, '--jq', jq])) as CommitFiles;
}

/**
 * Runs the guard against GitHub through `gh`. A commit without a merged pull request is asked about again
 * after each of `retryDelaysMs`, because GitHub can link a merge commit to its pull request a little late.
 */
export async function runGuard(input: {
  event: PushEvent;
  gh: Gh;
  retryDelaysMs: number[];
  sleep: (ms: number) => Promise<void>;
}): Promise<{ exitCode: number; output: string }> {
  const { event, gh, retryDelaysMs, sleep } = input;
  const repo = event.repository.full_name;
  let verdict: Verdict;
  try {
    const shas = event.ref === MAIN ? await newCommitShas(event, gh) : [];
    // A push that moves `main` forward brings commits: none listed means the answer can't be trusted. A
    // force-push may list none, and `evaluatePush` fails it by name.
    const movesForward = event.ref === MAIN && !event.deleted && !event.forced;
    if (movesForward && shas.length === 0) throw new Error('no new commits were listed for the push');
    const pulls: Record<string, PullSummary[]> = {};
    const routineDocs = new Set<string>();
    for (const sha of shas) {
      pulls[sha] = await pullsOf(repo, sha, gh);
      if (mergedIntoMain(pulls[sha])) continue;
      if (isRoutineDocs(await filesOf(repo, sha, gh))) {
        routineDocs.add(sha);
        continue;
      }
      for (const delay of retryDelaysMs) {
        if (mergedIntoMain(pulls[sha])) break;
        await sleep(delay);
        pulls[sha] = await pullsOf(repo, sha, gh);
      }
    }
    verdict = evaluatePush({ event, shas, pulls, routineDocs });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, output: `::error::main guard: GitHub API call failed: ${reason}` };
  }
  const header = `main guard: push ${event.before.slice(0, 7)}..${event.after.slice(0, 7)} by ${event.sender.login}`;
  if (verdict.ok) return { exitCode: 0, output: [header, ...verdict.lines].join('\n') };
  const errors = verdict.lines.filter((line) => line.includes('FAIL')).map((line) => `::error::main guard: ${line}`);
  return { exitCode: 1, output: [header, ...verdict.lines, ...errors].join('\n') };
}

/** True when this file is the script Node was started with, also when started through a symlink. */
function isEntryPoint(): boolean {
  const started = process.argv[1];
  if (!started || !existsSync(started)) return false;
  return realpathSync(started) === realpathSync(fileURLToPath(import.meta.url));
}

if (isEntryPoint()) {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    console.error('::error::main guard: GITHUB_EVENT_PATH must be set');
    process.exitCode = 1;
  } else {
    const run = promisify(execFile);
    const { exitCode, output } = await runGuard({
      event: JSON.parse(readFileSync(eventPath, 'utf8')) as PushEvent,
      gh: async (args) => (await run('gh', args, { maxBuffer: 16 * 1024 * 1024 })).stdout,
      retryDelaysMs: [10_000, 20_000],
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    (exitCode === 0 ? console.log : console.error)(output);
    process.exitCode = exitCode;
  }
}
