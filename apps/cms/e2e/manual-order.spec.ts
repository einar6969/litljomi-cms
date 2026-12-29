// A12: the list of a manually ordered type (spec §5.1), as editor_demo against the local CMS and
// stack. The demo module's `partner` type is ordered by hand. Three partners are created; the list
// shows them newest first; each is moved by button, by the handle's arrow key and by dragging the
// handle, at 1440 and at 375 px, each move saved at once (the order survives a reload) and said in
// words; a move whose request fails puts the list back with a plain error; the search and the
// status filter still narrow the list. Every list here is searched for this run's names, so what
// earlier runs left in the local database does not count.
//
// NV-01, the second test: „Færa efst“ and „Færa í sæti…“ from the menu on a row, in the whole list
// (the menu is not offered under a search), by pointer and by keyboard, in the table and on the image
// cards, and at 375 px. The whole list holds earlier runs' partners too, so only this run's rows and
// the places they are sent to are asserted.
import { randomBytes } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { CMS_URL } from './support/local';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const o = t.entries.order;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PARTNER_URL = new RegExp(`^${CMS_URL}/t/demo/partner/(${UUID})$`);
const label = (s: string, title: string) => s.replace('{title}', title);

/** Creates a partner from the Partners list and names it. */
async function createPartner(page: Page, name: string): Promise<void> {
  await page.goto('/t/demo/partner');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Partners');
  await page.getByRole('link', { name: 'New partner' }).click();
  await page.waitForURL(/\/_new\?n=/);
  await page.getByLabel('Name').fill(name);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.waitForURL(PARTNER_URL);
}

const rows = (page: Page): Locator => page.locator('table.entry-table tbody tr');
/** The titles of the list, in the order shown. */
const titles = (page: Page) => rows(page).locator('td a').allTextContents();
const handle = (page: Page, title: string) => page.getByRole('button', { name: label(o.handle, title), exact: true });

/**
 * Reloads the list and waits for hydration: the order controls are disabled until then, and
 * `focus()` and raw mouse presses do not wait for a control to be enabled the way `click()` does.
 */
async function reload(page: Page, title: string): Promise<void> {
  await page.reload();
  await expect(handle(page, title)).toBeEnabled();
}

test('a manually ordered list: newest first, moved by button, key and drag at 1440 and 375 px, each saved at once', async ({ page }) => {
  const run = randomBytes(4).toString('hex');
  const [a, b, c] = ['Alfa', 'Beta', 'Gamma'].map((n) => `${n} ${run}`) as [string, string, string];
  for (const name of [a, b, c]) await createPartner(page, name);
  const list = `/t/demo/partner?q=${run}`;

  await test.step('newest first, with the order column and its help', async () => {
    await page.goto(list);
    await expect.poll(() => titles(page)).toEqual([c, b, a]);
    await expect(page.getByRole('columnheader', { name: o.column })).toBeVisible();
    await expect(page.locator('#entry-order-help')).toContainText(o.help);
    // A search is on: the help says the hidden entries keep their places.
    await expect(page.locator('#entry-order-help')).toContainText(o.filtered);
  });

  await test.step('a button moves the entry one place and says where it is now', async () => {
    await page.getByRole('button', { name: label(o.moveDown, c), exact: true }).click();
    await expect.poll(() => titles(page)).toEqual([b, c, a]);
    await expect(page.getByTestId('order-status')).toHaveText(label(o.moved, c).replace('{n}', '2').replace('{total}', '3'), SAVED);
    await reload(page, a);
    await expect.poll(() => titles(page)).toEqual([b, c, a]);
  });

  await test.step("the handle's arrow key moves it, and focus stays on it", async () => {
    await handle(page, a).focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => titles(page)).toEqual([b, a, c]);
    await expect(handle(page, a)).toBeFocused();
    await expect(page.getByTestId('order-status')).toHaveText(label(o.moved, a).replace('{n}', '2').replace('{total}', '3'), SAVED);
    await reload(page, c);
    await expect.poll(() => titles(page)).toEqual([b, a, c]);
  });

  await test.step('dragging the handle onto the upper half of another row puts it before that row', async () => {
    const from = await handle(page, c).boundingBox();
    const to = await rows(page).nth(0).boundingBox();
    if (!from || !to) throw new Error('no layout');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 4, { steps: 8 });
    await expect(rows(page).nth(0)).toHaveAttribute('data-drop', 'before');
    await page.mouse.up();
    await expect.poll(() => titles(page)).toEqual([c, b, a]);
    await expect(page.getByTestId('order-status')).toHaveText(label(o.moved, c).replace('{n}', '1').replace('{total}', '3'), SAVED);
    await reload(page, b);
    await expect.poll(() => titles(page)).toEqual([c, b, a]);
  });

  await test.step('at 375 px: every control is a 44 px target, nothing overflows, and a move works', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await reload(page, b);
    for (const name of [label(o.handle, b), label(o.moveUp, b), label(o.moveDown, b)]) {
      const box = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(box, name).not.toBeNull();
      expect(box!.width, name).toBeGreaterThanOrEqual(44);
      expect(box!.height, name).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width, name).toBeLessThanOrEqual(375);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.getByRole('button', { name: label(o.moveUp, b), exact: true }).click();
    await expect.poll(() => titles(page)).toEqual([b, c, a]);
    await expect(page.getByTestId('order-status')).toHaveText(label(o.moved, b).replace('{n}', '1').replace('{total}', '3'), SAVED);
    await reload(page, a);
    await expect.poll(() => titles(page)).toEqual([b, c, a]);

    // Dragging at 375 px, as a mouse would (a real finger was not tried).
    const from = await handle(page, a).boundingBox();
    const to = await rows(page).nth(0).boundingBox();
    if (!from || !to) throw new Error('no layout');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 4, to.y + to.height / 4, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
    // Wait for the save before reloading, as every other move does: a reload races the request.
    await expect(page.getByTestId('order-status')).toHaveText(label(o.moved, a).replace('{n}', '1').replace('{total}', '3'), SAVED);
    await reload(page, a);
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('a move whose request fails puts the list back and says so', async () => {
    await page.goto(list);
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
    // The server action is a POST to the page; fail exactly that.
    const listPage = (url: URL) => url.pathname === '/t/demo/partner';
    await page.route(listPage, (route) => (route.request().method() === 'POST' ? route.abort('failed') : route.continue()));
    await page.getByRole('button', { name: label(o.moveDown, a), exact: true }).click();
    // Within main: Next's route announcer is a role=alert too.
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(o.failed, SAVED);
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
    await page.unroute(listPage);
    await reload(page, a);
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
  });

  await test.step('the search and the status filter still narrow the list, in the same order', async () => {
    await page.goto(`/t/demo/partner?q=${encodeURIComponent(`Beta ${run}`)}`);
    await expect.poll(() => titles(page)).toEqual([b]);
    await page.goto(`/t/demo/partner?q=${run}&status=draft`);
    await expect.poll(() => titles(page)).toEqual([a, b, c]);
    await page.goto(`/t/demo/partner?q=${run}&status=published`);
    await expect(page.getByText(t.entries.filter.none)).toBeVisible();
  });
});

test('the jumps of a manually ordered list: to the top and to a numbered place, in the table and on cards', async ({ page }) => {
  const run = randomBytes(4).toString('hex');
  const [a, b, c] = ['Alfa', 'Beta', 'Gamma'].map((n) => `${n} ${run}`) as [string, string, string];
  for (const name of [a, b, c]) await createPartner(page, name);
  const WHOLE = '/t/demo/partner';
  const more = (title: string) => page.getByRole('button', { name: label(o.more, title), exact: true });
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
  const dialog = page.getByTestId('order-place-dialog');
  const place = dialog.getByLabel(o.placeLabel);
  /** The place of this run's entry among all the rows shown, counted from 1. */
  const placeOf = async (title: string) => (await titles(page)).indexOf(title) + 1;
  const total = () => rows(page).count();
  const moved = async (title: string, n: number) => label(o.moved, title).replace('{n}', String(n)).replace('{total}', String(await total()));

  await test.step('under a search the menu is not offered, and the step moves stay', async () => {
    await page.goto(`${WHOLE}?q=${run}`);
    await expect(handle(page, a)).toBeEnabled();
    await expect(more(a)).toHaveCount(0);
    await expect(page.getByRole('button', { name: label(o.moveUp, a), exact: true })).toBeVisible();
  });

  await test.step('the whole list has the menu on every row, with both jumps', async () => {
    await page.goto(WHOLE);
    await expect(handle(page, a)).toBeEnabled();
    // New entries come first: this run's three lead the list.
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([c, b, a]);
    await expect(page.locator('[data-order-more]')).toHaveCount(await total());
    await more(a).click();
    await expect(item(o.toTop)).toBeVisible();
    await expect(item(o.toPlace)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more(a)).toBeFocused();
  });

  await test.step('„Færa efst“ is one move, saved at once and said in words', async () => {
    await more(a).click();
    await item(o.toTop).click();
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([a, c, b]);
    await expect(page.getByTestId('order-status')).toHaveText(await moved(a, 1), SAVED);
    await expect(page.locator('tr[data-return]')).toHaveCount(1);
    await reload(page, a);
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([a, c, b]);
    // The entry at the top is not offered the top.
    await more(a).click();
    await expect(item(o.toTop)).toBeDisabled();
    await page.keyboard.press('Escape');
  });

  await test.step('„Færa í sæti…“ asks for the number, refuses what is no place, and says where the entry went', async () => {
    await more(a).click();
    await item(o.toPlace).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: o.placeTitle })).toBeVisible();
    await expect(dialog).toContainText(`„${a}“`);
    await expect(place).toBeFocused();
    const count = await total();
    await expect(dialog).toContainText(o.placeHelp.replace('{total}', String(count)).replace('{n}', '1'));
    for (const wrong of ['0', String(count + 1), 'þrjú']) {
      await place.fill(wrong);
      await place.press('Enter');
      await expect(dialog.getByRole('alert')).toHaveText(o.placeInvalid.replace('{total}', String(count)));
    }
    await place.fill('1');
    await place.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(o.placeSame.replace('{n}', '1'));
    await place.fill('3');
    await dialog.getByRole('button', { name: o.placeMove, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([c, b, a]);
    await expect(page.getByTestId('order-status')).toHaveText(await moved(a, 3), SAVED);
    // The focus is on the entry's own menu, in its new place.
    await expect(more(a)).toBeFocused();
    await reload(page, a);
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([c, b, a]);
  });

  await test.step('by keyboard alone: the menu, the dialog, the number, Enter; Escape leaves the list as it was', async () => {
    // The menu puts the focus on its first item a moment after it opens: an arrow pressed before
    // that is the trigger's, so each key waits for what the one before it did.
    const toPlaceByKeys = async () => {
      await page.keyboard.press('Enter');
      await expect(item(o.toTop)).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(item(o.toPlace)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(place).toBeFocused();
    };
    await more(b).focus();
    await toPlaceByKeys();
    await page.keyboard.type('1');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(more(b)).toBeFocused();
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([c, b, a]);

    await toPlaceByKeys();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([b, c, a]);
    await expect(page.getByTestId('order-status')).toHaveText(await moved(b, 1), SAVED);
  });

  await test.step('a move the server refuses is said inside the dialog, and the list is put back', async () => {
    const listPage = (url: URL) => url.pathname === WHOLE;
    await page.route(listPage, (route) => (route.request().method() === 'POST' ? route.abort('failed') : route.continue()));
    await more(a).click();
    await item(o.toPlace).click();
    await place.fill('1');
    await place.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(o.failed, SAVED);
    await expect(dialog).toBeVisible();
    await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual([b, c, a]);
    await page.unroute(listPage);
    await dialog.getByRole('button', { name: t.trash.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('at 375 px the menu ends the second line of a row, inside the window, and the title keeps its room', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await reload(page, a);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const menu = (await more(a).boundingBox())!;
    const down = (await page.getByRole('button', { name: label(o.moveDown, a), exact: true }).boundingBox())!;
    expect(menu.x + menu.width).toBeLessThanOrEqual(375);
    // Under the move buttons, not beside them.
    expect(menu.y).toBeGreaterThanOrEqual(down.y + down.height - 12);
    await more(a).click();
    await item(o.toTop).click();
    await expect.poll(() => placeOf(a)).toBe(1);
    await expect(page.getByTestId('order-status')).toHaveText(await moved(a, 1), SAVED);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('on the image cards the same menu says „Færa fremst“, and a jump lands where it says', async () => {
    await reload(page, a);
    await page.getByRole('button', { name: t.library.view.grid }).click();
    const names = () => page.locator('.tiles .tile-name').allTextContents();
    await expect.poll(async () => (await names()).slice(0, 3)).toEqual([a, b, c]);
    await more(c).click();
    await expect(item(o.toFront)).toBeVisible();
    await expect(item(o.toTop)).toHaveCount(0);
    await item(o.toFront).click();
    await expect.poll(async () => (await names()).slice(0, 3)).toEqual([c, a, b]);
    await more(c).click();
    await item(o.toPlace).click();
    await place.fill('2');
    await place.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await names()).slice(0, 3)).toEqual([a, c, b]);
    // At 375 px the cards stand two abreast, and the menu is on the picture's corner, inside its card.
    await page.setViewportSize({ width: 375, height: 800 });
    const card = (await page.locator('.tiles > li').filter({ hasText: c }).boundingBox())!;
    const menu = (await more(c).boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(card.x);
    expect(menu.x + menu.width).toBeLessThanOrEqual(card.x + card.width);
    expect(menu.y).toBeGreaterThanOrEqual(card.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // Back to the table, which the other specs of this list expect to find remembered or not at all.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: t.library.view.list }).click();
  });
});
