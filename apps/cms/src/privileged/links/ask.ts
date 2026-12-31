// The link check's fetcher (architecture §8.1): the one place where the CMS asks an address that an editor typed.
// **Everything here is there to keep that from reaching what the public can't.**
//
// - The address passes `linkTarget`, its name is resolved here, and unless EVERY address it leads to is public
//   nothing is sent. The connection then goes to the very address that was checked, never through a second
//   resolution, so a name that answers differently a moment later gains nothing. TLS is still verified for the name.
// - A redirect is an address like any other: each hop goes through all of it again, MAX_REDIRECTS at most.
// - No cookies, credentials or referrer are sent, and nothing that names the CMS or the client.
// - HEAD, then GET where HEAD doesn't settle it. A body is never read. One limit covers the whole of it.
// - What comes back is a verdict and a status. Nothing else of an answer, and no error, is given on or logged:
//   why an address was unclear (refused, no such name, no answer) can't be told from outside.
//
// The resolver and the connector are parameters for the tests alone; the sweep passes neither.
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublicAddress, linkTarget } from './public-address';

/** `gone`: 404 or 410, said to GET. `unclear`: anything that is no answer about the page. */
export type Verdict = 'works' | 'gone' | 'unclear';
export type Answer = { verdict: Verdict; status: number | null };

export type Address = { address: string; family: 4 | 6 };
export type Resolve = (host: string) => Promise<Address[]>;
export type Connect = (request: { url: URL; method: 'HEAD' | 'GET'; to: Address; signal: AbortSignal }) => Promise<{ status: number; location: string | null }>;
export type AskDeps = { resolve?: Resolve; connect?: Connect; timeoutMs?: number };

export const MAX_REDIRECTS = 5;
/** For the whole of it: every resolution, hop and request. */
export const ASK_TIMEOUT_MS = 10_000;

const HEADERS = { accept: '*/*', 'accept-encoding': 'identity', 'user-agent': 'Mozilla/5.0 (compatible; LinkCheck/1.0)' };
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const UNCLEAR: Answer = { verdict: 'unclear', status: null };

/** Every address the system's resolver gives for the name. */
const systemResolve: Resolve = async (host) => (await lookup(host, { all: true })).map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));

/** One request to `to` whatever the name says now, its body unread. It checks nothing: only `askLink`, which has, may call it. */
export const pinnedRequest: Connect = ({ url, method, to, signal }) =>
  new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method,
      headers: HEADERS,
      // A connection of its own: a pooled one is kept by name, not by the address that was checked.
      agent: false,
      signal,
      // One family, so that Node tries no other address beside it.
      family: to.family,
      lookup: (_host, options, done) => (options.all ? done(null, [to]) : done(null, to.address, to.family)),
      rejectUnauthorized: true,
    });
    request.on('response', (response) => {
      response.on('error', () => {});
      resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? null });
      request.destroy();
    });
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('upgrade'));
    });
    // After an answer these change nothing.
    request.on('error', reject);
    request.on('close', () => reject(new Error('closed')));
    request.end();
  });

/** The address to connect to, or null unless every one the host leads to is public. IPv4 first: not every network has IPv6. */
async function checked(host: string, resolve: Resolve): Promise<Address | null> {
  const literal = isIP(host);
  const addresses: Address[] = literal === 0 ? await resolve(host) : [{ address: host, family: literal === 6 ? 6 : 4 }];
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) return null;
  return addresses.find(({ family }) => family === 4) ?? addresses[0]!;
}

const isOk = (status: number) => status >= 200 && status < 300;

async function follow(address: string, resolve: Resolve, connect: Connect, signal: AbortSignal): Promise<Answer> {
  let target = linkTarget(address);
  for (let hop = 0; hop <= MAX_REDIRECTS && target !== null; hop += 1) {
    const { url, host } = target;
    const to = await checked(host, resolve);
    signal.throwIfAborted();
    if (to === null) return UNCLEAR;
    let answer = await connect({ url, method: 'HEAD', to, signal }).catch(() => null);
    signal.throwIfAborted();
    // Many servers answer HEAD wrongly, so only a page that is there, or a way on, is taken from it.
    if (answer === null || !(isOk(answer.status) || REDIRECTS.has(answer.status))) answer = await connect({ url, method: 'GET', to, signal });
    signal.throwIfAborted();
    const { status, location } = answer;
    if (REDIRECTS.has(status) && location !== null) {
      target = linkTarget(location, url);
      continue;
    }
    return { verdict: isOk(status) ? 'works' : status === 404 || status === 410 ? 'gone' : 'unclear', status };
  }
  return UNCLEAR;
}

/** Asks whether an address still leads somewhere. Never throws, and is over within `timeoutMs` whatever the other side does. */
export async function askLink(address: string, { resolve = systemResolve, connect = pinnedRequest, timeoutMs = ASK_TIMEOUT_MS }: AskDeps = {}): Promise<Answer> {
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<Answer>((done) => {
    timer = setTimeout(() => {
      stop.abort();
      done(UNCLEAR);
    }, timeoutMs);
  });
  try {
    return await Promise.race([follow(address, resolve, connect, stop.signal).catch(() => UNCLEAR), late]);
  } finally {
    clearTimeout(timer);
  }
}
