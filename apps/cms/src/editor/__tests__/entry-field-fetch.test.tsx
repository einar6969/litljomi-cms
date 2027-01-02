// @vitest-environment jsdom
// TM-13 in the form: one field of an earlier version put into the open form from „Fyrri útgáfur“. It
// is an edit of that one field through the form's own change path (so it is autosaved as any edit and
// nothing else is sent), the field shows it at once, and the undo beside the field puts back what was
// there, unless the field has changed since: an older value must never be put over a newer one.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { historyPage, version } from './history-fixtures';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), compareRevisionAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');
const { DEFAULT_DEBOUNCE_MS } = await import('../autosave');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'hours', kind: 'text', label: 'Opnunartími', required: false, multiline: true },
  { key: 'intro', kind: 'text', label: 'Inngangur', required: false, multiline: true },
];
const DRAFT = { title: 'Sundlaugin', hours: 'Vetur: 8 til 20', intro: 'Velkomin' };
const SUMMER = { title: 'Sundlaugin í sumar', hours: 'Sumar: 7 til 22', intro: 'Velkomin' };
const h = t.editor.history;
const l = t.editor.list;
const HISTORY = historyPage([version('v2', '2026-12-20T10:00:00Z', { actor: USER, published: true }), version('v1', '2026-06-01T10:00:00Z', { actor: USER, first: true, fields: null })]);

let container: HTMLDivElement;
let root: Root;
/** What the comparison answers: the summer version beside the draft as the form has last saved it. */
let saved: Record<string, unknown>;
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  // A day in the year of HISTORY's dates: a time is said without its year only in the year it is read (icelandic-date.ts).
  vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00Z') });
  saved = DRAFT;
  let version_ = 3;
  actions.saveDraftAction.mockImplementation(async (_id: string, _v: number, values: Record<string, unknown>) => {
    saved = values;
    version_ += 1;
    return { ok: true, version: version_, gaps: [] };
  });
  actions.compareRevisionAction.mockImplementation(async () => ({ ok: true, draftVersion: version_, schemaVersion: 1, dropsFields: false, version: SUMMER, newest: { revisionId: 'rev-v2', published: true, data: DRAFT }, draft: saved, files: {}, entries: {} }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = () =>
  act(async () =>
    root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={DRAFT} initialVersion={3} initialGaps={[]} initialStatus={null} history={HISTORY} published publishedVersion={3} />),
  );
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const panel = () => document.querySelector<HTMLElement>('[data-testid="history-panel"]');
const value = (id: string) => container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!.value;
const undoLine = (key: string) => container.querySelector<HTMLElement>(`[data-field="${key}"] [data-testid="undo-line"]`);

/** Opens „Fyrri útgáfur“ and the summer version in it. */
async function openSummer() {
  await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
  const rows = [...panel()!.querySelectorAll<HTMLButtonElement>('.rev-open')];
  await act(async () => rows.at(-1)!.click());
  await settle();
}
const fetchButton = (key: string) => panel()!.querySelector<HTMLButtonElement>(`[data-key="${key}"] [data-testid="field-fetch"]`)!;
const closePanel = () => act(async () => panel()!.querySelector<HTMLButtonElement>(`.dlg-tools button[aria-label="${t.app.helpDialog.close}"]`)!.click());

function type(id: string, text: string) {
  const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('one field from an earlier version, in the form (TM-13)', () => {
  it('sets that field alone, shows it at once, and saves it as any edit: no restore is sent', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    expect(value('field-hours')).toBe('Sumar: 7 til 22');
    // The other fields are as they were, the title included, though it differs in that version too.
    expect(value('field-title')).toBe('Sundlaugin');
    expect(value('field-intro')).toBe('Velkomin');
    await act(async () => void (await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS + 10)));
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
    expect(actions.saveDraftAction.mock.calls[0]![2]).toEqual({ ...DRAFT, hours: 'Sumar: 7 til 22' });
    expect(actions.restoreRevisionAction).not.toHaveBeenCalled();
  });

  it('offers the undo beside the field, which puts back exactly what was there and takes the focus to it', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    await closePanel();
    expect(undoLine('hours')?.textContent).toContain(h.fetchedLine.replace('{when}', '1. jún. kl. 10:00'));
    expect(undoLine('title')).toBeNull();
    await act(async () => undoLine('hours')!.querySelector('button')!.click());
    expect(value('field-hours')).toBe('Vetur: 8 til 20');
    expect(undoLine('hours')).toBeNull();
    expect(document.activeElement?.id).toBe('field-hours');
    // The undo is an edit too: what is saved is the draft as it was.
    await act(async () => void (await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS + 10)));
    expect(actions.saveDraftAction.mock.lastCall![2]).toEqual(DRAFT);
  });

  it('each fetched field has its own undo', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    await settle();
    await act(async () => fetchButton('title').click());
    await closePanel();
    expect(value('field-title')).toBe('Sundlaugin í sumar');
    await act(async () => undoLine('title')!.querySelector('button')!.click());
    expect(value('field-title')).toBe('Sundlaugin');
    // The other stands, and holds what was fetched.
    expect(undoLine('hours')).not.toBeNull();
    expect(value('field-hours')).toBe('Sumar: 7 til 22');
  });

  it('never puts the older value over a newer one: typed in since, and the undo is gone for good', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    await closePanel();
    const stale = undoLine('hours')!.querySelector('button')!;
    await act(async () => type('field-hours', 'Sumar: 7 til 22, lokað á sunnudögum'));
    expect(undoLine('hours')).toBeNull();
    await act(async () => stale.click());
    expect(value('field-hours')).toBe('Sumar: 7 til 22, lokað á sunnudögum');
    // Typed back to what was fetched: it does not return.
    await act(async () => type('field-hours', 'Sumar: 7 til 22'));
    expect(undoLine('hours')).toBeNull();
  });

  it('is gone when the form takes the newer version after a conflict', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    await closePanel();
    expect(undoLine('hours')).not.toBeNull();
    // Someone else saved meanwhile; theirs happens to hold the same opening hours.
    actions.saveDraftAction.mockResolvedValue({ ok: false, code: 'version_conflict' });
    actions.loadDraftAction.mockResolvedValue({ ok: true, version: 9, data: { ...DRAFT, hours: 'Sumar: 7 til 22', intro: 'Þeirra' } });
    await act(async () => type('field-intro', 'Mitt'));
    // Another field was typed in: the fetched one still has its undo.
    expect(undoLine('hours')).not.toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS + 10)));
    const theirs = [...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.resolve.reloadTheirs)!;
    await act(async () => theirs.click());
    expect(value('field-intro')).toBe('Þeirra');
    expect(undoLine('hours')).toBeNull();
  });

  it('says in the panel that it is fetched, where the button was', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    expect(fetchButton('hours').textContent).toBe(h.fetched);
    expect(fetchButton('hours').getAttribute('aria-disabled')).toBe('true');
    expect(panel()!.querySelector('[data-testid="field-fetched"]')?.textContent).toBe(`${h.fetched}: Opnunartími`);
  });

  it('says „Afturkalla“ in the list\'s own word: one undo line everywhere', async () => {
    await render();
    await openSummer();
    await act(async () => fetchButton('hours').click());
    await closePanel();
    expect(undoLine('hours')!.querySelector('button')!.textContent).toBe(l.undo);
  });
});
