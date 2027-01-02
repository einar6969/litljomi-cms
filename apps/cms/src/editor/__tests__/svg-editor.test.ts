// What the editor makes of an SVG beside its upload (decision 122.7): each refusal in its own words, its original signed
// where another file's thumbnail is, no size to hold against a field's smallest, and only an SVG in an SVG's place.
import { describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { reasonText } from '../media/LibraryUpload';
import { UploadQueue, type QueueSnapshot } from '../media/upload-queue';
import { isSvgRefusal, prepareUpload } from '../upload';

vi.mock('server-only', () => ({}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({}));
vi.mock('@/app/(editor)/t/[tenant]/replace-actions', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
const { loadLibraryFiles } = await import('../server/library');
const { signAssetPreviews } = await import('../server/asset-previews');
const { mayReplace } = await import('../server/replace-file');

const T = '00000000-0000-4000-8000-0000000000f1';
const svg = (size = 10) => new File([new Uint8Array(size)], 'merki.svg', { type: 'image/svg+xml' });

/** What becomes of one file whose registration is answered with this. */
async function outcome(file: File, code: string): Promise<string | null> {
  let last: QueueSnapshot | undefined;
  await new Promise<void>((resolve) => {
    const queue = new UploadQueue({
      prepare: (f) => prepareUpload(f, T, false, true),
      upload: async () => 'ok',
      register: async () => ({ ok: false, code }),
      onChange: (s) => (last = s),
      onBatchEnd: () => resolve(),
    });
    queue.add([file]);
  });
  return last!.items[0]!.reason;
}

describe('a refused SVG', () => {
  it('keeps the reason the reader gave, in words of its own', async () => {
    expect(await outcome(svg(), 'svg-style')).toBe('svg-style');
    expect(await outcome(svg(), 'svg-unknown')).toBe('error');
    expect(await outcome(svg(1_048_577), 'never asked')).toBe('svg-size');
    const words = Object.keys(t.upload.svg);
    expect(words).toHaveLength(8);
    for (const code of words) expect(isSvgRefusal(code) && reasonText(code, {})).toBe(t.upload.svg[code as keyof typeof t.upload.svg]);
  });

  it('the type line names what the place takes', () => {
    expect([{}, { svg: true }, { svg: true, documents: true }, { svg: 'only' as const }, { documents: true }].map((taken) => reasonText('type', taken))).toEqual([
      t.editor.image.type, t.upload.typeSvg, t.upload.typeSvgDocuments, t.upload.typeSvgOnly, t.upload.typeDocuments,
    ]);
  });
});

/** A client whose `asset_list` answers each listing with these rows, and signs any path. */
function hub(rows: Record<string, unknown>[]) {
  const signed: unknown[][] = [];
  const reads: string[] = [];
  const chain: Record<string, unknown> = { then: (done: (v: unknown) => unknown) => done({ data: rows, error: null }) };
  for (const name of ['select', 'eq', 'is', 'in', 'order', 'range']) chain[name] = (columns: string) => (name === 'select' && reads.push(columns), chain);
  const storage = { createSignedUrls: async (paths: string[], ...rest: unknown[]) => (signed.push([paths, ...rest]), { data: paths.map((path) => ({ path, signedUrl: `https://x/${path}?token=t`, error: null })), error: null }) };
  return { client: { from: () => chain, storage: { from: () => storage } } as never, signed, reads };
}
const row = (id: string, mime: string, thumb: string | null) => ({ id, tenant_id: T, mime, kind: 'image', original_path: `${T}/${id}/a.${mime === 'image/svg+xml' ? 'svg' : 'png'}`, thumb_path: thumb, default_alt: null, focal_x: null, focal_y: null, width: 120, height: 40 });
const state = { q: '', filter: null, sort: 'newest' as const, view: 'grid' as const, page: 1, file: null };

describe('where its thumbnail would be', () => {
  it('the library signs its original, as a file to save', async () => {
    const { client, signed } = hub([row('a', 'image/svg+xml', null), row('b', 'image/png', `${T}/b/thumb/480.webp`)]);
    const listed = await loadLibraryFiles(client, T, state);
    expect(listed.files.map((f) => f.thumb_path)).toEqual([`${T}/a/a.svg`, `${T}/b/thumb/480.webp`]);
    expect(signed).toEqual([[[`${T}/b/thumb/480.webp`], 600], [[`${T}/a/a.svg`], 600, { download: true }]]);
  });

  it('a library without one is read exactly as before', async () => {
    const { client, signed, reads } = hub([row('b', 'image/png', `${T}/b/thumb/480.webp`)]);
    await loadLibraryFiles(client, T, state);
    expect([reads.length, signed]).toEqual([1, [[[`${T}/b/thumb/480.webp`], 600]]]);
  });

  it('a field’s preview has no size, so none is too small', async () => {
    const { client } = hub([]);
    const previews = await signAssetPreviews(client, [row('a', 'image/svg+xml', null), row('b', 'image/png', `${T}/b/thumb/480.webp`)]);
    expect(previews.a).toEqual({ url: `https://x/${T}/a/a.svg?token=t`, thumbnail: false, defaultAlt: null, focalX: null, focalY: null });
    expect(previews.b).toMatchObject({ thumbnail: true, width: 120, height: 40 });
  });
});

describe('„Skipta um skrá“', () => {
  it('puts an SVG in an SVG’s place alone', async () => {
    const may = (a: string, b: string) => mayReplace(hub([row('a', a, null), row('b', b, null)]).client, T, 'a', 'b');
    expect(await may('image/svg+xml', 'image/svg+xml')).toBe(true);
    expect(await may('image/png', 'image/jpeg')).toBe(true);
    expect(await may('image/svg+xml', 'image/png')).toBe(false);
    expect(await may('image/png', 'image/svg+xml')).toBe(false);
  });
});
