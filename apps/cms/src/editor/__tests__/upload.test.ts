import { describe, expect, it, vi } from 'vitest';
import { MAX_PDF_BYTES, MAX_UPLOAD_BYTES, acceptFor, cleanName, isSvgUrl, MAX_NAME_LENGTH, prepareUpload, previewUrl, safeFilename, uploadOriginal } from '../upload';
import { MAX_PDF_BYTES as LIB_MAX_PDF_BYTES } from '@/lib/public-pdf';
import type { SupabaseClient } from '@/lib/supabase/types';

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const fileOf = (bytes: number, name: string, type: string) => new File([new Uint8Array(bytes)], name, { type });

describe('prepareUpload: unsupported or oversized images are refused before upload', () => {
  it('rejects a HEIC image before upload', () => {
    expect(prepareUpload(fileOf(1024, 'IMG_0001.HEIC', 'image/heic'), TENANT)).toEqual({ ok: false, reason: 'type' });
  });

  it('rejects a PDF before upload', () => {
    expect(prepareUpload(fileOf(1024, 'skjal.pdf', 'application/pdf'), TENANT)).toEqual({ ok: false, reason: 'type' });
  });

  it('rejects a JPEG of 20971521 bytes (one over 20 MB) before upload', () => {
    expect(MAX_UPLOAD_BYTES).toBe(20971520);
    expect(prepareUpload(fileOf(20971521, 'stor.jpg', 'image/jpeg'), TENANT)).toEqual({ ok: false, reason: 'size' });
  });

  it('accepts a 1 KB PNG with a fresh asset id and the path {tenant_id}/{asset_id}/{filename}', () => {
    const result = prepareUpload(fileOf(1024, 'Brauð ársins.PNG', 'image/png'), TENANT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assetId).toMatch(UUID);
    expect(result.path).toBe(`${TENANT}/${result.assetId}/braud-arsins.png`);
    // The storage file name is returned, so no caller re-derives it from the path (Task 24 quality r1).
    expect(result.filename).toBe('braud-arsins.png');
    const again = prepareUpload(fileOf(1024, 'a.png', 'image/png'), TENANT);
    expect(again.ok && again.assetId).not.toBe(result.assetId);
  });

  it('accepts JPEG and WebP up to exactly 20 MB, and rejects an empty file and other types', () => {
    expect(prepareUpload(fileOf(20971520, 'a.jpg', 'image/jpeg'), TENANT).ok).toBe(true);
    expect(prepareUpload(fileOf(10, 'a.webp', 'image/webp'), TENANT).ok).toBe(true);
    expect(prepareUpload(fileOf(0, 'a.jpg', 'image/jpeg'), TENANT)).toEqual({ ok: false, reason: 'size' });
    for (const type of ['image/gif', 'image/svg+xml', 'image/avif', '', 'image/jpeg; x=y', 'image/jpg']) {
      expect(prepareUpload(fileOf(10, 'a.jpg', type), TENANT)).toEqual({ ok: false, reason: 'type' });
    }
  });

  it('refuses a tenant id that is not a canonical UUID (a programming error, not a user one)', () => {
    for (const tenant of ['', 'labak', TENANT.toUpperCase(), `${TENANT}/x`]) {
      expect(() => prepareUpload(fileOf(10, 'a.png', 'image/png'), tenant)).toThrow();
    }
  });
});

describe('prepareUpload: PDFs where the module takes documents (LB-32)', () => {
  it('takes a PDF up to exactly 50 MB only with documents, named .pdf', () => {
    const ok = prepareUpload(fileOf(MAX_PDF_BYTES, 'Leiðbeiningar 2018.PDF', 'application/pdf'), TENANT, true);
    expect(ok.ok && ok.filename).toBe('leidbeiningar-2018.pdf');
    expect(prepareUpload(fileOf(MAX_PDF_BYTES + 1, 'a.pdf', 'application/pdf'), TENANT, true)).toEqual({ ok: false, reason: 'size' });
    expect(prepareUpload(fileOf(1024, 'a.pdf', 'application/pdf'), TENANT, false)).toEqual({ ok: false, reason: 'type' });
  });
  it('keeps the 20 MB limit for images with documents too', () => {
    expect(prepareUpload(fileOf(MAX_UPLOAD_BYTES + 1, 'a.jpg', 'image/jpeg'), TENANT, true)).toEqual({ ok: false, reason: 'size' });
  });
  it('names an unnamed PDF „skjal“, and offers PDFs in the chooser only with documents', () => {
    expect(safeFilename('.pdf', 'application/pdf')).toBe('skjal.pdf');
    expect(acceptFor(false)).not.toContain('pdf');
    expect(acceptFor(true)).toContain('application/pdf');
  });
  it('has the same limit as the server check', () => {
    expect(MAX_PDF_BYTES).toBe(LIB_MAX_PDF_BYTES);
  });
});

describe('safeFilename', () => {
  it('is one lowercase ASCII segment with the extension of the type', () => {
    expect(safeFilename('Brauð ársins 2025.JPG', 'image/jpeg')).toBe('braud-arsins-2025.jpg');
    expect(safeFilename('Þorrablót.jpeg', 'image/jpeg')).toBe('thorrablot.jpg');
    expect(safeFilename('../../etc/passwd', 'image/png')).toBe('passwd.png');
    expect(safeFilename('C:\\Users\\x\\mynd.webp', 'image/webp')).toBe('mynd.webp');
    expect(safeFilename('.png', 'image/png')).toBe('mynd.png');
    expect(safeFilename('', 'image/png')).toBe('mynd.png');
    expect(safeFilename('a.png.exe', 'image/png')).toBe('a-png.png');
  });

  it('bounds the length', () => {
    const name = safeFilename(`${'x'.repeat(500)}.jpg`, 'image/jpeg');
    expect(name.length).toBeLessThanOrEqual(84);
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.jpg$/);
  });
});

describe('browser storage helpers', () => {
  it('uploads to media-private with the file type and never overwrites', async () => {
    const upload = vi.fn(async () => ({ data: { path: 'p' }, error: null }));
    const from = vi.fn(() => ({ upload }));
    const client = { storage: { from } } as unknown as SupabaseClient;
    const file = fileOf(10, 'a.png', 'image/png');
    await expect(uploadOriginal(client, `${TENANT}/x/a.png`, file)).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith('media-private');
    expect(upload).toHaveBeenCalledWith(`${TENANT}/x/a.png`, file, { contentType: 'image/png', upsert: false });
  });

  it('reports a failed upload as false', async () => {
    const client = { storage: { from: () => ({ upload: async () => ({ data: null, error: { message: 'x' } }) }) } } as unknown as SupabaseClient;
    await expect(uploadOriginal(client, 'p', fileOf(10, 'a.png', 'image/png'))).resolves.toBe(false);
  });

  it('signs a 600-second preview URL in media-private', async () => {
    const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'http://127.0.0.1:54321/storage/v1/object/sign/media-private/p?token=t' }, error: null }));
    const from = vi.fn(() => ({ info: async () => ({ data: { contentType: 'image/jpeg' }, error: null }), createSignedUrl }));
    const client = { storage: { from } } as unknown as SupabaseClient;
    await expect(previewUrl(client, 'p')).resolves.toContain('/object/sign/media-private/');
    expect(from).toHaveBeenCalledWith('media-private');
    expect(createSignedUrl).toHaveBeenCalledWith('p', 600);
  });

  it('is null when signing fails', async () => {
    const client = { storage: { from: () => ({ info: async () => ({ data: { contentType: 'image/jpeg' }, error: null }), createSignedUrl: async () => ({ data: null, error: { message: 'x' } }) }) } } as unknown as SupabaseClient;
    await expect(previewUrl(client, 'p')).resolves.toBeNull();
  });
});

describe('cleanName: the name the editors see (MD-07)', () => {
  it('keeps the name as it was, composed and on one line', () => {
    expect(cleanName('Þórunn á fundi (2).jpg')).toBe('Þórunn á fundi (2).jpg');
    expect(cleanName('Bo\u0308rn.jpg')).toBe('Börn.jpg');
    expect(cleanName('  a\n\tb\u0000c\u202egpj.exe ')).toBe('a b c gpj.exe');
  });
  it('is null when nothing is left, and cut at the limit without breaking a character', () => {
    expect(cleanName(' \n\u200e ')).toBeNull();
    expect([...cleanName('🍞'.repeat(300))!]).toHaveLength(MAX_NAME_LENGTH);
  });
  it('comes with a prepared upload, without a folder', () => {
    expect(prepareUpload(new File(['x'], 'C:\\myndir\\Brauð.png', { type: 'image/png' }), '00000000-0000-4000-8000-0000000000f1')).toMatchObject({ ok: true, name: 'Brauð.png' });
  });
});

describe('SVG files (decision 122.7)', () => {
  const tenant = '00000000-0000-4000-8000-0000000000f1';
  const svg = (size: number) => new File([new Uint8Array(size)], 'Merkið.svg', { type: 'image/svg+xml' });

  it('are taken only where the place takes them, up to 1 MB', () => {
    expect(prepareUpload(svg(10), tenant)).toEqual({ ok: false, reason: 'type' });
    expect(prepareUpload(svg(10), tenant, true)).toEqual({ ok: false, reason: 'type' });
    expect(prepareUpload(svg(1_048_576), tenant, false, true)).toMatchObject({ ok: true, filename: 'merkid.svg', name: 'Merkið.svg' });
    expect(prepareUpload(svg(1_048_577), tenant, false, true)).toEqual({ ok: false, reason: 'size' });
    expect(acceptFor(false)).toBe('image/jpeg,image/png,image/webp');
    expect(acceptFor(true, true)).toBe('image/jpeg,image/png,image/webp,image/svg+xml,application/pdf');
  });

  it('are signed as files to save, and so is whatever Storage would serve as something a browser could run', async () => {
    const asked: unknown[][] = [];
    const types: Record<string, string | undefined> = { 't/a/mynd.png': 'image/png', 't/a/skjal.pdf': 'application/pdf', 't/a/dulbuid.png': 'image/svg+xml', 't/a/dulbuid.pdf': 'image/svg+xml; charset=utf-8', 't/a/ospurt.png': undefined };
    const info = vi.fn(async (path: string) => (path === 't/a/villa.png' ? Promise.reject(new Error('down')) : { data: path in types ? { contentType: types[path] } : null, error: null }));
    const client = { storage: { from: () => ({ info, createSignedUrl: async (...args: unknown[]) => (asked.push(args), { data: { signedUrl: 'https://x/a.svg?token=t' }, error: null }) }) } } as never;
    const thumb = 't/a/thumb/480.webp';
    for (const path of ['t/a/merki.svg', thumb, 't/a/villa.png', 't/a/horfin.png', ...Object.keys(types)]) await previewUrl(client, path);
    expect(asked.filter(([, , options]) => options === undefined).map(([path]) => path)).toEqual([thumb, 't/a/mynd.png', 't/a/skjal.pdf']);
    expect(asked.filter(([, , options]) => JSON.stringify(options) === '{"download":true}').map(([path]) => path)).toEqual(['t/a/merki.svg', 't/a/villa.png', 't/a/horfin.png', 't/a/dulbuid.png', 't/a/dulbuid.pdf', 't/a/ospurt.png']);
    // What the library signs by the page is never asked about.
    expect(info.mock.calls.map(([path]) => path)).not.toContain(thumb);
    expect(info.mock.calls.map(([path]) => path)).not.toContain('t/a/merki.svg');
  });

  it('are known by the end of their address alone', () => {
    expect([isSvgUrl('https://x/o/a.svg?token=t'), isSvgUrl('https://x/o/a.png?download=a.svg'), isSvgUrl('https://x/a.svg/thumb/480.webp?token=t')]).toEqual([true, false, false]);
  });
});
