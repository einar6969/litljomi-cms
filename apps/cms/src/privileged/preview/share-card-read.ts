import 'server-only';
import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { ShareCard, ShareCardPicture } from '@/editor/share-card';
import { makeShareImage } from '@/editor/server/thumbnail-maker';
import { temporarySlug } from '@/lib/preview-pages';
import { isPublicAddress } from '../links/public-address';
import { MAX_DESCRIPTION, MAX_SITE_NAME, readHead, type Head } from './share-card-head';

/**
 * Reads the site's own preview page as a program that shows a link's card would (ST-01; architecture §7.5), with the
 * editor's preview token. **The limits are what keep this from becoming a way to have the server fetch anything:**
 *
 * - The page: the site's preview route first, which must answer with a redirect that sets cookies. Those are kept for
 *   this one reading and sent to that origin alone. At most `MAX_REDIRECTS`, each on exactly the preview URL's origin,
 *   never to the page that says a preview has ended. `PAGE_TIMEOUT_MS` in all, `MAX_PAGE_BYTES` at most, and reading
 *   stops where the head ends. Only `text/html` with 200 counts.
 * - The picture: only from the site's origin or the storage's, https or a loopback (the local stack), `MAX_PICTURE_BYTES`
 *   and `PICTURE_TIMEOUT_MS`, a redirect on its own origin only. What is decoded is `makeShareImage`'s to say.
 * - Nothing is sent to an address that is not public, loopback aside.
 * - Nothing is thrown or logged: the address holds the token, and an error could name it.
 */

export const MAX_REDIRECTS = 4;
export const PAGE_TIMEOUT_MS = 10_000;
export const MAX_PAGE_BYTES = 512 * 1024;
export const PICTURE_TIMEOUT_MS = 10_000;
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

/**
 * Its own name, which says what it is. Next.js streams a page's metadata into the body for a browser, and puts it in
 * the head for the programs that read it there: its `htmlLimitedBots`, matched anywhere in the user agent. One of the
 * names on that list therefore stands in the words after ours, or the head of a Next.js site would have nothing to read.
 */
export const USER_AGENT = 'cms-share-card/1.0 (reads metadata like facebookexternalhit)';
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export type Reply = {
  status: number;
  location: string | null;
  contentType: string | null;
  contentLength: number | null;
  /** Each `Set-Cookie`. */
  cookies: string[];
  body: AsyncIterable<Uint8Array>;
  close: () => void;
};
/** One GET, following nothing. */
export type Send = (url: URL, request: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Reply>;

const LOOPBACK = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1)$/;
const hostOf = (url: URL) => url.hostname.replace(/^\[(.*)\]$/, '$1');
const refused = () => new Error('address refused');

/** Resolves as the system does, and gives nothing unless every address is public. */
const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { all: true }, (error, addresses) => {
    if (error) return done(error, '', 4);
    if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) return done(refused(), '', 4);
    if (options.all) return done(null, addresses);
    done(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export const send: Send = (url, { headers, signal }) =>
  new Promise((resolve, reject) => {
    const host = hostOf(url);
    const loopback = LOOPBACK.test(host);
    // A name is checked as it is resolved; an address is never resolved, so it is checked here.
    if (!loopback && isIP(host) !== 0 && !isPublicAddress(host)) return reject(refused());
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'GET',
      headers: { 'user-agent': USER_AGENT, 'accept-encoding': 'identity', accept: '*/*', ...headers },
      // A connection of its own: a pooled one is kept by name, not by the address that was checked.
      agent: false,
      signal,
      ...(!loopback && { lookup: publicLookup }),
    });
    request.on('response', (response) => {
      response.on('error', () => {});
      const encoding = response.headers['content-encoding'];
      if (encoding !== undefined && encoding !== 'identity') {
        request.destroy();
        return reject(new Error('encoded'));
      }
      const length = Number(response.headers['content-length']);
      resolve({
        status: response.statusCode ?? 0,
        location: response.headers.location ?? null,
        contentType: response.headers['content-type'] ?? null,
        contentLength: Number.isFinite(length) ? length : null,
        cookies: response.headers['set-cookie'] ?? [],
        body: response,
        close: () => request.destroy(),
      });
    });
    request.on('error', reject);
    request.end();
  });

/** Runs `work` for at most `ms`, and gives `fallback` for anything that goes wrong. */
async function within<T>(ms: number, fallback: T, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((done) => {
    timer = setTimeout(() => {
      stop.abort();
      done(fallback);
    }, ms);
  });
  try {
    return await Promise.race([work(stop.signal).catch(() => fallback), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Keeps what `Set-Cookie` sets, and drops what it takes back. */
function keepCookies(jar: Map<string, string>, lines: readonly string[]): void {
  for (const line of lines) {
    const [pair = '', ...attributes] = line.split(';');
    const at = pair.indexOf('=');
    if (at < 1) continue;
    const name = pair.slice(0, at).trim();
    const value = pair.slice(at + 1).trim();
    const gone = value === '' || attributes.some((a) => /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(a) || /^\s*expires\s*=.*\b19[79]\d\b/i.test(a));
    if (gone) jar.delete(name);
    else jar.set(name, value);
  }
}

const cookieOf = (jar: Map<string, string>) => [...jar].map(([name, value]) => `${name}=${value}`).join('; ');

/** The head of an HTML body, read no further than where it ends; null when it doesn't end within the limit. */
async function headOf(body: AsyncIterable<Uint8Array>): Promise<Head | null> {
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  let near = false;
  for await (const chunk of body) {
    const part = chunk.subarray(0, MAX_PAGE_BYTES - bytes);
    bytes += chunk.byteLength;
    const before = text.length;
    text += decoder.decode(part, { stream: true });
    near ||= /<\/head|<body/i.test(text.slice(Math.max(0, before - 6)));
    if (near) {
      const head = readHead(text);
      if (head.ended) return head;
    }
    if (bytes > MAX_PAGE_BYTES) return null;
  }
  // The whole page, however it is written.
  return readHead(text + decoder.decode());
}

export type SharePage = { ok: true; head: Head; url: URL; cookie: string } | { ok: false };

export async function readSharePage(previewUrl: string, { send: ask = send, timeoutMs = PAGE_TIMEOUT_MS }: { send?: Send; timeoutMs?: number } = {}): Promise<SharePage> {
  return within<SharePage>(timeoutMs, { ok: false }, async (signal) => {
    let url = new URL(previewUrl);
    const { origin } = url;
    const jar = new Map<string, string>();
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const cookie = cookieOf(jar);
      const reply = await ask(url, { headers: cookie === '' ? {} : { cookie }, signal });
      try {
        signal.throwIfAborted();
        keepCookies(jar, reply.cookies);
        if (REDIRECTS.has(reply.status) && reply.location !== null) {
          // The preview route sets draft mode as it redirects: without cookies the page would be the published one.
          if (hop === 0 && jar.size === 0) return { ok: false };
          const next = new URL(reply.location, url);
          if (next.origin !== origin || next.username !== '' || next.password !== '' || next.searchParams.has('ended')) return { ok: false };
          url = next;
          continue;
        }
        if (hop === 0 || reply.status !== 200 || !/^text\/html\s*(;|$)/i.test(reply.contentType ?? '')) return { ok: false };
        const head = await headOf(reply.body);
        return head ? { ok: true, head, url, cookie: cookieOf(jar) } : { ok: false };
      } finally {
        reply.close();
      }
    }
    return { ok: false };
  });
}

async function bytesOf(reply: Reply): Promise<Uint8Array | null> {
  if ((reply.contentLength ?? 0) > MAX_PICTURE_BYTES) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of reply.body) {
    size += chunk.byteLength;
    if (size > MAX_PICTURE_BYTES) return null;
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

export type Draw = (bytes: Uint8Array) => Promise<{ width: number; height: number; src: string } | null>;

export async function readPicture(
  address: string | null,
  { page, siteOrigin, storageOrigin, cookie, send: ask = send, draw = makeShareImage, timeoutMs = PICTURE_TIMEOUT_MS }: {
    /** Where the page was read, which a relative address is read against. */
    page: URL;
    siteOrigin: string;
    storageOrigin: string;
    cookie: string;
    send?: Send;
    draw?: Draw;
    timeoutMs?: number;
  },
): Promise<ShareCardPicture> {
  if (address === null) return { state: 'none' };
  const bytes = await within<Uint8Array | null>(timeoutMs, null, async (signal) => {
    let url = new URL(address, page);
    const { origin } = url;
    if (origin !== siteOrigin && origin !== storageOrigin) return null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.test(hostOf(url)));
      if (!allowed || url.origin !== origin || url.username !== '' || url.password !== '') return null;
      const reply = await ask(url, { headers: origin === siteOrigin && cookie !== '' ? { cookie } : {}, signal });
      try {
        signal.throwIfAborted();
        if (REDIRECTS.has(reply.status) && reply.location !== null) {
          url = new URL(reply.location, url);
          continue;
        }
        return reply.status === 200 ? await bytesOf(reply) : null;
      } finally {
        reply.close();
      }
    }
    return null;
  });
  // The decoder has a time limit of its own, and its turn can take longer than a read.
  const drawn = bytes ? await draw(bytes).catch(() => null) : null;
  return drawn ? { state: 'ok', ...drawn } : { state: 'unread' };
}

/** The address a search result would show: the page's canonical one, else where it was read, never with its query. */
function addressOf(canonical: string | null, page: URL): string {
  let url = page;
  try {
    const named = canonical === null ? null : new URL(canonical, page);
    if (named && (named.protocol === 'https:' || named.protocol === 'http:')) url = named;
  } catch {
    // Not an address: where the page was read.
  }
  // An entry with no address yet has a temporary one in its preview, which it will never have on the site.
  if (url.pathname.includes(temporarySlug(''))) return url.origin;
  return canonical !== null && url !== page ? url.href : `${url.origin}${url.pathname}`;
}

/** The card of the page the preview URL leads to; null when the page could not be read. */
export async function readShareCard(previewUrl: string, deps: { storageOrigin: string; send?: Send; draw?: Draw }): Promise<ShareCard | null> {
  const read = await readSharePage(previewUrl, deps);
  if (!read.ok) return null;
  const { head, url, cookie } = read;
  const picture = await readPicture(head.ogImage, { ...deps, page: url, siteOrigin: new URL(previewUrl).origin, cookie });
  return {
    siteName: (head.ogSiteName ?? url.host).slice(0, MAX_SITE_NAME),
    title: head.ogTitle ?? head.title,
    description: (head.ogDescription ?? head.description)?.slice(0, MAX_DESCRIPTION) ?? null,
    picture,
    search: { title: head.title ?? head.ogTitle, description: head.description, address: addressOf(head.canonical, url) },
  };
}
