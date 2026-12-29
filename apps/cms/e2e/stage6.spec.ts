// Stage 6 in the library (decision 107; Einar's approval of 2026-12-28): no „Alt vantar“ on a card,
// the line after a save that follows a caption to the demo site (Direction I), the card's badge
// (variant 2), „Notkun“ beside them, and „Afturkalla“ beside the field (U2), with a conflict from
// another tab. As editor_demo, with the tenant's two switches on for this file only (console-admin,
// the database owner's statement). The sweep does not run under the e2e, so the change reaches the
// site with the next publish of the entry that shows it, whose own delivery proves it.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { uploadResult } from '../src/editor/media/library-format';
import { t } from '../src/i18n/is';
import { setSwitch } from './support/console-admin';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { apiRows, editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { requireLoopback, SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const SAVED = { timeout: 15_000 };
const CONFIRMED = { timeout: 150_000 };
const cards = (page: Page) => page.getByTestId('library-grid').getByRole('link');

test.beforeAll(async () => {
  await setSwitch('demo', 'shared_releases', true);
  await setSwitch('demo', 'asset_undo', true);
});
test.afterAll(async () => {
  await setSwitch('demo', 'shared_releases', false);
  await setSwitch('demo', 'asset_undo', false);
});

/**
 * Uploads one image to the library under a name of this run's, and returns its id and the editor's API
 * headers. It returns once the library has loaded again after the batch (LibraryUpload: a refresh, or a
 * navigation to the newest files), with the file's card in it: that reload lands after the row is
 * registered, and in WebKit it is a navigation that would interrupt the next step's `goto`.
 */
async function upload(page: Page, name: string): Promise<{ id: string; editor: EditorHeaders }> {
  await page.goto('/t/demo/assets');
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(`${SUPABASE_URL}/storage/`));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t.library.upload }).click();
  await (await chooser).setFiles([{ name, mimeType: 'image/jpeg', buffer: JPEG }]);
  const editor = await editorHeadersOf(await request);
  let id = '';
  await expect(async () => {
    const rows = await apiRows<{ id: string }>(editor, `asset_list?select=id&filename=eq.${encodeURIComponent(name)}`);
    expect(rows).toHaveLength(1);
    id = rows[0]!.id;
  }).toPass({ timeout: 60_000 });
  await expect(page.getByTestId('upload-summary')).toHaveText(uploadResult(1, 0), SAVED);
  await expect(page.locator(`a[data-file-id="${id}"]`)).toBeVisible(SAVED);
  return { id, editor };
}

/**
 * Opens a file's panel at 1440 px and waits for the page to be hydrated (the panel takes the focus on
 * its heading then): text typed before React has hydrated is put back by it, and nothing is saved.
 */
async function openFile(page: Page, id: string) {
  await page.goto(`/t/demo/assets?file=${id}`);
  await expect(page.getByTestId('asset-filename')).toBeFocused();
}
const captionOf = async (editor: EditorHeaders, id: string) => (await apiRows<{ caption: string | null }>(editor, `asset_list?select=caption&id=eq.${id}`))[0]!.caption;
const panel = (page: Page) => page.getByTestId('asset-panel');
const line = (page: Page) => page.getByTestId('asset-line');

test('a card has no „Alt vantar“: the tab still counts the image, and the card still says it to a screen reader', async ({ page }) => {
  const name = `s6-alt-${randomBytes(3).toString('hex')}.jpg`;
  await upload(page, name);
  await page.goto(`/t/demo/assets?q=${name.replace('.jpg', '')}`);
  const card = cards(page).filter({ hasText: name });
  await expect(card).toHaveCount(1);
  // No mark on the card: what it said is read with it, hidden from view.
  await expect(card.locator('.alt-missing')).toHaveCount(0);
  await expect(card).not.toContainText('Alt vantar');
  await expect(card.locator('.sr-only')).toHaveText(t.editor.image.altMissing);
  await expect(card).toHaveAccessibleDescription(new RegExp(t.editor.image.altMissing));
  await expect(page.getByRole('navigation', { name: t.library.filter.label }).getByRole('link', { name: new RegExp(`^${t.library.filter.missingAlt} [1-9]\\d*$`) })).toBeVisible();
});

test('„Afturkalla“ beside the caption puts the earlier one back; after a save in another tab it is refused and changes nothing', async ({ page, context }) => {
  const name = `s6-undo-${randomBytes(3).toString('hex')}.jpg`;
  const { id, editor } = await upload(page, name);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFile(page, id);
  const undo = panel(page).getByRole('button', { name: `${t.library.undo.undo}: ${t.library.detail.caption}` });
  await expect(undo).toHaveCount(0);

  await panel(page).getByLabel(t.library.detail.caption).fill('Rangur texti');
  await panel(page).getByRole('button', { name: t.library.detail.save }).click();
  await expect(line(page)).toHaveText(t.editor.saved, SAVED);
  await expect(undo).toBeVisible();
  await expect(panel(page).getByRole('button', { name: `${t.library.undo.undo}: ${t.library.detail.credit}` })).toHaveCount(0);
  await undo.click();
  await expect(line(page)).toHaveText(t.library.undo.undone, SAVED);
  await expect(undo).toHaveCount(0);
  await expect(panel(page).getByLabel(t.library.detail.caption)).toHaveValue('');
  await expect(panel(page).getByLabel(t.library.detail.caption)).toBeFocused();
  expect(await captionOf(editor, id)).toBeNull();

  // Changed again, then saved in another tab before the undo.
  await panel(page).getByLabel(t.library.detail.caption).fill('Minn texti');
  await panel(page).getByRole('button', { name: t.library.detail.save }).click();
  await expect(undo).toBeVisible(SAVED);
  const other = await context.newPage();
  await other.setViewportSize({ width: 1440, height: 900 });
  await openFile(other, id);
  await panel(other).getByLabel(t.library.detail.caption).fill('Texti hins');
  await panel(other).getByRole('button', { name: t.library.detail.save }).click();
  await expect(line(other)).toHaveText(t.editor.saved, SAVED);
  await other.close();

  await undo.click();
  await expect(panel(page).getByTestId('asset-notice')).toHaveText(t.library.undo.conflict, SAVED);
  await expect(panel(page).getByRole('button', { name: new RegExp(`^${t.library.undo.undo}:`) })).toHaveCount(0);
  await expect(panel(page).getByLabel(t.library.detail.caption)).toHaveValue('Texti hins');
  expect(await captionOf(editor, id)).toBe('Texti hins');

  // On a phone the button's target is 44 px high.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/t/demo/assets?file=${id}`);
  const sheet = page.getByTestId('asset-sheet');
  await sheet.getByLabel(t.library.detail.caption).fill('Á síma');
  await sheet.getByRole('button', { name: t.library.detail.save }).click();
  const phoneUndo = sheet.getByRole('button', { name: `${t.library.undo.undo}: ${t.library.detail.caption}` });
  await expect(phoneUndo).toBeVisible(SAVED);
  const target = await phoneUndo.evaluate((el) => {
    const before = getComputedStyle(el, '::before');
    return el.getBoundingClientRect().height - parseFloat(before.top) - parseFloat(before.bottom);
  });
  expect(target).toBeGreaterThanOrEqual(44);
});

test('a caption follows to the site: on its way, with the card\'s badge and „Á leiðinni“, then „Komið á vefinn“', async ({ page, context }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const token = randomBytes(3).toString('hex');
  const { id, editor } = await upload(page, `s6-line-${token}.jpg`);

  // An event that shows the image, published and confirmed on the demo site.
  const { entryId } = await newDemoEvent(page, `Stig 6 ${token}`);
  type Detail = { data: Record<string, unknown> & { title: string; startDate: string }; draft_version: number };
  const before = await entryDetail<Detail>(editor, entryId);
  const saved = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/save_draft`), {
    method: 'POST',
    headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
    body: JSON.stringify({
      p_entry_id: entryId,
      p_expected_version: before.draft_version,
      p_data: { ...before.data, program: { gallery: [{ _key: 'g0', value: { _ref: id, _kind: 'asset', alt: 'Rúgbrauð' } }] } },
      p_schema_version: 1,
      p_title: before.data.title,
      p_sort_at: before.data.startDate,
    }),
    redirect: 'error',
  });
  expect(saved.status).toBe(200);
  await page.reload();
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);

  // The caption, changed in the library: on its way, nothing claimed of the site yet.
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFile(page, id);
  await panel(page).getByLabel(t.library.detail.caption).fill(`Nýbakað ${token}`);
  await panel(page).getByRole('button', { name: t.library.detail.save }).click();
  await expect(line(page)).toHaveText(`${t.editor.saved}·${t.library.publication.onTheWay}`, SAVED);
  await expect(panel(page).getByTestId('asset-usage')).toContainText(t.library.usage.pending, SAVED);
  await expect(panel(page).getByTestId('asset-usage')).not.toContainText(t.library.usage.live);
  const badge = page.locator(`a[data-file-id="${id}"]`).getByTestId('file-badge');
  await expect(badge).toHaveText(t.library.publication.badgePending, SAVED);

  // The event changed and published again in another tab: its release carries the caption, and its
  // delivery proves the event with it.
  const entry = await context.newPage();
  await entry.goto(`/t/demo/event/${entryId}`);
  await entry.getByLabel('Location').fill(`Höfnin ${token}`);
  await expect(entry.getByTestId('publish-state')).toHaveText(t.publish.changed, SAVED);
  await entry.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(entry.getByTestId('publish-state')).not.toHaveText(t.publish.changed, SAVED);
  await expect(entry.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  await entry.close();
  await page.bringToFront();
  await expect(line(page)).toContainText(t.library.publication.arrived, { timeout: 60_000 });
  await expect(line(page)).toContainText(/kl\. \d\d:\d\d/);
  await expect(panel(page).getByTestId('asset-usage')).toContainText(t.library.usage.live, SAVED);
  await expect(badge).toHaveCount(0, SAVED);
});
