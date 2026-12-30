// What the start page and the lists read of people working together (decision 117), against a stand-in for the
// API that answers as it would: its filters, order and limit are applied to the rows it holds, so that a read
// which asks for the wrong thing gets the wrong rows.
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';

vi.mock('server-only', () => ({}));
const { isEntryOf, readChangedEntries, readChanges, readDueNotes, readNewestNotes, readReviews } = await import('../people');
const { loadHomePeople } = await import('../home-people');

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

function api(tables: Tables, { changes = [] as Row[], broken = [] as string[] } = {}) {
  const rpcs: { name: string; args: unknown }[] = [];
  const from = (table: string) => {
    let found = [...(tables[table] ?? [])];
    const order: [string, boolean][] = [];
    let limit = Infinity;
    const keep = (test: (row: Row) => boolean) => ((found = found.filter(test)), query);
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => keep((row) => row[column] === value),
      in: (column: string, values: unknown[]) => keep((row) => values.includes(row[column])),
      is: (column: string, value: null) => keep((row) => (row[column] ?? null) === value),
      lte: (column: string, value: string) => keep((row) => row[column] !== null && (row[column] as string) <= value),
      order: (column: string, options?: { ascending?: boolean }) => (order.push([column, options?.ascending ?? true]), query),
      limit: (n: number) => ((limit = n), query),
      then: (resolve: (answer: unknown) => void) => {
        if (broken.includes(table)) return resolve({ data: null, error: { code: 'x' }, status: 500 });
        const sorted = found.sort((a, b) => {
          for (const [column, ascending] of order) {
            const by = String(a[column]).localeCompare(String(b[column]), 'en', { numeric: true });
            if (by !== 0) return ascending ? by : -by;
          }
          return 0;
        });
        return resolve({ data: sorted.slice(0, limit), error: null, status: 200 });
      },
    };
    return query;
  };
  const rpc = async (name: string, args: unknown) => {
    rpcs.push({ name, args });
    return broken.includes(name) ? { data: null, error: { code: 'x' }, status: 500 } : { data: changes, error: null, status: 200 };
  };
  return { client: { from, rpc } as unknown as SupabaseClient, rpcs };
}

const NOW = new Date('2026-12-30T12:00:00Z');
const T = 't1';
const entry = (id: string, over: Row = {}): Row => ({ tenant_id: T, id, type: 'news', title: id, archived_at: null, updated_at: '2026-12-01T00:00:00Z', ...over });
const note = (id: string, over: Row = {}): Row => ({ tenant_id: T, id, entry_id: 'e1', text: id, remind_on: null, written_on: '2026-12-01', place: 1, ...over });
const value = <V>(read: { ok: true; value: V } | { ok: false }): V => {
  expect(read.ok).toBe(true);
  return (read as { value: V }).value;
};

it('an entry takes a note only where it is this tenant\'s and outside the trash', async () => {
  const { client } = api({ entry_list: [entry('e1'), entry('gone', { archived_at: '2026-12-01T00:00:00Z' }), entry('theirs', { tenant_id: 't2' })] });
  expect(await Promise.all(['e1', 'gone', 'theirs', 'none'].map((id) => isEntryOf(client, T, id)))).toEqual([true, false, false, false]);
});

describe('the due notes', () => {
  it('are those whose day has come, today and before, the longest due first, each with its live entry', async () => {
    const { client } = api({
      entry_note_list: [note('today', { remind_on: '2026-12-30' }), note('before', { remind_on: '2026-01-05' }), note('later', { remind_on: '2026-12-31' }), note('undated'), note('trashed', { entry_id: 'gone', remind_on: '2026-01-01' }), note('theirs', { tenant_id: 't2', remind_on: '2026-01-01' })],
      entry_list: [entry('e1'), entry('gone', { archived_at: '2026-12-01T00:00:00Z' })],
    });
    expect(value((await readDueNotes(client, T, NOW)).due).map(({ item, entry: of }) => [item.id, of.id])).toEqual([['before', 'e1'], ['today', 'e1']]);
  });

  it('are read well past the 50 the other kinds stop at, so that none goes missing', async () => {
    const { client } = api({ entry_note_list: Array.from({ length: 230 }, (_, i) => note(`n${i}`, { entry_id: `e${i}`, remind_on: '2026-12-01' })), entry_list: Array.from({ length: 230 }, (_, i) => entry(`e${i}`)) });
    const { due, more } = await readDueNotes(client, T, NOW);
    expect([value(due).length, more]).toEqual([200, true]);
  });

  it('are said to be all of them when they are, at the limit too', async () => {
    const { client } = api({ entry_note_list: Array.from({ length: 200 }, (_, i) => note(`n${i}`, { remind_on: '2026-12-01' })), entry_list: [entry('e1')] });
    const { due, more } = await readDueNotes(client, T, NOW);
    expect([value(due).length, more]).toEqual([200, false]);
  });
});

it('the note on a row is the newest of its entry’s', async () => {
  const { client } = api({ entry_note_list: [note('old', { written_on: '2026-03-01', place: 1 }), note('new', { written_on: '2026-12-20', place: 3 }), note('same-day', { written_on: '2026-12-20', place: 2 }), note('other', { entry_id: 'e2' })] });
  expect([...value(await readNewestNotes(client, T, ['e1', 'e2']))].map(([id, newest]) => [id, newest.id])).toEqual([['e1', 'new'], ['e2', 'other']]);
});

describe('when a type was last known right', () => {
  const tables = { type_confirmation_list: [{ tenant_id: T, type: 'staff', confirmed_by: 'u2', confirmed_on: '2026-12-01' }], entry_list: [entry('s', { type: 'staff', updated_at: '2026-01-01T00:00:00Z' }), entry('i', { type: 'info', updated_at: '2026-01-01T00:00:00Z' })] };

  it('is the later of its last change and „Allt er rétt“, stale past the module’s months', async () => {
    const reviews = value(await readReviews(api(tables).client, T, { staff: 6, info: 6, empty: 6 }, NOW));
    expect(reviews.map((r) => [r.type, r.reviewed.by, r.stale])).toEqual([['staff', 'confirmation', false], ['info', 'change', true]]);
  });

  it.each(['type_confirmation_list', 'entry_list'])('is not read when %s can’t be, which is not the same as no such type', async (table) => {
    expect(await readReviews(api(tables, { broken: [table] }).client, T, { staff: 6 }, NOW)).toMatchObject({ ok: false });
  });
});

describe('what others changed', () => {
  const changes = [{ entry_id: 'b', saved_by: 'u2', saved_at: '2026-12-30T10:00:00Z' }, { entry_id: 'gone', saved_by: 'u2', saved_at: '2026-12-30T09:00:00Z' }, { entry_id: 'a', saved_by: 'u2', saved_at: '2026-12-30T08:00:00Z' }];
  const tables = { entry_list: [entry('a'), entry('b'), entry('gone', { archived_at: '2026-12-30T11:00:00Z' })] };

  it('is asked for this tenant, 50 unless more are asked for', async () => {
    const { client, rpcs } = api(tables, { changes });
    await readChanges(client, T);
    await readChanges(client, T, 1000);
    expect(rpcs).toEqual([50, 1000].map((p_limit) => ({ name: 'changes_since_visit', args: { p_tenant_id: T, p_limit } })));
  });

  it('keeps the API’s order, leaving out what is gone meanwhile, and says when it is not read', async () => {
    expect(value(await readChangedEntries(api(tables, { changes }).client, T)).map(({ entry: of }) => of.id)).toEqual(['b', 'a']);
    expect(await readChangedEntries(api(tables, { broken: ['changes_since_visit'] }).client, T)).toMatchObject({ ok: false });
  });
});

describe('the start page’s reading', () => {
  const tables = {
    type_confirmation_list: [],
    entry_note_list: [note('due', { remind_on: '2026-12-01' })],
    entry_list: [entry('e1', { type: 'fresh', updated_at: '2026-12-29T00:00:00Z' }), entry('old', { type: 'older', updated_at: '2025-01-01T00:00:00Z' }), entry('less', { type: 'old', updated_at: '2026-01-01T00:00:00Z' })],
  };
  const load = (broken: string[] = [], more: Partial<typeof tables> = {}) =>
    loadHomePeople(api({ ...tables, ...more }, { broken, changes: [{ entry_id: 'e1', saved_by: 'u2', saved_at: '2026-12-30T10:00:00Z' }] }).client, { tenantId: T, structure: [], review: { fresh: 6, old: 6, older: 6 }, mediaPathOf: () => null, now: NOW });

  it('has the due notes, the stale types alone, the longest first, and the changes', async () => {
    const read = await load();
    expect(value(read.due).map(({ item }) => item.id)).toEqual(['due']);
    expect(value(read.stale).map((r) => r.type)).toEqual(['older', 'old']);
    expect(value(read.changes).map(({ entry: of }) => of.id)).toEqual(['e1']);
  });

  it('tells the page when more notes are due than it is given', async () => {
    expect((await load()).moreDue).toBe(false);
    const read = await load([], { entry_note_list: Array.from({ length: 201 }, (_, i) => note(`n${i}`, { remind_on: '2026-12-01' })) });
    expect([value(read.due).length, read.moreDue]).toEqual([200, true]);
  });

  it('says of each part that it is not read, and keeps the others', async () => {
    const read = await load(['type_confirmation_list']);
    expect([read.due.ok, read.stale.ok, read.changes.ok]).toEqual([true, false, true]);
  });
});
