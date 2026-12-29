// WR-10: „Afrita færslu“, as editor_demo against the local CMS, stack and demo site. Einar's ruling of
// 2026-12-29 on a real published event, seen from the editor's own session: its copy is an unpublished draft
// with nothing of its publication or history. Then what the copy asks to have looked over, and that „Birta“
// asks about what is left before it publishes.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { EVENT_ENTRY_URL } from './support/editor';
import { apiRows, editorHeadersOf, entryDetail, supabaseGet, type EditorHeaders } from './support/editor-api';
import { chooseFromMenu, openHistory } from './support/entry-bar';
import { SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const c = t.editor.copied;
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
const birta = (page: Page) => page.getByRole('button', { name: t.publish.publish, exact: true });
const left = (page: Page) => page.getByTestId('copied').getByRole('link');
const confirm = (page: Page, name: string) => page.getByRole('button', { name: `${c.confirm}: ${name}` });
const session = (page: Page): Promise<EditorHeaders> => page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/`)).then(editorHeadersOf);

/** „Afrita færslu“, and the copy's id once its page is open. */
async function copy(page: Page, from: string): Promise<string> {
  await chooseFromMenu(page, t.entries.copy);
  await page.waitForURL((url) => EVENT_ENTRY_URL.test(url.href) && !url.href.includes(from));
  await expect(page.getByTestId('copied')).toBeVisible();
  return EVENT_ENTRY_URL.exec(page.url())![1]!;
}

type Row = { id: string; title: string; slug: string | null; status: string; draft_version: number; published_draft_version: number | null; first_published_at: string | null; order_position: number | null };

test('a copy of a published event is an unpublished draft, with nothing of its publication or history, and the event stays as it was', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const api = session(page);
  const title = `Frumrit ${randomBytes(4).toString('hex')}`;
  const { entryId: source, slug } = await newDemoEvent(page, title);
  await birta(page).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  const editor = await api;
  const rowOf = async (id: string) => (await apiRows<Row>(editor, `entry_list?select=id,title,slug,status,draft_version,published_draft_version,first_published_at,order_position&id=eq.${id}`))[0]!;
  const before = await rowOf(source);
  expect(before).toMatchObject({ status: 'published', slug });

  // The published address of the source, which is its slug.
  const id = await copy(page, slug);
  expect(id).not.toBe(source);
  const row = await rowOf(id);
  expect(row).toEqual({ id, title, slug: `${slug}-2`, status: 'draft', draft_version: 1, published_draft_version: null, first_published_at: null, order_position: expect.any(Number) });
  // Where any new entry goes: by when it was made, first in the list, and not beside its source.
  expect(row.order_position!).toBeLessThan(before.order_position!);
  const [original, copied] = [await entryDetail<{ data: unknown }>(editor, source), await entryDetail<{ data: unknown }>(editor, id)];
  expect(copied.data).toEqual(original.data);
  // No version, no request, no replaced draft; its history is empty.
  const history = (await (await supabaseGet(`/rest/v1/rpc/entry_history?p_tenant_id=00000000-0000-4000-8000-00000000a002&p_entry_id=${id}`, { ...editor, 'accept-profile': 'api' })).json()) as { items: unknown[]; site: unknown };
  expect([history.items, history.site]).toEqual([[], null]);
  expect(await apiRows(editor, `publication_status?select=request_id&entry_id=eq.${id}`)).toEqual([]);
  expect(await apiRows(editor, `replaced_draft_list?select=id&entry_id=eq.${id}`)).toEqual([]);
  // And the page says so.
  await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.controls.neverPublished);
  await expect(page.getByTestId('pub-site').first()).toContainText(t.publish.controls.notOnSite);
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await openHistory(page);
  await expect(page.getByTestId('revision')).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await rowOf(source)).toEqual(before);
});

test('what came with the copy is listed and asked about; a change or „Á enn við“ settles it, and it stays settled', async ({ page }) => {
  const title = `Yfirferð ${randomBytes(4).toString('hex')}`;
  const { entryId } = await newDemoEvent(page, title);
  await page.getByLabel('Capacity').fill('40');
  await page.locator('#field-description').click();
  await page.keyboard.type('Aðgangur 4.900 kr.');
  await saved(page);
  await copy(page, entryId);
  // The title first, then the date and the text; not the capacity, which the module leaves out.
  await expect(left(page)).toHaveText(['Title', 'Start date', 'Description']);
  await expect(page.getByTestId('copied').getByRole('heading')).toHaveText(c.title.replace('{n}', '3'));
  await expect(page.locator('[data-field="description"]').getByTestId('copied-note')).toContainText(c.noteText);
  await expect(page.locator('[data-field="startDate"]').getByTestId('copied-note')).toContainText(c.note);
  await expect(page.locator('[data-field="capacity"]').getByTestId('copied-note')).toHaveCount(0);

  await left(page).filter({ hasText: 'Start date' }).click();
  await expect(page.locator('#field-startDate')).toBeFocused();
  await page.locator('#field-startDate').fill('2027-03-01');
  await expect(left(page)).toHaveText(['Title', 'Description']);
  await confirm(page, 'Description').press('Enter');
  await expect(left(page)).toHaveText(['Title']);
  // The keyboard goes on from where the button was.
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe(c.confirmed.replace('{field}', 'Description'));
  await saved(page);
  await page.reload();
  await expect(left(page)).toHaveText(['Title']);
  await confirm(page, 'Title').click();
  await expect(page.getByTestId('copied')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#field-title')).toHaveValue(title);
  await expect(page.getByTestId('copied')).toHaveCount(0);
});

test('a confirmation that does not reach the server leaves the place open and says so', async ({ page }) => {
  const { entryId } = await newDemoEvent(page, `Rofið ${randomBytes(4).toString('hex')}`);
  await copy(page, entryId);
  await page.route(page.url(), (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
  await confirm(page, 'Title').click();
  await expect(page.locator('.ed-head').getByRole('alert')).toHaveText(c.failed);
  await expect(left(page)).toHaveText(['Title', 'Start date']);
});

test('„Birta“ asks about what is left: the way to it, or one press that confirms it all and publishes', async ({ page }) => {
  const { entryId } = await newDemoEvent(page, `Spurning ${randomBytes(4).toString('hex')}`);
  await copy(page, entryId);
  await birta(page).click();
  const question = page.getByTestId('ask-first');
  await expect(question).toContainText(t.publish.copied.title);
  await expect(question.getByRole('listitem')).toHaveText(['Title', 'Start date']);
  await expect(question.getByRole('button', { name: t.publish.placeholder.goMany })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(page.locator('#field-title')).toBeFocused();
  // „XX“ as well: one question for both.
  await page.getByLabel('Location').fill('Salur XX');
  await saved(page);
  await birta(page).click();
  await expect(question).toContainText(t.publish.askBoth);
  await expect(question.getByRole('listitem')).toHaveText(['Location', 'Title', 'Start date']);
  await question.getByRole('button', { name: t.publish.copied.confirm }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  // Settled with the publish, here and after a reload.
  await expect(page.getByTestId('copied')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  await expect(page.getByTestId('copied')).toHaveCount(0);
});

test('„afrita“ in ⌘K finds the copy after the address; a single page has none', async ({ page }) => {
  const { entryId } = await newDemoEvent(page, `Leit ${randomBytes(4).toString('hex')}`);
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByTestId('search-palette');
  await palette.getByRole('combobox').fill('tvöfalda');
  await expect(palette.getByRole('option').first()).toHaveText(t.entries.copy);
  await page.keyboard.press('Enter');
  await page.waitForURL((url) => EVENT_ENTRY_URL.test(url.href) && !url.href.includes(entryId));
  await expect(page.getByTestId('copied')).toBeVisible();
  await page.goto('/t/demo/site-info');
  await expect(page.getByLabel('Site name')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await palette.getByRole('combobox').fill('tvöfalda');
  await expect(palette.getByRole('option').filter({ hasText: t.entries.copy })).toHaveCount(0);
});
