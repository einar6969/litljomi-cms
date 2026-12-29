// WR-17: the placeholder check. What counts as a standalone „XX“, and which of a draft's values are
// read for one: the texts an editor writes, never an address, a choice or a reference.
import { describe, expect, it } from 'vitest';
import type { FieldDescriptor } from '../form/descriptors';
import { CHECKS, findingsOf, placeholderCheck, placeholdersIn, placeholdersInRichText } from '../publish/checks';

const count = (text: string) => placeholdersIn(text).length;

describe('placeholdersIn', () => {
  it('finds a standalone XX, wherever it stands and whatever punctuation is around it', () => {
    for (const text of ['XX', 'Dagsetning XX', 'XX kemur síðar', 'Verð: XX kr.', '(XX)', '„XX“', 'XX.', 'XX,', 'XX%', 'Opið til XX!', 'lína\nXX\nlína', 'XX. öld']) {
      expect(count(text), text).toBe(1);
    }
    expect(placeholdersIn('Verð: XX kr.')).toEqual([6]);
  });

  it('counts each one: a time, a date, a range', () => {
    expect(count('kl. XX:XX')).toBe(2);
    expect(count('XX.XX.2027')).toBe(2);
    expect(count('XX-XX')).toBe(2);
    expect(count('XX/XX')).toBe(2);
    expect(count('XX og XX og XX')).toBe(3);
  });

  it('is not XXX, a longer Roman numeral, or a part of a word or a number', () => {
    for (const text of ['XXX', 'XXXX', 'XXI. öld', 'MXX', 'LXX', 'XXL bolur', 'FAXX', 'aXXa', '2XX', 'XX2', 'XX_1', '_XX', 'ÞXX', 'XXð', 'éXX']) {
      expect(count(text), text).toBe(0);
    }
    // A letter beyond the basic plane is a letter too.
    expect(count('\u{1D400}XX')).toBe(0);
    expect(count('XX\u{1D400}')).toBe(0);
  });

  it('is case-sensitive', () => {
    for (const text of ['xx', 'Xx', 'xX', 'verð xx kr.']) expect(count(text), text).toBe(0);
  });

  it('is not in an address: a web address, an email address, a path on the site', () => {
    for (const text of ['https://x.is/XX/', 'Sjá https://vefur.is/skjol/XX.pdf hér', 'www.x.is/XX', 'x.is/XX', 'vefur.is/a/XX/b', 'XX@x.is', 'postur@XX.is', 'mailto:XX', '/verk/XX', 'http://XX']) {
      expect(count(text), text).toBe(0);
    }
    // Beside an address, in the same text, it still counts.
    expect(count('Sjá https://x.is/verk og XX')).toBe(1);
  });
});

const text = (...parts: (string | { text: string; marks: { type: string; attrs?: Record<string, unknown> }[] })[]) => ({
  type: 'paragraph',
  content: parts.map((part) => (typeof part === 'string' ? { type: 'text', text: part } : { type: 'text', ...part })),
});
const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('placeholdersIn on a long run without spaces', () => {
  // Quadratic work here blocked the server for close to a minute at 100,000 characters. The bound is
  // of this process's CPU time and wide: one pass takes a few milliseconds.
  it('reads 200,000 characters once', () => {
    const run = 'XX:'.repeat(66_666);
    const before = process.cpuUsage();
    const found = placeholdersIn(run);
    const { user, system } = process.cpuUsage(before);
    expect(found).toHaveLength(66_666);
    expect([found[0], found[1], found.at(-1)]).toEqual([0, 3, 199_995]);
    expect((user + system) / 1000).toBeLessThan(1_000);
  });

  it('keeps each run to itself: an address does not silence the words around it', () => {
    expect(placeholdersIn('XX https://x.is/XX XX\nXX')).toEqual([0, 19, 22]);
  });
});

describe('placeholdersInRichText', () => {
  it('reads the text of every block, lists and quotes included', () => {
    expect(
      placeholdersInRichText(
        doc(
          text('Opnar XX'),
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'XX' }] },
          { type: 'bulletList', content: [{ type: 'listItem', content: [text('verð XX')] }] },
          { type: 'blockquote', content: [text('ekkert hér')] },
        ),
      ),
    ).toBe(3);
  });

  it('reads neighbouring text as one, whatever its marks: a half-bold XX is one, and fooXX is none', () => {
    expect(placeholdersInRichText(doc(text('verð ', { text: 'X', marks: [{ type: 'bold' }] }, 'X kr.')))).toBe(1);
    expect(placeholdersInRichText(doc(text({ text: 'foo', marks: [{ type: 'bold' }] }, 'XX')))).toBe(0);
    // A line break is a break.
    expect(placeholdersInRichText(doc({ type: 'paragraph', content: [{ type: 'text', text: 'foo' }, { type: 'hardBreak' }, { type: 'text', text: 'XX' }] }))).toBe(1);
  });

  it("never reads a link's address, only its words", () => {
    const link = (words: string, href: string) => ({ text: words, marks: [{ type: 'link', attrs: { href } }] });
    expect(placeholdersInRichText(doc(text('Sjá ', link('hér', 'https://x.is/XX'))))).toBe(0);
    expect(placeholdersInRichText(doc(text('Sjá ', link('XX', 'https://x.is/verk'))))).toBe(1);
    // An address that is the link's own words is an address.
    expect(placeholdersInRichText(doc(text(link('https://x.is/XX', 'https://x.is/XX'))))).toBe(0);
  });

  it("reads an image's alt text and caption, as the draft holds them", () => {
    const image = (attrs: Record<string, unknown>) => ({ type: 'image', attrs: { asset: { _ref: 'a1', _kind: 'asset' }, ...attrs } });
    expect(placeholdersInRichText(doc(image({ alt: 'XX' }), image({ alt: 'Hús', caption: 'Ljósmynd: XX' }), image({ alt: 'Hús' })))).toBe(2);
  });

  it('finds nothing in what is no document', () => {
    for (const value of [undefined, null, 'XX', 7, [], {}]) expect(placeholdersInRichText(value)).toBe(0);
  });
});

const FIELDS: FieldDescriptor[] = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'body', kind: 'richText', label: 'Meginmál', required: false },
  { key: 'cover', kind: 'image', label: 'Forsíðumynd', required: false },
  { key: 'film', kind: 'video', label: 'Myndband', required: false },
  { key: 'more', kind: 'link', label: 'Nánar', required: false },
  { key: 'kind', kind: 'select', label: 'Tegund', required: false, options: [{ value: 'XX', label: 'XX' }] },
  { key: 'related', kind: 'reference', label: 'Tengt', required: false, to: ['a'] },
  { key: 'when', kind: 'date', label: 'Dagur', required: false },
  { key: 'facts', kind: 'group', label: 'Staðreyndir', required: false, fields: [{ key: 'price', kind: 'text', label: 'Verð', required: false }] },
  { key: 'lines', kind: 'list', label: 'Línur', required: false, view: 'lines', of: { key: 'lines', kind: 'text', label: 'Lína', required: true } },
  {
    key: 'programme',
    kind: 'list',
    label: 'Dagskrá',
    required: false,
    of: { key: 'programme', kind: 'group', label: 'Liður', required: true, fields: [{ key: 'heading', kind: 'text', label: 'Fyrirsögn', required: true }] },
  },
  { key: 'pictures', kind: 'list', label: 'Myndir', required: false, view: 'gallery', of: { key: 'pictures', kind: 'image', label: 'Mynd', required: true } },
];

describe('placeholderCheck', () => {
  it('finds XX in text, rich text, alt text, a video\'s title, groups and list items, each at its path', () => {
    const data = {
      title: 'Opnar XX',
      body: doc(text('Verð XX kr., kl. XX:XX')),
      cover: { _ref: 'a1', _kind: 'asset', alt: 'XX' },
      film: { url: 'https://vimeo.com/1', title: 'XX', still: { _ref: 'a2', _kind: 'asset', alt: 'XX' } },
      facts: { price: 'XX kr.' },
      lines: [{ _key: 'a', value: 'Fyrsta' }, { _key: 'b', value: 'XX' }],
      programme: [{ _key: 'p', value: { heading: 'Setning XX' } }],
      pictures: [{ _key: 'g', value: { _ref: 'a3', _kind: 'asset', alt: 'Mynd af XX' } }],
    };
    expect(placeholderCheck(data, FIELDS)).toEqual([
      { check: 'placeholder', path: ['title'], count: 1 },
      { check: 'placeholder', path: ['body'], count: 3 },
      { check: 'placeholder', path: ['cover'], count: 1 },
      { check: 'placeholder', path: ['film'], count: 2 },
      { check: 'placeholder', path: ['facts', 'price'], count: 1 },
      { check: 'placeholder', path: ['lines', 1, 'value'], count: 1 },
      { check: 'placeholder', path: ['programme', 0, 'value', 'heading'], count: 1 },
      { check: 'placeholder', path: ['pictures', 0, 'value'], count: 1 },
    ]);
  });

  it('never reads an address, a choice, a reference or a date, nor a key the form does not describe', () => {
    const data = {
      more: { href: 'https://x.is/XX' },
      film: { url: 'https://vimeo.com/XX', title: 'Kvikmynd', still: null },
      kind: 'XX',
      related: { _ref: 'XX', _kind: 'entry' },
      when: 'XX',
      unknown: 'XX',
    };
    expect(placeholderCheck(data, FIELDS)).toEqual([]);
  });

  it('finds nothing in an empty draft, or in values of the wrong shape', () => {
    expect(placeholderCheck({}, FIELDS)).toEqual([]);
    expect(placeholderCheck({ title: 7, body: 'XX', cover: 'XX', film: 'XX', facts: 'XX', lines: 'XX', programme: [null, 'XX'] }, FIELDS)).toEqual([]);
  });

  it('is the first of the checks that ask before publishing', () => {
    expect(CHECKS).toEqual([placeholderCheck]);
    expect(findingsOf({ title: 'XX' }, FIELDS)).toEqual([{ check: 'placeholder', path: ['title'], count: 1 }]);
  });
});
