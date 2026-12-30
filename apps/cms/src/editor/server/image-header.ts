// What sharp is given of an uploaded image, and the reading of its header (spec §5.6): the type, size
// and orientation of a JPEG, PNG or WebP. The upload, the worker and the import command read a file's
// header here; the thumbnail maker (./thumbnail-maker.ts) takes the same bytes, `readable`, in a turn
// of its own. Like it, this imports nothing of the app but lib/public-image.ts and is not marked
// server-only. It loads sharp, a native library: import it from server code or from Node, never from a
// client component.
import sharp, { type Metadata } from 'sharp';
import { PNG_PICTURE_CHUNKS } from '../../lib/public-image';

// libvips caches the operations it has run, and a cached load keeps its decoder's memory: each
// progressive JPEG a thumbnail was made of stayed held (three 100 MP ones in turn peaked at 1.75 GB).
// The server never decodes the same image twice, so the cache is off for the whole process.
sharp.cache(false);

/** The most pixels a WebP may have to be read (100 megapixels, as for a thumbnail), by its first bytes. */
export const MAX_WEBP_PIXELS = 100_000_000;
/**
 * The most parts an image may be in to be read: the segments of a JPEG, the chunks of a WebP, a frame
 * among them. A 20 MB file of whole segments has about 320; the longest animations have some hundreds.
 */
export const MAX_IMAGE_PARTS = 5_000;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, expected: readonly number[], at = 0) => expected.every((byte, i) => bytes[at + i] === byte);
const isAscii = (bytes: Uint8Array, at: number, text: string) => startsWith(bytes, [...text].map((c) => c.charCodeAt(0)), at);
const isWebp = (bytes: Uint8Array) => isAscii(bytes, 0, 'RIFF') && isAscii(bytes, 8, 'WEBP');
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * The bytes of an image as sharp may be given them, or null for a file the server does not read:
 * anything but a JPEG, PNG or WebP, a WebP of more than MAX_WEBP_PIXELS, and a JPEG or WebP in more than
 * MAX_IMAGE_PARTS parts. A PNG comes without its texts, but for its XMP. The picture is the same. In
 * time linear in the file's size; a damaged file is left for sharp to judge.
 */
export function readable(bytes: Uint8Array): Uint8Array | null {
  if (startsWith(bytes, [0xff, 0xd8])) return jpegHasFewParts(bytes) ? bytes : null;
  if (startsWith(bytes, PNG_SIGNATURE)) return pngWithoutTexts(bytes);
  if (isWebp(bytes)) return (webpPixels(bytes) ?? Infinity) <= MAX_WEBP_PIXELS && webpHasFewParts(bytes) ? bytes : null;
  return null;
}

/** Counts a JPEG's segments to its end, those between scans too, following the markers as libjpeg does. */
function jpegHasFewParts(bytes: Uint8Array): boolean {
  let position = 2;
  for (let parts = 0; parts <= MAX_IMAGE_PARTS; ) {
    let next = bytes.indexOf(0xff, position);
    while (next !== -1 && bytes[next] === 0xff) next++;
    const marker = next === -1 ? undefined : bytes[next];
    if (marker === undefined || marker === 0xd9) return true;
    position = next + 1;
    // A stuffed byte, TEM and the restarts stand alone and are no segment.
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    parts++;
    // A size that doesn't count its own two bytes is taken as an empty segment.
    position += Math.max(2, ((bytes[position] ?? 0) << 8) | (bytes[position + 1] ?? 0));
  }
  return false;
}

const chunkCode = (type: string) => [...type].reduce((code, c) => ((code << 8) | c.charCodeAt(0)) >>> 0, 0);
const PNG_KEPT = new Set([...PNG_PICTURE_CHUNKS].map(chunkCode));
const PNG_PROFILE = chunkCode('iCCP');
const PNG_EXIF = chunkCode('eXIf');
/** The chunks a text may be in; the XMP is a text by this name, in whichever of them the program that wrote it chose. */
const PNG_TEXTS = new Set(['iTXt', 'zTXt', 'tEXt'].map(chunkCode));
const PNG_XMP = 'XML:com.adobe.xmp\0';

/**
 * A PNG with what the picture is drawn from, its EXIF and its XMP, and none of its other optional
 * chunks. Of a profile, an EXIF and an XMP it has one each, and a later one means nothing. A chunk the picture can't be drawn without (its name starts with a capital) is always kept,
 * and so is what follows a chunk that is not whole.
 */
function pngWithoutTexts(bytes: Uint8Array): Uint8Array {
  const view = viewOf(bytes);
  const kept = new Uint8Array(bytes.byteLength);
  kept.set(bytes.subarray(0, 8));
  const seen = new Set<number | 'xmp'>();
  let length = 8;
  let position = 8;
  while (position < bytes.byteLength) {
    const whole = position + 12 <= bytes.byteLength && position + 12 + view.getUint32(position) <= bytes.byteLength;
    const end = whole ? position + 12 + view.getUint32(position) : bytes.byteLength;
    const type = whole ? view.getUint32(position + 4) : 0;
    const optional = (type & 0x20000000) !== 0;
    const xmp = PNG_TEXTS.has(type) && isAscii(bytes, position + 8, PNG_XMP);
    const single = xmp ? 'xmp' : type === PNG_PROFILE || type === PNG_EXIF ? type : null;
    if (!optional || (single === null ? PNG_KEPT.has(type) : !seen.has(single))) {
      if (single !== null) seen.add(single);
      kept.set(bytes.subarray(position, end), length);
      length += end - position;
    }
    position = end;
  }
  return length === bytes.byteLength ? bytes : kept.subarray(0, length);
}

/**
 * The pixels of a WebP's canvas, from its first chunk, which is where the decoder takes the size from:
 * the extended header, or the only image. Null when that chunk is none of the three a WebP can open
 * with, or ends too early.
 */
function webpPixels(bytes: Uint8Array): number | null {
  const view = viewOf(bytes);
  const u24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  const has = (type: string, length: number) => isAscii(bytes, 12, type) && bytes.byteLength >= length;
  if (has('VP8X', 30)) return (u24(24) + 1) * (u24(27) + 1);
  if (has('VP8L', 25)) {
    const size = view.getUint32(21, true);
    return ((size & 0x3fff) + 1) * (((size >>> 14) & 0x3fff) + 1);
  }
  if (has('VP8 ', 30)) return (view.getUint16(26, true) & 0x3fff) * (view.getUint16(28, true) & 0x3fff);
  return null;
}

function webpHasFewParts(bytes: Uint8Array): boolean {
  const view = viewOf(bytes);
  let position = 12;
  for (let parts = 0; parts <= MAX_IMAGE_PARTS; parts++) {
    if (position + 8 > bytes.byteLength) return true;
    const size = view.getUint32(position + 4, true);
    position += 8 + size + (size & 1); // padded to an even size
  }
  return false;
}

// One WebP header at a time on this server instance. `readable` bounds what a turn takes, so everyone
// waits for theirs and nobody is turned away. The thumbnails have a turn of their own, where one may
// take seconds: an upload and a publication don't wait for those.
let lastRead: Promise<unknown> = Promise.resolve();

function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = lastRead.then(read);
  lastRead = mine.catch(() => undefined);
  return mine;
}

/** The header of a JPEG, PNG or WebP. Rejects for a file the server does not read (`readable`). */
export async function readImageHeader(bytes: Uint8Array): Promise<Metadata> {
  const image = readable(bytes);
  if (image === null) throw new Error('not an image the server reads');
  const read = () => sharp(image).metadata();
  return isWebp(image) ? inTurn(read) : read();
}
