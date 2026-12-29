// @vitest-environment jsdom
// Phase C: a list of groups shows each item closed to its summary, opened one by one or all at
// once; a new item opens, and so does one a refusal's link names. Local state only.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
const loadReferenceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions }));

const { ListField, itemSummary } = await import('../form/fields/ListField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { OPEN_ITEM_EVENT } = await import('../form/refused-items');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OF: FieldDescriptor = {
  key: 'parts',
  kind: 'group',
  label: 'Verkþáttur',
  required: true,
  fields: [
    { key: 'name', kind: 'text', label: 'Heiti', required: false },
    { key: 'year', kind: 'text', label: 'Ár', required: false },
  ],
};
const VALUE = [
  { _key: 'a', value: { name: 'Frumhönnun', year: '2023' } },
  { _key: 'b', value: { year: '2024' } },
];
const l = t.editor.list;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  loadReferenceOptions.mockReset().mockResolvedValue({ ok: true, options: [], truncated: false, facets: [] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const toggles = () => [...container.querySelectorAll<HTMLButtonElement>('.li-sum')];
const bodies = () => [...container.querySelectorAll<HTMLElement>('[data-item-body]')];
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text);

async function render(of = OF, initial: unknown = VALUE) {
  let value = initial;
  const rerender = async () =>
    root.render(
      <EditorTenantProvider value={{ id: 't', slug: 'acme' }}>
        <ListField id="field-parts" label="Verkþættir" required={false} of={of} value={value} onChange={(next) => ((value = next), void rerender())} />
      </EditorTenantProvider>,
    );
  await act(rerender);
}

describe('a list of groups closes its items', () => {
  it('shows each item closed, by its first text field or its name, and opens one', async () => {
    await render();
    expect(bodies().map((b) => b.hidden)).toEqual([true, true]);
    expect(toggles().map((b) => b.querySelector('.li-title')?.textContent)).toEqual(['Frumhönnun', 'Verkþáttur 2']);
    expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('false');
    expect(toggles()[0]!.textContent).toContain(l.openItem.replace('{item}', 'Verkþáttur 1'));
    await act(async () => toggles()[0]!.click());
    expect(bodies().map((b) => b.hidden)).toEqual([false, true]);
    expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('true');
  });

  it('opens and closes all', async () => {
    await render();
    await act(async () => button(l.openAll)!.click());
    expect(bodies().every((b) => !b.hidden)).toBe(true);
    await act(async () => button(l.closeAll)!.click());
    expect(bodies().every((b) => b.hidden)).toBe(true);
  });

  it('opens a new item, and one a refusal names', async () => {
    await render();
    await act(async () => button(l.add)!.click());
    expect(bodies().map((b) => b.hidden)).toEqual([true, true, false]);
    await act(async () => container.querySelectorAll('ol > li')[1]!.dispatchEvent(new CustomEvent(OPEN_ITEM_EVENT, { bubbles: true })));
    expect(bodies()[1]!.hidden).toBe(false);
  });
});

describe('a list of groups that start with a reference', () => {
  const of: FieldDescriptor = { ...OF, label: 'Lögmaður í hópi', fields: [{ key: 'lawyer', kind: 'reference', label: 'Lögmaður', required: true, to: ['lawyer'] }, { key: 'note', kind: 'text', label: 'Athugasemd', required: false }] };
  const to = (id: string) => ({ _ref: id, _kind: 'entry' });
  const people = [
    { _key: 'a', value: { lawyer: to('1'), note: '2000–2002' } },
    { _key: 'b', value: { lawyer: to('9') } },
    { _key: 'c', value: { note: '2010' } },
  ];
  const titles = () => toggles().map((b) => b.querySelector('.li-title')?.textContent);
  const entries = [{ id: '1', type: 'lawyer', title: 'Elva Dögg', status: 'published', slug: 'elva', detail: null, media: null }];

  it('names each closed row by its entry, once the entries are there, and says when one is gone', async () => {
    let finish!: (r: unknown) => void;
    loadReferenceOptions.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(of, people);
    expect(titles()).toEqual(['Lögmaður í hópi 1', 'Lögmaður í hópi 2', '2010']);
    await act(async () => finish({ ok: true, options: entries, truncated: false, facets: [] }));
    // The third has no lawyer yet: its note stands in.
    expect(titles()).toEqual(['Elva Dögg', t.editor.cards.missing, '2010']);
  });

  it('asks for an entry past the first page by its id, and calls it gone only once it is known to be', async () => {
    let finish!: (r: unknown) => void;
    loadReferenceOptions.mockImplementation((_slug: string, _types: string[], ask?: { ids: string[] }) =>
      ask ? new Promise((resolve) => (finish = resolve)) : Promise.resolve({ ok: true, options: entries, truncated: true, facets: [] }),
    );
    await render(of, people);
    expect(titles()).toEqual(['Elva Dögg', 'Lögmaður í hópi 2', '2010']);
    await act(async () => finish({ ok: true, options: [], truncated: false, facets: [] }));
    expect(titles()).toEqual(['Elva Dögg', t.editor.cards.missing, '2010']);
  });

  it('reads no entries for a list without references', async () => {
    await render();
    expect(loadReferenceOptions).not.toHaveBeenCalled();
  });
});

describe('itemSummary', () => {
  it('is the text of the field the item is known by, filled in; otherwise null', () => {
    expect(itemSummary(OF, { name: ' Frumhönnun ' }, null)).toBe('Frumhönnun');
    expect(itemSummary(OF, { year: '2024' }, null)).toBeNull();
    expect(itemSummary(OF, 'a', null)).toBeNull();
    expect(itemSummary(undefined, { name: 'a' }, null)).toBeNull();
  });
});
