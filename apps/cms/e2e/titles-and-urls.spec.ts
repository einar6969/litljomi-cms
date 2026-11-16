// Browser titles and entry addresses (Einar, 2026-11-16), as editor_demo against the local CMS, the
// local stack and the demo site (see publish.spec.ts). Every page under /t/<tenant> is titled
// `{page} | {tenant} Vefstjórn`; a draft is addressed by its id; once published, by its slug, which
// the database has then locked. The id keeps working, an editor saves at either address, and a slug
// nothing has published names nothing.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The demo tenant has no short name in its module, so its titles use the tenant's own name. */
const titled = (page: string) => `${page} | Demo Vefstjórn`;
const state = (page: Page) => page.getByTestId('publish-state');

test('titles name the page and the tenant; a published entry opens at its slug and at its id', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);

  await page.goto('/t/demo');
  await expect(page).toHaveTitle(titled(t.tenant.home));
  await page.goto('/t/demo/event');
  const listLabel = (await page.getByRole('heading', { level: 1 }).textContent())!.trim();
  await expect(page).toHaveTitle(titled(listLabel));

  // A draft: at its id, titled by its title.
  const title = `Slóð ${randomBytes(3).toString('hex')}`;
  const { entryId, slug } = await newDemoEvent(page, title);
  expect(new URL(page.url()).pathname).toBe(`/t/demo/event/${entryId}`);
  // The title is the saved one when the page loads, like the breadcrumbs: typing does not change it.
  await expect(page).toHaveTitle(titled(t.entries.untitled));
  await page.reload();
  await expect(page).toHaveTitle(titled(title));
  // Never published, its slug names nothing yet.
  expect((await page.goto(`/t/demo/event/${slug}`))?.status()).toBe(404);

  // Published: the list links it at its slug.
  await page.goto(`/t/demo/event/${entryId}`);
  await page.getByRole('button', { name: t.publish.publish }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  await page.goto(`/t/demo/event?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole('link', { name: title })).toHaveAttribute('href', `/t/demo/event/${slug}`);

  // At its slug the form edits the same entry, and the change is saved under its id.
  await page.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(new RegExp(`/t/demo/event/${slug}$`));
  await expect(page).toHaveTitle(titled(title));
  const renamed = `${title} breytt`;
  await page.getByLabel(TITLE).fill(renamed);
  await expect(page.getByRole('status').filter({ hasText: t.editor.saved })).toHaveText(t.editor.saved, SAVED);

  // At its id: the same entry, with the change.
  expect(ID.test(entryId)).toBe(true);
  await page.goto(`/t/demo/event/${entryId}`);
  await expect(page.getByLabel(TITLE)).toHaveValue(renamed);
  await expect(page).toHaveTitle(titled(renamed));

  // The slug stays the entry's address after the title changed; an unknown slug names nothing.
  await page.goto(`/t/demo/event/${slug}`);
  await expect(page.getByLabel(TITLE)).toHaveValue(renamed);
  expect((await page.goto(`/t/demo/event/${slug}-x`))?.status()).toBe(404);
});
