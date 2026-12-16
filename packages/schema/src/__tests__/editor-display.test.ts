// What a module says of how its fields are edited: list views, image frames and places, columns,
// shortcuts and workspaces. None of it is content, so none of it may reach the snapshot or the types.
import { describe, expect, it } from 'vitest';
import { defineModule, defineType, generateDeliveryTypes, group, image, introducedBy, isSingleton, list, listWorkspaceOf, moduleSnapshot, reference, structureItems, text, workspaceOf, type ContentType, type ModuleManifest, type StructureNode, type WorkspaceItem } from '../index.ts';

const words = { publish: 'Birta', published: 'Birt.', within: 'Síðu' };
const page = (type: string, over: Partial<WorkspaceItem> = {}): WorkspaceItem => ({ type, label: type, singleton: true, words, ...over });
const type = (name: string, extra: object = {}) => defineType({ name, version: 1, label: name, fields: { title: text({ label: 'T' }), photo: image({ label: 'P' }) }, preview: { title: 'title' }, orderBy: 'title', ...extra });
const manifest = (structure: StructureNode[], types: ContentType[] = [type('home'), type('images'), type('news')]): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T' }, types, structure, site: {} });

describe('a list with a view', () => {
  it('keeps the view, the first item’s label and the words through withOptions', () => {
    const cards = list(reference({ label: 'R', to: ['news'] }), { label: 'L', view: 'cards', words: { choose: 'a', replace: 'b', remove: 'c', search: 'd', none: 'e' } });
    expect(cards.withOptions({ label: 'M' })).toMatchObject({ label: 'M', view: 'cards', words: { choose: 'a' } });
    expect(list(text({ label: 'S' }), { label: 'L', view: 'lines', firstLabel: 'Fyrst' })).toMatchObject({ view: 'lines', firstLabel: 'Fyrst' });
    expect(list(text({ label: 'S' }), { label: 'L' })).not.toHaveProperty('view');
  });
  it('refuses a view for items of another kind', () => {
    expect(() => list(text({ label: 'S' }), { label: 'L', view: 'gallery' })).toThrow('view "gallery" is for a list of image fields, not text');
    expect(() => list(image({ label: 'I' }), { label: 'L', view: 'cards' })).toThrow('is for a list of reference fields');
    expect(() => list(group({ label: 'G', fields: { a: text({ label: 'A' }) } }), { label: 'L', view: 'lines' })).toThrow('is for a list of text fields');
    expect(() => list(text({ label: 'S', multiline: true }), { label: 'L', view: 'lines' })).toThrow('one-line');
    expect(() => list(text({ label: 'S' }), { label: 'L', view: 'grid' as never })).toThrow('unknown view');
    expect(() => list(image({ label: 'I' }), { label: 'L', view: 'gallery', firstLabel: 'x' })).toThrow("only for view 'lines'");
    expect(() => list(text({ label: 'S' }), { label: 'L', words: { choose: 'a', replace: 'b', remove: 'c', search: 'd', none: 'e' } })).toThrow("only for view 'cards'");
    expect(() => list(reference({ label: 'R', to: ['news'] }), { label: 'L', view: 'cards', words: { choose: ' ', replace: 'b', remove: 'c', search: 'd', none: 'e' } })).toThrow('a word is blank');
  });
});

describe('an image with frames and a place', () => {
  it('refuses frames without a shape or a name, and a place that says nothing', () => {
    expect(() => image({ label: 'I', frames: [] })).toThrow('empty');
    expect(() => image({ label: 'I', frames: [{ label: 'A', width: 0, height: 3 }] })).toThrow('above 0');
    expect(() => image({ label: 'I', frames: [{ label: ' ', width: 4, height: 3 }] })).toThrow('no label');
    expect(() => image({ label: 'I', slot: { page: 'Forsíða', empty: '' } })).toThrow('slot');
    const placed = image({ label: 'I', slot: { page: 'Forsíða', empty: 'Autt' }, frames: [{ label: 'A', width: 4, height: 3 }] });
    expect(placed.withOptions({ label: 'J' })).toMatchObject({ label: 'J', slot: { page: 'Forsíða' }, frames: [{ width: 4 }] });
  });
});

describe('what the editor shows is not the content', () => {
  it('leaves the snapshot and the delivery types as they were', () => {
    const plain = manifest([], [defineType({ name: 'home', version: 1, label: 'H', fields: { slides: list(image({ label: 'I' }), { label: 'S', max: 8 }), photo: image({ label: 'P' }) }, preview: { title: 'slides' }, orderBy: 'slides' })]);
    const shown = manifest([], [defineType({ name: 'home', version: 1, label: 'H', fields: { slides: list(image({ label: 'I', frames: [{ label: 'A', width: 4, height: 3 }], slot: { page: 'P', empty: 'E' } }), { label: 'S', max: 8, view: 'gallery' }), photo: image({ label: 'P', frames: [{ label: 'A', width: 4, height: 3 }], slot: { page: 'P', empty: 'E' } }) }, preview: { title: 'slides' }, orderBy: 'slides', columns: 2 })]);
    expect(moduleSnapshot(shown)).toEqual(moduleSnapshot(plain));
    expect(generateDeliveryTypes(shown.types)).toBe(generateDeliveryTypes(plain.types));
  });
});

describe('a workspace', () => {
  const structure: StructureNode[] = [{ group: 'Vefurinn', items: [{ workspace: 'Uppsetning', items: [page('home'), page('images')] }] }, { type: 'news', label: 'Fréttir' }];
  it('is flattened wherever types are listed, and found from each of its pages', () => {
    const m = defineModule(manifest(structure));
    expect(structureItems(m).map((i) => i.type)).toEqual(['home', 'images', 'news']);
    expect(isSingleton(m, 'images')).toBe(true);
    expect(workspaceOf(m, 'images')?.workspace).toBe('Uppsetning');
    expect(workspaceOf(m, 'news')).toBeUndefined();
  });
  it('holds at least two single pages, each with its words, and no type twice', () => {
    const of = (items: WorkspaceItem[], workspace = 'W') => () => defineModule(manifest([{ workspace, items }]));
    expect(of([page('home'), page('images')], ' ')).toThrow('no label');
    expect(of([page('home')])).toThrow('at least two');
    expect(of([page('home'), page('news', { singleton: false as never })])).toThrow('single pages or lists, not both');
    expect(of([page('home'), page('images', { words: { ...words, within: ' ' } })])).toThrow('needs its words');
    expect(of([page('home'), page('images', { words: { ...words, before: ' ' } })])).toThrow('needs its words');
    expect(of([page('home'), page('images', { words: { ...words, before: 'á síðunni' } })])).not.toThrow();
    expect(of([page('home'), page('home')])).toThrow('listed twice');
  });
});

describe('a workspace of lists', () => {
  const structure: StructureNode[] = [{ group: 'Efni', items: [{ workspace: 'Starfsfólk', items: [{ type: 'home', label: 'Lögmenn' }, { type: 'news', label: 'Aðrir' }] }] }, { type: 'images', label: 'Myndir', singleton: true }];
  it('is flattened as one of pages is, and its lists stay lists', () => {
    const m = defineModule(manifest(structure));
    expect(structureItems(m).map((i) => i.type)).toEqual(['home', 'news', 'images']);
    expect(isSingleton(m, 'home')).toBe(false);
    expect(listWorkspaceOf(m, 'news')?.workspace).toBe('Starfsfólk');
    expect(listWorkspaceOf(m, 'images')).toBeUndefined();
    // Not a workspace of pages: an entry of a list has no tabs over its form.
    expect(workspaceOf(m, 'news')).toBeUndefined();
  });
  it('needs no words, at least two lists and no page among them, whichever comes first', () => {
    const of = (items: unknown[]) => () => defineModule(manifest([{ workspace: 'W', items: items as WorkspaceItem[] }]));
    expect(of([{ type: 'news', label: 'N' }])).toThrow('at least two');
    expect(of([{ type: 'news', label: 'N' }, page('home')])).toThrow('single pages or lists, not both');
    expect(of([{ type: 'news', label: 'N' }, { type: 'news', label: 'N' }])).toThrow('listed twice');
  });
});

describe('an introduction', () => {
  const one = (name: string, extra: object = {}) => defineType({ name, version: 1, label: name, fields: { text: text({ label: 'T', multiline: true }) }, preview: { title: 'text' }, orderBy: 'text', ...extra });
  const intro = { type: 'lead', label: 'Inngangur', publish: 'Birta inngang' };
  const of = (structure: StructureNode[], types: ContentType[] = [type('news'), type('home'), one('lead')]) => () => defineModule(manifest(structure, types));
  it('is a single page that follows its list wherever types are listed', () => {
    const m = of([{ type: 'news', label: 'Fréttir', intro }, { type: 'home', label: 'Forsíða', singleton: true }])();
    expect(structureItems(m).map((i) => [i.type, i.label, i.singleton === true])).toEqual([['news', 'Fréttir', false], ['lead', 'Inngangur', true], ['home', 'Forsíða', true]]);
    expect(isSingleton(m, 'lead')).toBe(true);
    expect(introducedBy(m, 'lead')?.type).toBe('news');
    expect(introducedBy(m, 'home')).toBeUndefined();
  });
  it('may introduce a list in a workspace', () => {
    const m = of([{ workspace: 'W', items: [{ type: 'news', label: 'N', intro }, { type: 'home', label: 'H' }] }])();
    expect(introducedBy(m, 'lead')?.type).toBe('news');
    expect(structureItems(m).map((i) => i.type)).toEqual(['news', 'lead', 'home']);
  });
  it('is one text field, named once, with its publish words, over a list', () => {
    const news = { type: 'news', label: 'N' };
    expect(of([{ ...news, intro: { ...intro, type: 'home' } }])).toThrow('"home" is not a type with one text field');
    expect(of([{ ...news, intro }], [type('news'), defineType({ name: 'lead', version: 1, label: 'L', fields: { photo: image({ label: 'P' }) }, preview: { title: 'photo' }, orderBy: 'photo' })])).toThrow('not a type with one text field');
    expect(of([{ ...news, intro: { ...intro, type: 'gone' } }])).toThrow('unknown type "gone"');
    expect(of([{ ...news, intro: { ...intro, publish: ' ' } }])).toThrow('needs its publish words');
    expect(of([{ ...news, intro: { ...intro, label: '' } }])).toThrow('has no label');
    expect(of([{ ...news, intro }, { type: 'lead', label: 'L', singleton: true }])).toThrow('listed twice');
    expect(of([{ type: 'home', label: 'H', singleton: true, intro }])).toThrow('no list to introduce');
  });
});

describe('a shortcut', () => {
  const to = (shortcut: { after: string; type: string; field: string; label: string }) => () =>
    defineModule(manifest([{ type: 'home', label: 'H', singleton: true }, { type: 'images', label: 'I', singleton: true }, { type: 'news', label: 'N' }], [type('home', { shortcuts: [shortcut] }), type('images'), type('news')]));
  it('leads to an image field of a singleton, after a field of its own type', () => {
    expect(to({ after: 'title', type: 'images', field: 'photo', label: 'L' })).not.toThrow();
    expect(to({ after: 'title', type: 'images', field: 'title', label: 'L' })).toThrow('not an image field of a singleton');
    expect(to({ after: 'title', type: 'news', field: 'photo', label: 'L' })).toThrow('not an image field of a singleton');
    expect(to({ after: 'title', type: 'gone', field: 'photo', label: 'L' })).toThrow('not an image field of a singleton');
    expect(to({ after: 'gone', type: 'images', field: 'photo', label: 'L' })).toThrow('not a field');
  });
});
