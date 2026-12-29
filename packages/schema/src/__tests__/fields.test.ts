import { describe, expect, it } from 'vitest';
import { date, image, link, text } from '../index.ts';
import { ACCEPTED_HREFS, REJECTED_HREFS } from '../../../rich-text/src/__tests__/href-cases.ts';

const id = '6f0d3c2e-8a41-4b7e-9c55-1d2e3f4a5b6c';

describe('text', () => {
  it('enforces max, required and single-line on publish', () => {
    const s = text({ label: 'L', required: true, max: 3 }).publishSchema();
    expect(s.safeParse('abc').success).toBe(true);
    expect(s.safeParse('abcd').success).toBe(false);
    expect(s.safeParse('').success).toBe(false);
    expect(s.safeParse(null).success).toBe(false);
    expect(text({ label: 'L' }).publishSchema().safeParse('a\nb').success).toBe(false);
    expect(text({ label: 'L', multiline: true }).publishSchema().safeParse('a\nb').success).toBe(true);
  });
  it('optional text accepts null on publish', () => {
    expect(text({ label: 'L' }).publishSchema().safeParse(null).success).toBe(true);
  });
});

describe('date', () => {
  const s = date({ label: 'D', required: true }).publishSchema();
  it('accepts real ISO dates only', () => {
    expect(s.safeParse('2025-02-28').success).toBe(true);
    expect(s.safeParse('2025-02-30').success).toBe(false);
    expect(s.safeParse('2025-2-3').success).toBe(false);
    expect(s.safeParse('2025-01-01T00:00:00Z').success).toBe(false);
  });
});

describe('link', () => {
  const s = link({ label: 'L' }).publishSchema();
  it('rejects javascript: URLs', () => {
    expect(s.safeParse({ href: 'javascript:alert(1)' }).success).toBe(false);
    expect(s.safeParse({ href: ' javascript:alert(1)' }).success).toBe(false);
    expect(s.safeParse({ href: 'data:text/html,x' }).success).toBe(false);
    expect(s.safeParse({ href: 'relative' }).success).toBe(false);
  });
  it.each(['https://labak.is@evil.com', 'https://u:p@x.is', 'http://user@x.is/a', 'https://:secret@x.is', 'HTTPS://U@X.IS'])(
    'rejects a URL with credentials: %s (decision 32)',
    (href) => {
      expect(s.safeParse({ href }).success).toBe(false);
    },
  );
  it('accepts an empty userinfo and mailto addresses (no credentials)', () => {
    expect(s.safeParse({ href: 'https://@x.is' }).data).toEqual({ href: 'https://x.is/' });
    expect(s.safeParse({ href: 'mailto:u:p@x.is' }).success).toBe(true);
  });
  it('accepts https, http, mailto and entry references', () => {
    expect(s.safeParse({ href: 'https://example.is/a?b=1' }).success).toBe(true);
    expect(s.safeParse({ href: 'http://example.is' }).success).toBe(true);
    expect(s.safeParse({ href: 'mailto:a@example.is' }).success).toBe(true);
    expect(s.safeParse({ entry: { _ref: id, _kind: 'entry' } }).success).toBe(true);
  });
  it('rejects malformed references and mixed shapes', () => {
    expect(s.safeParse({ entry: { _ref: 'x', _kind: 'entry' } }).success).toBe(false);
    expect(s.safeParse({ entry: { _ref: id, _kind: 'asset' } }).success).toBe(false);
    expect(s.safeParse({ href: 'https://a.is', entry: { _ref: id, _kind: 'entry' } }).success).toBe(false);
  });
  it('stores hrefs in canonical form (new URL(s).href)', () => {
    const cases: [string, string][] = [
      ['HTTPS://Example.com', 'https://example.com/'],
      ['Mailto:a@b.is', 'mailto:a@b.is'],
      ['ht\ttps://example.com', 'https://example.com/'],
      ['\u0001https://example.com', 'https://example.com/'],
    ];
    for (const [input, href] of cases) {
      const r = s.safeParse({ href: input });
      expect(r.success).toBe(true);
      expect(r.data).toEqual({ href });
    }
  });
  // The shared table of packages/rich-text: the link field and rich-text links follow one rule.
  it.each(ACCEPTED_HREFS)('accepts %j on draft and publish and stores %j', (input, href) => {
    for (const schema of [s, link({ label: 'L' }).draftSchema()]) {
      const r = schema.safeParse({ href: input });
      expect(r.success).toBe(true);
      expect(r.data).toEqual({ href });
    }
  });
  it.each(REJECTED_HREFS)('rejects %j on draft and publish', (input) => {
    expect(s.safeParse({ href: input }).success).toBe(false);
    expect(link({ label: 'L' }).draftSchema().safeParse({ href: input }).success).toBe(false);
  });
  it('projects a path unchanged', () => {
    expect(link({ label: 'L' }).project({ href: '/verk/x?a=1#b' }, {} as never)).toEqual({ href: '/verk/x?a=1#b' });
  });
  it('required link rejects null on publish; draft accepts it', () => {
    const r = link({ label: 'L', required: true });
    expect(r.publishSchema().safeParse(null).success).toBe(false);
    expect(r.draftSchema().safeParse(null).success).toBe(true);
  });
});

describe('image help', () => {

  it('carries the module\'s help text, keeps it through withOptions, and leaves it out when none is given', () => {
    const field = image({ label: 'Mynd', help: 'Kemur í stað myndbandsins.' });
    expect(field.help).toBe('Kemur í stað myndbandsins.');
    expect(field.withOptions({ label: 'Önnur' }).help).toBe('Kemur í stað myndbandsins.');
    expect(field.withOptions({ help: 'Ný' }).help).toBe('Ný');
    expect(image({ label: 'Mynd' })).not.toHaveProperty('help');
    // Copy only: the site's type is the same with or without it.
    expect(field.tsType()).toBe(image({ label: 'Mynd' }).tsType());
  });
});
