// Decision 113.1: an editor sets when an entry leaves the site. In a browser: the question's „Síðar“, the line
// that says what waits, the ways to move it and to cancel it, „Á dagskrá“ on the start page, and the phone. The
// sweep doesn't run under the e2e, so that the time comes and the entry leaves is
// schedules.integration.test.ts's. As editor_demo, with the switch on for this file only.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { toSiteInput } from '../src/lib/icelandic-date';
import { setSwitch } from './support/console-admin';
import { newDemoEvent } from './support/demo-release';
import { chooseFromMenu, untilHydrated } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'scheduled_withdrawal', true));
test.afterAll(() => setSwitch('demo', 'scheduled_withdrawal', false));

const s = t.publish.schedule;
/** Committed: the entry is published, and a time can be set, whatever the demo site has shown by then. */
const PUBLISHED = { timeout: 60_000 };
const question = (page: Page) => page.getByTestId('unpublish-dialog');
const line = (page: Page) => page.getByTestId('schedule-line').filter({ visible: true });
/** At 10:00, so many days ahead, as the field takes it. */
const at10 = (days: number) => `${toSiteInput(new Date(Date.now() + days * 86_400_000)).slice(0, 10)}T10:00`;

async function publishedEvent(page: Page): Promise<{ title: string; slug: string }> {
  const title = `Tímasett ${randomBytes(3).toString('hex')}`;
  const { slug } = await newDemoEvent(page, title);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toHaveCount(0, PUBLISHED);
  await expect(async () => {
    await page.reload();
    await untilHydrated(page, t.entries.bar.more);
    await chooseFromMenu(page, t.publish.unpublishMenu);
    await expect(question(page)).toBeVisible({ timeout: 2_000 });
  }).toPass(PUBLISHED);
  return { title, slug };
}

test('a time is set, moved and cancelled, and waits on the start page meanwhile', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const { title, slug } = await publishedEvent(page);

  // The question asks when; „Núna“ is what it was, and „Síðar“ takes nothing down.
  await expect(question(page).getByRole('radio', { name: s.now })).toBeChecked();
  await expect(question(page).getByRole('button', { name: t.publish.unpublishConfirmButton })).toBeVisible();
  await question(page).getByRole('radio', { name: s.later }).check();
  await expect(question(page).getByRole('button', { name: t.publish.unpublishConfirmButton })).toHaveCount(0);
  const set = question(page).getByRole('button', { name: s.set });
  await set.click();
  await expect(question(page).getByText(s.empty)).toBeVisible();
  const field = question(page).getByLabel(s.at);
  await field.fill(at10(-1));
  await set.click();
  await expect(question(page).getByText(s.past)).toBeVisible();
  await field.fill(at10(1));
  await set.click();
  await expect(question(page)).toHaveCount(0);
  await expect(line(page)).toContainText('Fer af vef á morgun kl. 10:00');

  // It is the database that holds it: there after a load, and on the start page with who set it.
  await page.reload();
  await expect(line(page)).toContainText('Fer af vef á morgun kl. 10:00');
  await page.goto('/t/demo?breytingar=1');
  const agenda = page.getByRole('region', { name: s.agenda });
  const row = agenda.getByRole('link', { name: title });
  await expect(row).toHaveAccessibleDescription(/Fer af vef á morgun kl\. 10:00/);
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/event/${slug}$`));

  // „Breyta tíma“ opens the question at the time there is, and gives the focus back.
  const change = line(page).getByRole('button', { name: s.change });
  await change.click();
  await expect(question(page).getByLabel(s.at)).toHaveValue(at10(1));
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(change).toBeFocused();
  await change.click();
  await question(page).getByLabel(s.at).fill(at10(2));
  await question(page).getByRole('button', { name: s.set }).click();
  await expect(line(page)).not.toContainText('á morgun');

  await line(page).getByRole('button', { name: /^Hætta við að taka/ }).click();
  await expect(line(page).getByRole('button')).toHaveCount(0);
  await page.goto('/t/demo?breytingar=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: title }).filter({ hasText: 'Fer af vef' })).toHaveCount(0);
});

test('on a phone it is said in the foot, and changed and cancelled in „Birting“', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await publishedEvent(page);
  await question(page).getByRole('radio', { name: s.later }).check();
  await question(page).getByLabel(s.at).fill(at10(1));
  await question(page).getByRole('button', { name: s.set }).click();
  await expect(question(page)).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('.bar-dock')).toContainText('Fer af vef á morgun kl. 10:00');
  const opener = page.getByRole('button', { name: new RegExp(`^${t.publish.controls.site}:`) });
  await opener.click();
  const panel = page.getByTestId('publication-panel');
  await panel.getByRole('button', { name: s.change }).click();
  await expect(question(page).getByLabel(s.at)).toHaveValue(at10(1));
  await expect(panel).toHaveCount(0);
  await question(page).getByRole('button', { name: t.publish.cancel, exact: true }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  await panel.getByRole('button', { name: /^Hætta við að taka/ }).click();
  await expect(panel.getByRole('button', { name: s.change })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.bar-dock')).not.toContainText('Fer af vef');
});
