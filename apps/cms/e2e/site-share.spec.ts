// ST-02 (Phase V, increment 1): once the site has confirmed a publication, the entry's address is
// offered where the confirmation is said, the site line: „Afrita slóð“ and „Deila“. As editor_demo
// against the local CMS, the local stack and the demo site (see publish.spec.ts for the worker and
// site setup). Chromium only: clipboard permissions are granted by name there alone, and the system's
// share sheet cannot be driven in any engine, so what the page hands it is recorded in its place.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { unpublishFromBar } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const c = t.publish.controls;
const state = (page: Page) => page.getByTestId('publish-state');
const more = (page: Page) => page.getByRole('button', { name: t.entries.bar.more });

test('the confirmed site line offers „Afrita slóð“ and „Deila“, and „Meira“ beside it no second „Afrita slóð“', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Clipboard permissions are granted by name in Chromium alone.');
  test.setTimeout(10 * 60_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.defineProperty(window, '__shared', { value: shared });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: unknown) => void shared.push(data) });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  });
  const shared = () => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared);

  await ensureDemoSite(page);
  const title = `Deilt ${randomBytes(3).toString('hex')}`;
  const { slug } = await newDemoEvent(page, title);
  const address = `${DEMO_SITE_URL}/events/${slug}`;
  // The column's site line, from 1280 px (the default viewport).
  const line = page.getByTestId('pub-site').first();
  const copy = line.getByRole('button', { name: t.entries.copyLink });
  const share = line.getByRole('button', { name: c.share });

  // A draft, and a publication on its way: nothing to copy or share before the site's proof.
  await expect(copy).toHaveCount(0);
  await expect(share).toHaveCount(0);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  await expect(line.locator('.pub-mark')).toHaveText(c.confirmed);

  // Confirmed: both, quiet, without a reload. The view keeps one action and no filled button.
  await expect(copy).toBeVisible();
  await expect(share).toBeVisible();
  await expect(copy).toHaveClass(/btn-quiet/);
  await expect(share).toHaveClass(/btn-quiet/);
  await expect(page.locator('.bar .btn-go:visible, .bar .btn-ink:visible')).toHaveCount(0);

  // „Afrita slóð“ copies the entry's own address and says so in the button for a moment.
  await copy.click();
  await expect(line.getByRole('button', { name: t.entries.linkCopied })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await expect(copy).toBeVisible({ timeout: 5_000 });

  // „Deila“ hands the browser the address with the entry's title.
  await share.click();
  await expect.poll(shared).toEqual([{ title, url: address }]);

  // In the column the same action is not offered a second time under „Meira“.
  await more(page).click();
  await expect(page.getByRole('menuitem', { name: t.publish.unpublishMenu })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: t.entries.copyLink })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Below 1280 px the lines are behind the pill: „Meira“ keeps its „Afrita slóð“, and „Birting“ has both.
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(copy).toBeHidden();
  await more(page).click();
  await expect(page.getByRole('menuitem', { name: t.entries.copyLink })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `${t.publish.heading}: ${c.pill.onSite}` }).click();
  const panel = page.getByTestId('publication-panel');
  await expect(panel.getByRole('button', { name: t.entries.copyLink })).toBeVisible();
  await expect(panel.getByRole('button', { name: c.share })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // On a phone the sheet has them, inside the screen, and the pinned foot keeps its one button.
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('.bar-dock').getByRole('button')).toHaveCount(1);
  await page.locator('.bar-dock').getByRole('button').click();
  await expect(panel.getByRole('button', { name: t.entries.copyLink })).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole('button', { name: c.share })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });

  // An edit that waits changes nothing of what the site has confirmed: the address is still offered.
  await page.getByLabel(TITLE).fill(`${title}, breytt`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.changed);
  await expect(copy).toBeVisible();

  // Taken off the site: nothing to copy or share. (Also so later specs do not see the entry.)
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  await expect(copy).toHaveCount(0);
  await expect(share).toHaveCount(0);
});

test('where the browser cannot share, only „Afrita slóð“ is offered', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await ensureDemoSite(page);
  await newDemoEvent(page, `Ódeilt ${randomBytes(3).toString('hex')}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  const line = page.getByTestId('pub-site').first();
  await expect(line.getByRole('button', { name: t.entries.copyLink })).toBeVisible();
  await expect(line.getByRole('button', { name: c.share })).toHaveCount(0);
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
});
