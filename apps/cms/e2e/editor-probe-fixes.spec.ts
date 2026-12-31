// Enhancement A10 (the fixes the first editor probe found: its frictions table, §13, and its Hub
// bugs, §14; A6's archive control became H2's „Eyða", e2e/trash.spec.ts), as editor_demo (the
// session saved by the editor-session setup project), against the local CMS, the local stack and the demo site. The
// demo event (modules/demo) has a required `Title` and `Start date`, a rich-text `Description` and
// an optional `Related event` reference.
//
// Every URL this file reaches is loopback (the browser context aborts anything else, support/test.ts).
import { randomBytes } from 'node:crypto';
import type { Locator, Page, Route } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { createEvent, pickReference, referenceButton } from './support/editor';
import { openHistory, unpublishFromBar } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const RELATED = 'Related event';
const DESCRIPTION = 'Description';
const state = (page: Page) => page.getByTestId('publish-state');
const run = () => randomBytes(4).toString('hex');
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

/** A paste into the focused rich-text box, as the browser delivers one. */
async function paste(page: Page, name: string, html: string) {
  const box = page.getByRole('textbox', { name });
  await box.click();
  await box.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/html', value);
    data.setData('text/plain', 'x');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, html);
}

test.describe('A10: editor fixes from the probe', () => {
  test('a required field is marked in the form; an optional one is not (§14, 1)', async ({ page }) => {
    await createEvent(page);
    const label = (name: string) => page.getByRole('textbox', { name, exact: true }).locator('xpath=ancestor::label[1]');
    // Phase C: the title is the heading, borderless and without a visible label; it is required as a control.
    await expect(page.getByRole('textbox', { name: TITLE, exact: true })).toHaveAttribute('required', '');
    await expect(label('Start date').locator('[data-required-marker]')).toBeVisible();
    await expect(label('Location').locator('[data-required-marker]')).toHaveCount(0);
    // The marker is not part of the field's accessible name (it is aria-hidden); getByLabel reads the
    // label's text, so the role query is the one that says what assistive technology hears.
    await expect(page.getByRole('textbox', { name: TITLE, exact: true })).toBeVisible();
  });

  test('the panel reads the status before it claims anything, and an edit after publishing is "Óbirtar breytingar" (§14, 10 and 11)', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await ensureDemoSite(page);
    await newDemoEvent(page, `Breytingar ${run()}`);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);

    // Opening the published entry: the page reads the status on the server and the panel opens with
    // it, so while the browser's own read is held back the panel shows that, never "Ekki birt".
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/rest/v1/publication_status*', async (route: Route) => {
      await held;
      await route.fallback().catch(() => undefined);
    });
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.live);
    release();
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // An edit is saved: the site still has the published version.
    await page.getByLabel('Location').fill(`Staður ${run()}`);
    await saved(page);
    await expect(state(page)).toHaveText(t.publish.changed);
    // The history speaks of what is published, not of the draft.
    await expect((await openHistory(page)).getByTestId('version-state')).toHaveText(t.editor.history.current);
    await page.reload();
    await expect(state(page)).toHaveText(t.publish.changed, CONFIRMED);

    // Published again, it is live; then taken down so later specs do not see it.
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await unpublishFromBar(page);
    await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  });

  test('a publish refused for an unpublished reference names it by its title', async ({ page }) => {
    const target = `Óbirt markmið ${run()}`;
    await createEvent(page);
    await page.getByLabel(TITLE).fill(target);
    await saved(page);

    await newDemoEvent(page, `Vísar í óbirt ${run()}`);
    await pickReference(page, page, RELATED, target);
    await saved(page);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(`${t.publish.invalid} ${RELATED}`, CONFIRMED);
    // R16: the strip names the field with a link to it, and the field says what is wrong.
    const strip = page.getByTestId('publish-refusal');
    await expect(strip).toContainText(t.publish.refusal.countOne.replace('{n}', '1'));
    await expect(page.getByTestId('refusal-related')).toHaveText(`${RELATED}: „${target}“ ${t.publish.reference.unpublished}`);
    await strip.getByRole('link', { name: RELATED }).click();
    await expect(referenceButton(page, RELATED)).toBeFocused();
  });

  test('R16: a refused publish names each field to fix, and a link takes the editor there', async ({ page }) => {
    await createEvent(page);
    await page.getByLabel(TITLE).fill(`Hafnað ${run()}`);
    // A video from another host, in the program's list of videos.
    const videos = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Videos' });
    await videos.getByRole('button', { name: t.editor.list.add }).click();
    await videos.getByRole('textbox', { name: t.editor.video.url, exact: true }).fill('example.com/myndband');
    await videos.getByRole('textbox', { name: t.editor.video.title, exact: true }).fill('Myndband');
    await saved(page);
    // And no start date, which the type requires.
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    const strip = page.getByTestId('publish-refusal');
    await expect(strip).toContainText(t.publish.refusal.countMany.replace('{n}', '2'), CONFIRMED);
    await expect(strip.getByRole('link')).toHaveText(['Start date', 'Program']);
    await expect(page.getByTestId('refusal-startDate')).toHaveText(t.publish.refusal.required);
    await expect(page.getByTestId('refusal-program')).toHaveText(t.editor.video.unknown);
    // Of the group's fields only the address is marked, and it is described by the line.
    const red = (field: Locator) => field.evaluate((el) => getComputedStyle(el).backgroundColor);
    const address = videos.getByRole('textbox', { name: t.editor.video.url, exact: true });
    const plain = await red(page.getByLabel('Location'));
    expect(await red(address)).toBe(await red(page.getByLabel('Start date')));
    expect(await red(address)).not.toBe(plain);
    expect(await red(videos.getByRole('textbox', { name: t.editor.video.title, exact: true }))).toBe(plain);
    expect(await red(page.getByRole('group', { name: 'Program' }).getByLabel('Introduction'))).toBe(plain);
    await expect(address).toHaveAccessibleDescription(new RegExp(t.editor.video.unknown.slice(0, 12)));
    // Nothing of the worker's own message reaches the editor (S25).
    await expect(strip).not.toContainText('url must be');
    await strip.getByRole('link', { name: 'Start date' }).click();
    await expect(page.getByLabel('Start date')).toBeFocused();
    // Fixed and published again: the strip goes once a new request answers.
    await page.getByLabel('Start date').fill('2026-12-01');
    await videos.getByRole('button', { name: t.editor.list.remove.replace('{item}', 'Video 1') }).click();
    await saved(page);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(strip).toHaveCount(0, CONFIRMED);
    // Taken down, so later specs do not see it.
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await unpublishFromBar(page);
    await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
  });

  test('pasted Word lists stay lists, a level-1 heading becomes level 2, and a left-out table is said in one line', async ({ page }) => {
    await createEvent(page);
    await page.getByLabel(TITLE).fill(`Límt ${run()}`);
    const item = (marker: string, text: string) =>
      `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${marker}<span>&nbsp;&nbsp;</span></span><![endif]>${text}<o:p></o:p></p>`;
    await paste(page, DESCRIPTION, `<h1>Fyrirsögn</h1>${item('·', 'Brauð')}${item('·', 'Kaka')}`);
    const box = page.getByRole('textbox', { name: DESCRIPTION });
    await expect(box.locator('h2')).toHaveText('Fyrirsögn');
    await expect(box.locator('ul > li')).toHaveText(['Brauð', 'Kaka']);
    await expect(box).not.toContainText('·');
    await expect(page.getByTestId('field-description-paste-note')).toHaveCount(0);

    await paste(page, DESCRIPTION, '<table><tr><td>CellA1</td><td>CellB1</td></tr></table><p><img src="file:///C:/mynd.png"></p>');
    await expect(page.getByTestId('field-description-paste-note')).toHaveText(t.editor.richText.droppedBoth);
    // The pasted slice's first paragraph joins the item the cursor is in ("Kaka"), as pasting does.
    await expect(box.locator('p', { hasText: 'CellA1' })).toHaveText(/CellA1$/);
    await expect(box.locator('p', { hasText: 'CellB1' })).toHaveText('CellB1');
    await saved(page);
  });

  test('a save conflict is brought into view and focused when it appears (§14, 7)', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await createEvent(page);
    await page.getByLabel(TITLE).fill('Fyrri flipi');
    await saved(page);

    const second = await context.newPage();
    await second.goto(page.url());
    await second.getByLabel(TITLE).fill('Seinni flipi');
    await saved(second);

    // The first tab edits a field far down the form, then its save is refused.
    const intro = page.getByLabel('Introduction');
    await intro.scrollIntoViewIfNeeded();
    await intro.fill('Neðst á síðunni');
    const notice = page.getByRole('alert').filter({ hasText: t.editor.conflict });
    await expect(notice).toBeInViewport(SAVED);
    await expect(notice).toBeFocused();
    await second.close();
  });

  for (const width of [1024, 1440]) {
    test(`at ${width} px the save status and the publish panel stay in view on a long form`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await createEvent(page);
      await page.getByLabel(TITLE).fill(`Langt form ${run()}`);
      await saved(page);
      await page.getByLabel('Introduction').fill('x');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByRole('status')).toBeInViewport();
      await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toBeInViewport();
    });
  }

  // Below 1024 px the panel was already pinned to the bottom (probe §13: usable at 375 px).
  test('at 1023 px the publish panel stays pinned to the bottom', async ({ page }) => {
    await page.setViewportSize({ width: 1023, height: 700 });
    await createEvent(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toBeInViewport();
  });
});
