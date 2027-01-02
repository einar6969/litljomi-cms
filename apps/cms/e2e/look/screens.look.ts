// The pictures: a line each. Add the screen or the state you changed; `open` brings it up, by role and
// name as a spec does. Take some of them with `-g "picker"`, and again without new content with
// `--no-deps`. They land in e2e-screenshots/look/<name>-<width>.png.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { t } from '../../src/i18n/is';
import { LEFT_WAIT_MS } from '../../src/editor/left-unsaved';
import type { ShareCard } from '../../src/editor/share-card';
import { chooseFromMenu, openHistory, openVersion, untilHydrated } from '../support/entry-bar';
import { styledMark, svgFile } from '../support/marks';
import { expect, test } from '../support/test';
import { LOOK_ALONE_SESSION, LOOK_DEMO_IDS, LOOK_DEMO_SESSION, LOOK_IDS, LOOK_SESSION, LOOK_SHOTS, picture, type LookDemoIds, type LookIds } from './look';

/** `serial`: the screen saves something, so its widths are taken one after the other (stage 6). */
type Screen<Ids = LookIds> = { path: string | ((ids: Ids) => string); open?: (page: Page) => Promise<unknown>; serial?: true; widths?: readonly (readonly [number, number])[] };

const project = ({ project }: LookIds) => `/project/${project}`;
const picker = (page: Page) => page.getByTestId('library-picker');
const openPicker = async (page: Page) => {
  await page.getByRole('button', { name: t.editor.gallery.add }).click();
  await expect(picker(page).getByRole('option').first()).toBeVisible();
};

/** Chooses pictures of the content's again, under these names. */
const choose = async (input: Locator, names: string[]) => {
  const { run } = JSON.parse(readFileSync(LOOK_IDS, 'utf8')) as LookIds;
  await input.setInputFiles(await Promise.all(names.map(async (name, i) => ({ name, mimeType: 'image/jpeg', buffer: await picture(i, run) }))));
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

/** The page has heard who else has the entry open, and the names have come. */
const othersHere = (page: Page) => expect(page.getByTestId('here')).toHaveText(/Birkir Valsson/);

/** Opens the order menu of the third row or card of a hand-ordered list (its controls wait for the page to be ready). */
const openJump = async (page: Page) => {
  const menu = page.locator('[data-order-more]').nth(2);
  await expect(menu).toBeEnabled();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: t.entries.order.toPlace, exact: true })).toBeVisible();
};

/** „Leita“ over the page, with this typed and answered. */
const openSearch = async (page: Page, query = '') => {
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByTestId('search-palette');
  await expect(palette.getByRole('combobox')).toBeFocused();
  if (query) await palette.getByRole('combobox').fill(query);
  await expect(palette.getByRole('status')).not.toContainText(t.search.loading);
  if (!query) await expect(palette.getByText(t.search.recent)).toBeVisible();
  // The entries' pictures come after their rows.
  if (await palette.locator('.row-thumb').count()) await expect(palette.locator('.row-thumb img').first()).toBeVisible();
  return palette;
};

/** „Afrita færslu“ in „Meira“, and the copy's page with what is left to look over. */
const copyEntry = async (page: Page) => {
  const from = page.url();
  await chooseFromMenu(page, t.entries.copy);
  await page.waitForURL((url) => url.href !== from);
  await expect(page.getByTestId('copied')).toBeVisible();
};

/**
 * Something typed into this entry in another tab, which is closed at once, as a person closes it; then the page
 * read again when its save can no longer be on its way. `meanwhile` happens while that tab is open.
 */
const leftInAnotherTab = async (page: Page, { sends, meanwhile }: { sends: boolean; meanwhile?: () => Promise<void> }) => {
  const tab = await page.context().newPage();
  tab.on('dialog', (dialog) => void dialog.accept());
  if (!sends) await tab.route('**/save-draft', (route) => route.abort());
  await tab.goto(page.url());
  await untilHydrated(tab);
  await meanwhile?.();
  await tab.locator('#field-title').fill('Það sem síðast var skrifað');
  const closed = tab.waitForEvent('close');
  await tab.close({ runBeforeUnload: true });
  await closed;
  await page.clock.setFixedTime(Date.now() + LEFT_WAIT_MS + 5000);
  await page.reload();
};
const leftNotice = (page: Page) => page.getByTestId('left-unsaved');

const SCREENS: Record<string, Screen> = {
  start: { path: '' },
  // ST-03: the start page's line about links that don't work, and the list it opens.
  'start-links': { path: '', open: (page) => page.locator('#home-links').scrollIntoViewIfNeeded() },
  links: { path: '/links' },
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
  // Phase V, increment 5: „Leita“ with nothing typed; a word found in texts (an image's alt text) and files;
  // more files than are shown; nothing found; an open entry's action by another word for it, one it doesn't
  // have now, and one named where no entry is open.
  search: { path: '', open: (page) => openSearch(page) },
  'search-text': { path: '', open: async (page) => expect((await openSearch(page, 'himinn')).locator('mark').first()).toBeVisible() },
  'search-files': { path: '', open: async (page) => expect((await openSearch(page, 'landslag')).getByText(t.search.moreFiles)).toBeVisible() },
  'search-none': { path: '', open: async (page) => expect((await openSearch(page, 'sundlaug')).getByRole('status')).toContainText('sundlaug') },
  'search-action': { path: project, open: async (page) => expect((await openSearch(page, 'fela')).getByRole('option').first()).toHaveText(t.publish.unpublishMenu) },
  'search-action-not-now': { path: ({ draft }) => `/project/${draft}`, open: async (page) => expect((await openSearch(page, 'fela')).getByRole('status')).toContainText('Taka af vef') },
  'search-action-elsewhere': { path: '/project', open: async (page) => expect((await openSearch(page, 'fela')).getByRole('status')).toContainText('Taka af vef') },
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
  // Phase V, increment 5: a hand-ordered list shown by its titles, and the same on cards, where the menu does it.
  'list-sorted': { path: '/project?sort=title-asc' },
  'list-cards-sorted': { path: '/project?sort=title-asc', open: (page) => page.getByRole('button', { name: t.library.view.grid }).click() },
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
  // Increment 7: the library by entry; pictures it already has; a renamed file; a scanned PDF.
  'library-entries': { path: '/assets?view=entries' },
  'library-identical': {
    path: '/assets',
    open: async (page) => {
      await choose(page.locator('input[type=file]').first(), ['Höfnin.jpg', 'IMG_2041.jpg']);
      await expect(page.getByRole('button', { name: t.upload.anyway })).toHaveCount(2);
    },
  },
  'library-renamed': { path: ({ asset }) => `/assets?file=${asset}`, open: (page) => expect(page.getByTestId('asset-own-name').first()).toBeVisible() },
  'library-scan': { path: ({ scan }) => `/assets?file=${scan}`, open: (page) => expect(page.getByTestId('asset-scanned').first()).toBeVisible() },
  // Increment 7's second release: the alt-text session, its round's end, one file in another's place, and a file whose name another in use has.
  'alt-session': { path: '/assets/alt', open: (page) => page.locator('.alts-q textarea').fill('Brekkurnar ofan við bæinn, þar sem nýi stígurinn á að liggja.') },
  'alt-round': {
    path: '/assets/alt',
    serial: true,
    open: async (page) => {
      for (const text of ['Brekkurnar ofan við bæinn, þar sem nýi stígurinn á að liggja.', 'Dalurinn séður frá ánni að vori.', 'Hlíðin þar sem trén verða gróðursett.']) {
        const at = await page.locator('.alts-top .help').textContent();
        await page.locator('.alts-q textarea').fill(text);
        await page.getByRole('button', { name: t.library.alts.save, exact: true }).click();
        await expect(page.locator('.alts-top .help')).not.toHaveText(at!);
      }
      await page.getByRole('button', { name: t.library.alts.stop }).click();
      await expect(page.locator('.sev').first()).toBeVisible();
    },
  },
  'library-replace': {
    path: ({ asset }) => `/assets?file=${asset}`,
    open: async (page) => {
      await page.getByRole('button', { name: t.library.replace.title, exact: true }).click();
      await picker(page).getByRole('option').nth(3).click();
      await picker(page).getByRole('button', { name: t.picker.confirmOne, exact: true }).click();
      await expect(page.locator('.rep-pair')).toBeVisible();
    },
  },
  'library-same-name': {
    path: '/assets',
    open: async (page) => {
      const { run } = JSON.parse(readFileSync(LOOK_IDS, 'utf8')) as LookIds;
      await page.locator('input[type=file]').first().setInputFiles([{ name: `landslag-${run}-2.jpg`, mimeType: 'image/jpeg', buffer: await picture(5, `${run}-annað`) }]);
      await expect(page.locator('[data-state="sameName"]')).toBeVisible();
    },
  },
  'field-identical': {
    path: '/news/_new',
    open: async (page) => {
      await untilHydrated(page);
      await choose(page.locator('#field-image'), ['Höfnin.jpg']);
      await expect(page.getByTestId('field-image-identical')).toBeVisible();
      await page.getByTestId('field-image-identical').scrollIntoViewIfNeeded();
    },
  },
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
  'picker-identical': {
    path: project,
    open: async (page) => {
      await openPicker(page);
      await choose(picker(page).locator('input[type=file]'), ['Höfnin.jpg']);
      await expect(picker(page).getByRole('button', { name: t.upload.use })).toBeVisible();
    },
  },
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
  // The front page shows this project: how many refer to it is read as the question opens (ST-06).
  unpublish: {
    path: project,
    open: async (page) => {
      await chooseFromMenu(page, t.publish.unpublishMenu);
      await expect(page.getByTestId('unpublish-dialog').locator('[aria-live]')).not.toBeEmpty();
    },
  },
  // Decision 113.1: a time set for the entry to leave the site: under the site line (at 1100 px behind the pill), in „Birting“, in the
  // question with „Síðar“, and „Á dagskrá“ on the start page.
  leaves: { path: ({ leaving }) => `/project/${leaving}`, widths: [[1440, 900], [1100, 900], [375, 812]] },
  'leaves-publication': { path: ({ leaving }) => `/project/${leaving}`, widths: [[1100, 900], [375, 812]], open: openPublication },
  'unpublish-later': {
    path: ({ leaving }) => `/project/${leaving}`,
    open: async (page) => {
      await chooseFromMenu(page, t.publish.unpublishMenu);
      await expect(page.getByTestId('unpublish-dialog').getByLabel(t.publish.schedule.at)).toBeVisible();
    },
  },
  // A time set to be published: the locked form with its notice, its foot and „Birting“, and the question.
  locked: { path: ({ locked }) => `/project/${locked}`, widths: [[1440, 900], [1100, 900], [375, 812]] },
  'locked-publication': { path: ({ locked }) => `/project/${locked}`, widths: [[1100, 900], [375, 812]], open: openPublication },
  'publish-later': {
    path: ({ draft }) => `/project/${draft}`,
    open: async (page) => {
      await chooseFromMenu(page, t.publish.schedule.publish.menu);
      await expect(page.getByTestId('publish-later-dialog').getByLabel(t.publish.schedule.at)).toBeVisible();
    },
  },
  agenda: { path: '', widths: [[1440, 900], [1024, 900], [375, 812]] },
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
  // Phase V, increment 3, part B (written 2026-12-29, not yet taken: both stack slots were held).
  // WR-05: the readiness line of a draft without pictures, opened to its gaps: in the column at 1440,
  // and at 375 in „Birting“, which the foot's line opens.
  'entry-readiness': {
    path: ({ bare }) => `/project/${bare}`,
    open: async (page) => {
      const foot = page.locator('.bar-ready').getByRole('button');
      if (await foot.isVisible()) await foot.click();
      const line = page.getByTestId('readiness').locator('visible=true').first();
      await line.locator('.ready-sum').click();
      await expect(line.getByRole('link').first()).toBeVisible();
    },
  },
  // WR-06 (increment 3): a value that does not look like what the field holds, here the studio's
  // email on its contact page. The notice informs and refuses nothing.
  'field-format': {
    path: '/contact',
    serial: true,
    open: async (page) => {
      const field = page.locator('#field-email');
      if ((await field.inputValue()) !== 'nonni@daemi') {
        await field.fill('nonni@daemi');
        await expect(page.getByRole('status')).toHaveText(t.editor.saved);
      }
      await expect(page.locator('.fnote[data-notice="email"]')).toBeVisible();
    },
  },
  // WR-15: the undo line beside a field, here a video's still chosen and then removed. The video is
  // empty again afterwards, so the draft is left as it was.
  'field-undo': {
    path: ({ draft }) => `/project/${draft}`,
    serial: true,
    open: async (page) => {
      const still = page.getByRole('group', { name: t.editor.video.still }).first();
      await still.getByRole('button', { name: t.editor.image.fromLibrary }).click();
      await picker(page).getByRole('option').first().click();
      await picker(page).getByTestId('picker-confirm').click();
      await expect(picker(page)).toHaveCount(0);
      await still.getByRole('button', { name: t.editor.image.remove }).click();
      await expect(still.getByTestId('undo-line')).toBeVisible();
      await still.getByTestId('undo-line').scrollIntoViewIfNeeded();
    },
  },
  // TM-13: „Sækja bara þennan reit“ under a field of an earlier version that differs from the draft.
  // Nothing is pressed, so nothing is saved.
  'version-fetch': {
    path: ({ dirty }) => `/project/${dirty}`,
    open: async (page) => {
      await openCompared(page, PICTURES);
      // Near the top: on a phone the restore's foot covers the lower half, where the button would count as in view.
      await page.getByTestId('history-panel').getByTestId('field-fetch').first().evaluate((el: HTMLElement) => {
        el.style.scrollMarginTop = '120px';
        el.scrollIntoView({ block: 'start' });
      });
    },
  },
  // WR-16: the drafts that something else replaced, above the versions, and one of them beside the draft.
  'history-replaced': { path: ({ replaced }) => `/project/${replaced}`, open: openHistory },
  'replaced-draft': {
    path: ({ replaced }) => `/project/${replaced}`,
    open: async (page) => {
      const panel = await openHistory(page);
      await panel.getByTestId('replaced-draft').first().getByRole('button').click();
      await expect(panel.getByTestId('replaced-comparison')).toHaveAttribute('aria-busy', 'false');
    },
  },
  // And once pressed: the field in the form with its line and „Afturkalla“. It changes this project's
  // draft, so it is the last of this project's pictures; a full run makes the project anew.
  'field-fetched': {
    path: ({ refused }) => `/project/${refused}`,
    serial: true,
    open: async (page) => {
      // Each width fetches from a version of its own: what one has fetched, the other is not offered.
      await openCompared(page, (page.viewportSize()?.width ?? 0) < 1024 ? PICTURES : TEXT);
      const panel = page.getByTestId('history-panel');
      await panel.getByTestId('field-fetch').first().click();
      await expect(panel.getByTestId('version-comparison')).toHaveAttribute('aria-busy', 'false');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await page.getByTestId('undo-line').first().scrollIntoViewIfNeeded();
    },
  },
  // WR-13: what was typed as another tab was closed. It never reached the server and the draft is where it
  // was: lost. And typed over a draft that this page has saved since, so that its save was refused: not known.
  'left-unsaved-lost': {
    path: ({ lost }) => `/project/${lost}`,
    serial: true,
    open: async (page) => {
      await leftInAnotherTab(page, { sends: false });
      await expect(leftNotice(page)).toContainText(t.editor.leftUnsaved.split('{when}')[0]!.trim());
    },
  },
  'left-unsaved-unsure': {
    path: ({ unsure }) => `/project/${unsure}`,
    serial: true,
    open: async (page) => {
      const title = page.locator('#field-title');
      const other = (await title.inputValue()) === 'Útsýnispallurinn' ? 'Útsýnispallurinn við fossinn' : 'Útsýnispallurinn';
      const meanwhile = async () => {
        await title.fill(other);
        await expect(page.getByRole('status')).toHaveText(t.editor.saved);
      };
      await leftInAnotherTab(page, { sends: true, meanwhile });
      await expect(leftNotice(page)).toContainText(t.editor.leftUnsavedUnsure.split('{when}')[0]!.trim());
    },
  },
  // Decision 117: notes on an entry, one of them due, somebody else who has it open and saved it last; the form of a
  // new note; a field's note, open under it as the field has the focus; and on a phone who has it open, in words.
  'entry-notes': { path: ({ noted }) => `/project/${noted}`, open: othersHere },
  'entry-notes-write': {
    path: ({ noted }) => `/project/${noted}`,
    open: async (page) => {
      await othersHere(page);
      await page.getByTestId('entry-notes').getByRole('button', { name: t.people.notes.addNamed }).click();
      const form = page.getByTestId('note-form');
      await form.getByRole('textbox', { name: t.people.notes.text }).fill('Athuga gjaldið eftir aðalfund');
      await form.getByLabel(t.people.notes.remindOn).fill('2027-04-01');
      await form.getByRole('textbox', { name: t.people.notes.text }).focus();
    },
  },
  'field-note': {
    path: ({ noted }) => `/project/${noted}`,
    open: async (page) => {
      await othersHere(page);
      await page.locator('#field-lead').click();
      await expect(page.getByTestId('field-notes')).toBeVisible();
    },
  },
  'entry-here': {
    path: ({ noted }) => `/project/${noted}`,
    open: async (page) => {
      await othersHere(page);
      const face = page.getByRole('button', { name: 'Birkir Valsson er með þessa færslu opna' });
      if (await face.isVisible()) await face.click();
    },
  },
  // WR-12: a new entry before anything is written in it.
  'entry-new': { path: '/project/_new', open: (page) => expect(page.getByTestId('not-made')).toBeVisible() },
  // WR-10: „Meira“ with „Afrita færslu“, and the copy with what is left to look over. The lines under the
  // fields and what „Birta“ asks first are on the demo tenant, whose event has dates (DEMO_SCREENS).
  'entry-copy-menu': {
    path: project,
    open: async (page) => {
      await page.getByRole('button', { name: t.entries.bar.more }).click();
      await expect(page.getByRole('menuitem', { name: t.entries.copy })).toBeVisible();
    },
  },
  copied: { path: project, serial: true, open: copyEntry },
  // WR-17: „XX“ typed into the title, its notice under the field, and the question „Birta“ asks first. Last,
  // since it leaves „XX“ in this draft's title; a full run makes the draft anew.
  'ask-placeholder': {
    path: ({ draft }) => `/project/${draft}`,
    serial: true,
    open: async (page) => {
      const title = page.locator('#field-title');
      if (!(await title.inputValue()).includes(' XX')) await title.fill(`${await title.inputValue()} XX`);
      await expect(page.locator('.fnote[data-notice="placeholder"]').first()).toBeVisible();
      await page.getByRole('button', { name: t.publish.publish, exact: true }).first().click();
      await expect(page.getByTestId('ask-first')).toBeVisible();
    },
  },
};

/**
 * „Svona birtist færslan“ (ST-01) with a card as the server would answer it: no demo site runs beside the pictures, so
 * the answer is given here. `of` sets the picture's own size, or that there is none.
 */
const openShareCard = async (page: Page, of: { width: number; height: number } | null) => {
  const src = `data:image/jpeg;base64,${(await picture(2, 'share')).toString('base64')}`;
  const card: ShareCard = {
    siteName: 'Kórinn',
    title: 'Þjóðlagasmiðja í Hörpu',
    description: 'Þrjú kvöld með kórnum og hljómsveitinni, þar sem gömul lög eru sungin og ný verða til. Allir sem vilja syngja eru velkomnir.',
    picture: of ? { state: 'ok', ...of, src } : { state: 'none' },
    search: {
      title: 'Þjóðlagasmiðja í Hörpu',
      description: of ? 'Þrjú kvöld með kórnum og hljómsveitinni, þar sem gömul lög eru sungin og ný verða til.' : null,
      address: 'https://korinn.example/vidburdir/thjodlagasmidja',
    },
  };
  await page.route('**/api/share-card', (route) => route.fulfill({ json: { card: of ? card : { ...card, description: null } } }));
  await chooseFromMenu(page, t.shareCard.title);
  await expect(page.getByTestId('share-card').getByRole('heading', { name: t.shareCard.searchHeading })).toBeVisible();
};

/** Brings a part of the form to the upper part of the window, clear of the bar at the top. */
const toTop = (part: Locator) =>
  part.evaluate((el: HTMLElement) => {
    el.style.scrollMarginTop = '110px';
    el.scrollIntoView({ block: 'start' });
  });
const program = (page: Page) => page.getByRole('group', { name: 'Program' });
/** The first photo of the demo gallery, opened. */
const openPhoto = async (page: Page) => {
  await expect(page.locator('[data-too-small].alt-missing')).toBeVisible();
  await program(page).locator('.pic').first().click();
  // The pointer would be left resting on whatever the panel puts there, and open its tooltip.
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('image-panel').locator('.fnote').first()).toBeVisible();
};
const videoTitle = async (page: Page) => {
  const title = program(page).getByRole('textbox', { name: t.editor.video.title, exact: true });
  await expect(title).toBeAttached();
  // A list's item may be closed until asked for.
  if (!(await title.isVisible())) await program(page).locator('[data-item-key="v0"] button[aria-expanded="false"]').first().click();
  await toTop(title);
};

const openShare = async (page: Page) => {
  await chooseFromMenu(page, t.sharedPreview.menu);
  const dialog = page.getByTestId('share-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
};

/** What the form guides by (increment 3a), on the demo tenant, whose module has each of these. */
/** Every picture of the tray that is in view has been drawn. */
const trayDrawn = async (page: Page) => {
  await expect(page.locator('.pho-picture img').first()).toBeVisible();
  await expect(page.locator('.pho-picture img:not([data-shown])')).toHaveCount(0);
};
const askForPhotos = async (page: Page) => {
  await untilHydrated(page, t.photoRequests.ask);
  await page.getByRole('button', { name: t.photoRequests.ask }).click();
  return page.getByTestId('photo-request-dialog');
};

/** Decision 122.4: a new event whose „More about the event“ holds inline code, a table and a component. */
const withOptions = async (page: Page, rows = '<tr><th>Dagur</th><th>Tími</th></tr><tr><td>Laugardagur</td><td>12–18</td></tr><tr><td>Sunnudagur</td><td>13–17</td></tr>') => {
  await untilHydrated(page);
  const body = page.getByRole('textbox', { name: 'More about the event' });
  await body.click();
  await body.evaluate((element, html) => {
    const data = new DataTransfer();
    data.setData('text/html', html);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, `<p>Skráðu þig á <code>jol@example.is</code> fyrir 1. desember.</p><table><caption>Opnunartímar</caption>${rows}</table>`);
  await page.getByRole('button', { name: t.editor.richText.component, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Attendance, chart' }).click();
  await expect(body.locator('.rt-comp')).toBeVisible();
  return body;
};

/** The picker of a partner's logo, which takes SVG files too. */
const openLogoPicker = async (page: Page) => {
  await untilHydrated(page);
  await page.locator('[data-field="logo"]').getByRole('button', { name: t.editor.image.fromLibrary }).click();
  await expect(picker(page).getByRole('option').first().locator('img')).toBeVisible();
};

const addressLine = (page: Page) => page.getByTestId('address-line').filter({ visible: true });
/** The line with the address: in the column, else in „Birting“. */
const addressShown = async (page: Page) => {
  await openPublication(page);
  await expect(addressLine(page)).toBeVisible();
};
const openAddress = async (page: Page) => {
  await addressShown(page);
  await addressLine(page).getByRole('button', { name: t.address.change }).click();
  const dialog = page.getByTestId('address-dialog');
  await expect(dialog.getByTestId('address-whole')).toBeVisible();
  return dialog;
};

const DEMO_SCREENS: Record<string, Screen<LookDemoIds>> = {
  // Decision 122.4: the caret in the table, with its controls; a component selected; the menu; and a table wider than the text.
  'text-table': { path: '/event/_new', serial: true, open: async (page) => (await (await withOptions(page)).locator('td').nth(2).click(), toTop(page.locator('[data-field="details"]'))) },
  'text-component': { path: '/event/_new', serial: true, open: async (page) => (await withOptions(page), toTop(page.locator('[data-field="details"]'))) },
  'text-component-menu': { path: '/event/_new', serial: true, open: async (page) => (await withOptions(page), await toTop(page.locator('[data-field="details"]')), page.getByRole('button', { name: t.editor.richText.component, exact: true }).click()) },
  'text-table-wide': { path: '/event/_new', serial: true, open: async (page) => (await (await withOptions(page, `<tr>${'<td>Langt orð</td>'.repeat(9)}</tr>`)).locator('td').first().click(), toTop(page.locator('[data-field="details"]'))) },
  'text-help': { path: '/help#text-more', open: (page) => expect(page.locator('#text-more')).toBeInViewport() },
  // Decision 122.7: SVG files. The library with a light and a dark mark among pictures, as a grid and a list; a mark's own panel; the
  // field with each; the picker, and the light one chosen in it; and a file saved with a style sheet refused, in the library and at the field.
  'svg-library': { path: '/assets' },
  'svg-library-list': { path: '/assets?view=list' },
  'svg-file': { path: ({ lightFile }) => `/assets?file=${lightFile}`, open: (page) => expect(page.getByTestId('asset-preview').filter({ visible: true })).toBeInViewport() },
  'svg-field-light': { path: ({ lightMark }) => `/partner/${lightMark}`, open: (page) => expect(page.getByTestId('field-logo-preview')).toBeVisible() },
  'svg-field-dark': { path: ({ darkMark }) => `/partner/${darkMark}`, open: (page) => expect(page.getByTestId('field-logo-preview')).toBeVisible() },
  'svg-picker': { path: ({ lightMark }) => `/partner/${lightMark}`, open: openLogoPicker },
  'svg-picker-chosen': {
    path: ({ darkMark }) => `/partner/${darkMark}`,
    open: async (page) => {
      await openLogoPicker(page);
      await picker(page).getByRole('option', { name: /merki-ljost/ }).first().click();
    },
  },
  'svg-refused-library': {
    path: '/assets',
    open: async (page) => {
      await untilHydrated(page, t.library.upload);
      await page.locator('input[type=file]').first().setInputFiles(svgFile('Merki félagsins.svg', styledMark(String(Date.now()))));
      await expect(page.getByText(t.upload.svg['svg-style'])).toBeVisible();
    },
  },
  'svg-refused-field': {
    path: ({ lightMark }) => `/partner/${lightMark}`,
    open: async (page) => {
      await untilHydrated(page);
      await page.locator('#field-logo').setInputFiles(svgFile('Merki félagsins.svg', styledMark(String(Date.now()))));
      await expect(page.getByTestId('field-logo-notice')).toHaveText(t.upload.svg['svg-style']);
      await page.getByTestId('field-logo-notice').scrollIntoViewIfNeeded();
    },
  },
  // MD-10: the library with the way to what was sent, the requests with their trays, the dialog, what it refuses, the link
  // shown once (a request is made, which the next content clears), and the two questions.
  'photo-library': { path: '/assets' },
  'photo-start': { path: '', open: (page) => page.locator('#home-photos').scrollIntoViewIfNeeded() },
  'photo-requests': { path: '/assets/requests', open: trayDrawn },
  'photo-tray': { path: '/assets/requests', open: async (page) => (await trayDrawn(page), page.getByTestId('waiting-photo').nth(2).scrollIntoViewIfNeeded()) },
  'photo-ask': { path: '/assets/requests', open: async (page) => (await askForPhotos(page)).getByLabel(t.photoRequests.asked).fill('Þrjár myndir af inngangi hússins') },
  'photo-ask-refused': {
    path: '/assets/requests',
    open: async (page) => {
      const dialog = await askForPhotos(page);
      await dialog.getByRole('textbox', { name: t.photoRequests.width }).fill('stór');
      await dialog.getByRole('button', { name: t.photoRequests.make }).click();
      await expect(dialog.getByText(t.photoRequests.errors.asked)).toBeVisible();
    },
  },
  'photo-link': {
    path: '/assets/requests',
    serial: true,
    open: async (page) => {
      const dialog = await askForPhotos(page);
      await dialog.getByLabel(t.photoRequests.asked).fill('Mynd af nýja skiltinu');
      await dialog.getByRole('button', { name: t.photoRequests.make }).click();
      await expect(dialog.getByTestId('photo-request-address')).toBeVisible();
    },
  },
  'photo-close': { path: '/assets/requests', open: async (page) => (await trayDrawn(page), page.getByRole('button', { name: t.photoRequests.close }).first().click()) },
  'photo-decline': { path: '/assets/requests', open: async (page) => (await trayDrawn(page), page.getByRole('button', { name: new RegExp(`^${t.photoRequests.decline}:`) }).first().click()) },
  'photo-help': { path: '/help#photo-requests', open: (page) => expect(page.locator('#photo-requests')).toBeInViewport() },
  // Decision 122.6: the address an event will have, at the site's line (on a phone in „Birting“); the question where it follows the
  // title, where it was chosen, and with one that is taken.
  address: { path: ({ address }) => `/event/${address}`, widths: [[1440, 900], [1100, 900], [375, 812]], open: addressShown },
  'address-change': { path: ({ address }) => `/event/${address}`, open: openAddress },
  'address-chosen': { path: ({ chosen }) => `/event/${chosen}`, open: openAddress },
  'address-taken': {
    path: ({ address }) => `/event/${address}`,
    open: async (page) => {
      const dialog = await openAddress(page);
      await dialog.getByLabel(t.address.part).fill('Hausttónleikar');
      await dialog.getByRole('button', { name: t.address.save }).click();
      await expect(dialog.getByRole('alert')).toHaveText(t.address.taken);
    },
  },
  // „Birta“ on a page that showed an older address (the server's answer is made up here: a real one would publish the next time).
  'address-changed': {
    path: ({ address }) => `/event/${address}`,
    open: async (page) => {
      await page.route('**/event/**', async (route) => {
        const request = route.request();
        if (request.method() !== 'POST' || !request.postData()?.includes('"slug":"sumartonleikar-vid-hofnina"')) return route.continue();
        await route.fulfill({ headers: { 'content-type': 'text/x-component' }, body: '0:{"a":"$@1","f":"","b":"development"}\n1:{"error":"address_changed"}\n' });
      });
      await page.getByRole('button', { name: t.publish.publish, exact: true }).filter({ visible: true }).click();
      await expect(page.getByText(t.address.changedPublish).filter({ visible: true }).first()).toBeVisible();
    },
  },
  // PP-01: „Deila forskoðun“ before a link, once it is made (each width makes one, in place of the last), and with answers; the entry's card.
  'share-none': { path: ({ gallery }) => `/event/${gallery}`, open: openShare },
  'share-made': {
    path: ({ share }) => `/event/${share}`,
    serial: true,
    open: async (page) => {
      const dialog = await openShare(page);
      const another = dialog.getByRole('button', { name: t.sharedPreview.another });
      if (await another.isVisible()) await another.click();
      await dialog.getByRole('button', { name: t.sharedPreview.make }).click();
      await expect(dialog.getByTestId('shared-address')).toBeVisible();
    },
  },
  'share-answers': { path: ({ shared }) => `/event/${shared}`, open: openShare },
  'share-answered-card': { path: ({ shared }) => `/event/${shared}`, open: (page) => page.getByTestId('shared-card').filter({ visible: true }).scrollIntoViewIfNeeded() },
  // Increment 8: a great deal of every kind that waits, short and with „Sýna allar“ (also at 1024 px), what a colleague changed, and a list with
  // its dots and „Allt er rétt“. (A source that fails has no picture: it would fail for every screen at once.)
  'people-start': { path: '', widths: [[1440, 900], [1024, 900], [375, 812]] },
  'people-start-all': { path: '?breytingar=1', widths: [[1440, 900], [1024, 900], [375, 812]] },
  'people-list': { path: '/partner', widths: [[1440, 900], [1024, 900], [375, 812]] },
  'people-single': { path: '/site-info', widths: [[1440, 900], [1024, 900], [375, 812]] },
  // WR-04, WR-06: help under „Location“, help under „End date“ for a workshop, and the rule that it is not before the start.
  'field-help': {
    path: ({ help }) => `/event/${help}`,
    open: async (page) => {
      await expect(page.locator('#field-endDate-notice')).toBeVisible();
      await toTop(page.locator('[data-field="startDate"]'));
    },
  },
  // WR-10: a copied event: what is left, the line under each date, and what „Birta“ asks first, alone and with
  // „XX“. Each makes a copy, which stays an unpublished draft.
  'copied-event': { path: ({ help }) => `/event/${help}`, serial: true, open: copyEntry },
  'copied-notes': {
    path: ({ help }) => `/event/${help}`,
    serial: true,
    open: async (page) => {
      await copyEntry(page);
      await toTop(page.locator('[data-field="startDate"]'));
    },
  },
  'ask-copied': {
    path: ({ help }) => `/event/${help}`,
    serial: true,
    open: async (page) => {
      await copyEntry(page);
      await page.getByRole('button', { name: t.publish.publish, exact: true }).first().click();
      await expect(page.getByTestId('ask-first')).toContainText(t.publish.copied.title);
    },
  },
  'ask-both': {
    path: ({ help }) => `/event/${help}`,
    serial: true,
    open: async (page) => {
      await copyEntry(page);
      await page.locator('#field-location').fill('Harpa, salur XX');
      await page.getByRole('button', { name: t.publish.publish, exact: true }).first().click();
      await expect(page.getByTestId('ask-first')).toContainText(t.publish.askBoth);
    },
  },
  // ST-01: the card with a picture, without one and with no description, and with a picture too small for a large card.
  'share-card': { path: ({ help }) => `/event/${help}`, open: (page) => openShareCard(page, { width: 1600, height: 900 }) },
  'share-card-no-picture': { path: ({ help }) => `/event/${help}`, open: (page) => openShareCard(page, null) },
  'share-card-small-picture': { path: ({ help }) => `/event/${help}`, open: (page) => openShareCard(page, { width: 800, height: 450 }) },
  // WR-03: a video's title, the demo tenant's one text with a limit (200): near it, and past it.
  'field-limit-near': { path: ({ near }) => `/event/${near}`, open: videoTitle },
  'field-limit-over': { path: ({ over }) => `/event/${over}`, open: videoTitle },
  // WR-03: a length to aim for.
  'field-target': {
    path: ({ target }) => `/event/${target}`,
    open: async (page) => {
      await expect(page.locator('#field-program-intro-help [data-target]')).toBeVisible();
      await toTop(page.locator('#field-program-intro'));
    },
  },
  // WR-06: a format. The site's „Tagline“ stands for an email field; what is typed is the same each time.
  // MD-13: the gallery's count, and in the photo's panel the notice.
  'image-small': {
    path: ({ gallery }) => `/event/${gallery}`,
    open: async (page) => {
      await expect(page.locator('[data-too-small].alt-missing')).toBeVisible();
      await toTop(program(page).getByRole('group', { name: 'Gallery' }));
    },
  },
  'image-small-panel': { path: ({ gallery }) => `/event/${gallery}`, open: openPhoto },
  // WR-03: what a paste into an alt text had no room for. It fills that text to its limit.
  'lost-text': {
    path: ({ alt }) => `/event/${alt}`,
    serial: true,
    open: async (page) => {
      await openPhoto(page);
      const input = page.getByTestId('image-panel').locator('input[name$="-alt"]');
      await input.evaluate((el: HTMLInputElement) => {
        el.focus();
        el.select();
        const data = new DataTransfer();
        data.setData('text/plain', 'Kórinn stendur í þremur röðum á sviðinu í ljósbláum bolum og stjórnandinn snýr að salnum. '.repeat(12));
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
      const lost = page.getByTestId('image-panel').locator('.lost');
      await expect(lost).toBeVisible();
      await lost.scrollIntoViewIfNeeded();
    },
  },
};

test.use({ storageState: LOOK_SESSION });

const take = <Ids,>(name: string, { path, open, widths }: Screen<Ids>, tenant = 'dld', idsFile = LOOK_IDS) => {
  for (const [width, height] of widths ?? ([[1440, 900], [375, 812]] as const)) {
    test(`${name} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const ids = JSON.parse(readFileSync(idsFile, 'utf8')) as Ids;
      await page.goto(`/t/${tenant}${typeof path === 'string' ? path : path(ids)}`);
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
// SI-02: a start page where nothing waits, which says so and what was looked at. The seed's labak, which the content
// here leaves alone.
test.describe('quiet', () => {
  test.use({ storageState: LOOK_ALONE_SESSION });
  take('start-quiet', { path: '', open: (page) => expect(page.locator('.home-quiet')).toBeVisible() }, 'labak');
});
// Increment 8: the one editor of a site, with the word about it.
test.describe('alone', () => {
  test.use({ storageState: LOOK_ALONE_SESSION });
  take('start-alone', { path: '', widths: [[1440, 900], [1024, 900], [375, 812]], open: async (page) => expect(page.getByText(t.people.alone.text)).toBeVisible() }, 'labak');
});
test.describe('demo', () => {
  test.use({ storageState: LOOK_DEMO_SESSION });
  for (const [name, screen] of Object.entries(DEMO_SCREENS)) {
    const pictures = () => take(name, screen, 'demo', LOOK_DEMO_IDS);
    if (screen.serial) test.describe.serial(name, pictures);
    else pictures();
  }
});

// PP-01: the page of a shared preview, as somebody without an account sees it: open, with what is missing, with the
// thanks, and ended. The answer is not sent: the pictures only read, so what the server would say is put in its place.
test.describe('a shared preview', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const r = t.sharedPreview.reader;
  const states: Record<string, { at: 'sharedAt' | 'endedAt'; open: (page: Page) => Promise<unknown> }> = {
    open: { at: 'sharedAt', open: (page) => expect(page.getByRole('button', { name: r.send })).toBeVisible() },
    missing: {
      at: 'sharedAt',
      open: async (page) => {
        await page.getByRole('radio', { name: r.change }).check();
        await page.getByRole('button', { name: r.send }).click();
        await expect(page.getByText(r.needName)).toBeVisible();
      },
    },
    answered: {
      at: 'sharedAt',
      open: async (page) => {
        await page.route('**/api/shared-preview/answer', (route) => route.fulfill({ json: { answered: true } }));
        // An answer is taken only for a copy that was opened from the page.
        await page.route('**/api/shared-preview/open', (route) => route.fulfill({ json: { url: new URL('/login', page.url()).href, copy: 1 } }));
        const preview = page.waitForEvent('popup');
        await page.getByRole('button', { name: r.open }).click();
        await (await preview).close();
        await page.getByRole('radio', { name: r.ok }).check();
        await page.getByLabel(r.name).fill('Jóna Jónsdóttir');
        await page.getByRole('button', { name: r.send }).click();
        await expect(page.getByRole('heading', { name: r.thanks })).toBeVisible();
      },
    },
    ended: { at: 'endedAt', open: (page) => expect(page.getByRole('heading', { name: r.ended })).toBeVisible() },
  };
  for (const [name, { at, open }] of Object.entries(states))
    for (const [width, height] of [[1440, 900], [375, 812]] as const)
      test(`shared-page-${name} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto((JSON.parse(readFileSync(LOOK_DEMO_IDS, 'utf8')) as LookDemoIds)[at]);
        await open(page);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await page.screenshot({ path: join(LOOK_SHOTS, `shared-page-${name}-${width}.png`), fullPage: true, animations: 'disabled', style: 'nextjs-portal { display: none }' });
      });
});

// MD-10: the page of a photo request, as somebody without an account sees it: with nothing chosen, with photos in every state,
// sent, nearly full, and not active. The server's answers are put in their place, so nothing is sent.
test.describe('a photo request', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const s = t.photoRequests.sender;
  const arrives = async (page: Page) => {
    await page.route('**/api/photo-request/place', (route) => route.fulfill({ json: { place: 'p', url: null } }));
    await page.route('**/api/photo-request/arrived', (route) => route.fulfill({ json: { result: 'received' } }));
    await page.getByLabel(s.name).fill('Jóna Jónsdóttir');
  };
  const files = (...names: string[]) => names.map((name) => ({ name, mimeType: name.endsWith('HEIC') ? 'image/heic' : 'image/jpeg', buffer: Buffer.from('x') }));
  const states: Record<string, { at: 'askedAt' | 'askedClosedAt'; before?: (page: Page) => Promise<unknown>; open: (page: Page) => Promise<unknown> }> = {
    empty: { at: 'askedAt', open: (page) => expect(page.getByRole('button', { name: s.choose })).toBeVisible() },
    nameless: { at: 'askedAt', open: (page) => page.getByRole('button', { name: s.choose }).click() },
    files: {
      at: 'askedAt',
      open: async (page) => {
        await arrives(page);
        const chooser = page.getByTestId('photo-chooser');
        const line = (name: string) => page.getByTestId('photo-line').filter({ hasText: name });
        await chooser.setInputFiles(files('inngangur-ad-framan.jpg', 'IMG_2042.HEIC'));
        await expect(line('inngangur')).toHaveAttribute('data-state', 'arrived');
        await page.route('**/api/photo-request/place', (route) => route.abort());
        await chooser.setInputFiles(files('Inngangurinn séður frá bílastæðinu við aðalgötuna.jpg'));
        await expect(line('bílastæðinu')).toHaveAttribute('data-state', 'failed');
        // One is looked at, one is on its way, and the last waits for either.
        await page.route('**/api/photo-request/arrived', () => undefined);
        await page.route('**/api/photo-request/place', (route) => route.fulfill({ json: { place: 'p', url: null } }));
        await chooser.setInputFiles(files('IMG_2043.jpg'));
        await expect(line('IMG_2043')).toHaveAttribute('data-state', 'checking');
        await page.route('**/api/photo-request/place', () => undefined);
        await chooser.setInputFiles(files('IMG_2044.jpg', 'IMG_2045.jpg'));
        await expect(line('IMG_2045')).toHaveAttribute('data-state', 'waiting');
      },
    },
    sent: {
      at: 'askedAt',
      open: async (page) => {
        await arrives(page);
        await page.getByTestId('photo-chooser').setInputFiles(files('inngangur-ad-framan.jpg', 'IMG_2041.jpg', 'IMG_2043.jpg'));
        await expect(page.locator('[data-state="arrived"]')).toHaveCount(3);
      },
    },
    full: {
      at: 'askedAt',
      before: (page) =>
        page.route('**/api/photo-request/open', async (route) => {
          const response = await route.fetch();
          await route.fulfill({ json: { ...((await response.json()) as object), places_left: 2 } });
        }),
      open: async (page) => {
        await arrives(page);
        await page.getByTestId('photo-chooser').setInputFiles(files('inngangur-ad-framan.jpg', 'IMG_2041.jpg', 'IMG_2043.jpg'));
        await expect(page.getByText(s.noneLeft)).toBeVisible();
      },
    },
    ended: { at: 'askedClosedAt', open: (page) => expect(page.getByRole('heading', { name: s.ended })).toBeVisible() },
  };
  for (const [name, { at, before, open }] of Object.entries(states))
    for (const [width, height] of [[1440, 900], [375, 812]] as const)
      test(`photo-page-${name} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await before?.(page);
        await page.goto((JSON.parse(readFileSync(LOOK_DEMO_IDS, 'utf8')) as LookDemoIds)[at]);
        await open(page);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await page.screenshot({ path: join(LOOK_SHOTS, `photo-page-${name}-${width}.png`), fullPage: true, animations: 'disabled', style: 'nextjs-portal { display: none }' });
      });
});
