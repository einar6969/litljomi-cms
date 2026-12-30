// The one place an image's header is read (spec §5.6): what sharp's `metadata()` says of a JPEG, PNG
// or WebP. Like ./thumbnail-maker.ts it imports nothing from the app and is not marked server-only, so
// the import command reads a file with the same code as the editor's upload and the worker. It loads
// sharp, a native library: import it from server code or from Node, never from a client component.
import sharp, { type Metadata } from 'sharp';

// libvips caches the operations it has run, and a cached load keeps its decoder's memory: each
// progressive JPEG a thumbnail was made of stayed held (three 100 MP ones in turn peaked at 1.75 GB).
// The server never decodes the same image twice, so the cache is off for the whole process.
sharp.cache(false);

/**
 * The most pixels a WebP may have to be read at all (100 megapixels, as for a thumbnail). Judged here,
 * from the file's first bytes, and not by sharp's `limitInputPixels`, which is applied only once the
 * file is open. The headers of a JPEG and a PNG are read whatever the picture's size.
 */
export const MAX_WEBP_PIXELS = 100_000_000;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, expected: readonly number[], at = 0) => expected.every((byte, i) => bytes[at + i] === byte);
const isAscii = (bytes: Uint8Array, at: number, text: string) => startsWith(bytes, [...text].map((c) => c.charCodeAt(0)), at);
const isWebp = (bytes: Uint8Array) => isAscii(bytes, 0, 'RIFF') && isAscii(bytes, 8, 'WEBP');

/**
 * The pixels of a WebP's canvas, from its first chunk, which is where the decoder takes the size from:
 * the extended header, or the only image. Null when that chunk is none of the three a WebP can open
 * with, or ends too early.
 */
function webpPixels(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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

/**
 * Whether sharp may be given the bytes: a JPEG, a PNG, or a WebP of at most MAX_WEBP_PIXELS, judged by
 * the first bytes alone. Nothing else reaches a decoder.
 */
export function mayBeRead(bytes: Uint8Array): boolean {
  if (startsWith(bytes, [0xff, 0xd8]) || startsWith(bytes, PNG_SIGNATURE)) return true;
  if (!isWebp(bytes)) return false;
  const pixels = webpPixels(bytes);
  return pixels !== null && pixels <= MAX_WEBP_PIXELS;
}

// One WebP header at a time on this server instance, so that what they hold never adds up. A turn takes
// milliseconds, so everyone waits for theirs and nobody is turned away; it is not the thumbnails' turn
// (./thumbnail-maker.ts), where one may take seconds and too many waiting are refused.
let lastRead: Promise<unknown> = Promise.resolve();

function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = lastRead.then(read);
  lastRead = mine.catch(() => undefined);
  return mine;
}

/** The header of a JPEG, PNG or WebP. Rejects for anything else, and for what `mayBeRead` refuses. */
export async function readImageHeader(bytes: Uint8Array): Promise<Metadata> {
  if (!mayBeRead(bytes)) throw new Error('not an image the server reads');
  const read = () => sharp(bytes).metadata();
  return isWebp(bytes) ? inTurn(read) : read();
}
