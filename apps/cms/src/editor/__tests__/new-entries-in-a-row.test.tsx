// @vitest-environment jsdom
// WR-12: one new entry straight after another in the same tab, with the real forms and the server's actions
// alone mocked. What is written in one new form is never offered in, or saved by, another.
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), createDraftAction: vi.fn(), copyEntryAction: vi.fn(), confirmCopiedAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));
const router = { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const { NewEntryForm } = await import('../form/NewEntryForm');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '00000000-0000-4000-8000-0000000000e1';
const B = '00000000-0000-4000-8000-0000000000e2';
const NEW = '/t/acme/news/_new';
const FIELDS: ComponentProps<typeof NewEntryForm>['fields'] = [{ key: 'title', kind: 'text', label: 'Titill', required: true }];
let container: HTMLDivElement;
let root: Root;
/** What the tab remembers of its pages outlives a test, as it does a page: each test has pages of its own. */
let run = 0;
/** The page of a new entry as the server renders it (`newEntryEditor`): the address's own query is its key. */
const page = (another: string, pageId: string) =>
  act(async () => {
    window.history.replaceState(null, '', `${NEW}?n=${another}${run}`);
    root.render(
      <NewEntryForm key={`${another}${run}`} another={`${another}${run}`} pageId={`${pageId}/${run}`} type="news" tenant={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }} userId="u" schemaVersion={1} titleKey="title" trashable fields={FIELDS} initialStatus={null} />,
    );
  });
const input = () => document.getElementById('field-title') as HTMLTextAreaElement | null;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), value);
    input()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const pause = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const offered = () => container.textContent!.includes(t.editor.restoredCopy);
/** The creates sent, as [key, title]. */
const creates = () => actions.createDraftAction.mock.calls.map(([, , key, data]) => [(key as string).split('/')[0], (data as { title: string }).title]);
/** The server: an entry for each key, the first time. */
const server = (made: Record<string, string>) => {
  const there = new Set<string>();
  actions.createDraftAction.mockImplementation(async (_tenant: string, _type: string, key: string) => {
    if (there.has(key)) return { ok: false, code: 'made', entryId: made[key.split('/')[0]!] };
    there.add(key);
    return { ok: true, version: 1, entryId: made[key.split('/')[0]!] };
  });
};

beforeEach(() => {
  run += 1;
  sessionStorage.clear();
  vi.clearAllMocks();
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('one new entry straight after another', () => {
  it.each([
    ['forward, to „Ný frétt“ in the search', 'one', 'two'],
    ['back, to a new entry left untouched', 'two', 'one'],
  ])('%s, before the first is saved: each text goes into an entry of its own', async (_name, from, to) => {
    server({ p1: A, p2: B });
    if (to === 'one') await page('one', 'p0');
    await page(from, 'p1');
    await type('Fyrri');
    await pause(500);
    await page(to, 'p2');
    expect([input()?.value, offered()]).toEqual(['', false]);
    expect(creates()).toEqual([['p1', 'Fyrri']]);
    await type('Seinni');
    await pause(3000);
    expect(offered()).toBe(false);
    expect(creates()).toEqual([['p1', 'Fyrri'], ['p2', 'Seinni']]);
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe(`/t/acme/news/${B}`);
  });

  it('nor when the first could not be saved: it is offered again only at its own address', async () => {
    actions.createDraftAction.mockResolvedValue({ ok: false, code: 'error' });
    await page('one', 'p1');
    await type('Fyrri');
    await pause(500);
    await page('two', 'p2');
    await pause(3000);
    expect([input()?.value, offered()]).toEqual(['', false]);
    await page('one', 'p3');
    await pause(0);
    expect([input()?.value, offered()]).toEqual(['Fyrri', true]);
  });

  it('a second one after the page was loaded anew is another form than the first', async () => {
    const { anotherNewHref } = await import('../new-entry');
    const first = new URL(anotherNewHref('acme', 'news'), 'https://x.is').searchParams.get('n')!;
    vi.resetModules();
    const { anotherNewHref: again } = await import('../new-entry');
    const second = new URL(again('acme', 'news'), 'https://x.is').searchParams.get('n')!;
    server({ q1: A, q2: B });
    await page(first, 'q1');
    await type('Fyrri');
    await pause(3000);
    await page(second, 'q2');
    expect(input()?.value).toBe('');
    await type('Seinni');
    await pause(3000);
    expect(creates()).toEqual([['q1', 'Fyrri'], ['q2', 'Seinni']]);
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
  });
});
