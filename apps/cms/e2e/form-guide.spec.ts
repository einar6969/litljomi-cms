// Phase V, increment 3, part A (F1, WR-03, WR-04, WR-06, MD-13): what guides the editor under a field,
// on the demo event type, as editor_demo against the local CMS and stack. The demo module carries one
// of each: help under „Location“, help under „End date“ that applies only to a workshop, the rule that
// an end date is not before its start, a length to aim for in the program's introduction, and the
// smallest size of a gallery photo. A video's title has the kind's own limit of 200 characters, which
// is where a text over its limit is tried: no demo text field has a limit, and giving one a limit
// would be a breaking change of its schema.
//
// WRITTEN, NOT RUN: both local stacks were held by other sessions when this was written. Run it, and
// the specs it stands beside (scalar-fields, list-group, video, unchanged-status), before it merges.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { t } from '../src/i18n/is';
import { createEvent } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const UPLOADED = { timeout: 30_000 };
const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const g = t.editor.guide;
const v = t.editor.video;
const fill = (s: string, values: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));

test('help stands under a field, and help that depends on another field only while it applies', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Smiðja');

  // The module's own line, in view, and what the field is described by.
  const location = page.getByLabel('Location');
  await expect(page.locator('#field-location-help')).toBeVisible();
  await expect(page.locator('#field-location-help')).toHaveText('Shown under the dates on the event’s own page.');
  await expect(location).toHaveAttribute('aria-describedby', 'field-location-help');

  // „End date“ has a line for a workshop only.
  const endHelp = page.locator('#field-endDate-help [data-help]');
  await expect(endHelp).toHaveCount(0);
  await page.getByLabel('Category').selectOption('workshop');
  await expect(endHelp).toHaveText('A workshop often runs over several days: add the day it ends.');
  await page.getByLabel('Category').selectOption('talk');
  await expect(endHelp).toHaveCount(0);

  // It sits with the date's own line, after it, never in its place.
  await page.getByLabel('Category').selectOption('workshop');
  await page.getByLabel('End date').fill('2027-03-06');
  await expect(page.locator('#field-endDate-help [data-far]')).toHaveText(/^laugardagur, /);
  await expect(endHelp).toBeVisible();
});

test('an end date before its start gets a notice, which blocks neither the save nor the field', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Hátíð');
  await page.getByLabel('Start date').fill('2027-03-05');
  await page.getByLabel('End date').fill('2027-03-04');

  const notice = page.locator('#field-endDate-notice');
  await expect(notice).toHaveText(fill(g.notBeforeDate, { other: 'Start date' }));
  // A notice: never an alert, never an invalid field, and the draft saves with it standing.
  await expect(page.getByLabel('End date')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-field="endDate"]').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(page.getByLabel('End date')).toHaveValue('2027-03-04');
  await expect(notice).toBeVisible();

  // The same day is not before; the notice goes.
  await page.getByLabel('End date').fill('2027-03-05');
  await expect(notice).toHaveCount(0);
});

test('a text typed past its limit is kept and counted, never cut; the draft saves it', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Myndband með löngum titli');
  const videos = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Videos' });
  await videos.getByRole('button', { name: t.editor.list.add }).click();
  const title = videos.getByRole('textbox', { name: v.title, exact: true });

  // Quiet until the last fifth before the limit of 200.
  await title.fill('a'.repeat(159));
  await expect(videos.locator('[data-count]')).toHaveCount(0);
  await title.fill('a'.repeat(160));
  await expect(videos.locator('[data-count]')).toHaveText(fill(g.near, { n: 160, max: 200 }));

  // Over it: every character is still there, and the notice says by how much.
  await title.fill('a'.repeat(212));
  await expect(title).toHaveValue('a'.repeat(212));
  await expect(videos.locator('.fnote')).toHaveText(fill(g.overMany, { n: 12, max: 200 }));
  await expect(videos.locator('[data-count]')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(page.getByRole('textbox', { name: v.title, exact: true })).toHaveValue('a'.repeat(212));
});

test('a paste that goes past the hard bound is cut by the field, and what did not fit is shown to copy', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Límt inn');
  const videos = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Videos' });
  await videos.getByRole('button', { name: t.editor.list.add }).click();
  const title = videos.getByRole('textbox', { name: v.title, exact: true });
  await title.focus();
  // A paste event with its text, as the clipboard gives it (2,003 characters into room for 2,000).
  await title.evaluate((input, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, 'b'.repeat(2000) + 'XYZ');
  await expect(title).toHaveValue('b'.repeat(2000));
  const lost = videos.locator('.lost');
  await expect(lost.locator('.fnote')).toHaveText(fill(g.cutMany, { n: 3 }));
  await expect(lost.locator('textarea')).toHaveValue('XYZ');
  await lost.getByRole('button', { name: g.cutDismiss }).click();
  await expect(lost).toHaveCount(0);
});

test('a length to aim for is quiet text over a bar, and never a notice', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Dagskrá');
  const intro = page.getByRole('group', { name: 'Program' }).getByLabel('Introduction');
  const target = page.locator('#field-program-intro-help [data-target]');
  await expect(target).toContainText(fill(g.targetWords, { n: 25, count: 0 }));
  await intro.fill('Eitt tvö þrjú fjögur fimm');
  await expect(target).toContainText(fill(g.targetWords, { n: 25, count: 5 }));
  // Well past the target: still no notice.
  await intro.fill(Array.from({ length: 60 }, () => 'orð').join(' '));
  await expect(target).toContainText(fill(g.targetWords, { n: 25, count: 60 }));
  await expect(page.locator('#field-program-intro-notice')).toHaveCount(0);
});

test('a photo smaller than its place is counted beside the gallery and says so in its panel, and blocks nothing', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Litlar myndir');
  const gallery = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Gallery' });
  const picker = page.getByTestId('library-picker');
  await gallery.getByRole('button', { name: t.editor.gallery.add }).click();
  // The fixture is 64 × 48 px; the demo gallery asks for 1600 px of width.
  await picker.locator('input[type="file"]').setInputFiles([{ name: 'litil.jpg', mimeType: 'image/jpeg', buffer: JPEG }]);
  await expect(picker.getByTestId('upload-summary')).toBeVisible(UPLOADED);
  await picker.getByRole('button', { name: fill(t.picker.confirmMany, { n: 1 }) }).or(picker.getByRole('button', { name: t.picker.confirmOne })).first().click();
  await expect(picker).toHaveCount(0);

  await expect(gallery.locator('[data-too-small].alt-missing')).toHaveText(fill(g.gallerySmallOne, { n: 1 }));
  const photo = gallery.locator('.pic').first();
  await expect(photo).toHaveAccessibleDescription(g.smallShort);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await photo.click();
  const panel = page.getByTestId('image-panel');
  await expect(panel.locator('.fnote')).toHaveText(fill(g.smallWidth, { width: 64, minWidth: 1600 }));
  await expect(panel.getByRole('alert')).toHaveCount(0);
});
