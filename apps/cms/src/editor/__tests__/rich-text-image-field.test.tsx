// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

// The rich-text field's image control (LABAK stage 3, E5 option a): a field with the `images` option
// inserts, replaces and removes images through the library's picker, and edits this use's alt text;
// a field without it is exactly the field it was before.

const actions = vi.hoisted(() => ({
  registerAssetAction: vi.fn(),
  updateAssetAction: vi.fn(),
  pickerFilesAction: vi.fn(),
  ensureThumbnailAction: vi.fn(),
}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => actions);
// Previews come from the tenant's previews route, through the loader (never a server action).
const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/editor/media/preview-loader', () => loader);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));

const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { richTextDocSchema } = await import('@litljomi/rich-text');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const r = t.editor.richText;
/** Today's toolbar, before the images option existed. */
const TODAY = [r.bold, r.italic, r.heading2, r.heading3, r.bulletList, r.orderedList, r.blockquote, r.hardBreak, r.link];

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const img = (ref: string, alt: string, caption?: string) => ({
  type: 'image',
  attrs: { asset: { _ref: ref, _kind: 'asset' }, alt, ...(caption === undefined ? {} : { caption }) },
});
const pickerFile = (id: string, defaultAlt: string | null, caption: string | null = null) => ({ id, filename: `${id.slice(-2)}.jpg`, defaultAlt, caption, width: 10, height: 10, bytes: 10, thumbUrl: null });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  loader.loadAssetPreview.mockImplementation(async (_slug: string, id: string) => ({
    ok: true,
    url: `http://127.0.0.1:54321/storage/v1/object/sign/media-private/${id}`,
    thumbnail: true,
    defaultAlt: id === A ? 'Sjálfgefinn A' : 'Sjálfgefinn B',
    caption: id === A ? 'Jón Jónsson, formaður' : null,
    focalX: null,
    focalY: null,
  }));
  actions.ensureThumbnailAction.mockResolvedValue({ ok: false, code: 'error' });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
const field = { id: 'field-x', label: 'Reitur', required: false };
type TiptapElement = HTMLElement & { editor: import('@tiptap/react').Editor };
const editorOf = () => (container.querySelector('.ProseMirror') as TiptapElement).editor;
const toolbarLabels = () => [...container.querySelector('[role="toolbar"]')!.querySelectorAll('.rt-group button')].map((b) => b.getAttribute('aria-label'));
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === text || b.textContent === text);
const saved = (onChange: ReturnType<typeof vi.fn>) => {
  const doc = onChange.mock.lastCall?.[0];
  const parsed = richTextDocSchema.safeParse(doc);
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  return parsed.data!.content;
};

async function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Opens the picker with `opener`, chooses its first file and confirms. */
async function choose(opener: HTMLElement) {
  await act(async () => opener.click());
  const dialog = document.querySelector('dialog')!;
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!.split(' ')[1]!)!.textContent).toBe('Reitur');
  await until(() => expect(dialog.querySelector('[role="option"]')).not.toBeNull());
  await act(async () => dialog.querySelector<HTMLElement>('[role="option"]')!.click());
  await act(async () => dialog.querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
  await until(() => expect(document.querySelector('dialog')).toBeNull());
}

describe('RichTextField without the images option', () => {
  it("shows today's toolbar, with no image button, and an imported image as before, with no controls", async () => {
    const onChange = vi.fn();
    await render(<RichTextField {...field} value={{ type: 'doc', content: [para('a'), img(A, 'Brauð'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('[role="toolbar"]')).not.toBeNull());
    expect(toolbarLabels()).toEqual(TODAY);
    expect(button(r.image)).toBeUndefined();
    // The image is the v1 node's own rendering: no thumbnail is asked for.
    const shown = container.querySelector('.ProseMirror img')!;
    expect(shown.getAttribute('data-asset')).toBe(A);
    expect(shown.hasAttribute('src')).toBe(false);
    expect(container.querySelector('.rt-img')).toBeNull();
    expect(loader.loadAssetPreview).not.toHaveBeenCalled();
    // Selected, it has no alt text, replace or remove.
    await act(async () => void editorOf().commands.setNodeSelection(3));
    expect(container.querySelector('[data-testid="field-x-image"]')).toBeNull();
  });

  it('is the same with images={false}', async () => {
    await render(<RichTextField {...field} images={false} value={undefined} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('[role="toolbar"]')).not.toBeNull());
    expect(toolbarLabels()).toEqual(TODAY);
  });
});

describe('RichTextField with the images option', () => {
  // Safari gives a text that takes the focus a caret at its start, a moment after the editor's own
  // selection (`focusText`): after an image is taken out, and after it is put back.
  it('removing an image and taking that back keep the selection where a stray caret jumps to the start', async () => {
    // jsdom lays nothing out: the focus scrolls the caret into view, which measures it.
    const noRect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getBoundingClientRect ??= () => noRect;
    Range.prototype.getClientRects ??= () => Object.assign([noRect], { item: () => noRect }) as unknown as DOMRectList;
    const { TextSelection } = await import('@tiptap/pm/state');
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Brauð'), para('b')] }} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    const at = () => [editorOf().state.selection.from, editorOf().state.selection.to];
    // Right after the focus, before the first frame: with a timer, a busy machine made the jump later than the moment it is watched for.
    const jumpToStart = () => queueMicrotask(() => editorOf().view.dispatch(editorOf().state.tr.setSelection(TextSelection.create(editorOf().state.doc, 1))));
    const frames = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 200))));

    await act(async () => void editorOf().commands.setNodeSelection(3));
    let left!: number[];
    await act(async () => {
      button(t.editor.image.remove)!.click();
      left = at();
      jumpToStart();
    });
    await frames();
    expect(left).not.toEqual([1, 1]);
    expect(at()).toEqual(left);

    await act(async () => {
      button(t.editor.list.undo)!.click();
      jumpToStart();
    });
    await frames();
    expect(at()).toEqual([3, 4]);
  });

  it('a paste the alt text or caption had no room for is said of that image only', async () => {
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, ''), img(B, ''), para('b')] }} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    const lost = (what: 'alt' | 'caption') => container.querySelector(`[data-testid="field-x-image-${what}-lost"]`);
    const paste = async (what: 'alt' | 'caption') => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'x'.repeat(1001) } });
      await act(async () => container.querySelector(`#field-x-image-${what}`)!.dispatchEvent(event));
    };
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await paste('alt');
    await paste('caption');
    expect([lost('alt'), lost('caption')]).not.toContain(null);
    await act(async () => void editorOf().commands.setNodeSelection(4));
    expect([lost('alt'), lost('caption')]).toEqual([null, null]);
    // Nor does it come back with the first.
    await act(async () => void editorOf().commands.setNodeSelection(3));
    expect([lost('alt'), lost('caption')]).toEqual([null, null]);
  });

  it("adds the image button after today's toolbar", async () => {
    await render(<RichTextField {...field} images value={undefined} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('[role="toolbar"]')).not.toBeNull());
    expect(toolbarLabels()).toEqual([...TODAY, r.image]);
    expect(button(r.image)?.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('shows an image in the text by its thumbnail, with its alt text', async () => {
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Brauð'), para('b')] }} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('.rt-img img')).not.toBeNull());
    const shown = container.querySelector('.rt-img img')!;
    expect(shown.getAttribute('src')).toBe(`http://127.0.0.1:54321/storage/v1/object/sign/media-private/${A}`);
    expect(shown.getAttribute('alt')).toBe('Brauð');
    expect(loader.loadAssetPreview).toHaveBeenCalledWith('acme', A);
  });

  it("inserts the chosen file at the cursor with its default alt text, and shows that alt text, replace and remove", async () => {
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(A, 'Rúgbrauð')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('Fyrir eftir')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setTextSelection(7));
    await choose(button(r.image)!);
    expect(actions.pickerFilesAction).toHaveBeenCalledWith(TENANT.slug, '', 1, 'image', null);
    expect(saved(onChange)).toEqual([para('Fyrir '), img(A, 'Rúgbrauð'), para('eftir')]);
    const panel = container.querySelector('[data-testid="field-x-image"]')!;
    expect(panel.querySelector<HTMLInputElement>('#field-x-image-alt')!.value).toBe('Rúgbrauð');
    expect(panel.querySelector('label')!.textContent).toContain(t.editor.image.alt);
    expect([...panel.querySelectorAll('button')].map((b) => b.textContent)).toEqual([t.editor.image.replace, t.editor.image.remove]);
    // The file has no caption of its own: neither has this use.
    expect(panel.querySelector<HTMLInputElement>('#field-x-image-caption')!.value).toBe('');
    expect(container.querySelector('.rt-cap')).toBeNull();
  });

  // MD-06: the caption the format carries, for one use of an image.
  describe('captions', () => {
    const caption = () => container.querySelector<HTMLInputElement>('#field-x-image-caption')!;
    const mount = async (content: unknown[]) => {
      const onChange = vi.fn();
      await render(<RichTextField {...field} images value={{ type: 'doc', content }} onChange={onChange} />);
      await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
      return onChange;
    };

    it("a selected image's controls have its caption beside its alt text, named, and it stands under the image in the text", async () => {
      await mount([para('a'), img(A, 'Brauð', 'Bakað í morgun'), para('b')]);
      expect(container.querySelector('.rt-img .rt-cap')!.textContent).toBe('Bakað í morgun');
      await act(async () => void editorOf().commands.setNodeSelection(3));
      expect(caption().value).toBe('Bakað í morgun');
      expect(caption().closest('label')!.textContent).toBe(t.editor.image.caption);
      expect(caption().maxLength).toBe(1000);
      expect([...container.querySelectorAll('[data-testid="field-x-image"] label')].map((label) => label.textContent)).toEqual([t.editor.image.alt, t.editor.image.caption]);
    });

    it('sets a caption on an image that had none, leaving its alt text, and shows it under the image', async () => {
      const onChange = await mount([para('a'), img(A, 'Brauð'), para('b')]);
      expect(container.querySelector('.rt-cap')).toBeNull();
      await act(async () => void editorOf().commands.setNodeSelection(3));
      await type(caption(), 'Rúgbrauð úr ofninum');
      expect(saved(onChange)[1]).toEqual(img(A, 'Brauð', 'Rúgbrauð úr ofninum'));
      expect(caption().value).toBe('Rúgbrauð úr ofninum');
      await until(() => expect(container.querySelector('.rt-img .rt-cap')?.textContent).toBe('Rúgbrauð úr ofninum'));
      // The image is still the one selected, with its controls.
      expect(container.querySelector<HTMLInputElement>('#field-x-image-alt')!.value).toBe('Brauð');
    });

    it('changes a caption, and takes it away when it is emptied: the saved image then has none', async () => {
      const onChange = await mount([para('a'), img(A, 'Brauð', 'Gamall'), para('b')]);
      await act(async () => void editorOf().commands.setNodeSelection(3));
      await type(caption(), 'Nýr');
      expect(saved(onChange)[1]).toEqual(img(A, 'Brauð', 'Nýr'));
      await type(caption(), '');
      expect(saved(onChange)[1]).toEqual(img(A, 'Brauð'));
      expect(JSON.stringify(onChange.mock.lastCall?.[0])).not.toContain('caption');
      await until(() => expect(container.querySelector('.rt-cap')).toBeNull());
    });

    it("an image chosen from the library starts from the file's own caption, which is this use's to change", async () => {
      actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(A, 'Rúgbrauð', 'Úr safninu')] });
      const onChange = await mount([para('Fyrir eftir')]);
      await act(async () => void editorOf().commands.setTextSelection(7));
      await choose(button(r.image)!);
      expect(saved(onChange)).toEqual([para('Fyrir '), img(A, 'Rúgbrauð', 'Úr safninu'), para('eftir')]);
      expect(caption().value).toBe('Úr safninu');
      await type(caption(), 'Mín orð');
      expect(saved(onChange)[1]).toEqual(img(A, 'Rúgbrauð', 'Mín orð'));
      // Nothing is written to the file.
      expect(actions.updateAssetAction).not.toHaveBeenCalled();
    });

    // The caption follows the picture as the alt text does. File A's own caption is „Jón Jónsson, formaður“.
    it("a replaced image keeps a caption the editor wrote; one left as the previous file gave it, or empty, becomes the new file's", async () => {
      actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka', 'Kaka úr safninu')] });
      const onChange = await mount([para('a'), img(A, 'Minn texti', 'Mín orð'), img(A, 'Minn texti', 'Jón Jónsson, formaður'), img(A, 'Minn texti'), para('b')]);
      await act(async () => void editorOf().commands.setNodeSelection(3));
      await choose(button(t.editor.image.replace)!);
      await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Minn texti', 'Mín orð')));
      await act(async () => void editorOf().commands.setNodeSelection(4));
      await choose(button(t.editor.image.replace)!);
      await until(() => expect(saved(onChange)[2]).toEqual(img(B, 'Minn texti', 'Kaka úr safninu')));
      await act(async () => void editorOf().commands.setNodeSelection(5));
      await choose(button(t.editor.image.replace)!);
      await until(() => expect(saved(onChange)[3]).toEqual(img(B, 'Minn texti', 'Kaka úr safninu')));
    });

    it("the previous file's caption never stays under a new picture that has none", async () => {
      actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka')] });
      const onChange = await mount([para('a'), img(A, 'Minn texti', 'Jón Jónsson, formaður'), para('b')]);
      await act(async () => void editorOf().commands.setNodeSelection(3));
      await choose(button(t.editor.image.replace)!);
      await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Minn texti')));
      expect(JSON.stringify(onChange.mock.lastCall?.[0])).not.toContain('Jón');
      await until(() => expect(container.querySelector('.rt-cap')).toBeNull());
      expect(caption().value).toBe('');
    });

    it("a caption is kept when the previous file's own cannot be read", async () => {
      loader.loadAssetPreview.mockResolvedValue({ ok: false, code: 'error' });
      actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka')] });
      const onChange = await mount([para('a'), img(A, 'Minn texti', 'Jón Jónsson, formaður'), para('b')]);
      await act(async () => void editorOf().commands.setNodeSelection(3));
      await choose(button(t.editor.image.replace)!);
      await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Minn texti', 'Jón Jónsson, formaður')));
    });

    it('a field without the images option has no caption control', async () => {
      await render(<RichTextField {...field} value={{ type: 'doc', content: [para('a'), img(A, 'Brauð', 'Texti'), para('b')] }} onChange={vi.fn()} />);
      await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
      await act(async () => void editorOf().commands.setNodeSelection(3));
      expect(container.querySelector('#field-x-image-caption')).toBeNull();
      expect(container.querySelector('.rt-cap')).toBeNull();
    });
  });

  it("edits this use's alt text, and keeps the caption as stored", async () => {
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Brauð', 'Myndatexti'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await type(container.querySelector<HTMLInputElement>('#field-x-image-alt')!, 'Brauð á borði');
    expect(saved(onChange)[1]).toEqual(img(A, 'Brauð á borði', 'Myndatexti'));
    expect(container.querySelector<HTMLInputElement>('#field-x-image-alt')!.value).toBe('Brauð á borði');
    expect(container.querySelector<HTMLInputElement>('#field-x-image-alt')!.maxLength).toBe(1000);
  });

  it("replaces the image: an alt text left as the file's default becomes the new file's", async () => {
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka á diski')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Sjálfgefinn A', 'C'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await choose(button(t.editor.image.replace)!);
    await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Kaka á diski', 'C')));
    expect(container.querySelector<HTMLInputElement>('#field-x-image-alt')!.value).toBe('Kaka á diski');
  });

  it("replaces the image confirmed before the previous file's preview has loaded: its default still becomes the new file's", async () => {
    // The previous file's preview answers only after the choice is confirmed.
    let answer: (value: unknown) => void = () => {};
    loader.loadAssetPreview.mockImplementation((_slug: string, id: string) =>
      id === A
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve({ ok: true, url: 'http://127.0.0.1:54321/b', thumbnail: true, defaultAlt: 'Kaka á diski', focalX: null, focalY: null }),
    );
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka á diski')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Sjálfgefinn A', 'C'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await choose(button(t.editor.image.replace)!);
    // Not replaced yet, and never with the old default.
    expect(JSON.stringify(onChange.mock.calls)).not.toContain(B);
    await act(async () => answer({ ok: true, url: 'http://127.0.0.1:54321/a', thumbnail: true, defaultAlt: 'Sjálfgefinn A', focalX: null, focalY: null }));
    await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Kaka á diski', 'C')));
  });

  it("replaces the image with the alt text typed in the picker's pane", async () => {
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka á diski')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Minn texti'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await act(async () => button(t.editor.image.replace)!.click());
    const dialog = document.querySelector('dialog')!;
    await until(() => expect(dialog.querySelector('[role="option"]')).not.toBeNull());
    await act(async () => dialog.querySelector<HTMLElement>('[role="option"]')!.click());
    const alt = dialog.querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!;
    expect(alt.value).toBe('Minn texti');
    await type(alt, 'Kaka á bláum diski');
    await act(async () => dialog.querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Kaka á bláum diski')));
  });

  it('replaces an image kept as decoration: an alt text emptied in the pane stays empty', async () => {
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka á diski')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, ''), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await act(async () => button(t.editor.image.replace)!.click());
    const dialog = document.querySelector('dialog')!;
    await until(() => expect(dialog.querySelector('[role="option"]')).not.toBeNull());
    await act(async () => dialog.querySelector<HTMLElement>('[role="option"]')!.click());
    const alt = dialog.querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!;
    expect(alt.value).toBe('Kaka á diski');
    await type(alt, '');
    await act(async () => dialog.querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    await until(() => expect(saved(onChange)[1]).toEqual(img(B, '')));
  });

  it('replaces the image: an alt text the editor wrote is kept', async () => {
    actions.pickerFilesAction.mockResolvedValue({ ok: true, hasMore: false, files: [pickerFile(B, 'Kaka á diski')] });
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'Minn texti'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await choose(button(t.editor.image.replace)!);
    await until(() => expect(saved(onChange)[1]).toEqual(img(B, 'Minn texti')));
  });

  it('removes the selected image with the remove button', async () => {
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'x'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await act(async () => button(t.editor.image.remove)!.click());
    expect(saved(onChange)).toEqual([para('a'), para('b')]);
    expect(container.querySelector('[data-testid="field-x-image"]')).toBeNull();
  });

  it.each(['Backspace', 'Delete'])('removes the selected image with %s', async (key) => {
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={{ type: 'doc', content: [para('a'), img(A, 'x'), para('b')] }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await act(async () => void editorOf().commands.setNodeSelection(3));
    await act(async () => void container.querySelector('.ProseMirror')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    expect(saved(onChange)).toEqual([para('a'), para('b')]);
  });

  it('still leaves a pasted image out, with the note', async () => {
    const onChange = vi.fn();
    await render(<RichTextField {...field} images value={undefined} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const data: Record<string, string> = { 'text/html': '<p>x</p><img src="https://example.com/a.jpg">', 'text/plain': 'x' };
    Object.defineProperty(event, 'clipboardData', { value: { types: Object.keys(data), getData: (k: string) => data[k] ?? '' } });
    await act(async () => void container.querySelector('.ProseMirror')!.dispatchEvent(event));
    expect(container.querySelector('[data-testid="field-x-paste-note"]')?.textContent).toBe(r.droppedImages);
    expect(JSON.stringify(onChange.mock.lastCall?.[0])).not.toContain('image');
  });
});

// Clicking into a stored document that ends with an image (or any block but a paragraph) made the
// editor save a draft with an empty paragraph after it, so the entry read „Óbirtar breytingar"
// though nothing had changed (found 2026-11-23). StarterKit's trailing-node plugin adds that
// paragraph on the first transaction after the document loads, a focus or a click included.
describe('RichTextField: a document that does not end with a paragraph', () => {
  const heading = (text: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
  const list = (text: string) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [para(text)] }] });
  const quote = (text: string) => ({ type: 'blockquote', content: [para(text)] });
  const endings = [
    ['an image', img(A, 'Brauð')],
    ['a heading', heading('Fyrirsögn')],
    ['a list', list('Liður')],
    ['a quote', quote('Tilvitnun')],
  ] as const;
  /** Focuses the text and puts the cursor in it, as a click does, without typing. */
  const clickInto = async (pos: 'start' | 'end') =>
    act(async () => {
      editorOf().view.dom.focus();
      // No scroll: jsdom has no Range.getClientRects, and ProseMirror's scroll-into-view would throw
      // after the test (an unhandled error that fails the run in CI).
      editorOf().commands.focus(pos, { scrollIntoView: false });
    });
  const mount = async (images: boolean, content: unknown[], onChange: ReturnType<typeof vi.fn>) => {
    await render(<RichTextField {...field} images={images} value={{ type: 'doc', content }} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
  };

  for (const images of [false, true]) {
    for (const [name, last] of endings) {
      it(`saves nothing when a document that ends with ${name} is clicked into without typing (images ${images ? 'on' : 'off'})`, async () => {
        const onChange = vi.fn();
        await mount(images, [para('Texti'), last], onChange);
        await clickInto('start');
        await clickInto('end');
        // The editor shows the paragraph after the block as before, so the cursor can go there…
        expect(editorOf().state.doc.lastChild?.type.name).toBe('paragraph');
        expect(editorOf().state.doc.lastChild?.content.size).toBe(0);
        // …but it is not a change of the stored document.
        expect(onChange).not.toHaveBeenCalled();
      });
    }

    it(`saves text typed after an image at the end (images ${images ? 'on' : 'off'})`, async () => {
      const onChange = vi.fn();
      await mount(images, [para('Texti'), img(A, 'Brauð')], onChange);
      await clickInto('end');
      await act(async () => void editorOf().commands.insertContent('Meira'));
      expect(saved(onChange)).toEqual([para('Texti'), img(A, 'Brauð'), para('Meira')]);
    });

    it(`saves text typed before an image at the end, with the paragraph after it (images ${images ? 'on' : 'off'})`, async () => {
      const onChange = vi.fn();
      await mount(images, [para('Texti'), img(A, 'Brauð')], onChange);
      await clickInto('start');
      await act(async () => void editorOf().commands.insertContent('Nýr '));
      expect(saved(onChange)).toEqual([para('Nýr Texti'), img(A, 'Brauð'), { type: 'paragraph' }]);
    });

    it(`saves an empty paragraph added after an image with Enter, and the text typed in it (images ${images ? 'on' : 'off'})`, async () => {
      const onChange = vi.fn();
      await mount(images, [para('Texti'), img(A, 'Brauð')], onChange);
      await clickInto('end');
      await act(async () => void editorOf().commands.enter());
      expect(saved(onChange)).toEqual([para('Texti'), img(A, 'Brauð'), { type: 'paragraph' }, { type: 'paragraph' }]);
      await act(async () => void editorOf().commands.insertContent('Ný'));
      expect(saved(onChange)).toEqual([para('Texti'), img(A, 'Brauð'), { type: 'paragraph' }, para('Ný')]);
    });
  }

  it('saves nothing when a document that ends with text is clicked into, and saves what is typed', async () => {
    const onChange = vi.fn();
    await mount(false, [img(A, 'Brauð'), para('Texti')], onChange);
    await clickInto('end');
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => void editorOf().commands.insertContent(' meira'));
    expect(saved(onChange)).toEqual([img(A, 'Brauð'), para('Texti meira')]);
  });

  it('saves an empty paragraph added at the end of text with Enter, and the text typed in it', async () => {
    const onChange = vi.fn();
    await mount(false, [para('Texti')], onChange);
    await clickInto('end');
    await act(async () => void editorOf().commands.enter());
    expect(saved(onChange)).toEqual([para('Texti'), { type: 'paragraph' }]);
    await act(async () => void editorOf().commands.insertContent('Ný'));
    expect(saved(onChange)).toEqual([para('Texti'), para('Ný')]);
  });
});
