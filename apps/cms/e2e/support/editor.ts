// Steps the editor specs share (Tasks 23–25), as an editor does them in the browser.
import { expect, type Locator, type Page } from '@playwright/test';
import { t } from '../../src/i18n/is';
import { untilHydrated } from './entry-bar';
import { CMS_URL, requireLoopback, SUPABASE_URL } from './local';
import { accessToken } from './session-cookies';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const NEWS_ENTRY_URL = new RegExp(`^${CMS_URL}/t/labak/news/(${UUID})$`);

// The CMS's publishable key, which its own pages carry in their scripts (it is public by design): read from
// the form's, once in a run.
let publishable: string | undefined;
async function publishableKey(page: Page, form: string): Promise<string> {
  if (publishable !== undefined) return publishable;
  await page.goto(form);
  await expect(page.locator('form.ed-form')).toBeVisible();
  const found = await page.evaluate(async () => {
    for (const { src } of document.scripts) {
      const key = src && /sb_publishable_[\w-]+/.exec(await (await fetch(src)).text())?.[0];
      if (key) return key;
    }
    for (const { name } of performance.getEntriesByType('resource')) {
      const key = new URL(name).pathname.endsWith('.js') && /sb_publishable_[\w-]+/.exec(await (await fetch(name)).text())?.[0];
      if (key) return key;
    }
    return null;
  });
  if (found === null) throw new Error('no script of the page carries the publishable key');
  return (publishable = found);
}

/**
 * Makes an empty entry with the editor's own session, as `api.create_entry` does, opens it and returns its
 * id. A new entry in the editor has none before something is written in it (new-entry.spec.ts), and most
 * specs are about what comes after.
 */
export async function createEntry(page: Page, tenant: { slug: string; id: string }, type: string): Promise<string> {
  const base = `/t/${tenant.slug}/${type}`;
  const apikey = await publishableKey(page, `${base}/_new`);
  const response = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/create_entry`), {
    method: 'POST',
    headers: { apikey, authorization: `Bearer ${await accessToken(page.context())}`, 'content-type': 'application/json', 'content-profile': 'api' },
    body: JSON.stringify({ p_tenant_id: tenant.id, p_type: type }),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`create_entry answered ${response.status}`);
  const id = (await response.json()) as string;
  await page.goto(`${base}/${id}`);
  // What is typed before React takes over is put back by it and never saved; in WebKit a spec is that fast.
  await untilHydrated(page);
  return id;
}

// The seeded tenants' ids (tests/integration/src/fixtures.ts, which app code may not import).
const LABAK = { slug: 'labak', id: '00000000-0000-4000-8000-00000000a001' };
const DEMO = { slug: 'demo', id: '00000000-0000-4000-8000-00000000a002' };

/** Makes an empty news entry of labak's and opens it. */
export const createNews = (page: Page): Promise<string> => createEntry(page, LABAK, 'news');

export const EVENT_ENTRY_URL = new RegExp(`^${CMS_URL}/t/demo/event/(${UUID})$`);

/** A single reference field, by its label: its card's button, which opens the picker. */
export const referenceButton = (within: Page | Locator, label: string): Locator => within.getByRole('group', { name: label, exact: true }).getByRole('button').first();

/** Chooses an entry by its title in a single reference field. */
export async function pickReference(page: Page, within: Page | Locator, label: string, title: string): Promise<void> {
  await referenceButton(within, label).click();
  const picker = page.getByTestId('entry-picker');
  await picker.getByRole('searchbox').fill(title);
  await picker.getByRole('option', { name: title }).click();
  await picker.getByRole('button', { name: t.editor.cards.words.choose }).click();
  await expect(picker).toHaveCount(0);
}

/** Makes an empty event of demo's and opens it. */
export const createEvent = (page: Page): Promise<string> => createEntry(page, DEMO, 'event');
