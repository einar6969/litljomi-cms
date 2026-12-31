// What the start page and „Tenglar“ read of the weekly link check (editor/server/links.ts).
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';

vi.mock('server-only', () => ({}));
const { LINKS_LISTED, readLinkCounts, readLinks } = await import('../links');

type Row = Record<string, unknown>;
const T = 't1';
/** A stand-in for the API: its filters hold on the rows given, and every read is noted. */
function api(tables: Record<string, Row[]>, { on = true as unknown, broken = [] as string[] } = {}) {
  const asked: string[] = [];
  const from = (table: string) => {
    let found = [...(tables[table] ?? [])];
    const keep = (test: (row: Row) => boolean) => ((found = found.filter(test)), query);
    const query = {
      select: () => query,
      eq: (c: string, v: unknown) => keep((row) => row[c] === v),
      in: (c: string, v: unknown[]) => keep((row) => v.includes(row[c])),
      is: (c: string, v: null) => keep((row) => (row[c] ?? null) === v),
      order: () => query,
      limit: (n: number) => (asked.push(`limit ${n}`), query),
      then: (done: (answer: unknown) => void) => (asked.push(table), done(broken.includes(table) ? { data: null, error: { code: 'x' }, status: 500 } : { data: found, error: null, status: 200 })),
    };
    return query;
  };
  const rpc = async (name: string, args: Row) => (asked.push(`${name} ${args.p_feature}`), { data: on, error: null });
  return { client: { from, rpc } as unknown as SupabaseClient, asked };
}
const link = (address: string, state: string, entry_ids: string[], tenant_id = T): Row => ({ tenant_id, address, state, entry_ids, first_failed_at: null, broken_at: null, repaired_at: null, last_checked_at: null });
const entry = (id: string, over: Row = {}): Row => ({ tenant_id: T, id, type: 'news', title: id, archived_at: null, ...over });
const entries = [entry('a'), entry('b'), entry('trashed', { archived_at: '2027-01-01T00:00:00Z' }), entry('theirs', { tenant_id: 't2' })];

describe('readLinks', () => {
  it('gives each address once with every live entry it is in, and leaves out one that is in none', async () => {
    const { client, asked } = api({ link_list: [link('https://x/', 'broken', ['a', 'b', 'trashed']), link('https://y/', 'broken', ['trashed']), link('https://z/', 'uncertain', ['a']), link('https://w/', 'broken', ['theirs'], 't2')], entry_list: entries });
    const read = await readLinks(client, T, ['broken', 'repaired']);
    expect(read.ok && read.value.map(({ link: l, entries: at }) => [l.address, at.map((e) => e.id)])).toEqual([['https://x/', ['a', 'b']]]);
    expect(asked).toContain(`limit ${LINKS_LISTED}`);
  });

  it.each(['link_list', 'entry_list'])('is not read when %s can\'t be', async (table) => {
    const { client } = api({ link_list: [link('https://x/', 'broken', ['a'])], entry_list: entries }, { broken: [table] });
    expect(await readLinks(client, T, ['broken'])).toMatchObject({ ok: false });
  });
});

describe('readLinkCounts', () => {
  it('counts addresses, not entries, and never an uncertain one', async () => {
    const { client, asked } = api({ link_list: [{ ...link('https://x/', 'broken', ['a', 'b']), broken_at: '2027-01-02T00:00:00Z' }, { ...link('https://y/', 'broken', ['b']), first_failed_at: '2027-01-07T00:00:00Z', broken_at: '2027-01-01T00:00:00Z' }, { ...link('https://z/', 'repaired', ['a']), broken_at: null, repaired_at: '2027-01-03T00:00:00Z' }, { ...link('https://w/', 'uncertain', ['a']), broken_at: '2027-01-08T00:00:00Z' }], entry_list: entries });
    expect(await readLinkCounts(client, T)).toEqual({ ok: true, value: { broken: 2, repaired: 1, newest: '2027-01-03T00:00:00Z' } });
    // The view has the switch in it: it is asked only when the view can't be read.
    expect(asked.join()).not.toContain('feature_enabled');
  });

  it('says „not read“ only where the check is on', async () => {
    expect(await readLinkCounts(api({}, { broken: ['link_list'] }).client, T)).toMatchObject({ ok: false });
    for (const on of [false, null]) expect(await readLinkCounts(api({}, { broken: ['link_list'], on }).client, T)).toEqual({ ok: true, value: { broken: 0, repaired: 0, newest: null } });
  });
});
