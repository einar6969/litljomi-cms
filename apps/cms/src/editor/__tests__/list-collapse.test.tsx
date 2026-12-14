// @vitest-environment jsdom
// Phase C: a list of groups shows each item closed to its summary, opened one by one or all at
// once; a new item opens, and so does one a refusal's link names. Local state only.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions: vi.fn(async () => ({ ok: true, options: [], truncated: false })) }));

const { ListField, itemSummary } = await import('../form/fields/ListField');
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
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const toggles = () => [...container.querySelectorAll<HTMLButtonElement>('.li-sum')];
const bodies = () => [...container.querySelectorAll<HTMLElement>('[data-item-body]')];
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text);

async function render(onChange = vi.fn()) {
  let value: unknown = VALUE;
  const rerender = async () => root.render(<ListField id="field-parts" label="Verkþættir" required={false} of={OF} value={value} onChange={(next) => ((value = next), onChange(next), void rerender())} />);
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

describe('itemSummary', () => {
  it('is the first text field of a group, filled in; otherwise null', () => {
    expect(itemSummary(OF, { name: ' Frumhönnun ' })).toBe('Frumhönnun');
    expect(itemSummary(OF, { year: '2024' })).toBeNull();
    expect(itemSummary({ key: 'x', kind: 'text', label: 'T', required: true }, 'a')).toBeNull();
  });
});
