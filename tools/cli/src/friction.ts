// `friction`: the friction record's counts since a day (SV-10; spec §4.3, §4.6): how often editors were
// refused, by reason. Read-only, through api.admin_friction. The record is anonymous (a day, a kind, a
// reason and a count), so there is nobody and no tenant to ask it about.
//
// It reads its key as `provision` and `migrate-drafts` do (./hosted.ts): the env file is read as text,
// the URL must be https://<--expect-ref>.supabase.co, the key goes in headers only and is redacted from
// whatever is printed. Run by Einar only against production; `--local` for a local stack.
import { Failure, UsageError, guardedFetch, parseArgs, readTarget, redactAll, requiredFlag, type ArgSpec, type FetchFn } from './hosted.ts';

export interface FrictionDeps {
  fetch: FetchFn;
  /** The env file's text. */
  readTextFile: (path: string) => Promise<string>;
}

export const FRICTION_USAGE = 'usage: friction --since <YYYY-MM-DD> --expect-ref <ref> [--env-file=<absolute path>]';

const SPEC: ArgSpec = { positionals: 0, flags: ['--since'], local: true };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WORD_RE = /^[a-z_]{1,40}$/;
/** Rows read per request: PostgREST's max_rows, past which it would cut an answer without a word. */
export const FRICTION_PAGE = 1000;

interface Row {
  day: string;
  kind: string;
  reason: string;
  count: number;
}

const isRow = (x: unknown): x is Row => {
  const r = x as Partial<Row> | null;
  return (
    r !== null && typeof r === 'object' && typeof r.day === 'string' && DAY_RE.test(r.day) &&
    typeof r.kind === 'string' && WORD_RE.test(r.kind) && typeof r.reason === 'string' && WORD_RE.test(r.reason) && Number.isSafeInteger(r.count)
  );
};

const isDay = (value: string) => {
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
};

/** Runs the command; returns the exit code (0 ok, 1 refused or failed, 2 usage). */
export async function runFriction(args: string[], io: { log: (line: string) => void; error: (line: string) => void }, deps: FrictionDeps): Promise<number> {
  const secrets: string[] = [];
  const log = (line: string) => io.log(redactAll(line, secrets));
  const error = (line: string) => io.error(redactAll(line, secrets));
  try {
    const parsed = parseArgs(args, SPEC);
    const since = requiredFlag(parsed, '--since', DAY_RE);
    if (!isDay(since)) throw new UsageError('--since is not a day');
    const target = await readTarget(parsed, deps.readTextFile);
    secrets.push(target.key);
    log(`target: ${target.origin.replace(/^https?:\/\//, '')}`);
    const rows: Row[] = [];
    for (;;) {
      const result = await guardedFetch(deps.fetch, target.origin, secrets, {
        method: 'POST',
        path: `/rest/v1/rpc/admin_friction?limit=${FRICTION_PAGE}&offset=${rows.length}`,
        headers: { apikey: target.key, Authorization: `Bearer ${target.key}`, 'Content-Type': 'application/json', Accept: 'application/json', 'Content-Profile': 'api' },
        body: JSON.stringify({ p_since: since }),
      });
      if (result.kind === 'network' || !result.ok) throw new Failure(`FAILED: reading the friction record: ${result.detail}`);
      if (!Array.isArray(result.body) || !result.body.every(isRow)) throw new Failure('FAILED: unexpected response from admin_friction');
      rows.push(...result.body);
      if (result.body.length < FRICTION_PAGE) break;
    }
    const totals = new Map<string, number>();
    for (const r of rows) {
      log(`${r.day}  ${r.kind}  ${r.reason}  ${r.count}`);
      const pair = `${r.kind}  ${r.reason}`;
      totals.set(pair, (totals.get(pair) ?? 0) + r.count);
    }
    if (rows.length > 0) log(`total since ${since}:`);
    for (const [pair, count] of [...totals].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))) log(`  ${pair}  ${count}`);
    log(`RESULT: ${rows.reduce((n, r) => n + r.count, 0)} counted since ${since}`);
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      error(`friction: ${e.message}`);
      error(FRICTION_USAGE);
      return 2;
    }
    // Our own refusals are printed; anything else only by its kind, never its text.
    error(e instanceof Failure ? e.message : `FAILED: unexpected error (${e instanceof Error ? e.name : 'unknown'})`);
    return 1;
  }
}
