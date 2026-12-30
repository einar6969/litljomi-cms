// Decision 117: two editors of one site at one entry. Each sees that the other has it open and who saved it last,
// and notes go between them, while the draft stays as it is. As two throwaway editors: an editor hears who has an
// entry open for 10 entries in ten minutes, which the suite's own editors have often used up.
import { randomBytes } from 'node:crypto';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeDemoAccount, removeUser } from './support/console-admin';
import { newDemoEvent } from './support/demo-release';
import { createEvent } from './support/editor';
import { editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { chooseFromMenu, untilHydrated } from './support/entry-bar';
import { pressTab } from './support/keyboard';
import { SUPABASE_URL } from './support/local';
import { signIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';

const n = t.people.notes;
const NAME = 'Birkir Valsson';
const SAVED = { timeout: 10_000 };
const PHONE = { width: 375, height: 812 };

type Editor = { id: string; context: BrowserContext; page: Page };
async function editorNamed(browser: Browser, name: string): Promise<Editor> {
  const { id, email } = await arrangeDemoAccount(name);
  const context = await newLoopbackContext(browser);
  const page = await context.newPage();
  await signIn(page, email);
  return { id, context, page };
}
const editors: Editor[] = [];
let page: Page;
let birkir: Page;
test.beforeAll(async ({ browser }) => {
  for (const name of ['Sara Jónsdóttir', NAME]) editors.push(await editorNamed(browser, name));
  birkir = editors[1]!.page;
});
test.beforeEach(async () => {
  page = await editors[0]!.context.newPage();
});
test.afterEach(() => page.close());
test.afterAll(async () => {
  for (const { id, context } of editors) {
    await context.close();
    await removeUser(id);
  }
});

const card = (page: Page) => page.getByTestId('entry-notes');
const form = (page: Page) => page.getByTestId('note-form');
const text = (page: Page) => form(page).getByRole('textbox', { name: n.text });
const noteWith = (page: Page, words: string) => page.getByTestId('note').filter({ hasText: words });
const location = (page: Page) => page.locator('#field-location');
const said = (page: Page) => page.getByTestId('here');
const chooseOn = async (page: Page, note: Locator, item: string) => {
  await note.getByRole('button', { name: n.menu }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
};
/** As a tab that is shown again: the page says and asks at once, not at its next half-minute. */
const askAgain = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
const session = (page: Page): Promise<EditorHeaders> => page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/`)).then(editorHeadersOf);
const versionOf = async (editor: EditorHeaders, id: string) => (await entryDetail<{ draft_version: number }>(editor, id)).draft_version;

test('one sees that the other has the entry open and saved it last, and a note written by one is removed by the other; the draft stays as it is', async () => {
  const api = session(page);
  const id = await createEvent(page);
  const address = `/t/demo/event/${id}`;

  // The other opens it, writes in it and saves.
  await birkir.goto(address);
  await location(birkir).fill('Harpa');
  await expect(birkir.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(birkir.getByTestId('last-saved')).toHaveCount(0);

  await page.goto(address);
  await untilHydrated(page);
  await expect(said(page)).toHaveText(`${NAME} er með þessa færslu opna`);
  await expect(page.getByTestId('last-saved')).toContainText(t.people.lastSaved.replace('{name}', NAME).split('{time}')[0]!);
  await expect(page.getByRole('status')).toHaveCount(1);
  const editor = await api;
  const before = await versionOf(editor, id);

  // A note on the entry, due today, and one on a field.
  const [bench, place] = [`Bekkirnir ${randomBytes(4).toString('hex')}`, `Salurinn ${randomBytes(4).toString('hex')}`];
  await card(page).getByRole('button', { name: n.addNamed }).click();
  await expect(text(page)).toBeFocused();
  await text(page).fill(`${bench}\n<b>önnur lína</b>`);
  await form(page).getByLabel(n.remindOn).fill(new Date().toISOString().slice(0, 10));
  await form(page).getByRole('button', { name: n.save }).click();
  await expect(noteWith(page, bench)).toContainText('<b>önnur lína</b>');
  await expect(noteWith(page, bench).locator('[data-due]')).toBeVisible();
  await expect(card(page).getByRole('button', { name: n.addNamed })).toBeFocused();
  await page.locator('[data-field="location"]').hover();
  await page.locator('[data-field="location"]').getByRole('button', { name: n.addToField }).click();
  await text(page).fill(place);
  await form(page).getByRole('button', { name: n.save }).click();
  await expect(card(page).getByRole('link', { name: 'Location' })).toBeVisible();

  // The other finds both, and may remove what is not theirs, but not change it.
  await birkir.goto(address);
  await untilHydrated(birkir);
  await expect(noteWith(birkir, bench)).toBeVisible();
  await expect(noteWith(birkir, place)).toHaveCount(0);
  await location(birkir).click();
  await expect(birkir.getByTestId('field-notes')).toContainText(place);
  await noteWith(birkir, bench).getByRole('button', { name: n.menu }).click();
  await expect(birkir.getByRole('menuitem', { name: n.change, exact: true })).toHaveCount(0);
  await birkir.getByRole('menuitem', { name: n.remove, exact: true }).click();
  await expect(noteWith(birkir, bench)).toHaveCount(0);

  await page.reload();
  await untilHydrated(page);
  await expect(card(page).getByRole('link', { name: 'Location' })).toBeVisible();
  await expect(noteWith(page, bench)).toHaveCount(0);
  expect(await versionOf(editor, id)).toBe(before);

  // The reader's own save: the line of the other's goes.
  await location(page).fill('Harpa, Norðurljós');
  await expect(page.getByTestId('last-saved')).toHaveCount(0, SAVED);
  expect(await versionOf(editor, id)).toBe(before + 1);
});

test('nothing moves as the other comes and goes, wide or on a phone, and there a press on the face says who', async () => {
  const id = await createEvent(page);
  const address = `/t/demo/event/${id}`;
  for (const size of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(size);
    await birkir.goto('/t/demo');
    await page.goto(address);
    await untilHydrated(page);
    await expect(said(page)).toHaveText('');
    const places = () => page.evaluate(() => ['.bar-back', '.bar-icon', '.bar-status', '.ed-head', '.ed-sec'].map((s) => document.querySelector(s)!.getBoundingClientRect()).map(({ x, y, height }) => [x, y, height].map(Math.round).join()));
    const before = await places();
    await birkir.goto(address);
    await untilHydrated(birkir);
    await expect(async () => {
      await askAgain(page);
      await expect(said(page)).toHaveText(/\S/, { timeout: 1_000 });
    }).toPass(SAVED);
    expect(await places()).toEqual(before);
    const sentence = `${NAME} er með þessa færslu opna`;
    const face = page.getByRole('button', { name: sentence });
    if (size === PHONE) {
      await face.click();
      await expect(page.getByRole('tooltip').filter({ hasText: sentence })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    } else {
      await expect(face).toBeHidden();
      await expect(page.locator('.here-words')).toBeInViewport({ ratio: 1 });
      // At the end of the way back's row, over the form's edge, and on its line.
      const [line, back, sec] = await Promise.all(['.here-line', '.bar-back', '.ed-sec'].map(async (at) => (await page.locator(at).first().boundingBox())!));
      expect(Math.abs(line!.x + line!.width - (sec!.x + sec!.width))).toBeLessThanOrEqual(1);
      expect(Math.abs(line!.y + line!.height / 2 - (back!.y + back!.height / 2))).toBeLessThanOrEqual(1);
    }
  }
});

test('on a phone a single page says its name in the bar only when its heading is out of view, whoever else is there', async () => {
  await page.setViewportSize({ width: 375, height: 480 });
  const address = '/t/demo/site-info';
  await birkir.goto('/t/demo');
  await page.goto(address);
  await expect(page.locator('main[data-entry]')).toBeVisible();
  await untilHydrated(page);
  const name = page.locator('.bar-name');
  const heading = page.getByRole('heading', { level: 1 });
  const inTurn = async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(heading).toBeInViewport();
    await expect(name).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(heading).not.toBeInViewport();
    await expect(name).toBeVisible();
    await expect(name).toHaveText((await heading.textContent())!);
    // And clear of the state beside it.
    const [a, b] = [(await name.boundingBox())!, (await page.locator('.bar-status').boundingBox())!];
    expect(a.y + a.height <= b.y + 1 || a.x + a.width <= b.x + 1).toBe(true);
  };
  await expect(said(page)).toHaveText('');
  await inTurn();
  await birkir.goto(address);
  await expect(async () => {
    await askAgain(page);
    await expect(page.locator('.here-face')).toBeVisible({ timeout: 1_000 });
  }).toPass(SAVED);
  await inTurn();
});

test('the bar holds everything in one row, and nothing in it moves as the other comes: a face, the menu of other pages and „Reyna aftur“', async () => {
  await newDemoEvent(page, `Viðburður ${randomBytes(3).toString('hex')}`);
  const address = page.url();
  await expect(page.getByRole('button', { name: t.preview.otherPages })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // A publish that failed before its commit: „Reyna aftur“ takes the place of „Birta“, beside all the rest. Only the
  // browser's read says so; nothing on the stack.
  await page.route('**/rest/v1/publication_status*', async (route) => {
    const response = await route.fetch();
    const read = (await response.json()) as Record<string, unknown> | Record<string, unknown>[];
    const failed = (r: Record<string, unknown>) => ({ ...r, status: 'failed' });
    await route.fulfill({ response, json: Array.isArray(read) ? read.map(failed) : failed(read) });
  });
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.locator('.bar-acts').getByRole('button', { name: t.publish.controls.retry })).toBeVisible();
  const row = () =>
    page.locator('.bar-row').evaluate((bar) => {
      const shown = [...bar.querySelectorAll<HTMLElement>('.bar-back, .bar-status, .bar-icon, .bar-acts > *, .here-face')].filter((el) => el.getClientRects().length > 0);
      const boxes = shown.map((el) => ({ face: el.matches('.here-face'), state: el.matches('.bar-status'), box: el.getBoundingClientRect() })).sort((a, b) => a.box.x - b.box.x);
      const edge = bar.getBoundingClientRect();
      return {
        // The state's width is its words' own: the stack's release lands meanwhile, and „Á vef“ is narrower than „Á leið“.
        places: boxes.filter(({ face }) => !face).map(({ state, box }) => [box.x, box.y, state ? 0 : box.width, box.height].map(Math.round).join()),
        face: boxes.some(({ face }) => face),
        over: Math.max(...boxes.map(({ box }) => box.right - edge.right), document.documentElement.scrollWidth - document.documentElement.clientWidth),
        overlap: Math.max(...boxes.slice(1).map(({ box }, i) => boxes[i]!.box.right - box.x)),
        // One row: every middle on the same line (what failed is said under it, in a row of its own).
        off: Math.max(...boxes.map(({ box }) => Math.abs(box.y + box.height / 2 - (boxes[0]!.box.y + boxes[0]!.box.height / 2)))),
      };
    });
  for (const width of [1024, 1279]) {
    await page.setViewportSize({ width, height: 800 });
    await birkir.goto('/t/demo');
    await expect(async () => {
      await askAgain(page);
      await expect(said(page)).toHaveText('', { timeout: 1_000 });
    }).toPass(SAVED);
    const alone = await row();
    expect(alone.face).toBe(false);
    await birkir.goto(address);
    await expect(async () => {
      await askAgain(page);
      await expect(page.locator('.here-face')).toBeVisible({ timeout: 1_000 });
    }).toPass(SAVED);
    const both = await row();
    expect(both.face).toBe(true);
    expect(both.places, `${width}`).toEqual(alone.places);
    expect([both.off <= 1, both.over <= 0.5, both.overlap <= 0.5], `${width}: ${JSON.stringify(both)}`).toEqual([true, true, true]);
  }
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('an unsaved note is there when the editor comes back to the entry, the browser asks before it is lost, and ⌘S saves it', async () => {
  const id = await createEvent(page);
  await page.goto(`/t/demo/event/${id}`);
  await untilHydrated(page);
  await card(page).getByRole('button', { name: n.addNamed }).click();
  await text(page).fill('Hálfur minnispunktur');
  await page.locator('.bar-back').click();
  await page.waitForURL(/\/t\/demo\/event(#.*)?$/);
  await page.goBack();
  await untilHydrated(page);
  await expect(text(page)).toHaveValue('Hálfur minnispunktur');

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  await text(page).click();
  await page.evaluate(() => setTimeout(() => window.location.reload(), 0));
  await expect.poll(() => asked).toEqual(['beforeunload']);
  await expect(text(page)).toHaveValue('Hálfur minnispunktur');

  await text(page).press('ControlOrMeta+s');
  await expect(noteWith(page, 'Hálfur minnispunktur')).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  // Saved: nothing is asked.
  await page.reload();
  await untilHydrated(page);
  await expect(noteWith(page, 'Hálfur minnispunktur')).toBeVisible();
  expect(asked).toHaveLength(1);
});

test('by keyboard: a note on a field, changed and removed, with the focus never lost', async () => {
  await createEvent(page);
  await untilHydrated(page);
  const field = page.locator('[data-field="location"]');
  const add = field.getByRole('button', { name: n.addToField });
  await location(page).focus();
  await pressTab(page);
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(text(page)).toBeFocused();
  await page.keyboard.type('Stóri salurinn');
  await form(page).getByRole('button', { name: n.save }).focus();
  await page.keyboard.press('Enter');
  // Back at the field's label: the mark of what is there now.
  await expect(field.getByRole('button', { name: n.hasNote })).toBeFocused();
  const menu = field.getByRole('button', { name: n.menu });
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: n.change, exact: true }).press('Enter');
  await expect(text(page)).toBeFocused();
  await expect(text(page)).toHaveValue('Stóri salurinn');
  await text(page).fill('Litli salurinn');
  await form(page).getByRole('button', { name: n.save }).press('Enter');
  await expect(menu).toBeFocused();
  await expect(page.getByTestId('field-notes')).toContainText('Litli salurinn');
  await menu.press('Enter');
  await page.getByRole('menuitem', { name: n.remove, exact: true }).press('Enter');
  await expect(page.getByTestId('field-notes')).toHaveCount(0);
  await expect(add).toBeFocused();
});

test('on a phone: the first note is written from „Meira“ and then stands under the title, and everything there is 44 px to a finger', async () => {
  await page.setViewportSize(PHONE);
  await createEvent(page);
  await untilHydrated(page);
  await expect(card(page)).toHaveCount(0);
  await chooseFromMenu(page, n.addNamed);
  await expect(text(page)).toBeFocused();
  await text(page).fill('Athuga gjaldið');
  for (const name of [n.save, n.cancel]) expect((await form(page).getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await form(page).getByRole('button', { name: n.save }).click();
  const note = noteWith(page, 'Athuga gjaldið');
  await expect(note).toBeVisible();
  const menu = (await note.getByRole('button', { name: n.menu }).boundingBox())!;
  expect(Math.min(menu.width, menu.height)).toBeGreaterThanOrEqual(44);
  await chooseOn(page, note, n.remove);
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: t.entries.bar.more })).toBeFocused();

  // At a field's label, the mark and the button beside it: a finger's 44 px each, which the other doesn't take from.
  const field = page.locator('[data-field="location"]');
  await field.getByRole('button', { name: n.addToField }).click();
  await text(page).fill('Stóri salurinn');
  await form(page).getByRole('button', { name: n.save }).click();
  const mark = field.getByRole('button', { name: n.hasNote });
  await mark.hover();
  await expect(mark).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const [first, second] = [(await mark.boundingBox())!, (await field.getByRole('button', { name: n.addToField }).boundingBox())!];
  expect(Math.min(first.width, second.width)).toBeGreaterThanOrEqual(44);
  expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
  // In height the two are drawn smaller than they are pressed.
  const reaches = (y: number) => page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.memo-mark') !== null, [first.x + first.width / 2, y]);
  const middle = first.y + first.height / 2;
  let height = 0;
  for (let y = middle - 40; y < middle + 40; y += 1) if (await reaches(y)) height += 1;
  expect(height).toBeGreaterThanOrEqual(44);
});
