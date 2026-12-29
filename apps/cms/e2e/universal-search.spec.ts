// Universal search (Einar, 2026-12-18; NV-03, NV-04), as editor_labak and editor_demo against the local
// CMS and stack: Cmd/Ctrl+K or the sidebar's „Leita“ opens it anywhere in a tenant's pages, on the
// entries the editor saved last and the places; the places are filtered with nothing read; from two
// characters the entries are searched by title and text, and the files; the arrows and Enter open a hit;
// and the open entry's actions are found by the words an editor uses, each opening what its button
// opens and doing nothing by itself. This run's entries and files carry names nothing else has.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { newDemoEvent } from './support/demo-release';
import { createNews } from './support/editor';
import { hasUnpublish } from './support/entry-bar';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const TITLE = `Leitarprófun ${randomBytes(4).toString('hex')}`;
const palette = (page: Page) => page.getByTestId('search-palette');
const field = (page: Page) => palette(page).getByRole('combobox', { name: t.search.label });
const options = (page: Page) => palette(page).getByRole('option');
const marked = (page: Page) => palette(page).locator('[role="option"][aria-selected="true"]');
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });

test('finds an entry by its title and opens it, from the keyboard', async ({ page }) => {
  const id = await createNews(page);
  await page.getByLabel('Titill').fill(TITLE);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });

  await page.goto('/t/labak');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(field(page)).toBeFocused();
  // The places come with nothing typed, and nothing is searched for one character.
  await expect(palette(page).getByRole('option', { name: 'Fréttir', exact: true })).toHaveCount(1);
  // What the editor saved last stands before them, marked.
  await expect(marked(page)).toContainText(TITLE);
  const searched: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/t/labak/search') searched.push(request.url());
  });
  await field(page).fill('L');
  await expect(palette(page).getByRole('status')).toHaveText(t.search.minChars);
  expect(searched).toEqual([]);

  await field(page).fill(TITLE);
  const hit = options(page).filter({ hasText: TITLE });
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText('Fréttir');
  // The places that don't match go; the one hit is the only option, and the first is active.
  await expect(options(page)).toHaveCount(1);
  await expect(hit).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/t/labak/news/${id}$`));
  await expect(palette(page)).toHaveCount(0);
});

test('says when nothing is found, and closes with Escape back to the trigger', async ({ page }) => {
  await page.goto('/t/labak/news');
  await page.getByTestId('search-open').click();
  const nothing = `ekkert-${randomBytes(6).toString('hex')}`;
  await field(page).fill(nothing);
  await expect(palette(page).getByRole('status')).toHaveText(t.search.none.replace('{q}', nothing));
  await page.keyboard.press('Escape');
  await expect(palette(page)).toHaveCount(0);
  await expect(page.getByTestId('search-open')).toBeFocused();
});

test('finds an entry by a phrase in its text, across bold, with the line it stands in', async ({ page }) => {
  const token = randomBytes(4).toString('hex');
  const id = await createNews(page);
  await page.getByLabel('Titill').fill('Opnunartími yfir hátíðirnar');
  const body = page.locator('#field-body');
  await body.click();
  await page.keyboard.type(`Bakaríið ${token} `);
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('opnar');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type(' klukkan sjö.');
  await saved(page);

  await page.goto('/t/labak');
  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill(`${token} OPNAR klukkan`);
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).locator('.search-snippet')).toHaveText(`Bakaríið ${token} opnar klukkan sjö.`);
  await expect(options(page).locator('mark')).toHaveText(`${token} opnar klukkan`);
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/t/labak/news/${id}$`));
});

test('finds a file by its name and opens it in the library', async ({ page }) => {
  // As the library names it: small letters and hyphens.
  const name = `leitarmynd-${randomBytes(4).toString('hex')}.jpg`;
  await page.goto('/t/labak/assets');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t.library.upload }).first().click();
  await (await chooser).setFiles({ name, mimeType: 'image/jpeg', buffer: JPEG });
  await expect(page.getByTestId('library-grid').getByRole('link').filter({ hasText: name })).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill(name.slice(0, -4));
  await expect(palette(page).getByText(t.search.files, { exact: true })).toBeVisible();
  await expect(marked(page)).toHaveText(name);
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/t\/labak\/assets\?file=[0-9a-f-]{36}$/);
  await expect(page.getByTestId('asset-panel')).toBeVisible();
});

test('an action with no entry open: says where it is done, and does nothing', async ({ page }) => {
  await page.goto('/t/labak/news');
  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill('henda');
  await expect(palette(page).getByRole('status')).toContainText(t.search.openFirst.replace('{action}', t.trash.entry.menu.replace('…', '')));
  await expect(options(page).filter({ hasText: t.trash.entry.menu })).toHaveCount(0);
});

test('„saga“ and „eyða“ open what their buttons open, and the focus is theirs, then back in the bar', async ({ page }) => {
  const id = await createNews(page);
  await page.getByLabel('Titill').fill(`Aðgerðir ${randomBytes(4).toString('hex')}`);
  await saved(page);
  // „Búa til“ opens the form of a new entry, and makes nothing: the entry here is left as it is.
  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill('ný frétt');
  await options(page).filter({ hasText: /^Ný frétt$/ }).click();
  await page.waitForURL((url) => url.pathname === '/t/labak/news/_new');
  await expect(page.getByTestId('not-made')).toBeVisible();
  await expect(palette(page)).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(new RegExp(`/t/labak/news/${id}$`));
  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill('saga');
  await expect(marked(page)).toHaveText(t.editor.history.title);
  await page.keyboard.press('Enter');
  await expect(palette(page)).toHaveCount(0);
  const history = page.getByTestId('history-panel');
  await expect(history).toBeVisible();
  await expect.poll(() => history.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(page.getByRole('button', { name: t.entries.bar.history })).toBeFocused();

  await page.keyboard.press('ControlOrMeta+k');
  await field(page).fill('eyða');
  await expect(marked(page)).toHaveText(t.trash.entry.menu);
  await page.keyboard.press('Enter');
  const question = page.getByTestId('trash-dialog');
  await expect(question.getByRole('button', { name: t.trash.cancel })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(page.getByRole('button', { name: t.entries.bar.more })).toBeFocused();
  // The entry is where it was.
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/t/labak/news/${id}$`));
  await expect(page.getByLabel('Titill')).toBeVisible();
});

test.describe('a published entry', () => {
  test.use({ storageState: sessionState('editor_demo') });

  test('„fela“ opens the question and withdraws nothing; „birta“ opens „Birting“ and publishes nothing', async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const title = `Leit og aðgerðir ${randomBytes(3).toString('hex')}`;
    await newDemoEvent(page, title);
    // Never published: there is nothing to take down.
    await page.keyboard.press('ControlOrMeta+k');
    await field(page).fill('fela');
    await expect(palette(page).getByRole('status')).toContainText(t.search.notNow.replace('{action}', t.publish.unpublish));
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, { timeout: 150_000 });
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/t/demo')) requests.push(request.url());
    });
    await page.keyboard.press('ControlOrMeta+k');
    await field(page).fill('fela');
    await expect(marked(page)).toHaveText(t.publish.unpublishMenu);
    await page.keyboard.press('Enter');
    const question = page.getByTestId('unpublish-dialog');
    await expect(question).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    expect(requests).toEqual([]);
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live);
    expect(await hasUnpublish(page)).toBe(true);

    // With a change to publish, „birta“ leads to where it is pressed.
    await page.getByLabel('Title').fill(`${title} breytt`);
    await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.changed, { timeout: 10_000 });
    // „Óbirtar breytingar“ is said from the first key, before the save: the reload below wants it saved.
    await expect.poll(() => requests.length, { timeout: 10_000 }).toBeGreaterThan(0);
    await saved(page);
    await page.keyboard.press('ControlOrMeta+k');
    await field(page).fill('birta');
    await expect(marked(page)).toHaveText(t.publish.publish);
    await page.keyboard.press('Enter');
    const birting = page.getByTestId('publication-panel');
    await expect(birting.getByRole('button', { name: t.publish.publish, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(birting).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.changed);
  });
});

test('refuses a query too short or too long, and a tenant not the editor’s', async ({ page }) => {
  await page.goto('/t/labak');
  const status = async (path: string) => (await page.request.get(path)).status();
  expect(await status('/t/labak/search?q=a')).toBe(400);
  expect(await status(`/t/labak/search?q=${'a'.repeat(201)}`)).toBe(400);
  expect(await status('/t/labak/search?recent=1&q=ab')).toBe(400);
  expect(await status('/t/demo/search?q=ab')).toBe(404);
  expect(await status('/t/demo/search?recent=1')).toBe(404);
});
