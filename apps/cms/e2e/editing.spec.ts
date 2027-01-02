// Task 23: entry list, new entry, generated form, autosave, conflict and the slug, as editor_labak
// (the session saved by the editor-session setup project), against the local CMS and stack.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { editorHeadersOf, entryDetail } from './support/editor-api';
import { SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

// The labak module's own field labels (its type is the news type with Icelandic labels).
const TITLE = 'Titill';
const DATE = 'Dagsetning';
const BODY = 'Meginmál';
const SAVED = { timeout: 10_000 };

test('creates a news entry and autosaves', async ({ page }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Brauð ársins 2025');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  // Since Task 24 every field kind of the news type has a component, so no field shows the
  // component-less notice (decision 37.6; that notice is unit-tested with the form's fields).
  await expect(page.getByText(t.editor.unsupportedField)).toHaveCount(0);

  // The title is in the draft after a reload, and the entry is in the list under it.
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Brauð ársins 2025');
  await page.getByRole('link', { name: t.entries.back }).click();
  await expect(page.getByRole('link', { name: 'Brauð ársins 2025' }).first()).toBeVisible();
});

// M2-10: the list's title search and status filter, with the state in the URL.
test('the entry list searches titles and filters by status, kept in the URL', async ({ page }) => {
  const word = `Leitarorð${randomBytes(4).toString('hex')}`;
  await createNews(page);
  await page.getByLabel(TITLE).fill(`Kleinur ${word}`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByRole('link', { name: t.entries.back }).click();

  // Case-insensitive substring: the lower-case word finds the entry, and only it.
  const search = page.getByRole('search', { name: t.entries.filter.label });
  await search.getByLabel(t.entries.filter.search).fill(word.toLowerCase());
  await search.getByLabel(t.entries.filter.search).press('Enter');
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(word.toLowerCase())}(&|$)`));
  await expect(page.getByRole('link', { name: `Kleinur ${word}` })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);

  // A draft is found under "Uppkast", not under "Birt"; a status is a link that keeps the search,
  // and a reload keeps the search and the filter.
  const status = page.getByRole('navigation', { name: t.entries.filter.status });
  // A tab is named by its status and its count ("Birt 3").
  const tab = (label: string) => status.getByRole('link', { name: new RegExp(`^${label}( \\d+)?$`) });
  await tab(t.entries.statuses.published).click();
  await expect(page).toHaveURL(/[?&]status=published(&|$)/);
  await expect(page.getByText(t.entries.filter.none)).toBeVisible();
  await page.reload();
  await expect(search.getByLabel(t.entries.filter.search)).toHaveValue(word.toLowerCase());
  await expect(tab(t.entries.statuses.published)).toHaveAttribute('aria-current', 'true');
  // A new search keeps the status in force.
  await search.getByLabel(t.entries.filter.search).press('Enter');
  await expect(page).toHaveURL(/[?&]status=published(&|$)/);
  await tab(t.entries.statuses.draft).click();
  await expect(page).toHaveURL(/[?&]status=draft(&|$)/);
  await expect(page.getByRole('link', { name: `Kleinur ${word}` })).toBeVisible();

  // Clearing the filter goes back to the plain list.
  await page.getByRole('link', { name: t.entries.filter.clear }).click();
  await expect(page).toHaveURL(/\/t\/labak\/news$/);
  await expect(search.getByLabel(t.entries.filter.search)).toHaveValue('');
});

test('a second tab editing the same entry gives the first the conflict notice and keeps its text', async ({ page, context }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Fyrsti flipi');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByLabel(TITLE).fill('Annar flipi');
  await expect(second.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.getByLabel(TITLE).fill('Fyrsti flipi, meira');
  // (Next.js's own route announcer is also an alert, so the notice is picked by its text.)
  const notice = page.getByRole('alert').filter({ hasText: t.editor.conflict });
  await expect(notice).toBeVisible(SAVED);
  await expect(page.getByLabel(TITLE)).toHaveValue('Fyrsti flipi, meira');

  // M2-11: the differing field is shown with both values, and "keep mine" saves on top of theirs.
  const row = notice.getByTestId('conflict-field');
  await expect(row).toHaveCount(1, SAVED);
  await expect(row).toContainText(TITLE);
  await expect(row.locator('[data-side="theirs"]')).toContainText('Annar flipi');
  await expect(row.locator('[data-side="mine"]')).toContainText('Fyrsti flipi, meira');
  await notice.getByRole('button', { name: t.editor.resolve.keepMine }).click();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Fyrsti flipi, meira');

  // The second tab is now stale: it reloads theirs and keeps editing on top of it.
  await second.getByLabel(TITLE).fill('Annar flipi, meira');
  const secondNotice = second.getByRole('alert').filter({ hasText: t.editor.conflict });
  await expect(secondNotice.getByTestId('conflict-field')).toHaveCount(1, SAVED);
  await secondNotice.getByRole('button', { name: t.editor.resolve.reloadTheirs }).click();
  await expect(second.getByLabel(TITLE)).toHaveValue('Fyrsti flipi, meira');
  await second.getByLabel(TITLE).fill('Fyrsti flipi, lagað');
  await expect(second.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(page.getByLabel(TITLE)).toHaveValue('Fyrsti flipi, lagað');
});

// Tenants never see or set a slug: the autosave keeps it in step with the title, and a taken slug
// gets a number.
test('the slug follows the title out of sight, and a taken slug gets a number', async ({ page }) => {
  // A fresh title per run: the local database keeps earlier runs' entries.
  const tag = randomBytes(5).toString('hex');
  const statusRead = page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/publication_status`));
  const first = await createNews(page);
  const editor = await editorHeadersOf(await statusRead);
  await expect(page.getByLabel('Slóð')).toHaveCount(0);

  const slugOf = (id: string) => () => entryDetail<{ slug: string | null }>(editor, id).then((entry) => entry.slug);

  await page.getByLabel(TITLE).fill(`Brauð ${tag}`);
  await expect.poll(slugOf(first), SAVED).toBe(`braud-${tag}`);

  await page.getByLabel(TITLE).fill(`Kaka ${tag}`);
  await expect.poll(slugOf(first), SAVED).toBe(`kaka-${tag}`);

  const second = await createNews(page);
  await page.getByLabel(TITLE).fill(`Kaka ${tag}`);
  await expect.poll(slugOf(second), SAVED).toBe(`kaka-${tag}-2`);
});

// Decision 39.3: the rich-text area is named by its field label.
test('the rich-text area has its field label as its accessible name', async ({ page }) => {
  await createNews(page);
  const body = page.getByRole('textbox', { name: BODY });
  await expect(body).toHaveAttribute('contenteditable', 'true');
  await expect(body).toHaveAccessibleName(BODY);
});

// A mark set over a line break was set on the break too, which the format refuses: the text stopped being
// saved until the mark was taken off. The field has none of the options of decision 122.4.
test('bold over words with a line break between them is saved', async ({ page }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Feitletrað yfir línuskil');
  const body = page.getByRole('textbox', { name: BODY });
  await body.click();
  await page.keyboard.type('Fyrri lína');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Seinni lína');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: t.editor.richText.bold, exact: true }).click();
  await expect(body.locator('strong').first()).toBeVisible();
  await expect(page.getByText(t.editor.richText.invalid)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  // Saved as it stands: both lines are bold, with the break between them, after a reload.
  await page.reload();
  const again = page.getByRole('textbox', { name: BODY });
  await expect(again.locator('strong')).toHaveText(['Fyrri lína', 'Seinni lína']);
  await expect(again.locator('p').first().locator('br')).not.toHaveCount(0);
});

// OB-07 (Phase V, increment 0): Markdown-style typing. The rich text's input rules are on
// (packages/rich-text/src/tiptap.ts leaves the headings of levels 2 and 3 and both lists in the starter
// kit), so `## `, `### `, `- ` and `1. ` typed at the start of a line turn it into a heading or a list.
// They are typed key by key, as a person types them: text put in at once (`fill`, a paste) goes past
// the rules, which is probably why an earlier probe saw nothing convert.
test('typing ## , ### , - and 1. at the start of a line turns it into a heading or a list', async ({ page }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Markdown í meginmáli');
  const body = page.getByRole('textbox', { name: BODY });
  await body.click();
  const type = (text: string) => page.keyboard.type(text, { delay: 20 });
  const pressed = (name: string) => page.getByRole('button', { name, exact: true });

  await test.step('## and a space: a heading', async () => {
    await type('## ');
    await expect(body.locator('h2')).toHaveCount(1);
    await expect(pressed(t.editor.richText.heading2)).toHaveAttribute('aria-pressed', 'true');
    await type('Fyrirsögn');
    await expect(body.locator('h2')).toHaveText('Fyrirsögn');
  });

  await test.step('### and a space: a subheading', async () => {
    // Enter at the end of a heading starts a paragraph.
    await page.keyboard.press('Enter');
    await type('### ');
    await expect(body.locator('h3')).toHaveCount(1);
    await expect(pressed(t.editor.richText.heading3)).toHaveAttribute('aria-pressed', 'true');
    await type('Millifyrirsögn');
    await expect(body.locator('h3')).toHaveText('Millifyrirsögn');
  });

  await test.step('- and a space: a bulleted list', async () => {
    await page.keyboard.press('Enter');
    await type('- ');
    await expect(body.locator('ul > li')).toHaveCount(1);
    await expect(pressed(t.editor.richText.bulletList)).toHaveAttribute('aria-pressed', 'true');
    await type('Fyrsta');
    await page.keyboard.press('Enter');
    await type('Annað');
    await expect(body.locator('ul > li')).toHaveText(['Fyrsta', 'Annað']);
  });

  await test.step('1. and a space: a numbered list', async () => {
    // Enter in an empty item leaves the list.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await type('1. ');
    await expect(body.locator('ol > li')).toHaveCount(1);
    await expect(pressed(t.editor.richText.orderedList)).toHaveAttribute('aria-pressed', 'true');
    await type('Eitt');
    await page.keyboard.press('Enter');
    await type('Tvö');
    await expect(body.locator('ol > li')).toHaveText(['Eitt', 'Tvö']);
  });

  // What was typed to ask for them is gone from the text.
  await expect(body).not.toContainText('#');
  await expect(body).not.toContainText('- ');
  await expect(body).not.toContainText('1.');
  await expect(body.locator('h2')).toHaveText('Fyrirsögn');
  await expect(body.locator('h3')).toHaveText('Millifyrirsögn');

  // Saved as that structure: it comes back after a reload.
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  const again = page.getByRole('textbox', { name: BODY });
  await expect(again.locator('h2')).toHaveText('Fyrirsögn');
  await expect(again.locator('h3')).toHaveText('Millifyrirsögn');
  await expect(again.locator('ul > li')).toHaveText(['Fyrsta', 'Annað']);
  await expect(again.locator('ol > li')).toHaveText(['Eitt', 'Tvö']);
});

// Decision 39.3: keyboard date entry. The same keys are typed into a plain, uncontrolled
// <input type="date"> on a page with no network (page.setContent) in the same browser context and
// locale, and into our field; our field must give exactly what the plain input gives. The segment
// order is found by experiment, not from Intl: Intl's order differed from the input's in the first
// run. Result (2026-11-02): headless Chromium uses day-month-year for both is-IS and en-US,
// whatever Playwright's locale; "14112026" gives 2026-11-14 in the plain input and in ours, so
// DateField handles keyboard input correctly. A browser whose date input uses another order (such
// as month-day-year) needs the keys in that order.
const WALKTHROUGH_KEYS = '14112026';
const DATE_DIGITS = { day: '14', month: '11', year: '2026' } as const;
type Segment = keyof typeof DATE_DIGITS;
const SEGMENT_ORDERS: Segment[][] = [
  ['day', 'month', 'year'],
  ['month', 'day', 'year'],
  ['year', 'month', 'day'],
  ['year', 'day', 'month'],
  ['day', 'year', 'month'],
  ['month', 'year', 'day'],
];

/** What a plain, uncontrolled date input reports after `keys` are typed into it, focused and empty. */
async function plainDateValue(plain: Page, keys: string): Promise<string> {
  await plain.setContent('<label>Plain<input type="date" id="plain"></label>');
  const input = plain.locator('#plain');
  await input.focus();
  await plain.keyboard.type(keys);
  return input.inputValue();
}

/** Prints a keyboard-date finding in the run's output (the list reporter shows a test's stdout). */
function recordDateFinding(finding: string): void {
  console.log(`keyboard date entry, ${finding}`);
}

/** The segment order for which a plain date input turns the keys for 14 Nov 2026 into 2026-11-14. */
async function browserSegmentOrder(plain: Page): Promise<Segment[]> {
  for (const order of SEGMENT_ORDERS) {
    if ((await plainDateValue(plain, order.map((part) => DATE_DIGITS[part]).join(''))) === '2026-11-14') return order;
  }
  throw new Error('no segment order gives 2026-11-14 in a plain date input');
}

for (const locale of ['is-IS', 'en-US']) {
  test.describe(`keyboard date entry (${locale})`, () => {
    test.use({ locale });

    test('our date field takes typed keys exactly as a plain date input does', async ({ page, context }) => {
      const plain = await context.newPage();
      const expected = await plainDateValue(plain, WALKTHROUGH_KEYS);
      await plain.close();
      await createNews(page);
      const date = page.getByLabel(DATE);
      await date.focus();
      await page.keyboard.type(WALKTHROUGH_KEYS);
      recordDateFinding(`${locale}: "${WALKTHROUGH_KEYS}" gives "${expected}" in a plain input, "${await date.inputValue()}" in ours`);
      await expect(date).toHaveValue(expected);
    });

    test('a date typed in the browser\'s segment order is saved', async ({ page, context }) => {
      const plain = await context.newPage();
      const order = await browserSegmentOrder(plain);
      await plain.close();
      const keys = order.map((part) => DATE_DIGITS[part]).join('');
      recordDateFinding(`${locale}: the date input's segment order is ${order.join('-')} → ${keys}`);

      await createNews(page);
      const date = page.getByLabel(DATE);
      await date.focus();
      await page.keyboard.type(keys);
      await expect(date).toHaveValue('2026-11-14');
      await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
      await page.reload();
      await expect(page.getByLabel(DATE)).toHaveValue('2026-11-14');
    });
  });
}

// Review focus 1: the session ends while the editor is typing.
test('an expired session shows the sign-in notice and keeps the text on the screen', async ({ page, context }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Fyrir útskráningu');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await context.clearCookies();
  await page.getByLabel(TITLE).fill('Eftir útskráningu');
  await expect(page.getByRole('alert').filter({ hasText: t.editor.signedOut })).toBeVisible(SAVED);
  await expect(page.getByLabel(TITLE)).toHaveValue('Eftir útskráningu');
});
