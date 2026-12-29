import { describe, expect, it } from 'vitest';
import { hasFacet, matchOptions, sharedTitles } from '../form/lists/reference-cards';

const option = (id: string, title: string | null, detail: string | null = null, slug: string | null = null) => ({ id, type: 'project', title, status: 'published' as const, slug, detail, media: null });
const options = [option('1', 'Þúfnahopp', 'Hönnun'), option('2', 'Furnibloom', 'Vöruhönnun, Þróunarverkefni, sýningar og innsetningar'), option('3', 'Landmannalaugar', 'Samkeppnir, Skipulag / útivist', 'landmannalaugar-2'), option('4', null)];
const ids = (query: string, facet = '') => matchOptions(options, query, facet).map((o) => o.id);

describe('the visual picker’s search', () => {
  it('finds every word, in any case, in the title, the fact or the address', () => {
    expect(ids('')).toEqual(['1', '2', '3', '4']);
    expect(ids('ÞÚFNA')).toEqual(['1']);
    expect(ids('skipulag land')).toEqual(['3']);
    expect(ids('laugar-2')).toEqual(['3']);
    expect(ids('þúfna skipulag')).toEqual([]);
  });
  it('finds a letter and its accent whichever way each of the two holds them', () => {
    expect(ids('þróun'.normalize('NFD'))).toEqual(['2']);
    const pasted = [option('7', 'Jólaöl'.normalize('NFD'))];
    expect(matchOptions(pasted, 'jólaöl', '')).toEqual(pasted);
    expect(matchOptions(pasted, 'jólaöl'.normalize('NFD'), '')).toEqual(pasted);
  });
  it('narrows by a whole label, also one with a comma in it, never by a part of another', () => {
    expect(ids('', 'Hönnun')).toEqual(['1']);
    expect(hasFacet(options[1]!, 'Þróunarverkefni, sýningar og innsetningar')).toBe(true);
    expect(hasFacet(options[1]!, 'innsetningar')).toBe(false);
    expect(ids('furni', 'Hönnun')).toEqual([]);
  });
  it('knows the titles more than one entry has, untitled ones aside', () => {
    expect([...sharedTitles([...options, option('5', 'Þúfnahopp'), option('6', null)])]).toEqual(['Þúfnahopp']);
  });
});
