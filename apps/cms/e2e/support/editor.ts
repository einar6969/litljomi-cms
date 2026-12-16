// Steps the editor specs share (Tasks 23–25), as an editor does them in the browser.
import { expect, type Locator, type Page } from '@playwright/test';
import { t } from '../../src/i18n/is';
import { CMS_URL } from './local';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const NEWS_ENTRY_URL = new RegExp(`^${CMS_URL}/t/labak/news/(${UUID})$`);

/** Opens the news list from labak's start page, creates an entry and returns its id. */
export async function createNews(page: Page): Promise<string> {
  await page.goto('/t/labak');
  await page.getByRole('main').getByRole('link', { name: 'Fréttir' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fréttir');
  await page.getByRole('button', { name: t.entries.new }).click();
  await page.waitForURL(NEWS_ENTRY_URL);
  return NEWS_ENTRY_URL.exec(page.url())![1]!;
}

export const EVENT_ENTRY_URL = new RegExp(`^${CMS_URL}/t/demo/event/(${UUID})$`);

/** A single reference field, by its label: its card's button, which opens the picker. */
export const referenceButton = (within: Page | Locator, label: string): Locator => within.getByRole('group', { name: label, exact: true }).getByRole('button').first();

/** Chooses an entry by its title in a single reference field. */
export async function pickReference(page: Page, within: Page | Locator, label: string, title: string): Promise<void> {
  await referenceButton(within, label).click();
  const picker = page.getByTestId('entry-picker');
  await picker.getByRole('searchbox').fill(title);
  await picker.getByRole('option', { name: title }).click();
  await picker.getByRole('button', { name: t.editor.cards.words.choose }).click();
  await expect(picker).toHaveCount(0);
}

/** Opens the demo event list from demo's start page, creates an event and returns its id. */
export async function createEvent(page: Page): Promise<string> {
  await page.goto('/t/demo');
  await page.getByRole('main').getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Events');
  await page.getByRole('button', { name: t.entries.new }).click();
  await page.waitForURL(EVENT_ENTRY_URL);
  return EVENT_ENTRY_URL.exec(page.url())![1]!;
}
