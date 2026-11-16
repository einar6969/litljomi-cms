import { describe, expect, it } from 'vitest';
import { canonicalHref, isSafeHref, richTextDocSchema } from '../index.ts';
import { isAllowedUri } from '../tiptap.ts';
import { ACCEPTED_HREFS, REJECTED_HREFS } from './href-cases.ts';

const linked = (href: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href } }] }] }],
});
const storedHref = (data: unknown): unknown =>
  (data as { content: { content: { marks: { attrs: { href: unknown } }[] }[] }[] }).content[0]!.content[0]!.marks[0]!.attrs.href;

describe('the one link rule', () => {
  describe.each(ACCEPTED_HREFS)('accepts %j', (input, canonical) => {
    it('isSafeHref and isAllowedUri', () => {
      expect(isSafeHref(input)).toBe(true);
      expect(isAllowedUri(input)).toBe(true);
    });
    it(`stores ${JSON.stringify(canonical)}`, () => {
      expect(canonicalHref(input)).toBe(canonical);
      const r = richTextDocSchema.safeParse(linked(input));
      expect(r.success).toBe(true);
      expect(storedHref(r.data)).toBe(canonical);
    });
    it('the stored form is itself accepted and unchanged', () => {
      expect(isSafeHref(canonical)).toBe(true);
      expect(canonicalHref(canonical)).toBe(canonical);
    });
  });

  it.each(REJECTED_HREFS)('rejects %j', (input) => {
    expect(isSafeHref(input)).toBe(false);
    expect(canonicalHref(input)).toBeNull();
    expect(isAllowedUri(input)).toBe(false);
    expect(richTextDocSchema.safeParse(linked(input)).success).toBe(false);
  });
});
