import type { StructureNode } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { getModule } from '@/modules/registry';
import { navSections, sidebarSections, structureLabel } from '../structure';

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

// What Einar approved on 2026-12-16; `demo`, which a new client's module starts from, is grouped as theirs are.
describe('the sidebars of the tenants', () => {
  const shown = (slug: string) => sidebarSections(getModule(slug)!.structure).map((s) => [s.heading, ...s.items.map((i) => i.label)]);
  it('are grouped as approved', () => {
    expect(shown('dld')).toEqual([['Efni', 'Verk', 'Fréttir', 'Starfsfólk'], ['Vefurinn', 'Uppsetning', 'Upplýsingar']]);
    expect(shown('tort')).toEqual([['Efni', 'Lögmenn', 'Aðrir starfsmenn', 'Starfssvið'], ['Vefurinn', 'Forsíða', 'Um TORT', 'Inngangur að starfssviðum', 'Persónuverndarstefna', 'Tengiliðaupplýsingar']]);
    expect(shown('labak')).toEqual([['Efni', 'Fréttir', 'Kaka ársins'], ['Sambandið', 'Félagsmenn', 'Stjórn', 'Tengiliðaupplýsingar']]);
    expect(shown('demo')).toEqual([['Content', 'Events', 'Partners'], ['Website', 'Site info', 'Events page']]);
  });
});
