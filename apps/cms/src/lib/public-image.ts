// The public copy of an image (spec §5.6; S35): the same picture without what the file says about
// the person, the camera or the place. No pixel is decoded and nothing is compressed again: the
// file's own parts are copied, and only the parts named here. What isn't on a list below is left
// out, so a kind of metadata nobody has thought of is left out too.
//
// Kept, because the picture is drawn wrong without it: the image data and its tables, the colour
// profile and colour parameters, transparency, animation, and the orientation, written as an EXIF
// block that holds nothing else. Left out: EXIF, GPS, XMP, IPTC, comments, text, times, embedded
// thumbnails and second images, and whatever follows the end of the image.
//
// It removes what cameras, phones and programs write. It is no defence against someone hiding data in
// the compressed image or the colour profile on purpose: those are kept as they are.
//
// It imports nothing from the app; the worker runs it (privileged/worker/public-copy.ts). Work and
// memory are linear in the file's size: one output buffer, a little larger than the file, and nothing
// kept per segment.
import { crc32 } from 'node:zlib';

/** The bytes are not a JPEG, PNG or WebP this code can follow to its end; nothing is published. */
export class UnreadableImage extends Error {}

/** The picture in `bytes` without its metadata. The same input always gives the same output. */
export function publicImage(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const input = new Input(bytes);
  if (input.at(0) === 0xff && input.at(1) === 0xd8) return jpeg(input);
  if (input.is(0, '\x89PNG\r\n\x1a\n')) return png(input);
  if (input.is(0, 'RIFF') && input.is(8, 'WEBP')) return webp(input);
  throw new UnreadableImage('not a JPEG, PNG or WebP');
}

// ---------------------------------------------------------------------------------------------
// Reading and writing

/** Bounds-checked reads: anything past the end is an UnreadableImage, never `undefined`. */
class Input {
  readonly length: number;
  private readonly view: DataView;
  constructor(readonly bytes: Uint8Array) {
    this.length = bytes.length;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  private need(offset: number, size: number): void {
    if (offset < 0 || offset + size > this.length) throw new UnreadableImage('the file ends too early');
  }
  /** One byte, or -1 past the end. */
  at(offset: number): number {
    return offset >= 0 && offset < this.length ? (this.bytes[offset] as number) : -1;
  }
  u16(offset: number, littleEndian = false): number {
    this.need(offset, 2);
    return this.view.getUint16(offset, littleEndian);
  }
  u32(offset: number, littleEndian = false): number {
    this.need(offset, 4);
    return this.view.getUint32(offset, littleEndian);
  }
  slice(from: number, to: number): Uint8Array {
    this.need(from, to - from);
    return this.bytes.subarray(from, to);
  }
  is(offset: number, ascii: string): boolean {
    if (offset < 0 || offset + ascii.length > this.length) return false;
    for (let i = 0; i < ascii.length; i++) if (this.bytes[offset + i] !== ascii.charCodeAt(i)) return false;
    return true;
  }
  ascii(offset: number, size: number): string {
    return String.fromCharCode(...this.slice(offset, offset + size));
  }
}

/** The most the output can exceed the input by: an orientation block and an end marker. */
const ROOM = 128;

class Output {
  private readonly buffer: Uint8Array<ArrayBuffer>;
  private readonly view: DataView;
  length = 0;
  constructor(input: Input) {
    this.buffer = new Uint8Array(input.length + ROOM);
    this.view = new DataView(this.buffer.buffer);
  }
  write(...parts: (Uint8Array | readonly number[])[]): void {
    for (const part of parts) {
      if (this.length + part.length > this.buffer.length) throw new UnreadableImage('the copy grows past the file');
      this.buffer.set(part, this.length);
      this.length += part.length;
    }
  }
  byteAt(offset: number): number {
    return this.buffer[offset] as number;
  }
  setByte(offset: number, value: number): void {
    this.buffer[offset] = value;
  }
  setU32LE(offset: number, value: number): void {
    this.view.setUint32(offset, value, true);
  }
  done(): Uint8Array<ArrayBuffer> {
    return this.buffer.subarray(0, this.length);
  }
}

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const u32be = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u32le = (n: number): number[] => u32be(n).reverse();

// ---------------------------------------------------------------------------------------------
// Orientation

const ORIENTATION = 0x0112;
const SHORT = 3;

/**
 * The orientation (2 to 8) an EXIF block's main directory gives, or 1, upright, when it gives none
 * or isn't whole: what a browser assumes as well.
 */
function orientationOf(exif: Input): number {
  try {
    const little = exif.is(0, 'II*\0');
    if (!little && !exif.is(0, 'MM\0*')) return 1;
    const directory = exif.u32(4, little);
    const entries = exif.u16(directory, little);
    for (let i = 0; i < entries; i++) {
      const entry = directory + 2 + i * 12;
      if (exif.u16(entry, little) !== ORIENTATION) continue;
      const value = exif.u16(entry + 8, little);
      const one = exif.u16(entry + 2, little) === SHORT && exif.u32(entry + 4, little) === 1;
      return one && value >= 1 && value <= 8 ? value : 1;
    }
    return 1;
  } catch {
    return 1;
  }
}

/** An EXIF block (a big-endian TIFF header and one directory) with the orientation and nothing else. */
const orientationBlock = (orientation: number): number[] => [
  ...ascii('MM\0*'), ...u32be(8), // the header: the directory is at 8
  0, 1, // one entry
  0x01, 0x12, 0, SHORT, ...u32be(1), 0, orientation, 0, 0,
  ...u32be(0), // no further directory (a thumbnail would be there)
];

const EXIF_PREFIX = 'Exif\0\0';
/** What marks an EXIF segment. Its sixth byte should be zero; browsers don't look, so neither does this. */
const EXIF_NAME = 'Exif\0';

// ---------------------------------------------------------------------------------------------
// JPEG

const M = { SOI: 0xd8, EOI: 0xd9, SOS: 0xda, DNL: 0xdc, DRI: 0xdd, DHP: 0xde, EXP: 0xdf, DQT: 0xdb, DHT: 0xc4, JPG: 0xc8, APP0: 0xe0, APP1: 0xe1, APP2: 0xe2, APP14: 0xee, APP15: 0xef, COM: 0xfe, TEM: 0x01 } as const;

const isRestart = (marker: number): boolean => marker >= 0xd0 && marker <= 0xd7;
/** The frame header, tables and parameters the picture is decoded from (SOF, DHT and DAC are C0 to CF). */
const drawsThePicture = (marker: number): boolean =>
  (marker >= 0xc0 && marker <= 0xcf && marker !== M.JPG) || marker === M.DQT || marker === M.DRI || marker === M.DNL || marker === M.DHP || marker === M.EXP;

/**
 * Follows the markers as libjpeg does: bytes that belong to no segment are skipped. A file that stops
 * or turns to nonsense after image data has begun is ended there, as far as a decoder would get.
 * Segments between a progressive image's scans are judged like any other.
 */
function jpeg(input: Input): Uint8Array<ArrayBuffer> {
  const out = new Output(input);
  out.write([0xff, M.SOI]);
  let position = 2;
  let scans = 0;
  let density = false;
  let exif = false;
  const end = (why: string) => {
    if (scans === 0) throw new UnreadableImage(why);
    out.write([0xff, M.EOI]);
    return out.done();
  };
  for (;;) {
    let next = input.bytes.indexOf(0xff, position);
    while (next !== -1 && input.at(next) === 0xff) next++;
    if (next === -1 || next >= input.length) return end('a JPEG without image data');
    const marker = input.at(next);
    position = next + 1;
    if (marker === 0 || marker === M.TEM || isRestart(marker)) continue;
    // What follows the end is another image, a film or a maker's own data.
    if (marker === M.EOI) return end('a JPEG without image data');
    const isApp = marker >= M.APP0 && marker <= M.APP15;
    if (!isApp && marker !== M.SOS && marker !== M.COM && !drawsThePicture(marker)) return end('an unknown JPEG marker');

    const size = position + 2 <= input.length ? input.u16(position) : 0;
    if (size < 2 && (isApp || marker === M.COM) && position + 2 <= input.length) {
      position += 2; // a size that doesn't count itself: libjpeg takes the segment as empty and goes on
      continue;
    }
    if (size < 2 || position + size > input.length) return end('a JPEG segment that is not whole');
    const body = position + 2;
    const segment = input.slice(body, position + size);
    const header = [0xff, marker, (size >> 8) & 255, size & 255];
    position += size;

    if (marker === M.SOS) {
      scans++;
      out.write(header, segment);
      const data = position;
      position = endOfScan(input, data);
      out.write(input.slice(data, position));
    } else if (marker === M.APP0) {
      // JFIF's pixel density, without the thumbnail it may carry. JFXX, only a thumbnail, is left out.
      if (!density && input.is(body, 'JFIF\0') && segment.length >= 14) {
        density = true;
        out.write([0xff, M.APP0, 0, 16], segment.subarray(0, 12), [0, 0]);
      }
    } else if (marker === M.APP1) {
      if (!exif && input.is(body, EXIF_NAME) && segment.length >= EXIF_PREFIX.length) {
        exif = true;
        const orientation = orientationOf(new Input(segment.subarray(EXIF_PREFIX.length)));
        if (orientation > 1) {
          const block = [...ascii(EXIF_PREFIX), ...orientationBlock(orientation)];
          out.write([0xff, M.APP1, 0, block.length + 2], block);
        }
      }
    } else if (marker === M.APP2) {
      if (input.is(body, 'ICC_PROFILE\0')) out.write(header, segment);
    } else if (marker === M.APP14) {
      // Adobe's: which colour transform the values went through. Without it the colours are wrong.
      if (input.is(body, 'Adobe') && segment.length >= 12) out.write([0xff, M.APP14, 0, 14], segment.subarray(0, 12));
    } else if (marker === M.DNL) {
      if (segment.length === 2) out.write(header, segment); // the number of lines, and nothing more
    } else if (!isApp && marker !== M.COM) {
      out.write(header, segment);
    }
  }
}

/** Where a scan's compressed data ends: at the first marker that isn't a stuffed byte or a restart. */
function endOfScan(input: Input, from: number): number {
  let position = from;
  for (;;) {
    const at = input.bytes.indexOf(0xff, position);
    if (at === -1) return input.length;
    const next = input.at(at + 1);
    if (next === 0 || isRestart(next)) position = at + 2;
    else return at;
  }
}

// ---------------------------------------------------------------------------------------------
// PNG

/** The chunks a PNG is drawn from; sharp is given these and little else (editor/server/image-header.ts). */
export const PNG_PICTURE_CHUNKS: ReadonlySet<string> = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', // the picture
  'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI', // its colours
  'bKGD', 'pHYs', // background and density
  'acTL', 'fcTL', 'fdAT', // animation
]);

function png(input: Input): Uint8Array<ArrayBuffer> {
  const out = new Output(input);
  out.write(input.slice(0, 8));
  let position = 8;
  let data = false;
  let exif = false;
  let animated = false;
  for (;;) {
    const size = input.u32(position);
    const type = input.ascii(position + 4, 4);
    const end = position + 12 + size;
    const chunk = input.slice(position, end);
    if ((position === 8) !== (type === 'IHDR')) throw new UnreadableImage('a PNG that does not start with its header');
    if (type === 'acTL') animated = true;
    if (PNG_PICTURE_CHUNKS.has(type)) {
      if (animated || (type !== 'fcTL' && type !== 'fdAT')) out.write(chunk); // frames only of an animation
    } else if (type === 'eXIf') {
      if (!exif) {
        exif = true;
        const orientation = orientationOf(new Input(chunk.subarray(8, 8 + size)));
        if (orientation > 1) out.write(pngChunk('eXIf', orientationBlock(orientation)));
      }
      // A chunk whose name starts with a capital is one the picture can't be drawn without.
    } else if ((input.at(position + 4) & 0x20) === 0) throw new UnreadableImage('an unknown critical PNG chunk');
    if (type === 'IDAT') data = true;
    if (type === 'IEND') {
      if (!data) throw new UnreadableImage('a PNG without image data');
      return out.done();
    }
    position = end;
  }
}

function pngChunk(type: string, body: number[]): number[] {
  const named = [...ascii(type), ...body];
  return [...u32be(body.length), ...named, ...u32be(crc32(Uint8Array.from(named)))];
}

// ---------------------------------------------------------------------------------------------
// WebP

const WEBP_KEPT = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ICCP']);
const FRAME_KEPT = new Set(['VP8 ', 'VP8L', 'ALPH']);
/** The flags of VP8X that say the file holds EXIF and XMP. */
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function webp(input: Input): Uint8Array<ArrayBuffer> {
  const out = new Output(input);
  out.write(input.slice(0, 12));
  const limit = 8 + input.u32(4, true);
  if (limit > input.length) throw new UnreadableImage('the file ends too early');
  let flagsAt = -1;
  let picture = false;
  let exif = false;
  let orientation = 1;
  for (const chunk of webpChunks(input, 12, limit)) {
    if (chunk.type === 'ANMF') {
      // An animation's frame: 16 bytes of its own, then chunks, which may hold unknown ones too.
      if (chunk.end - chunk.body < 16) throw new UnreadableImage('a WebP frame without a header');
      const start = out.length;
      out.write(ascii('ANMF'), [0, 0, 0, 0], input.slice(chunk.body, chunk.body + 16));
      for (const inner of webpChunks(input, chunk.body + 16, chunk.end)) if (FRAME_KEPT.has(inner.type)) writeWebpChunk(out, input, inner);
      out.setU32LE(start + 4, out.length - start - 8);
      picture = true;
    } else if (WEBP_KEPT.has(chunk.type)) {
      if (chunk.type === 'VP8X') {
        if (flagsAt !== -1 || chunk.end - chunk.body < 10) throw new UnreadableImage('a WebP with a broken header');
        flagsAt = out.length + 8;
      }
      const isPicture = chunk.type === 'VP8 ' || chunk.type === 'VP8L';
      if (isPicture && picture) continue; // a second one is never drawn
      if (isPicture) picture = true;
      writeWebpChunk(out, input, chunk);
    } else if (chunk.type === 'EXIF' && !exif && flagsAt !== -1 && (out.byteAt(flagsAt) & VP8X_EXIF) !== 0) {
      // Only where VP8X announces it: a reader ignores the chunk otherwise, and so does this.
      exif = true;
      const body = input.is(chunk.body, EXIF_PREFIX) ? chunk.body + EXIF_PREFIX.length : chunk.body;
      orientation = orientationOf(new Input(input.slice(Math.min(body, chunk.end), chunk.end)));
    }
  }
  if (!picture) throw new UnreadableImage('a WebP without image data');
  if (flagsAt !== -1) {
    const flags = out.byteAt(flagsAt) & ~(VP8X_EXIF | VP8X_XMP);
    if (orientation > 1) {
      const block = orientationBlock(orientation);
      out.write(ascii('EXIF'), u32le(block.length), block);
    }
    out.setByte(flagsAt, orientation > 1 ? flags | VP8X_EXIF : flags);
  }
  out.setU32LE(4, out.length - 8);
  return out.done();
}

type WebpChunk = { type: string; body: number; end: number };

/** The chunks between two offsets. Each is padded to an even size; the padding is not in `end`. */
function* webpChunks(input: Input, from: number, to: number): Generator<WebpChunk> {
  let position = from;
  while (position + 8 <= to) {
    const body = position + 8;
    const end = body + input.u32(position + 4, true);
    if (end > to) throw new UnreadableImage('a WebP chunk past the end');
    yield { type: input.ascii(position, 4), body, end };
    position = end + ((end - body) & 1);
  }
}

function writeWebpChunk(out: Output, input: Input, chunk: WebpChunk): void {
  const size = chunk.end - chunk.body;
  out.write(ascii(chunk.type), u32le(size), input.slice(chunk.body, chunk.end));
  if (size & 1) out.write([0]);
}
