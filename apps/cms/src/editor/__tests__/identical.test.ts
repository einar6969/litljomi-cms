// The same file already in the library (editor/media/identical.ts; SI-09).
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import { hashOf, identicalFile, sameNameFile } from '../media/identical';

const ROW = { id: 'a1', filename: 'Rúgbrauð', default_alt: 'Brauð', caption: null, width: 8, height: 8, bytes: 3, thumb_path: 't/a1/thumb/480.webp' };
function clientOf(answer: { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const chain: Record<string, unknown> = { then: (resolve: (a: unknown) => unknown) => Promise.resolve(answer).then(resolve) };
  for (const m of ['select', 'eq', 'is', 'order', 'limit']) chain[m] = (...args: unknown[]) => (calls.push([m, ...args]), chain);
  const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'http://signed' }, error: null }));
  return { calls, client: { from: (table: string) => (calls.push(['from', table]), chain), storage: { from: () => ({ createSignedUrl }) } } as unknown as SupabaseClient };
}

describe('hashOf', () => {
  it("is the file's SHA-256 in hex, as the server derives it", async () => {
    await expect(hashOf(new Blob([new Uint8Array([1, 2, 3])]))).resolves.toBe(createHash('sha256').update(new Uint8Array([1, 2, 3])).digest('hex'));
  });
  it('is null when the file cannot be read', async () => {
    await expect(hashOf({ arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as Blob)).resolves.toBeNull();
  });
});

describe('identicalFile', () => {
  it("asks for the tenant's file with the hash, outside the trash, and signs its thumbnail", async () => {
    const { client, calls } = clientOf({ data: [ROW], error: null });
    await expect(identicalFile(client, 'tenant-1', 'h')).resolves.toEqual({ id: 'a1', filename: 'Rúgbrauð', defaultAlt: 'Brauð', caption: null, width: 8, height: 8, bytes: 3, thumbUrl: 'http://signed' });
    expect(calls).toEqual(expect.arrayContaining([['from', 'asset_list'], ['eq', 'tenant_id', 'tenant-1'], ['eq', 'sha256', 'h'], ['is', 'archived_at', null]]));
  });
  it('answers only with a file of the kind asked for', async () => {
    const { client, calls } = clientOf({ data: [], error: null });
    await identicalFile(client, 't', 'h', 'image');
    expect(calls).toContainEqual(['eq', 'kind', 'image']);
    const any = clientOf({ data: [], error: null });
    await identicalFile(any.client, 't', 'h');
    expect(any.calls.some((c) => c[1] === 'kind')).toBe(false);
  });
  it('is null for no file, and for an answer that failed: the upload then goes on', async () => {
    await expect(identicalFile(clientOf({ data: [], error: null }).client, 't', 'h')).resolves.toBeNull();
    await expect(identicalFile(clientOf({ data: null, error: { code: '500' } }).client, 't', 'h')).resolves.toBeNull();
    await expect(identicalFile({ from: () => { throw new Error('x'); } } as unknown as SupabaseClient, 't', 'h')).resolves.toBeNull();
  });
});

describe('an SVG that is there already (decision 122.7)', () => {
  it('comes with the address of its original, since it has no thumbnail', async () => {
    const row = { id: 'a', filename: 'Merki.svg', mime: 'image/svg+xml', default_alt: null, caption: null, width: 120, height: 40, bytes: 10, original_path: 't/a/merki.svg', thumb_path: null };
    const { client } = clientOf({ data: [row], error: null });
    const file = await identicalFile(client, 't', 'f'.repeat(64), 'image');
    expect(file).toEqual({ id: 'a', filename: 'Merki.svg', defaultAlt: null, caption: null, width: 120, height: 40, bytes: 10, thumbUrl: 'http://signed' });
  });
});

describe('sameNameFile', () => {
  function library(files: unknown, usage: unknown) {
    const calls: unknown[][] = [];
    const answers: Record<string, unknown> = { asset_list: files, asset_usage: usage };
    const from = (table: string) => {
      const chain: Record<string, unknown> = { then: (resolve: (a: unknown) => unknown) => Promise.resolve(answers[table]).then(resolve) };
      for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit']) chain[m] = (...args: unknown[]) => (calls.push([table, m, ...args]), chain);
      return chain;
    };
    return { calls, client: { from } as unknown as SupabaseClient };
  }
  const FILES = { data: [{ id: 'new', filename: 'Verðskrá' }, { id: 'old', filename: 'Verðskrá' }], error: null };

  it("is the tenant's file of that name and kind that a draft uses", async () => {
    const { client, calls } = library(FILES, { data: [{ asset_id: 'old' }], error: null });
    await expect(sameNameFile(client, 'tenant-1', 'Verðskrá', 'document')).resolves.toEqual({ id: 'old', filename: 'Verðskrá' });
    expect(calls).toEqual(expect.arrayContaining([
      ['asset_list', 'eq', 'tenant_id', 'tenant-1'], ['asset_list', 'eq', 'name', 'Verðskrá'], ['asset_list', 'eq', 'kind', 'document'], ['asset_list', 'is', 'archived_at', null],
      ['asset_usage', 'eq', 'tenant_id', 'tenant-1'], ['asset_usage', 'eq', 'in_draft', true],
    ]));
  });
  it('is null for a file nothing uses, a name a clipboard gives, no name, and an answer that failed', async () => {
    await expect(sameNameFile(library(FILES, { data: [], error: null }).client, 't', 'Verðskrá', 'document')).resolves.toBeNull();
    const pasted = library(FILES, { data: [{ asset_id: 'old' }], error: null });
    await expect(sameNameFile(pasted.client, 't', 'image.png', 'image')).resolves.toBeNull();
    await expect(sameNameFile(pasted.client, 't', null, 'image')).resolves.toBeNull();
    expect(pasted.calls).toEqual([]);
    await expect(sameNameFile(library({ data: null, error: { code: '500' } }, FILES).client, 't', 'x', 'image')).resolves.toBeNull();
    await expect(sameNameFile(library(FILES, { data: null, error: { code: '500' } }).client, 't', 'x', 'image')).resolves.toBeNull();
  });
});
