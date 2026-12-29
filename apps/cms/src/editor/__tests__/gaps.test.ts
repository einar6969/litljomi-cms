// WR-05: what the publish validator has against a draft, as the save's answer carries it. Against
// the real validator of a real type, with the form's own descriptors, so that the paths it gives are
// the ones the readiness line can place.
import { defineType, group, list, text, video } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { describeFields } from '../form/descriptors';
import { gapsOf, MAX_GAPS } from '../publish/gaps';
import { readinessLine, readinessOf, savedGaps } from '../publish/readiness';
import { refusedFields } from '../publish/refusal';
import type { PublicationStatusRow } from '../publish/status';

const TYPE = defineType({
  name: 'event',
  label: 'Viðburður',
  version: 1,
  orderBy: 'title',
  preview: { title: 'title' },
  fields: {
    title: text({ label: 'Titill', required: true }),
    intro: text({ label: 'Inngangur', required: true, multiline: true }),
    contact: group({ label: 'Tengiliður', fields: { name: text({ label: 'Nafn', required: true }), email: text({ label: 'Netfang', required: true }) } }),
    programme: list(group({ label: 'Liður', required: true, fields: { heading: text({ label: 'Fyrirsögn', required: true }), when: text({ label: 'Tími' }) } }), { label: 'Dagskrá' }),
    lines: list(text({ label: 'Lína', required: true }), { label: 'Línur', min: 2 }),
    film: video({ label: 'Myndband', still: 'required' }),
  },
});
const FIELDS = describeFields(TYPE);
const ORDER = FIELDS.map((f) => f.key);

describe('gapsOf (WR-05)', () => {
  it('finds nothing in a draft the validator accepts, which is no promise that a publish succeeds', () => {
    expect(gapsOf(TYPE, { title: 'Vor', intro: 'Texti', lines: [{ _key: 'a', value: 'x' }, { _key: 'b', value: 'y' }] })).toEqual([]);
  });

  it('gives each gap its own path, and the form can place every one of them', () => {
    const data = {
      title: 'Vor',
      contact: { name: 'Anna' },
      programme: [
        { _key: 'a', value: { when: '14:00' } },
        { _key: 'b', value: null },
      ],
      lines: [{ _key: 'l1', value: 'x' }],
      film: { url: 'https://vimeo.com/1', title: '', still: null },
    };
    const gaps = gapsOf(TYPE, data)!;
    // Codes and places only: never a message, never a value.
    expect(gaps.every((gap) => Object.keys(gap).sort().join() === 'code,path')).toBe(true);
    expect(JSON.stringify(gaps)).not.toContain('Anna');
    const ready = readinessOf(savedGaps(2, gaps, data), FIELDS, ORDER, data)!;
    expect(ready.gaps.map((g) => g.name)).toEqual(['Inngangur', 'Tengiliður: Netfang', 'Dagskrá 1: Fyrirsögn', 'Dagskrá 2', 'Línur', `Myndband: ${t.editor.video.title}`, `Myndband: ${t.editor.video.still}`]);
    expect(ready.allMissing).toBe(true);
  });

  it('answers "not known", never a part, for more gaps than an answer carries or a draft too deep to check', () => {
    const many = { title: 'Vor', intro: 'x', lines: Array.from({ length: MAX_GAPS + 1 }, (_, i) => ({ _key: `k${i}`, value: null })) };
    expect(gapsOf(TYPE, many)).toBeNull();
    const broken = { ...TYPE, publishValidator: () => { throw new RangeError('Maximum call stack size exceeded'); } };
    expect(gapsOf(broken as typeof TYPE, {})).toBeNull();
  });

  it('never throws: a save that was made is not answered as failed because of it', () => {
    const broken = { ...TYPE, publishValidator: () => { throw new Error('boom'); } };
    expect(() => gapsOf(broken as typeof TYPE, {})).not.toThrow();
    expect(gapsOf(broken as typeof TYPE, {})).toBeNull();
  });
});

describe('a draft that holds a text over its publication limit (WR-03, WR-05)', () => {
  const LIMITED = defineType({
    name: 'limited',
    label: 'Með hámarki',
    version: 1,
    fields: {
      title: text({ label: 'Titill', required: true, max: 10 }),
      lead: text({ label: 'Inngangur', required: true }),
      slogans: list(text({ label: 'Slagorð', max: 5 }), { label: 'Slagorð' }),
      film: video({ label: 'Myndband' }),
      facts: group({ label: 'Staðreyndir', fields: { client: text({ label: 'Verkkaupi', max: 5 }), place: text({ label: 'Staður', max: 5 }) } }),
    },
    preview: { title: 'title' },
    orderBy: 'title',
  });
  const fields = describeFields(LIMITED);
  const order = fields.map((f) => f.key);
  const long = { title: 'a'.repeat(22), lead: 'Texti', slogans: [{ _key: 'a', value: 'stutt' }, { _key: 'b', value: 'a'.repeat(9) }], film: { url: 'https://vimeo.com/1', title: 'a'.repeat(231), still: null } };
  const ready = (data: Record<string, unknown>) => readinessOf(savedGaps(2, gapsOf(LIMITED, data), data), fields, order, data)!;
  // What the worker records of the same draft, as the form reads it.
  const refused = (data: Record<string, unknown>) =>
    refusedFields({ status: 'failed_validation', error: { code: 'invalid_data', issues: gapsOf(LIMITED, data) } } as unknown as PublicationStatusRow, fields, order, () => null, data)!;

  it('is a valid draft, and each such text is one thing to fix, never one that is missing', () => {
    expect(LIMITED.draftValidator().safeParse(long).success).toBe(true);
    const line = ready(long);
    expect(line.allMissing).toBe(false);
    expect(readinessLine(line)).toBe(t.publish.readiness.toFix.replace('{n}', '3'));
    expect(line.gaps.map((gap) => [gap.name, gap.controlId])).toEqual([
      ['Titill', 'field-title'],
      ['Slagorð 2', 'field-slogans-b'],
      [`Myndband: ${t.editor.video.title}`, 'field-film-title'],
    ]);
  });

  it('counts what a refused publish would name, also beside something missing', () => {
    expect(refused(long).map((f) => f.name)).toEqual(['Titill', 'Slagorð 2', 'Myndband']);
    expect(ready(long).gaps).toHaveLength(refused(long).length);
    const both = { ...long, lead: undefined };
    expect(readinessLine(ready(both))).toBe(t.publish.readiness.toFix.replace('{n}', '4'));
    expect(refused(both)).toHaveLength(4);
  });

  it('names each text of a group, where the refusal names the group once', () => {
    const data = { title: 'Vor', lead: 'Texti', facts: { client: 'a'.repeat(6), place: 'a'.repeat(7) } };
    expect(ready(data).gaps.map((gap) => gap.name)).toEqual(['Staðreyndir: Verkkaupi', 'Staðreyndir: Staður']);
    expect(refused(data).map((f) => f.name)).toEqual(['Staðreyndir']);
  });
});
