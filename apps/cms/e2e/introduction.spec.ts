// A list's introduction, edited above its rows, and lists in one place (Einar, 2026-12-16), against the
// local CMS and stack. It uses the module that has them, in a tenant of its own (console-admin's
// arrange-workspace) with no site, so a publish ends at „Enginn vefur tengdur“. One test, since each
// part builds on the content of the one before it.
import { randomBytes } from 'node:crypto';
import { getModule } from '../src/modules/registry';
import type { Page, Route } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeWorkspace } from './support/console-admin';
import { pressTab } from './support/keyboard';
import { PERSONA_PASSWORD } from './support/personas';
import { submitSignIn } from './support/sign-in';
import { expect, test } from './support/test';

const SAVED = { timeout: 15_000 };
const DECIDED = { timeout: 60_000 };
const run = randomBytes(3).toString('hex');
const AREAS = '/t/tort/practice-area';
const OWN = '/t/tort/practice-page';

const intro = (page: Page) => page.getByRole('region', { name: 'Inngangur að starfssviðum' });
const box = (page: Page) => intro(page).getByRole('textbox');
const state = (page: Page) => intro(page).getByTestId('publish-state');
const publish = (page: Page) => intro(page).getByRole('button', { name: 'Birta inngang' });
const saved = (page: Page) => expect(intro(page).getByRole('status')).toHaveText(t.editor.saved, SAVED);
const side = (page: Page) => page.locator('aside.side');
/** The module's own words for a list with nothing in it (`empty` on its item in the navigation). */
function emptyWords(type: string): string {
  const find = (nodes: readonly unknown[]): string | undefined => {
    for (const node of nodes as readonly { type?: string; empty?: string; items?: readonly unknown[] }[]) {
      const found = node.type === type ? node.empty : node.items && find(node.items);
      if (found) return found;
    }
    return undefined;
  };
  const words = find(getModule('tort')?.structure ?? []);
  if (!words) throw new Error(`no words for an empty list of ${type}`);
  return words;
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Creates an entry of the type from its list, named, and goes back to the list. */
async function create(page: Page, type: string, button: string, label: string, name: string) {
  await page.goto(`/t/tort/${type}`);
  await page.getByRole('link', { name: button }).click();
  await page.waitForURL(/\/_new\?n=/);
  await page.getByLabel(label).fill(name);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.waitForURL(new RegExp(`/t/tort/${type}/[0-9a-f-]{36}$`));
}

test('an introduction above its list, and two lists in one place', async ({ page, context }) => {
  test.setTimeout(4 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { email } = await arrangeWorkspace('tort');
  await submitSignIn(page, email, PERSONA_PASSWORD);
  await page.waitForURL('**/t/tort');
  const [one, two] = [`Skaðabætur ${run}`, `Tryggingar ${run}`];
  await create(page, 'practice-area', 'Nýtt starfssvið', 'Heiti', one);
  await create(page, 'practice-area', 'Nýtt starfssvið', 'Heiti', two);
  await create(page, 'lawyer', 'Nýr lögmaður', 'Nafn', `Lögmaður ${run}`);

  await test.step('two lists, one item in the sidebar, a tab each, and an entry goes back to its own', async () => {
    const tabs = page.getByRole('navigation', { name: 'Starfsfólk' });
    await side(page).getByRole('link', { name: 'Starfsfólk' }).click();
    await page.waitForURL('**/t/tort/lawyer');
    await expect(page.getByRole('link', { name: `Lögmaður ${run}` })).toBeVisible();
    await tabs.getByRole('link', { name: 'Aðrir starfsmenn' }).click();
    await page.waitForURL('**/t/tort/staff');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aðrir starfsmenn');
    await expect(page.getByText(emptyWords('staff'))).toBeVisible();
    await expect(side(page).getByRole('link', { name: 'Starfsfólk' })).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await page.getByRole('link', { name: `Lögmaður ${run}` }).click();
    await expect(page.locator('.bar-back')).toContainText('Lögmenn');
    await expect(tabs).toHaveCount(0);
    await expect(side(page).getByRole('link', { name: 'Starfsfólk' })).toHaveAttribute('aria-current', 'page');
  });

  await test.step('the list shows its introduction above it; none is made until asked for', async () => {
    await page.goto(AREAS);
    await expect(intro(page)).toContainText(t.intro.none);
    await page.reload();
    await expect(intro(page)).toContainText(t.intro.none);
    await intro(page).getByRole('button', { name: t.intro.start }).click();
    await expect(box(page)).toBeVisible(SAVED);
    await expect(page).toHaveURL(new RegExp(`${AREAS}$`));
    await expect(state(page)).toHaveText(t.publish.none);
  });

  await test.step('an empty one is refused at its field', async () => {
    await publish(page).click();
    await expect(page.getByTestId('refusal-intro')).toBeVisible(DECIDED);
    await expect(page.getByTestId('publish-refusal')).toHaveCount(0);
  });

  await test.step('text still being typed outlives a search, a status and a move in the list below', async () => {
    // Nothing is saved while this holds, so only the page itself can be keeping the text.
    let held = 0;
    const hold = (route: Route) => {
      if (route.request().method() !== 'POST' || !route.request().postData()?.includes('Óvistað')) return route.fallback();
      held += 1;
      return route.abort();
    };
    await page.route(`**${AREAS}*`, hold);
    await box(page).fill(`Óvistað ${run}`);
    const search = page.getByLabel(t.entries.filter.search);
    await search.fill(one);
    await search.press('Enter');
    await page.waitForURL(/\?q=/);
    await expect(page.locator('table.entry-table tbody tr')).toHaveCount(1);
    await expect(box(page)).toHaveValue(`Óvistað ${run}`);
    await page.getByRole('navigation', { name: t.entries.filter.status }).getByRole('link', { name: /^Uppkast/ }).click();
    await page.waitForURL(/status=draft/);
    await expect(box(page)).toHaveValue(`Óvistað ${run}`);
    await page.getByRole('link', { name: t.entries.filter.clear }).click();
    await expect(page.locator('table.entry-table tbody tr')).toHaveCount(2);
    await expect.poll(() => held).toBeGreaterThan(0);
    await page.unroute(`**${AREAS}*`, hold);
    await page.getByRole('button', { name: t.entries.order.moveDown.replace('{title}', two), exact: true }).click();
    await expect(page.getByTestId('order-status')).toContainText(two, SAVED);
    await expect(box(page)).toHaveValue(`Óvistað ${run}`);
    await box(page).fill(`Við hjálpum ${run}`);
    await saved(page);
  });

  await test.step('it publishes by itself, from the keyboard, and its actions then go', async () => {
    await pressTab(page);
    await expect(intro(page).getByRole('button', { name: /^Forskoða/ })).toBeFocused();
    await pressTab(page);
    await expect(publish(page)).toBeFocused();
    const text = (await box(page).boundingBox())!.y;
    await page.keyboard.press('Enter');
    await expect(state(page)).toHaveText(t.publish.noSite, DECIDED);
    await expect(publish(page)).toHaveCount(0);
    await expect(intro(page).getByRole('button', { name: /^Meira/ })).toBeFocused();
    expect(Math.abs((await box(page).boundingBox())!.y - text)).toBeLessThan(1);
    // The list's own entries are as they were.
    await expect(page.locator('table.entry-table .c-status', { hasText: t.entries.statuses.draft })).toHaveCount(2);
  });

  await test.step('left at once, it is saved, and Back opens it as it is', async () => {
    await box(page).fill(`Farið strax ${run}`);
    await page.getByRole('link', { name: one }).click();
    await page.waitForURL(/\/practice-area\/[0-9a-f-]{36}$/);
    await page.goBack();
    await expect(box(page)).toHaveValue(`Farið strax ${run}`, SAVED);
    await box(page).fill(`Aftur ${run}`);
    await saved(page);
    await expect(page.getByText(t.editor.conflict)).toHaveCount(0);
  });

  await test.step('its own address goes on working, leads back to the list, and a change there is a conflict here', async () => {
    const other = await context.newPage();
    await other.goto(OWN);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText('Inngangur að starfssviðum');
    await expect(other.getByRole('textbox', { name: 'Inngangur' })).toHaveValue(`Aftur ${run}`);
    await expect(other.locator('.bar-back')).toHaveAttribute('href', AREAS);
    await expect(side(other).getByRole('link', { name: 'Starfssvið' })).toHaveAttribute('aria-current', 'page');
    await other.getByRole('textbox', { name: 'Inngangur' }).fill(`Annars staðar ${run}`);
    await expect(other.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await other.close();
    await box(page).fill(`Hér ${run}`);
    await expect(intro(page).getByText(t.editor.conflict)).toBeVisible(SAVED);
    await expect(box(page)).toHaveValue(`Hér ${run}`);
    await expect(publish(page)).toBeDisabled();
    await intro(page).getByRole('button', { name: t.editor.resolve.reloadTheirs }).click();
    await expect(box(page)).toHaveValue(`Annars staðar ${run}`);
  });

  await test.step('the pencil stands by the text until it is being written', async () => {
    await page.reload();
    await expect(intro(page).locator('.intro-pencil')).toBeVisible();
    await intro(page).locator('.intro-pencil').click({ force: true });
    await expect(box(page)).toBeFocused();
    await expect(intro(page).locator('.intro-pencil')).toBeHidden();
  });

  await test.step('at 375 px nothing scrolls sideways, typing moves nothing above it, and the progress line is on the edge of what is being published', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    // The request's state can't be read, so the page stays at „Í birtingu…“.
    const unread = (route: Route) => route.abort();
    const onEdge = async (frame: string) => {
      const line = page.locator(`${frame} .bar-progress`);
      // At the first of the three steps it has no width yet, so it is measured, not looked for.
      await expect(line).toBeAttached(DECIDED);
      const place = (selector: string) => page.locator(selector).evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, bottom: r.bottom }; });
      const [a, b] = [await place(`${frame} .bar-progress`), await place(frame)];
      expect(Math.abs(a.bottom - b.bottom)).toBeLessThanOrEqual(2);
      expect(Math.abs(a.left - b.left)).toBeLessThanOrEqual(2);
      await expect(line).toHaveCSS('display', 'block');
    };
    await page.goto(AREAS);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const before = (await box(page).boundingBox())!.y;
    await box(page).fill(`Í síma ${run}`);
    await saved(page);
    expect(Math.abs((await box(page).boundingBox())!.y - before)).toBeLessThan(1);
    await page.route('**/rest/v1/publication_status*', unread);
    await publish(page).click();
    await onEdge('.intro');
    await page.unroute('**/rest/v1/publication_status*', unread);
    // The full editor's bar, which lost it in December: the line is the bar's, not the status's.
    await page.goto(OWN);
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.noSite, DECIDED);
    await page.getByRole('textbox', { name: 'Inngangur' }).fill(`Í síma, aftur ${run}`);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await page.route('**/rest/v1/publication_status*', unread);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await onEdge('.bar');
    await page.unroute('**/rest/v1/publication_status*', unread);
    for (const path of ['/t/tort/lawyer', '/t/tort/staff']) {
      await page.goto(path);
      await expect(page.getByRole('navigation', { name: 'Starfsfólk' })).toBeVisible();
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    }
  });
});
