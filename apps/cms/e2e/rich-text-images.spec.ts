// Images in rich text (LABAK stage 3, E5 option a), as editor_demo against the local CMS, the local
// stack and the real demo site. The demo event's description and LABAK's news body have the
// `images` option in their modules; that a field without it is unchanged is proved by the unit tests
// (rich-text-image-field.test.tsx, and registry.test.ts pinning DLD's descriptors).
//
// The whole path of a body image: inserted through the library's picker, its alt text, replaced,
// removed (the button and Backspace), saved as a draft (the draft's references, read through
// api.asset_usage, which is cms.draft_refs and cms.revision_refs as the editor may see them),
// published (the revision's references, the file's public copy, the bundle's projection, the demo
// site's RichText), then withdrawn and confirmed absent on the site. Removing the withdrawn file
// from public storage is the housekeeping release's, an hour later, the same for every reference
// wherever it is in the document (housekeeping.integration.test.ts).
//
// Every URL this file reaches is loopback (support/test.ts): the CMS, the demo site and the stack.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { demoPointer, ensureDemoSite, getJson, newDemoEvent } from './support/demo-release';
import { DEMO_DELIVERY_BASE_URL, DEMO_SITE_URL } from './support/demo-site';
import { createNews } from './support/editor';
import { apiRows, editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { requireLoopback, SUPABASE_URL } from './support/local';
import { unpublishFromBar } from './support/entry-bar';
import { RUGBRAUD, rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { expect, newLoopbackContext, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 15_000 };
// The worker's build, notification and live check (polling up to 60 s, §7.4), plus the 2 s poll.
const CONFIRMED = { timeout: 150_000 };
const UPLOAD_PREFIX = `${SUPABASE_URL}/storage/v1/object/media-private/`;
const r = t.editor.richText;
/** Today's toolbar, before the images option existed. */
const TODAY = [r.bold, r.italic, r.heading2, r.heading3, r.bulletList, r.orderedList, r.blockquote, r.hardBreak, r.link];

const picker = (page: Page) => page.getByTestId('library-picker');
const toolbarOf = (page: Page, id: string) => page.locator('.rt-box', { has: page.locator(`#${id}`) }).getByRole('toolbar');
const toolbarLabels = (page: Page, id: string) => toolbarOf(page, id).locator('.rt-group button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));

type ImageNode = { type: 'image'; attrs: { asset: { _ref: string; _kind: 'asset' }; alt: string; caption?: string } };
type Doc = { type: 'doc'; content: Array<{ type: string } & Partial<ImageNode>> };
const images = (doc: Doc | undefined) => (doc?.content ?? []).filter((b): b is ImageNode & { type: 'image' } => b.type === 'image');

/** Uploads a file inside the open picker and confirms it; returns its asset id and the editor's API headers. */
async function uploadInPicker(page: Page, name: string): Promise<{ assetId: string; editor: EditorHeaders }> {
  const upload = page.waitForRequest((req) => req.method() === 'POST' && req.url().startsWith(UPLOAD_PREFIX));
  await picker(page).locator('input[type="file"]').setInputFiles({ name, mimeType: 'image/jpeg', buffer: rugbraud() });
  const request = await upload;
  await expect(picker(page).getByTestId('upload-summary')).toHaveText(t.upload.resultOne.replace('{n}', '1'), SAVED);
  await picker(page).getByTestId('picker-confirm').click();
  await expect(picker(page)).toHaveCount(0);
  const assetId = decodeURIComponent(request.url().slice(UPLOAD_PREFIX.length)).split('/')[1]!;
  return { assetId, editor: await editorHeadersOf(request) };
}

/** Chooses an existing file in the open picker, by a search for its name. */
async function chooseInPicker(page: Page, q: string) {
  const search = picker(page).getByRole('searchbox', { name: t.library.search });
  await search.fill(q);
  await search.press('Enter');
  await expect(picker(page).getByRole('option')).toHaveCount(1);
  await picker(page).getByRole('option').first().click();
  await picker(page).getByTestId('picker-confirm').click();
  await expect(picker(page)).toHaveCount(0);
}

test('a rich-text field with images: insert, alt text, replace and remove, then publish to the demo site and withdraw', async ({ page, browser }) => {
  test.setTimeout(20 * 60_000);
  const token = randomBytes(3).toString('hex');
  const ALT = `Rúgbrauð á borði ${token}`;
  const FINAL_ALT = `Brauð í ofni ${token}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await ensureDemoSite(page);
  const { entryId, slug } = await newDemoEvent(page, `Myndir í texta ${token}`);
  const body = page.getByRole('textbox', { name: 'Description' });
  const imageButton = toolbarOf(page, 'field-description').getByRole('button', { name: r.image, exact: true });
  const panel = page.getByTestId('field-description-image');
  const alt = page.locator('#field-description-image-alt');
  const draft = async (editor: EditorHeaders) => (await entryDetail<{ data: { description?: Doc } }>(editor, entryId)).data.description;
  const usage = async (editor: EditorHeaders, assetId: string) =>
    apiRows<{ in_draft: boolean; in_published: boolean }>(editor, `asset_usage?select=in_draft,in_published&asset_id=eq.${assetId}&entry_id=eq.${entryId}`);

  expect(await toolbarLabels(page, 'field-description')).toEqual([...TODAY, r.image]);
  await body.click();
  await body.pressSequentially('Inngangur.');

  let first: { assetId: string; editor: EditorHeaders };
  await test.step('insert: the image button opens the library, and an uploaded file goes in at the cursor', async () => {
    await imageButton.click();
    await expect(picker(page)).toBeVisible();
    first = await uploadInPicker(page, `Fyrsta ${token}.jpg`);
    // The thumbnail shows in the text, selected, with this use's alt text (the file has no default).
    await expect(body.locator('.rt-img img')).toHaveAttribute('src', /\/object\/sign\/media-private\//, SAVED);
    await expect(body.locator('.rt-img[data-selected]')).toHaveCount(1);
    await expect(panel).toBeVisible();
    await expect(alt).toHaveValue('');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  });

  await test.step("alt text: this use's alt text is saved in the image node", async () => {
    await alt.fill(ALT);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    expect(images(await draft(first.editor))).toEqual([{ type: 'image', attrs: { asset: { _ref: first.assetId, _kind: 'asset' }, alt: ALT } }]);
    expect(await usage(first.editor, first.assetId)).toEqual([{ in_draft: true, in_published: false }]);
  });

  let second: { assetId: string; editor: EditorHeaders };
  await test.step('replace: the same picker, and the alt text the editor wrote is kept', async () => {
    await panel.getByRole('button', { name: t.editor.image.replace }).click();
    await expect(picker(page)).toBeVisible();
    second = await uploadInPicker(page, `Annar ${token}.jpg`);
    await expect(alt).toHaveValue(ALT);
    // Focus is back on the control that opened the picker.
    await expect(panel.getByRole('button', { name: t.editor.image.replace })).toBeFocused();
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await expect.poll(async () => images(await draft(first.editor)).map((i) => i.attrs.asset._ref), SAVED).toEqual([second.assetId]);
    expect(images(await draft(first.editor))[0]!.attrs.alt).toBe(ALT);
    // The draft's references follow: the replaced file is no longer in the draft.
    expect(await usage(first.editor, first.assetId)).toEqual([]);
    expect(await usage(first.editor, second.assetId)).toEqual([{ in_draft: true, in_published: false }]);
  });

  await test.step('remove: the button, then Backspace on a selected image', async () => {
    await panel.getByRole('button', { name: t.editor.image.remove }).click();
    await expect(body.locator('.rt-img')).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    expect(images(await draft(first.editor))).toEqual([]);

    await imageButton.click();
    await chooseInPicker(page, `Fyrsta ${token}`);
    await expect(body.locator('.rt-img img')).toBeVisible(SAVED);
    // Focus came back to the text, with the new image selected.
    await expect(body).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(body.locator('.rt-img')).toHaveCount(0);
    await expect(body).toContainText('Inngangur.');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    expect(images(await draft(first.editor))).toEqual([]);
  });

  await test.step('at 375 px the toolbar and the image controls fit', async () => {
    await imageButton.click();
    await chooseInPicker(page, `Annar ${token}`);
    await alt.fill(FINAL_ALT);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(panel).toBeVisible();
    await expect(imageButton).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const box = await page.locator('.rt-box', { has: body }).boundingBox();
    for (const control of [alt, panel.getByRole('button', { name: t.editor.image.replace }), panel.getByRole('button', { name: t.editor.image.remove }), body.locator('.rt-img img')]) {
      const b = (await control.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box!.x);
      expect(b.x + b.width).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step("publish: the revision's references, the public copy, the bundle and the demo site", async () => {
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
    expect(await usage(first.editor, second.assetId)).toEqual([{ in_draft: true, in_published: true }]);

    const pointer = (await demoPointer())!;
    type Projected = { type: 'image'; attrs: { src: string; width: number; height: number; alt: string } };
    const bundle = await getJson<{ entries: Record<string, Array<{ id: string; data: { description?: { content: Array<{ type: string } & Partial<Projected>> } } }>> }>(
      `${DEMO_DELIVERY_BASE_URL}/demo/${pointer.bundle}`,
    );
    const entry = bundle!.entries['event']!.find((e) => e.id === entryId)!;
    const projected = entry.data.description!.content.filter((b) => b.type === 'image') as Projected[];
    expect(projected).toHaveLength(1);
    const { src, width, height, alt: deliveredAlt } = projected[0]!.attrs;
    expect(src).toMatch(new RegExp(`/storage/v1/object/public/media-public/demo/${second.assetId}/annar-${token}\\.jpg$`));
    expect([width, height, deliveredAlt]).toEqual([64, 48, FINAL_ALT]);
    // The public copy (§5.6): the worker copied the file to media-public at publish.
    const copy = await fetch(requireLoopback(src), { redirect: 'error' });
    expect(copy.status).toBe(200);
    // Without what the upload's own comment said (decision 82): the picture as it was before one was added.
    expect(Buffer.from(await copy.arrayBuffer()).equals(RUGBRAUD)).toBe(true);
    // The demo site renders the projection with the renderer's RichText.
    const site = await fetch(requireLoopback(`${DEMO_SITE_URL}/events/${slug}`), { redirect: 'manual', cache: 'no-store' });
    expect(site.status).toBe(200);
    const html = await site.text();
    expect(html).toContain(`src="${src}"`);
    expect(html).toContain(`alt="${FINAL_ALT}"`);
    expect(html).toContain('Inngangur.');
  });

  await test.step('withdraw: unpublished, and confirmed absent on the demo site', async () => {
    await unpublishFromBar(page);
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.removed, CONFIRMED);
    const gone = await fetch(requireLoopback(`${DEMO_SITE_URL}/events/${slug}`), { redirect: 'manual', cache: 'no-store' });
    expect(gone.status).toBe(404);
    expect(await usage(first.editor, second.assetId)).toEqual([{ in_draft: true, in_published: false }]);
  });

  await test.step("LABAK's news body has the image control", async () => {
    const context = await newLoopbackContext(browser, { storageState: sessionState('editor_labak') });
    const other = await context.newPage();
    await createNews(other);
    await expect(toolbarOf(other, 'field-body')).toBeVisible();
    expect(await toolbarLabels(other, 'field-body')).toEqual([...TODAY, r.image]);
    await context.close();
  });
});

// Found 2026-11-23 on LABAK's imported articles: clicking into a body whose document ends with an
// image, without typing, saved a draft with an empty paragraph after the image, so a published
// entry read „Óbirtar breytingar". The editor still shows that paragraph, so the cursor can go
// after the image; it is saved only with a real change.
test('clicking into a published body that ends with an image, without typing, saves nothing', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const token = randomBytes(3).toString('hex');
  await page.setViewportSize({ width: 1440, height: 900 });
  await ensureDemoSite(page);
  const { entryId } = await newDemoEvent(page, `Mynd í lokin ${token}`);
  const body = page.getByRole('textbox', { name: 'Description' });

  // A file from the library, then a draft whose description ends with it, written with the
  // editor's own session as an import writes it (the editor itself always leaves a paragraph after
  // a last image).
  await body.click();
  await toolbarOf(page, 'field-description').getByRole('button', { name: r.image, exact: true }).click();
  const { assetId, editor } = await uploadInPicker(page, `Lokamynd ${token}.jpg`);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  type Detail = { data: Record<string, unknown> & { title: string; startDate: string }; draft_version: number; status: string };
  const detail = () => entryDetail<Detail>(editor, entryId);
  const before = await detail();
  const description = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: `Texti á undan ${token}.` }] },
      { type: 'image', attrs: { asset: { _ref: assetId, _kind: 'asset' }, alt: 'Rúgbrauð' } },
    ],
  };
  const rpc = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/save_draft`), {
    method: 'POST',
    headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
    body: JSON.stringify({
      p_entry_id: entryId,
      p_expected_version: before.draft_version,
      p_data: { ...before.data, description },
      p_schema_version: 1,
      p_title: before.data.title,
      p_sort_at: before.data.startDate,
    }),
    redirect: 'error',
  });
  expect(rpc.status).toBe(200);

  await page.reload();
  await expect(body.locator('.rt-img img')).toBeVisible(SAVED);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  const published = await detail();
  expect(published.status).toBe('published');
  expect(published.data['description']).toEqual(description);

  await test.step('opened again and clicked into, before and after the image: nothing is saved', async () => {
    await page.reload();
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, SAVED);
    await expect(body.locator('.rt-img img')).toBeVisible(SAVED);
    // Draft saves are server-action POSTs to this page.
    const saves: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.headers()['next-action']) saves.push(req.url());
    });
    await body.getByText(`Texti á undan ${token}.`).click();
    await body.locator('.rt-img img').click();
    // The editor shows the empty paragraph after the image, as before the fix, and the cursor goes there.
    await expect(body.locator(':scope > p').last()).toHaveText('');
    await expect(body.locator(':scope > *').last()).toHaveJSProperty('tagName', 'P');
    await body.locator(':scope > p').last().click();
    // Past the autosave's debounce (1.5 s) and a save's round trip.
    await page.waitForTimeout(4_000);
    expect(saves).toEqual([]);
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live);
    expect(await detail()).toEqual(published);
  });

  await test.step('typing after the image saves, and the entry has unpublished changes', async () => {
    await page.keyboard.type('Meira.');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.changed, SAVED);
    const changed = await detail();
    expect(changed.draft_version).toBe(published.draft_version + 1);
    expect((changed.data['description'] as { content: unknown[] }).content).toEqual([
      ...description.content,
      { type: 'paragraph', content: [{ type: 'text', text: 'Meira.' }] },
    ]);
  });
});

// MD-06 (Phase V, increment 2): the caption the format already carries, set for one use of an image.
// That a site shows it under the picture is the renderer's (packages/rich-text render.test.tsx).
test('an image in a text takes a caption: shown under it, saved with this use, and taken away when emptied', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  const CAPTION = `Rúgbrauð úr ofninum ${token}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  const { entryId } = await newDemoEvent(page, `Myndatexti ${token}`);
  const body = page.getByRole('textbox', { name: 'Description' });
  const panel = page.getByTestId('field-description-image');
  const caption = page.locator('#field-description-image-caption');
  const draft = async (editor: EditorHeaders) => (await entryDetail<{ data: { description?: Doc } }>(editor, entryId)).data.description;

  await body.click();
  await body.pressSequentially('Inngangur.');
  await toolbarOf(page, 'field-description').getByRole('button', { name: r.image, exact: true }).click();
  await expect(picker(page)).toBeVisible();
  const { assetId, editor } = await uploadInPicker(page, `Myndatexti ${token}.jpg`);
  await expect(panel).toBeVisible();
  await expect(page.getByLabel(t.editor.image.caption)).toBeVisible();
  // A file just uploaded has no caption of its own, so neither has this use.
  await expect(caption).toHaveValue('');
  await expect(body.locator('.rt-cap')).toHaveCount(0);

  await test.step('set: it stands under the image, which stays selected, and is saved in the image', async () => {
    await caption.fill(CAPTION);
    await expect(body.locator('.rt-img .rt-cap')).toHaveText(CAPTION);
    await expect(body.locator('.rt-img[data-selected]')).toHaveCount(1);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await expect.poll(async () => images(await draft(editor)), SAVED).toEqual([{ type: 'image', attrs: { asset: { _ref: assetId, _kind: 'asset' }, alt: '', caption: CAPTION } }]);
  });

  /**
   * Selects the image by the pointer, with the text focused first. In WebKit a click on the image of a
   * text that did not have the focus left the image unselected in some runs and selected in others
   * (2026-12-29, not explained), and a window that changes size did not keep a selection.
   * With the text focused first it was selected every time.
   */
  const selectImage = async () => {
    const text = page.getByRole('textbox', { name: 'Description' });
    await text.getByText('Inngangur.').click();
    await expect(text).toBeFocused();
    await text.locator('.rt-img').click();
    await expect(caption).toBeVisible();
  };

  await test.step('after a reload it is there, and at 375 px the controls fit', async () => {
    await page.reload();
    const again = page.getByRole('textbox', { name: 'Description' });
    await expect(again.locator('.rt-img .rt-cap')).toHaveText(CAPTION, SAVED);
    await selectImage();
    await expect(caption).toHaveValue(CAPTION);
    await page.setViewportSize({ width: 375, height: 800 });
    await selectImage();
    await expect(caption).toHaveValue(CAPTION);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('emptied: nothing under the image, and the saved image has no caption', async () => {
    await selectImage();
    await expect(caption).toHaveValue(CAPTION);
    await caption.fill('');
    await expect(page.getByRole('textbox', { name: 'Description' }).locator('.rt-cap')).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await expect.poll(async () => images(await draft(editor)), SAVED).toEqual([{ type: 'image', attrs: { asset: { _ref: assetId, _kind: 'asset' }, alt: '' } }]);
  });
});
