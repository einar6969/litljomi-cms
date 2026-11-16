// The one accept/reject table for a link's href (spec §5.2, §5.4): used by the rich-text tests
// (isSafeHref, canonicalHref, the document schema, Tiptap's isAllowedUri) and by the schema
// package's link field tests, so the two can never test different rules. Each accepted case names
// the canonical form that is stored.

/** [input, stored canonical form] */
export const ACCEPTED_HREFS: readonly (readonly [string, string])[] = [
  // An absolute address: the rule of before, unchanged.
  ['https://example.com', 'https://example.com/'],
  ['https://example.is/a?b=1', 'https://example.is/a?b=1'],
  ['http://example.is', 'http://example.is/'],
  ['mailto:a@example.is', 'mailto:a@example.is'],
  ['HTTPS://Example.com', 'https://example.com/'],
  ['Mailto:a@b.is', 'mailto:a@b.is'],
  ['ht\ttps://example.com', 'https://example.com/'],
  ['\u0001https://example.com', 'https://example.com/'],
  ['https://@x.is', 'https://x.is/'],
  ['mailto:u:p@x.is', 'mailto:u:p@x.is'],
  // A path on the site itself.
  ['/verk/ingolfstorg', '/verk/ingolfstorg'],
  ['/', '/'],
  ['/verk?flokkur=x', '/verk?flokkur=x'],
  ['/um-okkur#ferlid', '/um-okkur#ferlid'],
  ['/files/a.pdf', '/files/a.pdf'],
  ['/verk/ð', '/verk/%C3%B0'],
  ['/verk/%C3%B0', '/verk/%C3%B0'],
  ['/a/b?c=1#d', '/a/b?c=1#d'],
  ['/a//b', '/a//b'],
  ['/a/../b', '/b'],
  ['/a/./b', '/a/b'],
  ['/%2e/b', '/b'],
  ['/verk?', '/verk'],
  ['/verk?flokkur=á#ö', '/verk?flokkur=%C3%A1#%C3%B6'],
];

export const REJECTED_HREFS: readonly string[] = [
  // Not a path on this site.
  '//evil.example',
  '/\\evil.example',
  '/a\\b',
  '/verk\\',
  '/.//evil.example',
  '/%2e//evil.example',
  '/%2E//evil.example',
  '/a/..//evil.example',
  '/././/evil.example/x',
  // Whitespace or control characters, which browsers strip ("/\t/x" would become "//x").
  '/\tx',
  '/\t/evil.example',
  '/a b',
  '/a\nb',
  '/a\u0000b',
  '/a\u007fb',
  ' /verk',
  '/verk ',
  // Relative, but not to the site's root.
  'verk/x',
  '#anchor',
  '?q=1',
  'dld.is/verk',
  '',
  // Absolute, as before.
  'javascript:alert(1)',
  ' javascript:alert(1)',
  'data:',
  'data:text/html,x',
  'ftp://example.com',
  ' https://example.com',
  'https://example.com ',
  'https://labak.is@evil.com',
  'https://u:p@x.is',
  'http://user@x.is/a',
  'https://:secret@x.is',
  'HTTPS://U@X.IS',
];
