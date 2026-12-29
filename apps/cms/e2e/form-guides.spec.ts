// Phase V, increment 3: the form that guides, as editor_demo against the local CMS and stack.
//
// What the rules decide is unit-tested (editor/__tests__/readiness.test.ts, entry-readiness.test.tsx,
// publish-checks.test.ts, publish-question.test.tsx, placeholder-marks.test.tsx, field-undo.test.tsx,
// entry-field-fetch.test.tsx, version-comparison.test.tsx, guide.test.ts, field-guide.test.tsx,
// entry-refusal.test.tsx); here is what only a browser shows: a real
// save's answer, a modal dialog's focus and Escape, the panel that closes before a link leads into the
// form, and the marks a real ProseMirror draws.
//
// - F1, WR-03, WR-04, WR-06, MD-13: what guides the editor under a field. The demo event carries one of
//   each: help under „Location“, help under „End date“ that applies only to a workshop, the rule that an
//   end date is not before its start, a length to aim for in the program's introduction, and the smallest
//   size of a gallery photo. A video's title has the kind's own limit of 200 characters, which is where a
//   text over its limit is tried: no demo text field has a limit, and giving one a limit would be a
//   breaking change of its schema.
// - WR-05: the readiness line comes with the first save of a new event, leads to the field, and goes
//   when nothing is missing; on a phone it is the foot's line, and „Birting“ has the way to each gap.
// - WR-17: „XX“ is marked in a text and a notice under a plain field; „Birta“ asks first, Escape publishes
//   nothing, the other choice goes to the field, and „Birta samt“ publishes.
// - WR-15: a reference taken out can be taken back, and not once another is chosen.
// - TM-13: one field of an earlier version put into the form, with its undo beside the field.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, START, TITLE } from './support/demo-release';
import { createEvent, pickReference, referenceButton } from './support/editor';
import { openHistory, openVersion } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const UPLOADED = { timeout: 30_000 };
const CONFIRMED = { timeout: 150_000 };
const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const g = t.editor.guide;
const v = t.editor.video;
const p = t.publish.placeholder;
const h = t.editor.history;
const l = t.editor.list;

const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: t.editor.saved })).toHaveText(t.editor.saved, SAVED);
const missing = (n: number) => t.publish.readiness.missing.replace('{n}', String(n));
const state = (page: Page) => page.getByTestId('publish-state');
const fill = (s: string, values: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
const unique = (name: string) => `${name} ${randomBytes(3).toString('hex')}`;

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
  await saved(page);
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
  await saved(page);
  await page.reload();
  // The page counts it among what is to be fixed before publishing, not as only missing.
  await expect(page.getByTestId('readiness').first()).toContainText(t.publish.readiness.toFix.replace('{n}', '').trim());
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
  await saved(page);

  await photo.click();
  const panel = page.getByTestId('image-panel');
  await expect(panel.locator('.fnote')).toHaveText(fill(g.smallWidth, { width: 64, minWidth: 1600 }));
  await expect(panel.getByRole('alert')).toHaveCount(0);
});

test.describe('WR-05: the readiness line', () => {
  test('comes with the first save, leads to the field, and is gone when nothing is missing', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createEvent(page);
    const line = page.getByTestId('readiness').first();
    // An untouched new entry says nothing, whatever it lacks.
    await expect(line).toHaveCount(0);

    await page.getByLabel(TITLE).fill(unique('Vorhátíð'));
    await saved(page);
    // The start date is required and empty.
    const summary = line.getByRole('button', { name: missing(1) });
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute('aria-expanded', 'false');
    // It blocks nothing.
    await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toBeEnabled();

    await summary.click();
    await line.getByRole('link', { name: START }).click();
    await expect(page.getByLabel(START)).toBeFocused();

    // Its other place, under the bar, only where the bar is over the form: not beside the column, not on a phone.
    const under = page.getByTestId('readiness-under');
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(under).toBeHidden();
    }
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(under).toBeVisible();
    await expect(page.locator('.bar-notes [data-testid="readiness"]')).toBeHidden();

    await page.getByLabel(START).fill('2027-05-01');
    await saved(page);
    // Nothing against the draft: no line, and no word that it is ready.
    await expect(page.getByTestId('readiness')).toHaveCount(0);
  });

  test('on a phone is a line of the foot that opens „Birting“, whose link closes it and goes to the field', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await createEvent(page);
    await page.getByLabel(TITLE).fill(unique('Vorhátíð'));
    await saved(page);
    const foot = page.locator('.bar-ready').getByRole('button', { name: missing(1) });
    await expect(foot).toBeVisible();
    // The line under the top bar steps aside, so the form keeps its room.
    await expect(page.locator('.bar-notes [data-testid="readiness"]')).toBeHidden();
    await foot.click();
    const panel = page.getByTestId('publication-panel');
    await panel.getByRole('button', { name: missing(1) }).click();
    await panel.getByRole('link', { name: START }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByLabel(START)).toBeFocused();
    // Nothing scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test('WR-17: „XX“ is marked while writing, and „Birta“ asks first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await createEvent(page);
  await page.getByLabel(TITLE).fill(`${unique('Opnar')} XX`);
  await page.getByLabel(START).fill('2027-05-01');
  // Under a plain field: a notice, and the field is not marked as wrong.
  await expect(page.locator('#field-title-notice [data-notice="placeholder"]')).toHaveText(p.note);
  await expect(page.getByLabel(TITLE)).not.toHaveAttribute('aria-invalid', 'true');

  // In a text: marked where it stands, and no more once it is a longer numeral.
  const text = page.getByRole('textbox', { name: 'Description' });
  await text.click();
  await page.keyboard.type('Verð XX kr.');
  await expect(text.locator('.rt-xx')).toHaveText('XX');
  await page.keyboard.type(' Á XXI. öld.');
  await expect(text.locator('.rt-xx')).toHaveCount(1);
  await saved(page);

  const publish = page.getByRole('button', { name: t.publish.publish, exact: true });
  const question = page.getByTestId('placeholder-question');
  await publish.click();
  await expect(question).toBeVisible();
  await expect(question.getByRole('listitem')).toHaveText([TITLE, 'Description']);
  // The safe choice holds the focus.
  await expect(question.getByRole('button', { name: p.goMany })).toBeFocused();

  // Escape publishes nothing, and the focus is back where the publish was asked.
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(publish).toBeFocused();
  await expect(state(page)).toHaveText(t.publish.none);

  // The other choice goes to the first field.
  await publish.click();
  await question.getByRole('button', { name: p.goMany }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByLabel(TITLE)).toBeFocused();
  await expect(state(page)).toHaveText(t.publish.none);

  // „Birta samt“ publishes, as any publish.
  await publish.click();
  await question.getByRole('button', { name: p.confirm }).click();
  await expect(question).toHaveCount(0);
  await expect(state(page)).not.toHaveText(t.publish.none);
});

test('WR-17: a publish pressed in „Birting“ asks in the panel\'s place, and its other choice reaches the form', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createEvent(page);
  await page.getByLabel(TITLE).fill(`${unique('Opnar')} XX`);
  await page.getByLabel(START).fill('2027-05-01');
  await saved(page);
  await page.getByRole('button', { name: new RegExp(`^${t.publish.controls.site}:`) }).click();
  const panel = page.getByTestId('publication-panel');
  await panel.getByRole('button', { name: t.publish.publish, exact: true }).click();
  const question = page.getByTestId('placeholder-question');
  await expect(question).toBeVisible();
  await expect(panel).toHaveCount(0);
  await question.getByRole('button', { name: p.goOne }).click();
  await expect(page.getByLabel(TITLE)).toBeFocused();
});

test('WR-15: a reference taken out can be taken back, until another is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const first = unique('Tónleikar');
  const second = unique('Smiðja');
  await newDemoEvent(page, first);
  await newDemoEvent(page, second);
  await createEvent(page);
  await page.getByLabel(TITLE).fill(unique('Vorhátíð'));
  await pickReference(page, page, 'Related event', first);
  await saved(page);

  const card = referenceButton(page, 'Related event');
  const group = page.getByRole('group', { name: 'Related event', exact: true });
  const undoLine = group.getByTestId('undo-line');
  await group.getByRole('button', { name: `${t.editor.cards.words.remove}: Related event` }).click();
  await expect(undoLine).toContainText(l.gone.replace('{item}', first));
  await expect(card).toBeFocused();
  await saved(page);

  await undoLine.getByRole('button', { name: l.undo }).click();
  await expect(card).toContainText(first);
  await expect(undoLine).toHaveCount(0);
  await expect(card).toBeFocused();
  await saved(page);
  // Saved as any edit: it is there after a reload.
  await page.reload();
  await expect(referenceButton(page, 'Related event')).toContainText(first);

  // Taken out again, and another chosen: the way back to the first is gone.
  await page.getByRole('group', { name: 'Related event', exact: true }).getByRole('button', { name: `${t.editor.cards.words.remove}: Related event` }).click();
  await pickReference(page, page, 'Related event', second);
  await expect(page.getByRole('group', { name: 'Related event', exact: true }).getByTestId('undo-line')).toHaveCount(0);
  await expect(referenceButton(page, 'Related event')).toContainText(second);
});

test('TM-13: one field of an earlier version goes into the form, with its undo beside the field', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ensureDemoSite(page);
  const first = unique('Sumaropnun');
  const second = unique('Vetraropnun');
  await newDemoEvent(page, first);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);

  // Two fields changed since: only one of them is fetched back.
  await page.getByLabel(TITLE).fill(second);
  await page.getByLabel('Location').fill('Nýr staður');
  await saved(page);
  await page.reload();

  const panel = await openHistory(page);
  await openVersion(page, panel.getByTestId('revision').first());
  const comparison = panel.getByTestId('version-comparison');
  await expect(comparison).toHaveAttribute('aria-busy', 'false');
  await comparison.getByRole('button', { name: `${h.fetchField}: ${TITLE}` }).click();
  // It says so where the button was, and the comparison reads the saved draft again.
  await expect(comparison.getByRole('button', { name: `${h.fetched}: ${TITLE}` })).toBeVisible();
  await expect(comparison).toHaveAttribute('aria-busy', 'false');
  // The other field is still offered: nothing else was touched.
  await expect(comparison.getByRole('button', { name: `${h.fetchField}: Location` })).toBeVisible();
  // The panel stays open after a fetch, so that several can be fetched. This is its second step (one
  // version), where Escape goes back to the list: it is closed by its own button.
  await panel.getByRole('button', { name: t.app.helpDialog.close }).click();
  await expect(panel).toHaveCount(0);

  await expect(page.getByLabel(TITLE)).toHaveValue(first);
  await expect(page.getByLabel('Location')).toHaveValue('Nýr staður');
  const undoLine = page.locator('[data-field="title"]').getByTestId('undo-line');
  await expect(undoLine).toContainText(h.fetchedLine.slice(0, h.fetchedLine.indexOf('{when}')).trim());
  await saved(page);
  // A fetched field is a draft's change, never a publication or a restoration.
  await expect(page.getByTestId('pub-draft')).toContainText(t.publish.changed);

  await undoLine.getByRole('button', { name: l.undo }).click();
  await expect(page.getByLabel(TITLE)).toHaveValue(second);
  await expect(page.getByLabel(TITLE)).toBeFocused();
  await expect(undoLine).toHaveCount(0);
  await saved(page);
});
