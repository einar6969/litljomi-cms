// @vitest-environment jsdom
// WR-10 in the form: „Afrita færslu“, and a copy's own page: what is left to look over, over the form and under
// each field, and when each is settled. Never before the server has answered, and never for a value that has
// changed under it.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), createDraftAction: vi.fn(), copyEntryAction: vi.fn(), confirmCopiedAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');
const { findActions, runEntryAction, useOpenEntry } = await import('../entry-actions');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'price', kind: 'number', label: 'Verð', required: false },
  { key: 'programme', kind: 'list', label: 'Dagskrá', required: false, of: { key: 'programme', kind: 'group', label: 'Liður', required: true, fields: [{ key: 'seats', kind: 'number', label: 'Sæti', required: false }] } },
];
const DATA = { title: 'Tónleikar', price: 4900, programme: [{ _key: 'a', value: { seats: 30 } }] };
const CHECKS = [
  { place: 'title', steps: ['title'] },
  { place: 'price', steps: ['price'] },
  { place: 'programme/#a/value/seats', steps: ['programme', { item: 'a' }, 'value', 'seats'] },
];
const c = t.editor.copied;

let container: HTMLDivElement;
let root: Root;
let openPage: ReturnType<typeof vi.fn<(href: string) => void>>;
let open: ReturnType<typeof useOpenEntry> = null;
function Search() {
  open = useOpenEntry();
  return null;
}
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  vi.useFakeTimers();
  openPage = vi.fn();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});
const render = (over: Partial<Parameters<typeof EntryForm>[0]> = {}) =>
  act(async () =>
    root.render(
      <>
        <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={DATA} initialVersion={3} initialGaps={[]} initialStatus={null} trashable copyChecks={CHECKS} openPage={openPage} {...over} />
        <Search />
      </>,
    ),
  );
const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);
const listed = () => [...container.querySelectorAll('[data-testid="copied"] a')].map((a) => a.textContent);
const notes = () => container.querySelectorAll('[data-testid="copied-note"]').length;
const confirm = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('[data-testid="copied-note"] button')].find((b) => b.getAttribute('aria-label') === `${c.confirm}: ${name}`);
const type = (id: string, value: string) =>
  act(async () => {
    const input = document.getElementById(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('a copied entry', () => {
  it('names over the form what is left, and asks under each field, at any depth; any other entry says nothing', async () => {
    await render();
    expect(q('[data-testid="copied"] h2')!.textContent).toBe(c.title.replace('{n}', '3'));
    expect(listed()).toEqual(['Titill', 'Verð', 'Dagskrá 1: Sæti']);
    expect(notes()).toBe(3);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ copyChecks: undefined });
    expect([q('[data-testid="copied"]'), notes()]).toEqual([null, 0]);
  });

  it('a changed value settles its place with nothing sent, and the old value put back opens it again', async () => {
    await render();
    await type('field-price', '5500');
    expect(listed()).toEqual(['Titill', 'Dagskrá 1: Sæti']);
    expect(confirm('Verð')).toBeUndefined();
    await type('field-price', '4900');
    expect(listed()).toEqual(['Titill', 'Verð', 'Dagskrá 1: Sæti']);
    expect(actions.confirmCopiedAction).not.toHaveBeenCalled();
  });

  it('„Á enn við“ counts once the server has answered, and the focus goes on from there', async () => {
    let answer!: (r: { ok: boolean }) => void;
    actions.confirmCopiedAction.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await render();
    const button = confirm('Verð')!;
    button.focus();
    await act(async () => button.click());
    await act(async () => button.click());
    expect(actions.confirmCopiedAction).toHaveBeenCalledExactlyOnceWith(ENTRY, ['price']);
    expect(listed()).toHaveLength(3);
    await act(async () => answer({ ok: true }));
    expect(listed()).toEqual(['Titill', 'Dagskrá 1: Sæti']);
    expect(document.activeElement?.textContent).toBe(c.confirmed.replace('{field}', 'Verð'));
    // Confirmed is confirmed, whatever is typed after.
    await type('field-price', '1');
    await type('field-price', '4900');
    expect(listed()).toEqual(['Titill', 'Dagskrá 1: Sæti']);
  });

  it.each([['an answer that it was not done', async () => ({ ok: false })], ['no answer', () => Promise.reject(new Error('network'))]])('after %s it is still open, and says so', async (_name, answer) => {
    actions.confirmCopiedAction.mockImplementation(answer);
    await render();
    await act(async () => confirm('Verð')!.click());
    expect(listed()).toHaveLength(3);
    expect(q('[data-field="price"] .copied-note [role="alert"]')!.textContent).toBe(c.failed);
  });
});

describe('„Afrita færslu“', () => {
  const copy = () => act(async () => runEntryAction('copyEntry'));

  it('is found in ⌘K after „Afrita slóð“, by its other words too, and not for a single page or a new entry', async () => {
    await render();
    expect(findActions('tvöfalda', open).found.map((a) => a.label)).toEqual([t.entries.copy]);
    const both = { ...open!, copyLink: { available: true, run: () => undefined } };
    expect(findActions('afrita', both).found.map((a) => a.label)).toEqual([t.entries.copyLink, t.entries.copy]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ trashable: false });
    expect(findActions('afrita færslu', open).found).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ entryId: null, fresh: { pageId: 'p', type: 'news', slot: 's', href: '/t/acme/news/_new', madeAway: () => undefined }, initialData: {}, initialVersion: 1, copyChecks: undefined });
    expect(open).toBeNull();
  });

  it('saves what waits, copies that, and opens the copy', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 4 });
    actions.copyEntryAction.mockResolvedValue({ ok: true, href: '/t/acme/news/e2' });
    await render();
    await type('field-price', '5500');
    await copy();
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
    expect(actions.copyEntryAction).toHaveBeenCalledExactlyOnceWith(ENTRY, expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(actions.saveDraftAction.mock.invocationCallOrder[0]).toBeLessThan(actions.copyEntryAction.mock.invocationCallOrder[0]!);
    expect(openPage).toHaveBeenCalledExactlyOnceWith('/t/acme/news/e2');
  });

  it('leaves the editor where they are when they have gone elsewhere before it is made', async () => {
    let answer!: (r: { ok: boolean; href: string }) => void;
    actions.copyEntryAction.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await render();
    await copy();
    expect(actions.copyEntryAction).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<p>Önnur síða</p>));
    await act(async () => answer({ ok: true, href: '/t/acme/news/e2' }));
    expect(openPage).not.toHaveBeenCalled();
  });

  it('copies nothing when what waits could not be saved', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: false, code: 'error' });
    await render();
    await type('field-price', '5500');
    await copy();
    expect(actions.copyEntryAction).not.toHaveBeenCalled();
    expect(container.textContent).toContain(t.editor.error);
    expect(container.textContent).not.toContain(t.entries.copying);
  });

  it('says that it failed; tried again it carries the same key, and another once the draft has changed', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 4 });
    actions.copyEntryAction.mockRejectedValue(new Error('network'));
    await render();
    await copy();
    expect(q('.bar-notes [role="alert"]')!.textContent).toBe(t.entries.copyFailed);
    await copy();
    await type('field-price', '5500');
    await copy();
    const [one, two, three] = actions.copyEntryAction.mock.calls.map(([, key]) => key as string);
    expect(two).toBe(one);
    expect(three).not.toBe(one);
    expect(openPage).not.toHaveBeenCalled();
  });
});
