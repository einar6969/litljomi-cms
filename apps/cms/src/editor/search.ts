/** One entry universal search finds (the `search` route): its title, its type's name, its status and its editor address. */
export type SearchHit = { id: string; type: string; typeLabel: string | null; title: string | null; status: string; href: string; thumb: string | null; pictured: boolean };

/** How many entries one search answers with. */
export const SEARCH_LIMIT = 8;
