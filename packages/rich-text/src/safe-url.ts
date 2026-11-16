// Checks for URLs that come from outside the document (resolver or context output). Anything that
// fails is treated as unresolved by the callers, so a faulty or hostile lookup cannot put a
// `javascript:`, `data:` or protocol-relative URL into delivered content.

// Control characters, space and DEL. Browsers strip tabs and newlines from URLs, so "/\t/evil.com"
// would otherwise become "//evil.com".
const UNSAFE_CHARS = /[\u0000- \u007f]/;

const BASE = 'http://site.invalid';

/**
 * A path on the same site: starts with a single `/`, not `//` or `/\`, no backslash anywhere (the
 * URL parser reads one as `/`), no whitespace or control characters, and still a path on the same
 * site once dot segments are resolved: `/.//evil.com` and `/%2e//evil.com` resolve to the path
 * `//evil.com`, which a site that re-emits the resolved path would turn into a protocol-relative URL.
 */
export function isRootRelativePath(s: string): boolean {
  return canonicalRootPath(s) !== null;
}

/**
 * The canonical form of a path `isRootRelativePath` accepts, or null: the pathname, query and
 * fragment of `new URL(s, base)`, so dot segments are resolved and non-ASCII characters are
 * percent-encoded (`/verk/ð` is `/verk/%C3%B0`). A canonical form read again gives itself back.
 */
export function canonicalRootPath(s: string): string | null {
  if (!s.startsWith('/') || s[1] === '/' || s.includes('\\') || UNSAFE_CHARS.test(s)) return null;
  let url: URL;
  try {
    url = new URL(s, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE || url.pathname.startsWith('//')) return null;
  return url.pathname + url.search + url.hash;
}

// A link's absolute address (spec §5.2, §5.4): https:, http: and mailto: only, with no user name or
// password (decision 32: `https://labak.is@evil.com` goes to evil.com) and no surrounding
// whitespace.
const LINK_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

function canonicalAbsoluteHref(s: string): string | null {
  if (s !== s.trim()) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  return LINK_PROTOCOLS.has(u.protocol) && u.username === '' && u.password === '' ? u.href : null;
}

/**
 * The one rule for a link's href (spec §5.2, §5.4), used by the rich-text document, the editor,
 * the schema package's `link` field and the CLI's manifest check: an absolute `https:`, `http:` or
 * `mailto:` address without credentials or surrounding whitespace, stored as `new URL(s).href`; or
 * a path on the site itself (`isRootRelativePath`), stored as `canonicalRootPath` gives it. Returns
 * the stored (canonical) form, or null when the href is refused. No input is both: an absolute
 * address never starts with `/`, and a path never parses without a base.
 */
export function canonicalHref(s: string): string | null {
  return canonicalRootPath(s) ?? canonicalAbsoluteHref(s);
}

/** Whether `canonicalHref` accepts the href. */
export function isSafeHref(s: string): boolean {
  return canonicalHref(s) !== null;
}

/**
 * The canonical form (`new URL(s).href`) of an absolute `https:` URL with a host, no credentials
 * (user or password) and no whitespace or control characters; null for anything else. Callers
 * deliver the canonical form, never the input: `https:m.test/a` parses to the host `m.test` here,
 * but a browser would resolve it against the page as a relative path (Task 15 security r1).
 */
export function canonicalHttpsUrl(s: string): string | null {
  if (UNSAFE_CHARS.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname === '' || u.username !== '' || u.password !== '') return null;
  return u.href;
}

/** An absolute `https:` URL with a host, no credentials, no whitespace or control characters. */
export function isHttpsUrl(s: string): boolean {
  return canonicalHttpsUrl(s) !== null;
}

// A loopback host as the URL parser normalises it: `localhost`, IPv4 127.0.0.0/8, IPv6 `[::1]`.
const LOOPBACK_IPV4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const isLoopbackHost = (hostname: string): boolean => hostname === 'localhost' || hostname === '[::1]' || LOOPBACK_IPV4.test(hostname);

/**
 * The origin of an absolute `http:` URL whose host is a loopback address (`localhost`,
 * `127.0.0.0/8`, `[::1]`), with no credentials, whitespace or control characters: the address of a
 * local stack. Null for anything else, every `https:` URL and every host that is not loopback
 * included (enhancement A4).
 */
export function loopbackHttpOrigin(s: string): string | null {
  if (UNSAFE_CHARS.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' || !isLoopbackHost(u.hostname) || u.username !== '' || u.password !== '') return null;
  return u.origin;
}

/**
 * A delivered media URL in canonical form, or null. An `https:` URL as `canonicalHttpsUrl` accepts
 * it; and, on a local stack only, an `http:` URL on exactly `localOrigin`, the stack's own loopback
 * address, whose Storage serves http (enhancement A4). `localOrigin` counts only when it is itself
 * an http origin on a loopback host, so no value of it lets an http URL on any other host through.
 */
export function canonicalMediaUrl(s: string, localOrigin: string | null): string | null {
  const https = canonicalHttpsUrl(s);
  if (https !== null || localOrigin === null) return https;
  const stack = loopbackHttpOrigin(localOrigin);
  if (stack === null || stack !== localOrigin.replace(/\/+$/, '') || loopbackHttpOrigin(s) !== stack) return null;
  return new URL(s).href;
}
