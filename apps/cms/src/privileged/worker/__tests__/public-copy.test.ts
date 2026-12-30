// @vitest-environment node
// The worker's check of an image original before the commit (S35): the copy is the same picture by sharp's
// reading, and an original the server doesn't read (editor/server/image-header.ts) has none.
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { publicImage } from '../../../lib/public-image';
import { hasPublicCopy } from '../public-copy';

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#336699' } });

describe('hasPublicCopy', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('passes a %s with metadata', async (format) => {
    await expect(hasPublicCopy(new Uint8Array(await solid(40, 30).withExif({ IFD0: { Artist: 'x' } }).toFormat(format).toBuffer()))).resolves.toBe(true);
  });

  it('fails a PNG whose copy sharp can\'t draw, a palette standing twice', async () => {
    const png = await solid(40, 30).png({ palette: true }).toBuffer();
    const named = Buffer.from('PLTE\0\0\0', 'latin1');
    const number = (n: number) => Buffer.from(Uint32Array.of(n).buffer).reverse();
    const twice = new Uint8Array(Buffer.concat([png.subarray(0, 33), number(3), named, number(crc32(named)), png.subarray(33)]));
    await expect(sharp(publicImage(twice)).raw().toBuffer()).rejects.toThrow();
    await expect(hasPublicCopy(twice)).resolves.toBe(false);
    await expect(hasPublicCopy(new Uint8Array(png))).resolves.toBe(true);
  });

  it('fails a WebP over the pixel limit, and bytes that are no image', { timeout: 30_000 }, async () => {
    await expect(hasPublicCopy(new Uint8Array(await solid(10_000, 10_001).webp({ effort: 0 }).toBuffer()))).resolves.toBe(false);
    await expect(hasPublicCopy(new Uint8Array([1, 2, 3]))).resolves.toBe(false);
  });
});
