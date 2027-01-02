// SVG files (decision 122.7), as editor_demo against the local CMS and stack: one is uploaded at a partner's logo, the
// one field of demo's that takes them, is found in the library and in that field's picker and in no other's, and is
// published as a copy of its own; one saved with a style sheet is refused with what to change, and is gone from Storage.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createEntry } from './support/editor';
import { untilHydrated } from './support/entry-bar';
import { SUPABASE_URL } from './support/local';
import { mark, styledMark, svgFile } from './support/marks';
import { rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const DEMO = { slug: 'demo', id: '00000000-0000-4000-8000-00000000a002' };
const SAVED = { timeout: 15_000 };
const picker = (page: Page) => page.getByTestId('library-picker');
const logo = (page: Page) => page.locator('[data-field="logo"]');
const notice = (page: Page) => page.getByTestId('field-logo-notice');
/** What the picture is drawn from: the checked original, whole, at an address that says it is to be saved. */
const ADDRESS = /\/object\/sign\/media-private\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[a-z0-9-]+\.svg\?.*download=/;
const drawn = (page: Page, testId: string) => page.getByTestId(testId).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

async function search(page: Page, q: string) {
  const box = picker(page).getByRole('searchbox', { name: t.library.search });
  await box.fill(q);
  await box.press('Enter');
}

test('a field that takes them: uploaded, shown whole, chosen again, and published', async ({ page }) => {
  test.slow();
  const token = randomBytes(3).toString('hex');
  await createEntry(page, DEMO, 'partner');
  await page.getByLabel('Name').fill(`Ljósasmiðjan ${token}`);

  await test.step('uploaded at the field, it is shown by itself, with no focal point', async () => {
    await page.locator('#field-logo').setInputFiles(svgFile(`Merkið ${token}.svg`, mark('#ffffff', token)));
    await expect(page.getByTestId('field-logo-preview')).toHaveAttribute('src', ADDRESS, SAVED);
    await expect.poll(() => drawn(page, 'field-logo-preview'), SAVED).toBe(true);
    await expect(logo(page).getByRole('button', { name: t.editor.image.focalLabel })).toHaveCount(0);
    await page.locator('#field-logo-alt').fill('Merki Ljósasmiðjunnar');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  });

  await test.step('removed, and chosen again in the field’s picker', async () => {
    await logo(page).getByRole('button', { name: t.editor.image.remove }).click();
    await logo(page).getByRole('button', { name: t.editor.image.fromLibrary }).click();
    await search(page, token);
    const option = picker(page).getByRole('option', { name: new RegExp(token) });
    await expect(option.locator('img')).toHaveAttribute('src', ADDRESS, SAVED);
    await option.click();
    await page.getByTestId('picker-confirm').click();
    await expect(page.getByTestId('field-logo-preview')).toHaveAttribute('src', ADDRESS, SAVED);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  });

  await test.step('published: the public file is the drawing and nothing else', async () => {
    const id = page.getByTestId('field-logo-preview');
    const assetId = new URL((await id.getAttribute('src'))!).pathname.split('/').at(-2)!;
    await page.getByRole('button', { name: t.publish.publish, exact: true }).first().click();
    const address = `${SUPABASE_URL}/storage/v1/object/public/media-public/demo/${assetId}/merkid-${token}.svg`;
    let copy = '';
    await expect(async () => {
      const answer = await fetch(address);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('content-type')).toBe('image/svg+xml');
      copy = await answer.text();
    }).toPass({ timeout: 60_000 });
    expect(copy).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 166 60"><path /);
    expect(copy).not.toContain(token);
  });

  await test.step('in the library: a card among the images, and a panel without a focal point', async () => {
    await page.goto(`/t/demo/assets?q=${token}`);
    const card = page.getByTestId('library-grid').getByRole('link', { name: new RegExp(token) });
    await expect(card.locator('img')).toHaveAttribute('src', ADDRESS);
    await card.click();
    const panel = page.getByTestId('asset-panel').filter({ visible: true });
    await expect(panel.getByTestId('asset-type')).toHaveText('SVG');
    await expect(panel.getByTestId('asset-dimensions')).toContainText('166');
    // Its box as well as the picture: a box that gives up its height hides a picture that counts as visible.
    expect((await panel.locator('.svg-preview').boundingBox())!.height).toBeGreaterThan(150);
    await expect(panel.getByRole('button', { name: t.editor.image.focalLabel })).toHaveCount(0);
  });

  await test.step('in its place only another SVG may come', async () => {
    await page.getByRole('button', { name: t.library.replace.title, exact: true }).filter({ visible: true }).click();
    await expect(picker(page).getByRole('option').or(picker(page).getByText(t.picker.empty)).first()).toBeVisible(SAVED);
    await picker(page).locator('input[type=file]').setInputFiles({ name: 'mynd.jpg', mimeType: 'image/jpeg', buffer: rugbraud() });
    await expect(picker(page).getByText(t.upload.typeSvgOnly)).toBeVisible();
  });
});

test('one saved with a style sheet is refused with what to change, and doesn’t stay in Storage', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  await createEntry(page, DEMO, 'partner');
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/object/media-private/'));
  await page.locator('#field-logo').setInputFiles(svgFile(`Merki ${token}.svg`, styledMark(token)));
  await expect(notice(page)).toHaveText(t.upload.svg['svg-style'], SAVED);
  const request = await sent;
  // With the session that uploaded it: Storage has nothing there any more.
  const { authorization, apikey } = await request.allHeaders();
  const answer = await fetch(request.url().replace('/object/media-private/', '/object/authenticated/media-private/'), { headers: { authorization: authorization!, apikey: apikey! } });
  expect(answer.ok).toBe(false);

  await test.step('the library says the same', async () => {
    await page.goto('/t/demo/assets');
    await untilHydrated(page, t.library.upload);
    await page.locator('input[type=file]').first().setInputFiles(svgFile(`Merki ${token}.svg`, styledMark(token)));
    await expect(page.getByTestId('upload-queue').getByText(t.upload.svg['svg-style'])).toBeVisible(SAVED);
  });
});

test('a field that takes none neither offers nor uploads one', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  // In the library first, by the door that takes it.
  await page.goto('/t/demo/assets');
  await untilHydrated(page, t.library.upload);
  await page.locator('input[type=file]').first().setInputFiles(svgFile(`Merki ${token}.svg`, mark('#171717', token)));
  await expect(page.getByTestId('upload-summary')).toHaveText(t.upload.resultOne.replace('{n}', '1'), SAVED);

  await createEntry(page, DEMO, 'event');
  await page.getByRole('button', { name: t.editor.gallery.add }).click();
  await expect(picker(page)).toBeVisible();
  await search(page, token);
  await expect(picker(page).getByText(t.library.none)).toBeVisible(SAVED);
  await expect(picker(page).locator('input[type=file]')).not.toHaveAttribute('accept', /svg/);
  await picker(page).locator('input[type=file]').setInputFiles(svgFile(`Annað ${token}.svg`, mark('#171717', token)));
  await expect(picker(page).getByText(t.editor.image.type)).toBeVisible();
});
