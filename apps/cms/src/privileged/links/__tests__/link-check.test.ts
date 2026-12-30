// The sweep's link check (links/link-check.ts) with a fake database: what it reads and asks in one run, that it is
// bounded, that nothing it meets fails the sweep, and that no address is logged. The database's own side is in
// tests/database/155_link_check, and the two together in link-check.integration.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from '../ask';

type Reply = { data?: unknown; error?: { code: string; message: string } };
let calls: { fn: string; args: Record<string, unknown> }[] = [];
let handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const files = new Map<string, unknown>();
const db = {
  storage: { from: () => ({ download: async (path: string) => (files.has(path) ? { data: new Blob([JSON.stringify(files.get(path))]), error: null } : { data: null, error: new Error('no file') }) }) },
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const reply = handlers[fn]!(args);
    return { data: reply.data ?? null, error: reply.error ?? null, status: reply.error ? 400 : 200 };
  },
} as never;

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example');
const { ASK_MARGIN_MS, checkLinks, HOST_PAUSE_MS, LINKS_PER_SWEEP, READS_PER_SWEEP } = await import('../link-check');

const NOW = Date.UTC(2027, 0, 3, 12);
const works: Answer = { verdict: 'works', status: 200 };
const release = (n: number, slug = 'acme') => ({ release_id: `r${n}`, tenant_slug: slug, release_number: n, bundle_path: `${slug}/releases/${n}.json` });
const bundle = (n: number, data: unknown, slug = 'acme') => ({ format: 1, tenant: slug, release: n, generatedAt: '', entries: { page: [{ id: 'e1', data }] } });
/** The database's queue of addresses to ask. */
const queue = (...addresses: string[]) => {
  handlers.worker_claim_link = () => {
    const address = addresses.shift();
    return { data: address === undefined ? [] : [{ tenant_id: 't1', address, claimed_at: 'token' }] };
  };
};
const names = () => calls.map(({ fn }) => fn);
const logged: string[] = [];

beforeEach(() => {
  calls = [];
  files.clear();
  logged.length = 0;
  handlers = {
    worker_begin_link_check: () => ({ data: [] }),
    worker_store_links: () => ({ data: true }),
    worker_claim_link: () => ({ data: [] }),
    worker_record_link: () => ({ data: 'works' }),
  };
  for (const level of ['info', 'warn', 'error', 'log'] as const) vi.spyOn(console, level).mockImplementation((...parts) => void logged.push(parts.map((p) => (p instanceof Error ? `${p.name} ${p.message}` : JSON.stringify(p))).join(' ')));
});
afterEach(() => {
  vi.restoreAllMocks();
});
const run = (over: Parameters<typeof checkLinks>[1] = {}) => checkLinks(db, { now: () => NOW, ask: async () => works, pause: async () => {}, ...over });

describe('checkLinks', () => {
  it('does nothing more than ask once where nothing is on', async () => {
    const ask = vi.fn();
    await run({ ask });
    expect(names()).toEqual(['worker_begin_link_check', 'worker_claim_link']);
    expect(ask).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it('reads what was delivered before it asks anything, and leaves out the tenant\'s own files', async () => {
    handlers.worker_begin_link_check = () => ({ data: [release(3)] });
    files.set('acme/releases/3.json', bundle(3, { a: { href: 'https://a.example/x' }, b: { href: 'https://project.example/storage/v1/object/public/media-public/acme/f/x.pdf' } }));
    queue('https://a.example/x');
    const ask = vi.fn(async () => works);
    await run({ ask });
    expect(names()).toEqual(['worker_begin_link_check', 'worker_store_links', 'worker_claim_link', 'worker_record_link', 'worker_claim_link']);
    expect(calls[0]!.args).toEqual({ p_limit: READS_PER_SWEEP });
    expect(calls[1]!.args).toEqual({ p_release_id: 'r3', p_links: [{ address: 'https://a.example/x', entries: ['e1'] }] });
    expect(calls[3]!.args).toEqual({ p_tenant_id: 't1', p_address: 'https://a.example/x', p_claimed_at: 'token', p_verdict: 'works', p_status: 200, p_now: new Date(NOW).toISOString() });
  });

  it('goes on when one tenant\'s release can\'t be read or stored', async () => {
    handlers.worker_begin_link_check = () => ({ data: [release(1, 'gone'), release(2, 'bad'), release(3)] });
    files.set('bad/releases/2.json', bundle(9, {}, 'other'));
    files.set('acme/releases/3.json', bundle(3, {}));
    queue('https://a.example/');
    await run();
    expect(names()).toEqual(['worker_begin_link_check', 'worker_store_links', 'worker_claim_link', 'worker_record_link', 'worker_claim_link']);
    expect(logged.filter((line) => line.includes('could not be read'))).toHaveLength(2);
  });

  it(`asks ${LINKS_PER_SWEEP} at most, one after the other`, async () => {
    queue(...Array.from({ length: 50 }, (_, i) => `https://h${i}.example/`));
    let open = 0;
    let most = 0;
    const ask = vi.fn(async () => {
      most = Math.max(most, (open += 1));
      await new Promise((done) => setTimeout(done, 1));
      open -= 1;
      return works;
    });
    await run({ ask });
    expect(ask).toHaveBeenCalledTimes(LINKS_PER_SWEEP);
    expect(most).toBe(1);
  });

  it('pauses before it asks the same host again, a video\'s provider too, and not between hosts', async () => {
    queue('https://a.example/1', 'https://b.example/', 'https://a.example/2', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
    const order: string[] = [];
    await run({ ask: async (address) => (order.push(new URL(address).host), works), pause: async (ms) => void order.push(`pause ${ms}`) });
    expect(order).toEqual(['a.example', 'b.example', `pause ${HOST_PAUSE_MS}`, 'a.example', 'www.youtube.com', `pause ${HOST_PAUSE_MS}`, 'www.youtube.com']);
  });

  it('begins nothing without the time to finish it, and claims nothing it won\'t ask', async () => {
    queue('https://a.example/');
    await run({ runDeadline: Date.now() + ASK_MARGIN_MS - 1_000 });
    expect(calls).toEqual([]);
    await run({ runDeadline: Date.now() + ASK_MARGIN_MS + 60_000 });
    expect(names()).toContain('worker_record_link');
  });

  it('stops asking when the time runs out on the way', async () => {
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(0);
    queue('https://a.example/', 'https://b.example/', 'https://c.example/');
    const ask = vi.fn(async () => (clock.mockReturnValue(50_000), works));
    await run({ ask, runDeadline: ASK_MARGIN_MS + 40_000 });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(names().filter((fn) => fn === 'worker_claim_link')).toHaveLength(1);
  });

  it('stops at a result that can\'t be written: the claim runs out, and it is asked again', async () => {
    queue('https://a.example/', 'https://b.example/');
    handlers.worker_record_link = () => ({ error: { code: '57014', message: 'canceling statement for https://a.example/' } });
    const ask = vi.fn(async () => works);
    await expect(run({ ask })).resolves.toBeUndefined();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(logged.join()).toContain('57014');
  });

  it('writes no status that is none', async () => {
    queue('https://a.example/');
    await run({ ask: async () => ({ verdict: 'unclear', status: 42 }) });
    expect(calls.find(({ fn }) => fn === 'worker_record_link')!.args).toMatchObject({ p_verdict: 'unclear', p_status: null });
  });

  it.each(['worker_begin_link_check', 'worker_claim_link'])('never throws, whatever %s says, and is quiet about a database without it', async (fn) => {
    handlers[fn] = () => ({ error: { code: 'XX000', message: 'boom' } });
    await expect(run()).resolves.toBeUndefined();
    handlers[fn] = () => ({ error: { code: 'PGRST202', message: 'no function' } });
    await expect(run()).resolves.toBeUndefined();
    expect(logged.at(-1)).toContain('lacks a function');
  });

  it('logs how it went, and never an address', async () => {
    handlers.worker_begin_link_check = () => ({ data: [release(3)] });
    files.set('acme/releases/3.json', bundle(3, { a: { href: 'https://secret-host.example/token' } }));
    queue('https://secret-host.example/token', 'https://secret-host.example/2');
    const answers: Answer[] = [{ verdict: 'gone', status: 404 }, { verdict: 'unclear', status: null }];
    await run({ ask: async () => answers.shift()! });
    expect(logged.join('\n')).toContain('"gone":1');
    expect(logged.join('\n')).not.toContain('secret-host');
  });
});
