// WR-05: the readiness line's gaps. What it counts, where each leads, and above all what it must
// never do: say more than the last save knows, or let an older answer stand over a newer one.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import type { Gap } from '../publish/gaps';
import { anchor, locate } from '../publish/places';
import { accept, forget, readinessLine, readinessOf, savedGaps } from '../publish/readiness';

const FIELDS: FieldDescriptor[] = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'intro', kind: 'text', label: 'Inngangur', required: true, multiline: true },
  {
    key: 'contact',
    kind: 'group',
    label: 'Tengiliður',
    required: false,
    fields: [
      { key: 'name', kind: 'text', label: 'Nafn', required: true },
      { key: 'email', kind: 'text', label: 'Netfang', required: true },
    ],
  },
  {
    key: 'programme',
    kind: 'list',
    label: 'Dagskrá',
    required: false,
    of: {
      key: 'programme',
      kind: 'group',
      label: 'Liður',
      required: true,
      fields: [
        { key: 'heading', kind: 'text', label: 'Fyrirsögn', required: true },
        { key: 'when', kind: 'text', label: 'Tími', required: true },
      ],
    },
  },
  { key: 'film', kind: 'video', label: 'Myndband', required: false, still: 'required' },
];
// The form reads the title first, then the list, then the rest.
const ORDER = ['title', 'programme', 'intro', 'contact', 'film'];

const DATA = {
  title: 'Vorhátíð',
  contact: { name: 'Anna' },
  programme: [
    { _key: 'a', value: { heading: 'Setning' } },
    { _key: 'b', value: null },
    { _key: 'c', value: { when: '14:00' } },
  ],
  film: { url: 'https://vimeo.com/1', title: '', still: null },
};
const GAPS: Gap[] = [
  { code: 'invalid_type', path: ['intro'] },
  { code: 'invalid_type', path: ['contact', 'email'] },
  { code: 'invalid_type', path: ['programme', 0, 'value', 'when'] },
  { code: 'invalid_type', path: ['programme', 1, 'value'] },
  { code: 'invalid_type', path: ['programme', 2, 'value', 'heading'] },
  { code: 'too_small', path: ['film', 'title'] },
  { code: 'invalid_type', path: ['film', 'still'] },
];

const line = (n: number) => t.publish.readiness.missing.replace('{n}', String(n));

describe('readinessOf (WR-05)', () => {
  it('counts every place an editor has to fill, by path: a group and a list are not one gap each', () => {
    const ready = readinessOf(savedGaps(4, GAPS, DATA), FIELDS, ORDER, DATA)!;
    expect(ready.gaps.map((g) => g.name)).toEqual([
      'Dagskrá 1: Tími',
      'Dagskrá 2',
      'Dagskrá 3: Fyrirsögn',
      'Inngangur',
      'Tengiliður: Netfang',
      `Myndband: ${t.editor.video.title}`,
      `Myndband: ${t.editor.video.still}`,
    ]);
    expect(readinessLine(ready)).toBe(line(7));
    // Three gaps in one list, where a refusal's strip would name the list's items only.
    expect(ready.gaps.filter((g) => g.key === 'programme')).toHaveLength(3);
  });

  it('leads to the very control: its id, and every list item on the way', () => {
    const ready = readinessOf(savedGaps(4, GAPS, DATA), FIELDS, ORDER, DATA)!;
    const at = (name: string) => ready.gaps.find((g) => g.name === name)!;
    expect(at('Inngangur')).toMatchObject({ key: 'intro', controlId: 'field-intro', itemKeys: [] });
    expect(at('Tengiliður: Netfang')).toMatchObject({ key: 'contact', controlId: 'field-contact-email', itemKeys: [] });
    expect(at('Dagskrá 3: Fyrirsögn')).toMatchObject({ key: 'programme', controlId: 'field-programme-c-heading', itemKeys: ['c'] });
    expect(at('Dagskrá 2')).toMatchObject({ key: 'programme', controlId: 'field-programme-b', itemKeys: ['b'] });
    expect(at(`Myndband: ${t.editor.video.still}`)).toMatchObject({ controlId: 'field-film-still' });
  });

  it('is the same sentence for one and for many, and says "to fix" when not everything is missing', () => {
    const one = readinessOf(savedGaps(4, [GAPS[0]!], DATA), FIELDS, ORDER, DATA)!;
    expect(readinessLine(one)).toBe(line(1));
    const wrong = readinessOf(savedGaps(4, [GAPS[0]!, { code: 'custom', path: ['film', 'url'] }], DATA), FIELDS, ORDER, DATA)!;
    expect(wrong.allMissing).toBe(false);
    expect(readinessLine(wrong)).toBe(t.publish.readiness.toFix.replace('{n}', '2'));
  });

  it('follows an item that moved, by its key, and lets a removed item take its gaps with it', () => {
    const saved = savedGaps(4, GAPS, DATA);
    const moved = { ...DATA, programme: [DATA.programme[2]!, DATA.programme[0]!, DATA.programme[1]!] };
    expect(readinessOf(saved, FIELDS, ORDER, moved)!.gaps.slice(0, 3).map((g) => g.name)).toEqual(['Dagskrá 1: Fyrirsögn', 'Dagskrá 2: Tími', 'Dagskrá 3']);
    const removed = { ...DATA, programme: [DATA.programme[0]!, DATA.programme[2]!] };
    const ready = readinessOf(saved, FIELDS, ORDER, removed)!;
    expect(ready.gaps.map((g) => g.name)).not.toContain('Dagskrá 2');
    expect(readinessLine(ready)).toBe(line(6));
  });

  it('is of the saved draft, a beat behind typing: a field filled on the screen is counted until its save answers', () => {
    const saved = savedGaps(4, GAPS, DATA);
    const typed = { ...DATA, intro: 'Nú er skrifað' };
    expect(readinessOf(saved, FIELDS, ORDER, typed)!.gaps.map((g) => g.name)).toContain('Inngangur');
    const answered = accept(saved, savedGaps(5, GAPS.slice(1), typed));
    expect(readinessOf(answered, FIELDS, ORDER, typed)!.gaps.map((g) => g.name)).not.toContain('Inngangur');
  });
});

describe('when there is no line', () => {
  it('never says "ready": no gaps is no line, and nothing in its place', () => {
    expect(readinessOf(savedGaps(4, [], DATA), FIELDS, ORDER, DATA)).toBeNull();
    // No word of the copy claims it either.
    expect(Object.values(t.publish.readiness).join(' ')).not.toMatch(/tilbúi|klár/i);
  });

  it('is not there on an untouched new entry, whatever it lacks', () => {
    const required: Gap[] = [{ code: 'invalid_type', path: ['title'] }, { code: 'invalid_type', path: ['intro'] }];
    expect(readinessOf(savedGaps(1, required, {}), FIELDS, ORDER, {})).toBeNull();
    // Typing alone does not bring it: the save's answer does.
    expect(readinessOf(savedGaps(1, required, {}), FIELDS, ORDER, { title: 'V' })).toBeNull();
    const saved = accept(savedGaps(1, required, {}), savedGaps(2, [required[1]!], { title: 'V' }));
    expect(readinessLine(readinessOf(saved, FIELDS, ORDER, { title: 'V' })!)).toBe(line(1));
    // Emptied again and saved: as untouched.
    expect(readinessOf(accept(saved, savedGaps(3, required, { title: '', programme: [] })), FIELDS, ORDER, {})).toBeNull();
  });

  it('is not there when the gaps are not known, or one of them is in no field the form has', () => {
    expect(readinessOf(savedGaps(4, null, DATA), FIELDS, ORDER, DATA)).toBeNull();
    expect(readinessOf(savedGaps(4, undefined, DATA), FIELDS, ORDER, DATA)).toBeNull();
    // A count that left one out would say less than the save knows.
    expect(readinessOf(savedGaps(4, [GAPS[0]!, { code: 'invalid_type', path: ['nowhere'] }], DATA), FIELDS, ORDER, DATA)).toBeNull();
    // Gaps that do not fit the data they came with are not known either.
    expect(savedGaps(4, [{ code: 'invalid_type', path: ['programme', 9, 'value'] }], DATA).gaps).toBeNull();
  });
});

describe('an older state never stands over a newer one', () => {
  it('takes an answer only when it is of a newer draft version', () => {
    const newer = savedGaps(7, [], DATA);
    const late = savedGaps(6, GAPS, DATA);
    expect(accept(newer, late)).toBe(newer);
    // The same version again (an answer told twice) changes nothing either.
    expect(accept(newer, savedGaps(7, GAPS, DATA))).toBe(newer);
    expect(accept(late, newer)).toBe(newer);
  });

  it('forgets what it held when the form takes a version no save here answered, and takes nothing older after', () => {
    const held = savedGaps(4, GAPS, DATA);
    const forgotten = forget(held);
    expect(readinessOf(forgotten, FIELDS, ORDER, DATA)).toBeNull();
    // A late answer about the version it had, or an older one, does not bring the line back.
    expect(readinessOf(accept(forgotten, savedGaps(4, GAPS, DATA)), FIELDS, ORDER, DATA)).toBeNull();
    expect(readinessOf(accept(forgotten, savedGaps(3, GAPS, DATA)), FIELDS, ORDER, DATA)).toBeNull();
    // The next save's does.
    expect(readinessOf(accept(forgotten, savedGaps(9, GAPS, DATA)), FIELDS, ORDER, DATA)).not.toBeNull();
  });
});

describe('places', () => {
  it('anchors a path to its items, and finds it again wherever they are', () => {
    const steps = anchor(['programme', 2, 'value', 'heading'], DATA)!;
    expect(steps).toEqual(['programme', { item: 'c' }, 'value', 'heading']);
    expect(locate(FIELDS, steps, { programme: [DATA.programme[2]!] })).toMatchObject({ name: 'Dagskrá 1: Fyrirsögn' });
    expect(locate(FIELDS, steps, { programme: [] })).toBe('gone');
    expect(locate(FIELDS, ['nowhere'], DATA)).toBeNull();
    expect(anchor(['programme', 5, 'value'], DATA)).toBeNull();
  });
});
