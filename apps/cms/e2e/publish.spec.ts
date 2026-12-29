// Task 25: publish, unpublish and the verified status, as editor_demo (the session saved by the
// editor-session setup project), against the local CMS, the local stack and the real demo site on
// DEMO_SITE_URL (started by the `demo-site` webServer, demo-site-server.ts). The worker runs in the
// CMS: the editor's action triggers it through CMS_PUBLIC_URL with CMS_INTERNAL_SECRET (both set on
// the CMS webServer), and it notifies and live-checks the demo site.
//
// Every URL this file reaches is loopback (requireLoopback; the browser context aborts anything
// else, support/test.ts): the CMS, the demo site, and the local stack's public delivery bucket.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { parseEntryMarkers } from '@litljomi/cms-sdk/src/parse-markers.ts';
import { t } from '../src/i18n/is';
import { formatDayMonth } from '../src/lib/icelandic-date';
import { demoPointer, ensureDemoSite, getJson, newDemoEvent, TITLE } from './support/demo-release';
import { DEMO_DELIVERY_BASE_URL, DEMO_SITE_URL } from './support/demo-site';
import { setSendAgain } from './support/console-admin';
import { requireLoopback } from './support/local';
import { sessionState } from './support/session';
import { closeHistory, hasUnpublish, openHistory, unpublishFromBar } from './support/entry-bar';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A state on the way to live, or live already (the worker may be faster than the 2 s poll). */
const ON_THE_WAY = new RegExp(`^(${[t.publish.inProgress, t.publish.revalidated, t.publish.live].map(escape).join('|')})$`);

type Bundle = { entries: Record<string, Array<{ id: string; slug: string | null; contentHash: string }>> };

/** The content hash the demo tenant's current release gives the entry, or null when it is absent. */
async function currentHash(entryId: string): Promise<string | null> {
  const p = await demoPointer();
  if (!p) return null;
  const bundle = await getJson<Bundle>(`${DEMO_DELIVERY_BASE_URL}/demo/${p.bundle}`);
  return bundle?.entries['event']?.find((e) => e.id === entryId)?.contentHash ?? null;
}

async function sitePage(path: string): Promise<{ status: number; markers: { id: string; hash: string }[] }> {
  const response = await fetch(requireLoopback(`${DEMO_SITE_URL}${path}`), { redirect: 'manual', cache: 'no-store' });
  return { status: response.status, markers: parseEntryMarkers(await response.text()) };
}

const state = (page: Page) => page.getByTestId('publish-state');
// Stage 6, B.2: the column's two lines from 1280 px (the default viewport), the one action, and
// „Reyna aftur“, which the local stack never offers: its switch `send_again` has no row here.
const c = t.publish.controls;
const site = (page: Page) => page.getByTestId('pub-site').first();
const draft = (page: Page) => page.getByTestId('pub-draft').first();
const birta = (page: Page) => page.getByRole('button', { name: t.publish.publish, exact: true });
const openOnSite = (page: Page) => page.getByRole('link', { name: c.open });
const retry = (page: Page) => page.getByRole('button', { name: c.retry });

test('publish, edit and republish, then unpublish a demo event, each confirmed on the demo site', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  // The `demo-release` setup project has done this already; here it only confirms the site is up.
  await ensureDemoSite(page);

  // Publish: the states progress to "Birt á vef ✓".
  const { entryId, slug } = await newDemoEvent(page, `Viðburður ${randomBytes(3).toString('hex')}`);
  await expect(state(page)).toHaveText(t.publish.none);
  await expect(site(page)).toContainText(c.notOnSite);
  await expect(draft(page)).toContainText(c.neverPublished);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(ON_THE_WAY);
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  // Confirmed and nothing to publish: „Staðfest“, „Engar óbirtar breytingar“, and „Opna á vef“ in
  // „Birta“'s place, in a new tab, to the entry on its site: its address read again once the first
  // publish locked the slug.
  await expect(site(page).locator('.pub-mark')).toHaveText(c.confirmed);
  await expect(site(page)).toContainText(c.version.replace('{when}', formatDayMonth(new Date())));
  await expect(draft(page)).toContainText(c.noChanges);
  await expect(birta(page)).toHaveCount(0);
  await expect(openOnSite(page)).toHaveAttribute('href', `${DEMO_SITE_URL}/events/${slug}`);
  await expect(openOnSite(page)).toHaveAttribute('target', '_blank');
  await expect(retry(page)).toHaveCount(0);
  // The history, read again once the publish settled, lists it as the one on the site (no reload).
  const firstHistory = await openHistory(page);
  await expect(firstHistory.getByTestId('revision')).toHaveCount(1);
  await expect(firstHistory.getByTestId('revision')).toContainText(t.editor.history.current);
  await closeHistory(page);
  const firstHash = await currentHash(entryId);
  expect(firstHash).toMatch(/^[0-9a-f]{64}$/);
  const first = await sitePage(`/events/${slug}`);
  expect(first.status).toBe(200);
  expect(first.markers).toContainEqual({ id: entryId, hash: firstHash });

  // Edit and republish: confirmed against the new hash.
  await page.getByLabel(TITLE).fill(`Breyttur viðburður ${randomBytes(3).toString('hex')}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // The draft now differs: the site's line stays confirmed, the draft's says so, and „Birta“ is back.
  await expect(draft(page)).toContainText(t.publish.changed);
  await expect(site(page).locator('.pub-mark')).toHaveText(c.confirmed);
  await expect(openOnSite(page)).toHaveCount(0);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).not.toHaveText(t.publish.live);
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  const secondHash = await currentHash(entryId);
  expect(secondHash).toMatch(/^[0-9a-f]{64}$/);
  expect(secondHash).not.toBe(firstHash);
  const second = await sitePage(`/events/${slug}`);
  expect(second.markers).toContainEqual({ id: entryId, hash: secondHash });
  expect(second.markers).not.toContainEqual({ id: entryId, hash: firstHash });

  // M5-01: a second panel, opened before the withdrawal, goes stale.
  const stale = await page.context().newPage();
  // The panel opens with the status the page read on the server; it is stale only once its own
  // first read has answered (and found the state final), so the test waits for that read.
  const staleRead = stale.waitForResponse((response) => response.url().includes('/rest/v1/publication_status'));
  await stale.goto(page.url());
  await staleRead;
  await expect(state(stale)).toHaveText(t.publish.live, CONFIRMED);
  await expect(openOnSite(stale)).toHaveAttribute('href', `${DEMO_SITE_URL}/events/${slug}`);

  // Unpublish: "Tekið af vef".
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  const afterRemoval = await openHistory(page);
  // Read again after the unpublish settled: it is the newest row, and nothing is „Á vefnum núna“ any more.
  await expect(afterRemoval.getByTestId('revision')).toHaveCount(3);
  await expect(afterRemoval.getByTestId('revision').first()).toContainText(t.editor.history.withdrawn);
  await expect(afterRemoval.getByTestId('version-state')).toHaveText(t.editor.history.notOnSite);
  await expect(afterRemoval.getByText(t.editor.history.current, { exact: true })).toHaveCount(0);
  await closeHistory(page);
  expect(await currentHash(entryId)).toBeNull();
  const gone = await sitePage(`/events/${slug}`);
  expect(gone.status).toBe(404);
  expect(gone.markers.map((m) => m.id)).not.toContain(entryId);
  expect(await hasUnpublish(page)).toBe(false);
  await expect(site(page)).toContainText(`${t.publish.removed} ${t.overview.today}`);
  await expect(draft(page)).toContainText(t.publish.none);
  await expect(birta(page)).toHaveCount(1);
  await expect(retry(page)).toHaveCount(0);

  // The stale panel's unpublish is a plain refusal; the entry's status does not change.
  await unpublishFromBar(stale);
  // (Next.js's own route announcer is also an alert, so the notice is picked by its text.)
  await expect(stale.getByRole('alert').filter({ hasText: t.publish.notPublished })).toBeVisible();
  await page.reload();
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  await stale.close();
});

test("a phone's foot: one line about the site and the action, and „Birting“ as a sheet with both lines", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await ensureDemoSite(page);
  await newDemoEvent(page, `Viðburður ${randomBytes(3).toString('hex')}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  await page.setViewportSize({ width: 375, height: 812 });

  // Nothing to do: one row, the line and „Opna á vef“ as an icon; the pill says „Á vef“.
  const line = page.getByRole('button', { name: new RegExp(`^${escape(c.site)}: ${escape(t.overview.today)}`) });
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(line).toContainText(c.confirmed);
  await expect(page.getByRole('button', { name: `${t.publish.heading}: ${c.pill.onSite}` })).toBeVisible();
  const icon = page.locator('.bar-dock').getByRole('link', { name: c.open });
  await expect(icon).toBeInViewport({ ratio: 1 });
  expect((await icon.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await expect(page.locator('.bar-dock').getByRole('button')).toHaveCount(1);
  await expect(retry(page)).toHaveCount(0);

  // The line opens „Birting“: a sheet at the bottom with both lines and „Fyrri útgáfur“; the focus
  // is in it, Escape closes it, and the focus goes back to the line.
  await line.click();
  const sheet = page.getByTestId('publication-panel');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: t.publish.heading })).toBeVisible();
  await expect(sheet.getByTestId('pub-site')).toContainText(c.confirmed);
  await expect(sheet.getByTestId('pub-draft')).toContainText(c.noChanges);
  await expect(sheet.getByRole('link', { name: c.open })).toBeVisible();
  // At the foot of the screen, once it has slid in.
  await expect.poll(async () => sheet.evaluate((dialog) => Math.round(dialog.getBoundingClientRect().bottom))).toBe(812);
  expect(await sheet.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(line).toBeFocused();

  // An edit: the foot gets „Forskoða“ and „Birta“ under the line, and the sheet says so.
  await page.getByLabel(TITLE).fill(`Breyttur viðburður ${randomBytes(3).toString('hex')}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(birta(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: t.preview.openLabel })).toBeInViewport({ ratio: 1 });
  await expect(icon).toHaveCount(0);
  await expect(page.getByRole('button', { name: `${t.publish.heading}: ${c.pill.changed}` })).toBeVisible();
  await line.focus();
  await page.keyboard.press('Enter');
  await expect(sheet.getByTestId('pub-draft')).toContainText(t.publish.changed);
  // From the sheet to the history; closing that gives the focus back to the line too.
  await sheet.getByRole('button', { name: t.editor.history.title }).click();
  await expect(page.getByTestId('history-panel')).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('history-panel')).toBeHidden();
  await expect(line).toBeFocused();
  // Nothing at 375 px scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("„Reyna aftur“ only where the system gave up on a delivery: hidden with the switch off, a send again with it on", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await ensureDemoSite(page);
  await newDemoEvent(page, `Viðburður ${randomBytes(3).toString('hex')}`);
  const asked = Date.now();
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  // The site gave up on it: the status the page reads says what 24 hours of failed checks leave
  // (retries exhausted, the site not confirmed). Only the browser's read is changed; nothing on the stack.
  const gaveUp = async () =>
    page.route('**/rest/v1/publication_status*', async (route) => {
      const response = await route.fetch();
      const read = (await response.json()) as Record<string, unknown> | Record<string, unknown>[];
      const gone = (r: Record<string, unknown>) => ({ ...r, sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true, live_retrying: false });
      await route.fulfill({ response, json: Array.isArray(read) ? read.map(gone) : gone(read) });
    });
  try {
    await gaveUp();
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.deliveryFailed, CONFIRMED);
    await expect(site(page).locator('.pub-mark')).toHaveText(c.notConfirmed);
    await expect(site(page)).toContainText(c.exhaustedDetail);
    await expect(retry(page)).toHaveCount(0);

    await setSendAgain(true);
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.deliveryFailed, CONFIRMED);
    const again = site(page).getByRole('button', { name: c.retry });
    await expect(again).toBeVisible();
    // OB-05: where the button stands, the sentence that the system gave up names it.
    await expect(site(page)).toContainText(c.exhaustedRetryDetail);
    // The database takes a send again five seconds after the entry's newest request at the earliest
    // (20261221110000_send_again_dating.sql): that publish was asked at `asked`.
    const wait = asked + 6_000 - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    // From here the page reads the real status: the send again goes out and is proven.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await again.click();
    await expect(state(page)).toHaveText(ON_THE_WAY);
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await expect(page.getByText(t.publish.requestFailed)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await setSendAgain(false);
  }
});
