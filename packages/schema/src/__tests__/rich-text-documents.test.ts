import { describe, expect, it } from 'vitest';
import { defineType, entryContentHash, group, list, resolveAsset, resolveFile, richText, supportsDocuments, text, type ProjectionContext, type PublicAsset } from '../index.ts';

// The rich-text field's `documents` option (LB-32): enforced on publish, and the module's capability.
const F = '33333333-3333-4333-8333-333333333333';
const withFileLink = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'skjal', marks: [{ type: 'link', attrs: { asset: { _ref: F, _kind: 'asset' } } }] }] }] };
const asset = (mime: string): PublicAsset => ({ id: F, url: 'https://x.supabase.co/m/a', width: 0, height: 0, mime, alt: '', focal: null, caption: null, credit: null });
const ctx = (mime: string): ProjectionContext => ({ asset: () => asset(mime), entry: () => null });
const type = (fields: Record<string, ReturnType<typeof text>>) =>
  defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'T' }), ...fields }, preview: { title: 'title' }, orderBy: 'title' });

describe('richText documents option', () => {
  it('is absent unless on', () => {
    expect('documents' in richText({ label: 'R' })).toBe(false);
    expect(richText({ label: 'R', documents: true }).documents).toBe(true);
  });

  it('refuses a file link on publish without the option, and takes it with it; a draft takes it either way', () => {
    expect(richText({ label: 'R' }).publishSchema().safeParse(withFileLink).success).toBe(false);
    expect(richText({ label: 'R' }).draftSchema().safeParse(withFileLink).success).toBe(true);
    expect(richText({ label: 'R', documents: true }).publishSchema().safeParse(withFileLink).success).toBe(true);
  });

  it('projects a file link to a PDF only, and only with the option', () => {
    const href = (on: boolean, mime: string) => JSON.stringify(richText({ label: 'R', documents: on }).project(withFileLink as never, ctx(mime)));
    expect(href(true, 'application/pdf')).toContain('"href":"https://x.supabase.co/m/a"');
    expect(href(true, 'image/jpeg')).not.toContain('href');
    expect(href(false, 'application/pdf')).not.toContain('href');
  });

  it('never resolves a PDF as an image, nor an image as a file', () => {
    expect(resolveAsset(ctx('application/pdf'), F)).toBeNull();
    expect(resolveAsset(ctx('image/png'), F)?.mime).toBe('image/png');
    expect(resolveFile(ctx('application/pdf'), F)).toEqual({ url: 'https://x.supabase.co/m/a' });
    expect(resolveFile(ctx('image/png'), F)).toBeNull();
  });

  it('the size and page count of a file change nothing but the link to it', () => {
    const facts = (id: string) => ({ ...asset(id === F ? 'application/pdf' : 'image/png'), bytes: 2_516_582, pages: 18 });
    const known: ProjectionContext = { asset: facts, entry: () => null };
    const before: ProjectionContext = { asset: (id) => asset(id === F ? 'application/pdf' : 'image/png'), entry: () => null };
    const field = richText({ label: 'R', documents: true, images: true });
    const image = { type: 'image', attrs: { asset: { _ref: '44444444-4444-4444-8444-444444444444', _kind: 'asset' }, alt: 'x' } };
    const plain = { type: 'doc', content: [image, { type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href: 'https://a.is/x.pdf' } }] }] }] };
    const record = (value: unknown, ctx: ProjectionContext) => ({ id: F, slug: 's', title: 't', sortAt: null, firstPublishedAt: 'x', lastPublishedAt: 'x', schemaVersion: 1, data: { body: field.project(value as never, ctx), image: resolveAsset(ctx, '44444444-4444-4444-8444-444444444444') } });
    // Without a link to a document: the same data to the last key, and so the same hash.
    expect(JSON.stringify(record(plain, known))).toBe(JSON.stringify(record(plain, before)));
    expect(entryContentHash(record(plain, known) as never)).toBe(entryContentHash(record(plain, before) as never));
    // With one: only the link's own facts are new.
    expect(JSON.stringify(record(withFileLink, known)).replace(',"file":{"bytes":2516582,"pages":18}', '')).toBe(JSON.stringify(record(withFileLink, before)));
    expect(entryContentHash(record(withFileLink, known) as never)).not.toBe(entryContentHash(record(withFileLink, before) as never));
  });

  it('a module takes documents when any rich-text field has the option, in a list or a group too', () => {
    expect(supportsDocuments({ types: [type({})] })).toBe(false);
    expect(supportsDocuments({ types: [type({ body: richText({ label: 'B' }) as never })] })).toBe(false);
    expect(supportsDocuments({ types: [type({ body: richText({ label: 'B', documents: true }) as never })] })).toBe(true);
    expect(supportsDocuments({ types: [type({ items: list(richText({ label: 'B', documents: true }), { label: 'L' }) as never })] })).toBe(true);
    expect(supportsDocuments({ types: [type({ g: group({ label: 'G', fields: { b: richText({ label: 'B', documents: true }) } }) as never })] })).toBe(true);
  });
});
