/**
 * One entry universal search finds (the `search` route): its title (a single page without one goes by its
 * name in the navigation), its type's name, its status and its editor address. `snippet`: the line of its text that holds what was asked for, where the title doesn't.
 */
export type SearchHit = { id: string; type: string; typeLabel: string | null; title: string | null; status: string; href: string; thumb: string | null; pictured: boolean; snippet: string | null };

/** One file it finds, and its address in the library. */
export type FileHit = { id: string; filename: string; kind: 'image' | 'document'; href: string };

/** What `?q=` answers: `more` and `moreFiles` say that more were found than are sent. */
export type SearchAnswer = { hits: SearchHit[]; more: boolean; files: FileHit[]; moreFiles: boolean };

/** How many entries one search answers with, and how many files. */
export const SEARCH_LIMIT = 8;
export const FILE_LIMIT = 5;
/** How many of the last entries are listed with nothing typed: few enough that the places are seen under them. */
export const RECENT_LIMIT = 5;

const lower = (text: string) => text.toLocaleLowerCase('is');

/**
 * A text in three, around what was asked for: before it, itself as the text writes it, and after. The
 * question is folded as api.search_entries folds it. Null where it is not there (a choice's name shown
 * for its stored value), or where lower case changes the text's length, so that nothing else is marked.
 */
export function aroundMatch(text: string, query: string): [string, string, string] | null {
  const needle = lower(query.replace(/[\u00a0\t\r\n]/g, ' ').replace(/\u00ad/g, '').trim().normalize('NFC'));
  const folded = lower(text);
  const at = needle === '' || folded.length !== text.length ? -1 : folded.indexOf(needle);
  return at < 0 ? null : [text.slice(0, at), text.slice(at, at + needle.length), text.slice(at + needle.length)];
}
