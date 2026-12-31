// @vitest-environment jsdom
// WR-17 in the form: „XX“ in the title is said under it; a publish that the server answers with a
// question asks it once, whichever control was pressed; its other choice goes to the field, opening the
// list item on the way; its confirm sends the same request again, naming the version as confirmed.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const requestPublishAction = vi.fn();
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({
  requestPublishAction: (...args: unknown[]) => requestPublishAction(...args),
  requestUnpublishAction: vi.fn(),
  requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(),
  entrySiteLinkAction: vi.fn(async () => null),
}));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'intro', kind: 'text', label: 'Inngangur', required: false, multiline: true },
  {
    key: 'programme',
    kind: 'list',
    label: 'Dagskrá',
    required: false,
    of: { key: 'programme', kind: 'group', label: 'Liður', required: true, fields: [{ key: 'heading', kind: 'text', label: 'Fyrirsögn', required: true }] },
  },
];
const DATA = { title: 'Opnar XX', intro: 'Texti', programme: [{ _key: 'a', value: { heading: 'Setning' } }, { _key: 'b', value: { heading: 'kl. XX' } }] };
const p = t.publish.placeholder;
const ASK = {
  ask: true,
  version: 3,
  copied: null,
  placeholder: {
    places: [
      { key: 'programme', name: 'Dagskrá 2: Fyrirsögn', itemKeys: ['b'], controlId: 'field-programme-b-heading', count: 1 },
      { key: 'title', name: 'Titill', itemKeys: [], controlId: 'field-title', count: 1 },
    ],
    more: 0,
  },
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  requestPublishAction.mockReset();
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

const render = () =>
  act(async () => root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={DATA} initialVersion={3} initialGaps={[]} initialStatus={null} />));
const publishButtons = () => [...container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === t.publish.publish);
const dialog = () => document.querySelector<HTMLElement>('[data-testid="ask-first"]');
const inDialog = (name: string) => [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;

describe('„XX“ and publishing, in the form (WR-17)', () => {
  it('says it under the title and under a nested text, while it is written, and under no field without one', async () => {
    await render();
    const notes = [...container.querySelectorAll('.fnote[data-notice="placeholder"]')];
    expect(notes.map((n) => n.textContent)).toEqual([p.note, p.note]);
    expect(container.querySelector('[data-field="title"] .fnote[data-notice="placeholder"]')).not.toBeNull();
    expect(container.querySelector('[data-item-key="b"] .fnote[data-notice="placeholder"]')).not.toBeNull();
    expect(container.querySelector('[data-field="intro"] .fnote[data-notice="placeholder"]')).toBeNull();
    // It asks at publishing and holds nothing back until then.
    expect(publishButtons().every((b) => !b.disabled)).toBe(true);
  });

  it('asks once, naming the fields, and the other choice opens the list item and puts the focus in the field', async () => {
    requestPublishAction.mockResolvedValue(ASK);
    await render();
    await act(async () => publishButtons()[0]!.click());
    expect(requestPublishAction).toHaveBeenCalledWith(ENTRY, 3);
    expect(document.querySelectorAll('[data-testid="ask-first"]')).toHaveLength(1);
    expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Dagskrá 2: Fyrirsögn', 'Titill']);
    const item = container.querySelector<HTMLElement>('[data-item-key="b"]')!;
    expect(item.querySelector('[data-item-body]')?.hasAttribute('hidden')).toBe(true);
    await act(async () => inDialog(p.goMany).click());
    expect(dialog()).toBeNull();
    expect(item.querySelector('[data-item-body]')?.hasAttribute('hidden')).toBe(false);
    expect(document.activeElement?.id).toBe('field-programme-b-heading');
    // Nothing more was sent.
    expect(requestPublishAction).toHaveBeenCalledTimes(1);
  });

  it('confirm publishes: the same request, naming the version asked about, and the form shows it on its way', async () => {
    requestPublishAction.mockImplementation(async (_id: string, version: number, confirmed?: number) => (confirmed === version ? { requestId: REQUEST } : ASK));
    await render();
    await act(async () => publishButtons()[0]!.click());
    await act(async () => inDialog(p.confirm).click());
    expect(requestPublishAction).toHaveBeenLastCalledWith(ENTRY, 3, 3);
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain(t.publish.publishing);
  });

  it('asking is no refusal: no strip, no error, and „Birta“ is there again', async () => {
    requestPublishAction.mockResolvedValue(ASK);
    await render();
    await act(async () => publishButtons()[0]!.click());
    expect(container.querySelector('[data-testid="publish-refusal"]')).toBeNull();
    expect(container.textContent).not.toContain(t.publish.requestFailed);
    expect(publishButtons().length).toBeGreaterThan(0);
    expect(publishButtons().every((b) => !b.disabled)).toBe(true);
  });
});
