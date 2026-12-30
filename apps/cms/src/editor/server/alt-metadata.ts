import 'server-only';
import { MAX_ALT_LENGTH } from '../media/asset-metadata';
import { cleanLine } from '../upload';
import { readImageHeader } from './image-header';

// The alt text a picture's file carries, read at upload (MD-09, decision 116.2). One field only: IPTC's
// "Alt Text (Accessibility)", which is made for it and lives in XMP. A caption, a title, a description, a
// creator and a credit are never read here: they are the editor's to write, and nothing suggests them.

const NAMESPACE = 'http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/';
/** A larger XMP packet than any real picture carries is not read. */
const MAX_XMP_BYTES = 1024 * 1024;
/** A text longer than this is never cleaned: composing a long run of combining marks takes quadratic time. Twice what the CMS keeps, for a text whose accents are characters of their own. */
const MAX_RAW_LENGTH = 2 * MAX_ALT_LENGTH;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The five entities of XML and its numbered ones; anything else stays as written. */
const decode = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,4}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return ENTITIES[name] ?? whole;
    const code = decimal !== undefined ? Number(decimal) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });

/** What stands between `open` and `close` from `from`, or null. By `indexOf` alone: linear, whatever the file holds. */
function between(text: string, open: string, close: string, from = 0): { inner: string; end: number } | null {
  const start = text.indexOf(open, from);
  if (start === -1) return null;
  const end = text.indexOf(close, start + open.length);
  return end === -1 ? null : { inner: text.slice(start + open.length, end), end: end + close.length };
}

/**
 * The alt text in an XMP packet, or null. The field holds one text per language: the Icelandic one if
 * there is one, else the default, else the first. A text longer than the CMS keeps is left out: half a
 * description is none.
 */
export function altTextOfXmp(xmp: string): string | null {
  const declared = xmp.indexOf(`="${NAMESPACE}"`) === -1 ? xmp.indexOf(`='${NAMESPACE}'`) : xmp.indexOf(`="${NAMESPACE}"`);
  if (declared === -1) return null;
  const prefix = /xmlns:([\w.-]{1,64})\s{0,8}$/.exec(xmp.slice(Math.max(0, declared - 80), declared))?.[1];
  if (prefix === undefined) return null;
  const element = `${prefix}:AltTextAccessibility`;
  const field = between(xmp, `<${element}>`, `</${element}>`);
  if (field === null) return null;
  const texts: { language: string; text: string }[] = [];
  for (let at = 0; texts.length < 50; ) {
    const item = between(field.inner, '<rdf:li', '</rdf:li>', at);
    if (item === null) break;
    at = item.end;
    const tag = item.inner.indexOf('>');
    if (tag === -1 || item.inner[tag - 1] === '/') continue;
    const language = /xml:lang\s{0,8}=\s{0,8}["']([\w-]{1,35})["']/.exec(item.inner.slice(0, Math.min(tag, 200)))?.[1] ?? 'x-default';
    const inner = item.inner.slice(tag + 1);
    // Markup inside the text is not a text.
    const raw = inner.includes('<') ? '' : decode(inner).trim();
    // An overlong one stays as it is: it still counts as the language's text, and is left out below.
    const text = raw.length > MAX_RAW_LENGTH ? raw : cleanLine(raw);
    if (text !== '') texts.push({ language: language.toLowerCase(), text });
  }
  const chosen = texts.find((t) => t.language === 'is' || t.language.startsWith('is-')) ?? texts.find((t) => t.language === 'x-default') ?? texts[0];
  return chosen === undefined || chosen.text.length > MAX_ALT_LENGTH ? null : chosen.text;
}

/** The alt text the picture's own file carries, or null: none, or a file whose metadata can't be read. */
export async function altTextOfImage(bytes: Uint8Array): Promise<string | null> {
  try {
    const { xmp } = await readImageHeader(bytes);
    return xmp === undefined || xmp.byteLength > MAX_XMP_BYTES ? null : altTextOfXmp(xmp.toString('utf8'));
  } catch {
    return null;
  }
}
