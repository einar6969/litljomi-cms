import { describe, expect, it } from 'vitest';
import type { FieldDescriptor } from '../form/descriptors';
import { fieldInAddress, placeInForm } from '../form/field-address';

const at = (path: string) => fieldInAddress(`#reitur=${encodeURIComponent(path)}`);

describe('fieldInAddress', () => {
  it('reads the path the preview wrote', () => {
    expect(at('title')).toEqual(['title']);
    expect(at('cv/@k1/items/@k2')).toEqual(['cv', { item: 'k1' }, 'value', 'items', { item: 'k2' }, 'value']);
  });

  it.each(['', '#', '#title', '#reitur=', '#reitur=%', '#reitur=%E0%A4%A', '#reitur=a//b', '#reitur=/a', '#reitur=@k1', '#reitur=a"]', '#reitur=a%20b', '#reitur=a/@', '#field-title'])('nothing from %j', (hash) => {
    expect(fieldInAddress(hash)).toBeNull();
  });

  it('nothing from a path that is too long or too deep', () => {
    expect(at(Array.from({ length: 21 }, () => 'a').join('/'))).toBeNull();
    expect(at(Array.from({ length: 10 }, () => 'a'.repeat(60)).join('/'))).toBeNull();
    expect(fieldInAddress(`#reitur=${'a'.repeat(5000)}`)).toBeNull();
  });
});

describe('placeInForm', () => {
  const field = (key: string, o: Partial<FieldDescriptor> = {}) => ({ key, label: key, kind: 'text', ...o }) as FieldDescriptor;
  const fields = [field('title'), field('cv', { kind: 'list', of: field('', { kind: 'group', fields: [field('heading')] }) })];
  const data = { title: 'A', cv: [{ _key: 'k1', value: { heading: 'B' } }] };
  const place = (path: string) => placeInForm(fields, at(path)!, data);

  it('finds a field, and a field in an item', () => {
    expect(place('title')).toMatchObject({ key: 'title', itemKeys: [], controlId: 'field-title' });
    expect(place('cv/@k1/heading')).toMatchObject({ key: 'cv', itemKeys: ['k1'], controlId: 'field-cv-k1-heading' });
  });

  it('leads to the list for an item that is not there', () => {
    expect(place('cv/@vantar-1/heading')).toMatchObject({ key: 'cv', itemKeys: [], controlId: 'field-cv' });
  });

  it('nowhere for a field the form does not have', () => {
    expect(place('gone')).toBeNull();
    expect(place('constructor')).toBeNull();
  });
});
