// WR-13: a tab closed in the middle of a sentence, as editor_labak. What was typed goes in a request that
// outlives the page, and what could not go out is said at the next visit, once.
import type { BrowserContext, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { LEFT_KEY_PREFIX } from '../src/editor/left-unsaved';
import { createNews } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const TITLE = 'Titill';
const SAVED = { timeout: 10_000 };
const LEFT = t.editor.leftUnsaved.slice(0, t.editor.leftUnsaved.indexOf('{when}')).trim();

/** Closes the tab as a person does: the browser asks first, and is told to go on. */
async function closeTab(page: Page): Promise<void> {
  page.on('dialog', (dialog) => void dialog.accept());
  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;
}

/** A tab of its own on the entry: nothing is left of the one before it but the browser's storage. */
async function openAgain(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

test('the last words before a tab is closed are in the draft, and the next visit has nothing to say', async ({ page, context }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const url = page.url();
  const sent = context.waitForEvent('request', (request) => request.url().endsWith('/t/labak/save-draft'));
  await page.getByLabel(TITLE).fill('Síðustu orðin');
  await closeTab(page);
  // Only the field that changed.
  expect((await sent).postDataJSON()).toMatchObject({ set: { title: 'Síðustu orðin' }, unset: [] });

  await expect
    .poll(async () => {
      const next = await openAgain(context, url);
      const value = await next.getByLabel(TITLE).inputValue();
      await next.close();
      return value;
    }, SAVED)
    .toBe('Síðustu orðin');
  const next = await openAgain(context, url);
  await expect(next.getByLabel(TITLE)).toHaveValue('Síðustu orðin');
  await expect(next.getByTestId('left-unsaved')).toHaveCount(0);
  // The entry can be edited on from there, with no conflict.
  await next.getByLabel(TITLE).fill('Síðustu orðin, og fleiri');
  await expect(next.getByRole('status')).toHaveText(t.editor.saved, SAVED);
});

test('words that could not be sent are said to be lost at the next visit, once, and are nowhere in the browser', async ({ page, context }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const url = page.url();
  await context.route('**/save-draft', (route) => route.abort());
  await page.getByLabel(TITLE).fill('Þetta kemst hvergi');
  await closeTab(page);
  await context.unroute('**/save-draft');

  const next = await openAgain(context, url);
  await expect(next.getByTestId('left-unsaved')).toContainText(LEFT);
  await expect(next.getByLabel(TITLE)).toHaveValue('Upphaf');
  expect(await next.evaluate((prefix) => Object.entries(localStorage).filter(([key]) => key.startsWith(prefix)), LEFT_KEY_PREFIX)).toEqual([]);
  expect(await next.evaluate(() => JSON.stringify(localStorage))).not.toContain('Þetta kemst hvergi');
  await next.reload();
  await expect(next.getByLabel(TITLE)).toHaveValue('Upphaf');
  await expect(next.getByTestId('left-unsaved')).toHaveCount(0);
});

test('a reload in the middle of a sentence: the words are there, saved or offered, and never a conflict with oneself', async ({ page }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByLabel(TITLE).fill('Fyrir endurhleðslu');
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Fyrir endurhleðslu');
  await expect(page.getByTestId('left-unsaved')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.conflict })).toHaveCount(0);
});
