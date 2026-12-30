// A7: live confirmation for content with no page of its own (spec §3.2, §7.4, §7.5), as editor_demo,
// against the local CMS, the local stack and the real demo site on DEMO_SITE_URL (the `demo-site`
// webServer). The demo module's `events-page` singleton has a site integration without a path: it
// is shown, and checked, on the shared `/events` page only. Its title is never text, so it has no
// slug. The `site-info` singleton has no site integration at all: nothing on the site is checked
// for it, so it is delivered but never shown as confirmed.
//
// Every URL this file reaches is loopback (requireLoopback; the browser context aborts anything
// else, support/test.ts): the CMS, the demo site, and the local stack's public delivery bucket.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { parseEntryMarkers } from '@litljomi/cms-sdk/src/parse-markers.ts';
import { t } from '../src/i18n/is';
import { ensureDemoSite } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { CMS_URL, requireLoopback } from './support/local';
import { closeHistory, hasUnpublish, openHistory, unpublishFromBar } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// The demo module's own field labels (an English fixture tenant, decision 37.6).
const INTRO = 'Introduction';
const SITE_NAME = 'Site name';

const state = (page: Page) => page.getByTestId('publish-state');
/** What the newest row of the history says of the site (decision 111). */
const newest = async (page: Page) => (await openHistory(page)).getByTestId('version-state');

/**
 * Opens a demo singleton and returns its entry id. One that has its entry shows the form at the
 * type's own address; the first open creates the entry and moves to the entry's address. Either
 * way the page says which entry it shows (`main[data-entry]`, editor/server/entry-page.tsx).
 */
async function openSingleton(page: Page, type: string): Promise<string> {
  await page.goto(`/t/demo/${type}`);
  const shown = page.locator('main[data-entry]');
  await expect(shown).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(new RegExp(`^${CMS_URL}/t/demo/${type}(/${UUID})?$`));
  const entryId = await shown.getAttribute('data-entry');
  expect(entryId).toMatch(new RegExp(`^${UUID}$`));
  return entryId!;
}

/**
 * The singleton persists between runs: one a run left published is withdrawn first, so this run's
 * publish starts from "not on the site" and its states can be told apart.
 */
async function startUnpublished(page: Page, withdrawn: string): Promise<void> {
  // The page reads the status after load; give it the time to offer „Taka af vef…“ when published.
  await expect(state(page)).not.toHaveText(t.publish.none, { timeout: 3_000 }).catch(() => undefined);
  if (!(await hasUnpublish(page))) return;
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(withdrawn, CONFIRMED);
}

async function sitePage(path: string): Promise<{ status: number; html: string; ids: string[] }> {
  const response = await fetch(requireLoopback(`${DEMO_SITE_URL}${path}`), { redirect: 'manual', cache: 'no-store' });
  const html = await response.text();
  return { status: response.status, html, ids: parseEntryMarkers(html).map((m) => m.id) };
}

test('a singleton shown on a shared page: publish and withdrawal confirmed there, and preview opens it', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  await ensureDemoSite(page);
  const entryId = await openSingleton(page, 'events-page');
  await startUnpublished(page, t.publish.removed);

  // Publish: no slug is asked for, and the marker on /events confirms it.
  const tag = randomBytes(3).toString('hex');
  const published = `Kynning ${tag}`;
  await page.getByLabel(INTRO).fill(published);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  const shown = await sitePage('/events');
  expect(shown.status).toBe(200);
  expect(shown.html).toContain(published);
  expect(shown.ids).toContain(entryId);

  // Preview: a draft change opens on the page that shows it, not the site's home page.
  const draft = `Uppkast kynningar ${tag}`;
  await page.getByLabel(INTRO).fill(draft);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const previewRoute = page.context().waitForEvent('request', (r) => r.url().startsWith(`${DEMO_SITE_URL}/api/cms/preview?`));
  const newTab = page.context().waitForEvent('page');
  await page.getByRole('button', { name: t.preview.open }).click();
  const previewPage = await newTab;
  expect(new URL((await previewRoute).url()).searchParams.get('path')).toBe('/events');
  await previewPage.waitForURL(`${DEMO_SITE_URL}/events`, { timeout: 30_000 });
  await expect(previewPage.getByText(draft)).toBeVisible();
  await previewPage.close();
  expect((await sitePage('/events')).html).not.toContain(draft);

  // Unpublish: confirmed once /events answers 200 without the entry (no 404 is asked of a shared page).
  // The draft change above is saved but not published, so the panel says so (A10), not the tick.
  await page.goto(`/t/demo/events-page/${entryId}`);
  await expect(state(page)).toHaveText(t.publish.changed, CONFIRMED);
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  await expect(await newest(page)).toHaveText(t.editor.history.notOnSite);
  await closeHistory(page);
  const gone = await sitePage('/events');
  expect(gone.status).toBe(200);
  expect(gone.ids).not.toContain(entryId);
  expect(gone.html).not.toContain(published);
});

// TM-10: the layout draws the band, and a layout never holds an entry marker (§7.3); one page proves it for all.
test('the notice band is on every page while it is published, proved on one, and gone from all when withdrawn', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const entryId = await openSingleton(page, 'notice-band');
  await startUnpublished(page, t.publish.removed);

  const text = `Lokað í dag vegna veðurs ${randomBytes(3).toString('hex')}`;
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill(text);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  const [events, partners] = [await sitePage('/events'), await sitePage('/partners')];
  expect(events.html).toContain(text);
  expect(events.ids).toContain(entryId);
  expect(partners.html).toContain(text);
  expect(partners.ids).not.toContain(entryId);

  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  for (const path of ['/events', '/partners']) expect((await sitePage(path)).html).not.toContain(text);
});

test('a singleton with no site integration: published but not confirmed, in words, never the tick', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  await openSingleton(page, 'site-info');
  await startUnpublished(page, t.publish.removedNothingChecked);

  await page.getByLabel(SITE_NAME).fill(`Demó ${randomBytes(3).toString('hex')}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.liveNothingChecked, CONFIRMED);
  await expect(page.getByTestId('pub-site')).toContainText(t.publish.liveNothingCheckedDetail);
  await expect(await newest(page)).toHaveText(t.editor.history.notChecked);
  await closeHistory(page);
  await expect(page.getByText(t.publish.live)).toHaveCount(0);

  // Withdrawn again, so the demo tenant's overview is as other specs expect it; never "Tekið af vef".
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removedNothingChecked, CONFIRMED);
  await expect(await newest(page)).toHaveText(t.publish.controls.notConfirmed);
  await closeHistory(page);
});
