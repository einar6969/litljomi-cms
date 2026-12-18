// The start page's timeline (editor/activity.ts): only facts the database establishes, each entry
// once, newest first, grouped by Reykjavík day.
import { describe, expect, it } from 'vitest';
import { ACTIVITY_LIMIT, buildActivity, type PublicationRow, type SaveRow, type TrashRow } from '../activity';

const SINCE = new Date('2026-11-18T12:00:00Z');
const published = (id: string, at: string, by = 'u1', extra: Partial<PublicationRow> = {}): PublicationRow => ({
  entry_id: id,
  title: `Birt ${id}`,
  requested_by: by,
  committed_at: at,
  type: 'news',
  slug: `slod-${id}`,
  archived_at: null,
  ...extra,
});
const saved = (id: string, at: string, status = 'changed', by: string | null = 'u1', extra: Partial<SaveRow> = {}): SaveRow => ({
  id,
  type: 'news',
  title: `Vistað ${id}`,
  status,
  updated_at: at,
  updated_by: by,
  slug: id,
  first_published_at: null,
  archived_at: null,
  ...extra,
});
const trashed = (id: string, at: string, by: string | null = 'u2'): TrashRow => ({ id, type: 'news', title: `Rusl ${id}`, trashed_at: at, trashed_by: by });
const build = (sources: { publications?: PublicationRow[]; saves?: SaveRow[]; trash?: TrashRow[] }, options: { exclude?: Set<string>; limit?: number } = {}) =>
  buildActivity({ publications: sources.publications ?? [], saves: sources.saves ?? [], trash: sources.trash ?? [] }, { since: SINCE, ...options });
const flat = (days: ReturnType<typeof buildActivity>) => days.flatMap((day) => day.events.map((event) => `${event.kind}:${event.entry.id}`));

describe('the timeline', () => {
  it('merges the three sources newest first', () => {
    const days = build({
      publications: [published('p1', '2026-12-17T10:00:00Z')],
      saves: [saved('s1', '2026-12-17T12:00:00Z')],
      trash: [trashed('t1', '2026-12-17T11:00:00Z')],
    });
    expect(flat(days)).toEqual(['saved:s1', 'trashed:t1', 'published:p1']);
  });

  it('names who did it: the publisher, the saver, the one who trashed', () => {
    const [day] = build({ publications: [published('p1', '2026-12-17T10:00:00Z', 'pub')], saves: [saved('s1', '2026-12-17T11:00:00Z', 'draft', 'sav')], trash: [trashed('t1', '2026-12-17T12:00:00Z', 'tra')] });
    expect(day!.events.map((event) => event.actor)).toEqual(['tra', 'sav', 'pub']);
  });

  it('names nobody for a save no editor wrote', () => {
    const [day] = build({ saves: [saved('s1', '2026-12-17T11:00:00Z', 'changed', null)] });
    expect(day!.events[0]!.actor).toBeNull();
  });

  it("gives a publication the revision's title and slug, and its commit as the address's date", () => {
    const [day] = build({ publications: [published('p1', '2026-12-17T10:00:00Z', 'u1', { title: 'Birti titillinn', slug: 'birt-slod' })] });
    expect(day!.events[0]!.entry).toEqual({ id: 'p1', type: 'news', title: 'Birti titillinn', slug: 'birt-slod', first_published_at: '2026-12-17T10:00:00Z', archived_at: null });
  });

  it('shows a save only while the saved draft is not on the site, and never one in the trash', () => {
    const days = build({
      saves: [
        saved('changed', '2026-12-17T10:00:00Z', 'changed'),
        saved('draft', '2026-12-17T10:01:00Z', 'draft'),
        saved('live', '2026-12-17T10:02:00Z', 'published'),
        saved('binned', '2026-12-17T10:03:00Z', 'changed', 'u1', { archived_at: '2026-12-17T11:00:00Z' }),
      ],
    });
    expect(flat(days)).toEqual(['saved:draft', 'saved:changed']);
  });

  it('leaves out what the page lists above it', () => {
    const days = build({ publications: [published('a', '2026-12-17T10:00:00Z'), published('b', '2026-12-17T11:00:00Z')], saves: [saved('a', '2026-12-17T12:00:00Z')] }, { exclude: new Set(['a']) });
    expect(flat(days)).toEqual(['published:b']);
  });

  it('leaves out what is older than the window', () => {
    const days = build({ publications: [published('old', '2026-11-18T11:59:59Z'), published('edge', '2026-11-18T12:00:00Z')] });
    expect(flat(days)).toEqual(['published:edge']);
  });

  it('shows an entry once per kind, person and day: the newest stands for the rest', () => {
    const days = build({
      publications: [
        published('p', '2026-12-17T09:00:00Z', 'u1'),
        published('p', '2026-12-17T15:00:00Z', 'u1'),
        published('p', '2026-12-17T16:00:00Z', 'u2'),
        published('p', '2026-12-16T15:00:00Z', 'u1'),
      ],
    });
    expect(days.map((day) => [day.key, day.events.map((event) => `${event.actor}@${event.at}`)])).toEqual([
      ['2026-12-17', ['u2@2026-12-17T16:00:00Z', 'u1@2026-12-17T15:00:00Z']],
      ['2026-12-16', ['u1@2026-12-16T15:00:00Z']],
    ]);
  });

  it('groups by the day in Reykjavík, newest day first', () => {
    const days = build({ publications: [published('late', '2026-12-16T23:59:00Z'), published('early', '2026-12-17T00:01:00Z')] });
    expect(days.map((day) => [day.key, day.events.map((event) => event.entry.id)])).toEqual([
      ['2026-12-17', ['early']],
      ['2026-12-16', ['late']],
    ]);
  });

  it(`shows at most ${ACTIVITY_LIMIT} rows, or the limit given, counting rows not days`, () => {
    const many = Array.from({ length: 20 }, (_, i) => published(`p${i}`, new Date(Date.UTC(2026, 11, 17, 20 - i)).toISOString()));
    expect(flat(build({ publications: many }))).toHaveLength(ACTIVITY_LIMIT);
    expect(flat(build({ publications: many }, { limit: 3 }))).toEqual(['published:p0', 'published:p1', 'published:p2']);
  });

  it('orders events at the same instant by entry, so the page is stable', () => {
    const at = '2026-12-17T10:00:00Z';
    expect(flat(build({ publications: [published('b', at), published('a', at)] }))).toEqual(['published:a', 'published:b']);
  });

  it('is empty with nothing to show', () => {
    expect(build({})).toEqual([]);
  });
});
