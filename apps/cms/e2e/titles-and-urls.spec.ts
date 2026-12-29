// Browser titles (Einar, 2026-12-28) and entry addresses (Einar, 2026-11-16), as editor_demo against
// the local CMS, the local stack and the demo site (see publish.spec.ts). Every page is titled
// `{page} | Vefstjórn`, and an entry's title follows it as it is saved; a draft is addressed by its
// id; once published, by its slug, which the database has then locked. The id keeps working, an editor saves at either address, and a slug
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

const titled = (page: string) => `${page} | Vefstjórn`;
const state = (page: Page) => page.getByTestId('publish-state');

test('titles name the page; a published entry opens at its slug and at its id', async ({ page }) => {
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
  // The entry was made without a title: the tab has followed it since it was saved, with no reload.
  await expect(page).toHaveTitle(titled(title));
  await page.reload();
  await expect(page).toHaveTitle(titled(title));
  // Never published, its slug names nothing yet.
  expect((await page.goto(`/t/demo/event/${slug}`))?.status()).toBe(404);

  // Published: the list links it at its slug.
  await page.goto(`/t/demo/event/${entryId}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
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

  // The tab says the new title at once, and the list its own name after a click there. The browser's
  // Back reads the entry again, and the tab then says its title as it is now.
  await expect(page).toHaveTitle(titled(renamed));
  await page.getByRole('link', { name: t.entries.back }).click();
  await expect(page).toHaveTitle(titled(listLabel));
  await page.goBack();
  await expect(page.getByLabel(TITLE)).toHaveValue(renamed);
  await expect(page).toHaveTitle(titled(renamed));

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

// Another new entry right after one that was named has the same title from the server as the last one
// had, „Án titils“: it must not be left with the last one's name.
test('a new entry after a named one starts untitled in the tab', async ({ page }) => {
  await newDemoEvent(page, `Fyrri ${randomBytes(3).toString('hex')}`);
  await expect(page).toHaveTitle(/^Fyrri .* \| Vefstjórn$/);
  await page.getByRole('link', { name: t.entries.back }).click();
  await expect(page).not.toHaveTitle(/^Fyrri/);
  await page.getByRole('button', { name: 'New event' }).click();
  await expect(page).toHaveURL(/\/t\/demo\/event\/[0-9a-f-]{36}$/);
  await expect(page).toHaveTitle(titled(t.entries.untitled));
});

// The search leads to the same entry without the query a restore leaves in the address: the form stays
// and Next.js mounts the page's own title again. The next save is still what the tab says.
test('the tab goes on following an entry reached again through the search', async ({ page }) => {
  const name = `Leit ${randomBytes(4).toString('hex')}`;
  const { entryId } = await newDemoEvent(page, name);
  await page.goto(`/t/demo/event/${entryId}?restored=x`);
  await page.getByLabel(TITLE).fill(`${name} tvö`);
  await expect(page).toHaveTitle(titled(`${name} tvö`), SAVED);

  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByTestId('search-palette');
  await palette.getByRole('combobox', { name: t.search.label }).fill(name);
  await palette.getByRole('option').filter({ hasText: name }).click();
  await expect(page).toHaveURL(new RegExp(`/t/demo/event/${entryId}$`));
  await expect(palette).toHaveCount(0);

  await page.getByLabel(TITLE).fill(`${name} þrjú`);
  await expect(page).toHaveTitle(titled(`${name} þrjú`), SAVED);
});

test('pages that name nothing say so', async ({ page }) => {
  for (const path of ['/t/demo/engin-gerd', '/t/enginn', '/t/demo/event/engin-faersla', '/console']) {
    expect((await page.goto(path))?.status(), path).toBe(404);
    await expect(page, path).toHaveTitle(titled(t.notFound.title));
  }
});

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the sign-in pages are named by their headings', async ({ page }) => {
    for (const [path, title] of [
      ['/login', t.login.title],
      ['/login/forgot', t.forgot.title],
      ['/auth/confirm?token_hash=x&type=recovery', t.confirm.title],
      ['/auth/confirm?token_hash=x&type=email_change', t.confirm.emailChangeTitle],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(titled(title));
    }
  });
});
