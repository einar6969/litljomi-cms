// The photo request (MD-10; decision 120; architecture §8.1) in a browser: an editor asks for photos and copies the link,
// somebody without an account sends some, and the editor takes one into the library and declines another. As editor_demo, with
// the switch on for this file only; the sender is a browser context with no session.
import { randomBytes } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { t } from '../src/i18n/is';
import { clearPhotoRequests, setSwitch } from './support/console-admin';
import { untilHydrated } from './support/entry-bar';
import { pressTab } from './support/keyboard';
import { CMS_URL, SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, newLoopbackContext, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  await clearPhotoRequests('demo');
  await setSwitch('demo', 'photo_request', true);
});
test.afterAll(async () => {
  await setSwitch('demo', 'photo_request', false);
  await clearPhotoRequests('demo');
});

const p = t.photoRequests;
const s = p.sender;
const REQUESTS = '/t/demo/assets/requests';
const senders: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of senders.splice(0)) await context.close();
});

/** Somebody with the link and nothing else. */
async function sender(browser: Browser, address: string, viewport = { width: 1280, height: 900 }): Promise<Page> {
  const context = await newLoopbackContext(browser, { storageState: { cookies: [], origins: [] }, viewport });
  senders.push(context);
  const page = await context.newPage();
  await page.goto(address);
  return page;
}

const photo = async (name: string, width: number, height: number) => ({ name, mimeType: 'image/jpeg', buffer: await sharp({ create: { width, height, channels: 3, background: `#${randomBytes(3).toString('hex')}` } }).jpeg().toBuffer() });
const line = (page: Page, name: string) => page.getByTestId('photo-line').filter({ hasText: name });
const card = (page: Page, asked: string) => page.getByTestId('photo-request').filter({ has: page.getByRole('heading', { name: asked }) });
const waiting = (page: Page, name: string) => page.getByTestId('waiting-photo').filter({ hasText: name });

/** „Biðja um myndir“ from the page that is open; the link's address. */
async function ask(page: Page, asked: string, over: { shape?: string; width?: string } = {}): Promise<string> {
  await untilHydrated(page, p.ask);
  await page.getByRole('button', { name: p.ask }).click();
  const dialog = page.getByTestId('photo-request-dialog');
  await dialog.getByLabel(p.asked).fill(asked);
  if (over.shape) await dialog.getByLabel(p.shape).selectOption({ label: over.shape });
  if (over.width) await dialog.getByRole('textbox', { name: p.width }).fill(over.width);
  await dialog.getByRole('button', { name: p.make }).click();
  const address = await dialog.getByTestId('photo-request-address').inputValue();
  await expect(dialog.getByRole('button', { name: p.copy })).toBeFocused();
  await dialog.getByRole('button', { name: p.done }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: p.ask })).toBeFocused();
  return address;
}

test('photos are asked for, sent by somebody without an account, taken and declined, and the link is closed', async ({ page, browser }) => {
  test.setTimeout(4 * 60_000);
  const tag = randomBytes(3).toString('hex');
  const asked = `Þrjár myndir af inngangi hússins ${tag}`;
  const names = { good: `inngangur-${tag}.jpg`, small: `litil-${tag}.jpg` };
  await page.goto('/t/demo/assets');
  const address = await ask(page, asked, { shape: p.shapes.landscape, width: '1600' });
  expect(address).toMatch(new RegExp(`^${CMS_URL}/photo-request#[A-Za-z0-9_-]{43}$`));
  const key = address.split('#')[1]!;
  // The library knows of it at once, without the link.
  await expect(page.getByTestId('library-requests')).toContainText('1 myndabeiðni');
  expect(await page.content()).not.toContain(key);

  // The key is in no address that is asked for, and nothing that was sent is read back.
  const context = await newLoopbackContext(browser, { storageState: { cookies: [], origins: [] } });
  senders.push(context);
  const requests: { method: string; url: string }[] = [];
  context.on('request', (request) => requests.push({ method: request.method(), url: request.url() }));
  const outside = await context.newPage();
  await outside.goto(address);
  await expect(outside.getByText(asked)).toBeVisible();
  for (const words of [p.shapes.landscape, 'Minnst 1600 px á breidd', s.kept]) await expect(outside.getByText(words, { exact: true })).toBeVisible();

  // The name comes first; then the button opens the chooser.
  await outside.getByRole('button', { name: s.choose }).click();
  await expect(outside.getByText(s.needName)).toBeVisible();
  await expect(outside.getByLabel(s.name)).toBeFocused();
  await outside.getByLabel(s.name).fill('Jóna Jónsdóttir');
  const chooser = outside.waitForEvent('filechooser');
  await outside.getByRole('button', { name: s.choose }).click();
  await (await chooser).setFiles([await photo(names.good, 2000, 1500), await photo(names.small, 600, 800), { name: 'IMG_2041.HEIC', mimeType: 'image/heic', buffer: Buffer.from('ftypheic') }]);
  await expect(line(outside, 'IMG_2041.HEIC')).toContainText(s.reasons.type);
  // A file that only calls itself a photo is refused by the server's own reading.
  for (const name of Object.values(names)) await expect(line(outside, name)).toHaveAttribute('data-state', 'arrived');
  await outside.getByTestId('photo-chooser').setInputFiles({ name: 'plat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<!doctype html><p>nei</p>') });
  await expect(line(outside, 'plat.jpg')).toContainText(s.reasons.type);
  await expect(outside.getByRole('status')).toHaveText('Takk. 2 myndir eru komnar til skila. 2 myndir komust ekki til skila.');
  await expect(outside.locator('main img')).toHaveCount(0);
  expect(requests.filter(({ url }) => url.includes(key))).toEqual([]);
  expect(requests.filter(({ method, url }) => url.startsWith(`${SUPABASE_URL}/`) && !['PUT', 'OPTIONS'].includes(method))).toEqual([]);

  // The start page says that they wait, and leads to them.
  await page.goto('/t/demo');
  const waits = page.locator('.home-line').filter({ hasText: '2 aðsendar myndir til yfirferðar' });
  await waits.getByRole('link', { name: p.see }).click();
  await page.waitForURL(`**${REQUESTS}`);
  const request = card(page, asked);
  await expect(request.getByTestId('tray-count')).toHaveText('2 myndir til yfirferðar');
  // The browser draws them itself, whole, and says how large they are.
  await expect(waiting(page, names.good)).toContainText('2000 × 1500 px');
  await expect(waiting(page, names.good)).toContainText('Frá: Jóna Jónsdóttir');
  await expect(waiting(page, names.good)).not.toContainText(p.smaller);
  await expect(waiting(page, names.small)).toContainText('600 × 800 px');
  await expect(waiting(page, names.small)).toContainText(p.smaller);
  await expect(waiting(page, names.small)).toContainText(p.otherShape);

  // Declined, after a question whose safe choice has the focus.
  await waiting(page, names.small).getByRole('button', { name: p.decline }).click();
  const question = page.getByTestId('decline-dialog');
  await expect(question.getByRole('button', { name: t.publish.cancel })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(waiting(page, names.small).getByRole('button', { name: p.decline })).toBeFocused();
  await page.keyboard.press('Enter');
  await question.getByRole('button', { name: p.declineConfirm }).click();
  await expect(waiting(page, names.small)).toHaveCount(0);
  await expect(request.getByRole('status')).toHaveText(`Mynd hafnað: ${names.small}`);
  // The focus goes on to the next photo, whose first button is one press away.
  await expect(waiting(page, names.good)).toBeFocused();
  await pressTab(page);
  await expect(waiting(page, names.good).getByRole('button', { name: p.take })).toBeFocused();

  // Taken: it leaves the tray, and is a file of the library.
  await page.keyboard.press('Enter');
  await expect(waiting(page, names.good)).toHaveCount(0, { timeout: 30_000 });
  await expect(request.getByTestId('tray-count')).toHaveText(p.none);
  await expect(request.getByTestId('tray-count')).toBeFocused();
  await request.getByRole('link', { name: p.seeFile }).click();
  await expect(page.getByTestId('asset-panel')).toContainText(names.good);

  // Closed: the page says so to somebody who has it open and to whoever opens it.
  await page.goto(REQUESTS);
  await untilHydrated(page, p.ask);
  await card(page, asked).getByRole('button', { name: p.close }).click();
  const closing = page.getByTestId('close-request-dialog');
  await expect(closing.getByRole('button', { name: t.publish.cancel })).toBeFocused();
  await closing.getByRole('button', { name: p.close }).click();
  await expect(closing).toHaveCount(0);
  // Nothing waits in it, so the list has it no longer.
  await expect(card(page, asked)).toHaveCount(0);
  // The focus was on it, and goes to the page's heading.
  await expect(page.getByRole('heading', { name: p.title, level: 1 })).toBeFocused();
  await outside.getByTestId('photo-chooser').setInputFiles(await photo('of-seint.jpg', 100, 100));
  await expect(outside.getByText(s.endedMeanwhile)).toBeVisible();
  await expect(line(outside, 'of-seint.jpg')).toContainText(s.reasons.ended);
  // Another link opened in the same tab is read at once, and nothing of the first stays.
  await outside.evaluate((other) => void (window.location.hash = other), 'x'.repeat(43));
  await expect(outside.getByRole('heading', { name: s.ended })).toBeVisible();
  await expect(outside.getByTestId('photo-line')).toHaveCount(0);
  await outside.goto('about:blank');
  await outside.goto(address);
  await outside.reload();
  await expect(outside.getByRole('heading', { name: s.ended })).toBeVisible();
  await expect(outside.locator('main')).not.toContainText(asked);
});

test('on a phone, a photo whose sending breaks is sent again, and the browser asks before the page is left meanwhile', async ({ page, browser }) => {
  test.setTimeout(3 * 60_000);
  await page.goto(REQUESTS);
  const asked = `Myndir af húsinu ${randomBytes(3).toString('hex')}`;
  const outside = await sender(browser, await ask(page, asked), { width: 375, height: 700 });
  await outside.getByLabel(s.name).fill('Páll');
  // Every sending breaks until the line is back.
  let down = true;
  await outside.route(`${SUPABASE_URL}/storage/**`, (route) => (down ? route.abort('connectionreset') : route.continue()));
  await outside.getByTestId('photo-chooser').setInputFiles(await photo('hus.jpg', 1200, 900));
  await expect(line(outside, 'hus.jpg')).toContainText(s.reasons.connection);
  await expect(line(outside, 'hus.jpg')).toBeInViewport();
  down = false;
  await outside.getByRole('button', { name: `${s.again}: hus.jpg` }).click();
  await expect(line(outside, 'hus.jpg')).toBeFocused();
  await expect(line(outside, 'hus.jpg')).toHaveAttribute('data-state', 'arrived');
  // Nothing to scroll sideways for.
  expect(await outside.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await outside.unroute(`${SUPABASE_URL}/storage/**`);
  await outside.route(`${SUPABASE_URL}/storage/**`, async (route) => {
    await held;
    await route.continue();
  });
  await outside.getByTestId('photo-chooser').setInputFiles(await photo('gardur.jpg', 1200, 900));
  await expect(line(outside, 'gardur.jpg')).toHaveAttribute('data-state', 'sending');
  // By the page itself: a navigation Playwright began would wait for a load that never comes.
  const asks = outside.waitForEvent('dialog');
  await outside.evaluate(() => void setTimeout(() => window.location.reload()));
  const question = await asks;
  expect(question.type()).toBe('beforeunload');
  await question.dismiss();
  release();
  await expect(line(outside, 'gardur.jpg')).toHaveAttribute('data-state', 'arrived');
  await outside.reload();
  await expect(outside.getByText(asked)).toBeVisible();
});

test('a photo another editor has declined meanwhile is said to wait no more', async ({ page, browser }) => {
  test.setTimeout(2 * 60_000);
  await page.goto(REQUESTS);
  const asked = `Myndir af garðinum ${randomBytes(3).toString('hex')}`;
  const outside = await sender(browser, await ask(page, asked));
  await outside.getByLabel(s.name).fill('Páll');
  await outside.getByTestId('photo-chooser').setInputFiles(await photo('tvisvar.jpg', 1200, 900));
  await expect(line(outside, 'tvisvar.jpg')).toHaveAttribute('data-state', 'arrived');
  await page.reload();
  const other = await page.context().newPage();
  await other.goto(REQUESTS);
  await untilHydrated(other, p.ask);
  await card(other, asked).getByRole('button', { name: p.decline }).click();
  await other.getByRole('button', { name: p.declineConfirm }).click();
  await expect(card(other, asked).getByTestId('waiting-photo')).toHaveCount(0);
  await card(page, asked).getByRole('button', { name: p.take }).click();
  await expect(card(page, asked).getByRole('status')).toHaveText('Bíður ekki lengur yfirferðar: tvisvar.jpg');
});

test('with the switch off nothing is offered, and a link that was open says that it is not active', async ({ page, browser }) => {
  await page.goto(REQUESTS);
  const address = await ask(page, `Myndir af salnum ${randomBytes(3).toString('hex')}`);
  await setSwitch('demo', 'photo_request', false);
  await page.goto('/t/demo/assets');
  await expect(page.getByRole('button', { name: t.library.upload })).toBeVisible();
  await expect(page.getByRole('button', { name: p.ask })).toHaveCount(0);
  await expect(page.getByTestId('library-requests')).toHaveCount(0);
  await page.goto('/t/demo/help');
  await expect(page.locator('#library')).toBeVisible();
  await expect(page.locator('#photo-requests')).toHaveCount(0);
  await page.goto(REQUESTS);
  await expect(page.getByRole('heading', { name: p.title })).toHaveCount(0);
  const outside = await sender(browser, address);
  await expect(outside.getByRole('heading', { name: s.ended })).toBeVisible();
  // As a link there never was.
  await outside.goto('about:blank');
  await outside.goto(`${CMS_URL}/photo-request#${'x'.repeat(43)}`);
  await expect(outside.getByRole('heading', { name: s.ended })).toBeVisible();
});
