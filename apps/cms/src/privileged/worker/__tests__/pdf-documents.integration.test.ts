// PDF documents against the local stack (LB-32; migration 20261212120000_pdf_documents): a PDF is
// uploaded to media-private and registered with what the server derives from it, linked from a
// rich-text field with the `documents` option, published, and delivered: the bundle's link is the
// public copy's URL, the copy has none of the original's metadata, and the release records the file
// among its public media (so withdrawal and retention take it as they take images). A field without
// the option refuses the link, and an image field refuses the PDF.
//
// No module of the local stack's tenants takes documents (DLD's isn't provisioned here), so this
// file gives LABAK's news text the option for its own run, with `extendType`; nothing else of the
// module changes. Editors act over the Data API with their own sessions; the worker runs as
// service_role with the secret key, as in production.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { extendType, supportsDocuments, type ModuleManifest } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { inspectPdf } from '../../../lib/public-pdf';
import { buildRelease } from '../build-release';
import { processRequestById } from '../process-request';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

import { getModule } from '@/modules/registry';

// The integration suite shares one module cache across files (`isolate: false`), so a `vi.mock` of
// the registry would not reach a registry another file loaded first. LABAK's news type is swapped in
// place for this file and put back after it; the files run one at a time.
const labakModule = getModule('labak')! as { types: ModuleManifest['types'] };
const originalTypes = labakModule.types;

/** Entries this file published, taken off again after it. */
const published: string[] = [];
let labak: SupabaseClient;
let demo: SupabaseClient;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  labakModule.types = originalTypes.map((t) => (t.name === 'news' ? extendType(t, { fieldOverrides: { body: { documents: true } } }) : t));
  labak = await editorClient('editor_labak');
  demo = await editorClient('editor_demo');
  await withTx('service', (w) => w.query('select * from api.worker_fail_stale_releases()'));
});
afterAll(async () => {
  // The published entry with a file link is taken off first: with LABAK's own type (no documents)
  // a later file's build could not project it.
  for (const entryId of published) {
    const requestId = await rpcAs<string>(labak, 'request_unpublish', { p_entry_id: entryId });
    await processRequestById(requestId);
  }
  if (published.length > 0) await buildRelease(TENANT.labak);
  labakModule.types = originalTypes;
  vi.unstubAllEnvs();
  await closeAll();
});

const rpcAs = async <T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
};

/** A one-page PDF with a title, XMP, an open action and an unreferenced object. */
async function secretPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('SECRET-TITLE');
  doc.setAuthor('SECRET-AUTHOR');
  doc.addPage([200, 200]);
  const ctx = doc.context;
  doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('SECRET-OPEN-ACTION') }));
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(ctx.stream('<x:xmpmeta>SECRET-XMP</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })));
  ctx.register(ctx.obj({ Old: PDFString.of('SECRET-ORPHAN') }));
  return doc.save({ useObjectStreams: false });
}

/** Uploads bytes to a tenant's media-private as its editor and registers them as the server would. */
async function uploaded(client: SupabaseClient, tenantId: string, bytes: Uint8Array, kind: 'pdf' | 'jpeg'): Promise<string> {
  const id = randomUUID();
  const filename = kind === 'pdf' ? 'leidbeiningar.pdf' : 'mynd.jpg';
  const path = `${tenantId}/${id}/${filename}`;
  const { error } = await client.storage.from('media-private').upload(path, bytes, { contentType: kind === 'pdf' ? 'application/pdf' : 'image/jpeg' });
  if (error) throw error;
  let metadata: Record<string, unknown> = TEST_JPEG_METADATA;
  if (kind === 'pdf') {
    const derived = await inspectPdf(bytes);
    if (!derived.ok) throw new Error(`inspectPdf: ${derived.reason}`);
    metadata = { p_mime: derived.mime, p_bytes: derived.bytes, p_width: null, p_height: null, p_sha256: derived.sha256 };
    // As the CMS server registers an upload: with the page count it read (§5.6).
    await rpcAs(client, 'register_upload', { p_asset_id: id, p_tenant_id: tenantId, p_original_path: path, p_filename: filename, ...metadata, p_display_name: null, p_default_alt: null, p_pages: 1, p_has_text: false });
    return id;
  }
  await rpcAs(client, 'register_asset', { p_asset_id: id, p_tenant_id: tenantId, p_original_path: path, p_filename: filename, ...metadata });
  return id;
}

const fileLinkDoc = (fileId: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Leiðbeiningar [pdf]', marks: [{ type: 'link', attrs: { asset: { _ref: fileId, _kind: 'asset' } } }] }] }],
});

async function requestPublish(client: SupabaseClient, tenantId: string, type: string, data: Record<string, unknown>): Promise<{ entryId: string; requestId: string }> {
  const entryId = await rpcAs<string>(client, 'create_entry', { p_tenant_id: tenantId, p_type: type, p_slug: `pdf-${randomUUID().slice(0, 8)}` });
  const version = await rpcAs<number>(client, 'save_draft', { p_entry_id: entryId, p_expected_version: 1, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: null });
  const requestId = await rpcAs<string>(client, 'request_publish', { p_entry_id: entryId, p_expected_draft_version: version });
  return { entryId, requestId };
}

const news = (imageId: string, body: unknown) => ({ title: 'Leiðbeiningar', date: '2026-12-12', excerpt: 'Inngangur.', image: { _ref: imageId, _kind: 'asset', alt: 'Mynd' }, body });

describe('PDF documents (LB-32)', () => {
  it('the mocked module takes documents, and the database keeps a PDF without a size', async () => {
    expect(supportsDocuments(getModule('labak')!)).toBe(true);
    expect(supportsDocuments(getModule('demo')!)).toBe(false);
    const id = randomUUID();
    const path = `${TENANT.labak}/${id}/a.pdf`;
    await labak.storage.from('media-private').upload(path, await secretPdf(), { contentType: 'application/pdf' });
    // A PDF with a width, or an image without one, breaks the asset row's check.
    await expect(
      rpcAs(labak, 'register_asset', { p_asset_id: id, p_tenant_id: TENANT.labak, p_original_path: path, p_filename: 'a.pdf', p_mime: 'application/pdf', p_bytes: 10, p_width: 1, p_height: 1, p_sha256: 'a'.repeat(64) }),
    ).rejects.toThrow('23514');
    await expect(
      rpcAs(labak, 'register_asset', { p_asset_id: id, p_tenant_id: TENANT.labak, p_original_path: path, p_filename: 'a.pdf', ...TEST_JPEG_METADATA, p_width: null }),
    ).rejects.toThrow('23514');
  });

  it("publishes a file link as the public copy's URL, without the original's metadata, and records the file in the release", async () => {
    const pdf = await secretPdf();
    const fileId = await uploaded(labak, TENANT.labak, pdf, 'pdf');
    const imageId = await uploaded(labak, TENANT.labak, TEST_JPEG, 'jpeg');
    const { entryId, requestId } = await requestPublish(labak, TENANT.labak, 'news', news(imageId, fileLinkDoc(fileId)));
    expect(await processRequestById(requestId)).toMatchObject({ status: 'committed' });
    published.push(entryId);

    const result = await buildRelease(TENANT.labak);
    expect(result.status, JSON.stringify(result)).toBe('delivered');
    const entry = (result.bundle as Bundle).entries['news']!.find((e) => e.id === entryId)!;
    const href = JSON.stringify(entry.data).match(/"href":"([^"]+\.pdf)"/)?.[1];
    expect(href).toMatch(new RegExp(`/storage/v1/object/public/media-public/labak/${fileId}/leidbeiningar\\.pdf$`));

    // What the link can say of the file (MD-12): the original's size and its pages, and the renderer says them.
    expect(JSON.stringify(entry.data)).toContain(`"file":${JSON.stringify({ bytes: pdf.byteLength, pages: 1 })}`);

    const response = await fetch(href!);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    const copy = new Uint8Array(await response.arrayBuffer());
    expect(Buffer.from(copy).toString('latin1')).not.toMatch(/SECRET|OpenAction|JavaScript/);
    const read = await PDFDocument.load(copy, { updateMetadata: false });
    expect([read.getTitle(), read.getAuthor(), read.getPageCount()]).toEqual([undefined, undefined, 1]);

    const [release] = await ownerQuery<{ public_assets: string[] }>(`select public_assets from cms.releases where id = $1`, [result.releaseId]);
    expect(release!.public_assets).toContain(fileId);
  });

  it('refuses a file link in a field without the documents option', async () => {
    const fileId = await uploaded(demo, TENANT.demo, await secretPdf(), 'pdf');
    const { requestId } = await requestPublish(demo, TENANT.demo, 'event', { title: 'Viðburður', startDate: '2026-12-12', description: fileLinkDoc(fileId) });
    // The field's publish schema refuses the link (no documents option), as invalid data.
    expect(await processRequestById(requestId)).toMatchObject({ status: 'failed_validation', errors: { code: 'invalid_data' } });
  });

  it('refuses PDF bytes registered as an image without parsing them, in a module without documents', async () => {
    const pdf = await secretPdf();
    const id = randomUUID();
    const path = `${TENANT.demo}/${id}/mynd.jpg`;
    await demo.storage.from('media-private').upload(path, pdf, { contentType: 'image/jpeg' }).then(({ error }) => {
      // The bucket checks the declared type only; the server and the worker check the bytes.
      if (error) throw error;
    });
    const { createHash } = await import('node:crypto');
    await rpcAs(demo, 'register_asset', {
      p_asset_id: id, p_tenant_id: TENANT.demo, p_original_path: path, p_filename: 'mynd.jpg',
      p_mime: 'image/jpeg', p_bytes: pdf.byteLength, p_width: 8, p_height: 6, p_sha256: createHash('sha256').update(pdf).digest('hex'),
    });
    const { requestId } = await requestPublish(demo, TENANT.demo, 'event', { title: 'Viðburður', startDate: '2026-12-12', program: { gallery: [{ _key: 'g1', value: { _ref: id, _kind: 'asset', alt: 'Mynd' } }] } });
    expect(await processRequestById(requestId)).toMatchObject({ status: 'failed_validation', errors: { code: 'asset_mismatch', assetIds: [id] } });
  });

  it('refuses a PDF in an image field', async () => {
    const fileId = await uploaded(labak, TENANT.labak, await secretPdf(), 'pdf');
    const { requestId } = await requestPublish(labak, TENANT.labak, 'news', news(fileId, null));
    expect(await processRequestById(requestId)).toMatchObject({ status: 'failed_validation', errors: { code: 'asset_kind', assetIds: [fileId] } });
  });

  it('refuses an image as a link\'s file', async () => {
    const imageId = await uploaded(labak, TENANT.labak, TEST_JPEG, 'jpeg');
    const { requestId } = await requestPublish(labak, TENANT.labak, 'news', news(imageId, fileLinkDoc(imageId)));
    expect(await processRequestById(requestId)).toMatchObject({ status: 'failed_validation', errors: { code: 'asset_kind', assetIds: [imageId] } });
  });
});
