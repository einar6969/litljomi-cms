// „Virkni“ as a diary (editor/activity.ts; decision 111.5): what shares a line, where a page ends, and
// what a publication may claim of the site.
import { describe, expect, it } from 'vitest';
import { ACTIVITY_PAGE, groupActivity, publicationState, takePage, type ActivityGroup } from '../activity';
import type { ActivityCursor, ActivityRow, ActivityRowKind } from '../history';
import type { OverviewStatusRow } from '../overview';

let serial = 0;
/** An event at `time` on 17 December 2026 (or at a full instant), as the database answers it. */
const event = (kind: ActivityRowKind, time: string, subject = 'e1', actor: string | null = 'anna', extra: Partial<ActivityRow> = {}): ActivityRow => {
  serial += 1;
  const file = kind === 'details';
  return {
    at: time.includes('T') ? time : `2026-12-17T${time}:00.000000+00:00`,
    key: `${kind[0]}:${String(serial).padStart(6, '0')}`,
    kind,
    actor,
    entry_id: file ? null : subject,
    entry_type: file ? null : 'news',
    title: file ? null : subject,
    slug: null,
    first_published_at: null,
    archived_at: null,
    latest: kind === 'published' ? false : null,
    confirmed_at: null,
    asset_id: file ? subject : null,
    filename: file ? `${subject}.jpg` : null,
    mime: file ? 'image/jpeg' : null,
    fields: file ? ['caption'] : null,
    ...extra,
  };
};
/** Newest first by (at, key), the function's order. */
const newestFirst = (rows: ActivityRow[]) => [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.key < b.key ? 1 : -1));
const lines = (rows: ActivityRow[]) => groupActivity(newestFirst(rows)).map((g) => `${g.actor} ${g.kind} ${g.rows.map((r) => `${r.entry_id ?? r.asset_id}@${r.at.slice(11, 16)}`).join(' ')}`);

describe('one line', () => {
  it('is one person doing one thing within an hour of its newest event', () => {
    expect(lines([event('published', '10:41', 'a'), event('published', '10:05', 'b'), event('published', '09:41', 'c')])).toEqual(['anna published a@10:41 b@10:05 c@09:41']);
  });

  it('counts the hour from the newest event, not from the one before', () => {
    expect(lines([event('published', '10:41', 'a'), event('published', '10:05', 'b'), event('published', '09:40', 'c')])).toEqual(['anna published a@10:41 b@10:05', 'anna published c@09:40']);
  });

  it('never holds two people, two actions or two days', () => {
    expect(lines([event('published', '10:10', 'a'), event('published', '10:09', 'b', 'bjarki'), event('saved', '10:08', 'c'), event('trashed', '10:07', 'd')])).toHaveLength(4);
    expect(lines([event('published', '2026-12-17T00:05:00.000000+00:00', 'a'), event('published', '2026-12-16T23:55:00.000000+00:00', 'b')])).toHaveLength(2);
  });

  it('gathers what others did in between, ordered by the newest event', () => {
    expect(lines([event('published', '10:30', 'a'), event('details', '10:20', 'f', 'bjarki'), event('published', '10:10', 'b')])).toEqual(['anna published a@10:30 b@10:10', 'bjarki details f@10:20']);
  });

  it('groups what nobody did among itself', () => {
    expect(lines([event('saved', '10:30', 'a', null), event('saved', '10:20', 'b', 'anna'), event('saved', '10:10', 'c', null)])).toEqual(['null saved a@10:30 c@10:10', 'anna saved b@10:20']);
  });

  it('is always its own for a withdrawal', () => {
    expect(lines([event('withdrawn', '10:30', 'a'), event('withdrawn', '10:29', 'b')])).toEqual(['anna withdrawn a@10:30', 'anna withdrawn b@10:29']);
  });

  it('never holds publications of one entry from both sides of its withdrawal, whoever withdrew it', () => {
    expect(lines([event('published', '10:30', 'a'), event('withdrawn', '10:20', 'a', 'bjarki'), event('published', '10:10', 'a'), event('published', '10:05', 'b')])).toEqual([
      'anna published a@10:30',
      'bjarki withdrawn a@10:20',
      'anna published a@10:10 b@10:05',
    ]);
  });

  it("goes on past another entry's withdrawal", () => {
    expect(lines([event('published', '10:30', 'a'), event('withdrawn', '10:20', 'b'), event('published', '10:10', 'a')])).toEqual(['anna published a@10:30 a@10:10', 'anna withdrawn b@10:20']);
  });
});

const none = new Set<string>();
const every = (n: number, minutes: number, make: (i: number) => ActivityRow = (i) => event('published', '10:00', `e${i}`)) =>
  Array.from({ length: n }, (_, i) => ({ ...make(i), at: new Date(Date.UTC(2026, 11, 17, 23, 0) - i * minutes * 60_000).toISOString() }));

describe('a page', () => {
  it('ends at the first quiet point after its size, with the last event taken as the cursor', () => {
    const rows = every(40, 70);
    const page = takePage(rows, { complete: false, omit: none });
    expect(page!.groups).toHaveLength(ACTIVITY_PAGE);
    expect(page!.next).toEqual({ at: rows[ACTIVITY_PAGE - 1]!.at, key: rows[ACTIVITY_PAGE - 1]!.key });
  });

  it('goes on while a line is open, and ends where the hour is over though events go on', () => {
    // One person, every five minutes: a line is 13 events (0 to 60 minutes), so two lines are 26.
    const page = takePage(every(60, 5), { complete: false, omit: none, size: 14 });
    expect(page!.groups.map((g) => g.rows.length)).toEqual([13, 13]);
  });

  it('ends at midnight, whatever is open', () => {
    const rows = [event('published', '2026-12-17T00:02:00.000000+00:00', 'a'), event('published', '2026-12-17T00:01:00.000000+00:00', 'b'), event('published', '2026-12-16T23:59:00.000000+00:00', 'c')];
    expect(takePage(rows, { complete: false, omit: none, size: 1 })!.next).toEqual({ at: rows[1]!.at, key: rows[1]!.key });
  });

  it('asks for more while no end is found, and gives up only when told to', () => {
    const rows = every(30, 1);
    expect(takePage(rows, { complete: false, omit: none })).toBeNull();
    const forced = takePage(rows, { complete: false, omit: none, force: true })!;
    expect(forced.groups[0]!.rows).toHaveLength(30);
    expect(forced.next).toEqual({ at: rows[29]!.at, key: rows[29]!.key });
  });

  it('has nothing after it when the record ends', () => {
    expect(takePage(every(3, 70), { complete: true, omit: none })!.next).toBeNull();
    expect(takePage([], { complete: true, omit: none })).toEqual({ groups: [], next: null });
  });

  it('leaves out only the saves of the entries named, and does not count them', () => {
    const omit = new Set(['e1']);
    const rows = newestFirst([event('saved', '12:00', 'e1'), event('published', '10:00', 'e1'), event('saved', '08:00', 'e2')]);
    expect(takePage(rows, { complete: true, omit })!.groups.map((g) => g.kind)).toEqual(['published', 'saved']);
    const saves = every(30, 70, () => event('saved', '10:00', 'e1'));
    expect(takePage(saves, { complete: false, omit })).toBeNull();
  });

  it('offers nothing older when only what is left out remains', () => {
    const rows = [...every(2, 70), event('saved', '08:00', 'e9')];
    expect(takePage(rows, { complete: true, omit: new Set(['e9']), size: 2 })!.next).toBeNull();
    expect(takePage(rows, { complete: false, omit: new Set(['e9']), size: 2 })!.next).not.toBeNull();
  });
});

/** A repeatable pseudo-random generator (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('pages of any history', () => {
  const KINDS: ActivityRowKind[] = ['published', 'published', 'published', 'withdrawn', 'saved', 'details', 'moved', 'trashed'];
  const history = (seed: number): ActivityRow[] => {
    const next = random(seed);
    const pick = <T,>(from: readonly T[]) => from[Math.floor(next() * from.length)]!;
    let at = Date.UTC(2026, 11, 17, 14, 0);
    return newestFirst(
      Array.from({ length: 80 }, () => {
        // Mostly minutes apart, sometimes at the same instant, now and then hours.
        at -= next() < 0.15 ? 0 : next() < 0.85 ? next() * 20 * 60_000 : next() * 5 * 3_600_000;
        return event(pick(KINDS), new Date(at).toISOString(), pick(['e1', 'e2', 'e3', 'e4']), pick(['anna', 'bjarki', null]));
      }),
    );
  };
  const omit = new Set(['e2']);
  const same = (g: ActivityGroup) => ({ day: g.day, kind: g.kind, actor: g.actor, keys: g.rows.map((r) => r.key) });

  /** Every page, read as the loader reads: `limit` rows past the cursor, then more until the page has an end. */
  function pages(all: ActivityRow[], { size, limit, most = Infinity }: { size: number; limit: number; most?: number }): ActivityGroup[][] {
    const found: ActivityGroup[][] = [];
    let cursor: ActivityCursor | null = null;
    do {
      const from: number = cursor ? all.findIndex((r) => r.key === cursor!.key) + 1 : 0;
      let read = limit;
      let page = null;
      while (page === null) {
        const rows = all.slice(from, from + read);
        page = takePage(rows, { complete: rows.length < read, omit, size, force: read >= most });
        read += limit;
      }
      found.push(page.groups);
      cursor = page.next;
    } while (cursor);
    return found;
  }

  it.each(Array.from({ length: 60 }, (_, seed) => seed))('are together the lines of the whole (seed %i)', (seed) => {
    const all = history(seed);
    const whole = groupActivity(all.filter((r) => !(r.kind === 'saved' && omit.has(r.entry_id!)))).map(same);
    const read = pages(all, { size: 4, limit: 7 });
    expect(read.flat().map(same)).toEqual(whole);
    expect(read.length).toBeGreaterThan(1);
  });

  it.each([1, 2, 3])('skip nothing and repeat nothing where the reading was bounded (seed %i)', (seed) => {
    const all = history(seed);
    const keys = pages(all, { size: 4, limit: 5, most: 5 }).flat().flatMap((g) => g.rows.map((r) => r.key));
    expect(keys.toSorted()).toEqual(all.filter((r) => !(r.kind === 'saved' && omit.has(r.entry_id!))).map((r) => r.key).toSorted());
  });
});

describe('what a publication claims of the site', () => {
  const REQUEST = '00000000-0000-4000-8000-000000000001';
  const publication = (extra: Partial<ActivityRow> = {}) => event('published', '10:00', 'e1', 'anna', { key: `p:${REQUEST}`, latest: true, ...extra });
  const live: OverviewStatusRow = {
    request_id: REQUEST,
    entry_id: 'e1',
    action: 'publish',
    status: 'committed',
    requested_at: '2026-12-17T09:59:00.000000+00:00',
    release_status: 'delivered',
    omitted: false,
    site_count: 1,
    sites_notified: 1,
    sites_live_ok: 1,
    sites_not_confirmed: 0,
    retries_exhausted: false,
    live_retrying: false,
    latest_action: 'publish',
    nothing_checked: false,
    sites_check_pending: 0,
    sites_check_unconfirmed: 0,
    content_requested_at: null,
    content_proof: null,
  };
  const state = (row: ActivityRow, status: Partial<OverviewStatusRow> | null) => publicationState(row, status === null ? new Map() : new Map([['e1', { ...live, ...status }]]));
  const CONFIRMED = { confirmed_at: '2026-12-17T10:01:00.000000+00:00' };

  it.each([
    ['proven by every site', {}, 'proven'],
    ['not built yet', { release_status: null, sites_notified: 0, sites_live_ok: 0 }, 'onTheWay'],
    ['waiting for the site', { sites_live_ok: 0 }, 'onTheWay'],
    ['missed, and tried again', { sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true }, 'notConfirmed'],
    ['given up on', { sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true }, 'notConfirmed'],
    ['left out of the release', { omitted: true }, 'notConfirmed'],
    ['with nothing checked', { nothing_checked: true }, 'notConfirmed'],
    ['with no site', { site_count: 0, sites_notified: 0, sites_live_ok: 0 }, 'notConfirmed'],
  ] as const)('the newest, %s', (_name, status, expected) => {
    // Its status decides, also over a confirmation the record holds.
    expect(state(publication(CONFIRMED), status)).toBe(expected);
  });

  it('an older one is proven only by its own confirmation, and otherwise claims nothing', () => {
    expect(state(publication({ latest: false }), {})).toBeNull();
    expect(state(publication({ latest: false, ...CONFIRMED }), { sites_live_ok: 0 })).toBe('proven');
  });

  it.each([
    ['another publication, read before this one was committed', { request_id: '00000000-0000-4000-8000-000000000002' }],
    ['a newer request on its way', { request_id: '00000000-0000-4000-8000-000000000002', status: 'pending', release_status: null }],
    ['a newer request that was refused', { request_id: '00000000-0000-4000-8000-000000000002', status: 'failed_validation', release_status: null }],
    ['a send again from before it', { request_id: '00000000-0000-4000-8000-000000000002', action: 'redeliver' }],
  ] as const)('the newest takes no state from a row about %s', (_name, status) => {
    expect(state(publication(), status)).toBeNull();
    expect(state(publication(CONFIRMED), status)).toBe('proven');
  });

  it('a later send again of it speaks for it', () => {
    const again = { request_id: '00000000-0000-4000-8000-000000000002', action: 'redeliver', requested_at: '2026-12-17T10:30:00.000000+00:00' } as const;
    expect(state(publication(), again)).toBe('proven');
    expect(state(publication(), { ...again, sites_live_ok: 0 })).toBe('onTheWay');
  });

  it('claims nothing at all when the status could not be read', () => {
    expect(publicationState(publication(CONFIRMED), null)).toBeNull();
    expect(publicationState(publication({ latest: false, ...CONFIRMED }), null)).toBeNull();
  });
});
