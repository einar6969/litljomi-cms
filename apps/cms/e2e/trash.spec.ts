// H2: „Eyða" and „Ruslakarfa" (docs-1.0:docs/plans/2026-12-03-trash.md section 7), against the local CMS,
// the local stack and the demo site.
//   - Entries, as editor_demo: a published event is deleted from its page (the question says it is
//     taken off the site), leaves the list, is in the trash; its old link says so; „Eyða endanlega"
//     is refused while an older version is on the site; restored, it comes back unpublished; deleted
//     again. A never-published event is deleted for good.
//   - Files, as editor_labak: several files deleted at once from the library (the one in use is
//     refused, with where it is used); a file in use refused on its own page; an unused one deleted
//     there; in the trash one is restored and one deleted for good.
// With TRASH_SHOTS_DIR set, the new screens are also saved there at 1440 and 375 px.
//
// Every URL this file reaches is loopback (the browser context aborts anything else, support/test.ts).
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { createNews } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';
import { chooseFromMenu } from './support/entry-bar';

/** „Eyða færslu…“ in the entry's Meira, and its dialog. */
async function askTrash(page: Page) {
  await chooseFromMenu(page, t.trash.entry.menu);
  return page.getByTestId('trash-dialog');
}

const SAVED = { timeout: 15_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const JPEG = readFileSync(join(import.meta.dirname, 'fixtures', 'rugbraud.jpg'));
const SHOTS = process.env.TRASH_SHOTS_DIR;
const d = t.trash;

const run = () => randomBytes(3).toString('hex');
const publishState = (page: Page) => page.getByTestId('publish-state');
const trashRow = (page: Page, text: string): Locator => page.getByTestId('trash-list').getByRole('listitem').filter({ hasText: text });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Saves the page at 1440 and 375 px when TRASH_SHOTS_DIR is set, then returns to 1440. */
async function shots(page: Page, name: string, focus?: Locator) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    if (focus) await focus.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function openTrash(page: Page) {
  await page.getByRole('navigation', { name: t.tenant.navigation }).getByRole('link', { name: d.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(d.title);
}

test.describe('entries', () => {
  test.use({ storageState: sessionState('editor_demo') });

  test('a published entry: deleted, in the trash, restored unpublished, deleted again; another deleted for good', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await ensureDemoSite(page);
    const title = `Rusl ${run()}`;
    const { entryId, slug } = await newDemoEvent(page, title);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(publishState(page)).toHaveText(t.publish.live, CONFIRMED);

    // „Eyða" asks first, and says a published entry is taken off the site.
    // Phase C: in Meira, „Eyða færslu…“ asks in its dialog.
    const section = await askTrash(page);
    await expect(section).toContainText(d.entry.confirmPublished);
    await shots(page, 'entry-delete-confirm', section);
    await section.getByRole('button', { name: d.confirmButton }).click();
    await expect(page).toHaveURL(/\/t\/demo\/event$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Events');
    await expect(page.getByRole('link', { name: title })).toHaveCount(0);
    // The list's filter has no archive any more: "Allar" and the four states.
    const filter = page.getByRole('navigation', { name: t.entries.filter.status });
    await expect(filter.getByRole('link')).toHaveCount(5);
    await expect(filter.getByRole('link', { name: new RegExp(`^${t.entries.filter.all}( \\d+)?$`) })).toBeVisible();

    // „Virkni“ on the start page tells of it.
    const activity = page.locator('.home-activity');
    const told = (verb: string) => activity.locator('[data-line]').filter({ hasText: `${t.home.you} ${verb}` }).filter({ hasText: title });
    await page.goto('/t/demo');
    await expect(told(t.home.verbs.trashed.you)).toHaveCount(1);

    // An old link (its slug) opens a page that says it is in the trash, with no form.
    await page.goto(`/t/demo/event/${slug}`);
    await expect(page.getByTestId('trashed-entry')).toContainText(d.entry.inTrash);
    await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Title')).toHaveCount(0);
    await shots(page, 'trashed-entry');

    // In the trash, newest first, deleted today by this editor, 30 days left.
    await openTrash(page);
    const row = trashRow(page, title);
    await expect(row).toContainText(`${d.page.deletedToday} ${d.page.byYou}`);
    await expect(row).toContainText('Eyðist sjálfkrafa eftir 30 daga');
    await expect(page.getByTestId('trash-list').getByRole('listitem').first()).toContainText(title);

    // „Eyða endanlega" asks first, and is refused while the site may still show an older version.
    // The question and the refusal are one dialog (Phase C, Gluggar 3); „Hætta við" takes the focus.
    await row.getByRole('button', { name: d.purge }).click();
    const ask = page.getByRole('dialog', { name: d.purgeTitle });
    await expect(ask).toContainText(d.purgeBody);
    await expect(ask.getByRole('button', { name: d.cancel })).toBeFocused();
    await ask.getByRole('button', { name: d.purgeConfirmButton }).click();
    const refused = page.getByRole('dialog', { name: d.page.purgeRefusedTitle });
    await expect(refused.getByRole('alert')).toHaveText(new RegExp(`^(${escape(d.page.stillPublic)}|${escape(d.page.inFlight)})$`));
    await shots(page, 'trash-refusal', refused);
    // Its „Loka“ (the footer's, beside the corner's close) has the focus, as „Hætta við“ had.
    const closeRefusal = refused.locator('.dlg-acts').getByRole('button', { name: t.app.helpDialog.close });
    await expect(closeRefusal).toBeFocused();
    await closeRefusal.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row.getByRole('button', { name: d.purge })).toBeFocused();

    // Restored, it comes back unpublished: the withdrawal the deletion requested goes through.
    await row.getByRole('button', { name: d.restore }).click();
    await expect(row).toContainText(d.page.restored);
    await row.getByRole('link', { name: d.page.openEntry }).click();
    await page.waitForURL(new RegExp(`/t/demo/event/${entryId}$`));
    await expect(page.getByLabel('Title')).toHaveValue(title);
    await expect(publishState(page)).toHaveText(t.publish.removed, CONFIRMED);

    // The restore and the withdrawal the deletion asked for each have a line; the withdrawal's is its own.
    await page.goto('/t/demo');
    await expect(told(t.home.verbs.untrashed.you)).toHaveCount(1);
    await expect(told(t.home.verbs.withdrawn.you)).toHaveCount(1);
    await page.goto(`/t/demo/event/${entryId}`);

    // Deleted again: not on the site now, so the plain question.
    const again = await askTrash(page);
    await expect(again).toContainText(d.entry.confirm);
    await again.getByRole('button', { name: d.confirmButton }).click();
    await expect(page).toHaveURL(/\/t\/demo\/event$/);

    // A never-published entry is deleted for good at once.
    const gone = `Rusl uppkast ${run()}`;
    await newDemoEvent(page, gone);
    await (await askTrash(page)).getByRole('button', { name: d.confirmButton }).click();
    await expect(page).toHaveURL(/\/t\/demo\/event$/);
    await openTrash(page);
    await expect(trashRow(page, title)).toHaveCount(1);
    const draftRow = trashRow(page, gone);
    await draftRow.getByRole('button', { name: d.purge }).click();
    await page.getByRole('dialog', { name: d.purgeTitle }).getByRole('button', { name: d.purgeConfirmButton }).click();
    await expect(draftRow.getByRole('status')).toHaveText(d.page.purged);
    await page.reload();
    await expect(trashRow(page, gone)).toHaveCount(0);
    await expect(trashRow(page, title)).toHaveCount(1);
    await shots(page, 'trash-list');
  });
});

test.describe('files', () => {
  test.use({ storageState: sessionState('editor_labak') });

  const jpeg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: JPEG });
  const cards = (page: Page) => page.getByTestId('library-grid').getByRole('link');

  /** The library searched for the token, in the grid. */
  async function library(page: Page, token: string) {
    await page.goto(`/t/labak/assets?q=${token}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.library.title);
  }

  const fileId = async (page: Page, name: string) => new URL((await cards(page).filter({ hasText: name }).getAttribute('href'))!, 'http://x').searchParams.get('file')!;

  test('deleted from the library and a file page; one in use refused with where; restored and deleted for good', async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const token = run();

    // One image used by a news entry's draft; three nobody uses.
    const newsTitle = `Ruslfrétt ${token}`;
    await createNews(page);
    await page.getByLabel('Titill').fill(newsTitle);
    await page.locator('#field-image').setInputFiles(jpeg(`Notud ${token}.jpg`));
    await expect(page.getByTestId('field-image-preview')).toBeVisible(SAVED);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await page.goto('/t/labak/assets');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: t.library.upload }).click();
    await (await chooser).setFiles([jpeg(`Laus ${token} a.jpg`), jpeg(`Laus ${token} b.jpg`), jpeg(`Laus ${token} c.jpg`)]);
    await expect(page.getByTestId('upload-summary')).toHaveText('3 skrár eru komnar í safnið.', SAVED);
    // The library reads itself again after an upload. Leaving before that is done collides with it in WebKit.
    for (const x of ['a', 'b', 'c']) await expect(cards(page).filter({ hasText: `laus-${token}-${x}.jpg` })).toHaveCount(1);

    await library(page, token);
    await expect(cards(page)).toHaveCount(4);
    const used = `notud-${token}.jpg`;
    const [a, b, c] = ['a', 'b', 'c'].map((x) => `laus-${token}-${x}.jpg`) as [string, string, string];
    const usedId = await fileId(page, used);
    const bId = await fileId(page, b);

    // Several at once: the unused one goes, the one in use is refused with its entry.
    // Every card has its checkbox (Phase C, M1); the bar comes with the first tick.
    await page.getByRole('checkbox', { name: `Velja ${a}` }).check();
    await page.getByRole('checkbox', { name: `Velja ${used}` }).check();
    await expect(page.getByTestId('library-select')).toContainText('2 skrár valdar');
    await shots(page, 'library-select');
    await page.getByTestId('library-select').getByRole('button', { name: d.delete, exact: true }).click();
    await expect(page.getByTestId('library-trash-confirm')).toContainText('Viltu eyða 2 skrám?');
    // The card goes at once and the library reads itself again behind it; that has to be done before the page is left.
    const refreshed = page.waitForEvent('framenavigated');
    await page.getByTestId('library-trash-confirm').getByRole('button', { name: d.confirmButton }).click();
    const summary = page.getByTestId('library-trash-summary');
    await expect(summary).toContainText('1 skrá fór í ruslakörfuna.');
    await expect(summary).toContainText(`${used} er í notkun og henni var ekki eytt:`);
    await expect(summary.getByRole('link', { name: newsTitle })).toBeVisible();
    await shots(page, 'library-summary');
    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).filter({ hasText: a })).toHaveCount(0);
    await refreshed;

    // On its own page, a file in use is refused with where it is used.
    await page.goto(`/t/labak/assets/${usedId}`);
    // „Eyða" at the panel's foot asks in a dialog; the refusal is said in the panel.
    await page.getByTestId('asset-trash').getByRole('button', { name: d.delete, exact: true }).click();
    const ask = page.getByTestId('asset-trash-confirm');
    await expect(ask).toContainText(d.file.confirm);
    await expect(ask.getByRole('button', { name: d.cancel })).toBeFocused();
    await ask.getByRole('button', { name: d.confirmButton }).click();
    const panel = page.getByTestId('asset-panel');
    await expect(panel.getByRole('alert')).toContainText(d.file.inUse);
    await expect(panel.getByRole('alert').getByRole('link', { name: newsTitle })).toBeVisible();
    await shots(page, 'file-refusal', panel);

    // An unused one goes from its page, back to the library.
    await page.goto(`/t/labak/assets/${bId}`);
    await page.getByTestId('asset-trash').getByRole('button', { name: d.delete, exact: true }).click();
    await page.getByTestId('asset-trash-confirm').getByRole('button', { name: d.confirmButton }).click();
    await page.waitForURL(/\/t\/labak\/assets$/);
    await library(page, token);
    await expect(cards(page)).toHaveCount(2);
    await expect(cards(page).filter({ hasText: c })).toHaveCount(1);

    // In the trash: both, as images with their thumbnails; one restored, one deleted for good.
    await openTrash(page);
    const rowA = trashRow(page, a);
    const rowB = trashRow(page, b);
    await expect(rowA).toContainText(`${d.page.image} · ${d.page.deletedToday} ${d.page.byYou}`);
    await expect(rowB.locator('img')).toHaveAttribute('src', /\/thumb\/480\.webp\?/);
    await rowA.getByRole('button', { name: d.restore }).click();
    await expect(rowA).toContainText(d.page.restored);
    await rowB.getByRole('button', { name: d.purge }).click();
    await page.getByRole('dialog', { name: d.purgeTitle }).getByRole('button', { name: d.purgeConfirmButton }).click();
    await expect(rowB.getByRole('status')).toHaveText(d.page.purged);
    await rowA.getByRole('link', { name: d.page.openFile }).click();
    await page.waitForURL(/\/t\/labak\/assets\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId('asset-filename')).toHaveText(a);

    await library(page, token);
    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).filter({ hasText: b })).toHaveCount(0);
    await openTrash(page);
    await expect(trashRow(page, a)).toHaveCount(0);
    await expect(trashRow(page, b)).toHaveCount(0);
  });
});
