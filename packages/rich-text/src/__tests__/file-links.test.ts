import { describe, expect, it } from 'vitest';
import { richTextDocSchema } from '../doc-schema.ts';
import { fileFacts, fileSize } from '../file-facts.ts';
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

  it('with what is known of the file, and exactly as before when nothing is', () => {
    const doc = richTextDocSchema.parse(docWith({ asset: { _ref: F, _kind: 'asset' } }));
    const attrs = (facts: object) => {
      const text = JSON.stringify(projectRichText(doc, { ...base, file: () => ({ url: 'https://x.is/a.pdf', ...facts }) }));
      return JSON.parse(/"attrs":(\{.*?\})\}\]/.exec(text)![1]!) as unknown;
    };
    expect(attrs({ bytes: 2_516_582, pages: 18 })).toEqual({ href: 'https://x.is/a.pdf', file: { bytes: 2_516_582, pages: 18 } });
    expect(attrs({ bytes: 900 })).toEqual({ href: 'https://x.is/a.pdf', file: { bytes: 900, pages: null } });
    for (const nothing of [{}, { bytes: null, pages: null }, { bytes: 0, pages: -1 }, { bytes: '900', pages: 1.5 }]) expect(attrs(nothing)).toEqual({ href: 'https://x.is/a.pdf' });
  });
});

describe('what a visitor is told of a document', () => {
  it.each([
    [{ bytes: 2_516_582, pages: 18 }, 'PDF, 2,4 MB, 18 síður'],
    [{ bytes: 61_952, pages: 1 }, 'PDF, 60,5 KB, 1 síða'],
    [{ bytes: 2_097_152, pages: 21 }, 'PDF, 2 MB, 21 síða'],
    [{ bytes: 512, pages: 11 }, 'PDF, 512 B, 11 síður'],
    [{ bytes: null, pages: 111 }, 'PDF, 111 síður'],
    [{ bytes: 1_048_575, pages: null }, 'PDF, 1 MB'],
  ])('%j', (facts, words) => {
    expect(fileFacts(facts).replaceAll('\u00a0', ' ')).toBe(words);
  });
  it('a number and its unit stay on one line', () => {
    expect(fileSize(2048)).toBe('2\u00a0KB');
  });
});
