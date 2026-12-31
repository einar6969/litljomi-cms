// The structure of a JPEG, PNG or WebP, read from its bytes with no image library (spec §5.6): what of a
// file sharp may be given (./image-header.ts, `readable`), and what a file that somebody without an
// account has sent says it is (`structureOf`; decision 120.2). It decodes no pixel, takes time linear in
// the file's size, and imports nothing of the app but lib/public-image.ts. **Nothing here may lead to a
// module that loads sharp:** privileged/inbox/__tests__/judge.test.ts holds that.
import { PNG_PICTURE_CHUNKS } from '../../lib/public-image';

/** The most pixels a WebP may have to be read (100 megapixels, as for a thumbnail), by its first bytes. */
export const MAX_WEBP_PIXELS = 100_000_000;
/**
 * The most segments a JPEG and the most frames a WebP may have to be read. A 20 MB JPEG of whole segments
 * has about 320.
 */
export const MAX_IMAGE_PARTS = 5_000;

export type Size = { width: number; height: number };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, expected: readonly number[], at = 0) => expected.every((byte, i) => bytes[at + i] === byte);
const isAscii = (bytes: Uint8Array, at: number, text: string) => startsWith(bytes, [...text].map((c) => c.charCodeAt(0)), at);
const isWebp = (bytes: Uint8Array) => isAscii(bytes, 0, 'RIFF') && isAscii(bytes, 8, 'WEBP');
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * The bytes of an image as sharp may be given them, or null for a file the server does not read:
 * anything but a JPEG, PNG or WebP, a WebP of more than MAX_WEBP_PIXELS, a JPEG or WebP of more than
 * MAX_IMAGE_PARTS segments or frames, and a PNG with an unknown or a repeated chunk among those it
 * can't be drawn without. A JPEG ends where its picture does, and a PNG has one of each kind of optional
 * chunk, and only those the picture is drawn from, its EXIF and its XMP. The picture is the same. In time
 * linear in the file's size; any other damage is left for sharp to judge.
 */
export function readable(bytes: Uint8Array): Uint8Array | null {
  if (startsWith(bytes, [0xff, 0xd8])) return jpegToItsEnd(bytes);
  if (startsWith(bytes, PNG_SIGNATURE)) return pngOfThePicture(bytes);
  if (isWebp(bytes)) return (webpPixels(bytes) ?? Infinity) <= MAX_WEBP_PIXELS && webpHasFewFrames(bytes) ? bytes : null;
  return null;
}

/**
 * A JPEG to its first end marker, following the markers as libjpeg does, or null when it has too many
 * segments, those between scans too. What stands after the end is another image or a maker's own data,
 * and is no part of the public copy either (lib/public-image.ts).
 */
function jpegToItsEnd(bytes: Uint8Array): Uint8Array | null {
  let position = 2;
  for (let parts = 0; parts <= MAX_IMAGE_PARTS; ) {
    let next = bytes.indexOf(0xff, position);
    while (next !== -1 && bytes[next] === 0xff) next++;
    const marker = next === -1 ? undefined : bytes[next];
    if (marker === undefined) return bytes;
    position = next + 1;
    if (marker === 0xd9) return position === bytes.byteLength ? bytes : bytes.subarray(0, position);
    // A stuffed byte, TEM and the restarts stand alone and are no segment.
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    parts++;
    // A size that doesn't count its own two bytes is taken as an empty segment.
    position += Math.max(2, ((bytes[position] ?? 0) << 8) | (bytes[position + 1] ?? 0));
  }
  return null;
}

const chunkCode = (type: string) => [...type].reduce((code, c) => ((code << 8) | c.charCodeAt(0)) >>> 0, 0);
const PNG_KEPT = new Set([...PNG_PICTURE_CHUNKS].map(chunkCode));
const PNG_EXIF = chunkCode('eXIf');
const PNG_END = chunkCode('IEND');
const PNG_DATA = chunkCode('IDAT');
/** The chunks that carry the picture's data, or an animation's: as many as there are. The others stand once. */
const PNG_REPEATED = new Set(['IDAT', 'fcTL', 'fdAT'].map(chunkCode));
/** The chunks a text may be in; the XMP is a text by this name, in whichever of them the program that wrote it chose. */
const PNG_TEXTS = new Set(['iTXt', 'zTXt', 'tEXt'].map(chunkCode));
const PNG_XMP = 'XML:com.adobe.xmp\0';

/**
 * A PNG to its last chunk, with what the picture is drawn from, its EXIF and its XMP, and none of its
 * other optional chunks. Of each optional kind only the first is kept, but for an animation's data, and
 * what follows a chunk that is not whole is kept as it is. Null for a file with an error in the chunks
 * a picture can't be drawn without (their names start with a capital): one that isn't known, or one
 * twice, but for the picture's data. Its public copy has none or the same error (lib/public-image.ts),
 * so it is refused and not mended here.
 */
function pngOfThePicture(bytes: Uint8Array): Uint8Array | null {
  const view = viewOf(bytes);
  const kept = new Uint8Array(bytes.byteLength);
  kept.set(bytes.subarray(0, 8));
  const seen = new Set<number | 'xmp'>();
  let length = 8;
  let type = 0;
  for (let position = 8, end = 0; position < bytes.byteLength && type !== PNG_END; position = end) {
    const whole = position + 12 <= bytes.byteLength && position + 12 + view.getUint32(position) <= bytes.byteLength;
    end = whole ? position + 12 + view.getUint32(position) : bytes.byteLength;
    type = whole ? view.getUint32(position + 4) : 0;
    const xmp = PNG_TEXTS.has(type) && isAscii(bytes, position + 8, PNG_XMP);
    const kind = xmp ? 'xmp' : type;
    const known = xmp || type === PNG_EXIF || PNG_KEPT.has(type);
    if (whole && (!known || (seen.has(kind) && !PNG_REPEATED.has(type)))) {
      if ((type & 0x20000000) === 0) return null;
      continue;
    }
    seen.add(kind);
    kept.set(bytes.subarray(position, end), length);
    length += end - position;
  }
  return length === bytes.byteLength ? bytes : kept.subarray(0, length);
}

const webpPixels = (bytes: Uint8Array): number | null => {
  const size = webpSize(bytes);
  return size && size.width * size.height;
};

/**
 * The size of a WebP's canvas, from its first chunk, which is where the decoder takes it from: the
 * extended header, or the only image. Null when that chunk is none of the three a WebP can open with,
 * or ends too early.
 */
function webpSize(bytes: Uint8Array): Size | null {
  const view = viewOf(bytes);
  const u24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  const has = (type: string, length: number) => isAscii(bytes, 12, type) && bytes.byteLength >= length;
  if (has('VP8X', 30)) return { width: u24(24) + 1, height: u24(27) + 1 };
  if (has('VP8L', 25)) {
    const size = view.getUint32(21, true);
    return { width: (size & 0x3fff) + 1, height: ((size >>> 14) & 0x3fff) + 1 };
  }
  if (has('VP8 ', 30)) return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  return null;
}

/**
 * Whether a WebP has at most MAX_IMAGE_PARTS frames, counted by the name each of them opens with,
 * wherever it stands: how a file nests its chunks makes no difference.
 */
function webpHasFewFrames(bytes: Uint8Array): boolean {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let position = 0;
  for (let frames = 0; frames <= MAX_IMAGE_PARTS; frames++) {
    const next = file.indexOf('ANMF', position, 'latin1');
    if (next === -1) return true;
    position = next + 4;
  }
  return false;
}

/** The most pixels a JPEG or PNG may have to be read: the limit sharp holds an upload's header to. A WebP has its own. */
export const MAX_PIXELS = 16_383 * 16_383;
/** The longest side of a JPEG that libvips reads. */
const MAX_JPEG_SIDE = 65_500;

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** The type a file's first bytes give it, whatever it calls itself. */
export function typeOf(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, PNG_SIGNATURE)) return 'image/png';
  return isWebp(bytes) ? 'image/webp' : null;
}

/**
 * The type and the stored size of an image whose structure is whole as far as its picture's data, within
 * the limits an editor's upload is held to; null for anything else. The size is the stored one: what the
 * file says of its orientation is not read.
 */
export function structureOf(bytes: Uint8Array): (Size & { mime: ImageType }) | null {
  const mime = typeOf(bytes);
  if (mime === null || readable(bytes) === null) return null;
  const size = mime === 'image/jpeg' ? jpegSize(bytes) : mime === 'image/png' ? pngSize(bytes) : webpHasImage(bytes) ? webpSize(bytes) : null;
  if (size === null || size.width < 1 || size.height < 1) return null;
  if (mime !== 'image/webp' && size.width * size.height > MAX_PIXELS) return null;
  return { mime, ...size };
}

/**
 * A JPEG's size, from the frame header before its first scan. Null without either, and for a frame other
 * than the three that photos have and browsers draw: baseline, extended and progressive. `readable` has
 * bounded the segments.
 */
function jpegSize(bytes: Uint8Array): Size | null {
  const view = viewOf(bytes);
  let size: Size | null = null;
  for (let position = 2; ; ) {
    let next = bytes.indexOf(0xff, position);
    while (next !== -1 && bytes[next] === 0xff) next++;
    if (next === -1 || next + 3 > bytes.byteLength) return null;
    const marker = bytes[next]!;
    if (marker === 0xd9) return null;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      position = next + 1;
      continue;
    }
    const length = view.getUint16(next + 1);
    if (length < 2 || next + 1 + length > bytes.byteLength) return null;
    if (marker === 0xda) return size;
    // Every frame header is C0 to CF, but for the three of those that are tables or reserved.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (marker > 0xc2 || size !== null || length < 8) return null;
      const components = bytes[next + 8]!;
      if (components < 1 || components > 4 || length !== 8 + 3 * components) return null;
      size = { height: view.getUint16(next + 4), width: view.getUint16(next + 6) };
      if (size.width > MAX_JPEG_SIDE || size.height > MAX_JPEG_SIDE) return null;
    }
    position = next + 1 + length;
  }
}

/** A PNG's size, from its header, which is its first chunk; null unless some of the picture's data follows. */
function pngSize(bytes: Uint8Array): Size | null {
  const view = viewOf(bytes);
  if (bytes.byteLength < 33 || view.getUint32(8) !== 13 || !isAscii(bytes, 12, 'IHDR')) return null;
  for (let position = 33; position + 12 <= bytes.byteLength; ) {
    const length = view.getUint32(position);
    if (position + 12 + length > bytes.byteLength) return null;
    if (length > 0 && view.getUint32(position + 4) === PNG_DATA) return { width: view.getUint32(16), height: view.getUint32(20) };
    position += 12 + length;
  }
  return null;
}

const WEBP_LOSSY = chunkCode('VP8 ');
const WEBP_LOSSLESS = chunkCode('VP8L');
const WEBP_FRAME = chunkCode('ANMF');

/** Whether a WebP has a whole image or frame among its chunks: an extended header can stand over nothing. */
function webpHasImage(bytes: Uint8Array): boolean {
  const view = viewOf(bytes);
  for (let position = 12; position + 8 <= bytes.byteLength; ) {
    const length = view.getUint32(position + 4, true);
    if (position + 8 + length > bytes.byteLength) return false;
    const type = view.getUint32(position);
    if (type === WEBP_LOSSY) return length >= 10 && startsWith(bytes, [0x9d, 0x01, 0x2a], position + 11);
    if (type === WEBP_LOSSLESS) return length >= 5 && bytes[position + 8] === 0x2f;
    if (type === WEBP_FRAME) return length > 16;
    position += 8 + length + (length % 2);
  }
  return false;
}
