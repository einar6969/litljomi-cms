import { describe, expect, it } from 'vitest';
import { runCli } from '../cli.ts';
import { FRICTION_PAGE, FRICTION_USAGE } from '../friction.ts';

// Test values only: no real project or key.
const REF = 'abcdefghij0123456789';
const ORIGIN = `https://${REF}.supabase.co`;
const KEY = 'sb_secret_TESTONLYkey-0123456789_abc.def';
const env = [`NEXT_PUBLIC_SUPABASE_URL=${ORIGIN}`, `SUPABASE_SECRET_KEY=${KEY}`, ''].join('\n');
const ARGS = ['friction', '--since', '2026-12-01', '--expect-ref', REF, '--env-file=/test/.env.production.local'];

async function run(answers: [number, unknown][], args = ARGS) {
  const calls: { url: string; init: RequestInit }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(args, {
    log: (l) => out.push(l),
    error: (l) => err.push(l),
    friction: {
      fetch: async (url, init) => {
        calls.push({ url, init });
        const [status, body] = answers[calls.length - 1]!;
        return new Response(JSON.stringify(body), { status });
      },
      readTextFile: async () => env,
    },
  });
  return { code, out, err, calls };
}

describe('friction', () => {
  it('prints each day\'s counts, then the totals with the greatest first', async () => {
    const r = await run([[200, [
      { day: '2026-12-01', kind: 'search_empty', reason: 'none', count: 2 },
      { day: '2026-12-01', kind: 'upload_rejected', reason: 'type', count: 5 },
      { day: '2026-12-02', kind: 'search_empty', reason: 'none', count: 1 },
    ]]]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([
      `target: ${REF}.supabase.co`,
      '2026-12-01  search_empty  none  2',
      '2026-12-01  upload_rejected  type  5',
      '2026-12-02  search_empty  none  1',
      'total since 2026-12-01:',
      '  upload_rejected  type  5',
      '  search_empty  none  3',
      'RESULT: 8 counted since 2026-12-01',
    ]);
    expect(r.calls.map((c) => [c.url, c.init.body])).toEqual([[`${ORIGIN}/rest/v1/rpc/admin_friction?limit=${FRICTION_PAGE}&offset=0`, '{"p_since":"2026-12-01"}']]);
  });

  it('reads on while a page is full, and says so when nothing was counted', async () => {
    const full = Array.from({ length: FRICTION_PAGE }, () => ({ day: '2026-12-01', kind: 'page_error', reason: 'page', count: 1 }));
    const r = await run([[200, full], [200, []]]);
    expect(r.calls[1]!.url).toContain(`offset=${FRICTION_PAGE}`);
    expect(r.out.at(-1)).toBe(`RESULT: ${FRICTION_PAGE} counted since 2026-12-01`);
    expect((await run([[200, []]])).out.at(-1)).toBe('RESULT: 0 counted since 2026-12-01');
  });

  it('fails on an error or an answer it does not know, never printing the key', async () => {
    const refused = await run([[401, { code: 'PGRST301', message: `bad key ${KEY}` }]]);
    expect(refused.code).toBe(1);
    expect(refused.err.join()).toContain('[redacted]');
    expect(refused.err.join()).not.toContain(KEY);
    expect((await run([[200, [{ day: '2026-12-01', kind: 'Some text', reason: 'x', count: 1 }]]])).code).toBe(1);
  });

  it.each([['no day', []], ['a wrong form', ['--since', '1.12.2026']], ['no such day', ['--since', '2026-02-30']]])('refuses %s before anything is sent', async (_name, since) => {
    const r = await run([], ['friction', ...since, ...ARGS.slice(3)]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(FRICTION_USAGE);
    expect(r.calls).toEqual([]);
  });
});
