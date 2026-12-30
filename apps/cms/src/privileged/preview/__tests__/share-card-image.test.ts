// The picture of a shared link as the dialog is given it (editor/server/thumbnail-maker.ts `makeShareImage`; ST-01).
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { makeShareImage } from '@/editor/server/thumbnail-maker';

const flat = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: { r: 10, g: 90, b: 200, alpha: 0.5 } } });
const sizeOf = async (src: string) => sharp(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')).metadata();

describe('makeShareImage', () => {
  it('says the picture\'s own size and draws it at most 600 px wide, as a JPEG', async () => {
    const drawn = await makeShareImage(await flat(1600, 900).png().toBuffer());
    expect(drawn).toMatchObject({ width: 1600, height: 900 });
    expect(drawn!.src).toMatch(/^data:image\/jpeg;base64,/);
    expect(await sizeOf(drawn!.src)).toMatchObject({ width: 600, height: 338 });
  });

  it('never enlarges, and turns a sideways photograph upright', async () => {
    expect(await sizeOf((await makeShareImage(await flat(200, 100).webp().toBuffer()))!.src)).toMatchObject({ width: 200, height: 100 });
    const turned = await flat(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect(await makeShareImage(turned)).toMatchObject({ width: 200, height: 400 });
  });

  it('decodes no SVG and nothing that is not a picture', async () => {
    expect(await makeShareImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"/>'))).toBeNull();
    expect(await makeShareImage(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(await makeShareImage(new Uint8Array())).toBeNull();
  });
});
