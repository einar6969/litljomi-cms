import { describe, expect, it } from 'vitest';
import { applyEntryListFilter, bothSorts, entryListHref, isFiltered, MAX_LIST_PAGE, MAX_QUERY_LENGTH, nextSort, orderEntryList, parseEntryListFilter, parseEntryListState, STATUS_FILTERS, titlePattern, type EntryListState, type FilterableQuery, type ListOrder } from '../entry-list-filter';

// A query that records the filter calls made on it, in order.
type Call = [method: string, ...args: unknown[]];
class Recorder implements FilterableQuery<Recorder> {
  calls: Call[] = [];
  ilike(column: string, pattern: string) { this.calls.push(['ilike', column, pattern]); return this; }
  eq(column: string, value: string) { this.calls.push(['eq', column, value]); return this; }
  is(column: string, value: null) { this.calls.push(['is', column, value]); return this; }
  not(column: string, operator: string, value: unknown) { this.calls.push(['not', column, operator, value]); return this; }
}
const callsFor = (q: string, status: (typeof STATUS_FILTERS)[number] | null) => applyEntryListFilter(new Recorder(), { q, status }).calls;

describe('parseEntryListFilter', () => {
  it('is no filter for empty search params', () => {
    expect(parseEntryListFilter({})).toEqual({ q: '', status: null });
    expect(parseEntryListFilter({ q: '', status: '' })).toEqual({ q: '', status: null });
  });

  it('reads a trimmed title search and each known status', () => {
    for (const status of STATUS_FILTERS) expect(parseEntryListFilter({ q: '  brauð ', status })).toEqual({ q: 'brauð', status });
  });

  it('ignores an unknown status, and takes the first of repeated values', () => {
    expect(parseEntryListFilter({ status: 'deleted' }).status).toBeNull();
    expect(parseEntryListFilter({ status: 'Published' }).status).toBeNull();
    expect(parseEntryListFilter({ q: ['a', 'b'], status: ['changed', 'draft'] })).toEqual({ q: 'a', status: 'changed' });
  });

  it(`cuts a search longer than ${MAX_QUERY_LENGTH} characters`, () => {
    expect(parseEntryListFilter({ q: 'x'.repeat(5000) }).q).toHaveLength(MAX_QUERY_LENGTH);
  });
});

describe('titlePattern', () => {
  it('is a substring pattern', () => {
    expect(titlePattern('Brauð')).toBe('%Brauð%');
  });

  it('makes the LIKE wildcards and the escape match themselves', () => {
    expect(titlePattern('50%_af\\')).toBe('%50\\%\\_af\\\\%');
  });

  it("sends a * as one any-character, since PostgREST reads every * as %", () => {
    expect(titlePattern('a*b')).toBe('%a_b%');
  });
});

describe('applyEntryListFilter', () => {
  it('without a filter lists every entry that is not in the trash, as before M2-10', () => {
    expect(callsFor('', null)).toEqual([['is', 'archived_at', null]]);
  });

  it('searches the title case-insensitively', () => {
    expect(callsFor('kaka', null)).toEqual([['ilike', 'title', '%kaka%'], ['is', 'archived_at', null]]);
  });

  it('filters published and changed by the derived status', () => {
    expect(callsFor('', 'published')).toEqual([['eq', 'status', 'published']]);
    expect(callsFor('', 'changed')).toEqual([['eq', 'status', 'changed']]);
  });

  it('tells a never-published draft from an unpublished entry by first_published_at', () => {
    expect(callsFor('', 'draft')).toEqual([['eq', 'status', 'draft'], ['is', 'first_published_at', null]]);
    expect(callsFor('', 'unpublished')).toEqual([['eq', 'status', 'draft'], ['not', 'first_published_at', 'is', null]]);
  });

  it('combines the search and the status', () => {
    expect(callsFor('kaka', 'changed')).toEqual([['ilike', 'title', '%kaka%'], ['eq', 'status', 'changed']]);
  });
});

describe('isFiltered', () => {
  it('is true when the search or the status narrows the list', () => {
    expect(isFiltered({ q: '', status: null })).toBe(false);
    expect(isFiltered({ q: 'a', status: null })).toBe(true);
    expect(isFiltered({ q: '', status: 'draft' })).toBe(true);
  });
});

const PLAIN: ListOrder = { keys: ['title', 'date', 'status', 'updated'], manual: false };
const BY_HAND: ListOrder = { keys: ['title', 'detail', 'status', 'updated'], manual: true };

describe('parseEntryListState', () => {
  it('is the list\'s own order and its first page when the address says nothing', () => {
    expect(parseEntryListState({}, PLAIN)).toEqual({ q: '', status: null, sort: null, page: 1 });
  });
  it('reads an order the list offers, beside the search and the status', () => {
    expect(parseEntryListState({ q: 'a', status: 'draft', sort: 'title-desc', page: '3' }, PLAIN)).toEqual({ q: 'a', status: 'draft', sort: { key: 'title', dir: 'desc' }, page: 3 });
    expect(parseEntryListState({ sort: ['date-asc', 'title-asc'] }, PLAIN).sort).toEqual({ key: 'date', dir: 'asc' });
  });
  it.each(['detail-asc', 'title', 'title-up', 'title_order-asc', 'constructor-asc', 'Title-asc', ' title-asc', ''])('ignores %j', (sort) => {
    expect(parseEntryListState({ sort }, PLAIN).sort).toBeNull();
  });
  it('the latest change first is a plain list\'s own order, and a choice in one ordered by hand', () => {
    expect(parseEntryListState({ sort: 'updated-desc' }, PLAIN).sort).toBeNull();
    expect(parseEntryListState({ sort: 'updated-desc' }, BY_HAND).sort).toEqual({ key: 'updated', dir: 'desc' });
  });
  it.each([['0', 1], ['-2', 1], ['1.5', 1], ['2e3', 1], ['x', 1], ['2', 2], ['99999', MAX_LIST_PAGE]])('page %j is %i', (page, n) => {
    expect(parseEntryListState({ page }, PLAIN).page).toBe(n);
  });
});

describe('orderEntryList', () => {
  const ordered = (sort: EntryListState['sort'], manual = false) => {
    const calls: unknown[][] = [];
    const query = { order: (...args: unknown[]) => (calls.push(args), query) };
    orderEntryList(query, { sort }, manual);
    return calls;
  };
  const ID = ['id', { ascending: true }];
  it('unasked: the latest change first, or the order made by hand', () => {
    expect(ordered(null)).toEqual([['updated_at', { ascending: false, nullsFirst: false }], ID]);
    expect(ordered(null, true)).toEqual([['order_position', { ascending: true }], ID]);
  });
  it('orders texts by the Icelandic columns and a status by its rank, those without the value last, then by id', () => {
    expect(ordered({ key: 'title', dir: 'desc' }, true)).toEqual([['title_order', { ascending: false, nullsFirst: false }], ID]);
    expect(ordered({ key: 'detail', dir: 'asc' })).toEqual([['detail_order', { ascending: true, nullsFirst: false }], ID]);
    expect(ordered({ key: 'status', dir: 'asc' })).toEqual([['status_rank', { ascending: true, nullsFirst: false }], ID]);
    expect(ordered({ key: 'date', dir: 'desc' })).toEqual([['sort_at', { ascending: false, nullsFirst: false }], ID]);
  });
});

describe('entryListHref', () => {
  const state: EntryListState = { q: 'a&b', status: 'draft', sort: { key: 'title', dir: 'asc' }, page: 3 };
  it('writes nothing for what the list does unasked', () => {
    expect(entryListHref('/t/x/news', { q: '', status: null, sort: null, page: 1 })).toBe('/t/x/news');
  });
  it('keeps the search, the status and the order, and starts from the first page', () => {
    expect(entryListHref('/l', state, { status: 'changed' })).toBe('/l?q=a%26b&status=changed&sort=title-asc');
    expect(entryListHref('/l', state, { q: '', status: null })).toBe('/l?sort=title-asc');
    expect(entryListHref('/l', state, { page: 4 })).toBe('/l?q=a%26b&status=draft&sort=title-asc&page=4');
  });
  it('is read back as it was written', () => {
    const url = new URL(entryListHref('https://x/l', state, { page: 3 }));
    expect(parseEntryListState(Object.fromEntries(url.searchParams), PLAIN)).toEqual(state);
  });
});

describe('nextSort', () => {
  it('starts a text from A and a date from the newest, and turns the order in force', () => {
    expect(nextSort('title', null)).toEqual({ key: 'title', dir: 'asc' });
    expect(nextSort('updated', { key: 'title', dir: 'asc' })).toEqual({ key: 'updated', dir: 'desc' });
    expect(nextSort('title', { key: 'title', dir: 'asc' })).toEqual({ key: 'title', dir: 'desc' });
    expect(bothSorts('date').map((s) => s.dir)).toEqual(['desc', 'asc']);
  });
});
