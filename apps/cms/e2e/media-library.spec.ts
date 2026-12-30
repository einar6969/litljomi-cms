// Media library L4 and L5 (docs-1.0:docs/plans/media-library.md sections 6 and 8): the library page at 1440,
// 768 and 375 px (search, both filters, both views, a file's details, a saved caption, a usage
// link, a keyboard-only pass) and an upload of several files at once, as editor_labak against the
// local CMS and stack. The local database keeps earlier runs' files, so every file name carries a
// per-run token and the library is searched for it.
import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createNews, NEWS_ENTRY_URL } from './support/editor';
import { apiRows, editorHeadersOf } from './support/editor-api';
import { untilHydrated } from './support/entry-bar';
import { pressTab } from './support/keyboard';
import { SUPABASE_URL } from './support/local';
import { rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const SAVED = { timeout: 15_000 };
const TITLE = 'Titill';
const WIDTHS = [1440, 768, 375] as const;
const UPLOAD_PREFIX = `${SUPABASE_URL}/storage/v1/object/media-private/`;

const jpeg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: rugbraud() });
const cards = (page: Page) => page.getByTestId('library-grid').getByRole('link');
/** A counted tab of the library's toolbar, named by its label and its count. */
const tab = (page: Page, label: string) => page.getByRole('navigation', { name: t.library.filter.label }).getByRole('link', { name: new RegExp(`^${label} \\d+$`) });
const queueRow = (page: Page, name: string): Locator => page.getByTestId('upload-queue').getByRole('listitem').filter({ hasText: name });

/** Uploads the files through the library's own button and waits for the batch's sentence. */
async function uploadInLibrary(page: Page, files: ReturnType<typeof jpeg>[], result: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t.library.upload }).click();
  await (await chooser).setFiles(files);
  await expect(page.getByTestId('upload-summary')).toHaveText(result, SAVED);
}

async function search(page: Page, q: string) {
  await page.getByRole('searchbox', { name: t.library.search }).fill(q);
  // Enter searches: the toolbar has no „Sía" button (Phase C, M1).
  await page.getByRole('searchbox', { name: t.library.search }).press('Enter');
  await page.waitForURL(new RegExp(`[?&]q=${q}`));
}

test('uploads several files at once: three arrive, and a file too large and one of the wrong type are named with their reason', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/t/labak');
  await page.getByRole('navigation', { name: t.tenant.navigation }).getByRole('link', { name: t.library.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.library.title);

  await uploadInLibrary(
    page,
    [
      jpeg(`Kaka ${token} 1.jpg`),
      { name: `Risi ${token}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.alloc(20_971_521) },
      jpeg(`Kaka ${token} 2.jpg`),
      { name: `Skjal ${token}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n') },
      jpeg(`Kaka ${token} 3.jpg`),
    ],
    '3 skrár eru komnar í safnið. Ekki tókst að hlaða upp 2 skrám.',
  );
  await expect(queueRow(page, `Risi ${token}.jpg`).getByRole('alert')).toHaveText(t.editor.image.size);
  await expect(queueRow(page, `Skjal ${token}.pdf`).getByRole('alert')).toHaveText(t.editor.image.type);
  await expect(page.getByTestId('upload-queue').getByRole('listitem')).toHaveCount(2);

  // A failed row leaves the list on request.
  await queueRow(page, `Skjal ${token}.pdf`).getByRole('button', { name: `${t.upload.remove}: Skjal ${token}.pdf` }).click();
  await expect(page.getByTestId('upload-queue').getByRole('listitem')).toHaveCount(1);

  // The library has loaded again, newest first: the three are at the top, each with its thumbnail.
  await expect(cards(page).filter({ hasText: token })).toHaveCount(3);
  await search(page, token);
  await expect(cards(page)).toHaveCount(3);
  for (const img of await cards(page).locator('img').all()) {
    await expect(img).toHaveAttribute('src', /\/thumb\/480\.webp\?/);
  }
});

test('the library at 1440, 768 and 375 px: search, filters, both views, details, a saved caption and a usage link', async ({ page }) => {
  const token = randomBytes(3).toString('hex');

  // One image used by a news entry's draft, through its image field; two nobody uses.
  const entryId = await createNews(page);
  await page.getByLabel(TITLE).fill(`Kökufrétt ${token}`);
  const uploadRequest = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(UPLOAD_PREFIX));
  await page.locator('#field-image').setInputFiles(jpeg(`Notkun ${token}.jpg`));
  const request = await uploadRequest;
  const editor = await editorHeadersOf(request);
  const used = decodeURIComponent(request.url().slice(UPLOAD_PREFIX.length)).split('/')[1]!;
  await expect(page.getByTestId('field-image-preview')).toBeVisible(SAVED);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.goto('/t/labak/assets');
  await uploadInLibrary(page, [jpeg(`Laus ${token} a.jpg`), jpeg(`Laus ${token} b.jpg`)], '2 skrár eru komnar í safnið.');

  for (const width of WIDTHS) {
    await test.step(`at ${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/t/labak/assets');
      if (width === 375) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'the library scrolls sideways at 375 px').toBeLessThanOrEqual(0);
      }

      await search(page, token);
      await expect(cards(page)).toHaveCount(3);

      // The unused filter leaves out the image the draft uses; the missing-alt filter keeps all three.
      await expect(tab(page, t.entries.filter.all)).toHaveAccessibleName(`${t.entries.filter.all} 3`);
      await tab(page, t.library.filter.unused).click();
      await expect(page).toHaveURL(/filter=unused/);
      await expect(tab(page, t.library.filter.unused)).toHaveAttribute('aria-current', 'true');
      await expect(tab(page, t.library.filter.unused)).toHaveAccessibleName(`${t.library.filter.unused} 2`);
      await expect(cards(page)).toHaveCount(2);
      await expect(cards(page).filter({ hasText: `Notkun ${token}` })).toHaveCount(0);
      await tab(page, t.library.filter.missingAlt).click();
      await expect(page).toHaveURL(/filter=missing-alt/);
      await expect(cards(page)).toHaveCount(3);

      // The list view shows the same files in a table, with the upload date in Icelandic and, from
      // 768 px (stacked rows below that have no room for an unlabelled number), the usage count.
      await page.getByRole('link', { name: t.library.view.list }).click();
      await expect(page).toHaveURL(/view=list/);
      const table = page.getByRole('table');
      await expect(table.getByRole('row')).toHaveCount(4);
      const usedRow = table.getByRole('row').filter({ hasText: `Notkun ${token}.jpg` });
      await expect(usedRow.getByRole('cell').nth(4)).toHaveText(/^\d{1,2}\. [a-zþæöðáéíóúý]{3}\.? \d{4}$/);
      if (width >= 768) await expect(usedRow.getByRole('cell').nth(5)).toHaveText('1');
      await page.getByRole('link', { name: t.library.view.grid }).click();
      await expect(cards(page)).toHaveCount(3);

      // A file's details: from 1024 px beside the files, below in a sheet over them (Phase C, M1).
      await cards(page).filter({ hasText: `Notkun ${token}` }).click();
      await expect(page).toHaveURL(new RegExp(`file=${used}`));
      const panel = page.getByTestId('asset-panel');
      const sheet = page.getByTestId('asset-sheet');
      if (width >= 1024) await expect(panel.getByRole('heading', { level: 2 })).toBeFocused();
      else await expect(sheet.getByRole('heading', { level: 2 })).toHaveText(`Notkun ${token}.jpg`);
      await expect(sheet).toBeVisible({ visible: width < 1024 });
      await expect(page.getByTestId('library-grid')).toBeAttached();
      const usage = page.getByTestId('asset-usage');
      await expect(usage.getByRole('link', { name: `Kökufrétt ${token}` })).toBeVisible();
      await expect(usage).toContainText(t.library.usage.draft);
      // Never published, so nothing proves the file live (spec 7.4): the pill never says "Á vefnum".
      await expect(usage).not.toContainText(t.library.usage.live);

      const caption = `Nýbakað ${token} ${width}`;
      await panel.getByLabel(t.library.detail.caption).fill(caption);
      await panel.getByRole('button', { name: t.library.detail.save }).click();
      // Used by a draft only: the line is the save alone (stage 6), nothing on the site to follow.
      await expect(page.getByTestId('asset-line')).toHaveText(t.editor.saved, SAVED);
      expect(await apiRows(editor, `asset_list?select=caption&id=eq.${used}`)).toEqual([{ caption }]);

      // Closing returns to the files and focus to the card.
      if (width >= 1024) await panel.getByRole('link', { name: t.library.detail.close }).click();
      else await sheet.getByRole('button', { name: t.app.helpDialog.close }).click();
      await expect(page).not.toHaveURL(/file=/);
      await expect(cards(page).filter({ hasText: `Notkun ${token}` })).toBeFocused();
    });
  }

  await test.step('a usage link opens the entry', async () => {
    await page.goto(`/t/labak/assets?file=${used}`);
    await page.getByTestId('asset-usage').getByRole('link', { name: `Kökufrétt ${token}` }).click();
    await page.waitForURL(NEWS_ENTRY_URL);
    expect(NEWS_ENTRY_URL.exec(page.url())![1]).toBe(entryId);
  });
});

// OB-03 and MD-08 (Phase V, increment 1). A picture can't be put on the system's clipboard from here, so
// a paste is the event a browser sends, with the file in its clipboard data.
/**
 * Sends a paste with a JPEG named `name` to the page's body, where a browser sends a paste made outside
 * text, or (`toFocus`) to the element that has the focus, as it does for a text field. Answers whether
 * the page took it.
 */
async function pastePicture(page: Page, name: string, toFocus = false): Promise<boolean> {
  return page.evaluate(
    ({ bytes, name, toFocus }) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(bytes), (ch) => ch.charCodeAt(0))], name, { type: 'image/jpeg' }));
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      ((toFocus ? document.activeElement : null) ?? document.body).dispatchEvent(event);
      return event.defaultPrevented;
    },
    { bytes: rugbraud().toString('base64'), name, toFocus },
  );
}

test('an upload keeps the view in use and offers the newest files; a pasted picture is uploaded, a paste into text is not', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/t/labak/assets');
  await uploadInLibrary(page, [jpeg(`Fyrri ${token}.jpg`)], '1 skrá er komin í safnið.');
  // Newest first with nothing narrowed shows it already: no way elsewhere is offered.
  await expect(page.getByRole('link', { name: t.upload.showNewest })).toHaveCount(0);

  await test.step('the search, the filter and the sort in use stay after an upload', async () => {
    await page.goto(`/t/labak/assets?q=${token}&filter=unused&sort=name&view=list`);
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
    await uploadInLibrary(page, [jpeg(`Annar ${token}.jpg`), jpeg(`Utan leitar.jpg`)], '2 skrár eru komnar í safnið.');
    await expect(page).toHaveURL(new RegExp(`q=${token}&filter=unused&sort=name&view=list$`));
    await expect(page.getByRole('searchbox', { name: t.library.search })).toHaveValue(token);
    // The one that matches the search has joined the rows, in the sort in use; the other is not shown here.
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);
    await expect(page.getByRole('table')).not.toContainText('Utan leitar');
  });

  await test.step('the way to the newest files leads to newest first with nothing narrowed, in the same view', async () => {
    await page.getByTestId('upload-queue').getByRole('link', { name: t.upload.showNewest }).click();
    await expect(page).toHaveURL(/\/t\/labak\/assets\?view=list$/);
    await expect(page.getByRole('table').getByRole('row').nth(1)).toContainText(/Utan leitar|Annar /);
    await expect(page.getByTestId('upload-summary')).toHaveText('2 skrár eru komnar í safnið.');
    await expect(page.getByRole('link', { name: t.upload.showNewest })).toHaveCount(0);
  });

  await test.step('a picture pasted on the library page goes through the upload', async () => {
    await page.goto('/t/labak/assets');
    await expect(page.getByRole('button', { name: t.library.upload })).toBeVisible();
    await expect(async () => {
      // Until the page's script has loaded, nothing hears a paste.
      expect(await pastePicture(page, 'image.jpg')).toBe(true);
    }).toPass();
    await expect(page.getByTestId('upload-summary')).toHaveText(/skrá(r)? (er komin|eru komnar) í safnið\./, SAVED);
    await expect(cards(page).first()).toHaveAccessibleName(/^image\.jpg/);
  });

  await test.step('a paste aimed at the search is the text field’s own', async () => {
    await page.goto('/t/labak/assets');
    await page.getByRole('searchbox', { name: t.library.search }).focus();
    expect(await pastePicture(page, 'image.jpg', true)).toBe(false);
    await expect(page.getByTestId('upload-queue')).toHaveCount(0);
  });

  await test.step('an image field takes a pasted picture while one of its controls has the focus, and never from a text field', async () => {
    await createNews(page);
    await page.getByLabel(TITLE).fill(`Límd mynd ${token}`);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    // The focus in the title: the paste is the title's, and the image field stays empty.
    await page.getByLabel(TITLE).focus();
    expect(await pastePicture(page, 'image.jpg', true)).toBe(false);
    // The focus in the text: what the editor does with a paste is its own, and the image field stays empty.
    await page.locator('[contenteditable="true"]').first().click();
    await pastePicture(page, 'image.jpg', true);
    await expect(page.getByTestId('field-image-preview')).toHaveCount(0);
    // The focus on the field's own button: the picture is uploaded into the field.
    const image = page.locator('fieldset.fld').filter({ has: page.locator('#field-image') });
    await image.getByRole('button', { name: t.editor.image.fromLibrary }).focus();
    expect(await pastePicture(page, 'image.jpg')).toBe(true);
    await expect(page.getByTestId('field-image-preview')).toBeVisible(SAVED);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  });
});

test('a file the library already has is found at once, a file is renamed, and the files are seen by the entries that use them', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  const picture = jpeg(`Bolla ${token}.jpg`);
  await page.setViewportSize({ width: 1440, height: 900 });

  // An entry's image, uploaded in its form.
  await createNews(page);
  await untilHydrated(page);
  await page.getByLabel(TITLE).fill(`Bollufrétt ${token}`);
  await page.locator('#field-image').setInputFiles(picture);
  await expect(page.getByTestId('field-image-preview')).toBeVisible(SAVED);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await test.step('the same picture under another name is not uploaded: the way to it, or another copy', async () => {
    await page.goto('/t/labak/assets');
    const uploads: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().startsWith(UPLOAD_PREFIX)) uploads.push(r.url());
    });
    await uploadInLibrary(page, [{ ...picture, name: `Afrit ${token}.jpg` }], '1 skrá var þegar í safninu.');
    const row = queueRow(page, `Afrit ${token}.jpg`);
    await expect(row).toContainText(`Bolla ${token}.jpg`);
    expect(uploads).toEqual([]);
    await row.getByRole('link', { name: t.upload.see }).click();
    await expect(page.getByTestId('asset-panel').getByTestId('asset-filename')).toHaveText(`Bolla ${token}.jpg`);
  });

  await test.step('it is renamed: every list shows the new name, and its own is kept beside it', async () => {
    const panel = page.getByTestId('asset-panel');
    await panel.locator('#asset-name').fill(`Rjómabolla ${token}`);
    await panel.getByRole('button', { name: t.library.detail.save }).click();
    await expect(panel.getByTestId('asset-filename')).toHaveText(`Rjómabolla ${token}`, SAVED);
    await expect(panel.getByTestId('asset-own-name')).toHaveText(`bolla-${token}.jpg`);
    await expect(cards(page).filter({ hasText: `Rjómabolla ${token}` })).toHaveCount(1);
    // The search finds it by either name.
    for (const q of [`Rjómabolla ${token}`, `bolla-${token}`]) {
      await page.goto(`/t/labak/assets?q=${encodeURIComponent(q)}`);
      await expect(cards(page)).toHaveCount(1);
    }
  });

  await test.step('by entry: the file stands under the news that uses it, found by its title too', async () => {
    // No file is named after the news. By entry the tabs count nothing: the sections do.
    const all = page.getByRole('navigation', { name: t.library.filter.label }).getByRole('link', { name: new RegExp(`^${t.entries.filter.all}`) });
    await page.goto(`/t/labak/assets?q=${encodeURIComponent(`Bollufrétt ${token}`)}`);
    await expect(all).toHaveAccessibleName(`${t.entries.filter.all} 0`);
    await page.getByRole('link', { name: t.library.view.entries }).click();
    await expect(page.getByRole('region', { name: `Bollufrétt ${token}` })).toBeVisible();
    await expect(all).toHaveAccessibleName(t.entries.filter.all);
    // The same under „Ónotaðar“, whose tabs lead back to the entries.
    await page.getByRole('link', { name: new RegExp(`^${t.library.filter.unused}`) }).click();
    await expect(page).toHaveURL(/filter=unused/);
    await expect(all).toHaveAccessibleName(t.entries.filter.all);
    await all.click();
    await expect(page).not.toHaveURL(/filter=/);
    await page.goto(`/t/labak/assets?q=${token}`);
    await page.getByRole('link', { name: t.library.view.entries }).click();
    await expect(page).toHaveURL(/view=entries/);
    const section = page.getByRole('region', { name: `Bollufrétt ${token}` });
    await expect(section.getByRole('link', { name: new RegExp(`^Rjómabolla ${token}`) })).toBeVisible();
    await section.getByRole('link', { name: new RegExp(`^Rjómabolla ${token}`) }).click();
    await expect(page.getByTestId('asset-panel').getByRole('heading', { level: 2 })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(section.getByRole('link', { name: new RegExp(`^Rjómabolla ${token}`) })).toBeFocused();
    await section.getByRole('link', { name: `Bollufrétt ${token}`, exact: true }).click();
    await expect(page.getByLabel(TITLE)).toHaveValue(`Bollufrétt ${token}`);
  });
});

test('the library with the keyboard only', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/t/labak/assets');
  await uploadInLibrary(page, [jpeg(`Lykill ${token} a.jpg`), jpeg(`Lykill ${token} b.jpg`)], '2 skrár eru komnar í safnið.');
  await page.goto(`/t/labak/assets?q=${token}`);

  // "/" jumps to the search; the grid is one tab stop after the toolbar.
  // Pressed again until the page's script has loaded: before that, "/" reaches no listener.
  const searchbox = page.getByRole('searchbox', { name: t.library.search });
  await expect(async () => {
    await page.keyboard.press('/');
    await expect(searchbox).toBeFocused({ timeout: 500 });
  }).toPass();
  const first = cards(page).first();
  const second = cards(page).nth(1);
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(second).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  await pressTab(page);
  await expect(second).not.toBeFocused();

  // The current card's checkbox is the stop before it (Phase C, M1): Space ticks it, and the bar says so.
  await first.focus();
  await pressTab(page, 'back');
  const box = page.getByTestId('library-grid').getByRole('checkbox').first();
  await expect(box).toBeFocused();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
  await expect(page.getByTestId('library-select')).toContainText('1 skrá valin');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('library-select')).toHaveCount(0);

  // Enter opens the details and moves focus to their heading; Escape closes them and focus returns.
  await first.focus();
  const name = (await first.getAttribute('aria-label'))!;
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/file=/);
  await expect(page.getByTestId('asset-panel').getByRole('heading', { level: 2 })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/file=/);
  await expect(page.getByTestId('library-grid').getByRole('link', { name, exact: true })).toBeFocused();
});
