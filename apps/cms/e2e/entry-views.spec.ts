// The views of a list (decision 103.3) and the order of a hand-ordered one in them, against the local
// CMS and stack. The demo module offers its lists as a table and as image cards: `partner` is ordered by
// hand, `event` is not. The compact cards are the DLD module's, in a tenant of its own (console-admin's
// arrange-workspace). What every view does with a move is in entry-collection.test.tsx; here are the
// things only a browser has: the layout, the pointer, the finger, the cookie and the requests.
import { randomBytes } from 'node:crypto';
import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeWorkspace } from './support/console-admin';
import { PERSONA_PASSWORD } from './support/personas';
import { sessionState } from './support/session';
import { submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';

const SAVED = { timeout: 10_000 };
const o = t.entries.order;
const run = randomBytes(4).toString('hex');
const NAMES = ['Alfa', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'].map((n) => `${n} ${run}`);
const [A, B, , , , Z] = NAMES as [string, string, string, string, string, string];
const LIST = '/t/demo/partner';
const MINE = `${LIST}?q=${run}`;

const cards = (page: Page) => page.locator('.tiles > li');
const card = (page: Page, title: string) => cards(page).filter({ hasText: title });
const names = (page: Page) => page.locator('.tiles .tile-name').allTextContents();
const grip = (page: Page, title: string) => card(page, title).locator('[data-handle]');
const gridButton = (page: Page) => page.getByRole('button', { name: t.library.view.grid });
const tableButton = (page: Page) => page.getByRole('button', { name: t.library.view.list });
const movedTo = (title: string, n: number, total: number) => o.moved.replace('{title}', title).replace('{n}', String(n)).replace('{total}', String(total));
const said = (page: Page) => page.getByTestId('order-status');
/** The controls are disabled until the page is hydrated, which a raw press doesn't wait for. */
const ready = (page: Page) => expect(page.locator('[data-handle]').first()).toBeEnabled();

async function make(page: Page, path: string, button: string, label: string, title: string) {
  await page.goto(path);
  await page.getByRole('button', { name: button }).click();
  await page.waitForURL((url) => url.pathname.startsWith(`${path}/`));
  await page.getByLabel(label, { exact: true }).fill(title);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
}

const centre = async (of: Locator) => {
  const box = (await of.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
};

/** After a move the cards slide to their places (drag-order's useSettle): until they stand, what is measured is where they pass. */
const still = (page: Page) => expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { intervals: [50] }).toBe(0);

/** Takes `from` with the mouse to a place in `to` (0 the start of it, 1 the end), and leaves it held there. */
async function carry(page: Page, from: Locator, to: Locator, at: { x?: number; y?: number }) {
  await still(page);
  await to.scrollIntoViewIfNeeded();
  const a = await centre(from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 12, a.y + 4, { steps: 3 });
  const { box } = await centre(to);
  await page.mouse.move(box.x + box.width * (at.x ?? 0.5), box.y + box.height * (at.y ?? 0.5), { steps: 8 });
}

/** The same with one finger, through the browser's own touch handling, so scrolling and `touch-action` count. */
async function finger(page: Page, from: Locator, to: Locator, at: { x?: number; y?: number }) {
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await still(page);
  const a = await centre(from);
  const { box } = await centre(to);
  const b = { x: box.x + box.width * (at.x ?? 0.5), y: box.y + box.height * (at.y ?? 0.5) };
  await send('touchStart', [{ x: a.x, y: a.y }]);
  for (let i = 1; i <= 10; i += 1) await send('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 }]);
  await send('touchEnd', []);
  await touch.detach();
}

test.describe('image cards', () => {
  test.use({ storageState: sessionState('editor_demo'), viewport: { width: 1440, height: 900 } });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await newLoopbackContext(browser, { storageState: sessionState('editor_demo') });
    const page = await context.newPage();
    // Newest first, so the list ends as A, B, …
    for (const name of [...NAMES].reverse()) await make(page, LIST, 'New partner', 'Name', name);
    await context.close();
  });

  test('the view changes at once and with no request, keeps the search, and is remembered for this list alone', async ({ page }) => {
    await page.goto(`${MINE}&status=draft`);
    await ready(page);
    await page.waitForLoadState('networkidle');
    await expect(tableButton(page)).toHaveAttribute('aria-pressed', 'true');
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    // From the keyboard: Safari gives a clicked button no focus.
    await gridButton(page).press('Enter');
    await expect.poll(() => names(page)).toEqual(NAMES);
    await expect(gridButton(page)).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`q=${run}&status=draft`));
    await page.waitForTimeout(500);
    expect(requests).toEqual([]);

    const cookie = (await page.context().cookies()).filter((c) => c.name === 'entry_view');
    expect(cookie).toMatchObject([{ value: 'grid', path: LIST, sameSite: 'Lax' }]);
    // The server draws the page in it, so it doesn't arrive as a table.
    const html = await (await page.request.get(MINE)).text();
    expect(html).toContain('tiles-grid');
    expect(html).not.toContain('<table');

    await page.goto('/t/demo/event');
    await expect(gridButton(page)).toHaveAttribute('aria-pressed', 'false');

    // Back to a page the browser kept from before a later choice.
    await page.goto(MINE);
    await ready(page);
    await card(page, A).getByRole('link').click();
    await page.waitForURL(/\/partner\/[0-9a-f-]{36}$/);
    await page.goBack();
    await expect.poll(() => names(page)).toEqual(NAMES);
    await tableButton(page).click();
    await page.reload();
    await expect(page.locator('table.entry-table')).toBeVisible();
  });

  test('cards are moved with the mouse, by the card and by the handle, and the order is saved', async ({ page }) => {
    await page.goto(MINE);
    await gridButton(page).click();
    await ready(page);

    await test.step('the whole card, across rows; a line shows where it lands, and it opens nothing', async () => {
      await carry(page, card(page, Z).locator('.tile-p'), card(page, A), { x: 0.2 });
      await expect(page.locator('.drag-mark')).toBeVisible();
      await expect(card(page, Z)).toHaveAttribute('data-dragging', '');
      await page.mouse.up();
      await expect.poll(() => names(page)).toEqual([Z, ...NAMES.slice(0, -1)]);
      await expect(said(page)).toHaveText(movedTo(Z, 1, 6), SAVED);
      await expect(page).toHaveURL(new RegExp(`${LIST}\\?q=`));
      await page.reload();
      await ready(page);
      await expect.poll(() => names(page)).toEqual([Z, ...NAMES.slice(0, -1)]);
    });

    await test.step('the handle, to the end', async () => {
      await carry(page, grip(page, Z), card(page, NAMES[4]!), { x: 0.9 });
      await page.mouse.up();
      await expect.poll(() => names(page)).toEqual(NAMES);
      await expect(said(page)).toHaveText(movedTo(Z, 6, 6), SAVED);
    });

    await test.step('Escape leaves the order as it was, and asks for nothing', async () => {
      const posts: string[] = [];
      page.on('request', (request) => void (request.method() === 'POST' && posts.push(request.url())));
      await carry(page, grip(page, Z), card(page, A), { x: 0.1 });
      await page.keyboard.press('Escape');
      await expect(page.locator('.drag-mark')).toHaveCount(0);
      await page.mouse.up();
      await page.waitForTimeout(300);
      expect(await names(page)).toEqual(NAMES);
      expect(posts).toEqual([]);
    });
  });

  test('cards are moved with the keyboard and the buttons, one move at a time, and a failed one goes back', async ({ page }) => {
    await page.goto(MINE);
    await gridButton(page).click();
    await ready(page);

    await grip(page, A).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await names(page)).slice(0, 2)).toEqual([B, A]);
    await expect(said(page)).toHaveText(movedTo(A, 2, 6), SAVED);
    await expect(grip(page, A)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(said(page)).toHaveText(movedTo(A, 1, 6), SAVED);
    await expect.poll(() => names(page)).toEqual(NAMES);

    // Held, so a second move meets one being saved.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let posts = 0;
    const listPage = (url: URL) => url.pathname === LIST;
    await page.route(listPage, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts += 1;
      await held;
      return route.abort('failed');
    });
    await page.getByRole('button', { name: o.moveBack.replace('{title}', A), exact: true }).click();
    await expect(said(page)).toHaveText(o.saving);
    await page.getByRole('button', { name: o.moveBack.replace('{title}', B), exact: true }).click();
    await tableButton(page).click();
    await expect(page.locator('table.entry-table tbody tr a').first()).toHaveText(B);
    await gridButton(page).click();
    release();
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(o.failed, SAVED);
    await expect.poll(() => names(page)).toEqual(NAMES);
    expect(posts).toBe(1);
    await page.unroute(listPage);
    await page.reload();
    await ready(page);
    await expect.poll(() => names(page)).toEqual(NAMES);
  });

  test('the controls are there without hovering, 44 px each, and nothing scrolls sideways at any width', async ({ page }) => {
    await page.goto(MINE);
    await gridButton(page).click();
    await ready(page);
    await page.mouse.move(0, 0);
    for (const width of [375, 390, 767, 768, 1023, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const control of await card(page, B).getByRole('button').all()) {
        const { box } = await centre(control);
        expect.soft(Math.min(box.width, box.height), `${width} px`).toBeGreaterThanOrEqual(44);
        await expect.soft(control).toHaveCSS('opacity', '1');
      }
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width} px`).toBeLessThanOrEqual(0);
    }
  });

  test('a finger moves a card by its handle, and scrolls the page from the card itself', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'A finger is sent through the DevTools protocol, which only Chromium has.');
    const context: BrowserContext = await newLoopbackContext(browser, { storageState: sessionState('editor_demo'), hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
    try {
      const page = await context.newPage();
      await page.goto(MINE);
      await gridButton(page).tap();
      await ready(page);
      await cards(page).first().scrollIntoViewIfNeeded();
      await finger(page, grip(page, B), card(page, A), { x: 0.2 });
      await expect.poll(async () => (await names(page)).slice(0, 2)).toEqual([B, A]);
      await expect(said(page)).toHaveText(movedTo(B, 1, 6), SAVED);
      await finger(page, grip(page, A), card(page, B), { x: 0.2 });
      await expect(said(page)).toHaveText(movedTo(A, 1, 6), SAVED);

      const before = await page.evaluate(() => window.scrollY);
      const top = await centre(card(page, A).locator('.tile-p'));
      const touch = await context.newCDPSession(page);
      await touch.send('Input.synthesizeScrollGesture', { x: top.x, y: top.y, yDistance: -200 });
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 100);
      expect(await names(page)).toEqual(NAMES);
    } finally {
      await context.close();
    }
  });
});

test('compact cards: people beside each other and, on a phone, one under another, in the order they are put', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { email } = await arrangeWorkspace('dld');
  await submitSignIn(page, email, PERSONA_PASSWORD);
  await page.waitForURL('**/t/dld');
  const people = ['Þóra', 'Einar', 'Anna'].map((n) => `${n} ${run}`) as [string, string, string];
  for (const name of people) await make(page, '/t/dld/person', 'Nýr starfsmaður', 'Nafn', name);
  const [three, two, one] = people;

  await page.goto('/t/dld/person');
  await ready(page);
  // One view, so no switch; and no picture, so the initials.
  await expect(gridButton(page)).toHaveCount(0);
  expect(await names(page)).toEqual([one, two, three]);
  await expect(card(page, one).locator('.tile-ini')).toHaveText(`A${run[0]!.toUpperCase()}`);

  await carry(page, card(page, three).locator('.tile-p'), card(page, one), { x: 0.1 });
  await page.mouse.up();
  await expect(said(page)).toHaveText(movedTo(three, 1, 3), SAVED);
  expect(await names(page)).toEqual([three, one, two]);

  await page.setViewportSize({ width: 375, height: 812 });
  // In one column the line of the drop lies across, and the height decides.
  await carry(page, grip(page, three), card(page, two), { x: 0.1, y: 0.9 });
  const mark = (await page.locator('.drag-mark').boundingBox())!;
  expect(mark.width).toBeGreaterThan(mark.height);
  await page.mouse.up();
  await expect(said(page)).toHaveText(movedTo(three, 3, 3), SAVED);
  await page.reload();
  expect(await names(page)).toEqual([one, two, three]);
});
