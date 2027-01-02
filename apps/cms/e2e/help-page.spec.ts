// SV-02: the help page, `/t/<tenant>/help`, as editor_demo against the local CMS and stack.
//   - „Hjálp“ in the sidebar opens the dialog, whose link leads to the page and closes the dialog; from
//     the phone's drawer too.
//   - The page shows the demo module's tasks and no others (ordering and images in a text; no figures,
//     no PDF documents), its two notes where they belong, the help address, and what is included.
//   - A screen's link lands on its task: a hand-ordered list's on „Raða færslum“, in the same tab; an
//     entry's „Meira“ and „Fyrri útgáfur“ in a new tab, the entry staying as it was; the account page's
//     on inviting.
//   - 375 px: nothing scrolls sideways.
//   - A tenant the editor is not a member of answers 404 here as everywhere.
//
// Every URL this file reaches is loopback (the browser context aborts anything else, support/test.ts).
import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { HELP_TARGET } from '../src/editor/help/HelpTarget';
import { helpText } from '../src/i18n/help';
import { t } from '../src/i18n/is';
import { openHistory } from './support/entry-bar';
import { CMS_URL } from './support/local';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 15_000 };
const HELP = `${CMS_URL}/t/demo/help`;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PARTNER_URL = new RegExp(`^${CMS_URL}/t/demo/partner/(${UUID})$`);
const tasks = (page: Page) => page.getByTestId('help-task');
const dialog = (page: Page) => page.getByTestId('help-dialog');
/** The task an address names is on the screen, and it is the one the page marks, and the only one. */
async function landedOn(page: Page, topic: string) {
  await expect(page).toHaveURL(`${HELP}#${topic}`);
  await expect(page.locator(`#${topic}`)).toBeInViewport();
  await expect(page.locator(`#${topic}`)).toHaveAttribute(HELP_TARGET, '');
  await expect(page.locator(`[${HELP_TARGET}]`)).toHaveCount(1);
}

/** Creates a partner from the Partners list, names it, and stays on its page. */
async function createPartner(page: Page, name: string): Promise<void> {
  await page.goto('/t/demo/partner');
  await page.getByRole('link', { name: 'New partner' }).click();
  await page.waitForURL(/\/_new\?n=/);
  await page.getByLabel('Name').fill(name);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.waitForURL(PARTNER_URL);
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('„Hjálp“ leads to the page through its dialog, which closes', async ({ page }) => {
    await page.goto('/t/demo');
    await page.locator('aside').getByRole('button', { name: t.app.help }).click();
    await expect(dialog(page)).toBeVisible();
    // The dialog still opens on its close button: the link is not what takes the focus.
    await expect(dialog(page).getByRole('button', { name: t.app.helpDialog.close })).toBeFocused();
    await dialog(page).getByRole('link', { name: t.help.guide }).click();
    await expect(page).toHaveURL(HELP);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.app.help);
    await expect(page).toHaveTitle(t.app.pageTitle.replace('{page}', t.app.help));
  });

  test('the page shows this tenant\'s tasks, its notes, the address and what is included', async ({ page }) => {
    await page.goto('/t/demo/help');
    const ids = await tasks(page).evaluateAll((els) => els.map((el) => el.id));
    // The demo module: a site, pictures, images in a text, and code, tables and components in another, a hand-ordered list; no PDF documents, no figures.
    expect(ids).toEqual(['writing', 'preview', 'publishing', 'site-status', 'unpublishing', 'history', 'images', 'text-images', 'text-more', 'library', 'ordering', 'trash', 'editors', 'password', 'keys']);
    await expect(page.locator('#publishing')).toContainText(`„${t.publish.publish}“`);
    await expect(page.locator('#site-status')).toContainText(`„${t.publish.controls.confirmed}“ merkir`);
    await expect(page.locator('#library').getByRole('heading', { level: 3 })).toHaveText(t.library.title);
    // Its note on ordering stands beside that task, and the other in the part that is the site's own.
    await expect(page.locator('#ordering').getByTestId('help-here')).toContainText('/partners');
    await expect(page.locator('#site')).toContainText('Prufuvefur');
    await expect(page.locator('#contact').getByRole('link', { name: t.app.helpEmail })).toHaveAttribute('href', `mailto:${t.app.helpEmail}`);
    await expect(page.locator('#contact')).toContainText(helpText.contact.after);
    for (const line of helpText.included) await expect(page.locator('#included')).toContainText(line);
    // The page's own list of anchors lands on a task too.
    await page.getByRole('navigation', { name: t.help.index }).getByRole('link', { name: t.trash.title }).click();
    await landedOn(page, 'trash');
  });

  test('a screen\'s link lands on its task: the list in the same tab, the entry in a new one', async ({ page, context }) => {
    const name = `Hjálp ${randomBytes(3).toString('hex')}`;
    await createPartner(page, name);

    await test.step('an entry\'s „Meira“: the publishing task beside the entry, which stays', async () => {
      const entry = page.url();
      await page.getByRole('button', { name: t.entries.bar.more }).click();
      const [opened] = await Promise.all([context.waitForEvent('page'), page.getByRole('menuitem', { name: t.help.linkNewTab }).click()]);
      await opened.waitForLoadState();
      await landedOn(opened, 'publishing');
      await opened.close();
      expect(page.url()).toBe(entry);
      await expect(page.getByLabel('Name')).toHaveValue(name);
    });

    await test.step('„Fyrri útgáfur“: the history task, from inside the panel', async () => {
      const panel = await openHistory(page);
      const [opened] = await Promise.all([context.waitForEvent('page'), panel.getByRole('link', { name: t.help.linkNewTab }).click()]);
      await opened.waitForLoadState();
      await landedOn(opened, 'history');
      await opened.close();
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
    });

    await test.step('a hand-ordered list: the ordering task', async () => {
      await page.goto('/t/demo/partner');
      // The list is still described by its sentences alone, not by the link after them.
      await expect(page.locator('#entry-order-help')).toHaveText(t.entries.order.help);
      await page.locator('.order-help').getByRole('link', { name: t.help.link }).click();
      await landedOn(page, 'ordering');
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Partners');
    });

    await test.step('the account page: inviting an editor', async () => {
      await page.goto('/t/demo/account');
      await page.locator('.acct-guide').getByRole('link', { name: t.help.link }).click();
      await landedOn(page, 'editors');
    });
  });

  test('a tenant the editor is not a member of has no help page', async ({ page }) => {
    const response = await page.goto('/t/labak/help');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.notFound.title);
  });
});

test.describe('375 px', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the page is one column that nothing leaves, reached from the drawer', async ({ page }) => {
    await page.goto('/t/demo');
    await page.getByRole('button', { name: t.app.menu, exact: true }).first().click();
    await page.locator('aside').getByRole('button', { name: t.app.help }).click();
    await dialog(page).getByRole('link', { name: t.help.guide }).click();
    await expect(page).toHaveURL(HELP);
    await expect(dialog(page)).toHaveCount(0);
    // A new page closes the drawer, so the page is what is in front.
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    // A task's heading stands over its lines here, not beside them.
    const task = page.locator('#publishing');
    const [heading, lines] = await Promise.all([task.getByRole('heading', { level: 3 }).boundingBox(), task.locator('.help-lines').boundingBox()]);
    expect(lines!.y).toBeGreaterThan(heading!.y + heading!.height - 1);
    // A link in the list of anchors is a comfortable target.
    const anchor = await page.getByRole('navigation', { name: t.help.index }).getByRole('link').first().boundingBox();
    expect(anchor!.height).toBeGreaterThanOrEqual(44);
  });
});
