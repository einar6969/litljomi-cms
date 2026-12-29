// Phase V, increment 3 (F1): what guides the editor under a field, as pure functions. Help is the
// module's copy; a notice informs and never refuses.
import { boolean, date, datetime, defineType, group, image, link, list, number, reference, richText, select, text, video } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { fitPaste } from '@/ui/LostText';
import { describeFields, type FieldDescriptor } from '../form/descriptors';
import { looksLikeEmail, looksLikePhone } from '../form/formats';
import { isSingular } from '../overview';
import { countWords, fieldNotices, helpLines, isNearLimit, lengthMarks, overLimit, tooSmall } from '../form/guide';
import { refusedFields } from '../publish/refusal';
import type { PublicationStatusRow } from '../publish/status';

const g = t.editor.guide;
const OPTIONS = [
  { value: 'event', label: 'Viðburður' },
  { value: 'news', label: 'Frétt' },
];
const fieldOf = (over: Partial<FieldDescriptor>): FieldDescriptor => ({ key: 'x', kind: 'text', label: 'Reitur', required: false, ...over });

describe('the options reach the form for every field kind', () => {
  const help = 'Hjálp';
  const helpWhen = [{ field: 'kind', equals: 'event', help: 'Bættu við lokatíma.' }];
  const o = { help, helpWhen };
  const type = defineType({
    name: 'thing',
    version: 1,
    label: 'T',
    fields: {
      kind: select({ label: 'K', options: OPTIONS }),
      text: text({ label: 'L', ...o }),
      number: number({ label: 'L', ...o }),
      boolean: boolean({ label: 'L', ...o }),
      date: date({ label: 'L', ...o }),
      datetime: datetime({ label: 'L', ...o }),
      select: select({ label: 'L', options: OPTIONS, ...o }),
      link: link({ label: 'L', ...o }),
      image: image({ label: 'L', ...o }),
      video: video({ label: 'L', ...o }),
      richText: richText({ label: 'L', ...o }),
      reference: reference({ label: 'L', to: ['thing'], ...o }),
      group: group({ label: 'L', fields: { a: text({ label: 'A' }) }, ...o }),
      list: list(text({ label: 'A' }), { label: 'L', ...o }),
    },
    preview: { title: 'text' },
    orderBy: 'text',
  });

  it('help and helpWhen are described for each of the thirteen kinds, as plain data', () => {
    const described = describeFields(type).filter((f) => f.key !== 'kind');
    expect(described.map((f) => f.kind).sort()).toEqual(['boolean', 'date', 'datetime', 'group', 'image', 'link', 'list', 'number', 'reference', 'richText', 'select', 'text', 'video']);
    for (const field of described) {
      expect(field.help, field.kind).toBe(help);
      expect(field.helpWhen, field.kind).toEqual(helpWhen);
      expect(Object.isFrozen(field.helpWhen), field.kind).toBe(false);
    }
    expect(JSON.parse(JSON.stringify(described))).toEqual(described);
  });

  it('a field without them is described exactly as before', () => {
    const [plain] = describeFields(defineType({ name: 'p', version: 1, label: 'P', fields: { title: text({ label: 'T', max: 80 }) }, preview: { title: 'title' }, orderBy: 'title' }));
    expect(plain).toEqual({ key: 'title', kind: 'text', label: 'T', required: false, max: 80, multiline: false });
  });

  it('format, target, sizes, words and the empty word are described; a rule goes to the field it is said at, with the other label', () => {
    const words = { choose: 'Velja verk', replace: 'Skipta um verk', remove: 'Fjarlægja verk', search: 'Leita að verki', none: 'Ekkert verk passar við leitina.' };
    const described = describeFields(
      defineType({
        name: 'event',
        version: 1,
        label: 'E',
        fields: {
          title: text({ label: 'T', target: { words: 8 } }),
          email: text({ label: 'Netfang', format: 'email' }),
          starts: date({ label: 'Byrjar' }),
          ends: date({ label: 'Endar' }),
          picture: image({ label: 'Mynd', minWidth: 1600, minHeight: 900 }),
          lines: list(text({ label: 'Lína', max: 40 }), { label: 'Línur', empty: 'Engar línur enn.' }),
          other: reference({ label: 'Verk', to: ['event'], words }),
          when: group({ label: 'Tími', fields: { from: datetime({ label: 'Frá' }), to: datetime({ label: 'Til' }) }, rules: [{ kind: 'notBefore', field: 'to', other: 'from' }] }),
        },
        preview: { title: 'title' },
        orderBy: 'starts',
        rules: [{ kind: 'notBefore', field: 'ends', other: 'starts' }],
      }),
    );
    const by = Object.fromEntries(described.map((f) => [f.key, f]));
    expect(by.title!.target).toEqual({ words: 8 });
    expect(by.email!.format).toBe('email');
    expect([by.picture!.minWidth, by.picture!.minHeight]).toEqual([1600, 900]);
    expect(by.lines!.empty).toBe('Engar línur enn.');
    expect(by.other!.words).toEqual(words);
    expect(by.ends!.rules).toEqual([{ kind: 'notBefore', other: 'starts', otherLabel: 'Byrjar' }]);
    expect(by.starts!.rules).toBeUndefined();
    expect(by.when!.fields!.find((f) => f.key === 'to')!.rules).toEqual([{ kind: 'notBefore', other: 'from', otherLabel: 'Frá' }]);
  });
});

describe('help that applies only when it applies (WR-04)', () => {
  const field = fieldOf({
    help: 'Alltaf.',
    helpWhen: [
      { field: 'kind', equals: 'event', help: 'Þú valdir viðburð: bættu við lokatíma.' },
      { field: 'free', equals: true, help: 'Ókeypis.' },
      { field: 'seats', equals: 0, help: 'Engin sæti.' },
    ],
  });

  it('the field’s own line first, then each line whose sibling holds its value', () => {
    expect(helpLines(field, {})).toEqual(['Alltaf.']);
    expect(helpLines(field, { kind: 'event' })).toEqual(['Alltaf.', 'Þú valdir viðburð: bættu við lokatíma.']);
    expect(helpLines(field, { kind: 'news', free: true, seats: 0 })).toEqual(['Alltaf.', 'Ókeypis.', 'Engin sæti.']);
  });

  it('compares the stored value exactly: no line for a missing sibling, another type or a near miss', () => {
    expect(helpLines(field, { free: 'true', seats: '0', kind: 'Event' })).toEqual(['Alltaf.']);
    expect(helpLines(field, { seats: undefined, free: null })).toEqual(['Alltaf.']);
    expect(helpLines(fieldOf({}), { kind: 'event' })).toEqual([]);
  });
});

describe('length: a counter near the limit, the excess once over, a soft target (WR-03)', () => {
  it('the counter stands in the last fifth before the limit, and at it', () => {
    expect([63, 64, 80, 81].map((n) => isNearLimit(n, 80))).toEqual([false, true, true, false]);
    expect(lengthMarks({ max: 80 }, 'a'.repeat(63)).count).toBeNull();
    expect(lengthMarks({ max: 80 }, 'a'.repeat(64)).count).toBe('64 af 80');
    expect(lengthMarks({ max: 80 }, 'a'.repeat(80)).count).toBe('80 af 80');
    // Once over, the notice says by how much; the quiet counter steps aside.
    expect(lengthMarks({ max: 80 }, 'a'.repeat(81)).count).toBeNull();
    expect(lengthMarks({}, 'a'.repeat(500)).count).toBeNull();
  });

  it('over the limit is a notice with the excess, singular after 1 and 21 but not 11', () => {
    expect(overLimit(80, 80)).toBeNull();
    expect(overLimit(500, undefined)).toBeNull();
    expect(overLimit(81, 80)).toEqual({ code: 'tooLong', text: g.overOne.replace('{n}', '1').replace('{max}', '80'), said: g.overSaid });
    expect(overLimit(92, 80)!.text).toBe(g.overMany.replace('{n}', '12').replace('{max}', '80'));
    expect([1, 11, 21, 111, 101].map(isSingular)).toEqual([true, false, true, false, true]);
    expect(overLimit(91, 80)!.text).toContain('11 stöfum');
    expect(overLimit(101, 80)!.text).toContain('21 staf ');
  });

  it('a text field over its limit has the notice; nothing else about a text refuses or warns', () => {
    const title = fieldOf({ max: 10 });
    expect(fieldNotices(title, 'a'.repeat(10))).toEqual([]);
    expect(fieldNotices(title, 'a'.repeat(13)).map((n) => n.code)).toEqual(['tooLong']);
    expect(fieldNotices(title, undefined)).toEqual([]);
    expect(fieldNotices(title, 13)).toEqual([]);
  });

  it('a soft target is quiet text with how much of it is written, in words or characters, and never a notice', () => {
    expect(countWords('  eitt tvö\n þrjú ')).toBe(3);
    expect(countWords('')).toBe(0);
    const words = fieldOf({ target: { words: 4 } });
    expect(lengthMarks(words, 'eitt tvö').target).toEqual({ text: g.targetWords.replace('{n}', '4').replace('{count}', '2'), share: 0.5 });
    expect(lengthMarks(words, 'a b c d e f g h').target!.share).toBe(1);
    expect(fieldNotices(words, 'a b c d e f g h')).toEqual([]);
    expect(lengthMarks(fieldOf({ target: { characters: 160 } }), 'a'.repeat(40)).target).toEqual({ text: g.targetCharactersMany.replace('{n}', '160').replace('{count}', '40'), share: 0.25 });
    expect(lengthMarks(fieldOf({ target: { characters: 21 } }), '').target!.text).toBe(g.targetCharactersOne.replace('{n}', '21').replace('{count}', '0'));
    expect(lengthMarks(fieldOf({}), 'texti').target).toBeNull();
  });
});

describe('formats notify, they never refuse (WR-06)', () => {
  it('an email: only the obvious slips', () => {
    for (const ok of ['jon@example.is', ' jon.jonsson+vef@postur.example.co.uk ', 'ÞÓRA@dæmi.is', 'a@b.io']) expect(looksLikeEmail(ok), ok).toBe(true);
    for (const slip of ['jon', 'jon@', 'jon@example', 'jon example.is', 'jon@@example.is', 'jon@example.', 'jon@.is', 'jon @example.is', 'jon@example.i']) expect(looksLikeEmail(slip), slip).toBe(false);
  });

  it('a phone number: Icelandic with or without +354, spaces and hyphens, and international ones', () => {
    for (const ok of ['5551234', '555 1234', '555-1234', '+354 555 1234', '+3545551234', '00354 555 1234', '(555) 1234', '+44 20 7946 0958', '+1 (212) 555-0100', '112', '1700', ' 555 1234 ', '(+354) 555 1234', '555–1234', '555‐1234', '555 1234 / 555 5678', '555 1234, 555 5678', '555 1234; 555 5678', '555 1234 og 555 5678', '+354 555 1234/+354 555 5678']) expect(looksLikePhone(ok), ok).toBe(true);
    for (const slip of ['555 123', '55512', 'sími 555 1234', '555 1234 innanhúss 12', '5551234a', '+', '++354 555 1234', '1234567890123456', 'jon@example.is', '555 1234 /', '555 1234 / 55512', '555 1234 og sími', '((+354 555 1234', '555/1234', '555,1234', '555;1234', '112 / 1700', '555 1234 / 112']) expect(looksLikePhone(slip), slip).toBe(false);
  });

  it('a value that looks wrong gets a patient notice; an empty one and a plain text field get none', () => {
    const email = fieldOf({ format: 'email' });
    expect(fieldNotices(email, 'jon@example')).toEqual([{ code: 'email', text: g.email, patient: true }]);
    expect(fieldNotices(email, 'jon@example.is')).toEqual([]);
    expect(fieldNotices(email, '  ')).toEqual([]);
    expect(fieldNotices(fieldOf({ format: 'phone' }), '555 12')).toEqual([{ code: 'phone', text: g.phone, patient: true }]);
    expect(fieldNotices(fieldOf({}), 'jon@example')).toEqual([]);
  });
});

describe('rules across fields notify, they never refuse (WR-06)', () => {
  const ends = fieldOf({ key: 'ends', kind: 'date', rules: [{ kind: 'notBefore', other: 'starts', otherLabel: 'Byrjar' }] });
  const to = fieldOf({ key: 'to', kind: 'datetime', rules: [{ kind: 'notBefore', other: 'from', otherLabel: 'Frá' }] });

  it('an end before its start is said at the end, naming the other field in quotes', () => {
    expect(fieldNotices(ends, '2027-03-01', { starts: '2027-03-02' })).toEqual([{ code: 'notBefore:starts', text: 'Þessi dagsetning er á undan reitnum „Byrjar“.' }]);
    expect(fieldNotices(ends, '2027-03-02', { starts: '2027-03-02' })).toEqual([]);
    expect(fieldNotices(ends, '2027-03-03', { starts: '2027-03-02' })).toEqual([]);
  });

  it('says nothing while either side is empty or unreadable', () => {
    expect(fieldNotices(ends, undefined, { starts: '2027-03-02' })).toEqual([]);
    expect(fieldNotices(ends, '2027-03-01', {})).toEqual([]);
    expect(fieldNotices(ends, '2027-03-01', { starts: 'bráðum' })).toEqual([]);
  });

  it('two times are compared as instants, whatever offsets they were stored with', () => {
    expect(fieldNotices(to, '2027-03-01T10:00:00+00:00', { from: '2027-03-01T12:00:00+02:00' })).toEqual([]);
    expect(fieldNotices(to, '2027-03-01T09:59:00+00:00', { from: '2027-03-01T12:00:00+02:00' })).toEqual([{ code: 'notBefore:from', text: 'Þessi tími er á undan reitnum „Frá“.' }]);
  });
});

describe('a picture too small for its place (MD-13)', () => {
  it('says so with both sizes, and nothing when the size is not known or the place names none', () => {
    const both = { minWidth: 1600, minHeight: 900 };
    expect(tooSmall(both, { width: 1600, height: 900 })).toBeNull();
    expect(tooSmall(both, null)).toBeNull();
    expect(tooSmall(both, undefined)).toBeNull();
    expect(tooSmall({}, { width: 10, height: 10 })).toBeNull();
    expect(tooSmall(both, { width: 800, height: 1200 })!.text).toBe(g.smallBoth.replace('{width}', '800').replace('{height}', '1200').replace('{minWidth}', '1600').replace('{minHeight}', '900'));
    expect(tooSmall({ minWidth: 1600 }, { width: 800, height: 600 })!.text).toBe(g.smallWidth.replace('{width}', '800').replace('{minWidth}', '1600'));
    expect(tooSmall({ minHeight: 900 }, { width: 800, height: 600 })!.text).toBe(g.smallHeight.replace('{height}', '600').replace('{minHeight}', '900'));
    expect(tooSmall({ minHeight: 900 }, { width: 10, height: 900 })).toBeNull();
  });

  it('is the image field’s notice once the library has told its size', () => {
    const picture = fieldOf({ kind: 'image', minWidth: 1600 });
    const value = { _ref: '00000000-0000-4000-8000-0000000000a1', _kind: 'asset', alt: '' };
    expect(fieldNotices(picture, value)).toEqual([]);
    expect(fieldNotices(picture, value, {}, { picture: { width: 640, height: 480 } }).map((n) => n.code)).toEqual(['tooSmall']);
  });
});

describe('a paste into a field with a hard limit is cut where the room ends, and what did not fit is kept (WR-03)', () => {
  it('keeps the text already there and cuts the pasted text', () => {
    expect(fitPaste({ value: 'abc', start: 3, end: 3, pasted: 'defgh', limit: 6, oneLine: true })).toEqual({ next: 'abcdef', lost: 'gh' });
    expect(fitPaste({ value: 'abcXYZ', start: 3, end: 6, pasted: '12345', limit: 6, oneLine: true })).toEqual({ next: 'abc123', lost: '45' });
    expect(fitPaste({ value: 'abcdef', start: 0, end: 0, pasted: 'zz', limit: 6, oneLine: true })).toEqual({ next: 'abcdef', lost: 'zz' });
    expect(fitPaste({ value: 'ab', start: 1, end: 1, pasted: 'x', limit: 6, oneLine: true })).toEqual({ next: 'axb', lost: '' });
  });

  it('never cuts a character of two units in half: the one that straddles the limit goes to what did not fit', () => {
    expect(fitPaste({ value: '', start: 0, end: 0, pasted: 'abcde😀f', limit: 6, oneLine: true })).toEqual({ next: 'abcde', lost: '😀f' });
    // One that fits whole stays.
    expect(fitPaste({ value: '', start: 0, end: 0, pasted: 'abcd😀f', limit: 6, oneLine: true })).toEqual({ next: 'abcd😀', lost: 'f' });
    // The text after the caret is not the paste's to cut.
    expect(fitPaste({ value: 'xy', start: 1, end: 1, pasted: '😀', limit: 3, oneLine: true })).toEqual({ next: 'xy', lost: '😀' });
  });

  it('one-line fields count a line break as the space it becomes; a text of several lines keeps it', () => {
    expect(fitPaste({ value: '', start: 0, end: 0, pasted: 'a\r\nb', limit: 2, oneLine: true })).toEqual({ next: 'a ', lost: 'b' });
    expect(fitPaste({ value: '', start: 0, end: 0, pasted: 'a\nb', limit: 2, oneLine: false })).toEqual({ next: 'a\n', lost: 'b' });
  });
});

describe('a refused publish names the excess while the form still holds it (WR-03)', () => {
  const r = t.publish.refusal;
  const FIELDS: FieldDescriptor[] = [
    { key: 'title', kind: 'text', label: 'Titill', required: true, max: 10 },
    { key: 'facts', kind: 'group', label: 'Staðreyndir', required: false, fields: [{ key: 'client', kind: 'text', label: 'Verkkaupi', required: false, max: 5 }] },
    { key: 'slogans', kind: 'list', label: 'Slagorð', required: false, of: { key: 'slogans', kind: 'text', label: 'Slagorð', required: true, max: 5 } },
    { key: 'heroVideo', kind: 'video', label: 'Myndband', required: false, still: 'optional' },
  ];
  const row = { status: 'failed_validation', error: { code: 'invalid_data', issues: [['title'], ['facts', 'client'], ['slogans', 0, 'value'], ['heroVideo', 'title']].map((path) => ({ code: 'too_big', path, message: 'x' })) } } as unknown as PublicationStatusRow;
  const lines = (data?: Record<string, unknown>) => refusedFields(row, FIELDS, FIELDS.map((f) => f.key), () => null, data)!.map((f) => [f.name, f.line]);

  it('names the field and by how much, from the form’s own values', () => {
    const data = { title: 'a'.repeat(22), facts: { client: 'a'.repeat(6) }, slogans: [{ _key: 'k', value: 'a'.repeat(9) }], heroVideo: { url: '', title: 'a'.repeat(231), still: null } };
    expect(lines(data)).toEqual([
      ['Titill', r.tooLongByMany.replace('{n}', '12').replace('{max}', '10')],
      ['Staðreyndir', r.tooLongByOne.replace('{n}', '1').replace('{max}', '5')],
      // An item may have moved since the refusal: the list's own notice names each line that is over.
      ['Slagorð 1', r.tooLong],
      ['Myndband', r.tooLongByOne.replace('{n}', '31').replace('{max}', '200')],
    ]);
  });

  it('says nothing of a text that is within the limit now, or gone: an empty list, which is not „cannot be named“', () => {
    const over = { title: 'a'.repeat(22), facts: { client: 'a'.repeat(6) }, slogans: [{ _key: 'k', value: 'a'.repeat(9) }], heroVideo: { url: '', title: 'a'.repeat(231), still: null } };
    const now = (data: Record<string, unknown>) => refusedFields(row, FIELDS, FIELDS.map((f) => f.key), () => null, data, over);
    expect(now({ ...over, title: 'a'.repeat(10), facts: {} })!.map((f) => f.name)).toEqual(['Slagorð 1', 'Myndband']);
    expect(now({ title: 'a'.repeat(10), facts: {}, slogans: [{ _key: 'k', value: 'stutt' }], heroVideo: { url: '', title: 'a', still: null } })).toEqual([]);
    // A line that moved is still that line, and one that was removed is over no limit.
    expect(now({ slogans: [{ _key: 'n', value: 'stutt' }, { _key: 'k', value: 'a'.repeat(9) }] })!.map((f) => f.key)).toEqual(['slogans']);
    expect(now({ slogans: [{ _key: 'n', value: 'a'.repeat(9) }] })).toEqual([]);
  });

  it('names the next problem of a group once its over-long text is shortened', () => {
    const two = { status: 'failed_validation', error: { code: 'invalid_data', issues: [{ code: 'too_big', path: ['facts', 'client'] }, { code: 'unrecognized_keys', path: ['facts'] }] } } as unknown as PublicationStatusRow;
    expect(refusedFields(two, FIELDS, [], () => null, { facts: { client: 'a' } })!.map((f) => f.line)).toEqual([r.generic]);
  });

  it('says only that it is too long without the form’s values', () => {
    expect(lines()).toEqual([['Titill', r.tooLong], ['Staðreyndir', r.tooLong], ['Slagorð 1', r.tooLong], ['Myndband', r.tooLong]]);
  });
});
