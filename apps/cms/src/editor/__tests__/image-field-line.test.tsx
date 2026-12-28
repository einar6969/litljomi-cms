// @vitest-environment jsdom
// The line under an image in an entry's form after its focal point is saved (stage 6, Direction I), with
// the tenant's automatic releases on: on its way, on the site at its confirmation time, and, once the
// image is replaced, never the earlier file's state.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), saveAssetDetailsAction: vi.fn(), pickerFilesAction: vi.fn(), ensureThumbnailAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => actions);
const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/editor/media/preview-loader', () => loader);
/** api.asset_publication's row for each file, by id, and the reads made. */
const reads = vi.hoisted(() => ({ rows: new Map<string, unknown>(), asked: [] as string[] }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    rpc: (_name: string, args: { p_asset_id: string }) => ({
      select: async () => {
        reads.asked.push(args.p_asset_id);
        const row = reads.rows.get(args.p_asset_id);
        return { data: row ? [row] : [], error: null };
      },
    }),
  }),
}));

const { ImageField } = await import('../form/fields/ImageField');
const { EditorTenantProvider } = await import('../form/tenant-context');
type ImageValue = { _ref: string; _kind: 'asset'; alt: string };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', autoReleases: true };
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const row = (asset_id: string, o: Record<string, unknown>) => ({ asset_id, version: 2, tracked: true, state: 'pending', changed_at: '2026-12-28T09:30:00Z', read_at: null, confirmed_at: null, ...o });

let container: HTMLDivElement;
let root: Root;
let swap: (value: ImageValue) => void = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  reads.rows.clear();
  reads.asked = [];
  loader.loadAssetPreview.mockImplementation(async (_slug: string, ref: string) => ({ ok: true, url: `http://127.0.0.1:54321/${ref}`, defaultAlt: null, focalX: null, focalY: null }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function Harness() {
  const [value, setValue] = useState<ImageValue>({ _ref: A, _kind: 'asset', alt: 'Mynd' });
  swap = setValue;
  return <ImageField id="img" label="Mynd" required={false} value={value} onChange={(v) => v && setValue(v as ImageValue)} />;
}
const later = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const line = () => container.querySelector('[data-testid="img-line"]')?.textContent ?? null;
const clickFocal = async (x: number, y: number) => {
  const picker = container.querySelector<HTMLButtonElement>('#img-focal')!;
  picker.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  await act(async () => picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })));
};

describe('the image field’s line, automatic releases on', () => {
  it('follows the focal point to the site, and after the image is replaced says nothing of the earlier file', async () => {
    await act(async () => root.render(<EditorTenantProvider value={TENANT}>{<Harness />}</EditorTenantProvider>));
    await later(0);
    // Always in the page, empty before a save, so its first words are announced.
    expect(line()).toBe('');
    actions.saveAssetDetailsAction.mockResolvedValue({ ok: true, version: 2, saved: { focal: { x: 0.1, y: 0.1 } } });
    await clickFocal(10, 10);
    expect(actions.saveAssetDetailsAction).toHaveBeenLastCalledWith(A, { focal: { x: 0.1, y: 0.1 } });
    expect(line()).toBe(t.editor.saved);
    reads.rows.set(A, row(A, {}));
    await later(2_600);
    expect(line()).toBe(`${t.editor.saved}·${t.library.publication.onTheWay}`);
    reads.rows.set(A, row(A, { state: null, read_at: '2026-12-28T09:31:00Z', confirmed_at: '2026-12-28T09:32:00Z' }));
    await later(600);
    expect(line()).toBe(`${t.library.publication.arrived} kl. 09:32`);

    // Replaced: nothing is said until B is saved, and then nothing of A's arrival.
    await act(async () => swap({ _ref: B, _kind: 'asset', alt: 'Mynd' }));
    await later(0);
    expect(line()).toBe('');
    // B at the same version number A was confirmed at: only the file's id tells A's read from B's.
    actions.saveAssetDetailsAction.mockResolvedValue({ ok: true, version: 2, saved: { focal: { x: 0.5, y: 0.5 } } });
    await clickFocal(50, 50);
    expect(actions.saveAssetDetailsAction).toHaveBeenLastCalledWith(B, { focal: { x: 0.5, y: 0.5 } });
    expect(line()).toBe(t.editor.saved);
    reads.rows.set(B, row(B, {}));
    await later(2_600);
    expect(reads.asked.at(-1)).toBe(B);
    expect(line()).toBe(`${t.editor.saved}·${t.library.publication.onTheWay}`);
    expect(line()).not.toContain(t.library.publication.arrived);
  });
});
