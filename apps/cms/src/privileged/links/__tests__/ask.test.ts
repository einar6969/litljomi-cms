// The link check's fetcher (links/ask.ts; architecture §8.1). What it refuses is tested with a resolver and a
// connector that are the test's, so nothing leaves the machine; the last part really connects, to a server on the
// loopback. The rules refuse the loopback, and stay in force there: it is the test's own connector that leads the
// request to the local server, after the rules have passed a public address. Production has no such way.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askLink, MAX_REDIRECTS, pinnedRequest, type Address, type AskDeps, type Connect } from '../ask';
import { selfSigned } from './self-signed';

const PUBLIC: Address = { address: '93.184.215.14', family: 4 };
type Script = Record<string, { status: number; location?: string } | Error | 'hangs'>;

/** A resolver by host (a public address unless named) and a connector by „METHOD address“, or by the address for both. */
function fake(script: Script, hosts: Record<string, Address[] | Error> = {}) {
  const asked: string[] = [];
  const to: string[] = [];
  const resolve = vi.fn(async (host: string) => {
    const found = hosts[host] ?? [PUBLIC];
    if (found instanceof Error) throw found;
    return found;
  });
  const connect: Connect = async ({ url, method, to: target }) => {
    asked.push(`${method} ${url.href}`);
    to.push(target.address);
    const reply = script[`${method} ${url.href}`] ?? script[url.href] ?? new Error(`unexpected ${method} ${url.href}`);
    if (reply === 'hangs') return new Promise(() => {});
    if (reply instanceof Error) throw reply;
    return { status: reply.status, location: reply.location ?? null };
  };
  const deps: AskDeps = { resolve, connect };
  return { deps, asked, to, resolve };
}

describe('what an answer says', () => {
  it.each([200, 204, 206])('%i works, on HEAD alone', async (status) => {
    const { deps, asked } = fake({ 'https://a.example/': { status } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'works', status });
    expect(asked).toEqual(['HEAD https://a.example/']);
  });

  it.each([404, 410])('%i is gone, once GET has said it too', async (status) => {
    const { deps, asked } = fake({ 'https://a.example/x': { status } });
    expect(await askLink('https://a.example/x', deps)).toEqual({ verdict: 'gone', status });
    expect(asked).toEqual(['HEAD https://a.example/x', 'GET https://a.example/x']);
  });

  it.each([400, 401, 403, 405, 406, 408, 418, 429, 451, 500, 502, 503, 504, 520, 999, 300, 304])('%i is unclear, never gone', async (status) => {
    const { deps } = fake({ 'https://a.example/': { status } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'unclear', status });
  });

  it.each([403, 404, 405, 500, 501])('GET decides where HEAD answered %i', async (status) => {
    const { deps } = fake({ 'HEAD https://a.example/': { status }, 'GET https://a.example/': { status: 200 } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'works', status: 200 });
  });

  it('GET decides where the connection broke on HEAD', async () => {
    const { deps } = fake({ 'HEAD https://a.example/': new Error('ECONNRESET'), 'GET https://a.example/': { status: 404 } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'gone', status: 404 });
  });

  it('is unclear when the name does not resolve, resolves to nothing, or the connection or its certificate fails', async () => {
    const unclear = { verdict: 'unclear', status: null };
    expect(await askLink('https://a.example/', fake({}, { 'a.example': new Error('ENOTFOUND') }).deps)).toEqual(unclear);
    expect(await askLink('https://a.example/', fake({}, { 'a.example': [] }).deps)).toEqual(unclear);
    expect(await askLink('https://a.example/', fake({ 'https://a.example/': new Error('CERT_HAS_EXPIRED') }).deps)).toEqual(unclear);
  });

  it('is unclear, and over, when the whole of it takes too long, wherever it hangs', async () => {
    const unclear = { verdict: 'unclear', status: null };
    const started = Date.now();
    expect(await askLink('https://a.example/', { ...fake({ 'https://a.example/': 'hangs' }).deps, timeoutMs: 60 })).toEqual(unclear);
    expect(await askLink('https://a.example/', { connect: fake({}).deps.connect, resolve: () => new Promise(() => {}), timeoutMs: 60 })).toEqual(unclear);
    // Each hop is quick, and together they are not.
    const slow: Connect = async () => new Promise((done) => setTimeout(() => done({ status: 302, location: '/' }), 30));
    expect(await askLink('https://a.example/', { resolve: async () => [PUBLIC], connect: slow, timeoutMs: 60 })).toEqual(unclear);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe('what is refused before anything is sent', () => {
  it.each(['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://169.254.169.254/latest/', 'https://a.example:8443/', 'http://a.example:22/', 'https://u:p@a.example/', 'ftp://a.example/', 'file:///etc/passwd', '/um'])('%s', async (address) => {
    const { deps, asked, resolve } = fake({});
    expect(await askLink(address, deps)).toEqual({ verdict: 'unclear', status: null });
    expect(resolve).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it.each<[string, Address[]]>([
    ['loopback', [{ address: '127.0.0.1', family: 4 }]],
    ['private', [{ address: '10.1.2.3', family: 4 }]],
    ['the metadata service', [{ address: '169.254.169.254', family: 4 }]],
    ['IPv6 loopback', [{ address: '::1', family: 6 }]],
    ['IPv4 inside IPv6', [{ address: '::ffff:127.0.0.1', family: 6 }]],
    ['a public address and then a private one', [PUBLIC, { address: '192.168.1.1', family: 4 }]],
    ['a public IPv4 and a local IPv6', [PUBLIC, { address: 'fd00::1', family: 6 }]],
    ['something that is no address', [{ address: 'localhost', family: 4 }]],
  ])('a name that leads to %s', async (_name, addresses) => {
    const { deps, asked } = fake({}, { 'a.example': addresses });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'unclear', status: null });
    expect(asked).toEqual([]);
  });
});

describe('where it connects', () => {
  it('to the very address that was checked, resolved once for both HEAD and GET, so a name that changes its mind changes nothing', async () => {
    const answers = [[PUBLIC], [{ address: '127.0.0.1', family: 4 as const }]];
    const { deps, to } = fake({ 'https://a.example/': { status: 404 } });
    const resolve = vi.fn(async () => answers.shift()!);
    expect((await askLink('https://a.example/', { ...deps, resolve })).verdict).toBe('gone');
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(to).toEqual([PUBLIC.address, PUBLIC.address]);
  });

  it('over IPv4 where there is one, and IPv6 where there is not', async () => {
    const v6: Address = { address: '2606:4700:4700::1111', family: 6 };
    const both = fake({ 'https://a.example/': { status: 200 } }, { 'a.example': [v6, PUBLIC] });
    await askLink('https://a.example/', both.deps);
    expect(both.to).toEqual([PUBLIC.address]);
    const only = fake({ 'https://a.example/': { status: 200 } }, { 'a.example': [v6] });
    await askLink('https://a.example/', only.deps);
    expect(only.to).toEqual([v6.address]);
  });

  it('to an address written as one, without asking a resolver', async () => {
    const { deps, to, resolve } = fake({ 'http://93.184.215.14/': { status: 200 } });
    expect((await askLink('http://93.184.215.14/', deps)).verdict).toBe('works');
    expect(resolve).not.toHaveBeenCalled();
    expect(to).toEqual(['93.184.215.14']);
  });
});

describe('redirects', () => {
  const hop = (n: number) => `https://a.example/${n}`;
  const chain = (length: number): Script => Object.fromEntries([...Array.from({ length }, (_, i) => [hop(i), { status: 302, location: `/${i + 1}` }]), [hop(length), { status: 200 }]]);

  it.each([301, 302, 303, 307, 308])('follows %i, with a relative address too', async (status) => {
    const { deps, asked } = fake({ 'http://a.example/x/y': { status, location: '../z' }, 'http://a.example/z': { status: 200 } });
    expect(await askLink('http://a.example/x/y', deps)).toEqual({ verdict: 'works', status: 200 });
    expect(asked).toEqual(['HEAD http://a.example/x/y', 'HEAD http://a.example/z']);
  });

  it(`follows ${MAX_REDIRECTS}, and not one more`, async () => {
    expect(await askLink(hop(0), fake(chain(MAX_REDIRECTS)).deps)).toEqual({ verdict: 'works', status: 200 });
    const more = fake(chain(MAX_REDIRECTS + 1));
    expect(await askLink(hop(0), more.deps)).toEqual({ verdict: 'unclear', status: null });
    expect(more.asked).toHaveLength(MAX_REDIRECTS + 1);
  });

  it('that never end are unclear', async () => {
    expect(await askLink(hop(0), fake({ [hop(0)]: { status: 301, location: hop(0) } }).deps)).toEqual({ verdict: 'unclear', status: null });
  });

  it('to a page that is gone say that it is gone', async () => {
    const { deps } = fake({ 'https://a.example/': { status: 301, location: 'https://b.example/old' }, 'https://b.example/old': { status: 404 } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'gone', status: 404 });
  });

  it.each(['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://2852039166/', 'http://[::1]/', 'https://a.example:9200/', 'https://u:p@b.example/', 'file:///etc/passwd', 'gopher://b.example/', 'http://'])('to %s are not followed', async (location) => {
    const { deps, asked } = fake({ 'https://a.example/': { status: 302, location } });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'unclear', status: null });
    expect(asked).toEqual(['HEAD https://a.example/']);
  });

  it('to a name that leads inside are not followed: each hop is resolved and checked anew', async () => {
    const { deps, asked } = fake({ 'https://a.example/': { status: 302, location: 'https://inside.example/' } }, { 'inside.example': [{ address: '10.0.0.5', family: 4 }] });
    expect(await askLink('https://a.example/', deps)).toEqual({ verdict: 'unclear', status: null });
    expect(asked).toEqual(['HEAD https://a.example/']);
  });

  it('back to the same name are checked again too', async () => {
    const answers: Address[][] = [[PUBLIC], [{ address: '127.0.0.1', family: 4 }]];
    const { deps, asked } = fake({ 'https://a.example/': { status: 302, location: '/b' } });
    expect(await askLink('https://a.example/', { ...deps, resolve: async () => answers.shift()! })).toEqual({ verdict: 'unclear', status: null });
    expect(asked).toEqual(['HEAD https://a.example/']);
  });

  it('without an address to go to are unclear', async () => {
    expect(await askLink('https://a.example/', fake({ 'https://a.example/': { status: 302 } }).deps)).toEqual({ verdict: 'unclear', status: 302 });
  });
});

describe('a real connection, to a server on the loopback', () => {
  const seen: { method: string; url: string; headers: IncomingMessage['headers']; remote: string }[] = [];
  let answer: (req: IncomingMessage, res: ServerResponse) => void = (_req, res) => res.end();
  let plain: Server;
  let tls: Server;
  const open = (server: Server) => new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const listener = (req: IncomingMessage, res: ServerResponse) => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, remote: req.socket.remoteAddress! });
    answer(req, res);
  };
  beforeAll(async () => {
    plain = createServer(listener);
    tls = createTlsServer(selfSigned(), listener);
    await Promise.all([open(plain), open(tls)]);
  });
  afterEach(() => {
    seen.length = 0;
  });
  afterAll(async () => {
    for (const server of [plain, tls]) {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });

  /** The test's allowance: the real connector, led to the local servers once the rules have passed the address. */
  const local: AskDeps = {
    resolve: async () => [PUBLIC],
    connect: (request) => {
      expect(request.to).toEqual(PUBLIC);
      const url = new URL(request.url);
      url.port = String(((url.protocol === 'https:' ? tls : plain).address() as AddressInfo).port);
      return pinnedRequest({ ...request, url, to: { address: '127.0.0.1', family: 4 } });
    },
  };

  it('goes to the address given, with the name as the host, and says nothing of who asks', async () => {
    answer = (_req, res) => res.end();
    expect(await askLink('http://nobody.invalid/a?b=c#d', local)).toEqual({ verdict: 'works', status: 200 });
    expect(seen).toHaveLength(1);
    const [{ method, url, headers }] = seen as [(typeof seen)[number]];
    expect([method, url]).toEqual(['HEAD', '/a?b=c']);
    expect(headers.host).toMatch(/^nobody\.invalid(:\d+)?$/);
    expect(Object.keys(headers).sort()).toEqual(['accept', 'accept-encoding', 'connection', 'host', 'user-agent']);
    expect(headers['user-agent']).toBe('Mozilla/5.0 (compatible; LinkCheck/1.0)');
  });

  it('sends back no cookie it was given, on the next hop or to GET', async () => {
    answer = (req, res) => {
      res.setHeader('set-cookie', 'a=b; Path=/');
      if (req.url === '/') res.writeHead(302, { location: '/next' });
      else res.writeHead(404);
      res.end();
    };
    expect(await askLink('http://nobody.invalid/', local)).toEqual({ verdict: 'gone', status: 404 });
    expect(seen.map((r) => `${r.method} ${r.url}`)).toEqual(['HEAD /', 'HEAD /next', 'GET /next']);
    for (const { headers } of seen) {
      expect(headers.cookie).toBeUndefined();
      expect(headers.referer).toBeUndefined();
    }
  });

  it('leaves a body unread, however long it is', async () => {
    let closed: Promise<void> | null = null;
    answer = (req, res) => {
      if (req.method === 'HEAD') return void res.writeHead(405).end();
      closed = new Promise((done) => res.on('close', () => done()));
      res.writeHead(200);
      const more = () => {
        while (!res.destroyed && res.write(Buffer.alloc(65_536)));
        if (!res.destroyed) res.once('drain', more);
      };
      more();
    };
    expect(await askLink('http://nobody.invalid/endless', local)).toEqual({ verdict: 'works', status: 200 });
    await closed;
  });

  it('gives up on a server that never answers, and hangs up on it', async () => {
    let closed: Promise<void> | null = null;
    answer = (req) => void (closed = new Promise((done) => req.socket.on('close', () => done())));
    expect(await askLink('http://nobody.invalid/slow', { ...local, timeoutMs: 150 })).toEqual({ verdict: 'unclear', status: null });
    await closed;
  });

  it('is unclear when the server hangs up, or switches protocols', async () => {
    answer = (req) => req.socket.destroy();
    expect(await askLink('http://nobody.invalid/', local)).toEqual({ verdict: 'unclear', status: null });
    answer = (req) => void req.socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n');
    expect(await askLink('http://nobody.invalid/', { ...local, timeoutMs: 1_000 })).toEqual({ verdict: 'unclear', status: null });
  });

  it('refuses a certificate nobody vouches for, even where the process is told not to care', async () => {
    answer = (_req, res) => res.end();
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    try {
      expect(await askLink('https://localhost/', local)).toEqual({ verdict: 'unclear', status: null });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(seen).toEqual([]);
  });
});

describe('the way in', () => {
  // The connector asks no questions of the address it is given: only the fetcher, which has checked it, may use it.
  it('is askLink alone: no other source file names the connector', () => {
    const src = join(import.meta.dirname, '..', '..', '..');
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => readFileSync(join(src, f), 'utf8').includes('pinnedRequest'))).toEqual([join('privileged', 'links', 'ask.ts')]);
  });
});
