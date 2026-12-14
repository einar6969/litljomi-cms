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
import { demoPointer, ensureDemoSite, getJson, newDemoEvent, TITLE } from './support/demo-release';
import { DEMO_DELIVERY_BASE_URL, DEMO_SITE_URL } from './support/demo-site';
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

test('publish, edit and republish, then unpublish a demo event, each confirmed on the demo site', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  // The `demo-release` setup project has done this already; here it only confirms the site is up.
  await ensureDemoSite(page);

  // Publish: the states progress to "Birt á vef ✓".
  const { entryId, slug } = await newDemoEvent(page, `Viðburður ${randomBytes(3).toString('hex')}`);
  await expect(state(page)).toHaveText(t.publish.none);
  await page.getByRole('button', { name: t.publish.publish }).click();
  await expect(state(page)).toHaveText(ON_THE_WAY);
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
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
  await page.getByRole('button', { name: t.publish.publish }).click();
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

  // Unpublish: "Tekið af vef", and its detail promises nothing about caches.
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  const afterRemoval = await openHistory(page);
  await expect(afterRemoval.getByTestId('publish-detail')).toHaveText(t.publish.removedDetail);
  // Read again after the unpublish settled: nothing is „Á vefnum núna“ any more.
  await expect(afterRemoval.getByTestId('revision')).toHaveCount(2);
  await expect(afterRemoval.getByText(t.editor.history.current)).toHaveCount(0);
  await closeHistory(page);
  expect(await currentHash(entryId)).toBeNull();
  const gone = await sitePage(`/events/${slug}`);
  expect(gone.status).toBe(404);
  expect(gone.markers.map((m) => m.id)).not.toContain(entryId);
  expect(await hasUnpublish(page)).toBe(false);

  // The stale panel's unpublish is a plain refusal; the entry's status does not change.
  await unpublishFromBar(stale);
  // (Next.js's own route announcer is also an alert, so the notice is picked by its text.)
  await expect(stale.getByRole('alert').filter({ hasText: t.publish.notPublished })).toBeVisible();
  await page.reload();
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  await stale.close();
});
