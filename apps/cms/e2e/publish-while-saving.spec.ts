// Publishing while the autosave has work to do (2026-12-11, after the 2026-12-09 deadlock): the
// Publish button saves what is pending or in flight first, publishes the version that save
// returned, holds later edits until the worker has decided the request, and sends nothing when the
// save fails. As editor_demo, against the local CMS, the local stack and the demo site (as
// publish.spec.ts). Saves and publish requests are both server action POSTs to the entry's page.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { apiRows, editorHeadersOf, type EditorHeaders } from './support/editor-api';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const state = (page: Page) => page.getByTestId('publish-state');
const publishButton = (page: Page) => page.getByRole('button', { name: t.publish.publish, exact: true });
const suffix = () => randomBytes(3).toString('hex');

/** Counts the server action POSTs to the current page from now on. */
async function countActions(page: Page): Promise<() => number> {
  let n = 0;
  await page.route(page.url(), (route) => {
    if (route.request().method() === 'POST') n += 1;
    return route.fallback();
  });
  return () => n;
}

/** The editor's own API headers, from the publish panel's next status read. */
const editorHeaders = async (page: Page): Promise<EditorHeaders> =>
  editorHeadersOf(await page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/publication_status`)));

type Detail = { status: string; draft_version: number; published_draft_version: number | null };
const detail = async (editor: EditorHeaders, entryId: string) =>
  (await apiRows<Detail>(editor, `entry_detail?id=eq.${entryId}&select=status,draft_version,published_draft_version`))[0]!;
/** The entry's latest request (the view holds one row per entry). */
const latestRequest = (editor: EditorHeaders, entryId: string) =>
  apiRows<{ status: string }>(editor, `publication_status?entry_id=eq.${entryId}&select=status`);

test.beforeEach(async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
});

test('Publish right after typing saves the typing first and publishes it, one request for a double click', async ({ page }) => {
  const { entryId } = await newDemoEvent(page, `Viðburður ${suffix()}`);
  const actions = await countActions(page);
  // Within the debounce: the edit has not been sent when the button is pressed, twice.
  await page.getByLabel(TITLE).fill(`Birt strax ${suffix()}`);
  await publishButton(page).dblclick();
  const editor = await editorHeaders(page);
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved);
  // One save, one publish request, and what the publication may have moved, each read once: the pages
  // „Forskoða“ can open (architecture §7.5) and the entry's address on the site, its slug locked by its first
  // publish (stage 6); and, since an event's address can be chosen, the one the typed title gives it, shown before the request
  // (decision 122.6). A double click asks for nothing more.
  expect(actions()).toBe(5);
  const d = await detail(editor, entryId);
  expect(d).toEqual({ status: 'published', draft_version: d.published_draft_version, published_draft_version: d.draft_version });
  expect(await latestRequest(editor, entryId)).toEqual([{ status: 'committed' }]);
});

test('typing during the publish is kept back until the request is decided, then saved as the next draft', async ({ page }) => {
  const { entryId } = await newDemoEvent(page, `Viðburður ${suffix()}`);
  await page.getByLabel(TITLE).fill(`Á skjánum þegar ýtt var ${suffix()}`);
  await publishButton(page).click();
  const editor = await editorHeaders(page);
  await page.getByLabel(TITLE).fill(`Skrifað á meðan ${suffix()}`); // while the request is decided
  await expect(state(page)).toHaveText(t.publish.changed, CONFIRMED);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByText(t.publish.superseded)).toHaveCount(0);
  const d = await detail(editor, entryId);
  expect(d.status).toBe('changed');
  expect(d.draft_version).toBe(d.published_draft_version! + 1);
  expect(await latestRequest(editor, entryId)).toEqual([{ status: 'committed' }]); // not superseded
});

test('a save that fails stops the publish: nothing is requested, and the save notice says why', async ({ page }) => {
  await newDemoEvent(page, `Viðburður ${suffix()}`);
  let posts = 0;
  const actions = () => posts;
  await page.route(page.url(), (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts += 1;
    return route.abort();
  });
  await page.getByLabel(TITLE).fill(`Vistast ekki ${suffix()}`);
  await publishButton(page).click();
  await expect(page.getByRole('alert').filter({ hasText: t.editor.error })).toBeVisible(SAVED);
  await expect(publishButton(page)).toBeEnabled();
  expect(actions()).toBe(1); // the save only
  await expect(state(page)).toHaveText(t.publish.none);
  await expect(page.getByText(t.publish.requestFailed)).toHaveCount(0);
});
