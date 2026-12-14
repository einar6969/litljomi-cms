import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluatePush, isRoutineDocs, runGuard, type CommitFiles, type PullSummary, type PushEvent } from '../main-guard.ts';

// The `main` guard (decision 50.3): a push to `main` passes only when every new commit belongs to a
// pull request merged into `main` or changes only routine documentation, whoever pushed it; a force-push or deletion always fails. A failure
// is the alert; nothing is reverted. There is no trusted pusher: every cloud thread acts as einar6969.
const here = dirname(fileURLToPath(import.meta.url));
const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(here, 'fixtures', 'main-guard', name), 'utf8')) as T;

const EINAR = 'einar6969';
const SHA_A = '2222222222222222222222222222222222222222';
const SHA_B = '3333333333333333333333333333333333333333';

/** The fixture push (two commits by a bot account), with overrides. */
function push(overrides: Partial<PushEvent> = {}): PushEvent {
  return { ...fixture<PushEvent>('push-event.json'), ...overrides };
}
const mergedPulls = () => fixture<Record<string, PullSummary[]>>('pulls.json');
const evaluate = (event: PushEvent, shas: string[], pulls: Record<string, PullSummary[]>) => evaluatePush({ event, shas, pulls });

describe('evaluatePush', () => {
  it('passes when every new commit belongs to a pull request merged into main', () => {
    const verdict = evaluate(push(), [SHA_A, SHA_B], mergedPulls());
    expect(verdict.ok).toBe(true);
    expect(verdict.lines).toEqual([`${SHA_A} pull request #7`, `${SHA_B} pull request #7`]);
  });

  it("judges einar6969's push like anyone else's: merged commits pass, a direct commit fails", () => {
    const einar = push({ sender: { login: EINAR } });
    expect(evaluate(einar, [SHA_A, SHA_B], mergedPulls()).ok).toBe(true);
    const verdict = evaluate(einar, [SHA_A, SHA_B], { ...mergedPulls(), [SHA_B]: [] });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines).toContain(`${SHA_B} FAIL: no pull request merged into main`);
  });

  it('fails a commit that belongs to no pull request, naming it', () => {
    const pulls = { ...mergedPulls(), [SHA_B]: [] };
    const verdict = evaluate(push(), [SHA_A, SHA_B], pulls);
    expect(verdict.ok).toBe(false);
    expect(verdict.lines).toContain(`${SHA_B} FAIL: no pull request merged into main`);
  });

  it('fails a commit whose pull request is still open', () => {
    const pulls = { ...mergedPulls(), [SHA_A]: [{ number: 8, merged_at: null, base: { ref: 'main' } }] };
    expect(evaluate(push(), [SHA_A, SHA_B], pulls).ok).toBe(false);
  });

  it('fails a commit whose pull request was merged into another branch', () => {
    const pulls = { ...mergedPulls(), [SHA_A]: [{ number: 9, merged_at: '2026-11-04T10:00:00Z', base: { ref: 'm2/x' } }] };
    expect(evaluate(push(), [SHA_A, SHA_B], pulls).ok).toBe(false);
  });

  it('fails a commit missing from the pull-request lookup (fails closed)', () => {
    const { [SHA_B]: _omitted, ...pulls } = mergedPulls();
    expect(evaluate(push(), [SHA_A, SHA_B], pulls).ok).toBe(false);
  });

  it('always fails a force-push or a deletion of main, einar6969 included', () => {
    for (const login of ['some-bot', EINAR]) {
      const sender = { login };
      expect(evaluate(push({ forced: true, sender }), [SHA_A, SHA_B], mergedPulls()).ok).toBe(false);
      expect(evaluate(push({ deleted: true, commits: [], sender }), [], {}).ok).toBe(false);
    }
    expect(evaluate(push({ forced: true, sender: { login: EINAR } }), [SHA_A, SHA_B], mergedPulls()).lines).toContain(
      `FAIL: main force-pushed by ${EINAR}`,
    );
  });

  it('passes a commit of routine documentation without a pull request, and no other beside it', () => {
    const pulls = { ...mergedPulls(), [SHA_A]: [], [SHA_B]: [] };
    const both = evaluatePush({ event: push(), shas: [SHA_A, SHA_B], pulls, routineDocs: new Set([SHA_A, SHA_B]) });
    expect(both).toEqual({ ok: true, lines: [`${SHA_A} routine documentation only`, `${SHA_B} routine documentation only`] });
    const one = evaluatePush({ event: push(), shas: [SHA_A, SHA_B], pulls, routineDocs: new Set([SHA_A]) });
    expect(one.ok).toBe(false);
    expect(one.lines).toContain(`${SHA_B} FAIL: no pull request merged into main`);
  });

  it('still fails a force-push or a deletion that holds only routine documentation', () => {
    const routineDocs = new Set([SHA_A]);
    expect(evaluatePush({ event: push({ forced: true }), shas: [SHA_A], pulls: {}, routineDocs }).ok).toBe(false);
    expect(evaluatePush({ event: push({ deleted: true }), shas: [], pulls: {}, routineDocs }).ok).toBe(false);
  });

  it('ignores a push to another branch', () => {
    const verdict = evaluate(push({ ref: 'refs/heads/m2/M2-01-x' }), [SHA_A], {});
    expect(verdict.ok).toBe(true);
    expect(verdict.lines).toEqual(['not main: nothing to check']);
  });
});

describe('isRoutineDocs', () => {
  const commit = (...paths: string[]): CommitFiles => ({ parents: 1, files: paths.length, paths });

  it.each(['docs/status.md', 'docs/history.md', 'docs/onboarding.md', 'docs/design-system.md', 'docs/plans/2027-01-05-x.md'])(
    'lets %s through',
    (path) => expect(isRoutineDocs(commit(path))).toBe(true),
  );

  it.each([
    'CLAUDE.md',
    'README.md',
    '.claude/agents/cms-security-reviewer.md',
    'docs/architecture.md',
    'docs/decisions.md',
    'docs/operations.md',
    'docs/environment.md',
    'docs/working.md',
    'docs/new.md',
    'docs/editor-craft.md',
    'docs/status.md.ts',
    'docs/plans/x/y.md',
    'docs/plans/../../CLAUDE.md',
    'apps/docs/status.md',
    'apps/cms/src/proxy.ts',
  ])('holds %s to a pull request, alone or beside a routine document', (path) => {
    expect(isRoutineDocs(commit(path))).toBe(false);
    expect(isRoutineDocs(commit('docs/status.md', path))).toBe(false);
  });

  it('judges both names of a rename', () => {
    expect(isRoutineDocs({ parents: 1, files: 1, paths: ['docs/status.md', 'docs/architecture.md'] })).toBe(false);
    expect(isRoutineDocs({ parents: 1, files: 1, paths: ['docs/plans/b.md', 'docs/plans/a.md'] })).toBe(true);
  });

  it('fails closed on a merge commit, an empty one, a missing answer and a list GitHub may have cut', () => {
    expect(isRoutineDocs({ ...commit('docs/status.md'), parents: 2 })).toBe(false);
    expect(isRoutineDocs({ ...commit('docs/status.md'), parents: 0 })).toBe(false);
    expect(isRoutineDocs(commit())).toBe(false);
    expect(isRoutineDocs(undefined)).toBe(false);
    expect(isRoutineDocs({ parents: 1, files: 2, paths: ['docs/status.md'] })).toBe(false);
    expect(isRoutineDocs(commit(...Array.from({ length: 300 }, (_, i) => `docs/plans/${i}.md`)))).toBe(false);
  });
});

describe('runGuard', () => {
  /** A fake `gh api` that answers compare and commit-pulls calls from the fixture, recording each call. */
  const CODE: CommitFiles = { parents: 1, files: 1, paths: ['apps/cms/src/proxy.ts'] };
  function fakeGh(pulls: Record<string, PullSummary[]>, compare: string[] = [SHA_A, SHA_B], files: Record<string, CommitFiles> = {}) {
    const calls: string[][] = [];
    const gh = async (args: string[]): Promise<string> => {
      calls.push(args);
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      if (path.includes('/compare/')) return compare.join('\n');
      const sha = /\/commits\/([0-9a-f]{40})\/pulls$/.exec(path)?.[1];
      if (sha) return JSON.stringify(pulls[sha] ?? []);
      const commit = /\/commits\/([0-9a-f]{40})$/.exec(path)?.[1];
      if (commit) return JSON.stringify(files[commit] ?? CODE);
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    };
    return { gh, calls };
  }
  const run = (event: PushEvent, gh: (args: string[]) => Promise<string>) =>
    runGuard({ event, gh, retryDelaysMs: [0, 0], sleep: async () => {} });

  it('lists the new commits with the compare API and passes merged ones', async () => {
    const { gh, calls } = fakeGh(mergedPulls());
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(0);
    expect(calls[0]).toEqual([
      'api',
      '--paginate',
      `repos/einar6969/litljomi-cms/compare/${'1'.repeat(40)}...${SHA_B}`,
      '--jq',
      '.commits[].sha',
    ]);
    expect(calls.slice(1).map((c) => c.at(-1))).toEqual([
      `repos/einar6969/litljomi-cms/commits/${SHA_A}/pulls`,
      `repos/einar6969/litljomi-cms/commits/${SHA_B}/pulls`,
    ]);
  });

  it('uses the event commits when main is created (no base to compare)', async () => {
    const { gh, calls } = fakeGh(mergedPulls());
    const result = await run(push({ created: true, before: '0'.repeat(40) }), gh);
    expect(result.exitCode).toBe(0);
    expect(calls.some((c) => c.some((arg) => arg.includes('/compare/')))).toBe(false);
  });

  it('asks again before failing, since GitHub may link a merge to its pull request a little late', async () => {
    let asked = 0;
    const gh = async (args: string[]): Promise<string> => {
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      if (path.includes('/compare/')) return SHA_A;
      if (!path.endsWith('/pulls')) return JSON.stringify(CODE);
      asked += 1;
      return asked < 3 ? '[]' : JSON.stringify(mergedPulls()[SHA_A]);
    };
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(0);
    expect(asked).toBe(3);
  });

  it('exits 1 with an error line naming the unmerged commit', async () => {
    const { gh } = fakeGh({ ...mergedPulls(), [SHA_B]: [] });
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(`::error::main guard: ${SHA_B} FAIL: no pull request merged into main`);
  });

  it('passes a direct push of routine documentation, without waiting for a pull request', async () => {
    const docs: CommitFiles = { parents: 1, files: 1, paths: ['docs/status.md'] };
    const { gh, calls } = fakeGh({}, [SHA_A], { [SHA_A]: docs });
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(`${SHA_A} routine documentation only`);
    expect(calls.filter((c) => c.some((arg) => arg.endsWith('/pulls')))).toHaveLength(1);
  });

  it('fails a direct push of a binding document', async () => {
    const rules: CommitFiles = { parents: 1, files: 2, paths: ['docs/status.md', 'CLAUDE.md'] };
    const { gh } = fakeGh({}, [SHA_A], { [SHA_A]: rules });
    expect((await run(push(), gh)).exitCode).toBe(1);
  });

  it("looks up einar6969's push like anyone else's and fails a commit with no merged pull request", async () => {
    const { gh, calls } = fakeGh({ ...mergedPulls(), [SHA_B]: [] });
    const result = await run(push({ sender: { login: EINAR } }), gh);
    expect(result.exitCode).toBe(1);
    expect(calls.some((c) => c.some((arg) => arg.includes('/compare/')))).toBe(true);
    expect(result.output).toContain(`::error::main guard: ${SHA_B} FAIL: no pull request merged into main`);
  });

  it('makes no API call for a deletion of main, and fails it', async () => {
    const { gh, calls } = fakeGh({});
    const result = await run(push({ deleted: true, commits: [], after: '0'.repeat(40), sender: { login: EINAR } }), gh);
    expect(result.exitCode).toBe(1);
    expect(calls).toEqual([]);
    expect(result.output).toContain(`::error::main guard: FAIL: main deleted by ${EINAR}`);
  });

  it('fails closed when GitHub lists no commit for a push', async () => {
    const { gh } = fakeGh(mergedPulls(), []);
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('no new commits were listed');
  });

  it('names a force-push that lists no commit', async () => {
    const { gh } = fakeGh(mergedPulls(), []);
    const result = await run(push({ forced: true }), gh);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('force-pushed');
  });

  it('fails closed when the GitHub API call fails', async () => {
    const gh = async (): Promise<string> => {
      throw new Error('HTTP 502');
    };
    const result = await run(push(), gh);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('::error::main guard: GitHub API call failed: HTTP 502');
  });
});

describe('main-guard.yml', () => {
  const root = join(here, '..', '..', '..');
  it('gives the guard no trusted pusher: every cloud thread acts as einar6969', () => {
    expect(readFileSync(join(root, '.github', 'workflows', 'main-guard.yml'), 'utf8')).not.toMatch(/TRUSTED_PUSHER|trusted/i);
    expect(readFileSync(join(root, 'tools', 'checks', 'main-guard.ts'), 'utf8')).not.toMatch(/TRUSTED_PUSHER|trustedPusher/);
  });
});
