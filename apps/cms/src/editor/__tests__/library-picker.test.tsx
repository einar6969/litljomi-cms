// @vitest-environment jsdom
// Media library L6 (docs-1.0:docs/plans/media-library.md sections 6.3 and 6.4) and Phase C's M2: the
// library in pick mode, a ui/Dialog over the form, with counted tabs and the pane's alt text. It lists the tenant's images newest first, searches them, selects
// one or many in the order chosen, uploads inside the dialog (the uploads arrive selected), and is
// worked with the keyboard: one tab stop, the arrow keys, Space to select, Enter to confirm.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const mocks = vi.hoisted(() => ({
  pickerFilesAction: vi.fn(),
  registerAssetAction: vi.fn(),
  ensureThumbnailAction: vi.fn(),
  uploadWithProgress: vi.fn(),
}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => mocks);
const reports = vi.hoisted(() => ({ reportUploadRejected: vi.fn(), reportPublishRefused: vi.fn(), reportPageError: vi.fn() }));
vi.mock('../report-friction', () => reports);
const identical = vi.hoisted(() => ({ hashOf: vi.fn(async (): Promise<string | null> => null), identicalFile: vi.fn(async (): Promise<unknown> => null) }));
vi.mock('../media/identical', () => identical);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('../upload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../upload')>()), uploadWithProgress: mocks.uploadWithProgress }));

const { LibraryPicker } = await import('../media/LibraryPicker');
const { EditorTenantProvider } = await import('../form/tenant-context');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the element but not its modal behaviour.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const file = (n: number, o: Record<string, unknown> = {}) => ({
  id: id(n),
  filename: `mynd-${n}.jpg`,
  defaultAlt: n === 2 ? 'Önnur mynd' : null,
  width: 800,
  height: 600,
  bytes: 61_952,
  thumbUrl: `http://127.0.0.1:54321/storage/v1/object/sign/media-private/t${n}?token=t`,
  ...o,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1), file(2), file(3)], hasMore: false });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

const render = async (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
// The dialog is rendered into document.body, outside the form.
const dialog = () => document.querySelector<HTMLDialogElement>('dialog')!;
const options = () => [...dialog().querySelectorAll<HTMLElement>('[role="option"]')];
const button = (name: string) => [...dialog().querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name);
const press = async (el: HTMLElement, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

async function open(mode: 'one' | 'many', onPick = vi.fn(), onClose = vi.fn()) {
  await render(<LibraryPicker mode={mode} fieldLabel="Myndir" onPick={onPick} onClose={onClose} />);
  await until(() => expect(options()).toHaveLength(3));
  return { onPick, onClose };
}

async function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('LibraryPicker', () => {
  it('in document mode is titled and confirms „Velja skjal“; in image mode the button stays „Velja mynd“', async () => {
    await render(<LibraryPicker mode="one" kind="document" fieldLabel="Texti" onPick={vi.fn()} onClose={vi.fn()} />);
    await until(() => expect(options()).toHaveLength(3));
    expect(dialog().querySelector('h2')!.textContent).toBe(t.editor.richText.pickFile);
    expect(dialog().querySelector('[data-testid="picker-confirm"]')!.textContent).toBe('Velja skjal');
    expect(mocks.pickerFilesAction).toHaveBeenCalledWith(TENANT.slug, '', 1, 'document', null);
  });

  it("opens as a modal dialog outside the form, titled for its mode and naming the field, and lists the tenant's images", async () => {
    await open('many');
    expect(dialog().open).toBe(true);
    expect(container.contains(dialog())).toBe(false);
    const [titleId, fieldId] = dialog().getAttribute('aria-labelledby')!.split(' ');
    expect(document.getElementById(titleId!)!.textContent).toBe(t.picker.titleMany);
    expect(document.getElementById(fieldId!)!.textContent).toBe('Myndir');
    expect(mocks.pickerFilesAction).toHaveBeenCalledWith(TENANT.slug, '', 1, 'image', null);
    // Each file is an option named by its file name and alt text; its thumbnail is decorative.
    expect(options().map((o) => o.getAttribute('aria-label'))).toEqual(['mynd-1.jpg', 'mynd-2.jpg, Önnur mynd', 'mynd-3.jpg']);
    expect(options()[0]!.querySelector('img')!.getAttribute('alt')).toBe('');
    expect(dialog().querySelector('[role="listbox"]')!.getAttribute('aria-multiselectable')).toBe('true');
  });

  it('is titled for one image in one-file mode', async () => {
    await open('one');
    const [titleId] = dialog().getAttribute('aria-labelledby')!.split(' ');
    expect(document.getElementById(titleId!)!.textContent).toBe(t.picker.titleOne);
    expect(dialog().querySelector('[role="listbox"]')!.hasAttribute('aria-multiselectable')).toBe(false);
  });

  it('selects several in the order chosen, announces the count and hands them over in that order with their default alt text', async () => {
    const { onPick, onClose } = await open('many');
    const confirm = () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!;
    expect(confirm().disabled).toBe(true);
    for (const n of [3, 1, 2]) await act(async () => options()[n - 1]!.click());
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['true', 'true', 'true']);
    expect(dialog().querySelector('[data-testid="picker-count"]')!.textContent).toBe(t.picker.selectedMany.replace('{n}', '3'));
    expect(dialog().querySelector('[data-testid="picker-count"]')!.getAttribute('aria-live')).toBe('polite');
    expect(confirm().textContent).toBe(t.picker.confirmMany.replace('{n}', '3'));
    // A selected file not in the pane comes into it first; clicked again, it leaves the selection.
    await act(async () => options()[0]!.click());
    expect(dialog().querySelector('[data-testid="picker-count"]')!.textContent).toBe(t.picker.selectedMany.replace('{n}', '3'));
    await act(async () => options()[0]!.click());
    expect(dialog().querySelector('[data-testid="picker-count"]')!.textContent).toBe(t.picker.selectedMany.replace('{n}', '2'));
    await act(async () => options()[0]!.click());
    await act(async () => confirm().click());
    expect(onPick).toHaveBeenCalledWith([
      { id: id(3), defaultAlt: null, alt: '' },
      { id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur mynd' },
      { id: id(1), defaultAlt: null, alt: '' },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('holds one file in one-file mode', async () => {
    const { onPick } = await open('one');
    await act(async () => options()[0]!.click());
    await act(async () => options()[1]!.click());
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(dialog().querySelector('[data-testid="picker-confirm"]')!.textContent).toBe(t.picker.confirmOne);
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur mynd' }]);
  });

  // MD-06: an image put into a text starts from the file's own caption.
  it("hands over an image's own caption where it has one, and none where it has none", async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1, { caption: 'Bakað í morgun' }), file(2, { caption: null }), file(3, { caption: '' })], hasMore: false });
    const { onPick } = await open('many');
    for (const n of [1, 2, 3]) await act(async () => options()[n - 1]!.click());
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([
      { id: id(1), defaultAlt: null, alt: '', caption: 'Bakað í morgun' },
      { id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur mynd' },
      { id: id(3), defaultAlt: null, alt: '' },
    ]);
  });

  it('a document is handed over by its file name, with no caption', async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1, { caption: 'Texti skjals' })], hasMore: false });
    const onPick = vi.fn();
    await render(<LibraryPicker mode="one" kind="document" fieldLabel="Texti" onPick={onPick} onClose={vi.fn()} />);
    await until(() => expect(options()).toHaveLength(1));
    await act(async () => options()[0]!.click());
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: id(1), defaultAlt: null, filename: 'mynd-1.jpg' }]);
  });

  it('is one tab stop worked with the keyboard: arrows move, Space selects, Enter confirms', async () => {
    const { onPick } = await open('many');
    expect(options().map((o) => o.tabIndex)).toEqual([0, -1, -1]);
    options()[0]!.focus();
    await press(options()[0]!, 'ArrowRight');
    expect(document.activeElement).toBe(options()[1]);
    expect(options().map((o) => o.tabIndex)).toEqual([-1, 0, -1]);
    await press(options()[1]!, ' ');
    await press(options()[1]!, 'End');
    expect(document.activeElement).toBe(options()[2]);
    await press(options()[2]!, ' ');
    await press(options()[2]!, 'Enter');
    expect(onPick).toHaveBeenCalledWith([
      { id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur mynd' },
      { id: id(3), defaultAlt: null, alt: '' },
    ]);
  });

  it('picks the focused file with Enter in one-file mode', async () => {
    const { onPick } = await open('one');
    options()[0]!.focus();
    await press(options()[0]!, 'ArrowRight');
    await press(options()[1]!, 'Enter');
    expect(onPick).toHaveBeenCalledWith([{ id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur mynd' }]);
  });

  it('searches, says when nothing matches, and clears the search', async () => {
    await open('one');
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [], hasMore: false });
    const search = dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(search.labels?.[0]?.textContent).toBe(t.library.search);
    await type(search, 'brauð');
    await act(async () => search.form!.requestSubmit());
    await until(() => expect(dialog().textContent).toContain(t.library.none));
    expect(mocks.pickerFilesAction).toHaveBeenLastCalledWith(TENANT.slug, 'brauð', 1, 'image', null);
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1)], hasMore: false });
    await act(async () => button(t.entries.filter.clear)!.click());
    await until(() => expect(options()).toHaveLength(1));
    expect(mocks.pickerFilesAction).toHaveBeenLastCalledWith(TENANT.slug, '', 1, 'image', null);
  });

  it('shows the empty library with its sentence', async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [], hasMore: false });
    await render(<LibraryPicker mode="one" fieldLabel="Mynd" onPick={vi.fn()} onClose={vi.fn()} />);
    await until(() => expect(dialog().textContent).toContain(t.picker.empty));
  });

  it('loads the next page with "Sýna fleiri", keeping the selection', async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1), file(2), file(3)], hasMore: true });
    await open('many');
    await act(async () => options()[1]!.click());
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1), file(2), file(3), file(4)], hasMore: false });
    await act(async () => button(t.library.more)!.click());
    await until(() => expect(options()).toHaveLength(4));
    expect(mocks.pickerFilesAction).toHaveBeenLastCalledWith(TENANT.slug, '', 2, 'image', null);
    expect(options()[1]!.getAttribute('aria-selected')).toBe('true');
    expect(button(t.library.more)).toBeUndefined();
  });

  it('says so when the files cannot be loaded, and tries again; a lost session is named as such', async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: false, code: 'error' });
    await render(<LibraryPicker mode="one" fieldLabel="Mynd" onPick={vi.fn()} onClose={vi.fn()} />);
    await until(() => expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(t.picker.loadError));
    mocks.pickerFilesAction.mockResolvedValue({ ok: false, code: 'auth' });
    await act(async () => button(t.editor.retry)!.click());
    await until(() => expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(t.editor.signedOut));
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1)], hasMore: false });
    await act(async () => button(t.editor.retry)!.click());
    await until(() => expect(options()).toHaveLength(1));
  });

  it('uploads inside the dialog: the files arrive selected, in the order chosen, and the list shows them', async () => {
    const { onPick } = await open('many');
    await act(async () => options()[0]!.click());
    mocks.uploadWithProgress.mockResolvedValue('ok');
    // The second file's registration answers first: the selection still follows the order chosen.
    let releaseFirst: () => void = () => {};
    mocks.registerAssetAction.mockImplementation(
      (_slug: string, assetId: string, _path: string, filename: string) =>
        new Promise((resolve) => {
          if (filename === 'fyrri.png') releaseFirst = () => resolve({ ok: true, assetId });
          else resolve({ ok: true, assetId });
        }),
    );
    const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('image/jpeg,image/png,image/webp');
    const png = (name: string) => new File([new Uint8Array(64)], name, { type: 'image/png' });
    Object.defineProperty(input, 'files', { configurable: true, value: [png('Fyrri.png'), png('Seinni.png')] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await until(() => expect(mocks.registerAssetAction).toHaveBeenCalledTimes(2));
    mocks.pickerFilesAction.mockClear();
    await act(async () => releaseFirst());
    await until(() => expect(mocks.pickerFilesAction).toHaveBeenCalledWith(TENANT.slug, '', 1, 'image', null));
    expect(dialog().querySelector('[data-testid="upload-summary"]')!.textContent).toBe(t.upload.resultMany.replace('{n}', '2'));
    const [first, second] = mocks.registerAssetAction.mock.calls.map((c) => c[1] as string);
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([
      { id: id(1), defaultAlt: null, alt: '' },
      { id: first, defaultAlt: null, alt: '' },
      { id: second, defaultAlt: null, alt: '' },
    ]);
  });

  it('takes the file the library already has in place of the same one chosen for upload (SI-09)', async () => {
    const { onPick } = await open('one');
    mocks.uploadWithProgress.mockClear();
    identical.hashOf.mockResolvedValueOnce('h');
    identical.identicalFile.mockResolvedValueOnce(file(99, { defaultAlt: 'Úr safninu' }));
    const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    const use = () => [...dialog().querySelectorAll('button')].find((b) => b.textContent === t.upload.use);
    await until(() => expect(use()).toBeDefined());
    await act(async () => use()!.click());
    expect(use()).toBeUndefined();
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: id(99), defaultAlt: 'Úr safninu', alt: 'Úr safninu' }]);
    expect(mocks.uploadWithProgress).not.toHaveBeenCalled();
  });

  describe('a pasted picture (MD-08)', () => {
    const paste = async (files: File[], target: EventTarget = document.body, types: string[] = ['Files']) => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { files, types } });
      await act(async () => void target.dispatchEvent(event));
      return event;
    };
    const png = (name: string) => new File([new Uint8Array(64)], name, { type: 'image/png' });

    it('goes through the dialog\'s own upload and arrives selected', async () => {
      const { onPick } = await open('one');
      mocks.uploadWithProgress.mockResolvedValue('ok');
      mocks.registerAssetAction.mockImplementation(async (_slug: string, assetId: string) => ({ ok: true, assetId }));
      options()[0]!.focus();
      const event = await paste([png('image.png'), png('onnur.png')]);
      expect(event.defaultPrevented).toBe(true);
      // One file in one-file mode, as from the chooser.
      await until(() => expect(mocks.registerAssetAction).toHaveBeenCalledTimes(1));
      expect(mocks.registerAssetAction.mock.calls[0]![3]).toBe('image.png');
      await until(() => expect(dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.disabled).toBe(false));
      await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
      expect(onPick).toHaveBeenCalledWith([{ id: mocks.registerAssetAction.mock.calls[0]![1], defaultAlt: null, alt: '' }]);
    });

    it('is taken in the search field, where the focus is as the picker opens, when the clipboard holds a picture and no text', async () => {
      await open('many');
      mocks.uploadWithProgress.mockResolvedValue('ok');
      mocks.registerAssetAction.mockImplementation(async (_slug: string, assetId: string) => ({ ok: true, assetId }));
      const search = dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.focus();
      expect((await paste([png('image.png')], search)).defaultPrevented).toBe(true);
      await until(() => expect(mocks.uploadWithProgress).toHaveBeenCalledTimes(1));
    });

    it('is left to the search field when the clipboard also holds text', async () => {
      await open('many');
      const search = dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.focus();
      expect((await paste([png('image.png')], search, ['Files', 'text/plain'])).defaultPrevented).toBe(false);
      expect(mocks.uploadWithProgress).not.toHaveBeenCalled();
    });

    it('is no longer heard once the dialog has closed', async () => {
      await open('many');
      await render(<></>);
      expect(document.querySelector('dialog')).toBeNull();
      expect((await paste([png('image.png')])).defaultPrevented).toBe(false);
      expect(mocks.uploadWithProgress).not.toHaveBeenCalled();
    });
  });

  it('takes one file to upload in one-file mode, and selects it', async () => {
    const { onPick } = await open('one');
    const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.multiple).toBe(false);
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockImplementation(async (_slug: string, assetId: string) => ({ ok: true, assetId }));
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(64)], 'a.png', { type: 'image/png' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await until(() => expect(mocks.registerAssetAction).toHaveBeenCalledTimes(1));
    await until(() => expect(dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.disabled).toBe(false));
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: mocks.registerAssetAction.mock.calls[0]![1], defaultAlt: null, alt: '' }]);
  });

  it("hands an uploaded picture over with its file's own alt text, also before a list that has it is read (decision 116.2)", async () => {
    const { onPick } = await open('one');
    const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockImplementation(async (_slug: string, assetId: string) => ({ ok: true, assetId, defaultAlt: 'Úr skránni' }));
    // The list is asked for again, and does not answer.
    mocks.pickerFilesAction.mockReturnValue(new Promise(() => {}));
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(64)], 'a.png', { type: 'image/png' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await until(() => expect(dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.disabled).toBe(false));
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: mocks.registerAssetAction.mock.calls[0]![1], defaultAlt: 'Úr skránni', alt: 'Úr skránni' }]);
  });

  it.each(['one', 'many'] as const)("on a phone, an upload that finishes while an image's details are open leaves them, the search and the typed text as they were (%s)", async (mode) => {
    const phone = vi.fn((query: string) => ({ matches: query === '(max-width: 767px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('matchMedia', phone);
    try {
      const { onPick } = await open(mode);
      let release!: () => void;
      mocks.uploadWithProgress.mockResolvedValue('ok');
      mocks.registerAssetAction.mockImplementation((_slug: string, assetId: string) => new Promise((resolve) => (release = () => resolve({ ok: true, assetId }))));
      const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(64)], 'ny.png', { type: 'image/png' })] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
      await until(() => expect(mocks.registerAssetAction).toHaveBeenCalledTimes(1));
      await act(async () => [...dialog().querySelectorAll<HTMLButtonElement>('button.tab')].at(-1)!.click());
      await until(() => expect(options()).toHaveLength(3));
      await act(async () => options()[0]!.click());
      await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-chosen"]')!.click());
      await type(dialog().querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!, 'Torgið');
      mocks.pickerFilesAction.mockClear();
      await act(async () => release());
      // Read again under the same tab; the same image is shown, with what was typed.
      await until(() => expect(mocks.pickerFilesAction).toHaveBeenCalledWith(TENANT.slug, '', 1, 'image', 'missing-alt'));
      expect(dialog().querySelector('[data-testid="picker-pane-name"]')!.textContent).toBe('mynd-1.jpg');
      expect(dialog().querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!.value).toBe('Torgið');
      // Back among the files the bar still says what is chosen.
      await act(async () => button(t.library.title)!.click());
      expect(dialog().querySelector('[data-testid="picker-chosen"]')).not.toBeNull();
      await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
      const uploaded = { id: mocks.registerAssetAction.mock.calls[0]![1], defaultAlt: null, alt: '' };
      expect(onPick).toHaveBeenCalledWith([{ id: id(1), defaultAlt: null, alt: 'Torgið' }, ...(mode === 'many' ? [uploaded] : [])]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names a refused upload on its row and selects nothing for it', async () => {
    await open('many');
    const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(8)], 'a.heic', { type: 'image/heic' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await until(() => expect(dialog().querySelector('li[data-state="failed"] [role="alert"]')?.textContent).toBe(t.editor.image.type));
    // Counted by the one word, with nothing of the file (SV-10).
    expect(reports.reportUploadRejected.mock.lastCall).toEqual(['type_heic']);
    expect(dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.disabled).toBe(true);
  });

  it('closes from its close button, and the dialog closing (Escape) closes it too', async () => {
    const { onClose, onPick } = await open('one');
    await act(async () => button(t.library.detail.close)!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => void dialog().dispatchEvent(new Event('close')));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('gives focus back to the button that opened it', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    await open('one');
    expect(document.activeElement).toBe(dialog().querySelector('input[type="search"]'));
    await act(async () => root.render(<EditorTenantProvider value={TENANT}>{null}</EditorTenantProvider>));
    expect(document.activeElement).toBe(opener);
  });

  it('offers counted tabs, and lists a tab\'s files through the action', async () => {
    mocks.pickerFilesAction.mockResolvedValue({ ok: true, files: [file(1), file(2), file(3)], hasMore: false, counts: { all: 3, unused: 1, 'missing-alt': 2 } });
    await open('one');
    const tabs = [...dialog().querySelectorAll<HTMLButtonElement>('button.tab')];
    expect(tabs.map((b) => b.textContent)).toEqual([`${t.entries.filter.all} 3`, `${t.library.filter.unused} 1`, `${t.library.filter.missingAlt} 2`]);
    expect(tabs[0]!.getAttribute('aria-current')).toBe('true');
    await act(async () => tabs[2]!.click());
    await until(() => expect(mocks.pickerFilesAction).toHaveBeenLastCalledWith(TENANT.slug, '', 1, 'image', 'missing-alt'));
    expect(dialog().querySelector('button.tab[aria-current]')!.textContent).toContain(t.library.filter.missingAlt);
  });

  it('shows the selected file in the pane with this use\'s alt text: from the default, edited per file, never written back', async () => {
    const { onPick } = await open('many');
    const pane = () => dialog().querySelector<HTMLElement>('[data-testid="picker-pane"]')!;
    const alt = () => pane().querySelector<HTMLInputElement>('[data-testid="picker-alt"]');
    expect(alt()).toBeNull();
    expect(pane().textContent).toContain(t.picker.paneEmpty);
    await act(async () => options()[1]!.click());
    expect(alt()!.value).toBe('Önnur mynd');
    expect(pane().textContent).toContain(t.editor.alt.fromLibrary);
    await type(alt()!, 'Mynd af köku');
    expect(pane().textContent).toContain(t.editor.alt.here);
    // A file without alt text says so; emptied, the help line warns.
    await act(async () => options()[0]!.click());
    expect(alt()!.value).toBe('');
    expect(pane().textContent).toContain(t.editor.alt.missing);
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([
      { id: id(2), defaultAlt: 'Önnur mynd', alt: 'Mynd af köku' },
      { id: id(1), defaultAlt: null, alt: '' },
    ]);
    // Nothing but the picker's own reads and the form's handover: the default alt text is not written.
    expect(Object.keys(mocks).filter((k) => k !== 'pickerFilesAction' && k !== 'ensureThumbnailAction' && mocks[k as keyof typeof mocks].mock.calls.length > 0)).toEqual([]);
  });

  it('brings an image selected earlier back into the pane to edit its alt text, keeping the selection and its order', async () => {
    const { onPick } = await open('many');
    const alt = () => dialog().querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!;
    const badges = () => options().map((o) => o.querySelector('.picker-mark')?.textContent ?? '');
    await act(async () => options()[1]!.click());
    await type(alt(), 'Fyrsta lýsing');
    await act(async () => options()[0]!.click());
    await act(async () => options()[2]!.click());
    expect(badges()).toEqual(['2', '1', '3']);
    // Back to the first one chosen: the pane shows it with what was typed; nothing else moves.
    await act(async () => options()[1]!.click());
    expect(dialog().querySelector('[data-testid="picker-pane-name"]')!.textContent).toBe('mynd-2.jpg');
    expect(alt().value).toBe('Fyrsta lýsing');
    expect(badges()).toEqual(['2', '1', '3']);
    await type(alt(), 'Önnur lýsing');
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([
      { id: id(2), defaultAlt: 'Önnur mynd', alt: 'Önnur lýsing' },
      { id: id(1), defaultAlt: null, alt: '' },
      { id: id(3), defaultAlt: null, alt: '' },
    ]);
  });

  it('starts the pane from the field\'s own alt text when there is one', async () => {
    const onPick = vi.fn();
    await render(<LibraryPicker mode="one" fieldLabel="Mynd" currentAlt="Okkar eigin lýsing" onPick={onPick} onClose={vi.fn()} />);
    await until(() => expect(options()).toHaveLength(3));
    await act(async () => options()[1]!.click());
    expect(dialog().querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!.value).toBe('Okkar eigin lýsing');
    expect(dialog().textContent).toContain(t.editor.alt.here);
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: id(2), defaultAlt: 'Önnur mynd', alt: 'Okkar eigin lýsing' }]);
  });

  it('„Hætta við“ closes without handing anything over, an edited alt text included', async () => {
    const { onPick, onClose } = await open('one');
    await act(async () => options()[1]!.click());
    await type(dialog().querySelector<HTMLInputElement>('[data-testid="picker-alt"]')!, 'Breytt');
    await act(async () => button(t.trash.cancel)!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('hands a document over without an alt text, and offers no alt-text tab or pane for it', async () => {
    const onPick = vi.fn();
    await render(<LibraryPicker mode="one" kind="document" fieldLabel="Texti" onPick={onPick} onClose={vi.fn()} />);
    await until(() => expect(options()).toHaveLength(3));
    expect([...dialog().querySelectorAll('button.tab')].map((b) => b.textContent)).not.toContain(t.library.filter.missingAlt);
    expect(dialog().querySelector('[data-testid="picker-pane"]')).toBeNull();
    await act(async () => options()[0]!.click());
    await act(async () => dialog().querySelector<HTMLButtonElement>('[data-testid="picker-confirm"]')!.click());
    expect(onPick).toHaveBeenCalledWith([{ id: id(1), defaultAlt: null, filename: 'mynd-1.jpg' }]);
  });
});
