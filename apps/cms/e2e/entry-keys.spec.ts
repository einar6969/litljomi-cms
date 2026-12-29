// Phase V, increment 1: what only a browser shows of the keys people already press (WR-14: ⌘S and
// „?“) and of the save on the way out (WR-13, first half: a save when the tab is hidden, and the
// browser's question before a tab closes while a save waits), as editor_labak against the local CMS
// and stack. The logic is unit-tested (editor/__tests__/autosave.test.ts, form-keys.test.tsx,
// save-asked.test.tsx); here the keys are real keys, the dialog a real modal dialog, and the question
// the browser's own.
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { closeHistory, openHistory } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

// The labak module's own field labels.
const TITLE = 'Titill';
const BODY = 'Meginmál';
const SAVED = { timeout: 10_000 };
const k = t.editor.keys;

/** How long after the last key a save must be on its way to show that it did not wait for the autosave's 1.5 s. */
const AT_ONCE_MS = 1_000;

/** The next server action the page sends: while an editor only types, that is the autosave. */
const nextSave = (page: Page, within: number) => page.waitForRequest((r) => r.method() === 'POST' && r.headers()['next-action'] !== undefined, { timeout: within });
/** The save of a tab that is hidden or about to close (WR-13): a request of its own, which outlives the page. */
const exitSave = (page: Page, within: number) => page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/t/labak/save-draft', { timeout: within });

test('⌘S saves what was typed at once, and „Vistað“ stands out for a moment', async ({ page }) => {
  await createNews(page);
  const title = page.getByLabel(TITLE);
  const line = page.getByRole('status');
  await title.click();
  await page.keyboard.type('Vistað með lyklaborði');

  const sent = nextSave(page, AT_ONCE_MS);
  await page.keyboard.press('ControlOrMeta+s');
  await sent;
  await expect(line).toHaveText(t.editor.saved, SAVED);
  await expect(line).toHaveAttribute('data-asked', '');
  // The key typed nothing and moved nothing: the focus is where it was.
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Vistað með lyklaborði');
  // The moment passes; the word stays.
  await expect(line).not.toHaveAttribute('data-asked', '', { timeout: 5_000 });
  await expect(line).toHaveText(t.editor.saved);

  // With everything saved it sends nothing, and says „Vistað“ again.
  let saves = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.headers()['next-action'] !== undefined) saves += 1;
  });
  await page.keyboard.press('ControlOrMeta+s');
  await expect(line).toHaveAttribute('data-asked', '');
  await expect(line).toHaveText(t.editor.saved);
  expect(saves).toBe(0);

  // In the rich text too, where the key would otherwise be the browser's.
  const body = page.getByRole('textbox', { name: BODY });
  await body.click();
  await page.keyboard.type('Meginmálið');
  const sentAgain = nextSave(page, AT_ONCE_MS);
  await page.keyboard.press('ControlOrMeta+s');
  await sentAgain;
  await expect(line).toHaveText(t.editor.saved, SAVED);
  await expect(body).toHaveText('Meginmálið');

  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Vistað með lyklaborði');
  await expect(page.getByRole('textbox', { name: BODY })).toHaveText('Meginmálið');
});

test('„?“ lists the keys: not while typing, not over another dialog; Escape closes it and the focus goes back', async ({ page }) => {
  await createNews(page);
  const dialog = page.getByTestId('keys-dialog');

  // In a field and in the rich text it is a question mark.
  const title = page.getByLabel(TITLE);
  await title.click();
  await page.keyboard.type('Hvað er í matinn?');
  await expect(title).toHaveValue('Hvað er í matinn?');
  const body = page.getByRole('textbox', { name: BODY });
  await body.click();
  await page.keyboard.type('Er þetta spurning?');
  await expect(body).toHaveText('Er þetta spurning?');
  await expect(dialog).toHaveCount(0);

  // From a button: the list, a modal dialog with its four groups.
  const history = page.getByRole('button', { name: t.entries.bar.history });
  await history.focus();
  await page.keyboard.press('?');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(k.title);
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([k.general, k.text, k.typed, k.lists]);
  await expect(dialog.getByText(k.save, { exact: true })).toBeVisible();
  await expect(dialog.getByText(t.editor.richText.bold, { exact: true })).toBeVisible();
  await expect(dialog.getByText(k.moveItem, { exact: true })).toBeVisible();
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  // Nothing in it publishes: publishing has no key.
  await expect(dialog.getByText(t.publish.publish, { exact: true })).toHaveCount(0);
  // Pressed again over it, it opens no second one.
  await page.keyboard.press('?');
  await expect(dialog).toHaveCount(1);
  // It fits the window, and what does not fit scrolls inside it.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(history).toBeFocused();

  // Not over another dialog.
  await openHistory(page);
  await page.keyboard.press('?');
  await expect(dialog).toHaveCount(0);
  await closeHistory(page);

  // ⌘Enter is no key of the form: nothing is asked to be published.
  await title.click();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.none);
  await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toBeEnabled();
});

test('what was typed is saved when the tab is hidden, without waiting for the pause', async ({ page }) => {
  await createNews(page);
  await page.getByLabel(TITLE).click();
  await page.keyboard.type('Lokið fartölvunni');
  const sent = exitSave(page, AT_ONCE_MS);
  // What a browser says when a laptop closes or another tab is chosen. A headless browser never hides
  // its page, so it is said for it.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sent;
  await page.evaluate(() => {
    delete (document as { visibilityState?: unknown }).visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Lokið fartölvunni');
});

test('the browser asks before the tab closes only while a save waits, and the save goes as it asks', async ({ page, browserName }) => {
  await createNews(page);
  const asked: string[] = [];
  // Answered „stay“: the page is still there to look at.
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  await page.getByLabel(TITLE).click();
  await page.keyboard.type('Síðasta setningin');

  const sent = exitSave(page, AT_ONCE_MS);
  await page.close({ runBeforeUnload: true });
  await sent;
  await expect.poll(() => asked).toEqual(['beforeunload']);
  expect(page.isClosed()).toBe(false);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByLabel(TITLE)).toHaveValue('Síðasta setningin');

  // Saved: nothing would ask now. (That the listener itself is gone is the unit test's: autosave.test.ts.)
  expect(
    await page.evaluate(() => {
      const closing = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(closing);
      return closing.defaultPrevented;
    }),
  ).toBe(false);
  // And the tab closes without a question. Playwright's WebKit does not close a page a second time
  // once a first closing was declined (it asks nothing and the page stays: seen 2026-12-29), so the
  // closing itself is tried in the other engines.
  if (browserName === 'webkit') return;
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => ({ closed: page.isClosed(), asked })).toEqual({ closed: true, asked: ['beforeunload'] });
});
