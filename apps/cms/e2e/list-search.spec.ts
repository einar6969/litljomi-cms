// The content list's search (M2-10), as editor_demo against the local CMS and stack. It stays within the
// page (next/form), where it used to load the page again, so this checks what a reload gave for free:
// the address, the field, the rows, the status in force, Back and Forward; and that without JavaScript
// it is still a plain GET. Every list is searched for this run's names.
import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const run = randomBytes(4).toString('hex');
const [ONE, TWO] = [`Ýmir & co ${run}`, `Ösp ${run}`];
const LIST = '/t/demo/partner';
const field = (page: Page) => page.getByLabel(t.entries.filter.search);
const titles = (page: Page) => page.locator('table.entry-table tbody tr td.c-title a').allTextContents();
const statuses = (page: Page) => page.getByRole('navigation', { name: t.entries.filter.status });
const search = async (page: Page, q: string) => {
  await field(page).fill(q);
  await field(page).press('Enter');
  await page.waitForURL((url) => url.searchParams.get('q') === q);
};

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: sessionState('editor_demo') });
  for (const name of [ONE, TWO]) {
    await page.goto(LIST);
    await page.getByRole('button', { name: 'New partner' }).click();
    await page.waitForURL(/\/partner\/[0-9a-f-]{36}$/);
    await page.getByLabel('Name').fill(name);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });
  }
  await page.close();
});

test('a search stays within the page, and the address, the field, the rows and the status agree', async ({ page }) => {
  await page.goto(LIST);
  // Lost if the page is loaded again.
  await page.evaluate(() => ((window as { kept?: boolean }).kept = true));
  const kept = () => page.evaluate(() => (window as { kept?: boolean }).kept === true);

  await test.step('from the shortcut, with letters and signs an address must escape', async () => {
    await page.keyboard.press('/');
    await expect(field(page)).toBeFocused();
    await search(page, ONE);
    await expect.poll(() => titles(page)).toEqual([ONE]);
    await expect(field(page)).toHaveValue(ONE);
    await expect(page.locator('.head .lede')).toHaveText('1 færsla');
    await expect(page.locator('.head .lede')).toHaveAttribute('aria-live', 'polite');
  });

  await test.step('a second search replaces the first', async () => {
    await search(page, run);
    await expect.poll(async () => (await titles(page)).sort()).toEqual([ONE, TWO].sort());
    // The list's own controls work on the rows now shown.
    const [first] = await titles(page);
    await page.getByRole('button', { name: t.entries.order.moveDown.replace('{title}', first!), exact: true }).click();
    await expect(page.getByTestId('order-status')).toContainText(`${first}`);
    await expect.poll(async () => (await titles(page))[1]).toBe(first);
  });

  await test.step('the status in force goes with a new search, and the search with a new status', async () => {
    await statuses(page).getByRole('link', { name: new RegExp(`^${t.entries.statuses.draft}`) }).click();
    await page.waitForURL(/status=draft/);
    await expect(field(page)).toHaveValue(run);
    await search(page, TWO);
    await expect(page).toHaveURL(/status=draft/);
    await expect.poll(() => titles(page)).toEqual([TWO]);
    await expect(statuses(page).locator('[aria-current]')).toContainText(t.entries.statuses.draft);
  });

  await test.step('Back and Forward bring each search with its field and its rows', async () => {
    await page.goBack();
    await expect(field(page)).toHaveValue(run);
    await expect.poll(async () => (await titles(page)).length).toBe(2);
    await page.goForward();
    await expect(field(page)).toHaveValue(TWO);
    await expect.poll(() => titles(page)).toEqual([TWO]);
  });

  await test.step('nothing found says so, and clearing empties the field', async () => {
    await search(page, `ekkert ${run}`);
    await expect(page.getByText(t.entries.filter.none)).toBeVisible();
    await expect(page.locator('.head .lede')).toHaveText('0 færslur');
    await page.getByRole('link', { name: t.entries.filter.clear }).click();
    await page.waitForURL((url) => url.pathname === LIST && url.search === '');
    await expect(field(page)).toHaveValue('');
    await expect(page.getByRole('link', { name: t.entries.filter.clear })).toHaveCount(0);
  });

  expect(await kept()).toBe(true);

  await test.step('the address alone gives the same list', async () => {
    await page.goto(`${LIST}?q=${encodeURIComponent(ONE)}&status=draft`);
    await expect.poll(() => titles(page)).toEqual([ONE]);
    await expect(field(page)).toHaveValue(ONE);
  });
});

test('a heading puts the list in its order, which the search and the status keep; a narrow list has a menu', async ({ page }) => {
  const s = t.entries.sort;
  const heading = (name: string) => page.getByRole('columnheader', { name, exact: true });
  await page.goto(`${LIST}?q=${run}`);
  await expect(page.locator('[data-handle]').first()).toBeEnabled();

  await test.step('by title, one way and the other; the hand-made order can be reached again', async () => {
    await heading(t.entries.title).getByRole('link').click();
    await page.waitForURL(/sort=title-asc/);
    await expect(heading(t.entries.title)).toHaveAttribute('aria-sort', 'ascending');
    // Ý before Ö, whatever their code points.
    await expect.poll(() => titles(page)).toEqual([ONE, TWO]);
    await expect(page.locator('[data-handle]')).toHaveCount(0);
    await expect(page.getByText(s.notSiteOrder)).toBeVisible();
    await heading(t.entries.title).getByRole('link').click();
    await page.waitForURL(/sort=title-desc/);
    await expect.poll(() => titles(page)).toEqual([TWO, ONE]);
    // The heading keeps the focus, so it can be pressed again.
    await expect(heading(t.entries.title).getByRole('link')).toBeFocused();
  });

  await test.step('with a search and a status', async () => {
    await statuses(page).getByRole('link', { name: new RegExp(`^${t.entries.statuses.draft}`) }).click();
    await page.waitForURL(/status=draft/);
    await expect(page).toHaveURL(/sort=title-desc/);
    await search(page, ONE);
    await expect(page).toHaveURL(/sort=title-desc/);
    await expect.poll(() => titles(page)).toEqual([ONE]);
    await search(page, run);
    await expect.poll(() => titles(page)).toEqual([TWO, ONE]);
  });

  await test.step('the hand-made order again, with its handles', async () => {
    await page.getByRole('link', { name: s.siteOrder }).click();
    await page.waitForURL((url) => !url.searchParams.has('sort'));
    await expect(page.locator('[data-handle]').first()).toBeEnabled();
    await expect(page.getByText(s.notSiteOrder)).toHaveCount(0);
  });

  await test.step('at 375 px the menu does it, and no heading takes the focus', async () => {
    // From 940 px of list the headings are all there.
    await page.setViewportSize({ width: 1440, height: 800 });
    await expect(page.getByLabel(s.label)).toBeHidden();
    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByLabel(s.label).selectOption({ label: s.asc.replace('{label}', t.entries.title) });
    await page.waitForURL(/sort=title-asc/);
    await expect.poll(() => titles(page)).toEqual([ONE, TWO]);
    await expect(page.getByLabel(s.label)).toHaveValue('title-asc');
    await expect(page.locator('.th-sort').first()).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('a heading is a plain link, and a search keeps the order', async ({ page }) => {
    await page.goto(LIST);
    await page.getByRole('columnheader', { name: t.entries.title, exact: true }).getByRole('link').click();
    await page.waitForURL(/sort=title-asc/);
    await search(page, run);
    await expect(page).toHaveURL(/sort=title-asc/);
    expect(await titles(page)).toEqual([ONE, TWO]);
  });
  test('the search is a plain GET', async ({ page }) => {
    await page.goto(`${LIST}?status=draft`);
    await search(page, ONE);
    await expect(page).toHaveURL(/status=draft/);
    expect(await titles(page)).toEqual([ONE]);
    await expect(field(page)).toHaveValue(ONE);
  });
});
