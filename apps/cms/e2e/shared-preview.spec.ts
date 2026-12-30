// „Deila forskoðun“ (PP-01, architecture §7.5) in a browser: an editor makes a link, somebody without an account reads the
// question, opens the preview on the demo site and answers, and the editor sees the answer, shows a newer draft and closes
// the link. As editor_demo, with the switch on for this file only; the reader is a browser context with no session.
import { randomBytes } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { setSwitch } from './support/console-admin';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { chooseFromMenu } from './support/entry-bar';
import { CMS_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, newLoopbackContext, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'shared_preview', true));
test.afterAll(() => setSwitch('demo', 'shared_preview', false));

const s = t.sharedPreview;
const r = s.reader;
const dialog = (page: Page) => page.getByTestId('share-dialog');
const card = (page: Page) => page.getByTestId('shared-card').filter({ visible: true });
const readers: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of readers.splice(0)) await context.close();
});

/** Somebody with the link and nothing else. */
async function reader(browser: Browser, address: string, viewport = { width: 1280, height: 900 }): Promise<Page> {
  const context = await newLoopbackContext(browser, { storageState: { cookies: [], origins: [] }, viewport });
  readers.push(context);
  const page = await context.newPage();
  await page.goto(address);
  return page;
}

async function share(page: Page, question?: string): Promise<string> {
  await chooseFromMenu(page, s.menu);
  if (question) await dialog(page).getByLabel(s.question).fill(question);
  await dialog(page).getByRole('button', { name: s.make }).click();
  const address = await dialog(page).getByTestId('shared-address').inputValue();
  await dialog(page).getByRole('button', { name: s.done }).click();
  await expect(dialog(page)).toHaveCount(0);
  return address;
}

test('a link shows the draft that was shared, takes an answer, follows a newer draft only when told, and closes', async ({ page, browser }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  const [first, second] = [`Deilt uppkast ${tag}`, `Seinna uppkast ${tag}`];
  await newDemoEvent(page, first);
  const question = 'Er dagsetningin rétt?';
  const address = await share(page, question);
  expect(address).toMatch(new RegExp(`^${CMS_URL}/shared-preview#[A-Za-z0-9_-]{43}$`));
  await expect(card(page)).toContainText('Hlekkurinn er opinn til');
  const key = address.split('#')[1]!;

  // The address with the key is asked for by nobody: neither the page nor what it sends has it in a URL.
  const context = await newLoopbackContext(browser, { storageState: { cookies: [], origins: [] } });
  readers.push(context);
  const asked: string[] = [];
  context.on('request', (request) => asked.push(request.url(), request.headers().referer ?? ''));
  const outside = await context.newPage();
  await outside.goto(address);
  await expect(outside.getByText(question)).toBeVisible();

  const opens = context.waitForEvent('page');
  await outside.getByRole('button', { name: r.open }).click();
  const preview = await opens;
  await preview.waitForURL((url) => url.href.startsWith(`${DEMO_SITE_URL}/events/`));
  await expect(preview.getByRole('heading', { name: first })).toBeVisible();
  // An outsider is given no way into the editor.
  expect(await preview.content()).not.toContain('/t/demo');
  expect(asked.filter((url) => url.includes(key))).toEqual([]);

  // The draft goes on, and the link stays.
  await page.getByLabel(TITLE).fill(second);
  await expect(card(page)).toContainText(s.older);
  await outside.getByText(r.change, { exact: true }).click();
  await outside.getByLabel(r.name).fill('Jóna Jónsdóttir');
  await outside.getByRole('button', { name: r.send }).click();
  await expect(outside.getByText(r.needComment)).toBeVisible();
  await outside.getByLabel(r.whatChange).fill('Tónleikarnir eru <b>daginn</b> eftir.');
  await outside.getByRole('button', { name: r.send }).click();
  await expect(outside.getByRole('heading', { name: r.thanks })).toBeFocused();

  // The answer, as plain text, and that the draft has changed since.
  await page.reload();
  const answer = card(page).getByTestId('preview-answer');
  await expect(answer).toContainText('Tónleikarnir eru <b>daginn</b> eftir.');
  await expect(answer).toContainText('Jóna Jónsdóttir');
  await expect(answer).toContainText(s.changedSince);

  // The newest draft, when the editor says so; an answer to the older one is refused, and what was typed stays.
  const late = await reader(browser, address);
  await expect(late.getByText(question)).toBeVisible();
  await chooseFromMenu(page, s.menu);
  await dialog(page).getByRole('button', { name: s.update }).click();
  await expect(dialog(page).getByText(s.updated)).toBeVisible();
  await late.getByText(r.ok, { exact: true }).click();
  await late.getByLabel(r.name).fill('Páll');
  await late.getByRole('button', { name: r.send }).click();
  await expect(late.getByText(r.changed)).toBeVisible();
  await expect(late.getByLabel(r.name)).toHaveValue('Páll');
  const again = late.context().waitForEvent('page');
  await late.getByRole('button', { name: r.open }).click();
  await expect((await again).getByRole('heading', { name: second })).toBeVisible();
  await late.getByRole('button', { name: r.send }).click();
  await expect(late.getByRole('heading', { name: r.thanks })).toBeVisible();

  // Closed: the page says so, to those who had it open and to those who open it.
  await dialog(page).getByRole('button', { name: s.close, exact: true }).click();
  await expect(dialog(page).getByText(s.closed)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page)).toContainText(s.shut);
  await expect(card(page).getByTestId('preview-answer')).toHaveCount(2);
  await outside.reload();
  await expect(outside.getByRole('heading', { name: r.ended })).toBeVisible();

  await card(page).getByRole('button', { name: s.removeNamed.replace('{name}', 'Páll') }).click();
  await expect(card(page).getByTestId('preview-answer')).toHaveCount(1);
});

test('on a phone the page fits, and all of it is reached by the keyboard', async ({ page, browser }) => {
  test.setTimeout(3 * 60_000);
  await newDemoEvent(page, `Lesið í síma ${randomBytes(3).toString('hex')}`);
  const phone = await reader(browser, await share(page), { width: 375, height: 812 });
  await expect(phone.getByText(s.questionDefault)).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await phone.getByRole('radio', { name: r.ok }).focus();
  await phone.keyboard.press('Space');
  await phone.getByLabel(r.name).focus();
  await phone.keyboard.type('Jóna');
  await phone.keyboard.press('Enter');
  await expect(phone.getByRole('heading', { name: r.thanks })).toBeVisible();
});

test('a link nobody made says that it is not open, and the page is kept out of searches', async ({ browser }) => {
  const page = await reader(browser, `${CMS_URL}/shared-preview#${'x'.repeat(43)}`);
  await expect(page.getByRole('heading', { name: r.ended })).toBeVisible();
  const response = await page.request.get(`${CMS_URL}/shared-preview`);
  expect(response.headers()).toMatchObject({ 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' });
});

test('where the switch is off there is nothing about it', async ({ page }) => {
  await setSwitch('demo', 'shared_preview', false);
  try {
    await newDemoEvent(page, `Engin deiling ${randomBytes(3).toString('hex')}`);
    await page.reload();
    await page.getByRole('button', { name: t.entries.bar.more }).click();
    await expect(page.getByRole('menuitem', { name: t.entries.copy })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: s.menu })).toHaveCount(0);
  } finally {
    await setSwitch('demo', 'shared_preview', true);
  }
});
