import type { ReferenceOption } from '@/editor/server/reference-options';

/** Whether an entry's short fact (`preview.detail`, labels joined with „, “) names the facet, as a whole label. */
export const hasFacet = (option: ReferenceOption, facet: string): boolean => `, ${option.detail ?? ''}, `.includes(`, ${facet}, `);

/** Whatever the case, and whether an accent is part of its letter or stands after it. */
const fold = (s: string): string => s.normalize('NFC').toLocaleLowerCase('is');

/** The options whose title, fact or address hold every word of the query, within the facet when one is chosen. */
export function matchOptions(options: readonly ReferenceOption[], query: string, facet: string): ReferenceOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    if (facet !== '' && !hasFacet(option, facet)) return false;
    const text = fold(`${option.title ?? ''} ${option.detail ?? ''} ${option.slug ?? ''}`);
    return words.every((word) => text.includes(word));
  });
}

/** Whether the entries are shown with pictures: a type without a list picture gives none, and a row of empty frames says nothing. */
export const hasPictures = (options: readonly ReferenceOption[]): boolean => options.some((option) => Boolean(option.media));

/** The titles more than one entry has: those entries also show their address. */
export function sharedTitles(options: readonly ReferenceOption[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { title } of options) {
    if (title === null) continue;
    if (seen.has(title)) shared.add(title);
    seen.add(title);
  }
  return shared;
}
