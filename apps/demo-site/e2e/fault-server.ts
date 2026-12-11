import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { FIXTURES_ROOT } from './fixture-server.ts';
import { DELIVERY_BASE_PATH, objectRow, storageRoute } from './storage-paths.ts';

/**
 * How the server answers a read: `ok` serves the file; `503` answers at once with an error page;
 * `hang` never sends headers; `slow-body` sends status 200 and the first bytes of the file, then
 * nothing more (a body that never ends).
 */
export type Fault = 'ok' | '503' | 'hang' | 'slow-body';

/** One request the server saw: what it was for, how it was answered, and when the client let go. */
export interface Seen {
  kind: 'pointer' | 'bundle';
  /** Storage's uncached origin route, or the public one the CDN serves. */
  route: 'origin' | 'public';
  path: string;
  fault: Fault;
  at: number;
  /** When the connection closed with the answer unfinished (the client gave up), or null. */
  abandonedAt: number | null;
}

export interface FaultServer {
  /** The delivery base URL for the site (`CMS_DELIVERY_BASE_URL`). */
  deliveryBaseUrl: string;
  /** How pointer reads and bundle reads are answered from now on. */
  set(o: { pointer?: Fault; bundle?: Fault }): void;
  /** Writes `delivery/<tenant>/<path>` in the server's own copy of the fixtures. */
  write(path: string, value: unknown): void;
  seen: Seen[];
  close(): Promise<void>;
}

/**
 * Stands in for the `delivery` bucket during an outage (plan A8): serves a copy of the fixture
 * bundle files, with each read answered as `set` last said. Unfinished answers are left open until
 * the client closes them, so a test can see whether the site let go of a read it gave up on.
 */
export async function startFaultServer(tenant = 'demo'): Promise<FaultServer> {
  const root = mkdtempSync(join(tmpdir(), 'cms-fault-'));
  cpSync(join(FIXTURES_ROOT, 'delivery'), join(root, 'delivery'), { recursive: true });
  const faults: { pointer: Fault; bundle: Fault } = { pointer: 'ok', bundle: 'ok' };
  const seen: Seen[] = [];
  const sockets = new Set<Socket>();

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const target = storageRoute(path);
    const file = normalize(join(root, target?.file ?? ''));
    if (target === null || req.method !== 'GET' || !file.startsWith(join(root, 'delivery') + sep) || !file.endsWith('.json')) {
      res.writeHead(404).end();
      return;
    }
    const kind = path.endsWith('/current.json') ? 'pointer' : 'bundle';
    const fault = faults[kind];
    const record: Seen = { kind, route: target.route, path, fault, at: Date.now(), abandonedAt: null };
    seen.push(record);
    res.on('close', () => {
      if (!res.writableFinished) record.abandonedAt = Date.now();
    });
    if (fault === 'hang') return;
    if (fault === '503') {
      res.writeHead(503, { 'content-type': 'text/html' }).end('<html><body>503 Service Unavailable</body></html>');
      return;
    }
    let body: Buffer;
    try {
      body = await readFile(file);
      if (target.route === 'origin') body = objectRow(target.file, body);
    } catch {
      res.writeHead(404).end();
      return;
    }
    if (fault === 'slow-body') {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(body.length) });
      res.write(body.subarray(0, Math.floor(body.length / 2)));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=30' }).end(body);
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('fault server has no port');
  return {
    deliveryBaseUrl: `http://127.0.0.1:${address.port}${DELIVERY_BASE_PATH}`,
    set(o) {
      Object.assign(faults, o);
    },
    write(path, value) {
      writeFileSync(join(root, 'delivery', tenant, path), JSON.stringify(value));
    },
    seen,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
      rmSync(root, { recursive: true, force: true });
    },
  };
}
