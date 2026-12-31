// @vitest-environment node
// What sharp is given of an uploaded image, for its header and for its decoding, and the turn in which a
// header is read (editor/server/image-header.ts; spec §5.6).
import { crc32, deflateSync } from 'node:zlib';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real sharp, counting what it is given and how many headers are being read at once.
const given = vi.hoisted(() => ({ calls: 0, reading: 0, most: 0, bytes: [] as Uint8Array[] }));
vi.mock('sharp', async (importOriginal) => {
  const { default: real } = await importOriginal<typeof import('sharp')>();
  const counting = (...args: Parameters<typeof real>) => {
    const image = real(...args);
    if (!(args[0] instanceof Uint8Array)) return image;
    given.calls += 1;
    given.bytes.push(args[0]);
    const metadata = image.metadata.bind(image);
    image.metadata = (async () => {
      given.most = Math.max(given.most, (given.reading += 1));
      try {
        return await metadata();
      } finally {
        given.reading -= 1;
      }
    }) as typeof image.metadata;
    return image;
  };
  return { default: Object.assign(counting, real) };
});

const { default: sharp } = await import('sharp');
const { MAX_IMAGE_PARTS, MAX_WEBP_PIXELS, readable, readImageHeader } = await import('../server/image-header');
const { altTextOfImage } = await import('../server/alt-metadata');
const { inspectImage } = await import('../server/image-metadata');
const { makeShareImage, makeThumbnail } = await import('../server/thumbnail-maker');

const solid = (width: number, height: number, channels: 3 | 4 = 3) => sharp({ create: { width, height, channels, background: { r: 200, g: 120, b: 40, alpha: 0.5 } } });
const bytesOf = async (image: ReturnType<typeof solid>) => new Uint8Array(await image.toBuffer());

/** The three ways a WebP opens: lossy, lossless, and extended (here for its metadata). */
const KINDS = {
  'VP8 ': (width: number, height: number) => solid(width, height).webp({ effort: 0 }),
  VP8L: (width: number, height: number) => solid(width, height).webp({ lossless: true, effort: 0 }),
  VP8X: (width: number, height: number) => solid(width, height).withExif({ IFD0: { Copyright: 'x' } }).webp({ effort: 0 }),
};
const kinds = Object.keys(KINDS) as (keyof typeof KINDS)[];
const opensWith = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(12, 16));

beforeEach(() => void Object.assign(given, { calls: 0, reading: 0, most: 0, bytes: [] }));

describe('a WebP over the pixel limit', () => {
  const over = {} as Record<keyof typeof KINDS, Uint8Array>;
  // One row more than 10,000 × 10,000.
  beforeAll(async () => {
    for (const kind of kinds) over[kind] = await bytesOf(KINDS[kind](10_000, 10_001));
  }, 60_000);

  it.each(kinds)('is refused as a file the editor cannot use, and never given to sharp (%s)', async (kind) => {
    const bytes = over[kind];
    expect(opensWith(bytes)).toBe(kind);
    expect(10_000 * 10_001).toBeGreaterThan(MAX_WEBP_PIXELS);
    await expect(inspectImage(bytes)).resolves.toEqual({ ok: false, reason: 'type' });
    await expect(altTextOfImage(bytes)).resolves.toBeNull();
    await expect(makeThumbnail(bytes)).resolves.toBeNull();
    await expect(makeShareImage(bytes)).resolves.toBeNull();
    await expect(readImageHeader(bytes)).rejects.toThrow();
    expect(given.calls).toBe(0);
  });
});

describe('readable', () => {
  it.each(kinds)('takes the size from the first chunk, as sharp does (%s)', async (kind) => {
    // Wide and high in turn, so that neither side can stand in for the other.
    for (const [width, height] of [[1, 1], [257, 3], [3, 300]] as const) {
      const bytes = await bytesOf(KINDS[kind](width, height));
      expect(opensWith(bytes)).toBe(kind);
      expect(readable(bytes)).toBe(bytes);
      await expect(inspectImage(bytes)).resolves.toMatchObject({ ok: true, mime: 'image/webp', width, height });
    }
  });

  it('allows a WebP of exactly the limit', { timeout: 30_000 }, async () => {
    const bytes = await bytesOf(KINDS['VP8 '](10_000, 10_000));
    expect(readable(bytes)).toBe(bytes);
    await expect(inspectImage(bytes)).resolves.toMatchObject({ ok: true, width: 10_000, height: 10_000 });
  });

  it('reads a view into a larger buffer from its own start', async () => {
    const bytes = await bytesOf(KINDS.VP8L(40, 30));
    const held = new Uint8Array(bytes.byteLength + 7);
    held.set(bytes, 7);
    await expect(inspectImage(held.subarray(7))).resolves.toMatchObject({ ok: true, width: 40, height: 30 });
  });

  it('refuses a WebP that ends in its header or opens with another chunk, and every other format', async () => {
    const webp = await bytesOf(KINDS['VP8 '](40, 30));
    for (let length = 0; length < 30; length++) expect(readable(webp.slice(0, length)), `${length} bytes`).toBeNull();
    const other = webp.slice();
    other.set([...'JUNK'].map((c) => c.charCodeAt(0)), 12);
    const gif = await bytesOf(solid(4, 4).gif());
    const tiff = await bytesOf(solid(4, 4).tiff());
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    given.calls = 0;
    for (const bytes of [other, gif, tiff, svg]) {
      expect(readable(bytes)).toBeNull();
      await expect(inspectImage(bytes)).resolves.toEqual({ ok: false, reason: 'type' });
    }
    expect(given.calls).toBe(0);
  });
});

const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const joined = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const u32 = (n: number, littleEndian = false) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, n, littleEndian);
  return bytes;
};
const repeated = (part: Uint8Array, times: number) => joined(...Array.from({ length: times }, () => part));

/** The header is read of `readable`'s bytes, and every maker of a small picture decodes those and no others. */
async function expectDecodedFrom(bytes: Uint8Array, readableBytes: Uint8Array) {
  for (const [read, times] of [[readImageHeader, 1], [makeThumbnail, 2], [makeShareImage, 2]] as const) {
    given.bytes = [];
    await expect(read(bytes)).resolves.not.toBeNull();
    expect(given.bytes).toHaveLength(times);
    for (const each of given.bytes) expect(Buffer.from(readableBytes).equals(each)).toBe(true);
  }
}

describe('an image in more parts than any picture has', () => {
  const COMMENT = Uint8Array.of(0xff, 0xfe, 0, 2);
  const jpegWith = async (parts: number, at: 'start' | 'end') => {
    const jpeg = await bytesOf(solid(40, 30).jpeg());
    const position = at === 'start' ? 2 : jpeg.byteLength - 2;
    return joined(jpeg.subarray(0, position), repeated(COMMENT, parts), jpeg.subarray(position));
  };
  const chunk = (type: string, body: Uint8Array) => joined(latin(type), u32(body.byteLength, true), body, new Uint8Array(body.byteLength % 2));
  /** An animation of this many frames, each in the file by itself or all of them inside the first. */
  const animation = async (frames: number, nested = false) => {
    const two = await sharp([await bytesOf(solid(40, 30).png()), await bytesOf(solid(40, 30, 4).png())], { join: { animated: true } }).webp({ effort: 0 }).toBuffer();
    const first = two.indexOf('ANMF');
    const frame = new Uint8Array(two.subarray(first, first + 8 + two.readUInt32LE(first + 4)));
    const all = nested ? chunk('ANMF', joined(frame.subarray(8), repeated(frame, frames - 1))) : repeated(frame, frames);
    const webp = joined(new Uint8Array(two.subarray(0, first)), all);
    webp.set(u32(webp.byteLength - 8, true), 4);
    return webp;
  };

  it.each([
    ['a JPEG, before its picture', () => jpegWith(MAX_IMAGE_PARTS, 'start')],
    ['a JPEG, after its picture', () => jpegWith(MAX_IMAGE_PARTS, 'end')],
    ['a WebP', () => animation(MAX_IMAGE_PARTS + 1)],
    ['a WebP, one frame inside another', () => animation(MAX_IMAGE_PARTS + 1, true)],
  ])('is refused, and never given to sharp: %s', async (_name, make) => {
    const bytes = await make();
    given.calls = 0;
    expect(readable(bytes)).toBeNull();
    await expect(inspectImage(bytes)).resolves.toEqual({ ok: false, reason: 'type' });
    await expect(makeThumbnail(bytes)).resolves.toBeNull();
    await expect(makeShareImage(bytes)).resolves.toBeNull();
    expect(given.calls).toBe(0);
  });

  it('is read with ten times the segments of a full 20 MB file, or an animation of minutes', async () => {
    for (const bytes of [await jpegWith(3_200, 'start'), await jpegWith(3_200, 'end'), await animation(3_200), await bytesOf(solid(40, 30).jpeg({ progressive: true }))]) {
      expect(readable(bytes)).toBe(bytes);
      await expect(inspectImage(bytes)).resolves.toMatchObject({ ok: true, width: 40, height: 30 });
      await expectDecodedFrom(bytes, bytes);
    }
    await expect(readImageHeader(await animation(3_200))).resolves.toMatchObject({ pages: 3_200 });
  });

  it('is read whatever follows a WebP', async () => {
    const padded = joined(await bytesOf(KINDS['VP8 '](40, 30)), new Uint8Array(100_000));
    expect(readable(padded)).toBe(padded);
    await expect(inspectImage(padded)).resolves.toMatchObject({ ok: true, width: 40, height: 30 });
  });

  it('counts no part in the data of the picture itself', async () => {
    // Noise at full quality: thousands of stuffed bytes, and a restart after every block.
    const noise = Uint8Array.from({ length: 600 * 600 * 3 }, (_, i) => (i * 7919 + (i >> 5) * 104729) % 256);
    const jpeg = new Uint8Array(await sharp(noise, { raw: { width: 600, height: 600, channels: 3 } }).jpeg({ quality: 100 }).toBuffer());
    expect(jpeg.filter((byte, i) => byte === 0 && jpeg[i - 1] === 0xff).length).toBeGreaterThan(1_000);
    const stuffed = joined(jpeg.subarray(0, -2), repeated(Uint8Array.of(0xff, 0, 0xff, 0xd0), MAX_IMAGE_PARTS), jpeg.subarray(-2));
    for (const bytes of [jpeg, stuffed]) expect(readable(bytes)).toBe(bytes);
  });
});

describe('a JPEG', () => {
  it('is given to sharp to the end of its picture, and is the same picture', async () => {
    const jpeg = await bytesOf(solid(40, 30).withMetadata({ orientation: 6 }).jpeg());
    const second = await bytesOf(solid(80, 80).jpeg());
    const both = joined(jpeg, repeated(Uint8Array.of(0xff, 0xe1, 0, 2), MAX_IMAGE_PARTS + 1), second);
    expect(readable(both)).toEqual(jpeg);
    await expect(inspectImage(both)).resolves.toMatchObject({ ok: true, bytes: both.byteLength, width: 30, height: 40 });
    await expectDecodedFrom(both, jpeg);
  });

  it('that is cut off is judged by sharp, as before', async () => {
    const cut = (await bytesOf(solid(400, 300).jpeg())).slice(0, 1_000);
    expect(readable(cut)).toBe(cut);
    await expect(inspectImage(cut)).resolves.toMatchObject({ ok: true, width: 400, height: 300 });
  });
});

describe('a PNG', () => {
  const chunk = (type: string, body: Uint8Array) => {
    const named = joined(latin(type), body);
    return joined(u32(body.byteLength), named, u32(crc32(named)));
  };
  const types = (png: Uint8Array) => {
    const found: string[] = [];
    for (let at = 8; at < png.byteLength; at += 12 + new DataView(png.buffer, png.byteOffset).getUint32(at)) found.push(String.fromCharCode(...png.subarray(at + 4, at + 8)));
    return found;
  };
  /** The PNG with chunks after its first one, IHDR. */
  const withChunks = (png: Uint8Array, ...chunks: Uint8Array[]) => joined(png.subarray(0, 33), ...chunks, png.subarray(33));
  const text = deflateSync(Buffer.alloc(1_000, 'a'));
  const zTXt = chunk('zTXt', joined(latin('Comment\0\0'), text));
  const iTXt = chunk('iTXt', joined(latin('Comment\0\u0001\0\0\0'), text));

  it('is given to sharp without its texts and unknown chunks, wherever they stand, and is the same picture', async () => {
    const plain = await bytesOf(solid(40, 30, 4).withIccProfile('p3').png());
    const end = plain.byteLength - 12;
    const wordy = joined(withChunks(plain, zTXt, iTXt, chunk('tEXt', latin('Comment\0a')), chunk('prVt', text)).subarray(0, -12), zTXt, iTXt, plain.subarray(end));
    expect(types(wordy)).toEqual(expect.arrayContaining(['zTXt', 'iTXt', 'tEXt', 'prVt']));
    expect(readable(wordy)).toEqual(plain);
    expect(types(plain)).toContain('iCCP');
    await expect(inspectImage(wordy)).resolves.toMatchObject({ ok: true, bytes: wordy.byteLength, width: 40, height: 30 });
    await expectDecodedFrom(wordy, plain);
  });

  it('has one of each optional chunk, whatever is repeated or follows its end', async () => {
    const plain = await bytesOf(solid(40, 30).png());
    const end = types(plain).indexOf('IEND');
    expect(types(plain).slice(0, end)).toEqual(expect.arrayContaining(['pHYs', 'IDAT']));
    const extra = [chunk('pHYs', new Uint8Array(9)), chunk('gAMA', u32(45_455)), chunk('gAMA', u32(1))];
    const many = types(readable(joined(withChunks(plain, ...extra, ...extra), chunk('cHRM', new Uint8Array(32)), chunk('IDAT', new Uint8Array(0))))!);
    for (const type of ['IHDR', 'pHYs', 'gAMA', 'IEND']) expect(many.filter((t) => t === type), type).toHaveLength(1);
    expect(many.at(-1)).toBe('IEND');
    // The data itself may be in any number of chunks.
    const split = joined(plain.subarray(0, -12), repeated(chunk('IDAT', new Uint8Array(0)), 20_000), plain.subarray(-12));
    expect(readable(split)).toBe(split);
  });

  it('is refused with an unknown or a repeated chunk among those it can\'t be drawn without', async () => {
    const palette = await bytesOf(solid(40, 30).png({ palette: true }));
    expect(types(palette)).toContain('PLTE');
    expect(readable(palette)).toBe(palette);
    for (const wrong of [withChunks(palette, chunk('PLTE', new Uint8Array(3))), withChunks(palette, palette.subarray(8, 33)), withChunks(palette, chunk('PRVT', new Uint8Array(3)))]) {
      expect(readable(wrong)).toBeNull();
      await expect(inspectImage(wrong)).resolves.toEqual({ ok: false, reason: 'type' });
      await expect(makeThumbnail(wrong)).resolves.toBeNull();
    }
  });

  it('keeps its orientation, and the first XMP, profile and EXIF it has', async () => {
    const turned = await bytesOf(solid(40, 30).withMetadata({ orientation: 6 }).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>').png());
    // sharp writes the XMP as a zTXt; most programs as an iTXt.
    expect(types(turned)).toEqual(expect.arrayContaining(['eXIf', 'zTXt', 'iCCP']));
    expect(readable(turned)).toBe(turned);
    await expect(inspectImage(turned)).resolves.toMatchObject({ ok: true, width: 30, height: 40 });
    const xmpFirst = withChunks(await bytesOf(solid(40, 30).png()), chunk('iTXt', latin('XML:com.adobe.xmp\0\0\0\0\0<x/>')));
    expect(readable(xmpFirst)).toBe(xmpFirst);
    const idat = types(turned).indexOf('IDAT');
    let at = 8;
    for (let i = 0; i < idat; i++) at += 12 + new DataView(turned.buffer, turned.byteOffset).getUint32(at);
    // Everything before the image data again, but for IHDR.
    const doubled = joined(turned.subarray(0, at), turned.subarray(33, at), chunk('iTXt', latin('XML:com.adobe.xmp\0\0\0\0\0<x/>')), turned.subarray(at));
    const once = types(readable(doubled)!);
    expect(once).not.toContain('iTXt');
    for (const type of ['eXIf', 'zTXt', 'iCCP']) expect(once.filter((t) => t === type), type).toHaveLength(1);
  });

  it('that is cut off is judged by sharp, as before', async () => {
    const png = await bytesOf(solid(400, 300).png());
    const cut = png.slice(0, png.byteLength - 20);
    expect(readable(cut)).toBe(cut);
    await expect(inspectImage(cut)).resolves.toMatchObject({ ok: true, width: 400, height: 300 });
    await expect(inspectImage(png.slice(0, 20))).resolves.toEqual({ ok: false, reason: 'type' });
  });
});

describe('readImageHeader', () => {
  it('reads one file at a time, turns nobody away, and a file that fails holds up nothing', async () => {
    const webp = await bytesOf(KINDS['VP8 '](40, 30));
    const jpeg = await bytesOf(solid(40, 30).jpeg());
    const broken = webp.slice(0, 40);
    broken.fill(0xff, 20, 26);
    Object.assign(given, { calls: 0, most: 0 });
    const read = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => readImageHeader(i === 3 ? broken : i % 2 === 0 ? jpeg : webp)));
    expect(read.map((r) => r.status)).toEqual(Array.from({ length: 30 }, (_, i) => (i === 3 ? 'rejected' : 'fulfilled')));
    expect(given).toMatchObject({ calls: 30, most: 1 });
  });
});
