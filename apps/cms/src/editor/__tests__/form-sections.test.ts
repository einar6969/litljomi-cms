import { date, defineType, text } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { modules } from '@/modules/registry';
import { formSections } from '../form/descriptors';

const fields = { title: text({ label: 'T' }), lead: text({ label: 'L' }), when: date({ label: 'D' }), extra: text({ label: 'E' }) };
const base = { name: 's', version: 1, label: 'S', fields, preview: { title: 'title' as const }, orderBy: 'when' as const };

describe('formSections', () => {
  it('is one untitled part, without the title, for a type with no sections', () => {
    expect(formSections(defineType(base), 'title')).toEqual([{ label: null, keys: ['lead', 'when', 'extra'] }]);
  });

  it('follows the sections, then the fields none names, and leaves the title out', () => {
    const type = defineType({ ...base, sections: [{ label: 'B', fields: ['when', 'title'] }, { label: 'A', fields: ['lead'] }] });
    expect(formSections(type, 'title')).toEqual([
      { label: 'B', keys: ['when'] },
      { label: 'A', keys: ['lead'] },
      { label: null, keys: ['extra'] },
    ]);
  });

  it('drops a section that only held the title', () => {
    const type = defineType({ ...base, sections: [{ label: 'B', fields: ['title'] }, { label: 'A', fields: ['lead', 'when', 'extra'] }] });
    expect(formSections(type, 'title')).toEqual([{ label: 'A', keys: ['lead', 'when', 'extra'] }]);
  });

  it('carries a section’s help and columns', () => {
    const type = defineType({ ...base, sections: [{ label: 'A', fields: ['lead', 'when', 'extra'], help: 'Í fæti.', columns: 2 }] });
    expect(formSections(type, 'title')).toEqual([{ label: 'A', keys: ['lead', 'when', 'extra'], help: 'Í fæti.', columns: 2 }]);
  });

  it('places every field of every module type exactly once', () => {
    for (const type of modules.flatMap((m) => m.types)) {
      const keys = formSections(type, type.preview.title).flatMap((p) => p.keys);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.sort()).toEqual(Object.keys(type.fields).filter((k) => k !== type.preview.title).sort());
    }
  });
});
