// The entry list's title search and status filter (spec §10.1; plan M2-10). The state lives in
// the URL (`?q=…&status=…`), so a filtered list can be reloaded, bookmarked and shared, and the
// form works without JavaScript. The filter is applied to the api.entry_list query under the
// editor's own session, so RLS still decides which tenant's rows can match. No full-text search
// and no index (§10.2): a case-insensitive substring match on the promoted `title` column, within
// one tenant and type.
//
// The order and the page are there too (`?sort=title-asc&page=2`; NV-02, NV-05): one value names the
// column and its direction, so the menu of a narrow list, a plain form control, can send it.
//
// This file imports nothing from the app, so the integration tests run the same query builder.

/**
 * The status filter's values, in the order the filter offers them. An entry in the trash (status
 * `archived`, H2) is listed by none of them: the trash has its own page.
 */
export const STATUS_FILTERS = ['draft', 'published', 'changed', 'unpublished'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export type EntryListFilter = {
  /** The title search, trimmed; '' for none. */
  q: string;
  /** null: every entry that is not in the trash (the list's default). */
  status: StatusFilter | null;
};

/** Longer searches are cut to this many characters. A title never needs more to be found. */
export const MAX_QUERY_LENGTH = 200;

type Param = string | string[] | undefined;

const firstValue = (value: Param): string => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));

const isStatusFilter = (value: string): value is StatusFilter => (STATUS_FILTERS as readonly string[]).includes(value);

/** The filter in a page's search params. An unknown status is ignored, as if none were given. */
export function parseEntryListFilter(params: Record<string, Param>): EntryListFilter {
  const q = firstValue(params.q).trim().slice(0, MAX_QUERY_LENGTH).trim();
  const status = firstValue(params.status);
  return { q, status: isStatusFilter(status) ? status : null };
}

/**
 * The ILIKE pattern for a substring search. The LIKE wildcards `%` and `_` and the escape `\` in
 * the search match themselves. PostgREST turns every `*` in a like pattern into `%` and has no
 * escape for it, so a `*` in the search is sent as `_` (any one character): it still finds the
 * titles with the `*`, and may also find a few with another character there.
 */
export function titlePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, '_')}%`;
}

/** The filter methods of a PostgREST query that the entry list uses. */
export interface FilterableQuery<Q> {
  ilike(column: string, pattern: string): Q;
  eq(column: string, value: string): Q;
  is(column: string, value: null): Q;
  not(column: string, operator: string, value: unknown): Q;
}

/**
 * Narrows an api.entry_list query to the filter. `status` is derived as in §4.3; an entry that was
 * published and then unpublished has the status `draft` there, so the filter tells "draft" (never
 * published) and "unpublished" apart by `first_published_at`.
 */
export function applyEntryListFilter<Q extends FilterableQuery<Q>>(query: Q, filter: EntryListFilter): Q {
  const searched = filter.q ? query.ilike('title', titlePattern(filter.q)) : query;
  switch (filter.status) {
    case null:
      return searched.is('archived_at', null);
    case 'draft':
      return searched.eq('status', 'draft').is('first_published_at', null);
    case 'unpublished':
      return searched.eq('status', 'draft').not('first_published_at', 'is', null);
    default:
      return searched.eq('status', filter.status);
  }
}

/** Whether the filter narrows the list at all. */
export const isFiltered = (filter: EntryListFilter): boolean => filter.q !== '' || filter.status !== null;

/** Entries per „Sýna fleiri“. */
export const LIST_PAGE_SIZE = 200;
/** The most pages shown at once: each page shows every row up to it, and PostgREST returns at most 1,000 (config.toml). */
export const MAX_LIST_PAGE = 5;

/** What a list can be put in order by, and the column of api.entry_list that orders it: the texts in Icelandic order, a status by its rank. */
const SORT_COLUMNS = { title: 'title_order', detail: 'detail_order', date: 'sort_at', status: 'status_rank', updated: 'updated_at' } as const;
export type SortKey = keyof typeof SORT_COLUMNS;
export type SortDirection = 'asc' | 'desc';
export type EntrySort = { key: SortKey; dir: SortDirection };

/** The direction a column takes when it is first chosen: a text from A, drafts before published; a date from the newest. */
const FIRST_DIRECTION: Record<SortKey, SortDirection> = { title: 'asc', detail: 'asc', date: 'desc', status: 'asc', updated: 'desc' };

/** What a type's list offers: its columns, in the order they stand, and whether its own order is the hand-made one. */
export type ListOrder = { keys: readonly SortKey[]; manual: boolean };

export type EntryListState = EntryListFilter & {
  /** The order chosen; null is the list's own: the site's for a type ordered by hand, else the latest change first. */
  sort: EntrySort | null;
  /** How many pages of rows are shown, from 1 to MAX_LIST_PAGE. */
  page: number;
};

/** An order as the address and the menu name it: `title-asc`; '' for the list's own. */
export const sortValue = (sort: EntrySort | null): string => (sort ? `${sort.key}-${sort.dir}` : '');

/** The order in force of a list that shows its columns: a list not ordered by hand is, unasked, by the latest change. */
export const sortInForce = (sort: EntrySort | null, manual: boolean): EntrySort | null => sort ?? (manual ? null : { key: 'updated', dir: 'desc' });

/** The same choice as the state holds it: null when it is what the list does unasked, so that order has one address. */
export const asChosen = (sort: EntrySort | null, manual: boolean): EntrySort | null => (sortValue(sort) === sortValue(sortInForce(null, manual)) ? null : sort);

/** The list's state in a page's search params. An order the list doesn't offer, or a page it doesn't have, is ignored. */
export function parseEntryListState(params: Record<string, Param>, order: ListOrder): EntryListState {
  const [, key, dir] = /^([a-z]+)-(asc|desc)$/.exec(firstValue(params.sort)) ?? [];
  const sort = order.keys.includes(key as SortKey) ? { key: key as SortKey, dir: dir as SortDirection } : null;
  const page = firstValue(params.page);
  return {
    ...parseEntryListFilter(params),
    sort: asChosen(sort, order.manual),
    page: /^[1-9][0-9]*$/.test(page) ? Math.min(Number(page), MAX_LIST_PAGE) : 1,
  };
}

/** The order method of a PostgREST query that the entry list uses. */
export interface OrderableQuery<Q> {
  order(column: string, options: { ascending: boolean; nullsFirst?: boolean }): Q;
}

/**
 * Puts an api.entry_list query in the state's order. An entry without the value stands last in either
 * direction, and `id` settles the rest, so a longer page never moves a row. The hand-made order is
 * the one api.move_entry and the release build use (`order_position`, then id).
 */
export function orderEntryList<Q extends OrderableQuery<Q>>(query: Q, state: Pick<EntryListState, 'sort'>, manual: boolean): Q {
  const sort = sortInForce(state.sort, manual);
  const ordered = sort ? query.order(SORT_COLUMNS[sort.key], { ascending: sort.dir === 'asc', nullsFirst: false }) : query.order('order_position', { ascending: true });
  return ordered.order('id', { ascending: true });
}

/** The list's address in a state, with a change. What the list does unasked is left out. Another search, status or order starts from the first page. */
export function entryListHref(base: string, state: EntryListState, change: Partial<EntryListState> = {}): string {
  const next = { ...state, page: 1, ...change };
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.status) params.set('status', next.status);
  if (next.sort) params.set('sort', sortValue(next.sort));
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/** What a column's heading does: puts the list in its order, or turns the order it has. */
export function nextSort(key: SortKey, inForce: EntrySort | null): EntrySort {
  if (inForce?.key !== key) return { key, dir: FIRST_DIRECTION[key] };
  return { key, dir: inForce.dir === 'asc' ? 'desc' : 'asc' };
}

/** Both directions of a column, the one it takes first before the other: the menu's choices. */
export const bothSorts = (key: SortKey): EntrySort[] => {
  const first = { key, dir: FIRST_DIRECTION[key] };
  return [first, nextSort(key, first)];
};
