// WR-12: an entry is made when something is written in it, not when „Ný frétt“ is chosen, as editor_labak.
// The address becomes the entry's own under the open form (`window.history.replaceState`), so what is held
// here is also what Next.js does with that: the focus, Back and Forward, and one new entry after another.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { NEWS_ENTRY_URL } from './support/editor';
import { apiRows, editorHeadersOf, entryDetail, type EditorHeaders } from './support/editor-api';
import { untilHydrated } from './support/entry-bar';
import { CMS_URL, SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const SAVED = { timeout: 10_000 };
const LIST = '/t/labak/news';
/** The address of a new entry's form: each has a query of its own. */
const NEW = new RegExp(`^${CMS_URL}${LIST}/_new\\?n=[0-9a-f]{24}$`);
const named = (what: string) => `${what} ${randomBytes(4).toString('hex')}`;
const title = (page: Page) => page.getByLabel('Titill');
const status = (page: Page) => page.getByRole('status');
const birta = (page: Page) => page.getByRole('button', { name: t.publish.publish, exact: true });
const idOf = (page: Page) => NEWS_ENTRY_URL.exec(page.url())![1]!;

/** Chooses „Ný frétt“ in the list. */
async function openNew(page: Page): Promise<void> {
  await page.goto(LIST);
  await chooseNew(page);
}
/** The same in the list as it is on the screen, with no page load. */
async function chooseNew(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Ný frétt' }).click();
  await page.waitForURL(NEW);
  await expect(title(page)).toHaveValue('');
}

/** The editor's own session at the API, from a request the entry's page makes. */
const session = (page: Page): Promise<EditorHeaders> => page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/`)).then(editorHeadersOf);
const allNews = (editor: EditorHeaders) => apiRows<{ id: string; title: string | null }>(editor, 'entry_list?select=id,title&type=eq.news');
const withTitle = async (editor: EditorHeaders, name: string) => (await allNews(editor)).filter((row) => row.title === name).map((row) => row.id);

test('untouched, a new entry is nothing: nothing is said to be saved, nothing can be done to it, and leaving leaves nothing', async ({ page }) => {
  const api = session(page);
  // Any entry's page, for the session the counts below are read with.
  await openNew(page);
  await title(page).fill(named('Til samanburðar'));
  const editor = await api;
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  const before = (await allNews(editor)).length;

  const sent: string[] = [];
  page.on('request', (r) => {
    // The list notes the editor's own visit (decision 117), in a message with nothing else in it. One that named an entry would count.
    const visit = r.url() === `${CMS_URL}/t/labak/here` && Object.keys(r.postDataJSON() as object).join() === 'user';
    if (r.method() === 'POST' && !visit) sent.push(r.url());
  });
  await openNew(page);
  await untilHydrated(page);
  await expect(page.getByTestId('not-made')).toHaveText(t.entries.notMade);
  await expect(page).toHaveTitle('Ný frétt | Vefstjórn');
  await expect(status(page)).toHaveText('');
  await expect(status(page)).not.toHaveAttribute('data-word');
  await expect(birta(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: t.preview.openLabel })).toBeDisabled();
  await expect(page.getByRole('button', { name: t.entries.bar.history })).toBeDisabled();
  await expect(page.getByTestId('entry-uses')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(status(page)).toHaveText('');
  // ⌘K knows of no open entry here.
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByTestId('search-palette').getByRole('combobox').fill('henda');
  await expect(page.getByTestId('search-palette').getByRole('status')).toContainText(t.search.openFirst.replace('{action}', t.trash.entry.menu.replace('…', '')));
  await page.keyboard.press('Escape');
  // Typed and taken away again before the save: still nothing.
  await title(page).fill('Hætt við');
  await expect(birta(page)).toBeEnabled();
  await title(page).fill('');
  await expect(birta(page)).toBeDisabled();
  await page.waitForTimeout(2000);
  page.on('dialog', () => {
    throw new Error('leaving asked something');
  });
  await page.getByRole('link', { name: t.entries.back }).click();
  await page.waitForURL(`${CMS_URL}${LIST}`);
  expect(sent).toEqual([]);
  expect((await allNews(editor)).length).toBe(before);
});

test('the first letter makes it: the address becomes its own, and the text, the focus and the caret stay', async ({ page }) => {
  const name = named('Fyrsta');
  await openNew(page);
  const api = session(page);
  await title(page).click();
  await page.keyboard.type(name);
  await page.keyboard.press('ArrowLeft');
  await page.waitForURL(NEWS_ENTRY_URL);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('X');
  await expect(title(page)).toHaveValue(`${name.slice(0, -1)}X${name.slice(-1)}`);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  await expect(page).toHaveTitle(/^Fyrsta .* \| Vefstjórn$/);
  // From here on it is any entry: its history, and „Meira“'s actions.
  await expect(page.getByRole('button', { name: t.entries.bar.history })).toBeEnabled();
  await page.getByRole('button', { name: t.entries.bar.more }).click();
  await expect(page.getByRole('menuitem', { name: t.trash.entry.menu })).toBeVisible();
  await page.keyboard.press('Escape');
  const id = idOf(page);
  const draft = await entryDetail<{ draft_version: number; status: string; data: { title: string } }>(await api, id);
  expect(draft).toMatchObject({ draft_version: 2, status: 'draft', data: { title: `${name.slice(0, -1)}X${name.slice(-1)}` } });
  await page.reload();
  await expect(title(page)).toHaveValue(draft.data.title);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.restoredCopy })).toHaveCount(0);
});

test('Back and Forward lead to the entry that was made, never to an empty form, and it can be edited on', async ({ page }) => {
  const name = named('Fram og til baka');
  await openNew(page);
  await title(page).fill(name);
  await page.waitForURL(NEWS_ENTRY_URL);
  const url = page.url();
  await page.getByRole('link', { name: t.entries.back }).click();
  await page.waitForURL(/\/t\/labak\/news(#.*)?$/);
  await expect(page.getByRole('link', { name })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(title(page)).toHaveValue(name);
  await title(page).fill(`${name}, breytt`);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  await page.goForward();
  await expect(page.getByRole('link', { name: `${name}, breytt` })).toBeVisible();
  await page.goBack();
  await expect(title(page)).toHaveValue(`${name}, breytt`);
});

test('one new entry after another, from the search over the first: two entries, each with its own text', async ({ page }) => {
  const [one, two] = [named('Fyrri'), named('Seinni')];
  await openNew(page);
  const api = session(page);
  await title(page).fill(one);
  await page.waitForURL(NEWS_ENTRY_URL);
  const first = idOf(page);
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByTestId('search-palette');
  await palette.getByRole('combobox').fill('Ný frétt');
  await palette.getByRole('option', { name: 'Ný frétt', exact: true }).click();
  await page.waitForURL((url) => url.pathname.endsWith('/_new'));
  await expect(palette).toHaveCount(0);
  await expect(title(page)).toHaveValue('');
  await expect(page.getByTestId('not-made')).toBeVisible();
  await title(page).fill(two);
  await page.waitForURL(NEWS_ENTRY_URL);
  const second = idOf(page);
  expect(second).not.toBe(first);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  const editor = await api;
  expect(await withTitle(editor, one)).toEqual([first]);
  expect(await withTitle(editor, two)).toEqual([second]);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${first}$`));
  await expect(title(page)).toHaveValue(one);
});

/** Chooses „Ný frétt“ in the search, over whatever page is open. */
async function searchNew(page: Page): Promise<void> {
  const from = page.url();
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByTestId('search-palette');
  await palette.getByRole('combobox').fill('Ný frétt');
  await palette.getByRole('option', { name: 'Ný frétt', exact: true }).click();
  await page.waitForURL((url) => NEW.test(url.href) && url.href !== from);
  await expect(palette).toHaveCount(0);
}

test('one after another from the search, without waiting for the first to be saved: nothing of the first is in the second, and there are two', async ({ page }) => {
  const [one, two] = [named('Fyrri strax'), named('Seinni strax')];
  await openNew(page);
  await untilHydrated(page);
  const api = session(page);
  await title(page).fill(one);
  await searchNew(page);
  await expect(title(page)).toHaveValue('');
  await expect(page.getByRole('alert').filter({ hasText: t.editor.restoredCopy })).toHaveCount(0);
  await title(page).fill(two);
  await page.waitForURL(NEWS_ENTRY_URL);
  const second = idOf(page);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  const editor = await api;
  expect(await withTitle(editor, two)).toEqual([second]);
  const [first, ...more] = await withTitle(editor, one);
  expect(more).toEqual([]);
  expect(first).toBeDefined();
  expect(first).not.toBe(second);
});

test('a new entry chosen in the search, the page loaded again, and another chosen: two entries', async ({ page }) => {
  const [one, two] = [named('Eftir endurhleðslu'), named('Þar á eftir')];
  await openNew(page);
  await untilHydrated(page);
  const api = session(page);
  await searchNew(page);
  await page.reload();
  await untilHydrated(page);
  await title(page).fill(one);
  await page.waitForURL(NEWS_ENTRY_URL);
  const first = idOf(page);
  await searchNew(page);
  await expect(title(page)).toHaveValue('');
  await title(page).fill(two);
  await page.waitForURL(NEWS_ENTRY_URL);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  const editor = await api;
  expect(await withTitle(editor, one)).toEqual([first]);
  expect(await withTitle(editor, two)).toEqual([idOf(page)]);
});

test('two in a row by the list, with no page load between: two entries, each with its own text', async ({ page }) => {
  const [one, two] = [named('Fyrst úr lista'), named('Næst úr lista')];
  await openNew(page);
  const api = session(page);
  for (const name of [one, two]) {
    await title(page).fill(name);
    await page.waitForURL(NEWS_ENTRY_URL);
    await expect(status(page)).toHaveText(t.editor.saved, SAVED);
    await page.getByRole('link', { name: t.entries.back }).click();
    await page.waitForURL(/\/t\/labak\/news(#.*)?$/);
    await expect(page.getByRole('link', { name })).toBeVisible();
    if (name === one) await chooseNew(page);
  }
  const editor = await api;
  const made = [await withTitle(editor, one), await withTitle(editor, two)];
  expect(made.map((ids) => ids.length)).toEqual([1, 1]);
  expect(made[0]![0]).not.toBe(made[1]![0]);
});

test('left before the save: it is made then, and the list it was left for has it', async ({ page }) => {
  const name = named('Skilin eftir');
  await openNew(page);
  await title(page).fill(name);
  await page.getByRole('link', { name: t.entries.back }).click();
  await page.waitForURL(`${CMS_URL}${LIST}`);
  await expect(page.getByRole('link', { name })).toHaveCount(1, SAVED);
  // The page it was written in is still in the history, at the address of a new entry: it leads to the entry.
  await page.goBack();
  await page.waitForURL(NEWS_ENTRY_URL);
  await expect(title(page)).toHaveValue(name);
});

test('a link followed just as the entry is made is not lost', async ({ page }) => {
  const name = named('Á leiðinni');
  await openNew(page);
  await untilHydrated(page);
  // The create is answered while the list is on its way.
  await page.route(NEW, async (route) => {
    if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fallback();
  });
  await page.route((url) => url.pathname === '/t/labak/assets' && url.searchParams.has('_rsc'), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fallback();
  });
  await title(page).fill(name);
  await expect(status(page)).toHaveText(t.editor.saving, SAVED);
  await page.locator('a[href="/t/labak/assets"]').first().click();
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  await page.waitForURL(`${CMS_URL}/t/labak/assets`);
  await expect(page.getByTestId('library-grid').or(page.getByRole('heading', { level: 1 })).first()).toBeVisible();
  await page.goBack();
  await page.waitForURL(NEWS_ENTRY_URL);
  await expect(title(page)).toHaveValue(name);
});

test('„Birta“ at once: made, saved and asked to be published in one press', async ({ page }) => {
  const name = named('Beint');
  await openNew(page);
  const api = session(page);
  await title(page).fill(name);
  await birta(page).click();
  await page.waitForURL(NEWS_ENTRY_URL);
  const id = idOf(page);
  const editor = await api;
  await expect.poll(async () => (await apiRows<{ entry_id: string }>(editor, `publication_status?select=entry_id&entry_id=eq.${id}`)).length, SAVED).toBe(1);
  expect(await withTitle(editor, name)).toEqual([id]);
});

test('a create that fails says so and keeps what was written; tried again, there is one entry', async ({ page }) => {
  const name = named('Mistókst');
  await openNew(page);
  const api = session(page);
  // It reaches the server and is done, and the answer is lost on the way back.
  await page.route(NEW, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await title(page).fill(name);
  await expect(page.getByRole('alert').filter({ hasText: t.editor.error })).toBeVisible(SAVED);
  expect(page.url()).toMatch(NEW);
  await expect(title(page)).toHaveValue(name);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  // The page read again has what was written, and offers it.
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: t.editor.restoredCopy })).toBeVisible(SAVED);
  await expect(title(page)).toHaveValue(name);
  await page.getByRole('button', { name: t.editor.restoredCopySave }).click();
  await page.waitForURL(NEWS_ENTRY_URL);
  await expect(status(page)).toHaveText(t.editor.saved, SAVED);
  expect(await withTitle(await api, name)).toEqual([idOf(page)]);
});

test('the tab closed in the middle of the first word: the entry is there', async ({ page, context }) => {
  const name = named('Lokað');
  await openNew(page);
  const sent = context.waitForEvent('request', (request) => request.url().endsWith('/t/labak/save-draft'));
  await title(page).fill(name);
  page.on('dialog', (dialog) => void dialog.accept());
  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;
  expect((await sent).postDataJSON()).toMatchObject({ create: { type: 'news' }, set: { title: name } });
  const next = await context.newPage();
  await expect(async () => {
    await next.goto(LIST);
    await expect(next.getByRole('link', { name })).toHaveCount(1, { timeout: 1000 });
  }).toPass(SAVED);
});

test('no new entry of a single page, of a type that is not there, or in a tenant not the editor\u2019s', async ({ page }) => {
  for (const path of ['/t/labak/board/_new', '/t/labak/engin-tegund/_new', '/t/demo/event/_new']) expect((await page.request.get(path)).status(), path).toBe(404);
});
