// @vitest-environment node
// The one place an image's header is read (editor/server/image-header.ts; spec §5.6): what sharp may be
// given at all, and one WebP at a time.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real sharp, counting what it is given and how many headers are being read at once.
const given = vi.hoisted(() => ({ calls: 0, reading: 0, most: 0 }));
vi.mock('sharp', async (importOriginal) => {
  const { default: real } = await importOriginal<typeof import('sharp')>();
  const counting = (...args: Parameters<typeof real>) => {
    const image = real(...args);
    if (!(args[0] instanceof Uint8Array)) return image;
    given.calls += 1;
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
const { MAX_WEBP_PIXELS, mayBeRead, readImageHeader } = await import('../server/image-header');
const { altTextOfImage } = await import('../server/alt-metadata');
const { inspectImage } = await import('../server/image-metadata');
const { makeThumbnail } = await import('../server/thumbnail-maker');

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

beforeEach(() => void Object.assign(given, { calls: 0, reading: 0, most: 0 }));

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
    await expect(readImageHeader(bytes)).rejects.toThrow();
    expect(given.calls).toBe(0);
  });
});

describe('mayBeRead', () => {
  it.each(kinds)('takes the size from the first chunk, as sharp does (%s)', async (kind) => {
    // Wide and high in turn, so that neither side can stand in for the other.
    for (const [width, height] of [[1, 1], [257, 3], [3, 300]] as const) {
      const bytes = await bytesOf(KINDS[kind](width, height));
      expect(opensWith(bytes)).toBe(kind);
      expect(mayBeRead(bytes)).toBe(true);
      await expect(inspectImage(bytes)).resolves.toMatchObject({ ok: true, mime: 'image/webp', width, height });
    }
  });

  it('allows a WebP of exactly the limit', { timeout: 30_000 }, async () => {
    const bytes = await bytesOf(KINDS['VP8 '](10_000, 10_000));
    expect(mayBeRead(bytes)).toBe(true);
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
    for (let length = 0; length < 30; length++) expect(mayBeRead(webp.slice(0, length)), `${length} bytes`).toBe(false);
    const other = webp.slice();
    other.set([...'JUNK'].map((c) => c.charCodeAt(0)), 12);
    const gif = await bytesOf(solid(4, 4).gif());
    const tiff = await bytesOf(solid(4, 4).tiff());
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    given.calls = 0;
    for (const bytes of [other, gif, tiff, svg]) {
      expect(mayBeRead(bytes)).toBe(false);
      await expect(inspectImage(bytes)).resolves.toEqual({ ok: false, reason: 'type' });
    }
    expect(given.calls).toBe(0);
  });
});

describe('readImageHeader', () => {
  it('reads one WebP at a time, turns nobody away, and a file that fails holds up nothing', async () => {
    const webp = await bytesOf(KINDS['VP8 '](40, 30));
    const broken = webp.slice(0, 40);
    broken.fill(0xff, 20, 26);
    Object.assign(given, { calls: 0, most: 0 });
    const read = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => readImageHeader(i === 3 ? broken : webp)));
    expect(read.map((r) => r.status)).toEqual(Array.from({ length: 30 }, (_, i) => (i === 3 ? 'rejected' : 'fulfilled')));
    expect(given).toMatchObject({ calls: 30, most: 1 });
  });
});
