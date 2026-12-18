// Universal search (Einar, 2026-12-18), as editor_labak against the local CMS and stack: Cmd/Ctrl+K
// or the sidebar's „Leita“ opens it anywhere in a tenant's pages; the places are filtered with nothing
// read; from two characters the titles of the tenant's entries are searched; the arrows and Enter
// open a hit. This run's news entry carries a name nothing else has.
import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const TITLE = `Leitarprófun ${randomBytes(4).toString('hex')}`;
const palette = (page: Page) => page.getByTestId('search-palette');
const field = (page: Page) => palette(page).getByRole('combobox', { name: t.search.label });
const options = (page: Page) => palette(page).getByRole('option');

test('finds an entry by its title and opens it, from the keyboard', async ({ page }) => {
  const id = await createNews(page);
  await page.getByLabel('Titill').fill(TITLE);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });

  await page.goto('/t/labak');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(field(page)).toBeFocused();
  // The places come with nothing typed, and nothing is searched for one character.
  await expect(options(page).filter({ hasText: 'Fréttir' })).toHaveCount(1);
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
  await field(page).fill(`ekkert-${randomBytes(6).toString('hex')}`);
  await expect(palette(page).getByRole('status')).toHaveText(t.search.none);
  await page.keyboard.press('Escape');
  await expect(palette(page)).toHaveCount(0);
  await expect(page.getByTestId('search-open')).toBeFocused();
});

test('refuses a query too short or too long, and a tenant not the editor’s', async ({ page }) => {
  await page.goto('/t/labak');
  const status = async (path: string) => (await page.request.get(path)).status();
  expect(await status('/t/labak/search?q=a')).toBe(400);
  expect(await status(`/t/labak/search?q=${'a'.repeat(201)}`)).toBe(400);
  expect(await status('/t/demo/search?q=ab')).toBe(404);
});
