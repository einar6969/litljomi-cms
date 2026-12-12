import { describe, expect, it } from 'vitest';
import { richTextDocSchema } from '../doc-schema.ts';
import { fileLinkRefs } from '../plain-text.ts';
import { projectRichText, type RichTextResolver } from '../project.ts';

// A link to a file of the library (LB-32): stored as `asset`, delivered as the file's URL.
const F = '33333333-3333-4333-8333-333333333333';
const link = (attrs: object) => ({ type: 'text', text: 'skjal', marks: [{ type: 'link', attrs }] });
const docWith = (attrs: object) => ({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [link(attrs)] }] }] }] });
const base: RichTextResolver = { asset: () => null, entryPath: () => null };

describe('file links', () => {
  it('stores an asset target alone, never beside an href or an entry', () => {
    expect(richTextDocSchema.safeParse(docWith({ asset: { _ref: F, _kind: 'asset' } })).success).toBe(true);
    expect(richTextDocSchema.safeParse(docWith({ asset: { _ref: F, _kind: 'asset' }, href: 'https://a.is' })).success).toBe(false);
    expect(richTextDocSchema.safeParse(docWith({ asset: { _ref: F, _kind: 'entry' } })).success).toBe(false);
    expect(richTextDocSchema.safeParse(docWith({ asset: { _ref: 'F', _kind: 'asset' } })).success).toBe(false);
  });

  it('lists the files linked to, at any depth', () => {
    expect(fileLinkRefs(richTextDocSchema.parse(docWith({ asset: { _ref: F, _kind: 'asset' } })))).toEqual([F]);
    expect(fileLinkRefs(richTextDocSchema.parse(docWith({ href: 'https://a.is' })))).toEqual([]);
  });

  it("projects to the file's https URL; without a resolver, or with an unsafe URL, the mark is removed", () => {
    const doc = richTextDocSchema.parse(docWith({ asset: { _ref: F, _kind: 'asset' } }));
    const marks = (r: RichTextResolver) => JSON.stringify(projectRichText(doc, r)).match(/"marks":\[[^\]]*\]/g) ?? [];
    expect(marks({ ...base, file: (id) => (id === F ? { url: 'https://x.supabase.co/m/a.pdf' } : null) })).toEqual(['"marks":[{"type":"link","attrs":{"href":"https://x.supabase.co/m/a.pdf"}}]']);
    expect(marks(base)).toEqual([]);
    expect(marks({ ...base, file: () => ({ url: 'javascript:alert(1)' }) })).toEqual([]);
    expect(marks({ ...base, file: () => ({ url: 'http://x.is/a.pdf' }) })).toEqual([]);
  });
});
