// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

// „Tengill“, the rich text's link control (Phase V, increment 2: WR-01 and WR-02). ⌘K opens it only
// with words selected or the caret in a link; its address takes the focus, Enter sets the link and
// Escape closes it; it links to an address, to an entry of a type with a page of its own, or (a field
// with `documents`) to a file, and a link has one of the three whichever way it was set.

const actions = vi.hoisted(() => ({
  registerAssetAction: vi.fn(),
  updateAssetAction: vi.fn(),
  pickerFilesAction: vi.fn(),
  ensureThumbnailAction: vi.fn(),
}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => actions);
const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/editor/media/preview-loader', () => loader);
// A linked file's name is read with the editor's own session.
const fileRow = vi.hoisted(() => ({ maybeSingle: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: fileRow.maybeSingle }) }) }) }),
}));
// The entries come from the tenant's reference-options route, as a reference field's do.
const references = vi.hoisted(() => ({ loadReferenceOptions: vi.fn() }));
vi.mock('../form/reference-loader', () => references);
// The sidebar, whose listener opens the search on ⌘K: here beside the field, as on a tenant's pages.
vi.mock('next/navigation', () => ({ usePathname: () => '/t/acme', useRouter: () => ({ push: () => undefined }) }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/ui/SearchPalette', () => ({ default: () => <div data-testid="palette" /> }));

const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { focusText, linkKeyApplies, typedHref } = await import('../form/rich-text-links');
const { Sidebar } = await import('@/ui/Sidebar');
const { richTextDocSchema } = await import('@litljomi/rich-text');
const { GapCursor } = await import('@tiptap/pm/gapcursor');
const { TextSelection } = await import('@tiptap/pm/state');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
// jsdom lays nothing out, and its Range has no rectangles. The text taking the focus back scrolls the
// caret into view, which measures it: here it measures nothing, where it would otherwise throw.
const noRect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => noRect;
// Nor has it media queries: the sidebar asks one where its account menu should open.
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const E1 = '00000000-0000-4000-8000-0000000000e1';
const E2 = '00000000-0000-4000-8000-0000000000e2';
const F1 = '00000000-0000-4000-8000-0000000000d1';
const F2 = '00000000-0000-4000-8000-0000000000d2';
const IMAGE = '00000000-0000-4000-8000-0000000000a1';
const r = t.editor.richText;

const toEntry = (id: string) => ({ entry: { _ref: id, _kind: 'entry' } });
const toFile = (id: string) => ({ asset: { _ref: id, _kind: 'asset' } });
const toAddress = (href: string) => ({ href });
type Inline = { type: 'text'; text: string; marks?: { type: 'link'; attrs: object }[] };
const text = (words: string, attrs?: object): Inline => ({ type: 'text', text: words, ...(attrs ? { marks: [{ type: 'link', attrs }] } : {}) });
const doc = (...inline: Inline[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: inline }] });
const option = (id: string, title: string | null, status = 'published', type = 'event') => ({ id, type, title, status, slug: null, detail: null, media: null });
const OPTIONS = [option(E1, 'Opið hús'), option(E2, 'Vortónleikar', 'draft')];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  references.loadReferenceOptions.mockResolvedValue({ ok: true, options: OPTIONS, truncated: false, facets: [] });
  fileRow.maybeSingle.mockResolvedValue({ data: { filename: 'arsskyrsla.pdf' } });
  actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [{ id: F1, filename: 'reglur.pdf', defaultAlt: null, caption: null, width: null, height: null, bytes: 10, thumbUrl: null }] });
  loader.loadAssetPreview.mockResolvedValue({ ok: false, code: 'error' });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
});

const field = { id: 'field-x', label: 'Reitur', required: false };
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
type TiptapElement = HTMLElement & { editor: import('@tiptap/react').Editor };
const prose = () => container.querySelector('.ProseMirror') as TiptapElement;
const editorOf = () => prose().editor;
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name || b.textContent === name);
const panel = () => container.querySelector<HTMLElement>('[data-testid="field-x-link"]');
const address = () => container.querySelector<HTMLInputElement>('#field-x-link-url');

async function mount(value: unknown, props: Partial<Parameters<typeof RichTextField>[0]> = {}) {
  const onChange = vi.fn();
  const element: ReactElement = <RichTextField {...field} value={value} onChange={onChange} {...props} />;
  await act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
  await until(() => expect(prose()).not.toBeNull());
  return onChange;
}

/** The saved text's nodes, each with its link's attributes as stored, or null: parsed with the schema, which refuses two targets. */
function saved(onChange: ReturnType<typeof vi.fn>): [string, object | null][] {
  const parsed = richTextDocSchema.safeParse(onChange.mock.lastCall?.[0]);
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  const stored = JSON.parse(JSON.stringify(parsed.data)) as { content: { content?: Inline[] }[] };
  return (stored.content[0]!.content ?? []).map((node) => [node.text, node.marks?.[0]?.attrs ?? null]);
}

const select = (from: number, to = from) => act(async () => void editorOf().commands.setTextSelection({ from, to }));

/** Presses a key where the caret is, in the text; answers whether it was taken (`preventDefault`). */
async function press(key: string, init: KeyboardEventInit = {}, on: Element = prose()): Promise<boolean> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => void on.dispatchEvent(event));
  return event.defaultPrevented;
}
/** ⌘K, or Ctrl+K: the search's key, read as the sidebar reads it. */
const linkKey = (init: KeyboardEventInit = { metaKey: true }) => press('k', init);

async function type(input: HTMLInputElement, typed: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, typed);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const openByButton = () => act(async () => button(r.link)!.click());

/** Chooses the entry of that title in the entries' picker, which is open. */
async function chooseEntry(title: string) {
  const dialog = document.querySelector<HTMLElement>('dialog[data-testid="entry-picker"]')!;
  const card = [...dialog.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes(title))!;
  await act(async () => card.click());
  await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === t.editor.cards.words.choose)!.click());
  await until(() => expect(document.querySelector('dialog[data-testid="entry-picker"]')).toBeNull());
}

/** Chooses the first file in the documents' picker, which is open. */
async function chooseFile() {
  const dialog = document.querySelector('dialog')!;
  await until(() => expect(dialog.querySelector('[role="option"]')).not.toBeNull());
  await act(async () => dialog.querySelector<HTMLElement>('[role="option"]')!.click());
  await act(async () => dialog.querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
  await until(() => expect(document.querySelector('dialog')).toBeNull());
}

describe('⌘K in a text', () => {
  it('with words selected it opens „Tengill“, and the key is taken', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    expect(await linkKey()).toBe(true);
    expect(panel()).not.toBeNull();
    expect(document.activeElement).toBe(address());
    expect(address()!.value).toBe('');
    expect(button(r.link)!.getAttribute('aria-expanded')).toBe('true');
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true, key: 'K' }])('by ⌘ or by Ctrl, and with Caps Lock on (%o)', async ({ key = 'k', ...modifier }: KeyboardEventInit) => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    expect(await press(key, modifier)).toBe(true);
    expect(panel()).not.toBeNull();
  });

  it('with the caret in a link it opens with that link\'s address', async () => {
    await mount(doc(text('Sjá '), text('verkin', toAddress('https://example.com/verk')), text(' okkar')));
    await select(7);
    expect(await linkKey()).toBe(true);
    expect(address()!.value).toBe('https://example.com/verk');
    expect(document.activeElement).toBe(address());
  });

  it('with the caret anywhere else it is left alone, for the search', async () => {
    await mount(doc(text('Sjá '), text('verkin', toAddress('https://example.com/verk')), text(' okkar')));
    for (const caret of [2, 13]) {
      await select(caret);
      expect(await linkKey()).toBe(false);
    }
    // Right after a link's last letter the caret is not in it: what is typed there is not linked.
    await select(11);
    expect(await linkKey()).toBe(false);
    expect(panel()).toBeNull();
  });

  it('a selected image, and a selection with no words in it, leave it alone', async () => {
    const image = { type: 'image', attrs: { asset: { _ref: IMAGE, _kind: 'asset' }, alt: '' } };
    await mount({ type: 'doc', content: [{ type: 'paragraph', content: [text('a')] }, image, { type: 'paragraph' }, { type: 'paragraph' }] }, { images: true });
    await act(async () => void editorOf().commands.setNodeSelection(3));
    expect(linkKeyApplies(editorOf())).toBe(false);
    expect(await linkKey()).toBe(false);
    await select(5, 7);
    expect(editorOf().state.selection.empty).toBe(false);
    expect(await linkKey()).toBe(false);
    expect(panel()).toBeNull();
  });

  it('only ⌘K itself: with Shift or Alt it is not the text\'s', async () => {
    await mount(doc(text('Sjá verkin')));
    await select(1, 4);
    expect(await press('k', { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(await press('K', { metaKey: true, shiftKey: true })).toBe(false);
    expect(await press('k', { ctrlKey: true, altKey: true })).toBe(false);
    expect(await press('k')).toBe(false);
    expect(panel()).toBeNull();
  });

  it('pressed again while the control is open, it reads the link at the caret anew and the address takes the focus', async () => {
    await mount(doc(text('eitt', toAddress('https://a.is/')), text(' og '), text('tvö', toAddress('https://b.is/'))));
    await select(2);
    await linkKey();
    expect(address()!.value).toBe('https://a.is/');
    await select(10);
    expect(await linkKey()).toBe(true);
    expect(address()!.value).toBe('https://b.is/');
    expect(document.activeElement).toBe(address());
  });

  it('the address input is not the text: there the key is not taken', async () => {
    await mount(doc(text('Sjá verkin')));
    await select(1, 4);
    await linkKey();
    expect(await press('k', { ctrlKey: true }, address()!)).toBe(false);
  });
});

describe('⌘K in a text, with the sidebar on the page', () => {
  const palette = () => document.querySelector('[data-testid="palette"]');
  /** The field beside the sidebar, as on an entry's page. */
  async function page(value: unknown) {
    const side = <Sidebar tenant={{ slug: 'acme', name: 'Acme' }} account={{ email: 'a@b.is', href: '/account' }} signOut={async () => undefined} />;
    await act(async () =>
      root.render(
        <EditorTenantProvider value={TENANT}>
          {side}
          <RichTextField {...field} value={value} onChange={vi.fn()} />
        </EditorTenantProvider>,
      ),
    );
    await until(() => expect(prose()).not.toBeNull());
  }
  const settled = () => act(async () => vi.dynamicImportSettled());

  it('with words selected it opens „Tengill“ and the search stays closed', async () => {
    await page(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    expect(await linkKey()).toBe(true);
    await settled();
    expect(panel()).not.toBeNull();
    expect(palette()).toBeNull();
  });

  it('with the caret in a link too', async () => {
    await page(doc(text('Sjá '), text('verkin', toAddress('https://example.com/verk'))));
    await select(7);
    expect(await linkKey({ ctrlKey: true })).toBe(true);
    await settled();
    expect(panel()).not.toBeNull();
    expect(palette()).toBeNull();
  });

  it('with neither it opens the search, as everywhere else, and no „Tengill“', async () => {
    await page(doc(text('Sjá verkin okkar')));
    await select(3);
    // Taken by the sidebar, which prevents the browser's own use of the key.
    expect(await linkKey()).toBe(true);
    await settled();
    expect(palette()).not.toBeNull();
    expect(panel()).toBeNull();
  });
});

describe('the control', () => {
  it('opened by its button, the address takes the focus; Enter sets the link and closes it', async () => {
    const onChange = await mount(doc(text('Sjá verkin')));
    await select(5, 11);
    await openByButton();
    expect(document.activeElement).toBe(address());
    await type(address()!, '/verk');
    expect(await press('Enter', {}, address()!)).toBe(true);
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href: '/verk' }]]);
    expect(panel()).toBeNull();
    expect(button(r.link)!.getAttribute('aria-expanded')).toBe('false');
  });

  it('Enter on an address that is refused says so and keeps the control open', async () => {
    const onChange = await mount(doc(text('Sjá verkin')));
    await select(5, 11);
    await openByButton();
    await type(address()!, '//evil.example');
    await press('Enter', {}, address()!);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.editor.invalidUrl);
    expect(panel()).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Escape closes it, changes nothing, and the text has the focus and its selection again', async () => {
    const onChange = await mount(doc(text('Sjá verkin')));
    await select(5, 11);
    await linkKey();
    await type(address()!, 'https://example.com/');
    const focus = vi.spyOn(editorOf().view, 'focus');
    expect(await press('Escape', {}, address()!)).toBe(true);
    expect(panel()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    await until(() => expect(focus).toHaveBeenCalled());
    expect([editorOf().state.selection.from, editorOf().state.selection.to]).toEqual([5, 11]);
  });

  it('its button closes it too', async () => {
    await mount(doc(text('Sjá verkin')));
    await openByButton();
    expect(panel()).not.toBeNull();
    await openByButton();
    expect(panel()).toBeNull();
  });

  it.each([
    ['www.x.is', 'https://www.x.is/'],
    ['x.is/verk', 'https://x.is/verk'],
    ['a@b.is', 'mailto:a@b.is'],
    [' https://Example.com ', 'https://example.com/'],
  ])('takes an address written as it is said: %s', async (typed, href) => {
    const onChange = await mount(doc(text('Sjá verkin')));
    await select(5, 11);
    await openByButton();
    await type(address()!, typed);
    await act(async () => button(r.setLink)!.click());
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href }]]);
  });

  // Written on purpose: the care taken where an address is guessed at in running text („það.Er“) is not taken here.
  it.each([
    ['þjóðskrá.is', 'https://xn--jskr-8na0gua0g.is/'],
    ['X.IS', 'https://x.is/'],
  ])('takes an address with letters beyond a to z, or in capitals: %s', async (typed, href) => {
    const onChange = await mount(doc(text('Sjá verkin')));
    await select(5, 11);
    await openByButton();
    await type(address()!, typed);
    await press('Enter', {}, address()!);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href }]]);
  });

  it('typedHref takes what the link rule takes and a bare address, and nothing else', () => {
    expect(typedHref('/verk/ð')).toBe('/verk/%C3%B0');
    expect(typedHref('mailto:a@b.is')).toBe('mailto:a@b.is');
    expect(typedHref('x.is')).toBe('https://x.is/');
    expect(typedHref('þjóðskrá.is')).toBe('https://xn--jskr-8na0gua0g.is/');
    expect(typedHref('X.IS')).toBe('https://x.is/');
    for (const refused of ['', 'verk/x', '//evil.example', 'javascript:alert(1)', 'https://a.is@evil.example/', 'orð', 'tvö orð']) expect(typedHref(refused)).toBeNull();
  });

  it('follows the caret to another link while it is open', async () => {
    await mount(doc(text('eitt', toAddress('https://a.is/')), text(' og '), text('tvö', toAddress('https://b.is/'))));
    await select(2);
    await openByButton();
    expect(address()!.value).toBe('https://a.is/');
    await select(10);
    expect(address()!.value).toBe('https://b.is/');
  });

  it('removes a link, whatever it leads to', async () => {
    for (const attrs of [toAddress('https://a.is/'), toEntry(E1), toFile(F1)]) {
      const onChange = await mount(doc(text('Sjá '), text('verkin', attrs)), { documents: true, links: ['event'] });
      await select(7);
      await openByButton();
      await act(async () => button(r.removeLink)!.click());
      expect(saved(onChange)).toEqual([['Sjá verkin', null]]);
      expect(panel()).toBeNull();
      await act(async () => root.render(null));
    }
  });
});

describe('a link to another entry', () => {
  it('is offered only where the field is told of types with a page of their own', async () => {
    await mount(doc(text('Sjá verkin')));
    await openByButton();
    expect(button(r.linkEntry)).toBeUndefined();
    expect(references.loadReferenceOptions).not.toHaveBeenCalled();
  });

  it('reads the entries of exactly those types, and only once the control opens', async () => {
    await mount(doc(text('Sjá verkin')), { links: ['event', 'news'] });
    expect(references.loadReferenceOptions).not.toHaveBeenCalled();
    await openByButton();
    expect(references.loadReferenceOptions).toHaveBeenCalledExactlyOnceWith('acme', ['event', 'news']);
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    expect(button(r.linkEntry)!.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('links the selected words to the chosen entry', async () => {
    const onChange = await mount(doc(text('Sjá verkin')), { links: ['event'] });
    await select(5, 11);
    await linkKey();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    const dialog = document.querySelector<HTMLElement>('dialog[data-testid="entry-picker"]')!;
    expect(dialog.querySelector('h2')!.textContent).toBe(r.linkEntry);
    expect([...dialog.querySelectorAll('[role="option"]')].map((o) => o.querySelector('.entry-title')!.textContent)).toEqual(['Opið hús', 'Vortónleikar']);
    await chooseEntry('Opið hús');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', toEntry(E1)]]);
    expect(panel()).toBeNull();
  });

  it('a picker closed with nothing chosen leaves the text and the control as they were', async () => {
    const onChange = await mount(doc(text('Sjá verkin')), { links: ['event'] });
    await select(5, 11);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    const dialog = document.querySelector<HTMLElement>('dialog[data-testid="entry-picker"]')!;
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === t.publish.cancel)!.click());
    await until(() => expect(document.querySelector('dialog[data-testid="entry-picker"]')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();
  });

  it('says which entry a link leads to, by its title', async () => {
    await mount(doc(text('Sjá '), text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await linkKey();
    const line = () => container.querySelector('[data-testid="field-x-entry-link"]')?.textContent;
    await until(() => expect(line()).toBe(r.entryLinked.replace('{heiti}', '„Opið hús“')));
    expect(address()!.value).toBe('');
    expect(panel()!.textContent).not.toContain(t.editor.reference.unpublished);
  });

  it('says that an entry not yet published must be published first', async () => {
    await mount(doc(text('Sjá '), text('verkin', toEntry(E2))), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(panel()!.textContent).toContain(r.entryLinked.replace('{heiti}', '„Vortónleikar“')));
    expect(panel()!.textContent).toContain(t.editor.reference.unpublished);
  });

  const entryLine = () => container.querySelector('[data-testid="field-x-entry-link"]')?.textContent;
  const entryState = () => container.querySelector('[data-testid="field-x-entry-link-state"]')?.textContent;

  it('an entry with no title is a link to another entry, and nothing is said to be wrong with it', async () => {
    references.loadReferenceOptions.mockResolvedValue({ ok: true, options: [option(E2, null)], truncated: false, facets: [] });
    await mount(doc(text('Sjá '), text('verkin', toEntry(E2))), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    expect(entryLine()).toBe(r.entryLinkedOther);
    expect(entryState()).toBeUndefined();
  });

  it('an entry that is not among those read is said to be missing, as a reference field says it, once they are read', async () => {
    let answer: (value: unknown) => void = () => undefined;
    references.loadReferenceOptions.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mount(doc(text('Sjá '), text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await openByButton();
    // Not before the entries are read: nothing is claimed of it until then.
    expect(entryLine()).toBe(r.entryLinkedOther);
    expect(entryState()).toBeUndefined();
    await act(async () => answer({ ok: true, options: [option(E2, 'Vortónleikar')], truncated: false, facets: [] }));
    await until(() => expect(entryState()).toBe(t.editor.reference.missing));
    expect(entryLine()).toBe(r.entryLinkedOther);
  });

  it('where there are more entries than were read, it is asked for by its id and named', async () => {
    references.loadReferenceOptions.mockImplementation(async (_slug: string, _types: string[], ask?: { ids: string[] }) =>
      ask ? { ok: true, options: ask.ids.map((id) => option(id, 'Aftarlega')), truncated: false, facets: [] } : { ok: true, options: [option(E2, 'Vortónleikar')], truncated: true, facets: [] },
    );
    await mount(doc(text('Sjá '), text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(entryLine()).toBe(r.entryLinked.replace('{heiti}', '„Aftarlega“')));
    expect(entryState()).toBeUndefined();
  });

  it('nothing is claimed where the entries could not be read, or where the field reads none', async () => {
    references.loadReferenceOptions.mockResolvedValue({ ok: false, code: 'error' });
    await mount(doc(text('Sjá '), text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(container.querySelector('[data-testid="field-x-link-entries-error"]')).not.toBeNull());
    expect(entryLine()).toBe(r.entryLinkedOther);
    expect(entryState()).toBeUndefined();
    await act(async () => root.render(null));
    // A field that is told of no types reads no entries.
    await mount(doc(text('Sjá '), text('verkin', toEntry(E1))));
    await select(7);
    await openByButton();
    expect(entryLine()).toBe(r.entryLinkedOther);
    expect(entryState()).toBeUndefined();
  });

  it('changes a link to another entry, with the one it leads to marked as taken', async () => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    const dialog = document.querySelector<HTMLElement>('dialog[data-testid="entry-picker"]')!;
    expect(dialog.querySelector('[role="option"][aria-disabled="true"]')!.textContent).toContain('Opið hús');
    await chooseEntry('Vortónleikar');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', toEntry(E2)]]);
  });

  it('says when the entries could not be read, and reads them again on request', async () => {
    references.loadReferenceOptions.mockResolvedValueOnce({ ok: false, code: 'error' });
    await mount(doc(text('Sjá verkin')), { links: ['event'] });
    await openByButton();
    await until(() => expect(container.querySelector('[data-testid="field-x-link-entries-error"]')?.textContent).toBe(t.editor.reference.loadError));
    expect(button(r.linkEntry)!.disabled).toBe(true);
    await act(async () => button(t.editor.retry)!.click());
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    expect(container.querySelector('[data-testid="field-x-link-entries-error"]')).toBeNull();
  });
});

describe('one target, whichever way a link is set', () => {
  const before = [
    ['an address', toAddress('https://old.example/')],
    ['an entry', toEntry(E1)],
    ['a file', toFile(F1)],
  ] as const;

  it.each(before)('over a link to %s, an address typed in the control is the only target', async (_name, attrs) => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', attrs)), { documents: true, links: ['event'] });
    await select(7);
    await openByButton();
    await type(address()!, 'https://new.example/a');
    await press('Enter', {}, address()!);
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href: 'https://new.example/a' }]]);
  });

  it.each(before)('over a link to %s, a chosen entry is the only target', async (_name, attrs) => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', attrs)), { documents: true, links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    await chooseEntry('Vortónleikar');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', toEntry(E2)]]);
  });

  it.each([before[0], before[1]])('over a link to %s, a chosen file is the only target', async (_name, attrs) => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', attrs)), { documents: true, links: ['event'] });
    await select(7);
    await openByButton();
    await act(async () => button(r.linkFile)!.click());
    await chooseFile();
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', toFile(F1)]]);
    expect(panel()).toBeNull();
  });

  it.each(before)('over a link to %s, a pasted address is the only target, and the text is saved', async (_name, attrs) => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', attrs)), { documents: true, links: ['event'] });
    await select(5, 11);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const data: Record<string, string> = { 'text/plain': 'www.x.is' };
    Object.defineProperty(event, 'clipboardData', { value: { types: Object.keys(data), getData: (k: string) => data[k] ?? '' } });
    await act(async () => void prose().dispatchEvent(event));
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href: 'https://www.x.is/' }]]);
    expect(container.textContent).not.toContain(r.invalid);
  });

  it('an address typed after a link to an entry is a link of its own', async () => {
    const onChange = await mount(doc(text('verkin', toEntry(E1))), { links: ['event'] });
    await select(7);
    await act(async () => {
      for (const character of ' x.is ') editorOf().view.dispatch(editorOf().state.tr.insertText(character));
    });
    expect(saved(onChange)).toEqual([['verkin', toEntry(E1)], [' ', null], ['x.is', { href: 'https://x.is/' }], [' ', null]]);
  });
});

// With the caret in plain words and nothing selected, a link has no words to stand on. `setLink` would
// then only store a mark, and the next letter typed would become the link. So the target's own words go
// in, linked: the address as it was written, the entry's title, the file's name.
describe('with nothing selected, the link brings its own words', () => {
  const typeLetters = (letters: string) =>
    act(async () => {
      for (const letter of letters) editorOf().view.dispatch(editorOf().state.tr.insertText(letter));
    });

  it('an address typed into the control goes in as it was written, linked, and what is typed next is not part of it', async () => {
    const onChange = await mount(doc(text('Sjá hér')));
    await select(5);
    await openByButton();
    await type(address()!, 'www.x.is');
    await press('Enter', {}, address()!);
    expect(saved(onChange)).toEqual([['Sjá ', null], ['www.x.is', { href: 'https://www.x.is/' }], ['hér', null]]);
    expect(panel()).toBeNull();
    expect(editorOf().state.storedMarks ?? []).toEqual([]);
    await typeLetters(' og');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['www.x.is', { href: 'https://www.x.is/' }], [' oghér', null]]);
  });

  it('a path on the site too, by „Setja tengil“', async () => {
    const onChange = await mount(doc(text('Sjá ')));
    await select(5);
    await openByButton();
    await type(address()!, ' /verk/ð ');
    await act(async () => button(r.setLink)!.click());
    expect(saved(onChange)).toEqual([['Sjá ', null], ['/verk/ð', { href: '/verk/%C3%B0' }]]);
  });

  it('a chosen entry goes in by its title, linked, and what is typed next is not part of it', async () => {
    const onChange = await mount(doc(text('Sjá hér')), { links: ['event'] });
    await select(5);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    await chooseEntry('Opið hús');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['Opið hús', toEntry(E1)], ['hér', null]]);
    expect(panel()).toBeNull();
    expect(editorOf().state.storedMarks ?? []).toEqual([]);
    await typeLetters('s');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['Opið hús', toEntry(E1)], ['shér', null]]);
  });

  it('an entry with no title goes in as „Án titils“', async () => {
    references.loadReferenceOptions.mockResolvedValue({ ok: true, options: [option(E2, null)], truncated: false, facets: [] });
    const onChange = await mount(doc(text('Sjá ')), { links: ['event'] });
    await select(5);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    await chooseEntry(t.entries.untitled);
    expect(saved(onChange)).toEqual([['Sjá ', null], [t.entries.untitled, toEntry(E2)]]);
  });

  it('a chosen file goes in by its name, linked, and what is typed next is not part of it', async () => {
    const onChange = await mount(doc(text('Sjá hér')), { documents: true });
    await select(5);
    await openByButton();
    await act(async () => button(r.linkFile)!.click());
    await chooseFile();
    await until(() => expect(saved(onChange)).toEqual([['Sjá ', null], ['reglur.pdf', toFile(F1)], ['hér', null]]));
    expect(panel()).toBeNull();
    expect(editorOf().state.storedMarks ?? []).toEqual([]);
    await typeLetters('s');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['reglur.pdf', toFile(F1)], ['shér', null]]);
  });

  // A gap cursor: the caret above a leading image, or between two, where there is no text block. The
  // words go into a paragraph made for them, one position further in than the caret was.
  describe('at a gap cursor', () => {
    const image = { type: 'image', attrs: { asset: { _ref: IMAGE, _kind: 'asset' }, alt: '' } };
    const paragraph = (words: string) => ({ type: 'paragraph', content: [text(words)] });
    /** The saved blocks: an image by its name, a paragraph by its text nodes and their links. */
    const blocks = (onChange: ReturnType<typeof vi.fn>) => {
      const parsed = richTextDocSchema.safeParse(onChange.mock.lastCall?.[0]);
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
      const stored = JSON.parse(JSON.stringify(parsed.data)) as { content: { type: string; content?: Inline[] }[] };
      return stored.content.map((block) => (block.type === 'paragraph' ? (block.content ?? []).map((node) => [node.text, node.marks?.[0]?.attrs ?? null]) : block.type));
    };
    const gap = (pos: number) =>
      act(async () => {
        const { state, view } = editorOf();
        view.dispatch(state.tr.setSelection(new GapCursor(state.doc.resolve(pos))));
      });

    it('above a leading image, a chosen entry goes in whole, linked, with the caret after it', async () => {
      const onChange = await mount({ type: 'doc', content: [image, paragraph('Texti')] }, { images: true, links: ['event'] });
      await gap(0);
      expect(editorOf().state.selection).toBeInstanceOf(GapCursor);
      await openByButton();
      await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
      await act(async () => button(r.linkEntry)!.click());
      await chooseEntry('Opið hús');
      expect(blocks(onChange)).toEqual([[['Opið hús', toEntry(E1)]], 'image', [['Texti', null]]]);
      await typeLetters('!');
      expect(blocks(onChange)).toEqual([[['Opið hús', toEntry(E1)], ['!', null]], 'image', [['Texti', null]]]);
    });

    it('between two images, an address goes in whole, linked', async () => {
      const onChange = await mount({ type: 'doc', content: [image, image, paragraph('Texti')] }, { images: true });
      await gap(1);
      await openByButton();
      await type(address()!, 'www.x.is');
      await press('Enter', {}, address()!);
      expect(blocks(onChange)).toEqual(['image', [['www.x.is', { href: 'https://www.x.is/' }]], 'image', [['Texti', null]]]);
      expect(editorOf().state.storedMarks ?? []).toEqual([]);
    });
  });

  it('with the caret in a link nothing is inserted: that link is the one changed', async () => {
    const onChange = await mount(doc(text('Sjá '), text('verkin', toAddress('https://a.is/')), text(' hér')), { links: ['event'] });
    await select(7);
    await openByButton();
    await until(() => expect(button(r.linkEntry)!.disabled).toBe(false));
    await act(async () => button(r.linkEntry)!.click());
    await chooseEntry('Opið hús');
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', toEntry(E1)], [' hér', null]]);
  });

  it('with words selected nothing is inserted: they are the link', async () => {
    const onChange = await mount(doc(text('Sjá verkin hér')));
    await select(5, 11);
    await openByButton();
    await type(address()!, 'www.x.is');
    await press('Enter', {}, address()!);
    expect(saved(onChange)).toEqual([['Sjá ', null], ['verkin', { href: 'https://www.x.is/' }], [' hér', null]]);
  });

  it('an address that is refused inserts nothing', async () => {
    const onChange = await mount(doc(text('Sjá hér')));
    await select(5);
    await openByButton();
    await type(address()!, '//evil.example');
    await press('Enter', {}, address()!);
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.editor.invalidUrl);
  });
});

// Safari gives a text that takes the focus a caret at its start, at times after the editor has put its
// own selection back; the editor then takes it for a move of the caret (WebKit, 2026-12-29). What a
// browser does is in e2e/links.spec.ts; here, what `focusText` puts back and what it leaves alone.
describe('the text takes the focus back with its selection', () => {
  const frames = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 200))));
  const at = () => [editorOf().state.selection.from, editorOf().state.selection.to];
  /** What Safari does a moment after the focus: a caret at the start, which the editor takes as the person's. */
  const jumpTo = (pos: number) => setTimeout(() => editorOf().view.dispatch(editorOf().state.tr.setSelection(TextSelection.create(editorOf().state.doc, pos))), 5);

  it('a caret that jumps to the very start right after the focus is put back where the selection was', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    await act(async () => focusText(editorOf(), () => (editorOf().view.focus(), void jumpTo(1))));
    await frames();
    expect(at()).toEqual([5, 11]);
  });

  it('a selected image too', async () => {
    const image = { type: 'image', attrs: { asset: { _ref: IMAGE, _kind: 'asset' }, alt: '' } };
    await mount({ type: 'doc', content: [{ type: 'paragraph', content: [text('a')] }, image, { type: 'paragraph', content: [text('b')] }] }, { images: true });
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await act(async () => focusText(editorOf(), () => (editorOf().view.focus(), void jumpTo(1))));
    await frames();
    expect(at()).toEqual([3, 4]);
  });

  it('a caret the person put anywhere else stays there, and so does one at the start that was there already', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    await act(async () => focusText(editorOf(), () => (editorOf().view.focus(), void jumpTo(3))));
    await frames();
    expect(at()).toEqual([3, 3]);
    await select(1);
    await act(async () => focusText(editorOf(), () => editorOf().view.focus()));
    await frames();
    expect(at()).toEqual([1, 1]);
  });

  it('the watch lasts a time, not a number of frames: a display with more of them a second is watched as long', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    let now = 1000;
    const queued: FrameRequestCallback[] = [];
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => queued.push(callback));
    /** One frame of a 120 Hz display. */
    const frame = () => {
      now += 8;
      for (const callback of queued.splice(0)) callback(now);
    };
    try {
      await act(async () => {
        focusText(editorOf(), () => editorOf().view.focus());
        for (let i = 0; i < 7; i += 1) frame();
        editorOf().view.dispatch(editorOf().state.tr.setSelection(TextSelection.create(editorOf().state.doc, 1)));
        frame();
      });
      expect(at()).toEqual([5, 11]);
      // And it ends.
      await act(async () => {
        focusText(editorOf(), () => editorOf().view.focus());
        for (let i = 0; i < 20; i += 1) frame();
      });
      expect(queued).toEqual([]);
    } finally {
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // A text that begins with an image: the document starts at the image, the words one paragraph in.
  it.each([
    ['the first place in the words', () => void editorOf().commands.setTextSelection(2)],
    ['the image the text begins with', () => void editorOf().commands.setNodeSelection(0)],
    ['the gap before that image, as a caret at the very start is read', () => editorOf().view.dispatch(editorOf().state.tr.setSelection(new GapCursor(editorOf().state.doc.resolve(0))))],
  ])('in a text that begins with an image, a jump to %s is a jump to the start', async (_name, jump) => {
    const image = { type: 'image', attrs: { asset: { _ref: IMAGE, _kind: 'asset' }, alt: '' } };
    await mount({ type: 'doc', content: [image, { type: 'paragraph', content: [text('Sjá verkin okkar')] }] }, { images: true });
    await select(6, 12);
    await act(async () => focusText(editorOf(), () => (editorOf().view.focus(), void setTimeout(jump, 5))));
    await frames();
    expect(at()).toEqual([6, 12]);
  });

  it('a text that another field took the focus from is not touched, and does not take the focus back', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    const other = document.createElement('input');
    container.append(other);
    await act(async () => focusText(editorOf(), () => (editorOf().view.focus(), other.focus(), void jumpTo(1))));
    await frames();
    expect(at()).toEqual([1, 1]);
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('closing the link control gives the text its selection back the same way', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    await openByButton();
    await until(() => expect(document.activeElement).toBe(address()));
    prose().addEventListener('focus', () => void jumpTo(1), { once: true });
    await press('Escape', {}, address()!);
    await frames();
    expect(panel()).toBeNull();
    expect(at()).toEqual([5, 11]);
  });

  it('a text that changed meanwhile is left as it is', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    await act(async () =>
      focusText(editorOf(), () => {
        editorOf().view.focus();
        setTimeout(() => {
          const tr = editorOf().state.tr.insertText('X', 1, 1);
          editorOf().view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)));
        }, 5);
      }),
    );
    await frames();
    expect(at()).toEqual([1, 1]);
    expect(editorOf().getText()).toBe('XSjá verkin okkar');
  });

  it('a caret that jumps only after the time it is watched for is the person\'s', async () => {
    await mount(doc(text('Sjá verkin okkar')));
    await select(5, 11);
    await act(async () => focusText(editorOf(), () => editorOf().view.focus()));
    await frames();
    await select(1);
    await frames();
    expect(at()).toEqual([1, 1]);
  });
});

describe('a link to a file (a field with documents)', () => {
  it('names the file a link leads to, as before', async () => {
    // A file the picker has not listed on this page: its name is read.
    await mount(doc(text('Sjá '), text('skýrsluna', toFile(F2))), { documents: true });
    await select(7);
    await openByButton();
    await until(() => expect(container.querySelector('[data-testid="field-x-file-link"]')?.textContent).toBe(r.fileLinked.replace('{heiti}', '„arsskyrsla.pdf“')));
  });

  it('is not offered in a field without the option', async () => {
    await mount(doc(text('Sjá verkin')), { links: ['event'] });
    await openByButton();
    expect(button(r.linkFile)).toBeUndefined();
  });
});
