// What „Svona birtist færslan“ reads from the head of a site's preview page (ST-01). Pure, and tolerant: the page is
// the site's own, but nothing here relies on how it is written. One pass over the text, no pattern that can go back
// on itself, so a page can't make it slow.
import { withoutPreviewMarks } from '@litljomi/cms-sdk';

export const MAX_TITLE = 300;
export const MAX_DESCRIPTION = 600;
export const MAX_SITE_NAME = 100;
export const MAX_URL = 2048;
const MAX_CARD = 40;

export type Head = {
  title: string | null;
  description: string | null;
  canonical: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogSiteName: string | null;
  twitterCard: string | null;
  /** The head is over (`</head>`, or the body has begun): nothing later is read. */
  ended: boolean;
};

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', middot: '·',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»',
  aacute: 'á', Aacute: 'Á', eth: 'ð', ETH: 'Ð', eacute: 'é', Eacute: 'É', iacute: 'í', Iacute: 'Í', oacute: 'ó', Oacute: 'Ó',
  uacute: 'ú', Uacute: 'Ú', yacute: 'ý', Yacute: 'Ý', thorn: 'þ', THORN: 'Þ', aelig: 'æ', AElig: 'Æ', ouml: 'ö', Ouml: 'Ö',
};

/** The character references of HTML that a site writes: numbered ones, and the named ones above. Others stay as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (whole, name: string) => {
    if (name[0] !== '#') return Object.hasOwn(NAMED, name) ? NAMED[name]! : whole;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

/** A value as it is shown: decoded, without the preview's marks or control characters, on one line, at most `max` long. */
function clean(value: string | undefined, max: number): string | null {
  if (value === undefined) return null;
  // Cut first, so that a very long value costs no more than a long one.
  const text = withoutPreviewMarks(decodeEntities(value.slice(0, max * 16)))
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? null : Array.from(text).slice(0, max).join('');
}

const SPACE = /\s/;
const NAME_END = /[\s/>]/;
/** Elements whose content is text, so that a tag written inside one is none. */
const RAW = new Set(['script', 'style', 'noscript', 'template', 'title', 'textarea']);

type Tag = { name: string; closing: boolean; attributes: Map<string, string>; end: number };

/** The tag that begins at `at` (its `<`), or null when the text ends before it does. */
function readTag(html: string, at: number): Tag | null {
  const length = html.length;
  let i = at + 1;
  const closing = html[i] === '/';
  if (closing) i += 1;
  const start = i;
  while (i < length && !NAME_END.test(html[i]!)) i += 1;
  const name = html.slice(start, i).toLowerCase();
  const attributes = new Map<string, string>();
  while (i < length) {
    const c = html[i]!;
    if (c === '>') return { name, closing, attributes, end: i + 1 };
    if (SPACE.test(c) || c === '/') {
      i += 1;
      continue;
    }
    const from = i;
    i += 1;
    while (i < length && !NAME_END.test(html[i]!) && html[i] !== '=') i += 1;
    const key = html.slice(from, i).toLowerCase();
    while (i < length && SPACE.test(html[i]!)) i += 1;
    let value = '';
    if (html[i] === '=') {
      i += 1;
      while (i < length && SPACE.test(html[i]!)) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        if (close === -1) return null;
        value = html.slice(i + 1, close);
        i = close + 1;
      } else {
        const bare = i;
        while (i < length && !SPACE.test(html[i]!) && html[i] !== '>') i += 1;
        value = html.slice(bare, i);
      }
    }
    if (!attributes.has(key)) attributes.set(key, value);
  }
  return null;
}

/** Where the raw text that starts at `from` is closed by `</name`, or -1. */
function closeOf(html: string, name: string, from: number): number {
  const close = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
  close.lastIndex = from;
  return close.exec(html)?.index ?? -1;
}

/** Reads the head of `html`, which may be only its beginning. */
export function readHead(html: string): Head {
  const found = new Map<string, string>();
  const keep = (key: string, value: string | undefined) => {
    if (value !== undefined && value.trim() !== '' && !found.has(key)) found.set(key, value);
  };
  let ended = false;
  let at = html.indexOf('<');
  while (at !== -1 && !ended) {
    if (html.startsWith('<!--', at)) {
      const close = html.indexOf('-->', at + 4);
      if (close === -1) break;
      at = html.indexOf('<', close + 3);
      continue;
    }
    if (!/^<\/?[a-zA-Z]/.test(html.slice(at, at + 3))) {
      at = html.indexOf('<', at + 1);
      continue;
    }
    const tag = readTag(html, at);
    if (tag === null) break;
    let next = tag.end;
    if ((tag.closing && tag.name === 'head') || (!tag.closing && tag.name === 'body')) {
      ended = true;
    } else if (!tag.closing && RAW.has(tag.name)) {
      const close = closeOf(html, tag.name, tag.end);
      if (close === -1) break;
      if (tag.name === 'title') keep('title', html.slice(tag.end, close));
      next = close;
    } else if (!tag.closing && tag.name === 'meta') {
      const key = (tag.attributes.get('property') ?? tag.attributes.get('name'))?.toLowerCase();
      if (key !== undefined) keep(`meta:${key}`, tag.attributes.get('content'));
    } else if (!tag.closing && tag.name === 'link' && tag.attributes.get('rel')?.toLowerCase().split(/\s+/).includes('canonical')) {
      keep('canonical', tag.attributes.get('href'));
    }
    at = html.indexOf('<', next);
  }
  return {
    title: clean(found.get('title'), MAX_TITLE),
    description: clean(found.get('meta:description'), MAX_DESCRIPTION),
    canonical: clean(found.get('canonical'), MAX_URL),
    ogTitle: clean(found.get('meta:og:title'), MAX_TITLE),
    ogDescription: clean(found.get('meta:og:description'), MAX_DESCRIPTION),
    ogImage: clean(found.get('meta:og:image'), MAX_URL),
    ogSiteName: clean(found.get('meta:og:site_name'), MAX_SITE_NAME),
    twitterCard: clean(found.get('meta:twitter:card'), MAX_CARD),
    ended,
  };
}
