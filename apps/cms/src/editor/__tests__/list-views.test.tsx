// @vitest-environment jsdom
// The lists a module gives a view (`form/lists`): what each stores, says and does with its focus. What
// needs a real layout or a native dialog, dragging and the panels, is in e2e/workspace.spec.ts.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const loadReferenceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions }));
vi.mock('@/editor/media/preview-loader', () => ({ loadAssetPreview: vi.fn(async () => ({ ok: true, url: 'https://x.test/a.webp', defaultAlt: null, focalX: 0.2, focalY: 0.8 })) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), pickerFilesAction: vi.fn(async () => ({ ok: true, files: [], hasMore: false })) }));

const { FieldInput } = await import('../form/FieldInput');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { Locked } = await import('../form/locked');
const { RefusedItems } = await import('../form/refused-items');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Item = { _key: string; value: unknown };
let container: HTMLDivElement;
let root: Root;
let stored: unknown;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  loadReferenceOptions.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function Holder({ field, initial, refused = [], locked = false }: { field: object; initial: unknown; refused?: string[]; locked?: boolean }) {
  const [value, setValue] = useState(initial);
  stored = value;
  return (
    <EditorTenantProvider value={{ id: 't', slug: 'acme' }}>
      <RefusedItems.Provider value={new Set(refused)}>
        <Locked locked={locked}>
          <FieldInput field={field as never} id="field-x" value={value} onChange={(next) => (locked ? undefined : setValue(next))} />
        </Locked>
      </RefusedItems.Provider>
    </EditorTenantProvider>
  );
}
const render = (field: object, initial: unknown, refused?: string[]) => act(async () => root.render(<Holder field={field} initial={initial} refused={refused} />));
const all = <T extends HTMLElement>(selector: string) => [...container.querySelectorAll<T>(selector)];
const button = (name: string | RegExp) => all<HTMLButtonElement>('button').find((b) => (typeof name === 'string' ? (b.getAttribute('aria-label') ?? b.textContent) === name : name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')))!;
const press = (el: Element, key: string, more: KeyboardEventInit = {}) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })));
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const type = (input: HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const values = () => ((stored as Item[] | undefined) ?? []).map((i) => i.value);
const keysOf = () => ((stored as Item[] | undefined) ?? []).map((i) => i._key);
const said = () => container.querySelector('[data-testid="list-announcement"]')!.textContent;

describe("view: 'lines'", () => {
  const field = { key: 'x', kind: 'list', label: 'Slagorð á forsíðu', required: false, max: 4, view: 'lines', firstLabel: 'Aðalfyrirsögn', of: { key: 'x', kind: 'text', label: 'Slagorð', required: true, max: 30 } };
  const three = [{ _key: 'a', value: 'Eitt' }, { _key: 'b', value: 'Tvö' }, { _key: 'c', value: 'Þrjú' }];
  const inputs = () => all<HTMLTextAreaElement>('.lines textarea');

  it('marks whichever line is first, for the eye and for a screen reader, and the mark stays when the order changes', async () => {
    await render(field, three);
    const marked = () => [all('.line-first').length, all('.lines li')[0]!.querySelector('.line-first')?.textContent, inputs()[0]!.value, inputs()[0]!.getAttribute('aria-label')];
    expect(marked()).toEqual([1, 'Aðalfyrirsögn', 'Eitt', 'Slagorð 1, Aðalfyrirsögn']);
    await press(all('[data-handle]')[0]!, 'ArrowDown');
    expect(keysOf()).toEqual(['b', 'a', 'c']);
    expect(marked()).toEqual([1, 'Aðalfyrirsögn', 'Tvö', 'Slagorð 1, Aðalfyrirsögn']);
    expect(said()).toBe('Slagorð 1 er nú í sæti 2 af 3.');
  });

  it('adds after the line with Enter, up to the limit, and takes an empty one away with Backspace', async () => {
    await render(field, three);
    await press(inputs()[0]!, 'Enter');
    expect(values()).toEqual(['Eitt', null, 'Tvö', 'Þrjú']);
    expect(document.activeElement).toBe(inputs()[1]);
    await press(inputs()[0]!, 'Enter');
    expect(values()).toHaveLength(4);
    await press(inputs()[1]!, 'Backspace');
    expect(keysOf()).toEqual(['a', 'b', 'c']);
    expect(document.activeElement).toBe(inputs()[0]);
    // A line with words in it loses a letter, not itself.
    await press(inputs()[0]!, 'Backspace');
    expect(values()).toHaveLength(3);
  });

  it('keeps a line one line: a line break that is pasted becomes a space', async () => {
    await render(field, [{ _key: 'a', value: 'Torg' }]);
    await type(inputs()[0]!, 'Torg\nog garðar');
    expect(values()).toEqual(['Torg og garðar']);
  });

  it('stores a cleared line as empty, which a publish then names, and an emptied list as nothing', async () => {
    await render(field, [three[0]!]);
    await type(inputs()[0]!, '');
    expect(stored).toEqual([{ _key: 'a', value: null }]);
    await click(button('Fjarlægja Slagorð 1'));
    expect(stored).toBeUndefined();
    expect(document.activeElement).toBe(button(t.editor.list.add));
  });

  it('brings the last removal back with its key and place, and offers it no longer once the list changes', async () => {
    await render(field, three);
    await click(button('Fjarlægja Slagorð 2'));
    expect(container.textContent).toContain('Fjarlægt: Slagorð 2.');
    await click(button(t.editor.list.undo));
    expect(stored).toEqual(three);
    expect(document.activeElement).toBe(inputs()[1]);
    await click(button('Fjarlægja Slagorð 2'));
    await type(inputs()[0]!, 'Breytt');
    expect(button(t.editor.list.undo)).toBeUndefined();
  });

  it('does not touch a stored value that is not a list until something is added', async () => {
    await render(field, 'gamalt');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(t.editor.invalidStored);
    expect(stored).toBe('gamalt');
  });
});

describe("view: 'gallery'", () => {
  const image = (key: string, alt = '') => ({ _key: key, value: { _ref: `0000000${key}`, _kind: 'asset', alt } });
  const field = { key: 'x', kind: 'list', label: 'Myndir', required: false, min: 1, max: 3, view: 'gallery', of: { key: 'x', kind: 'image', label: 'Mynd', required: true, frames: [{ label: 'Tölva', width: 1440, height: 900 }, { label: 'Sími', width: 390, height: 664 }] } };

  it("shows each image in the site's main frame around its focal point, and says which lack alt text", async () => {
    await render(field, [image('a', 'Torg'), image('b')]);
    const crops = all('.pics-gallery .crop');
    expect(Number.parseFloat(crops[0]!.style.aspectRatio)).toBe(1.6);
    expect(crops[0]!.querySelector('img')!.style.objectPosition).toBe('20% 80%');
    expect(all('.pic').map((b) => b.getAttribute('aria-label'))).toEqual(['Mynd 1: Torg', `Mynd 2. ${t.editor.image.altMissing}`]);
    expect(container.textContent).toContain('1 án alt-texta');
  });

  it('offers a place for another image only while there is room', async () => {
    await render(field, [image('a'), image('b')]);
    expect(button(t.editor.gallery.add)).toBeDefined();
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(field, [image('a'), image('b'), image('c')]);
    expect(button(t.editor.gallery.add)).toBeUndefined();
  });

  it('moves an image with the arrow keys on its handle: left and up, right and down', async () => {
    await render(field, [image('a'), image('b'), image('c')]);
    await press(all('[data-handle]')[2]!, 'ArrowLeft');
    expect(keysOf()).toEqual(['a', 'c', 'b']);
    await press(all('[data-handle]')[0]!, 'ArrowRight');
    expect(keysOf()).toEqual(['c', 'a', 'b']);
    await press(all('[data-handle]')[0]!, 'ArrowUp');
    expect(keysOf()).toEqual(['c', 'a', 'b']);
  });

  it('while the draft is locked no drag and no key moves an image, nothing is said, and nothing is kept for later', async () => {
    const items = [image('a', 'Torg'), image('b')];
    const show = (locked: boolean) => act(async () => root.render(<Holder field={field} initial={items} locked={locked} />));
    // An image each, side by side.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const at = all('li[data-item-key]').indexOf(this);
      return at < 0 ? new DOMRect(0, 0, 200, 100) : new DOMRect(at * 100, 0, 100, 100);
    });
    const drag = async () => {
      const at = (kind: string, x: number) => new MouseEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: 50 });
      await act(async () => void all('li[data-item-key]')[0]!.dispatchEvent(Object.assign(at('pointerdown', 50), { pointerId: 1, pointerType: 'mouse' })));
      for (const [kind, x] of [['pointermove', 120], ['pointermove', 190], ['pointerup', 190]] as const) await act(async () => void window.dispatchEvent(Object.assign(at(kind, x), { pointerId: 1 })));
    };
    try {
      await show(true);
      await drag();
      await press(all('[data-handle]')[0]!, 'ArrowRight');
      expect(said()).toBe('');
      expect(container.querySelector('.pics-gallery')!.textContent).toContain('Torg');
      await show(false);
      expect(container.querySelector('.pics-gallery')!.textContent).not.toContain('Torg');
      expect(keysOf()).toEqual(['a', 'b']);
      await drag();
      expect(keysOf()).toEqual(['b', 'a']);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("view: 'cards'", () => {
  const words = { choose: 'Velja verk', replace: 'Skipta um verk', remove: 'Fjarlægja verk', search: 'Leita að verki', none: 'Ekkert verk passar við leitina.' };
  const field = { key: 'x', kind: 'list', label: 'Skipulag', required: false, max: 3, view: 'cards', words, of: { key: 'x', kind: 'reference', label: 'Verk', required: true, to: ['project'] } };
  const option = (id: string, title: string, over: object = {}) => ({ id, type: 'project', title, status: 'published', slug: title.toLowerCase(), detail: null, media: null, ...over });
  const ref = (key: string, id: string) => ({ _key: key, value: { _ref: id, _kind: 'entry' } });
  const options = [option('1', 'Torgið'), option('2', 'Einkalóðir', { slug: 'einkalodir' }), option('3', 'Einkalóðir', { slug: 'einkalodir-2' }), option('4', 'Laugin', { status: 'draft' })];
  const answer = (more: object = {}) => loadReferenceOptions.mockResolvedValue({ ok: true, options, truncated: false, facets: [], ...more });
  const cards = () => all('.pics-cards li[data-item-key]').map((li) => li.querySelector('.entry-name')!.textContent);

  it('names each entry, tells two of one title apart by their address, and marks one not published', async () => {
    answer();
    await render(field, [ref('a', '2'), ref('b', '3'), ref('c', '4')]);
    expect(cards()).toEqual(['Einkalóðir/einkalodir', 'Einkalóðir/einkalodir-2', `Laugin${t.editor.cards.unpublished}`]);
    expect(loadReferenceOptions).toHaveBeenCalledExactlyOnceWith('acme', ['project']);
  });

  it('says a reference is gone only once the entries are there and complete, and keeps it stored', async () => {
    let finish!: (r: unknown) => void;
    loadReferenceOptions.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(field, [ref('a', '9')]);
    expect(cards()).toEqual([t.editor.reference.loading]);
    await act(async () => finish({ ok: true, options, truncated: false, facets: [] }));
    expect(cards()).toEqual([t.editor.cards.missing]);
    expect(stored).toEqual([ref('a', '9')]);
  });

  it('asks by id for the entries it holds from past the first page, in one request', async () => {
    const past = { ...options[0]!, id: ref('a', '9').value._ref, title: 'Aftarlega' };
    loadReferenceOptions.mockImplementation(async (_slug: string, _types: string[], ask?: { ids: string[] }) =>
      ask ? { ok: true, options: [past], truncated: false, facets: [] } : { ok: true, options, truncated: true, facets: [] },
    );
    await render(field, [ref('a', '9'), ref('b', '1'), ref('c', '8')]);
    expect(loadReferenceOptions.mock.calls.filter(([, , ask]) => ask)).toEqual([['acme', ['project'], { ids: [ref('a', '9').value._ref, ref('c', '8').value._ref] }]]);
    expect(cards()).toEqual(['Aftarlega', 'Torgið', t.editor.cards.missing]);
  });

  it('keeps the references and offers to try again when the entries cannot be read', async () => {
    loadReferenceOptions.mockResolvedValue({ ok: false, code: 'error' });
    await render(field, [ref('a', '1')]);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(t.editor.reference.loadError);
    expect(all<HTMLButtonElement>('.pic')[0]!.disabled).toBe(true);
    answer();
    await click(button(t.editor.retry));
    expect(cards()).toEqual(['Torgið']);
    expect(stored).toEqual([ref('a', '1')]);
  });

  it('marks the items a refused publish names', async () => {
    answer();
    await render(field, [ref('a', '1'), ref('b', '4')], ['b']);
    expect(all('[data-refused]').map((li) => li.dataset.itemKey)).toEqual(['b']);
  });
});
