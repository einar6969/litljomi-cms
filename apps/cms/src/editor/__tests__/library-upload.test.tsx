// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const mocks = vi.hoisted(() => ({
  registerAssetAction: vi.fn(),
  uploadWithProgress: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: mocks.registerAssetAction }));
const reports = vi.hoisted(() => ({ reportUploadRejected: vi.fn(), reportPublishRefused: vi.fn(), reportPageError: vi.fn() }));
vi.mock('../report-friction', () => reports);
const identical = vi.hoisted(() => ({ hashOf: vi.fn(async (): Promise<string | null> => null), identicalFile: vi.fn(async (): Promise<unknown> => null) }));
vi.mock('../media/identical', () => identical);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../upload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../upload')>()), uploadWithProgress: mocks.uploadWithProgress }));

const { LibraryUpload, UploadTrigger, UPLOAD_INPUT_ID } = await import('../media/LibraryUpload');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = '00000000-0000-4000-8000-0000000000f1';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement) => act(async () => root.render(element));
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const upload = <LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets" narrowed={false} showButton />;
const link = (name: string) => [...container.querySelectorAll('a')].find((a) => a.textContent === name);

/** A paste as the browser sends it outside text: to the body, with the clipboard's files. */
async function paste(files: File[], target: EventTarget = document.body) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files } });
  await act(async () => target.dispatchEvent(event));
  return event;
}

/** Chooses the files in the hidden input, as the file chooser would. */
async function choose(files: File[]) {
  const input = $<HTMLInputElement>(`#${UPLOAD_INPUT_ID}`)!;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
}

describe('LibraryUpload', () => {
  it('opens a file chooser for several images from "Hlaða upp"', async () => {
    await render(upload);
    const input = $<HTMLInputElement>(`#${UPLOAD_INPUT_ID}`)!;
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('image/jpeg,image/png,image/webp');
    const clicked = vi.fn();
    input.addEventListener('click', clicked);
    await act(async () => button(t.library.upload)!.click());
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('shows a row per file with its state, names a refused file in an alert, and reads the view in use again when files arrived', async () => {
    let answer: (value: string) => void = () => {};
    mocks.uploadWithProgress.mockImplementation((_c: unknown, _p: string, _f: File, progress: (f: number) => void) => {
      progress(0.25);
      return new Promise((resolve) => (answer = resolve));
    });
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(upload);
    await choose([new File([new Uint8Array(4)], 'Rúgbrauð.jpg', { type: 'image/jpeg' }), new File([new Uint8Array(4)], 'skjal.pdf', { type: 'application/pdf' })]);

    // The refused one is counted by its reason alone (SV-10).
    expect(reports.reportUploadRejected.mock.calls).toEqual([['type']]);
    const rows = () => [...container.querySelectorAll('[data-testid="upload-queue"] li')].map((li) => li.textContent);
    expect(rows()[0]).toContain('Rúgbrauð.jpg');
    expect(rows()[0]).toContain(t.upload.uploading.replace('{p}', '25'));
    expect(rows()[1]).toContain(t.editor.image.type);
    expect($('[data-testid="upload-queue"] [role="alert"]')?.textContent).toBe(t.editor.image.type);
    expect($('[data-testid="upload-summary"]')?.getAttribute('aria-live')).toBe('polite');
    expect($('[data-testid="upload-summary"]')?.textContent).toBe(t.upload.progress.replace('{done}', '0').replace('{total}', '2'));
    expect(mocks.uploadWithProgress.mock.calls[0]![1]).toMatch(new RegExp(`^${TENANT}/[0-9a-f-]{36}/rugbraud\\.jpg$`));

    await act(async () => answer('ok'));
    expect(mocks.registerAssetAction).toHaveBeenCalledWith('acme', expect.any(String), mocks.uploadWithProgress.mock.calls[0]![1], 'rugbraud.jpg', 'Rúgbrauð.jpg');
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('1 skrá er komin í safnið. Ekki tókst að hlaða upp 1 skrá.');
    // The view the editor had stays: the same address is read again, and nothing navigates.
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    // Newest first with nothing narrowed already shows them: no way elsewhere is offered.
    expect(link(t.upload.showNewest)).toBeUndefined();
    expect(rows()).toHaveLength(1);
    // A file refused for its type gets no retry, only its removal.
    expect(button(t.editor.retry)).toBeUndefined();
    await act(async () => container.querySelector<HTMLButtonElement>(`[aria-label="${t.upload.remove}: skjal.pdf"]`)!.click());
    expect(rows()).toHaveLength(0);
  });

  it('stops on a lost session with the signed-out notice, and goes on from "Reyna aftur"', async () => {
    mocks.uploadWithProgress.mockResolvedValueOnce('auth').mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(upload);
    await choose([new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })]);
    expect($('[role="alert"]')?.textContent).toContain(t.editor.signedOut);
    expect(container.textContent).toContain(t.upload.waiting);
    await act(async () => button(t.editor.retry)!.click());
    expect(mocks.uploadWithProgress).toHaveBeenCalledTimes(2);
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('1 skrá er komin í safnið.');
  });

  it('offers "Reyna aftur" for a file that failed on its way, with a new path', async () => {
    mocks.uploadWithProgress.mockResolvedValueOnce('error').mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(upload);
    await choose([new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })]);
    expect(container.textContent).toContain(t.upload.failed);
    expect(mocks.refresh).not.toHaveBeenCalled();
    await act(async () => button(t.editor.retry)!.click());
    expect(mocks.uploadWithProgress.mock.calls[1]![1]).not.toBe(mocks.uploadWithProgress.mock.calls[0]![1]);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('takes files dropped anywhere on the page', async () => {
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(upload);
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    drop.dataTransfer = { types: ['Files'], files: [new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })] };
    await act(async () => window.dispatchEvent(drop));
    expect(drop.defaultPrevented).toBe(true);
    expect(mocks.uploadWithProgress).toHaveBeenCalledTimes(1);
  });

  it('says how many arrived and offers the newest files where a search, a filter or a sort may hide them', async () => {
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(<LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets?view=list" narrowed showButton />);
    expect(link(t.upload.showNewest)).toBeUndefined();
    await choose([new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' }), new File([new Uint8Array(4)], 'b.jpg', { type: 'image/jpeg' })]);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('2 skrár eru komnar í safnið.');
    expect(link(t.upload.showNewest)?.getAttribute('href')).toBe('/t/acme/assets?view=list');
    // Once the editor is there (the page says the view is no longer narrowed), the way is not offered again.
    await render(<LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets?view=list" narrowed={false} showButton />);
    expect(link(t.upload.showNewest)).toBeUndefined();
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('2 skrár eru komnar í safnið.');
  });

  it('offers nothing when no file arrived', async () => {
    mocks.uploadWithProgress.mockResolvedValue('error');
    await render(<LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets" narrowed showButton />);
    await choose([new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })]);
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(link(t.upload.showNewest)).toBeUndefined();
  });

  it('says a file is already in the library, with the way to it and to another copy (SI-09)', async () => {
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x', defaultAlt: null, scanned: false });
    identical.hashOf.mockResolvedValueOnce('h');
    identical.identicalFile.mockResolvedValueOnce({ id: 'a9', filename: 'Rúgbrauð' });
    await render(<LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets?view=list" narrowed={false} showButton />);
    await choose([new File([new Uint8Array(4)], 'a.jpg', { type: 'image/jpeg' })]);
    expect(mocks.uploadWithProgress).not.toHaveBeenCalled();
    expect(container.textContent).toContain(t.upload.identical.replace('{name}', 'Rúgbrauð'));
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('1 skrá var þegar í safninu.');
    expect(link(t.upload.see)?.getAttribute('href')).toBe('/t/acme/assets?view=list&file=a9');
    await act(async () => button(t.upload.anyway)!.click());
    expect(mocks.uploadWithProgress).toHaveBeenCalledTimes(1);
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('1 skrá er komin í safnið.');
  });

  it('takes a picture pasted on the page, through the same checks and queue', async () => {
    mocks.uploadWithProgress.mockResolvedValue('ok');
    mocks.registerAssetAction.mockResolvedValue({ ok: true, assetId: 'x' });
    await render(upload);
    const event = await paste([new File([new Uint8Array(4)], 'image.png', { type: 'image/png' }), new File([new Uint8Array(4)], 'skjal.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })]);
    expect(event.defaultPrevented).toBe(true);
    expect(mocks.uploadWithProgress).toHaveBeenCalledTimes(1);
    // The name the upload gives any file of that name.
    expect(mocks.registerAssetAction).toHaveBeenCalledWith('acme', expect.any(String), expect.any(String), 'image.png', 'image.png');
    expect($('[data-testid="upload-queue"] [role="alert"]')?.textContent).toBe(t.editor.image.type);
    expect($('[data-testid="upload-summary"]')?.textContent).toBe('1 skrá er komin í safnið. Ekki tókst að hlaða upp 1 skrá.');
  });

  it('leaves a paste to the text field it was aimed at, to a dialog, and when it holds no file', async () => {
    await render(
      <>
        {upload}
        <input type="search" aria-label="Leita" />
        <dialog open>
          <button type="button">Hætta við</button>
        </dialog>
      </>,
    );
    const picture = () => [new File([new Uint8Array(4)], 'image.png', { type: 'image/png' })];
    const search = $<HTMLInputElement>('input[type="search"]')!;
    search.focus();
    expect((await paste(picture(), search)).defaultPrevented).toBe(false);
    $<HTMLButtonElement>('dialog button')!.focus();
    expect((await paste(picture())).defaultPrevented).toBe(false);
    // A dialog is open and the focus is on the body: the paste is still the dialog's, not the page's.
    (document.activeElement as HTMLElement).blur();
    expect((await paste(picture())).defaultPrevented).toBe(false);
    expect((await paste([])).defaultPrevented).toBe(false);
    expect(mocks.uploadWithProgress).not.toHaveBeenCalled();
    expect($('[data-testid="upload-queue"]')).toBeNull();
  });

  it('leaves the button to the empty library, whose own button opens the same chooser', async () => {
    await render(
      <>
        <LibraryUpload tenantId={TENANT} tenantSlug="acme" newestHref="/t/acme/assets" narrowed={false} showButton={false} />
        <UploadTrigger />
      </>,
    );
    expect([...container.querySelectorAll('button')].filter((b) => b.textContent === t.library.upload)).toHaveLength(1);
    const clicked = vi.fn();
    $(`#${UPLOAD_INPUT_ID}`)!.addEventListener('click', clicked);
    await act(async () => button(t.library.upload)!.click());
    expect(clicked).toHaveBeenCalledTimes(1);
  });
});
