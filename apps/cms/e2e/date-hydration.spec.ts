// Dates in the editor read the same on the server and in the browser (apps/cms/src/lib/icelandic-date.ts).
// Chromium, Playwright's included, has no Icelandic locale data: a client component that formats a
// date with the browser's Intl writes it in English, and a full page load throws React error #418
// (a hydration text mismatch). This opens the pages that show a date, as editor_demo, with full page
// loads, and fails on any hydration error and on a date that is not Icelandic: an entry page with a
// published revision (the history in `RevisionHistory`, a client component), the start page („Virkni“,
// whose days and times are written on the server), and the media library
// (the upload date, written on the server and handed to the client components).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConsoleMessage, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { newDemoEvent } from './support/demo-release';
import { sessionState } from './support/session';
import { openHistory } from './support/entry-bar';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const h = t.editor.history;
const SAVED = { timeout: 15_000 };
const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));

/** React's hydration errors, as the production build words them (`Minified React error #418`) and the development build. */
const HYDRATION = /error #(418|423|425)\b|hydrat/i;
/** "2. nóv. 2026, 14:30" and "4. okt. 2026": a day, one of the short Icelandic month names, a year, and for a date and time the 24-hour clock. */
const MONTH = '(jan\\.|feb\\.|mar\\.|apr\\.|maí|jún\\.|júl\\.|ágú\\.|sep\\.|okt\\.|nóv\\.|des\\.)';
const TIME = /^\d{2}:\d{2}$/;
/** The history's day heading: "28. desember", with the year only when it is another. */
const DAY = /^\d{1,2}\. (janúar|febrúar|mars|apríl|maí|júní|júlí|ágúst|september|október|nóvember|desember)( \d{4})?$/;
const DATE = new RegExp(`^\\d{1,2}\\. ${MONTH} \\d{4}$`);

/** The errors a page writes to its console or throws, from now on. */
function errorsOf(page: Page): string[] {
  const found: string[] = [];
  const fromConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error') found.push(message.text());
  };
  page.on('console', fromConsole);
  page.on('pageerror', (error) => found.push(error.message));
  return found;
}

test('a full load of an entry page with a history, of the start page and of the media library, hydrates and writes its dates in Icelandic', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const errors = errorsOf(page);

  // An entry with one published revision. The publish commits the revision when the worker has built
  // it, so the page is loaded afresh until the history lists it.
  await newDemoEvent(page, `Dagsetning ${Date.now()}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  // Phase C: the history is in its panel, behind the bar's clock.
  const revisions = page.getByTestId('history-panel').getByRole('region', { name: h.title }).getByTestId('revision');
  await expect(async () => {
    await page.reload();
    await openHistory(page);
    await expect(revisions).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 120_000, intervals: [2_000] });

  // The full load that counts: the page hydrates, then the history's date comes from the client component.
  errors.length = 0;
  await page.reload();
  await page.waitForLoadState('networkidle'); // hydrated: a mismatch is reported while React hydrates
  expect(errors.filter((text) => HYDRATION.test(text))).toEqual([]);
  await openHistory(page);
  await expect(revisions).toHaveCount(1);
  await expect(revisions.first().locator('time')).toHaveText(TIME);
  await expect(page.getByTestId('history-panel').getByRole('heading', { level: 3 }).first()).toHaveText(DAY);

  // The start page: today's publication is the diary's newest, under „Í dag“, or „Í gær“ past midnight.
  errors.length = 0;
  await page.goto('/t/demo');
  await page.waitForLoadState('networkidle');
  expect(errors.filter((text) => HYDRATION.test(text))).toEqual([]);
  const activity = page.locator('.home-activity');
  await expect(activity.getByRole('heading', { level: 3 }).first()).toHaveText(/^Í (dag|gær)$/);
  await expect(activity.locator('time').first()).toHaveText(TIME);

  // The media library, in the list view, with one file so that a date is on the page.
  const chooser = page.waitForEvent('filechooser');
  await page.goto('/t/demo/assets');
  await page.getByRole('button', { name: t.library.upload }).click();
  await (await chooser).setFiles([{ name: `Dagsetning ${Date.now()}.jpg`, mimeType: 'image/jpeg', buffer: JPEG }]);
  await expect(page.getByTestId('upload-summary')).toHaveText(t.upload.resultOne.replace('{n}', '1'), SAVED);
  errors.length = 0;
  await page.goto('/t/demo/assets?view=list');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.library.title);
  await page.waitForLoadState('networkidle');
  expect(errors.filter((text) => HYDRATION.test(text))).toEqual([]);
  await expect(page.locator('tbody time').first()).toHaveText(DATE);
});
