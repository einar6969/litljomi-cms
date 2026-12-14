// Phase C: the entry's bar (EditorBar). History is a panel behind the clock button; „Taka af vef…“
// and „Eyða færslu…“ are in Meira, each asking in a dialog.
import type { Locator, Page } from '@playwright/test';
import { t } from '../../src/i18n/is';

/** Opens the history panel, and returns it. */
export async function openHistory(page: Page): Promise<Locator> {
  const panel = page.getByTestId('history-panel');
  if (!(await panel.isVisible())) await page.getByRole('button', { name: t.entries.bar.history }).click();
  return panel;
}

/** Closes the history panel, if it is open. */
export async function closeHistory(page: Page): Promise<void> {
  if (await page.getByTestId('history-panel').isVisible()) await page.keyboard.press('Escape');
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
