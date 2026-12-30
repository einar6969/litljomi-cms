// Decision 113.1: an editor sets when an entry is published. In a browser: the dialog and what it refuses, the
// form that is read and not changed meanwhile, the ways out of it, a withdrawal to follow, and the start page. The
// sweep doesn't run under the e2e, so that the time comes and the entry is published is
// schedules.integration.test.ts's. As editor_demo, with the switches on for this file only.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { toSiteInput } from '../src/lib/icelandic-date';
import { setSwitch } from './support/console-admin';
import { newDemoEvent } from './support/demo-release';
import { chooseFromMenu } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
const SWITCHES = ['scheduled_publishing', 'scheduled_withdrawal'] as const;
test.beforeAll(async () => {
  for (const name of SWITCHES) await setSwitch('demo', name, true);
});
test.afterAll(async () => {
  for (const name of SWITCHES) await setSwitch('demo', name, false);
});

const s = t.publish.schedule;
const p = s.publish;
const dialog = (page: Page) => page.getByTestId('publish-later-dialog');
const line = (page: Page) => page.getByTestId('schedule-line-publish').filter({ visible: true });
const locked = (page: Page) => page.getByTestId('locked');
/** At 10:00, so many days ahead, as the field takes it. */
const at10 = (days: number) => `${toSiteInput(new Date(Date.now() + days * 86_400_000)).slice(0, 10)}T10:00`;

async function set(page: Page, days: number): Promise<void> {
  await chooseFromMenu(page, p.menu);
  await dialog(page).getByLabel(s.at).fill(at10(days));
  await dialog(page).getByRole('button', { name: s.set }).click();
  await expect(dialog(page)).toHaveCount(0);
}

test('a time is set, the entry is read until then, and cancelling opens it again', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const title = `Birtist síðar ${randomBytes(3).toString('hex')}`;
  const { entryId } = await newDemoEvent(page, title);

  await chooseFromMenu(page, p.menu);
  await expect(dialog(page)).toContainText(p.body);
  await dialog(page).getByRole('button', { name: s.set }).click();
  await expect(dialog(page).getByText(s.empty)).toBeVisible();
  await dialog(page).getByLabel(s.at).fill(at10(1));
  await dialog(page).getByRole('button', { name: s.set }).click();
  await expect(dialog(page)).toHaveCount(0);

  await expect(line(page)).toContainText('Birtist á morgun kl. 10:00');
  await expect(locked(page)).toContainText(p.locked);
  await expect(page.locator('#field-title')).toBeDisabled();

  // It is the database that holds it: there after a load, for whoever opens the entry, and on the start page.
  await page.reload();
  await expect(page.locator('#field-title')).toBeDisabled();
  await expect(page.locator('.ed-form [contenteditable="true"]')).toHaveCount(0);
  await page.goto('/t/demo?breytingar=1');
  const row = page.getByRole('region', { name: s.agenda }).getByRole('link', { name: title });
  await expect(row).toHaveAccessibleDescription(/Birtist á morgun kl\. 10:00/);
  // It waits for nobody, so „Bíður þín“ doesn't list it.
  await expect(page.locator('.home-work').getByRole('link', { name: title })).toHaveCount(0);
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/event/${entryId}$`));

  await locked(page).getByRole('button', { name: p.cancel }).click();
  await expect(locked(page)).toHaveCount(0);
  await expect(page.locator('#field-title')).toBeEnabled();
  await page.locator('#field-title').fill(`${title} (2)`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });
  await page.reload();
  await expect(page.locator('#field-title')).toHaveValue(`${title} (2)`);
});

test('a withdrawal can be set to follow it, only after it, and goes with it when it is cancelled', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  await newDemoEvent(page, `Kemur og fer ${randomBytes(3).toString('hex')}`);
  await set(page, 3);
  await chooseFromMenu(page, t.publish.unpublishMenu);
  const question = page.getByTestId('unpublish-dialog');
  await expect(question).toContainText(s.whenLeaves);
  await expect(question.getByRole('radio')).toHaveCount(0);
  await question.getByLabel(s.at).fill(at10(2));
  await question.getByRole('button', { name: s.set }).click();
  await expect(question.getByText(s.afterAppears)).toBeVisible();
  await question.getByLabel(s.at).fill(at10(5));
  await question.getByRole('button', { name: s.set }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByTestId('schedule-line').filter({ visible: true })).toContainText('Fer af vef');
  await expect(locked(page)).toContainText('Færslan á líka að fara af vef');

  await locked(page).getByRole('button', { name: p.cancel }).click();
  await expect(locked(page)).toHaveCount(0);
  await expect(page.getByTestId('schedule-line').filter({ visible: true }).getByRole('button')).toHaveCount(0);
  await page.reload();
  await expect(locked(page)).toHaveCount(0);
  await expect(page.getByTestId('schedule-line').filter({ visible: true }).getByRole('button')).toHaveCount(0);
});

test('taking an entry off the site ends the publication that waits, and says so first', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const title = `Af vef ${randomBytes(3).toString('hex')}`;
  await newDemoEvent(page, title);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, { timeout: 60_000 });
  await page.locator('#field-title').fill(`${title} (2)`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });
  await set(page, 1);
  await expect(line(page)).toContainText('Birtist á morgun kl. 10:00');
  await chooseFromMenu(page, t.publish.unpublishMenu);
  const question = page.getByTestId('unpublish-dialog');
  await expect(question).toContainText(p.endsToo.replace('{when}', 'á morgun kl. 10:00'));
  await question.getByRole('button', { name: t.publish.unpublishConfirmButton }).click();
  await expect(line(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(locked(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#field-title')).toBeEnabled();
  await expect(line(page)).toHaveCount(0);
});

test('a form that was open before the time was set says that the entry is locked, and keeps what was typed', async ({ page, context }) => {
  test.setTimeout(3 * 60_000);
  await newDemoEvent(page, `Tveir í einu ${randomBytes(3).toString('hex')}`);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.locator('#field-title')).toBeEnabled();
  await set(page, 1);
  await other.locator('#field-title').fill('Það sem hinn skrifaði');
  await expect(other.getByText(t.editor.lockedForm.title)).toBeVisible();
  await expect(other.locator('#field-title')).toHaveValue('Það sem hinn skrifaði');
  await page.reload();
  await expect(page.locator('#field-title')).not.toHaveValue('Það sem hinn skrifaði');
});
