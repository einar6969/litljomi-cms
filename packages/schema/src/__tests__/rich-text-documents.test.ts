import { describe, expect, it } from 'vitest';
import { defineType, group, list, resolveAsset, resolveFile, richText, supportsDocuments, text, type ProjectionContext, type PublicAsset } from '../index.ts';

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

  it('a module takes documents when any rich-text field has the option, in a list or a group too', () => {
    expect(supportsDocuments({ types: [type({})] })).toBe(false);
    expect(supportsDocuments({ types: [type({ body: richText({ label: 'B' }) as never })] })).toBe(false);
    expect(supportsDocuments({ types: [type({ body: richText({ label: 'B', documents: true }) as never })] })).toBe(true);
    expect(supportsDocuments({ types: [type({ items: list(richText({ label: 'B', documents: true }), { label: 'L' }) as never })] })).toBe(true);
    expect(supportsDocuments({ types: [type({ g: group({ label: 'G', fields: { b: richText({ label: 'B', documents: true }) } }) as never })] })).toBe(true);
  });
});
