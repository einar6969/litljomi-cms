// WR-13: a tab closed in the middle of a sentence, as editor_labak. What was typed goes in a request that
// outlives the page. What did not land is said at the next visit, once, and what is not known is said to be so.
import type { BrowserContext, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { LEFT_KEY_PREFIX, LEFT_WAIT_MS } from '../src/editor/left-unsaved';
import { createNews } from './support/editor';
import { untilHydrated } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const TITLE = 'Titill';
const SAVED = { timeout: 10_000 };
const until = (line: string) => line.slice(0, line.indexOf('{when}')).trim();
const LOST = until(t.editor.leftUnsaved);
const UNSURE = until(t.editor.leftUnsavedUnsure);

/** A new entry's page, once it takes what is typed: before that, Safari's engine drops it. */
async function openNews(page: Page): Promise<void> {
  await createNews(page);
  await untilHydrated(page);
}

/** Closes the tab as a person does: the browser asks first, and is told to go on. */
async function closeTab(page: Page): Promise<void> {
  page.on('dialog', (dialog) => void dialog.accept());
  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;
}

/** A tab of its own on the entry: nothing is left of the one before it but the browser's storage. */
async function openAgain(context: BrowserContext, url: string, later = false): Promise<Page> {
  const page = await context.newPage();
  // Past the time a save may still be landing, by the page's clock.
  if (later) await page.clock.setFixedTime(Date.now() + LEFT_WAIT_MS + 5000);
  await page.goto(url);
  return page;
}

test('the last words before a tab is closed are in the draft, and the next visit has nothing to say', async ({ page, context }) => {
  await openNews(page);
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
  await openNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const url = page.url();
  await context.route('**/save-draft', (route) => route.abort());
  await page.getByLabel(TITLE).fill('Þetta kemst hvergi');
  await closeTab(page);
  await context.unroute('**/save-draft');

  // At once it may still be landing: nothing is said, and it is not forgotten.
  const soon = await openAgain(context, url);
  await expect(soon.getByRole('button', { name: t.entries.bar.history })).toBeEnabled();
  await expect(soon.getByLabel(TITLE)).toHaveValue('Upphaf');
  await expect(soon.getByTestId('left-unsaved')).toHaveCount(0);
  await soon.close();
  const next = await openAgain(context, url, true);
  await expect(next.getByTestId('left-unsaved')).toContainText(LOST);
  await expect(next.getByLabel(TITLE)).toHaveValue('Upphaf');
  expect(await next.evaluate((prefix) => Object.entries(localStorage).filter(([key]) => key.startsWith(prefix)), LEFT_KEY_PREFIX)).toEqual([]);
  expect(await next.evaluate(() => JSON.stringify(localStorage))).not.toContain('Þetta kemst hvergi');
  await next.reload();
  await expect(next.getByLabel(TITLE)).toHaveValue('Upphaf');
  await expect(next.getByTestId('left-unsaved')).toHaveCount(0);
});

/** The same entry in two tabs of the one editor: A as it was when B saved twice. */
async function twoTabs(page: Page, context: BrowserContext): Promise<{ a: Page; b: Page; url: string }> {
  await openNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const b = await openAgain(context, page.url());
  await untilHydrated(b);
  return { a: page, b, url: page.url() };
}
const save = async (page: Page, text: string) => {
  await page.getByLabel(TITLE).fill(text);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
};
async function expectUnsure(context: BrowserContext, url: string, value: string): Promise<void> {
  const next = await openAgain(context, url, true);
  await expect(next.getByTestId('left-unsaved')).toHaveCount(1);
  await expect(next.getByTestId('left-unsaved')).toContainText(UNSURE);
  await expect(next.getByLabel(TITLE)).toHaveValue(value);
  await next.reload();
  await expect(next.getByLabel(TITLE)).toHaveValue(value);
  await expect(next.getByTestId('left-unsaved')).toHaveCount(0);
}

test('typed in a tab that was behind another, and closed: the next visit says it is not known to be saved', async ({ page, context }) => {
  const { a, b, url } = await twoTabs(page, context);
  await save(b, 'Úr B');
  await save(b, 'Úr B, aftur');
  const refused = context.waitForEvent('request', (request) => request.url().endsWith('/t/labak/save-draft'));
  await a.getByLabel(TITLE).fill('Setning úr A');
  await closeTab(a);
  await refused;
  // Nothing waits in B, so nothing is asked.
  await b.close();
  await expectUnsure(context, url, 'Úr B, aftur');
});

test('a tab still open that saves does not hide what another tab lost', async ({ page, context }) => {
  const { a, b, url } = await twoTabs(page, context);
  await a.route('**/save-draft', (route) => route.abort());
  await a.getByLabel(TITLE).fill('Setning úr A');
  await closeTab(a);
  await save(b, 'Úr B');
  // Nothing waits in B, so nothing is asked.
  await b.close();
  await expectUnsure(context, url, 'Úr B');
});

test('a page brought back from before the other tab closed does not call its text lost: the draft holds it', async ({ page, context }) => {
  const { a, b, url } = await twoTabs(page, context);
  // Left by its link, so the page stays in Next.js's own cache as it was read.
  await b.getByRole('link', { name: t.entries.back }).click();
  await b.waitForURL(/\/t\/labak\/news(#.*)?$/);
  // The save lands, and the tab is gone before its answer: its note stays.
  let landed = false;
  await context.route('**/save-draft', async (route) => {
    landed = (await route.fetch()).ok();
  });
  await a.getByLabel(TITLE).fill('Setning úr A');
  await closeTab(a);
  await expect.poll(() => landed, SAVED).toBe(true);
  const notes = () => b.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).length, LEFT_KEY_PREFIX);
  expect(await notes()).toBe(1);

  await b.clock.setFixedTime(Date.now() + LEFT_WAIT_MS + 5000);
  await b.goBack();
  await expect(b).toHaveURL(url);
  // The page is the old one, which is what this is about; the note is decided on the draft as it is now.
  await expect(b.getByLabel(TITLE)).toHaveValue('Upphaf');
  await expect.poll(notes, SAVED).toBe(0);
  await expect(b.getByTestId('left-unsaved')).toHaveCount(0);
});

test('a reload in the middle of a sentence: the words are there, saved or offered, and never a conflict with oneself', async ({ page }) => {
  await openNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByLabel(TITLE).fill('Fyrir endurhleðslu');
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Fyrir endurhleðslu');
  await expect(page.getByTestId('left-unsaved')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.conflict })).toHaveCount(0);
});

const PUT_AWAY = 'the copy is put away';

/**
 * Reloads with `words` typed and not saved, and the new page read from the server just before they land, which
 * the database answers in either order when they come milliseconds apart. `heard`: the page that is left still hears
 * that they are saved, and puts the tab's copy of them away; otherwise it is gone before the answer.
 */
async function reloadJustBeforeTheSaveLands(page: Page, words: string, heard: boolean): Promise<void> {
  let pageRead!: () => void;
  const read = new Promise<void>((resolve) => (pageRead = resolve));
  let saveLanded!: () => void;
  const landed = new Promise<void>((resolve) => (saveLanded = resolve));
  await page.route('**/save-draft', async (route) => {
    await read;
    const response = await route.fetch();
    if (!heard) return saveLanded(); // never answered
    const answered = page.waitForResponse((one) => one.url().endsWith('/save-draft'));
    await route.fulfill({ response });
    await (await answered).finished();
    // The page has put its copy away: from here on the tab says nothing of the words themselves.
    await putAway;
    saveLanded();
  });
  let first = true;
  await page.route(page.url(), async (route) => {
    if (!first || route.request().resourceType() !== 'document') return route.fallback();
    first = false;
    const response = await route.fetch();
    const body = await response.body();
    pageRead();
    await landed;
    await route.fulfill({ response, body });
  });
  page.on('dialog', (dialog) => void dialog.accept());
  // A page that is being left answers no questions, so it says itself when the copy is gone.
  await page.evaluate((said) => {
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      removeItem.call(this, key);
      if (key.startsWith('litljomi-cms:unsaved:')) console.debug(said);
    };
  }, PUT_AWAY);
  await page.getByLabel(TITLE).fill(words);
  const putAway = page.waitForEvent('console', { predicate: (message) => message.text() === PUT_AWAY, timeout: heard ? 10_000 : 0 });
  putAway.catch(() => undefined); // in the other case nothing waits for it
  await page.reload();
  await untilHydrated(page);
}

const inTheDraft = async (context: BrowserContext, url: string): Promise<string> => {
  const other = await openAgain(context, url);
  const value = await other.getByLabel(TITLE).inputValue();
  await other.close();
  return value;
};

test('a page read just before the last words landed is read again: it shows them, and typing on is no conflict', async ({ page, context }) => {
  await openNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await reloadJustBeforeTheSaveLands(page, 'Upphaf og síðustu orðin', true);
  await expect(page.getByLabel(TITLE)).toHaveValue('Upphaf og síðustu orðin');
  await untilHydrated(page);
  await page.getByLabel(TITLE).fill('Upphaf og síðustu orðin, og fleiri');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.conflict })).toHaveCount(0);
  expect(await inTheDraft(context, page.url())).toBe('Upphaf og síðustu orðin, og fleiri');
});

test('last words that landed with nobody to hear it are offered, and saving them is no conflict with oneself', async ({ page, context }) => {
  await openNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await reloadJustBeforeTheSaveLands(page, 'Upphaf og síðustu orðin', false);
  await expect(page.getByLabel(TITLE)).toHaveValue('Upphaf og síðustu orðin');
  await page.getByRole('button', { name: t.editor.restoredCopySave }).click();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByLabel(TITLE).fill('Upphaf og síðustu orðin, og fleiri');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.conflict })).toHaveCount(0);
  expect(await inTheDraft(context, page.url())).toBe('Upphaf og síðustu orðin, og fleiri');
});
