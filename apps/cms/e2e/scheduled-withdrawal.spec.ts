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
import { chooseFromMenu, hasUnpublish, unpublishFromBar, untilHydrated } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'scheduled_withdrawal', true));
test.afterAll(() => setSwitch('demo', 'scheduled_withdrawal', false));

const s = t.publish.schedule;
/** The demo site has shown it. */
const PUBLISHED = { timeout: 60_000 };
const question = (page: Page) => page.getByTestId('unpublish-dialog');
const line = (page: Page) => page.getByTestId('schedule-line').filter({ visible: true });
/** At 10:00, so many days ahead, as the field takes it. */
const at10 = (days: number) => `${toSiteInput(new Date(Date.now() + days * 86_400_000)).slice(0, 10)}T10:00`;

async function publishedEvent(page: Page): Promise<{ title: string; slug: string }> {
  const title = `Tímasett ${randomBytes(3).toString('hex')}`;
  const { slug } = await newDemoEvent(page, title);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  // Not „Birta“ gone, which the press itself does: a page reloaded then may take the request with it.
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, PUBLISHED);
  await page.reload();
  await untilHydrated(page, t.entries.bar.more);
  await chooseFromMenu(page, t.publish.unpublishMenu);
  await expect(question(page)).toBeVisible();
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

test('where the bar is over the form it is said under it, and changed and cancelled there', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await publishedEvent(page);
  const under = page.getByTestId('schedule-line-under');
  await page.setViewportSize({ width: 1024, height: 768 });
  await question(page).getByRole('radio', { name: s.later }).check();
  await question(page).getByLabel(s.at).fill(at10(1));
  await question(page).getByRole('button', { name: s.set }).click();
  await expect(question(page)).toHaveCount(0);

  // At every width it is in view once: under the bar, in the column, or in the foot.
  await expect(under).toContainText('Fer af vef á morgun kl. 10:00');
  await expect(line(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1279, height: 800 });
  await expect(under).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(under).toBeHidden();
  await expect(line(page)).toHaveCount(1);
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(under).toBeHidden();
  await expect(page.locator('.bar-dock')).toContainText('Fer af vef á morgun kl. 10:00');

  await page.setViewportSize({ width: 1100, height: 800 });
  const change = under.getByRole('button', { name: s.change });
  await change.click();
  await expect(question(page).getByLabel(s.at)).toHaveValue(at10(1));
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(change).toBeFocused();
  await under.getByRole('button', { name: /^Hætta við að taka/ }).click();
  await expect(under.getByRole('button')).toHaveCount(0);
  // Empty, it takes no room, and the focus it had is not lost.
  await expect(under).toBeFocused();
  await expect(under).toHaveCSS('position', 'absolute');
});

test('a single page, which has no publishing column, says it under the bar at every width from 1024 px', async ({ page }) => {
  test.setTimeout(6 * 60_000);
  const state = page.getByTestId('publish-state');
  // No site shows this page, so a publish and a withdrawal of it are never confirmed (shared-page.spec.ts).
  const withdraw = async () => {
    await unpublishFromBar(page);
    await expect(state).toHaveText(t.publish.removedNothingChecked, PUBLISHED);
  };
  await page.goto('/t/demo/site-info');
  await untilHydrated(page, t.entries.bar.more);
  if (await hasUnpublish(page)) await withdraw();
  await page.getByLabel('Site name').fill(`Demó ${randomBytes(3).toString('hex')}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state).toHaveText(t.publish.liveNothingChecked, PUBLISHED);

  await chooseFromMenu(page, t.publish.unpublishMenu);
  await question(page).getByRole('radio', { name: s.later }).check();
  await question(page).getByLabel(s.at).fill(at10(1));
  await question(page).getByRole('button', { name: s.set }).click();
  await expect(question(page)).toHaveCount(0);
  const under = page.getByTestId('schedule-line-under');
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(under).toBeInViewport();
    await expect(under).toContainText('Fer af vef á morgun kl. 10:00');
    await expect(line(page)).toHaveCount(0);
  }
  await under.getByRole('button', { name: /^Hætta við að taka/ }).click();
  await expect(under.getByRole('button')).toHaveCount(0);
  // As the other specs expect the demo tenant to be.
  await withdraw();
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
