// The editorial workspace (Einar, 2026-12-16), against the local CMS and stack: single pages edited side
// by side in tabs, each an entry of its own, and the lists with a view: a gallery, cards and lines. It
// uses the module that has a workspace, in a tenant of its own (console-admin's arrange-workspace) with
// no site, so a publish ends at „Enginn vefur tengdur“; what is said once a site has confirmed one is in
// workspace-tabs.test.tsx. One test, since each part builds on the content of the one before it.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeWorkspace } from './support/console-admin';
import { apiRows, editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { SUPABASE_URL } from './support/local';
import { PERSONA_PASSWORD } from './support/personas';
import { submitSignIn } from './support/sign-in';
import { expect, test } from './support/test';

const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const SAVED = { timeout: 15_000 };
const DECIDED = { timeout: 60_000 };
const UPLOADED = { timeout: 60_000 };
const run = randomBytes(3).toString('hex');

const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
const state = (page: Page) => page.getByTestId('publish-state');
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Uppsetning' });
const tab = (page: Page, name: string) => tabs(page).getByRole('link', { name: new RegExp(`^${name}`) });
const list = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const items = (group: Locator) => group.locator('[data-item-key]');
const keysOf = (group: Locator) => items(group).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.itemKey));

type Row = { id: string; type: string; status: string; draft_version?: number };
type Data = { data: Record<string, { _key: string; value: unknown }[]> };

async function go(page: Page, name: string, path: string) {
  await tab(page, name).click();
  await page.waitForURL(`**/t/dld/${path}`);
  await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
}

/** A drag with the mouse from the middle of one element to a place in another, in steps as a hand makes them. */
async function drag(page: Page, from: Locator, to: Locator, at: number) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 4, { steps: 3 });
  const b = (await to.boundingBox())!;
  await page.mouse.move(b.x + b.width * at, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

test('three pages in tabs: visual lists, safe changes of tab, and publishing one page at a time', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { email } = await arrangeWorkspace();
  await submitSignIn(page, email, PERSONA_PASSWORD);
  await page.waitForURL('**/t/dld');

  const titles = [`Torg ${run}`, `Garður ${run}`, `Uppkast ${run}`];
  let editor!: EditorHeaders;
  const rowOf = async (type: string) => (await apiRows<Row>(editor, `entry_list?select=id,type,status&type=eq.${type}&archived_at=is.null`))[0]!;
  const draftOf = async (type: string) => (await entryDetail<Data>(editor, (await rowOf(type)).id)).data;

  await test.step('three projects with a picture each, two of them published', async () => {
    const upload = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(`${SUPABASE_URL}/storage/`));
    for (const [i, title] of titles.entries()) {
      await page.goto('/t/dld/project');
      await page.getByRole('link', { name: 'Nýtt verk' }).click();
      await page.waitForURL(/\/_new\?n=/);
      await page.getByLabel('Titill', { exact: true }).fill(title);
      await page.waitForURL(/\/t\/dld\/project\/[0-9a-f-]{36}$/);
      await page.getByRole('button', { name: t.editor.gallery.add }).click();
      const picker = page.getByTestId('library-picker');
      await picker.locator('input[type="file"]').setInputFiles({ name: `verk-${run}-${i}.jpg`, mimeType: 'image/jpeg', buffer: JPEG });
      await expect(picker.getByTestId('picker-count')).toHaveText(t.picker.selectedOne.replace('{n}', '1'), UPLOADED);
      await picker.getByRole('button', { name: t.picker.confirmOne }).click();
      await saved(page);
      if (i === 2) continue;
      await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
      await expect(state(page)).toHaveText(t.publish.noSite, DECIDED);
    }
    editor = await editorHeadersOf(await upload);
  });

  await test.step('the sidebar has one way in, which opens the first tab and stays marked on them all', async () => {
    const side = page.locator('aside.side');
    await side.getByRole('link', { name: 'Uppsetning' }).click();
    await expect(tab(page, 'Forsíða')).toHaveAttribute('aria-current', 'page', SAVED);
    await expect(side.getByRole('link', { name: 'Uppsetning' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: 'Birta forsíðu' })).toBeVisible();
  });

  const gallery = list(page, 'Myndir efst á forsíðu');
  const featured = list(page, 'Verk á forsíðu');
  const slogans = list(page, 'Slagorð á forsíðu');

  await test.step('the gallery: images from the library, in order by dragging and by keys', async () => {
    await gallery.getByRole('button', { name: t.editor.gallery.add }).click();
    const picker = page.getByTestId('library-picker');
    for (const i of [2, 1, 0]) await picker.getByRole('option').nth(i).click();
    await picker.getByRole('button', { name: t.picker.confirmMany.replace('{n}', '3') }).click();
    await expect(items(gallery)).toHaveCount(3);
    const [a, b, c] = await keysOf(gallery);
    await drag(page, items(gallery).nth(0), items(gallery).nth(2), 0.9);
    await expect.poll(() => keysOf(gallery)).toEqual([b, c, a]);
    const handle = gallery.locator(`[data-item-key="${a}"] [data-handle]`);
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => keysOf(gallery)).toEqual([b, a, c]);
    await expect(handle).toBeFocused();
    // Escape in the middle of a drag leaves the order as it was.
    const box = (await items(gallery).nth(0).boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 500, box.y + 60, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => keysOf(gallery)).toEqual([b, a, c]);
    await saved(page);
    expect((await draftOf('home')).slides!.map((item) => item._key)).toEqual([b, a, c]);
  });

  await test.step('an image’s panel: its crops follow the focal point, its alt text is this use’s, and Escape closes one dialog at a time', async () => {
    await gallery.getByRole('button', { name: /^Mynd 1/ }).first().click();
    const panel = page.getByTestId('image-panel');
    await panel.locator('.focal-image img').waitFor();
    const image = (await panel.locator('.focal-image').boundingBox())!;
    await page.mouse.click(image.x + image.width * 0.25, image.y + image.height * 0.5);
    await expect(panel.getByTestId(/-line$/)).toContainText(t.editor.saved);
    const [, x, y] = /(\d+) % frá vinstri, (\d+) % ofan frá/.exec((await panel.getByTestId(/-focal-value$/).textContent())!)!;
    expect(Number(x)).toBeLessThan(30);
    // Both crops, and the gallery behind them, show the file around the point just saved.
    for (const picture of [...(await panel.locator('.crops img').all()), items(gallery).first().locator('img')]) await expect(picture).toHaveCSS('object-position', `${x}% ${y}%`);
    // The (i) says the same, and Escape closes it alone, not the panel it stands in.
    await panel.getByRole('button', { name: t.editor.image.focalAbout }).click();
    await expect(panel.getByRole('tooltip').filter({ hasText: t.editor.image.focalHelp })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel.getByRole('tooltip').filter({ hasText: t.editor.image.focalHelp })).toBeHidden();
    await expect(panel).toBeVisible();
    await panel.getByLabel(t.editor.alt.label).fill('Brauð á borði');
    await panel.getByRole('button', { name: t.editor.image.fromLibrary }).click();
    await page.getByTestId('library-picker').getByRole('option').first().waitFor();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('library-picker')).toHaveCount(0);
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: t.editor.gallery.next }).click();
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Mynd 2');
    await expect(panel.getByLabel(t.editor.alt.label)).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(gallery.getByRole('button', { name: /^Mynd 2/ }).first()).toBeFocused();
    await expect(gallery.getByRole('button', { name: 'Mynd 1: Brauð á borði' })).toBeVisible();
  });

  await test.step('projects: several chosen at once, one replaced with the keyboard, none twice', async () => {
    await featured.getByRole('button', { name: 'Verk á forsíðu: Velja verk' }).click();
    const picker = page.getByTestId('entry-picker');
    await picker.getByRole('searchbox').fill(run);
    await expect(picker.locator('[role="option"]')).toHaveCount(3);
    await picker.locator('[role="option"]', { hasText: titles[0] }).click();
    await picker.locator('[role="option"]', { hasText: titles[1] }).click();
    await picker.getByRole('button', { name: 'Velja verk' }).click();
    await expect(items(featured)).toHaveCount(2);
    await featured.getByRole('button', { name: new RegExp(`^Verk 2: ${titles[1]}`) }).first().click();
    await picker.getByRole('searchbox').fill(run);
    await expect(picker.locator('[role="option"][aria-disabled="true"]')).toHaveCount(2);
    await picker.locator('[role="option"]', { hasText: titles[2] }).focus();
    await page.keyboard.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(items(featured).nth(1)).toContainText(titles[2]!);
    await expect(items(featured).nth(1)).toContainText(t.editor.cards.unpublished);
  });

  await test.step('slogans: the main heading is whichever is first', async () => {
    await slogans.getByRole('button', { name: t.editor.list.add }).click();
    await page.keyboard.type('Fyrsta slagorð');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Annað slagorð');
    await expect(slogans.getByRole('textbox', { name: 'Slagorð 1, Aðalfyrirsögn' })).toHaveValue('Fyrsta slagorð');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(slogans.getByRole('textbox', { name: 'Slagorð 1, Aðalfyrirsögn' })).toHaveValue('Annað slagorð');
    // The mark itself: the field's help names the main heading too.
    await expect(slogans.getByText('Aðalfyrirsögn', { exact: true })).toHaveCount(1);
  });

  await test.step('a publish refused for one project names it, and its strip leaves the sidebar alone', async () => {
    await page.getByRole('button', { name: 'Birta forsíðu' }).click();
    const strip = page.getByTestId('publish-refusal');
    await expect(strip).toBeVisible(DECIDED);
    await expect(items(featured).nth(1)).toHaveAttribute('data-refused', '');
    // The strip belongs to the bar, so it ends where the page does. Only the picture tells.
    const side = (await page.locator('aside.side').boundingBox())!;
    const box = (await strip.boundingBox())!;
    const shot = await page.screenshot({ clip: { x: side.x + 4, y: box.y + box.height / 2, width: 1, height: 1 } });
    const pixel = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      context.drawImage(img, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, shot.toString('base64'));
    // The sidebar's own white, not the strip's red.
    expect(pixel).toEqual([255, 255, 255]);
    await strip.getByRole('link').first().click();
    await expect(featured.getByRole('button', { name: new RegExp(`^Verk 2: ${titles[2]}`) }).first()).toBeFocused();
  });

  await test.step('Þjónusta is filled in and left at once: the tab saves first, and nothing is lost', async () => {
    await go(page, 'Þjónusta', 'services');
    await list(page, 'Skipulag').getByRole('button', { name: 'Skipulag: Velja verk' }).click();
    const picker = page.getByTestId('entry-picker');
    await picker.locator('[role="option"]', { hasText: titles[0] }).click();
    await picker.getByRole('button', { name: 'Velja verk' }).click();
    await go(page, 'Forsíða', 'home');
    await expect(tab(page, 'Þjónusta')).toContainText(t.editor.workspace.unpublished);
    expect((await draftOf('services')).skipulag).toHaveLength(1);
  });

  await test.step('publishing Forsíða sends Forsíða alone', async () => {
    await items(featured).nth(1).getByRole('button', { name: /^Fleiri aðgerðir/ }).click();
    await page.getByRole('menuitem', { name: 'Fjarlægja verk' }).click();
    await expect(items(featured)).toHaveCount(1);
    await page.getByRole('button', { name: 'Birta forsíðu' }).click();
    await expect(state(page)).toHaveText(t.publish.noSite, DECIDED);
    expect((await rowOf('home')).status).toBe('published');
    expect((await rowOf('services')).status).toBe('draft');
    await expect(tab(page, 'Forsíða')).not.toContainText(t.editor.workspace.unpublished);
    await expect(tab(page, 'Þjónusta')).toContainText(t.editor.workspace.unpublished);
    await page.getByRole('button', { name: t.entries.bar.history }).click();
    await expect(page.getByTestId('history-panel').getByRole('heading', { level: 2 })).toHaveText(t.editor.history.title);
    await expect(page.getByRole('dialog', { name: `${t.editor.history.title} Forsíða` })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('the browser’s Back opens the draft as it is, not as it was, and saves on it', async () => {
    await slogans.getByRole('textbox').nth(1).fill(`Til baka ${run}`);
    await go(page, 'Þjónusta', 'services');
    // Changed after Forsíða was left, so the page Back brings knows nothing of it.
    await list(page, 'Torg og bæjarrými').getByRole('button', { name: 'Torg og bæjarrými: Velja verk' }).click();
    await page.getByTestId('entry-picker').locator('[role="option"]', { hasText: titles[0] }).click();
    await page.getByTestId('entry-picker').getByRole('button', { name: 'Velja verk' }).click();
    await page.getByRole('button', { name: 'Birta þjónustu' }).click();
    await expect(state(page)).toHaveText(t.publish.noSite, DECIDED);
    await page.goBack();
    await page.waitForURL('**/t/dld/home');
    await expect(tab(page, 'Þjónusta')).not.toContainText(t.editor.workspace.unpublished);
    await expect(slogans.getByRole('textbox').nth(1)).toHaveValue(`Til baka ${run}`);
    await slogans.getByRole('textbox').nth(1).fill(`Aftur ${run}`);
    await saved(page);
    await expect(page.getByText(t.editor.conflict)).toHaveCount(0);
    await expect.poll(async () => (await draftOf('home')).slogans![1]!.value).toBe(`Aftur ${run}`);
  });

  await test.step('a save that fails keeps the editor on the tab; a second click goes, and the tab says what is not saved', async () => {
    const block = (route: import('@playwright/test').Route) => (route.request().method() === 'POST' ? route.abort() : route.fallback());
    await page.route('**/t/dld/home', block);
    await slogans.getByRole('textbox').nth(1).fill(`Óvistað ${run}`);
    await tab(page, 'Þjónusta').click();
    await expect(page.getByText(t.editor.error)).toBeVisible(SAVED);
    await expect(page).toHaveURL(/\/t\/dld\/home$/);
    await go(page, 'Þjónusta', 'services');
    await expect(tab(page, 'Forsíða')).toContainText(t.editor.workspace.unsaved);
    await page.unroute('**/t/dld/home', block);
    await go(page, 'Forsíða', 'home');
    await expect(page.getByText(t.editor.restoredCopy)).toBeVisible();
    await expect(slogans.getByRole('textbox').nth(1)).toHaveValue(`Óvistað ${run}`);
    await page.getByRole('button', { name: t.editor.restoredCopySave }).click();
    await saved(page);
    await expect.poll(async () => (await draftOf('home')).slogans![1]!.value).toBe(`Óvistað ${run}`);
  });

  await test.step('the shortcut leads to the image it names, and an empty place says what the site shows', async () => {
    await page.getByRole('link', { name: /^Mynd við kynningu/ }).click();
    // The first open of a single page makes its entry and goes on to the entry's own address.
    await page.waitForURL(/\/t\/dld\/site-images\/[0-9a-f-]{36}$/);
    await expect(list(page, 'Mynd við kynningu').getByRole('button').first()).toBeFocused();
    await expect(list(page, 'Mynd efst')).toContainText('Myndbandið birtist hér.');
    await list(page, 'Mynd efst').getByRole('button', { name: t.picker.confirmOne }).last().click();
    const picker = page.getByTestId('library-picker');
    await picker.getByRole('option').first().click();
    await picker.getByRole('button', { name: t.picker.confirmOne }).click();
    await expect(list(page, 'Mynd efst')).not.toContainText('Myndbandið birtist hér.');
    await list(page, 'Mynd efst').getByRole('button', { name: t.editor.gallery.edit }).last().click();
    await page.getByTestId('image-panel').getByRole('button', { name: 'Nota myndbandið aftur' }).click();
    await expect(page.getByTestId('image-panel')).toHaveCount(0);
    await expect(list(page, 'Mynd efst')).toContainText('Myndbandið birtist hér.');
    await saved(page);
  });

  await test.step('at 375 px nothing scrolls sideways, and order and choice are within reach', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of ['home', 'services', 'site-images']) {
      await page.goto(`/t/dld/${path}`);
      await expect(tabs(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.goto('/t/dld/home');
    const [first, second] = await keysOf(gallery);
    await gallery.locator(`[data-item-key="${second}"] [data-handle]`).focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => keysOf(gallery)).toEqual([second, first, expect.any(String)]);
    // A card's menu does what its handle, which has no room here, does elsewhere.
    await items(featured).first().getByRole('button', { name: /^Fleiri aðgerðir/ }).click();
    await page.getByRole('menuitem', { name: 'Skipta um verk' }).click();
    await expect(page.getByTestId('entry-picker')).toBeVisible();
  });
});
