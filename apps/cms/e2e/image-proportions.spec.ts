// An image the focal point is chosen on keeps its own proportions, is wholly visible and saves the
// point that was clicked, whatever its shape: in the library's panel (1440 px) and sheet (375 px), on
// the file's own page and in an image field. As editor_labak against the local CMS and stack.
import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { apiRows, editorHeadersOf, type EditorHeaders } from './support/editor-api';
import { SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const SAVED = { timeout: 15_000 };
const UPLOAD_PREFIX = `${SUPABASE_URL}/storage/v1/object/media-private/`;

const SHAPES = [
  { name: 'portrait', width: 681, height: 920 },
  { name: 'square', width: 900, height: 900 },
  { name: 'landscape', width: 1600, height: 900 },
  { name: 'panorama', width: 2400, height: 400 },
  { name: 'tall', width: 300, height: 1500 },
  { name: 'small', width: 64, height: 48 },
] as const;
type Shape = (typeof SHAPES)[number];

const picture = async ({ name, width, height }: Shape, token: string) => ({
  name: `${name}-${token}.png`,
  mimeType: 'image/png',
  // A colour of the run's own: the library asks before it takes a file it already has.
  buffer: await sharp({ create: { width, height, channels: 3, background: `#${token}` } })
    .png()
    .toBuffer(),
});

/** Waits until the image is loaded and nothing around it moves: the sheet slides in. */
async function settled(page: Page, id: string) {
  const img = page.getByTestId(`${id}-preview`);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), SAVED).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), SAVED).toBe(0);
  return img;
}

/** The image has its file's proportions, fills its button and lies wholly inside `within`. */
async function expectWhole(page: Page, id: string, shape: Shape, within: Locator) {
  const img = await settled(page, id);
  const image = (await img.boundingBox())!;
  const button = (await page.locator(`#${id}-focal`).boundingBox())!;
  const frame = (await within.boundingBox())!;
  // The thumbnail's whole pixels and the screen's leave a pixel either way.
  expect(Math.abs(image.width - (image.height * shape.width) / shape.height), `${shape.name}: ${image.width} × ${image.height}`).toBeLessThan(1 + shape.width / shape.height);
  expect(image.width).toBeGreaterThan(20);
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(button[side], `${shape.name}: the button's ${side}`).toBeCloseTo(image[side], 0);
  expect(image.x).toBeGreaterThanOrEqual(frame.x - 0.5);
  expect(image.x + image.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
}

const focalOf = async (editor: EditorHeaders, id: string) => (await apiRows<{ focal_x: number | null; focal_y: number | null }>(editor, `asset_list?select=focal_x,focal_y&id=eq.${id}`))[0];

/** Clicks the image at a fraction of its box; that point is saved, and the marker stands on it. */
async function expectPoint(page: Page, id: string, editor: EditorHeaders, assetId: string, x: number, y: number) {
  const img = await settled(page, id);
  await img.scrollIntoViewIfNeeded();
  const box = (await img.boundingBox())!;
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  // A click lands on a whole pixel, which on a narrow image is more than a hundredth.
  const off = (size: number) => 0.006 + 1 / size;
  await expect
    .poll(async () => {
      const saved = await focalOf(editor, assetId);
      return saved?.focal_x != null && saved.focal_y != null && Math.abs(saved.focal_x - x) <= off(box.width) && Math.abs(saved.focal_y - y) <= off(box.height);
    }, SAVED)
    .toBe(true);
  // The database has the point before the page has the answer, so the marker may still be on its way.
  await expect(async () => {
    const marker = (await page.getByTestId(`${id}-focal-marker`).boundingBox())!;
    expect(Math.abs(marker.x + marker.width / 2 - (box.x + box.width * x))).toBeLessThanOrEqual(2);
    expect(Math.abs(marker.y + marker.height / 2 - (box.y + box.height * y))).toBeLessThanOrEqual(2);
  }).toPass(SAVED);
}

test('images of every shape keep their proportions, and the point clicked is the point saved', async ({ page }) => {
  test.setTimeout(180_000);
  const token = randomBytes(3).toString('hex');
  const ids = new Map<string, string>();
  let editor: EditorHeaders | undefined;

  for (const shape of SHAPES) {
    await test.step(`${shape.name} in an image field`, async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await createNews(page);
      const uploadRequest = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(UPLOAD_PREFIX));
      await page.locator('#field-image').setInputFiles(await picture(shape, token));
      const request = await uploadRequest;
      editor ??= await editorHeadersOf(request);
      const id = decodeURIComponent(request.url().slice(UPLOAD_PREFIX.length)).split('/')[1]!;
      ids.set(shape.name, id);
      await expect(page.getByTestId('field-image-preview')).toBeVisible(SAVED);
      await expectWhole(page, 'field-image', shape, page.locator('.imgf'));
      await expectPoint(page, 'field-image', editor, id, 0.25, 0.75);
    });
  }

  for (const shape of SHAPES) {
    const id = ids.get(shape.name)!;
    await test.step(`${shape.name} in the library's panel, in the sheet and on its own page`, async () => {
      const preview = page.locator('.lib-preview');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/t/labak/assets?q=${token}&file=${id}`);
      await expectWhole(page, 'asset', shape, preview);
      await expectPoint(page, 'asset', editor!, id, 0.7, 0.2);

      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/t/labak/assets?q=${token}&file=${id}`);
      await expect(page.getByTestId('asset-sheet')).toBeVisible();
      await expectWhole(page, 'asset', shape, preview);
      await expectPoint(page, 'asset', editor!, id, 0.3, 0.6);

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/t/labak/assets/${id}`);
      await expectWhole(page, 'asset', shape, preview);
      await expectPoint(page, 'asset', editor!, id, 0.5, 0.9);
    });
  }
});
