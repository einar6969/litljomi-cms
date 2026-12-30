// The media tools (MD-01, MD-02; decision 116), as editor_demo against the local CMS, stack and demo site: the
// alt-text session from the library to entries confirmed on the site, and one file in another's place, from an
// upload whose name is taken and from the file's own panel. Every name carries a per-run token.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, demoPointer, getJson } from './support/demo-release';
import { DEMO_DELIVERY_BASE_URL } from './support/demo-site';
import { apiRows, editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { requireLoopback, SUPABASE_URL } from './support/local';
import { rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 15_000 };
/** The worker's build, notification and live check (§7.4). */
const CONFIRMED = { timeout: 150_000 };
const s = t.library.alts;
const r = t.library.replace;
type Gallery = { program: { gallery: { value: { _ref: string; alt: string; decorative?: boolean } }[] } };

const jpeg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: rugbraud() });

/** Uploads the file in the library; its id, and the session's headers. */
async function upload(page: Page, name: string): Promise<{ id: string; editor: EditorHeaders }> {
  await page.goto('/t/demo/assets');
  const request = page.waitForRequest((q) => q.method() === 'POST' && q.url().startsWith(`${SUPABASE_URL}/storage/`));
  await page.locator('input[type=file]').first().setInputFiles([jpeg(name)]);
  const editor = await editorHeadersOf(await request);
  let id = '';
  await expect(async () => {
    const [row] = await apiRows<{ id: string }>(editor, `asset_list?select=id&name=eq.${encodeURIComponent(name)}`);
    expect(row).toBeDefined();
    id = row!.id;
  }).toPass(SAVED);
  await expect(page.locator(`a[data-file-id="${id}"]`)).toBeVisible(SAVED);
  return { id, editor };
}

/** An event with the image in its gallery, saved with the editor's own session. */
async function eventWith(editor: EditorHeaders, title: string, asset: string, alt = ''): Promise<string> {
  const rpc = async (name: string, body: object) => {
    const response = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/${name}`), {
      method: 'POST',
      headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${name} answered ${response.status}`);
    return (await response.json()) as unknown;
  };
  const [tenant] = await apiRows<{ id: string }>(editor, 'my_tenants?select=id&slug=eq.demo');
  const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'event', p_slug: `verkfaeri-${randomBytes(4).toString('hex')}`, p_schema_version: 1 })) as string;
  const data = { title, startDate: '2027-05-10', program: { gallery: [{ _key: 'k0', value: { _ref: asset, _kind: 'asset', alt } }] } };
  await rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: data, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });
  return id;
}
const imageOf = async (editor: EditorHeaders, entryId: string) => (await entryDetail<{ data: Gallery }>(editor, entryId)).data.program.gallery[0]!.value;

/** What the site is given for the entry's image now. */
async function deliveredAlt(entryId: string): Promise<string | undefined> {
  const pointer = await demoPointer();
  const bundle = await getJson<{ entries: Record<string, { id: string; data: Gallery }[]> }>(`${DEMO_DELIVERY_BASE_URL}/demo/${pointer!.bundle}`);
  return bundle!.entries.event!.find((e) => e.id === entryId)?.data.program.gallery[0]?.value.alt;
}

test('alt texts are written one image at a time, reach only the drafts, and are confirmed on the site once published together', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const token = randomBytes(3).toString('hex');
  const { id: asset, editor } = await upload(page, `Ofn ${token}.jpg`);
  const titles = [`Fyrri ${token}`, `Seinni ${token}`];
  const ids: string[] = [];
  for (const title of titles) ids.push(await eventWith(editor, title, asset));
  for (const id of ids) {
    await page.goto(`/t/demo/event/${id}`);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  }

  await page.goto('/t/demo/assets');
  await page.getByTestId('library-alts').getByRole('link', { name: s.write }).click();
  const card = page.getByTestId('alt-card');
  const question = page.getByLabel(s.question);
  // What was changed last on the site comes first. The keyboard is enough: the text has the focus, and Enter saves it.
  await expect(card).toContainText(titles[1]!);
  await expect(question).toBeFocused();
  await expect(card).toContainText(s.readsNothing);
  await page.keyboard.type(`Steinofninn í bakaríinu ${token}`);
  await expect(card).toContainText(s.reads.replace('{alt}', `Steinofninn í bakaríinu ${token}`));
  await page.keyboard.press('Enter');
  // The file had no alt text of its own, so the first one is the next one's start.
  await expect(card).toContainText(titles[0]!, SAVED);
  await expect(question).toHaveValue(`Steinofninn í bakaríinu ${token}`);
  await expect(card).toContainText(s.fromLibrary);
  await question.fill(`Ofninn kaldur ${token}`);
  await page.keyboard.press('Enter');

  const heading = page.getByRole('heading', { level: 1 });
  const stop = page.getByRole('button', { name: s.stop });
  // On a used database others wait after these.
  await expect(page.getByText(titles[0]!).and(card.locator('a'))).toHaveCount(0, SAVED);
  if (await stop.isVisible()) await stop.click();
  await expect(heading).toHaveText('2 myndir yfirfarnar');
  await expect(heading).toBeFocused();

  // Saved in the drafts, and nowhere on the site.
  expect(await imageOf(editor, ids[1]!)).toMatchObject({ _ref: asset, alt: `Steinofninn í bakaríinu ${token}` });
  expect(await imageOf(editor, ids[0]!)).toMatchObject({ _ref: asset, alt: `Ofninn kaldur ${token}` });
  expect(await Promise.all(ids.map(deliveredAlt))).toEqual(['', '']);

  const ready = page.getByTestId('several-ready');
  await expect(ready.getByRole('listitem')).toHaveCount(2);
  await ready.getByRole('button', { name: 'Birta 2 færslur' }).click();
  const results = page.getByTestId('several-results');
  await expect(results.getByRole('heading')).toBeFocused();
  await expect(results.getByRole('heading')).toHaveText('2 færslur eru á vefnum', CONFIRMED);
  expect(await deliveredAlt(ids[1]!)).toBe(`Steinofninn í bakaríinu ${token}`);
  expect(await deliveredAlt(ids[0]!)).toBe(`Ofninn kaldur ${token}`);
});

test('a decoration is marked as one, reads as answered in the entry, and is asked about no more', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  const { id: asset, editor } = await upload(page, `Rönd ${token}.jpg`);
  const id = await eventWith(editor, `Skraut ${token}`, asset);
  await page.goto('/t/demo/assets/alt');
  const card = page.getByTestId('alt-card');
  // The focus comes with the page's own code: a click before it does nothing.
  await expect(page.getByLabel(s.question)).toBeFocused();
  // What is on the site comes first, so on a used database this one may stand further back, also in a later
  // round. „3 af 10“ tells one image from the next: an entry's own images all read the same.
  const place = page.locator('.alts-top [aria-live]');
  for (let i = 0; i < 100 && !(await card.allTextContents()).join().includes(`Skraut ${token}`); i += 1) {
    const at = await place.allTextContents();
    await page.getByRole('button', { name: at.length > 0 ? s.skip : new RegExp(`^(?:${s.next}|${s.nextFew})$`) }).click();
    await expect.poll(() => place.allTextContents()).not.toEqual(at);
  }
  await expect(card).toContainText(`Skraut ${token}`);
  await page.getByRole('button', { name: s.decorative }).click();
  await expect(async () => expect(await imageOf(editor, id)).toMatchObject({ alt: '', decorative: true })).toPass(SAVED);
  const uses = await apiRows<{ alt_state: string }>(editor, `image_use_list?select=alt_state&entry_id=eq.${id}`);
  expect(uses).toEqual([{ alt_state: 'decorative' }]);
  await page.goto(`/t/demo/event/${id}`);
  const image = page.getByRole('button', { name: new RegExp(`: ${s.decorative}$`) });
  // Again until the page's own code is there: a click before it does nothing.
  await expect(async () => {
    await image.click();
    await expect(page.getByTestId('image-panel')).toContainText(t.editor.alt.decorativeHelp, { timeout: 1000 });
  }).toPass(SAVED);
});

test("a new file takes an older one's place in the drafts that use it, asked at its upload and from its panel", async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  const name = `Verðskrá ${token}.jpg`;
  const { id: old, editor } = await upload(page, name);
  const title = `Matseðill ${token}`;
  const id = await eventWith(editor, title, old, 'Verðskráin á vegg');

  await page.goto('/t/demo/assets');
  await page.locator('input[type=file]').first().setInputFiles([jpeg(name)]);
  const row = page.getByTestId('upload-queue').getByRole('listitem').filter({ hasText: name });
  await expect(row).toContainText(t.upload.sameName);
  // Nothing is uploaded until the editor has answered.
  expect(await apiRows(editor, `asset_list?select=id&name=eq.${encodeURIComponent(name)}`)).toHaveLength(1);
  await row.getByRole('button', { name: `${t.upload.replace}: ${name}` }).click();
  const dialog = page.getByRole('dialog', { name: r.title });
  await expect(dialog).toContainText(title, SAVED);
  await expect(dialog).toContainText('Skipt verður um hana í 1 færslu');
  expect((await imageOf(editor, id))._ref).toBe(old);
  await dialog.getByRole('button', { name: r.confirm, exact: true }).click();
  await expect(dialog.getByTestId('replace-result')).toHaveText('Skipt var um skrá í 1 færslu', SAVED);
  await expect(dialog.getByTestId('several-unpublished')).toContainText(title);
  // The dialog is outside the editor's frame, where a card keeps its border: it would sit tight on the text.
  await expect(dialog.getByTestId('several-unpublished')).toHaveCSS('border-top-width', '0px');
  const now = await imageOf(editor, id);
  expect(now._ref).not.toBe(old);
  expect(now.alt).toBe('Verðskráin á vegg');
  await dialog.getByRole('button', { name: r.close, exact: true }).last().click();
  await expect(dialog).toHaveCount(0);

  // The older file is still in the library, unused, so there is nothing to change it in. By the cards, not by
  // `goto`: the library is loading again, which in WebKit is a navigation that would interrupt it (stage6.spec.ts).
  const panel = page.getByTestId('asset-panel');
  await page.locator(`a[data-file-id="${old}"]`).click();
  await expect(panel).toContainText(t.library.usage.none, SAVED);
  await expect(panel.getByRole('button', { name: r.title })).toHaveCount(0);

  // From the new one's panel, back to the older: chosen in the library, which leaves out the file itself.
  await page.locator(`a[data-file-id="${now._ref}"]`).click();
  await panel.getByRole('button', { name: r.title }).click(SAVED);
  const picker = page.getByTestId('library-picker');
  await picker.getByRole('searchbox').fill(token);
  await picker.getByRole('searchbox').press('Enter');
  await expect(picker.getByRole('option')).toHaveCount(1, SAVED);
  await picker.getByRole('option').click();
  await picker.getByRole('button', { name: t.picker.confirmOne, exact: true }).click();
  await expect(dialog).toContainText(title, SAVED);
  await dialog.getByRole('button', { name: r.cancel }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: r.title })).toBeFocused();
  expect((await imageOf(editor, id))._ref).toBe(now._ref);
});
