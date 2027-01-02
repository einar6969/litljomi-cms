// Decision 122.6: an editor chooses an event's address before it is first published. In a browser: what the page shows of
// the address as the title changes, the dialog with what it refuses, that the choice stays through saves and a reload, the way
// back to the automatic one, the lock while a time is set, two pages with a choice between them, and that the published address is the chosen one and the
// control is gone. As editor_demo, whose module allows it for events. The rule, in random orders, is
// chosen-address.integration.test.ts's.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { slugify } from '@litljomi/cms-schema/src/slugify.ts';
import { t } from '../src/i18n/is';
import { toSiteInput } from '../src/lib/icelandic-date';
import { setSwitch } from './support/console-admin';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { chooseFromMenu, unpublishFromBar, untilHydrated } from './support/entry-bar';
import { pressTab } from './support/keyboard';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'scheduled_publishing', true));
test.afterAll(() => setSwitch('demo', 'scheduled_publishing', false));

const a = t.address;
const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const some = () => randomBytes(3).toString('hex');
const line = (page: Page) => page.getByTestId('address-line').filter({ visible: true });
const dialog = (page: Page) => page.getByTestId('address-dialog');
const part = (page: Page) => dialog(page).getByLabel(a.part);
const open = (page: Page) => line(page).getByRole('button', { name: a.change }).click();
const save = (page: Page) => dialog(page).getByRole('button', { name: a.save }).click();
const shows = (page: Page, slug: string) => expect(line(page)).toContainText(new RegExp(`/events/${slug}(?![a-z0-9-])`));
async function retitle(page: Page, title: string): Promise<void> {
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/event/'));
  await page.locator('#field-title').fill(title);
  await answered;
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
}

test('the address follows the title until one is chosen, which then stays; and given up it follows again', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const run = some();
  await newDemoEvent(page, `Vorhátíð ${run}`);
  await shows(page, `vorhatid-${run}`);
  await retitle(page, `Sumarhátíð ${run}`);
  await shows(page, `sumarhatid-${run}`);

  // By the keyboard alone: the field has the focus, Enter saves, and the focus goes back to the button.
  await line(page).getByRole('button', { name: a.change }).focus();
  await page.keyboard.press('Enter');
  await expect(part(page)).toBeFocused();
  await expect(part(page)).toHaveValue(`sumarhatid-${run}`);
  await expect(dialog(page)).toContainText(a.follows);
  await expect(part(page)).toHaveAccessibleDescription(new RegExp(a.last));
  await part(page).fill(`Þjóðhátíð í Höfn ${run}!`);
  await expect(page.getByTestId('address-whole')).toContainText(`/events/thjodhatid-i-hofn-${run}`);
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await shows(page, `thjodhatid-i-hofn-${run}`);
  await expect(line(page).getByRole('button', { name: a.change })).toBeFocused();
  await expect(page.getByTestId('address-said')).toHaveText(a.chosenSaid);

  await retitle(page, `Haustfagnaður ${run}`);
  await shows(page, `thjodhatid-i-hofn-${run}`);
  await page.reload();
  await shows(page, `thjodhatid-i-hofn-${run}`);

  await open(page);
  await expect(dialog(page)).toContainText(a.chosen);
  await dialog(page).getByRole('button', { name: a.automatic }).click();
  await expect(dialog(page)).toHaveCount(0);
  await shows(page, `haustfagnadur-${run}`);
  await retitle(page, `Vetrarhátíð ${run}`);
  await shows(page, `vetrarhatid-${run}`);
});

test('a taken address is refused and another can be written; nothing typed is no address; Escape changes nothing', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const run = some();
  await newDemoEvent(page, `Fyrri ${run}`);
  await newDemoEvent(page, `Seinni ${run}`);
  await open(page);
  await part(page).fill(`Fyrri ${run}`);
  await save(page);
  await expect(dialog(page).getByRole('alert')).toHaveText(a.taken);
  await expect(part(page)).toHaveAccessibleDescription(new RegExp(a.taken.replace('.', '\\.')));
  await part(page).fill('?!');
  await expect(page.getByTestId('address-whole')).toHaveCount(0);
  await save(page);
  await expect(dialog(page).getByRole('alert')).toHaveText(a.empty);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await shows(page, `seinni-${run}`);
});

test('the control is there once a new event is made, and fits a phone, in „Birting“', async ({ page }) => {
  const run = some();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/t/demo/event/_new');
  const sheet = page.getByTestId('publication-panel');
  const summary = page.getByRole('button', { name: new RegExp(`^${t.publish.controls.site}:`) });
  await expect(page.getByTestId('address-line')).toHaveCount(0);
  await expect(async () => {
    await page.locator('#field-title').fill(`Nýr viðburður ${run}`);
    await expect(page).toHaveURL(/\/event\/[0-9a-f-]{36}$/, { timeout: 5_000 });
  }).toPass();
  await summary.click();
  await expect(sheet.getByTestId('address-line')).toContainText(`/events/nyr-vidburdur-${run}`);
  await sheet.getByRole('button', { name: a.change }).click();
  await expect(sheet).toHaveCount(0);
  await part(page).fill(`${'mjog-long-slod-'.repeat(8)}${run}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  // Every control of the dialog is reached by Tab.
  const met: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await pressTab(page);
    met.push(await page.evaluate(() => (document.activeElement?.textContent || document.activeElement?.getAttribute('aria-label')) ?? ''));
  }
  expect(met).toEqual(expect.arrayContaining([t.publish.cancel, a.save]));
});

test('while a time is set the address stands still, and cancelling frees it', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const run = some();
  await newDemoEvent(page, `Læst ${run}`);
  await chooseFromMenu(page, t.publish.schedule.publish.menu);
  const later = page.getByTestId('publish-later-dialog');
  await later.getByLabel(t.publish.schedule.at).fill(`${toSiteInput(new Date(Date.now() + 86_400_000)).slice(0, 10)}T10:00`);
  await later.getByRole('button', { name: t.publish.schedule.set }).click();
  await expect(later).toHaveCount(0);
  await shows(page, `laest-${run}`);
  await expect(line(page).getByRole('button', { name: a.change })).toBeDisabled();
  await page.getByTestId('locked').getByRole('button', { name: t.publish.schedule.publish.cancel }).click();
  await expect(line(page).getByRole('button', { name: a.change })).toBeEnabled();
});

test('a page that shows an older address publishes nothing and sets no time, says so, and shows the current one', async ({ page, context }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const run = some();
  await newDemoEvent(page, `Samhliða ${run}`);
  const other = await context.newPage();
  await other.goto(page.url());
  await untilHydrated(other);
  const choose = async (words: string) => {
    await open(other);
    await part(other).fill(words);
    await save(other);
    await expect(dialog(other)).toHaveCount(0);
  };
  const birta = page.getByRole('button', { name: t.publish.publish, exact: true });

  await choose(`Valin ${run}`);
  await shows(page, `samhlida-${run}`);
  await birta.click();
  await expect(page.getByText(a.changedPublish).filter({ visible: true })).toBeVisible();
  await shows(page, `valin-${run}`);
  await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.controls.neverPublished);

  await choose(`Aftur ${run}`);
  await chooseFromMenu(page, t.publish.schedule.publish.menu);
  const later = page.getByTestId('publish-later-dialog');
  await later.getByLabel(t.publish.schedule.at).fill(`${toSiteInput(new Date(Date.now() + 86_400_000)).slice(0, 10)}T10:00`);
  await later.getByRole('button', { name: t.publish.schedule.set }).click();
  await expect(later.getByRole('alert')).toHaveText(a.changedSchedule);
  await later.getByRole('button', { name: t.publish.cancel, exact: true }).click();
  await expect(page.getByTestId('locked')).toHaveCount(0);
  await shows(page, `aftur-${run}`);

  // Seen now, and with a title typed on the way: published at it.
  await page.locator('#field-title').fill(`Samhliða og breytt ${run}`);
  await birta.click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  expect((await fetch(`${DEMO_SITE_URL}/events/aftur-${run}`)).status).toBe(200);
});

test('a title typed and „Birta“ pressed at once: published at that title’s address, which the page showed first', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const run = some();
  await newDemoEvent(page, `Fyrst ${run}`);
  await shows(page, `fyrst-${run}`);
  await page.locator('#field-title').fill(`Svo strax ${run}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await shows(page, `svo-strax-${run}`);
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  expect((await fetch(`${DEMO_SITE_URL}/events/svo-strax-${run}`)).status).toBe(200);
});

test('published at the chosen address, the control is gone for good; the page answers there', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const run = some();
  const { slug } = await newDemoEvent(page, `Opnunarhátíð ${run}`);
  await open(page);
  await part(page).fill(`Opnun ${run}`);
  await save(page);
  await shows(page, `opnun-${run}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  await expect(page.getByTestId('address-line')).toHaveCount(0);
  expect((await fetch(`${DEMO_SITE_URL}/events/${slugify(`Opnun ${run}`)}`)).status).toBe(200);
  expect((await fetch(`${DEMO_SITE_URL}/events/${slug}`)).status).toBe(404);
  await page.reload();
  await expect(page.getByTestId('pub-site').first()).toBeVisible();
  await expect(page.getByTestId('address-line')).toHaveCount(0);

  await unpublishFromBar(page);
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.removed, CONFIRMED);
  await expect(page.getByTestId('address-line')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('pub-site').first()).toBeVisible();
  await expect(page.getByTestId('address-line')).toHaveCount(0);
});
