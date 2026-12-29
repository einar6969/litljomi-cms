// Einar's report (2026-12-03, vefstjorn.is, DLD's „Myndir á vefnum"): the entry is live and reads
// „Birt á vef"; he types `e` in an image's „Alt-texti", deletes it again, and the entry read
// „Óbirtar breytingar", though its content was what the site has. The status is now by content
// (20261203120000_status_by_content): an edit undone reads „Birt á vef" again, without „Birta".
// The exact repro on an image's alt text, then a text field and a rich-text field, the page after a
// reload, and the entry list's status. As editor_demo, against the local CMS, the local stack and
// the demo site.
//
// Every URL this file reaches is loopback (the browser context aborts anything else, support/test.ts).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { apiRows, editorHeadersOf } from './support/editor-api';
import { SUPABASE_URL } from './support/local';
import { unpublishFromBar } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const SAVED = { timeout: 10_000 };
const UPLOADED = { timeout: 60_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const UPLOAD_PREFIX = `${SUPABASE_URL}/storage/v1/object/media-private/`;
const state = (page: Page) => page.getByTestId('publish-state');
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
const photo = (n: number) => t.editor.list.item.replace('{label}', 'Photo').replace('{n}', String(n));

/** One character typed into the focused field and deleted again, each saved: changed, then live. */
async function typeAndDelete(page: Page) {
  await page.keyboard.type('e');
  await saved(page);
  await expect(state(page)).toHaveText(t.publish.changed, SAVED);
  await page.keyboard.press('Backspace');
  await saved(page);
  await expect(state(page)).toHaveText(t.publish.live, SAVED);
  await expect(page.getByTestId('publish-detail')).toHaveCount(0);
}

test('an edit undone after publishing reads „Birt á vef" again, without publishing', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const { entryId } = await newDemoEvent(page, `Óbreytt ${randomBytes(3).toString('hex')}`);
  const gallery = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Gallery' });
  const picker = page.getByTestId('library-picker');

  // A photo in the gallery, with no alt text, as DLD's images had when published.
  const uploadRequest = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(UPLOAD_PREFIX));
  await gallery.getByRole('button', { name: t.editor.gallery.add }).click();
  await picker.locator('input[type="file"]').setInputFiles({ name: `Óbreytt ${randomBytes(3).toString('hex')}.jpg`, mimeType: 'image/jpeg', buffer: JPEG });
  await expect(picker.getByTestId('upload-summary')).toHaveText(t.upload.resultOne.replace('{n}', '1'), UPLOADED);
  await picker.getByRole('button', { name: t.picker.confirmOne }).click();
  await expect(picker).toHaveCount(0);
  const editor = await editorHeadersOf(await uploadRequest);
  const panel = page.getByTestId('image-panel');
  const openPhoto = () => gallery.getByRole('button', { name: `${photo(1)}. ${t.editor.image.altMissing}` }).click();
  await expect(gallery.locator('[data-item-key]')).toHaveCount(1);
  await saved(page);

  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);

  await test.step('the report: "e" typed in the alt text and deleted', async () => {
    await openPhoto();
    await panel.getByLabel(t.editor.alt.label).click();
    await typeAndDelete(page);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  });
  await test.step('a text field', async () => {
    await page.getByLabel('Location').click();
    await typeAndDelete(page);
  });
  await test.step('a rich-text field', async () => {
    await page.getByRole('textbox', { name: 'Description' }).click();
    await typeAndDelete(page);
  });
  await test.step('the page and the entry list say so too', async () => {
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    expect(await apiRows<{ status: string }>(editor, `entry_list?select=status&id=eq.${entryId}`)).toEqual([{ status: 'published' }]);
  });
  await test.step('a change that stays is still „Óbirtar breytingar"', async () => {
    await page.getByLabel('Location').fill('Hafnarfjörður');
    await saved(page);
    await expect(state(page)).toHaveText(t.publish.changed, SAVED);
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.changed, CONFIRMED);
    expect(await apiRows<{ status: string }>(editor, `entry_list?select=status&id=eq.${entryId}`)).toEqual([{ status: 'changed' }]);
  });

  // Taken down so later specs do not see it.
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
});
