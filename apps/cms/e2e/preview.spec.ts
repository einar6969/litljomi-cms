// M3-12: preview a demo draft through "Forskoða" (spec §7.5), as editor_demo, against the local CMS,
// the local stack and the real demo site (the `demo-site` webServer). The event is published
// first, then its title is changed in the draft: the editor's preview shows the draft on the demo
// site in draft mode, and a normal visitor still gets the published page.
//
// The seeded demo site has a preview URL and secret (seedIntegration, M3-12); demo-site-server.ts
// gives the site the same secret and the local CMS as its preview endpoint. Every URL this file
// reaches is loopback (requireLoopback; the browser context aborts anything else, support/test.ts).
import { randomBytes } from 'node:crypto';
import { parseEntryMarkers } from '@litljomi/cms-sdk/src/parse-markers.ts';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { temporarySlug } from '../src/lib/preview-pages';
import { ensureDemoSite, newDemoEvent, START, TITLE } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { createEvent, pickReference } from './support/editor';
import { requireLoopback } from './support/local';
import { sessionState } from './support/session';
import { expect, newLoopbackContext, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The demo site's page as a visitor without cookies gets it. */
async function visitorPage(path: string): Promise<{ status: number; html: string }> {
  const response = await fetch(requireLoopback(`${DEMO_SITE_URL}${path}`), { redirect: 'manual', cache: 'no-store' });
  return { status: response.status, html: await response.text() };
}

test('Forskoða shows the draft on the demo site in draft mode; visitors keep the published page', async ({ page: editor, browser }) => {
  test.setTimeout(10 * 60_000);
  let page = editor;
  await ensureDemoSite(page);

  const tag = randomBytes(3).toString('hex');
  const published = `Birtur viðburður ${tag}`;
  const draft = `Uppkast viðburðar ${tag}`;
  const { entryId, slug } = await newDemoEvent(page, published);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);

  // A draft change, saved but not published.
  await page.getByLabel(TITLE).fill(draft);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  // Forskoða: token route, then the site's preview route, then the entry's path in draft mode.
  const previewRoute = page.context().waitForEvent('request', (r) => r.url().startsWith(`${DEMO_SITE_URL}/api/cms/preview?`));
  const editorUrl = page.url();
  const newPage = page.context().waitForEvent('page');
  await page.getByRole('button', { name: t.preview.openLabel }).click();
  // The preview opens in a new tab; the editor tab stays on its entry, draft untouched.
  const editorPage = page;
  page = await newPage;
  const routeUrl = new URL((await previewRoute).url());
  expect(routeUrl.searchParams.get('path')).toBe(`/events/${slug}`);
  await page.waitForURL(`${DEMO_SITE_URL}/events/${slug}`);
  expect(editorPage.url()).toBe(editorUrl);
  await expect(editorPage.getByLabel(TITLE)).toHaveValue(draft);
  expect(await page.evaluate(() => window.opener)).toBeNull();
  await expect(page.getByRole('heading', { name: draft })).toBeVisible();
  const previewHtml = await page.content();
  expect(previewHtml).not.toContain(published);
  expect(parseEntryMarkers(previewHtml).map((m) => m.id)).toContain(entryId);
  const cookies = await page.context().cookies(DEMO_SITE_URL);
  const token = cookies.find((c) => c.name === 'cms-preview');
  expect(token?.httpOnly).toBe(true);

  // The open preview follows the draft (decision 96): a later save shows on a reload, on the same token.
  const later = `Seinna uppkast ${tag}`;
  await editorPage.getByLabel(TITLE).fill(later);
  await expect(editorPage.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // Only here: the CMS and the site share the host `localhost`, and so one cookie jar, and Next.js in
  // the CMS clears a draft-mode cookie that isn't its own when it answers the save. Hosted, the two
  // are different hosts and the CMS never gets the site's cookie. It is put back as it was.
  await page.context().addCookies(cookies.filter((c) => c.name === '__prerender_bypass'));
  await page.reload();
  await expect(page.getByRole('heading', { name: later })).toBeVisible();
  expect((await page.context().cookies(DEMO_SITE_URL)).find((c) => c.name === 'cms-preview')?.value).toBe(token?.value);

  // A normal visitor: the published page, unchanged.
  const visitor = await visitorPage(`/events/${slug}`);
  expect(visitor.status).toBe(200);
  expect(visitor.html).toContain(published);
  expect(visitor.html).not.toContain(draft);
  expect(visitor.html).not.toContain(later);
  // And another browser, without the editor's cookies.
  const other = await newLoopbackContext(browser);
  try {
    const otherPage = await other.newPage();
    await otherPage.goto(`${DEMO_SITE_URL}/events/${slug}`);
    await expect(otherPage.getByRole('heading', { name: published })).toBeVisible();
    await expect(otherPage.getByText(new RegExp(escape(draft)))).toHaveCount(0);

    // The preview route refuses a tampered token, and turns no draft mode on.
    const tampered = `${routeUrl.searchParams.get('token') ?? ''}x`;
    const refused = await otherPage.request.get(`${DEMO_SITE_URL}/api/cms/preview?token=${encodeURIComponent(tampered)}&path=%2F`, { maxRedirects: 0 });
    expect(refused.status()).toBe(401);
    expect((await other.cookies(DEMO_SITE_URL)).map((c) => c.name)).not.toContain('__prerender_bypass');
    await otherPage.goto(`${DEMO_SITE_URL}/events/${slug}`);
    await expect(otherPage.getByRole('heading', { name: published })).toBeVisible();
  } finally {
    await other.close();
  }
});

/** Presses `press` and waits for the preview's own tab to be at `path`. */
async function previewAt(page: Page, press: () => Promise<void>, path: string): Promise<Page> {
  const newPage = page.context().waitForEvent('page');
  await press();
  const preview = await newPage;
  await preview.waitForURL(`${DEMO_SITE_URL}${path}`);
  return preview;
}
const forskoda = (page: Page) => () => page.getByRole('button', { name: t.preview.openLabel }).click();

// Decision 117.8: an unfinished draft is previewed with its gaps marked, and is no nearer to being published.
test('an event without a title is previewed at a temporary address, its gap marked, on each of its pages; publishing it is refused', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const entryId = await createEvent(page);
  const place = `Ónefndur staður ${randomBytes(3).toString('hex')}`;
  await page.getByLabel(START).fill('2026-12-01');
  await page.getByLabel('Location').fill(place);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  const mark = t.preview.gap.replace('{reitur}', TITLE);
  const path = `/events/${temporarySlug(entryId)}`;
  const own = await previewAt(page, forskoda(page), path);
  // Not `exact`: a preview's texts end with the invisible mark of their field (click-to-field.spec.ts).
  await expect(own.getByRole('heading', { level: 1, name: mark })).toBeVisible();
  await expect(own.getByText(place)).toBeVisible();
  await own.close();
  // To a visitor there is no such page.
  expect((await visitorPage(path)).status).toBe(404);

  // The other page it is shown on, from the menu beside „Forskoða“.
  await page.getByRole('button', { name: t.preview.otherPages }).click();
  const list = await previewAt(page, () => page.getByRole('menuitem', { name: '/events' }).click(), '/events');
  await expect(list.getByRole('link', { name: mark }).and(list.locator(`[href="${path}"]`))).toBeVisible();
  await list.close();
  expect((await visitorPage('/events')).html).not.toContain(mark);

  // The row holds its buttons at every width, also while a preview opens; the menu's button keeps the focus.
  let answer = () => {};
  await page.route('**/api/preview-token', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fulfill({ status: 500, body: '' });
  });
  for (const width of [1280, 1440, 1024, 375]) {
    await page.setViewportSize({ width, height: 800 });
    const menu = page.getByRole('button', { name: t.preview.otherPages });
    const overflow = () => page.locator('.bar-acts').evaluate((row) => {
      const right = Math.max(...[...row.children].map((child) => child.getBoundingClientRect().right));
      return Math.max(right - row.getBoundingClientRect().right, document.documentElement.scrollWidth - document.documentElement.clientWidth);
    });
    expect(await overflow(), `${width}`).toBeLessThanOrEqual(0.5);
    if (width === 375) {
      const box = (await menu.boundingBox())!;
      expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
    }
    await menu.click();
    await page.getByRole('menuitem', { name: '/events' }).click();
    const opening = page.getByRole('button', { name: t.preview.openingLabel });
    await expect(opening).toHaveText(t.preview.openingShort);
    // The preview's own blank tab is in front: what had the focus in this one is still what has it.
    await expect(menu).toHaveAttribute('aria-disabled', 'true');
    expect(await overflow(), `${width}, opening`).toBeLessThanOrEqual(0.5);
    expect(await menu.evaluate((button) => button === document.activeElement)).toBe(true);
    answer();
    await expect(page.getByRole('alert').filter({ hasText: t.preview.failed })).toBeVisible();
    expect(await menu.evaluate((button) => button === document.activeElement)).toBe(true);
  }
  await page.unroute('**/api/preview-token');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Publishing is as strict as before, and nothing of the mark is in the draft.
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-refusal')).toBeVisible();
  await expect(page.getByLabel(TITLE)).toHaveValue('');
  expect((await visitorPage(path)).status).toBe(404);
});

test('a draft that refers to an entry not on the site is previewed without it', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  await newDemoEvent(page, `Óbirt vísun ${tag}`);
  const { slug } = await newDemoEvent(page, `Vísar á óbirt ${tag}`);
  await pickReference(page, page, 'Related event', `Óbirt vísun ${tag}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const preview = await previewAt(page, forskoda(page), `/events/${slug}`);
  await expect(preview.getByRole('heading', { level: 1, name: `Vísar á óbirt ${tag}` })).toBeVisible();
});

// What no mark can stand for (a date here) is refused. No tab is left open, the editor tab says which
// field, and once the field is fixed the preview opens in a new tab.
test('Forskoða of a draft missing a date opens nothing and names the field; fixed, it opens in a new tab', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  const { slug } = await newDemoEvent(page, `Ófullgert ${tag}`);

  // Remove the required start date; the autosave stores the draft without it.
  await page.getByLabel(START).fill('');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  const open = page.context().pages().length;
  const message = page.getByRole('alert').filter({ hasText: 'Ekki hægt að forskoða' });
  await page.getByRole('button', { name: t.preview.openLabel }).click();
  await expect(message).toHaveText(t.preview.invalid.replace('{reitir}', 'Start date'));
  // A blank tab is opened inside the click and closed again at once: none is left, and none loaded the site.
  await expect.poll(() => page.context().pages().length).toBe(open);
  expect(page.context().pages().some((p) => p.url().startsWith(DEMO_SITE_URL))).toBe(false);

  // Changing the draft clears the message; with the field fixed, the preview opens in a new tab.
  await page.getByLabel(START).fill('2026-12-01');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(message).toHaveCount(0);
  const newPage = page.context().waitForEvent('page');
  await page.getByRole('button', { name: t.preview.openLabel }).click();
  const preview = await newPage;
  await preview.waitForURL(`${DEMO_SITE_URL}/events/${slug}`);
});
