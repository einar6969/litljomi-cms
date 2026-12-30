import type { StructureNode } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { getModule } from '@/modules/registry';
import { editingHref, homeEntryTypes, navSections, newEntryTypes, sidebarSections, structureLabel } from '../structure';

const words = { publish: 'p', published: 'q', within: 'r' };
const structure: StructureNode[] = [
  { group: 'Efni', items: [{ type: 'news', label: 'Fréttir' }] },
  {
    group: 'Vefurinn',
    items: [
      { workspace: 'Uppsetning', items: [{ type: 'home', label: 'Forsíða', singleton: true, words }, { type: 'images', label: 'Myndir', singleton: true, words }] },
      { type: 'contact', label: 'Upplýsingar', singleton: true },
    ],
  },
];

describe('the types a new entry can be made of', () => {
  it('are the lists, in the menu’s order, named as the module says or by the list’s label, with the icon for making one or else the type’s', () => {
    const made: StructureNode[] = [
      { type: 'work', label: 'Verk', create: 'Nýtt verk', icon: 'layers' },
      { type: 'home', label: 'Forsíða', singleton: true },
      { workspace: 'Starfsfólk', items: [{ type: 'lawyer', label: 'Lögmenn', create: 'Nýr lögmaður', icon: 'scale' }, { type: 'staff', label: 'Aðrir' }] },
    ];
    expect(newEntryTypes(made)).toEqual([
      { type: 'work', label: 'Verk', create: 'Nýtt verk', icon: 'folderPlus' },
      { type: 'lawyer', label: 'Lögmenn', create: 'Nýr lögmaður', icon: 'scale' },
      { type: 'staff', label: 'Aðrir', create: 'Aðrir', icon: 'file' },
    ]);
  });
  it('are all offered by the search, and on the start page without those the module keeps out of it', () => {
    const made: StructureNode[] = [{ group: 'Efni', items: [{ type: 'work', label: 'Verk' }, { type: 'staff', label: 'Starfsfólk', createOnHome: false }] }];
    expect(newEntryTypes(made).map((i) => i.type)).toEqual(['work', 'staff']);
    expect(homeEntryTypes(made)).toEqual([{ type: 'work', label: 'Verk', create: 'Verk', icon: 'file' }]);
  });
});

describe('a workspace in the navigation', () => {
  it('is one item in the sidebar, which opens its first page and knows them all', () => {
    expect(sidebarSections(structure)[1]!.items).toEqual([
      { type: 'home', label: 'Uppsetning', singleton: true, types: ['home', 'images'] },
      { type: 'contact', label: 'Upplýsingar', singleton: true },
    ]);
  });
  it('is its pages everywhere else, so each is listed and named by itself', () => {
    expect(navSections(structure)[1]!.items.map((i) => i.label)).toEqual(['Forsíða', 'Myndir', 'Upplýsingar']);
    expect(structureLabel(structure, 'images')).toBe('Myndir');
  });
});

describe('lists in one place, and a list with an introduction', () => {
  const lists: StructureNode[] = [
    {
      group: 'Efni',
      items: [
        { workspace: 'Starfsfólk', items: [{ type: 'lawyer', label: 'Lögmenn' }, { type: 'staff', label: 'Aðrir starfsmenn' }] },
        { type: 'area', label: 'Starfssvið', intro: { type: 'lead', label: 'Inngangur', publish: 'Birta inngang' } },
      ],
    },
  ];
  it('are one item each in the sidebar, marked on every address they lead to', () => {
    expect(sidebarSections(lists)[0]!.items).toEqual([
      { type: 'lawyer', label: 'Starfsfólk', singleton: false, types: ['lawyer', 'staff'] },
      { type: 'area', label: 'Starfssvið', singleton: false, types: ['area', 'lead'] },
    ]);
  });
  it('are listed and named by themselves everywhere else, the introduction as a single page', () => {
    expect(navSections(lists)[0]!.items.map((i) => [i.label, i.singleton])).toEqual([['Lögmenn', false], ['Aðrir starfsmenn', false], ['Starfssvið', false], ['Inngangur', true]]);
    expect(structureLabel(lists, 'lead')).toBe('Inngangur');
  });
  it('the start page leads to an introduction above its list, and to everything else at its own address', () => {
    const entry = { id: '00000000-0000-4000-8000-0000000000e1' };
    expect(editingHref(lists, 'acme', 'lead', entry)).toBe('/t/acme/area');
    expect(editingHref(lists, 'acme', 'lead', null)).toBe('/t/acme/area');
    expect(editingHref(lists, 'acme', 'area', entry)).toBe(`/t/acme/area/${entry.id}`);
    expect(editingHref(structure, 'acme', 'home', null)).toBe('/t/acme/home');
  });
});

// What Einar approved on 2026-12-16; `demo`, which a new client's module starts from, is grouped as theirs are.
describe('the sidebars of the tenants', () => {
  const shown = (slug: string) => sidebarSections(getModule(slug)!.structure).map((s) => [s.heading, ...s.items.map((i) => i.label)]);
  it('are grouped as approved', () => {
    expect(shown('dld')).toEqual([['Efni', 'Verk', 'Fréttir', 'Starfsfólk'], ['Vefurinn', 'Uppsetning', 'Upplýsingar']]);
    expect(shown('tort')).toEqual([['Efni', 'Starfsfólk', 'Starfssvið'], ['Vefurinn', 'Uppsetning', 'Persónuverndarstefna', 'Tengiliðaupplýsingar']]);
    expect(shown('labak')).toEqual([['Efni', 'Fréttir', 'Kaka ársins'], ['Sambandið', 'Félagsmenn', 'Stjórn', 'Tengiliðaupplýsingar']]);
    expect(shown('demo')).toEqual([['Content', 'Events', 'Partners'], ['Website', 'Site info', 'Events page', 'Notice band']]);
  });
});
