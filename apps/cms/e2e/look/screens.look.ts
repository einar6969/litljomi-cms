// The pictures: a line each. Add the screen or the state you changed; `open` brings it up, by role and
// name as a spec does. Take some of them with `-g "picker"`, and again without new content with
// `--no-deps`. They land in e2e-screenshots/look/<name>-<width>.png.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '../../src/i18n/is';
import { chooseFromMenu, openHistory } from '../support/entry-bar';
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

const SCREENS: Record<string, Screen> = {
  start: { path: '' },
  // „Virkni“ with a line opened to its entries, where one is about several (decision 111.5).
  'start-activity': {
    path: '',
    open: async (page) => {
      const several = page.locator('.home-activity [data-line] > button').first();
      if (await several.isVisible()) await several.click();
      await page.locator('.home-activity').scrollIntoViewIfNeeded();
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
  list: { path: '/project' },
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
  history: { path: project, open: openHistory },
  // The publishing controls of B.2 (stage 6): the column at 1440, the phone's foot at 375; published
  // (no site is connected on the stack, so never confirmed), with changes, never published, and „Birting“.
  'entry-changed': { path: ({ changed }) => `/project/${changed}` },
  'entry-draft': { path: ({ draft }) => `/project/${draft}` },
  'entry-publication': { path: ({ changed }) => `/project/${changed}`, open: openPublication },
  unpublish: { path: project, open: (page) => chooseFromMenu(page, t.publish.unpublishMenu) },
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
