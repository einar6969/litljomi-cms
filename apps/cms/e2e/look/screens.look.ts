// The pictures: a line each. Add the screen or the state you changed; `open` brings it up, by role and
// name as a spec does. Take some of them with `-g "picker"`, and again without new content with
// `--no-deps`. They land in e2e-screenshots/look/<name>-<width>.png.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '../../src/i18n/is';
import { chooseFromMenu, openHistory, openVersion } from '../support/entry-bar';
import { expect, test } from '../support/test';
import { LOOK_IDS, LOOK_SESSION, LOOK_SHOTS, type LookIds } from './look';

/** `serial`: the screen saves something, so its widths are taken one after the other (stage 6). */
type Screen = { path: string | ((ids: LookIds) => string); open?: (page: Page) => Promise<unknown>; serial?: true };

const project = ({ project }: LookIds) => `/project/${project}`;
const picker = (page: Page) => page.getByTestId('library-picker');
const openPicker = async (page: Page) => {
  await page.getByRole('button', { name: t.editor.gallery.add }).click();
  await expect(picker(page).getByRole('option').first()).toBeVisible();
};

/** „Birting“: from the phone's line about the site, else from the bar's pill; the column shows both lines itself. */
const openPublication = async (page: Page) => {
  const line = page.getByRole('button', { name: new RegExp(`^${t.publish.controls.site}:`) });
  const pill = page.getByRole('button', { name: new RegExp(`^${t.publish.heading}:`) });
  const opener = (await line.isVisible()) ? line : (await pill.isVisible()) ? pill : null;
  if (!opener) return;
  await opener.click();
  await expect(page.getByTestId('publication-panel')).toBeVisible();
};

/** Stage 7: the rows of look-history's week, newest first: the version published 16:31 with other pictures, and the one of 18:18. */
const PICTURES = 2;
const TEXT = 5;
/** The history once those in it are named: until then their lines are blank. */
const openNamed = async (page: Page) => {
  const panel = await openHistory(page);
  await expect(panel.getByTestId('revision-by').filter({ hasNotText: /\S/ })).toHaveCount(0);
  return panel;
};
const openCompared = async (page: Page, row: number, end = false) => {
  const panel = await openNamed(page);
  await openVersion(page, panel.getByTestId('revision').nth(row));
  await expect(panel.getByTestId('version-comparison')).toHaveAttribute('aria-busy', 'false');
  if (end) await panel.locator('.dlg-body').evaluate((el) => el.scrollTo(0, el.scrollHeight));
};

/** Opens the order menu of the third row or card of a hand-ordered list (its controls wait for the page to be ready). */
const openJump = async (page: Page) => {
  const menu = page.locator('[data-order-more]').nth(2);
  await expect(menu).toBeEnabled();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: t.entries.order.toPlace, exact: true })).toBeVisible();
};

const SCREENS: Record<string, Screen> = {
  start: { path: '' },
  // „Tölfræði“: without Umami configured for the local CMS (UMAMI_API_URL and UMAMI_API_KEY at a
  // stand-in on 127.0.0.1) it is the page's own "not set up" state.
  analytics: { path: '/analytics' },
  // „Virkni“ with a line opened to its entries, where one is about several (decision 111.5).
  'start-activity': {
    path: '',
    open: async (page) => {
      const several = page.locator('.home-activity [data-line] > button').first();
      if (await several.isVisible()) await several.click();
      await page.locator('.home-activity').scrollIntoViewIfNeeded();
    },
  },
  // „Sýna eldri“: the older lines, from the last that was there.
  'start-older': {
    path: '',
    open: async (page) => {
      const lines = page.locator('.home-activity [data-line]');
      const before = await lines.count();
      await page.locator('.home-activity').getByRole('button', { name: t.home.older, exact: true }).click();
      await expect.poll(() => lines.count()).toBeGreaterThan(before);
      await lines.nth(before - 1).evaluate((el) => el.scrollIntoView());
    },
  },
  'start-new': {
    path: '',
    open: async (page) => {
      await page.getByRole('button', { name: t.entries.new }).click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
    },
  },
  'search-create': {
    path: '',
    open: async (page) => {
      await page.keyboard.press('ControlOrMeta+k');
      await page.getByRole('combobox').fill('starfsm');
      await expect(page.getByText(t.search.creates)).toBeVisible();
    },
  },
  // „Hjálp“ with the request form (SV-01, the switch `help_request` on): opened from the start page's own
  // line, which is there at both widths, with a few words written and nothing sent.
  'help-request': {
    path: '',
    open: async (page) => {
      await page.getByRole('button', { name: t.home.helpLink }).click();
      const form = page.getByTestId('help-request');
      await form.getByLabel(t.app.helpDialog.request.label).fill('Myndin á forsíðunni birtist ekki eftir að ég birti hana.');
      await expect(form.getByRole('button', { name: t.app.helpDialog.request.send })).toBeEnabled();
    },
  },
  list: { path: '/project' },
  // NV-01: the menu of „Færa efst“ and „Færa í sæti…“ on a row of a hand-ordered list, the dialog that
  // asks for the place, and the same menu on the image cards (at 375 px, on the picture's corner).
  'list-jump': { path: '/project', open: (page) => openJump(page) },
  'list-place': {
    path: '/project',
    open: async (page) => {
      await openJump(page);
      await page.getByRole('menuitem', { name: t.entries.order.toPlace, exact: true }).click();
      await expect(page.getByTestId('order-place-dialog')).toBeVisible();
    },
  },
  'list-cards-jump': {
    path: '/project',
    open: async (page) => {
      await page.getByRole('button', { name: t.library.view.grid }).click();
      await openJump(page);
    },
  },
  entry: { path: project },
  workspace: { path: '/home' },
  // Stage 6: two changes on their way and one not seen on the site in time carry badges (content.setup.ts).
  library: { path: '/assets' },
  'library-list': { path: '/assets?view=list' },
  // A file's panel after a save of its caption: the line, and „Afturkalla“ beside the field.
  'library-line': {
    path: ({ pending }) => `/assets?file=${pending}`,
    serial: true,
    open: async (page) => {
      const detail = page.getByTestId('asset-panel');
      await detail.getByLabel(t.library.detail.caption).fill(`Leiksvæði við ána ${Date.now() % 1000}`);
      await detail.getByRole('button', { name: t.library.detail.save }).click();
      await expect(detail.getByTestId('asset-line')).toContainText(t.library.publication.onTheWay);
      await expect(detail.getByRole('button', { name: `${t.library.undo.undo}: ${t.library.detail.caption}` })).toBeVisible();
      await detail.getByTestId('asset-line').scrollIntoViewIfNeeded();
    },
  },
  // And once undone.
  'library-undone': {
    path: ({ asset }) => `/assets?file=${asset}`,
    serial: true,
    open: async (page) => {
      const detail = page.getByTestId('asset-panel');
      await detail.getByLabel(t.library.detail.credit).fill('Ljósmynd: DLD');
      await detail.getByRole('button', { name: t.library.detail.save }).click();
      await detail.getByRole('button', { name: `${t.library.undo.undo}: ${t.library.detail.credit}` }).click();
      await expect(detail.getByTestId('asset-line')).toContainText(t.library.undo.undone);
      await detail.getByTestId('asset-line').scrollIntoViewIfNeeded();
    },
  },
  // A file on the site: its panel's note follows the switch `shared_releases` (stage 4b).
  'library-file': { path: ({ asset }) => `/assets?file=${asset}`, open: (page) => page.getByTestId('asset-usage').scrollIntoViewIfNeeded() },
  // An image's panel in the entry form, its (i) about the focal point open: it follows `shared_releases` too.
  'image-panel-about': {
    path: '/home',
    open: async (page) => {
      await page.getByRole('button', { name: /^Mynd 1/ }).first().click();
      const panel = page.getByTestId('image-panel');
      await panel.locator('.focal-image img').waitFor();
      await panel.getByRole('button', { name: t.editor.image.focalAbout }).click();
      await expect(panel.getByRole('tooltip')).toBeVisible();
    },
  },
  trash: { path: '/trash' },
  account: { path: '/account' },
  'account-name': { path: '/account', open: (page) => page.getByRole('button', { name: t.account.changeName }).click() },
  'account-password': { path: '/account', open: (page) => page.getByRole('button', { name: t.account.changePassword }).click() },
  'account-invite': { path: '/account', open: (page) => page.getByRole('button', { name: t.editors.invite }).click() },
  'account-menu': {
    path: '/project',
    open: async (page) => {
      const entry = page.getByTestId('account-entry');
      if (!(await entry.isVisible())) await page.getByRole('button', { name: t.app.menu, exact: true }).first().click();
      await entry.click();
      await expect(page.getByRole('menuitem', { name: t.app.signOut })).toBeVisible();
    },
  },
  'picker-empty': { path: project, open: openPicker },
  'picker-selected': {
    path: project,
    open: async (page) => {
      await openPicker(page);
      await picker(page).getByRole('option').nth(1).click();
    },
  },
  history: { path: project, open: openNamed },
  // Stage 7: a week's history on four projects (content.setup.ts), a version compared, and what a restore takes.
  'history-week': { path: ({ clean }) => `/project/${clean}`, open: openNamed },
  'history-folded': { path: ({ clean }) => `/project/${clean}`, open: async (page) => (await openNamed(page)).getByRole('button', { name: /^Birt aftur óbreytt/ }).first().click() },
  'history-waiting': { path: ({ waiting }) => `/project/${waiting}`, open: openNamed },
  'history-refused': { path: ({ refused }) => `/project/${refused}` },
  'version-clean': { path: ({ clean }) => `/project/${clean}`, open: (page) => openCompared(page, TEXT) },
  'version-pictures': { path: ({ clean }) => `/project/${clean}`, open: (page) => openCompared(page, PICTURES) },
  'version-pictures-foot': { path: ({ clean }) => `/project/${clean}`, open: (page) => openCompared(page, PICTURES, true) },
  'version-lost': { path: ({ dirty }) => `/project/${dirty}`, open: (page) => openCompared(page, PICTURES) },
  'version-lost-rest': { path: ({ dirty }) => `/project/${dirty}`, open: (page) => openCompared(page, PICTURES, true) },
  'version-unproven': { path: ({ waiting }) => `/project/${waiting}`, open: (page) => openCompared(page, TEXT) },
  'version-newest': { path: ({ clean }) => `/project/${clean}`, open: (page) => openCompared(page, 0) },
  // The publishing controls of B.2 (stage 6): the column at 1440, the phone's foot at 375; published
  // (no site is connected on the stack, so never confirmed), with changes, never published, and „Birting“.
  'entry-changed': { path: ({ changed }) => `/project/${changed}` },
  'entry-draft': { path: ({ draft }) => `/project/${draft}` },
  'entry-publication': { path: ({ changed }) => `/project/${changed}`, open: openPublication },
  unpublish: { path: project, open: (page) => chooseFromMenu(page, t.publish.unpublishMenu) },
  // SV-02: the help page (its top, down to 2400 px), a task as a screen's link lands on it, and the
  // page's foot: whom to contact and what is included.
  help: { path: '/help' },
  'help-task': { path: '/help#ordering', open: (page) => expect(page.locator('#ordering')).toBeInViewport() },
  'help-foot': { path: '/help', open: (page) => page.locator('#included').scrollIntoViewIfNeeded() },
  // „Hjálp“ in the sidebar: the dialog, with its link to the page.
  'help-dialog': {
    path: '',
    open: async (page) => {
      const help = page.locator('aside').getByRole('button', { name: t.app.help });
      if (!(await help.isVisible())) await page.getByRole('button', { name: t.app.menu, exact: true }).first().click();
      await help.click();
      await expect(page.getByTestId('help-dialog')).toBeVisible();
    },
  },
  // The quiet links to it: last in an entry's „Meira“, under a hand-ordered list's own line, and under a tenant's editors.
  'entry-more': {
    path: project,
    open: async (page) => {
      await page.getByRole('button', { name: t.entries.bar.more }).click();
      await expect(page.getByRole('menuitem', { name: t.help.linkNewTab })).toBeVisible();
    },
  },
  'list-help': { path: '/project', open: (page) => page.locator('.order-help').scrollIntoViewIfNeeded() },
  'account-help': { path: '/account', open: (page) => page.locator('.acct-guide').scrollIntoViewIfNeeded() },
  // „?“ in an entry: the list of keys (Phase V, WR-14).
  'entry-keys': {
    path: ({ draft }) => `/project/${draft}`,
    open: async (page) => {
      await page.getByRole('button', { name: t.entries.bar.history }).focus();
      await page.keyboard.press('?');
      await expect(page.getByTestId('keys-dialog')).toBeVisible();
    },
  },
  // „Tengill“ in a text (Phase V, WR-01 and WR-02): the address with the focus, „Tengja við færslu“ and,
  // in a field that takes documents, „Tengja við skjal“. Nothing is typed, so nothing is saved.
  'entry-link': {
    path: ({ draft }) => `/project/${draft}`,
    open: async (page) => {
      const box = page.locator('.rt-box', { has: page.locator('#field-body') });
      await box.getByRole('button', { name: t.editor.richText.link, exact: true }).click();
      const control = page.getByTestId('field-body-link');
      await expect(control.getByLabel(t.editor.richText.linkUrl)).toBeFocused();
      await expect(control.getByRole('button', { name: t.editor.richText.linkEntry })).toBeEnabled();
    },
  },
};

test.use({ storageState: LOOK_SESSION });

const take = (name: string, { path, open }: Screen) => {
  for (const [width, height] of [[1440, 900], [375, 812]] as const) {
    test(`${name} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const ids = JSON.parse(readFileSync(LOOK_IDS, 'utf8')) as LookIds;
      await page.goto(`/t/dld${typeof path === 'string' ? path : path(ids)}`);
      await page.waitForLoadState('networkidle');
      await open?.(page);
      // Every image in view has loaded, also the ones an opened dialog brought.
      await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete || i.getBoundingClientRect().top > innerHeight));
      await page.evaluate(() => Promise.all([...document.images].filter((i) => i.complete && i.currentSrc).map((i) => i.decode().catch(() => undefined))));
      // A state that was opened is seen as on the screen, a page down to 2400 px (a used stack's lists are long).
      const tall = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 2400));
      await page.screenshot({
        path: join(LOOK_SHOTS, `${name}-${width}.png`),
        ...(open ? {} : { fullPage: true, clip: { x: 0, y: 0, width, height: Math.max(height, tall) } }),
        animations: 'disabled',
        // `next dev`'s own badge.
        style: 'nextjs-portal { display: none }',
      });
    });
  }
};

for (const [name, screen] of Object.entries(SCREENS)) {
  if (screen.serial) test.describe.serial(name, () => take(name, screen));
  else take(name, screen);
}
