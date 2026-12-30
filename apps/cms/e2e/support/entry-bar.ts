// Phase C: the entry's bar (EditorBar). History is a panel behind the clock button; „Taka af vef…“
// and „Eyða færslu…“ are in Meira, each asking in a dialog.
import { expect, type Locator, type Page } from '@playwright/test';
import { t } from '../../src/i18n/is';

/** Opens the history panel, and returns it. */
export async function openHistory(page: Page): Promise<Locator> {
  const panel = page.getByTestId('history-panel');
  if (!(await panel.isVisible())) await page.getByRole('button', { name: t.entries.bar.history }).click();
  return panel;
}

/** Opens the version of a row of the history; the panel then shows it compared, and is returned. */
export async function openVersion(page: Page, row: Locator): Promise<Locator> {
  await row.getByRole('button', { name: t.editor.history.open.replace('{when}', '').trim() }).click();
  const panel = page.getByTestId('history-panel');
  await expect(panel.getByRole('heading', { level: 2 })).toContainText(t.editor.history.versionOf.replace('{when}', '').trim());
  return panel;
}

/** What the page says after a restore, without the version's time. */
export const RESTORED = t.editor.history.restored.slice(t.editor.history.restored.indexOf('{when}') + '{when}'.length).trim();

/** The same, when the restored draft is what is published and there is nothing to publish (OB-01). */
export const RESTORED_SAME = t.editor.history.restoredSame.slice(t.editor.history.restoredSame.indexOf('{when}') + '{when}'.length).trim();

/** Closes the history panel, if it is open, and waits until it is gone: it has a status line of its own. */
export async function closeHistory(page: Page): Promise<void> {
  const panel = page.getByTestId('history-panel');
  if (await panel.isVisible()) await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/** Opens Meira and chooses an item. */
export async function chooseFromMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: t.entries.bar.more }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** „Taka af vef…“, then „Já, taka af vef“ in its dialog. */
export async function unpublishFromBar(page: Page): Promise<void> {
  await chooseFromMenu(page, t.publish.unpublishMenu);
  await page.getByTestId('unpublish-dialog').getByRole('button', { name: t.publish.unpublishConfirmButton }).click();
}

/** The "Taka af vef" item in Meira: there only while the entry is published. */
export async function hasUnpublish(page: Page): Promise<boolean> {
  const more = page.getByRole('button', { name: t.entries.bar.more });
  if ((await more.count()) === 0) return false;
  await more.click();
  const present = (await page.getByRole('menuitem', { name: t.publish.unpublishMenu }).count()) > 0;
  await page.keyboard.press('Escape');
  return present;
}

/**
 * Waits until React has taken over the entry's page after a full load. Before that „Birta“ is there,
 * enabled, and does nothing, and a `click()` does not wait for it: on a busy machine the press is lost
 * and the state never changes. Nothing on the page says it, so React's own mark on the button is read.
 * Another button is named where „Birta“ isn't there: an entry with nothing to publish.
 */
export async function untilHydrated(page: Page, name: string = t.publish.publish): Promise<void> {
  // Exactly „Birta“: the line that says what is missing ends in the same word (WR-05).
  const button = page.getByRole('button', { name, exact: true });
  await expect.poll(() => button.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps')))).toBe(true);
}
