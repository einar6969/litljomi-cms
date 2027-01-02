// An SVG in a preview (architecture §5.6, §7.5; decision 122.7): the site is given it where a field takes one, in the shape
// every image has, at an address that says it is to be saved; and so is a file that only calls itself something else.
import { signPreviewToken } from '@litljomi/cms-sdk';
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import { readPreview } from '../endpoint';

const NOW = 1_800_000_000;
const TENANT = '00000000-0000-4000-8000-00000000a002';
const ENTRY = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const ASSET = '2d7f6e3a-4b5c-4d6e-8f9a-1b2c3d4e5f6a';
const SECRET = 'demo-preview-secret-0123456789abcdef';

/** A preview of a draft of demo's that uses one file, served from a Storage that holds it as `stored`. */
async function previewOf(type: string, data: object, file: { filename: string; mime: string }, stored: string) {
  const signed: unknown[][] = [];
  const path = `${TENANT}/${ASSET}/${file.filename}`;
  const answers: Record<string, unknown> = {
    worker_preview_tenant: TENANT,
    worker_preview_sites: [{ id: 's', preview_url: 'https://demo.example/api/cms/preview', preview_secret: SECRET }],
    worker_shared_preview: null,
    worker_preview_draft: {
      entry: { id: ENTRY, type, slug: 'a', archived: false, first_published_at: null, last_published_at: null },
      draft: { data, version: 2, schema_version: 1 },
      assets: [{ id: ASSET, ...file, width: 120, height: 40, focal_x: null, focal_y: null, default_alt: null, original_path: path, archived: false, caption: null, credit: null }],
    },
    worker_previous_release: null,
  };
  const bucket = {
    info: async () => ({ data: { contentType: stored }, error: null }),
    createSignedUrls: async (paths: string[], seconds: number, options?: object) => (signed.push([paths, seconds, options]), { data: paths.map((p) => ({ path: p, signedUrl: `https://project.supabase.co/sign/${p}?token=t${options ? '&download=' : ''}`, error: null })), error: null }),
  };
  const admin = { rpc: async (fn: string) => ({ data: answers[fn] ?? null, error: null }), storage: { from: () => bucket } } as unknown as SupabaseClient;
  const token = signPreviewToken({ tenant: 'demo', entry_id: ENTRY, draft_version: 2, exp: NOW + 600 }, SECRET);
  const read = await readPreview({ admin, nowSeconds: () => NOW, storage: { download: async () => new Uint8Array() } }, { tenant: 'demo', token });
  if (!read.ok) throw new Error(JSON.stringify(read));
  return { entry: read.bundle.entries[type]![0]!.data as Record<string, any>, signed, path };
}
const use = { _ref: ASSET, _kind: 'asset', alt: 'Merki' };

describe('an SVG in a preview', () => {
  it('reaches the site where the field takes one, to be saved and not opened', async () => {
    const { entry, signed, path } = await previewOf('partner', { title: 'Félagi', logo: use }, { filename: 'merki.svg', mime: 'image/svg+xml' }, 'image/svg+xml');
    expect(signed).toEqual([[[path], expect.any(Number), { download: true }]]);
    expect(entry.logo).toMatchObject({ url: `https://project.supabase.co/sign/${path}?token=t&download=`, mime: 'image/svg+xml', width: 120, height: 40, alt: 'Merki' });
  });

  it('reaches it from no other field', async () => {
    const { entry } = await previewOf('event', { title: 'Viðburður', startDate: '2027-01-02', program: { gallery: [{ _key: 'a', value: use }] } }, { filename: 'merki.svg', mime: 'image/svg+xml' }, 'image/svg+xml');
    expect(JSON.stringify(entry)).not.toContain('merki.svg');
  });

  it('a picture is signed as before, and one stored as an SVG under its name is to be saved', async () => {
    const photo = { filename: 'mynd.png', mime: 'image/png' };
    expect((await previewOf('partner', { title: 'Félagi', logo: use }, photo, 'image/png')).signed).toEqual([[[expect.any(String)], expect.any(Number), undefined]]);
    expect((await previewOf('partner', { title: 'Félagi', logo: use }, photo, 'image/svg+xml')).signed).toEqual([[[expect.any(String)], expect.any(Number), { download: true }]]);
  });
});
