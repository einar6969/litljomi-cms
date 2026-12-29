// Phase V, increment 3, part B: the form that guides, as editor_demo against the local CMS and stack.
//
// **Written, not run** (2026-12-29): both stack slots were held by other work when this was written.
// What the rules decide is unit-tested (editor/__tests__/readiness.test.ts, entry-readiness.test.tsx,
// publish-checks.test.ts, publish-question.test.tsx, placeholder-marks.test.tsx, field-undo.test.tsx,
// entry-field-fetch.test.tsx, version-comparison.test.tsx); here is what only a browser shows: a real
// save's answer, a modal dialog's focus and Escape, the panel that closes before a link leads into the
// form, and the marks a real ProseMirror draws.
//
// - WR-05: the readiness line comes with the first save of a new event, leads to the field, and goes
//   when nothing is missing; on a phone it is the foot's line, and „Birting“ has the way to each gap.
// - WR-17: „XX“ is marked in a text and said under a plain field; „Birta“ asks first, Escape publishes
//   nothing, the other choice goes to the field, and „Birta samt“ publishes.
// - WR-15: a reference taken out can be taken back, and not once another is chosen.
// - TM-13: one field of an earlier version put into the form, with its undo beside the field.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, START, TITLE } from './support/demo-release';
import { createEvent, pickReference, referenceButton } from './support/editor';
import { closeHistory, openHistory, openVersion } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const p = t.publish.placeholder;
const h = t.editor.history;
const l = t.editor.list;

const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: t.editor.saved })).toHaveText(t.editor.saved, SAVED);
const missing = (n: number) => t.publish.readiness.missing.replace('{n}', String(n));
const state = (page: Page) => page.getByTestId('publish-state');
const unique = (name: string) => `${name} ${randomBytes(3).toString('hex')}`;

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
  // Under a plain field: one quiet line, and the field is not marked as wrong.
  await expect(page.locator('[data-field="title"]').getByTestId('placeholder-note')).toHaveText(p.note);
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
  await closeHistory(page);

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
