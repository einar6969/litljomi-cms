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

/** Opens the preview from the reader's page, in a tab of its own; the reader goes back to the page. */
async function openPreview(page: Page, title: string): Promise<void> {
  const opens = page.context().waitForEvent('page');
  await page.getByRole('button', { name: r.open }).click();
  const preview = await opens;
  await expect(preview.getByRole('heading', { name: title })).toBeVisible();
  await preview.close();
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
  await outside.getByRole('radio', { name: r.change }).check();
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
  await openPreview(late, first);
  await chooseFromMenu(page, s.menu);
  await dialog(page).getByRole('button', { name: s.update }).click();
  await expect(dialog(page).getByText(s.updated)).toBeVisible();
  await late.getByRole('radio', { name: r.ok }).check();
  await late.getByLabel(r.name).fill('Páll');
  await late.getByRole('button', { name: r.send }).click();
  await expect(late.getByText(r.changed)).toBeVisible();
  await expect(late.getByLabel(r.name)).toHaveValue('Páll');
  await openPreview(late, second);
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

test('an answer is to the version that was seen: none before the preview is opened, and none to a newer one', async ({ page, browser }) => {
  test.setTimeout(5 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  const [monday, tuesday] = [`Mánudagur ${tag}`, `Þriðjudagur ${tag}`];
  await newDemoEvent(page, monday);
  const outside = await reader(browser, await share(page));
  let answers = 0;
  outside.on('request', (request) => (answers += request.url().endsWith('/api/shared-preview/answer') ? 1 : 0));
  const send = outside.getByRole('button', { name: r.send });
  const fill = async () => {
    await outside.getByRole('radio', { name: r.ok }).check();
    await outside.getByLabel(r.name).fill('Jóna');
  };

  await fill();
  await expect(outside.getByText(r.openFirst)).toBeVisible();
  await send.click();
  await expect(outside.getByRole('button', { name: r.open })).toBeFocused();
  await openPreview(outside, monday);
  await expect(outside.getByText(r.openFirst)).toHaveCount(0);

  // The link shows a newer draft before the reader has answered, and the reader comes back to the page.
  await page.getByLabel(TITLE).fill(tuesday);
  await expect(card(page)).toContainText(s.older);
  await chooseFromMenu(page, s.menu);
  await dialog(page).getByRole('button', { name: s.update }).click();
  await expect(dialog(page).getByText(s.updated)).toBeVisible();
  await outside.reload();
  await expect(outside.getByText(r.changed)).toBeVisible();
  await fill();
  await send.click();
  await expect(outside.getByRole('button', { name: r.open })).toBeFocused();
  expect(answers).toBe(0);
  await openPreview(outside, tuesday);
  await send.click();
  await expect(outside.getByRole('heading', { name: r.thanks })).toBeVisible();
  expect(answers).toBe(1);
});

test('two links to one site: the tab with the older preview says that it has ended, and never shows the published page as a preview', async ({ page, browser }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  const [first, second] = [`Fyrri deiling ${tag}`, `Seinni deiling ${tag}`];
  await newDemoEvent(page, first);
  const firstLink = await share(page);
  await newDemoEvent(page, second);
  const secondLink = await share(page);

  const outside = await reader(browser, firstLink);
  const context = outside.context();
  const openIn = async (from: Page) => {
    const opens = context.waitForEvent('page');
    await from.getByRole('button', { name: r.open }).click();
    return opens;
  };
  const older = await openIn(outside);
  await expect(older.getByRole('heading', { name: first })).toBeVisible();
  // What the site was told of the opening is gone from the address, and a reload is the same preview.
  await expect(older).not.toHaveURL(/#/);
  await older.reload();
  await expect(older.getByRole('heading', { name: first })).toBeVisible();

  // Away and back by the site's own links, which load no page: the preview is the same, and its mark doesn't come back.
  const list = 'Allir viðburðir';
  await older.evaluate(() => void ((window as { stands?: boolean }).stands = true));
  await older.getByRole('link', { name: list }).click();
  await older.getByRole('link', { name: first }).click();
  await expect(older.getByRole('heading', { level: 1, name: first })).toBeVisible();
  await expect(older).toHaveURL(/\/events\/[^#/]+$/);
  expect(await older.evaluate(() => (window as { stands?: boolean }).stands)).toBe(true);

  const other = await context.newPage();
  await other.goto(secondLink);
  const newer = await openIn(other);
  await expect(newer.getByRole('heading', { name: second })).toBeVisible();
  const ended = (tab: Page) => expect(tab.getByRole('heading', { name: 'Forskoðuninni er lokið' })).toBeVisible();
  // What stands there is what was opened, until it is used: a link in it would show what is published.
  await expect(older.getByRole('heading', { level: 1, name: first })).toBeVisible();
  await older.reload();
  await ended(older);
  await newer.reload();
  await expect(newer.getByRole('heading', { name: second })).toBeVisible();
  await expect(newer.locator('[data-cms-preview]')).toHaveCount(1);

  // No tab could be opened, so the first is opened in the very tab that shows the second: it is what was asked for there.
  await newer.goto(firstLink);
  await newer.evaluate(() => {
    window.open = () => null;
  });
  await newer.getByRole('button', { name: r.open }).click();
  await expect(newer.getByRole('heading', { name: first })).toBeVisible();
  await expect(newer).not.toHaveURL(/#/);
  await newer.reload();
  await expect(newer.getByRole('heading', { name: first })).toBeVisible();
});

test('on a site that moves between its pages without loading them, the older of two previews ends as it draws anything', async ({ page, browser }) => {
  test.setTimeout(8 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  // Published under one name and shared under another: the published one must never be seen in a preview's tab.
  const [published, first, second] = [`Birtur ${tag}`, `Fyrra uppkast ${tag}`, `Seinna uppkast ${tag}`];
  await newDemoEvent(page, published);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  // The worker's whole run, and the site's proof of it.
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, { timeout: 120_000 });
  await page.getByLabel(TITLE).fill(first);
  const firstLink = await share(page);
  await newDemoEvent(page, second);
  const secondLink = await share(page);

  const outside = await reader(browser, firstLink);
  const context = outside.context();
  const openIn = async (from: Page) => {
    const opens = context.waitForEvent('page');
    await from.getByRole('button', { name: r.open }).click();
    return opens;
  };
  const list = (tab: Page) => tab.getByRole('link', { name: 'Allir viðburðir' });
  /** Every text the tab paints from now on is written down, by the frame. */
  const watch = (tab: Page) =>
    tab.evaluate((name) => {
      const seen = window as { published?: boolean };
      const look = () => {
        if (document.body.innerText.includes(name)) seen.published = true;
        console.log(`frame ${Boolean(seen.published)}`);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, published);

  const byLink = await openIn(outside);
  await expect(byLink.getByRole('heading', { level: 1, name: first })).toBeVisible();
  const byRouter = await openIn(outside);
  await expect(byRouter.getByRole('heading', { level: 1, name: first })).toBeVisible();
  const path = new URL(byRouter.url()).pathname;
  // Loaded there, so that Next.js has nothing of the entry's own page and asks the site for it.
  await byRouter.goto(`${DEMO_SITE_URL}/events`);
  await expect(byRouter.getByRole('link', { name: first })).toBeVisible();

  const other = await context.newPage();
  await other.goto(secondLink);
  const newer = await openIn(other);
  await expect(newer.getByRole('heading', { level: 1, name: second })).toBeVisible();
  const ended = (tab: Page) => expect(tab.getByRole('heading', { name: 'Forskoðuninni er lokið' })).toBeVisible();

  const frames: string[] = [];
  for (const tab of [byLink, byRouter]) {
    tab.on('console', (line) => frames.push(line.text()));
    await watch(tab);
  }
  // A link of the site's opens nothing. A move that no link announced, as by a site's own button, is drawn in the page.
  await list(byLink).click();
  await ended(byLink);
  let drawn = '';
  await byRouter.route((url) => url.pathname === path && url.searchParams.has('_rsc'), async (route) => {
    const response = await route.fetch();
    drawn = await response.text();
    await route.fulfill({ response, body: drawn });
  });
  await expect(byRouter.getByRole('link', { name: first })).toBeVisible();
  await byRouter.evaluate((to) => (window as unknown as { next: { router: { push: (path: string) => void } } }).next.router.push(to), path);
  await ended(byRouter);
  // The site did answer with the published page, and none of it was painted.
  expect(drawn).toContain(published);
  expect(frames).toContain('frame false');
  expect(frames).not.toContain('frame true');

  // The newer one goes on, by the same links.
  await list(newer).click();
  await newer.getByRole('link', { name: second }).click();
  await expect(newer.getByRole('heading', { level: 1, name: second })).toBeVisible();
  const bar = (tab: Page) => tab.getByRole('region', { name: 'Forskoðun' });
  const onlyPublished = (tab: Page) => bar(tab).getByText('Hér sést aðeins birt efni');
  await expect(bar(newer)).toBeVisible();
  await expect(onlyPublished(newer)).toHaveCount(0);

  // On to the first one's page: what stands there is what is published, and no frame shows it without the bar saying so.
  await list(newer).click();
  await expect(newer.getByRole('link', { name: published })).toBeVisible();
  await expect(onlyPublished(newer)).toHaveCount(0);
  const unsaid: string[] = [];
  newer.on('console', (line) => unsaid.push(line.text()));
  await newer.evaluate((name) => {
    const look = () => {
      const stands = document.querySelector('h1')?.textContent?.includes(name) ?? false;
      const said = document.querySelector('[data-cms-preview]')?.shadowRoot?.textContent?.includes('Hér sést aðeins birt efni') ?? false;
      console.log(stands ? (said ? 'said' : 'unsaid') : 'elsewhere');
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, published);
  await newer.getByRole('link', { name: published }).click();
  await expect(newer.getByRole('heading', { level: 1, name: published })).toBeVisible();
  await expect(onlyPublished(newer)).toBeVisible();
  await expect(bar(newer).getByText(second)).toBeVisible();
  await expect.poll(() => unsaid.includes('said')).toBe(true);
  expect(unsaid).not.toContain('unsaid');
  // The same where the address is typed into a new tab.
  const typed = await context.newPage();
  await typed.goto(`${DEMO_SITE_URL}${path}`);
  await expect(typed.getByRole('heading', { level: 1, name: published })).toBeVisible();
  await expect(onlyPublished(typed)).toBeVisible();
  await newer.goBack();
  await newer.goBack();
  await expect(newer.getByRole('heading', { level: 1, name: second })).toBeVisible();
  await expect(onlyPublished(newer)).toHaveCount(0);

  // A browser that keeps nothing for a tab. Loaded again, the older tab has ended all the same; at an address typed into it, the bar says what stands.
  const forgetful = await newLoopbackContext(browser);
  try {
    await forgetful.addInitScript(() => {
      if (location.port !== '' && !document.cookie.includes('cms-preview-open')) return;
      Object.defineProperty(window, 'sessionStorage', { get: () => { throw new DOMException('denied', 'SecurityError'); } });
    });
    const openLink = async (link: string) => {
      const from = await forgetful.newPage();
      await from.goto(link);
      const opens = forgetful.waitForEvent('page');
      await from.getByRole('button', { name: r.open }).click();
      return opens;
    };
    const old = await openLink(firstLink);
    await expect(old.getByRole('heading', { level: 1, name: first })).toBeVisible();
    await expect(old).not.toHaveURL(/#/);
    expect(await old.evaluate(() => { try { return Boolean(window.sessionStorage); } catch { return false; } })).toBe(false);
    const aside = await openLink(firstLink);
    await expect(aside.getByRole('heading', { level: 1, name: first })).toBeVisible();
    const young = await openLink(secondLink);
    await expect(young.getByRole('heading', { level: 1, name: second })).toBeVisible();
    await old.reload();
    await ended(old);
    await aside.goto(`${DEMO_SITE_URL}${path}?aftur`);
    await expect(aside.getByRole('heading', { level: 1, name: published })).toBeVisible();
    await expect(onlyPublished(aside)).toBeVisible();
  } finally {
    await forgetful.close();
  }
});

test('on a phone the page fits, and all of it is reached by the keyboard', async ({ page, browser }) => {
  test.setTimeout(5 * 60_000);
  await ensureDemoSite(page);
  const title = `Lesið í síma ${randomBytes(3).toString('hex')}`;
  await newDemoEvent(page, title);
  const phone = await reader(browser, await share(page), { width: 375, height: 812 });
  await expect(phone.getByText(s.questionDefault)).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const opens = phone.context().waitForEvent('page');
  await phone.getByRole('button', { name: r.open }).focus();
  await phone.keyboard.press('Enter');
  const preview = await opens;
  await expect(preview.getByRole('heading', { name: title })).toBeVisible();
  await preview.close();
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
