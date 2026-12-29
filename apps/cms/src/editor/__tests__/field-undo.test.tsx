// @vitest-environment jsdom
// WR-15: undo beside the field for what an explicit remove action took away: an image field's image,
// a video's still, a reference, an image in a text. The line names what was removed, puts the value
// back exactly, and is gone once the field holds anything else: it must never put an older value over
// a newer one. Ordinary typing is not wrapped.
import { act, useState, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const loadReferenceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions }));
const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/editor/media/preview-loader', () => loader);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), saveAssetDetailsAction: vi.fn(), pickerFilesAction: vi.fn(), ensureThumbnailAction: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ rpc: () => ({ select: async () => ({ data: [], error: null }) }) }) }));

const { ImageField } = await import('../form/fields/ImageField');
const { ReferenceField } = await import('../form/fields/ReferenceField');
const { VideoField } = await import('../form/fields/VideoField');
const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { removedLine, undoStands, useRemoved } = await import('../form/undo');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
// jsdom has no layout: ProseMirror measures the caret when the text takes the focus (the editor's `focus()`
// scrolls it into view a frame later), and would throw there. As in rich-text-link-field.test.tsx.
const noRect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => noRect;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const image = (ref: string, alt = 'Hús við sjó') => ({ _ref: ref, _kind: 'asset', alt });
const l = t.editor.list;

let container: HTMLDivElement;
let root: Root;
/** The field's value as the form holds it, and the way to change it from outside the field. */
let held: unknown;
let setHeld: (value: unknown) => void = () => undefined;
const changes: unknown[] = [];
beforeEach(() => {
  changes.length = 0;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  loader.loadAssetPreview.mockImplementation(async (_slug: string, ref: string) => ({ ok: true, url: `http://127.0.0.1:54321/${ref}`, thumbnail: true, defaultAlt: null, focalX: null, focalY: null }));
  loadReferenceOptions.mockResolvedValue({ ok: true, options: [{ id: A, type: 'event', title: 'Tónleikar', status: 'published', slug: 'tonleikar', detail: null, media: null }], truncated: false, facets: [] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/** A field keeping its value, as the form does: every change is the form's own change of that field. */
function Held({ initial, children }: { initial: unknown; children: (value: unknown, onChange: (value: unknown) => void) => ReactElement }) {
  const [value, setValue] = useState(initial);
  held = value;
  setHeld = setValue;
  return children(value, (next) => {
    changes.push(next);
    setValue(next);
  });
}
const show = (initial: unknown, field: (value: unknown, onChange: (value: unknown) => void) => ReactElement) =>
  act(async () => root.render(<EditorTenantProvider value={TENANT}><Held initial={initial}>{field}</Held></EditorTenantProvider>));
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name);
const line = () => container.querySelector('[data-testid="undo-line"]');
const undo = () => line()!.querySelector('button')!;
const said = () => container.querySelector('[data-testid="undo-announcement"]')?.textContent;

describe('the rule (undo.ts)', () => {
  it('a way back stands only while the field holds exactly what the change left', () => {
    const removal = { line: 'x', before: image(A), after: undefined };
    expect(undoStands(removal, undefined)).toBe(true);
    expect(undoStands(removal, image(B))).toBe(false);
    expect(undoStands(removal, image(A))).toBe(false);
    expect(undoStands(null, undefined)).toBe(false);
    // Whatever the order of an object's keys.
    expect(undoStands({ line: 'x', before: null, after: { a: 1, b: 2 } }, { b: 2, a: 1 })).toBe(true);
  });

  it('stands though the parent shows the removal a render later, and is gone for good once the field held something else', async () => {
    let api!: ReturnType<typeof useRemoved>;
    let late: (value: unknown) => void = () => undefined;
    function Late() {
      const [value, setValue] = useState<unknown>('a');
      late = setValue;
      // A parent that does not take the change at once.
      api = useRemoved(value, () => undefined);
      return null;
    }
    await act(async () => root.render(<Late />));
    await act(async () => api.remove('Fjarlægt'));
    expect(api.removed).toBeNull();
    await act(async () => late(undefined));
    expect(api.removed?.line).toBe('Fjarlægt');
    await act(async () => late('b'));
    expect(api.removed).toBeNull();
    // Back to what the removal left: the way back does not come again.
    await act(async () => late(undefined));
    expect(api.removed).toBeNull();
  });
});

describe('an image field', () => {
  const field = (value: unknown, onChange: (value: unknown) => void) => <ImageField id="field-cover" label="Forsíðumynd" required={false} value={value} onChange={onChange} />;

  it('names what was removed, and puts the very value back, alt text and all', async () => {
    await show(image(A), field);
    expect(line()).toBeNull();
    await click(button(t.editor.image.remove)!);
    expect(held).toBeUndefined();
    expect(line()?.textContent).toContain(removedLine('Forsíðumynd'));
    expect(undo().textContent).toBe(l.undo);
    expect(said()).toBe(removedLine('Forsíðumynd'));
    await click(undo());
    expect(held).toEqual(image(A));
    expect(line()).toBeNull();
    expect(said()).toBe(l.undone);
    // An undo is an ordinary change of the field: the form saves it as any edit.
    expect(changes).toEqual([undefined, image(A)]);
  });

  it('keeps the focus in the field: on the way to the library after the removal and after its undo', async () => {
    await show(image(A), field);
    await click(button(t.editor.image.remove)!);
    expect(document.activeElement).toBe(button(t.editor.image.fromLibrary));
    await click(undo());
    expect(document.activeElement).toBe(button(t.editor.image.fromLibrary));
  });

  it('never overwrites a newer value: another image chosen since, and the undo is gone', async () => {
    await show(image(A), field);
    await click(button(t.editor.image.remove)!);
    const stale = undo();
    // The editor, a conflict's newer version, a restore: whoever put it there.
    await act(async () => setHeld(image(B, 'Annað')));
    expect(line()).toBeNull();
    // Even a press on a button that was already drawn changes nothing.
    await click(stale);
    expect(held).toEqual(image(B, 'Annað'));
    // And it does not come back when that image goes too by another hand.
    await act(async () => setHeld(undefined));
    expect(line()).toBeNull();
  });

  it('does not wrap typing: the alt text changed and cleared offers no undo', async () => {
    await show(image(A), field);
    const alt = container.querySelector<HTMLInputElement | HTMLTextAreaElement>('#field-cover-alt')!;
    const setter = Object.getOwnPropertyDescriptor(alt instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(alt, '');
      alt.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(held).toEqual(image(A, ''));
    expect(line()).toBeNull();
  });
});

describe('an image with a fixed place on the site', () => {
  it('is removed in its panel and taken back on its card, where the panel closed to', async () => {
    const slot = { page: 'Um okkur', empty: 'Myndbandið birtist hér.', remove: 'Nota myndbandið aftur' };
    await show(image(A), (value, onChange) => <ImageField id="field-hero" label="Aðalmynd" required={false} value={value} onChange={onChange} slot={slot} />);
    await click(container.querySelector('#field-hero')!);
    const panel = document.querySelector<HTMLElement>('[data-testid="image-panel"]')!;
    await click([...panel.querySelectorAll('button')].find((b) => b.textContent === slot.remove)!);
    expect(held).toBeUndefined();
    expect(line()?.textContent).toContain(removedLine('Aðalmynd'));
    await click(undo());
    expect(held).toEqual(image(A));
    expect(line()).toBeNull();
    expect(document.activeElement?.id).toBe('field-hero');
  });
});

describe("a video's still", () => {
  it('is taken back by itself, and the rest of the video is as the editor left it meanwhile', async () => {
    const video = { url: 'https://vimeo.com/1', title: 'Kvikmynd', still: image(A) };
    await show(video, (value, onChange) => <VideoField id="field-film" label="Myndband" required={false} value={value} onChange={onChange} />);
    await click(button(t.editor.image.remove)!);
    expect(held).toEqual({ ...video, still: null });
    expect(line()?.textContent).toContain(removedLine(t.editor.video.still));
    // The title changes meanwhile: another part of the video, not the still.
    await act(async () => setHeld({ ...video, title: 'Nýr titill', still: null }));
    expect(line()).not.toBeNull();
    await click(undo());
    expect(held).toEqual({ url: 'https://vimeo.com/1', title: 'Nýr titill', still: image(A) });
  });
});

describe('a reference', () => {
  const field = (value: unknown, onChange: (value: unknown) => void) => <ReferenceField id="field-x" label="Tengdur viðburður" required={false} to={['event']} value={value} onChange={onChange} />;
  const ref = { _ref: A, _kind: 'entry' };

  it('names the entry that was taken out, puts it back, and the focus stays on the card', async () => {
    await show(ref, field);
    await until(() => expect(container.querySelector('#field-x')?.textContent).toContain('Tónleikar'));
    await click(button(`${t.editor.cards.words.remove}: Tengdur viðburður`)!);
    expect(held).toBeUndefined();
    expect(line()?.textContent).toContain(removedLine('Tónleikar'));
    expect(document.activeElement?.id).toBe('field-x');
    await click(undo());
    expect(held).toEqual(ref);
    expect(line()).toBeNull();
    expect(document.activeElement?.id).toBe('field-x');
  });

  it('is gone once another entry is chosen', async () => {
    await show(ref, field);
    await until(() => expect(container.querySelector('#field-x')?.textContent).toContain('Tónleikar'));
    await click(button(`${t.editor.cards.words.remove}: Tengdur viðburður`)!);
    await act(async () => setHeld({ _ref: B, _kind: 'entry' }));
    expect(line()).toBeNull();
  });
});

describe('an image in a text', () => {
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const img = { type: 'image', attrs: { asset: { _ref: A, _kind: 'asset' }, alt: 'Hús', caption: 'Við sjóinn' } };
  const doc = { type: 'doc', content: [para('Fyrir'), img, para('Eftir')] };
  const field = (value: unknown, onChange: (value: unknown) => void) => <RichTextField id="field-body" label="Meginmál" required={false} images value={value} onChange={onChange} />;
  type TiptapElement = HTMLElement & { editor: import('@tiptap/react').Editor };
  const editorOf = () => (container.querySelector('.ProseMirror') as TiptapElement).editor;
  const select = async () => {
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    let pos = -1;
    editorOf().state.doc.descendants((node, at) => {
      if (node.type.name === 'image') pos = at;
    });
    await act(async () => editorOf().commands.setNodeSelection(pos));
    await until(() => expect(container.querySelector('[data-testid="field-body-image"]')).not.toBeNull());
  };
  const remove = () => [...container.querySelectorAll('[data-testid="field-body-image"] button')].find((b) => b.textContent === t.editor.image.remove)!;

  it("the toolbar's remove can be taken back: the document is exactly what it was, the image selected", async () => {
    await show(doc, field);
    await select();
    await click(remove());
    expect((held as typeof doc).content.map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(line()?.textContent).toContain(removedLine(t.editor.resolve.image));
    await click(undo());
    expect(held).toEqual(doc);
    expect(line()).toBeNull();
    expect(container.querySelector('[data-testid="field-body-image"]')).not.toBeNull();
  });

  it('is gone as soon as the text changes again, and then changes nothing', async () => {
    await show(doc, field);
    await select();
    await click(remove());
    const stale = undo();
    await act(async () => editorOf().commands.insertContentAt(1, 'Nýtt '));
    expect(line()).toBeNull();
    const typed = held;
    await click(stale);
    expect(held).toEqual(typed);
  });
});
