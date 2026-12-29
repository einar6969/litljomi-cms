// Decision 111: which publications are one row of „Fyrri útgáfur“, what each row says, how the pages are
// put together, and what the newest row may claim of the site.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { foldHistory, holdHistory, lastConfirmed, newestState, onSiteLines, repeatsLine, repeatTime, whatHappened, withFirst, withOlder } from '../form/history-rows';
import type { HistoryItem } from '../history';
import type { PublicationStatusRow } from '../publish/status';
import { historyPage, NOT_CONFIRMED, repeat, requestRow, version, withdrawal } from './history-fixtures';

const h = t.editor.history;
const c = t.publish.controls;
const NOW = new Date('2026-12-28T12:00:00Z');
const folded = (items: HistoryItem[]) => foldHistory(items).map(({ item, repeats }) => [item.id, ...repeats.map((r) => r.id)]);

describe('foldHistory', () => {
  it('an unbroken run of identical publications is one row, the oldest’s, its repeats newest first', () => {
    expect(folded([repeat('d', '2026-12-23T09:12:00Z', { actor: 'jona' }), repeat('c', '2026-12-22T14:02:00Z'), version('b', '2026-12-22T13:58:00Z'), version('a', '2026-12-10T18:18:00Z', { first: true, fields: null })])).toEqual([['b', 'd', 'c'], ['a']]);
  });

  it('never across a withdrawal, another version or a new schema version', () => {
    expect(folded([repeat('c', '2026-12-15T11:20:00Z', { after_withdrawal: true }), withdrawal('b', '2026-12-14T16:02:00Z'), version('a', '2026-12-10T18:18:00Z')])).toEqual([['c'], ['b'], ['a']]);
    expect(folded([version('c', '2026-12-21T16:38:00Z'), version('b', '2026-12-21T16:31:00Z'), version('a', '2026-12-10T18:18:00Z')])).toEqual([['c'], ['b'], ['a']]);
    expect(folded([version('b', '2026-12-12T10:04:00Z', { schema_changed: true, fields: null }), version('a', '2026-12-10T18:18:00Z')])).toEqual([['b'], ['a']]);
  });

  it('repeats of a version put back on the site fold into that, and a restoration to what is published into what it repeats', () => {
    expect(folded([repeat('c', '2026-12-15T11:25:00Z'), repeat('b', '2026-12-15T11:20:00Z', { after_withdrawal: true }), withdrawal('a', '2026-12-14T16:02:00Z')])).toEqual([['b', 'c'], ['a']]);
    expect(folded([repeat('b', '2026-12-15T11:20:00Z', { restored_from: { revision_id: 'rev-a', at: '2026-12-10T18:18:00Z' } }), version('a', '2026-12-10T18:18:00Z')])).toEqual([['a', 'b']]);
  });

  it('a run whose version has not been read is one row still, and joins its version once that is', () => {
    const run = [repeat('c', '2026-12-22T14:03:00Z'), repeat('b', '2026-12-22T14:02:00Z')];
    expect(folded(run)).toEqual([['b', 'c']]);
    expect(whatHappened(run[1]!, [], NOW)).toEqual([{ text: 'Birt aftur óbreytt kl. 14:02' }]);
    expect(folded([...run, version('a', '2026-12-22T13:58:00Z')])).toEqual([['a', 'c', 'b']]);
  });
});

describe('the pages held', () => {
  const [e, d, b, a] = ['e', 'd', 'b', 'a'].map((id, i) => version(id, `2026-12-${20 - i}T10:00:00Z`));
  const at = (id: string) => ({ at: '2026-12-01T10:00:00.123456+00:00', id });
  const ids = (held: ReturnType<typeof holdHistory>) => held.pages.map((p) => [p.before?.id ?? null, ...p.items.map((i) => i.id)]);

  it('an older page is added with where it starts, once, and only to the history it was read for', () => {
    const first = holdHistory(historyPage([d!, b!], { next: at('b') }));
    const both = withOlder(first, at('b'), historyPage([a!]));
    expect(ids(both)).toEqual([[null, 'd', 'b'], ['b', 'a']]);
    expect(both.next).toBeNull();
    expect(withOlder(both, at('b'), historyPage([a!]))).toBe(both);
  });

  it('the first page read again keeps what is past its end: nothing skipped, nothing twice', () => {
    const both = withOlder(holdHistory(historyPage([d!, b!], { next: at('b') })), at('b'), historyPage([a!]));
    // One more publication pushes „b“ over the first page's end.
    const again = withFirst(both, historyPage([e!, d!], { next: at('d') }));
    expect(ids(again)).toEqual([[null, 'e', 'd'], ['d', 'b'], ['b', 'a']]);
    expect(again.next).toBeNull();
  });

  it('a first page that reaches no further than what is held keeps its own cursor, and one with a gap to it stands alone', () => {
    const first = holdHistory(historyPage([b!], { next: at('b') }));
    expect(withFirst(first, historyPage([d!, b!], { next: at('b') }))).toMatchObject({ next: at('b'), pages: [{ items: [d, b] }] });
    expect(ids(withFirst(first, historyPage([e!, d!], { next: at('d') })))).toEqual([[null, 'e', 'd']]);
  });
});

describe('what a row says', () => {
  const FIELDS = [['title', 'Titill'], ['intro', 'Inngangur'], ['body', 'Texti'], ['images', 'Myndir']].map(([key, label]) => ({ key: key!, label: label! }));
  const said = (patch: Partial<HistoryItem>) => whatHappened(version('a', '2026-12-22T13:58:00Z', patch), FIELDS, NOW).map((p) => p.text).join('');

  it('names the fields in the form’s order, three at most, then how many more; one the form doesn’t have counts among them', () => {
    expect(said({ fields: ['images', 'intro'] })).toBe('Breytt: Inngangur, Myndir');
    expect(said({ fields: ['body', 'images', 'intro', 'title'] })).toBe('Breytt: Titill, Inngangur, Texti og 1 til');
    expect(said({ fields: ['gone', 'title'] })).toBe('Breytt: Titill og 1 til');
    expect(said({ fields: ['gone'] })).toBe(h.schemaChanged);
    expect(said({ fields: null, schema_changed: true })).toBe(h.schemaChanged);
  });

  it('the first, a withdrawal, and back on the site after one, unchanged or not', () => {
    expect(said({ first: true, fields: null })).toBe(h.first);
    expect(said({ action: 'unpublish', revision_id: null, fields: null })).toBe(h.withdrawn);
    expect(said({ after_withdrawal: true, fields: [] })).toBe('Sett aftur á vefinn · efnið óbreytt');
    expect(said({ after_withdrawal: true, fields: ['title'] })).toBe('Sett aftur á vefinn · breytt: Titill');
    expect(said({ after_withdrawal: true, fields: null, schema_changed: true })).toBe(h.schemaChanged);
  });

  it('a recorded restoration by the time of the version it came from', () => {
    expect(said({ restored_from: { revision_id: 'x', at: '2026-12-10T18:18:00Z' } })).toBe('Endurheimt frá 10. des. kl. 18:18');
  });

  it('the repeats: one the same day or on another, several, and 21 in the singular', () => {
    const row = version('a', '2026-12-22T13:58:00Z');
    const line = (...at: string[]) => repeatsLine({ item: row, repeats: at.map((x, i) => repeat(String(i), x)) }, NOW);
    expect(line('2026-12-22T14:03:00Z')).toBe('Birt aftur óbreytt kl. 14:03');
    expect(line('2026-12-23T09:12:00Z')).toBe('Birt aftur óbreytt 23. des. kl. 09:12');
    expect(line('2026-12-22T14:03:00Z', '2026-12-22T14:02:00Z')).toBe('Birt aftur óbreytt 2 sinnum, síðast 14:03');
    expect(line('2026-12-23T09:12:00Z', '2026-12-22T14:02:00Z')).toBe('Birt aftur óbreytt 2 sinnum, síðast 23. des. kl. 09:12');
    expect(line(...Array<string>(21).fill('2026-12-22T14:03:00Z'))).toBe('Birt aftur óbreytt 21 sinni, síðast 14:03');
    expect(line(...Array<string>(11).fill('2026-12-22T14:03:00Z'))).toBe('Birt aftur óbreytt 11 sinnum, síðast 14:03');
    expect(repeatTime('2026-12-23T00:01:00Z', row.at, NOW)).toBe('23. des. kl. 00:01');
  });
});

describe('what the newest row claims of the site', () => {
  const older = version('a', '2026-12-22T13:58:00Z', { confirmed_at: '2026-12-22T13:59:00Z' });
  const newest = version('b', '2026-12-28T10:41:00Z', { published: true });
  const rows = foldHistory([newest, older]);
  const off = foldHistory([withdrawal('b', '2026-12-28T09:50:00Z'), older]);
  const unpublished = { action: 'unpublish', latest_action: 'unpublish' } as const;

  it.each([
    ['confirmed', {}, h.current, 'ok', null, null],
    ['on its way', { release_status: 'building', sites_live_ok: 0 }, c.onTheWay, 'pending', null, older.confirmed_at],
    ['retried', { ...NOT_CONFIRMED, live_retrying: true }, c.retrying, 'pending', h.retryingDetail, older.confirmed_at],
    ['given up on', { ...NOT_CONFIRMED, retries_exhausted: true }, c.notConfirmed, 'error', h.uncertainDetail, older.confirmed_at],
    ['left out', { omitted: true }, c.leftOut, 'error', null, older.confirmed_at],
    ['nothing checked', { nothing_checked: true }, h.notChecked, 'neutral', null, null],
  ] as const)('a publication %s', (_name, patch, label, tone, detail, before) => {
    const state = newestState(rows, requestRow('b', patch), null);
    expect(state).toMatchObject({ label, tone, detail });
    expect(lastConfirmed(rows, state)).toBe(before);
  });

  it.each([
    ['confirmed', {}, h.notOnSite, 'neutral', null, null],
    ['not confirmed', { ...NOT_CONFIRMED }, c.notConfirmed, 'error', h.withdrawalDetail, older.confirmed_at],
    ['retried', { ...NOT_CONFIRMED, live_retrying: true }, c.retrying, 'pending', h.withdrawalDetail, older.confirmed_at],
  ] as const)('a withdrawal %s', (_name, patch, label, tone, detail, before) => {
    const state = newestState(off, requestRow('b', { ...unpublished, ...patch }), null);
    expect(state).toMatchObject({ label, tone, detail });
    expect(lastConfirmed(off, state)).toBe(before);
  });

  it('nothing while a request is before its commit and the site is unread, nor of a version the list does not have yet', () => {
    expect(newestState(rows, requestRow('c', { status: 'pending' }), null)).toBeNull();
    expect(newestState(rows, requestRow('c'), null)).toBeNull();
    expect(newestState(rows, null, null)).toBeNull();
  });

  it('the last committed request’s after one refused; a send again speaks of the version published', () => {
    const refused = requestRow('c', { status: 'failed_validation' });
    expect(newestState(rows, refused, requestRow('b'))?.label).toBe(h.current);
    expect(newestState(rows, refused, null)).toBeNull();
    expect(newestState(rows, requestRow('d', { action: 'redeliver' }), null)?.label).toBe(h.current);
    // One that failed leaves the site not confirmed, as the controls say.
    expect(newestState(rows, requestRow('d', { action: 'redeliver', status: 'failed' }), requestRow('b'))?.label).toBe(c.notConfirmed);
  });

  it('stands on the row that holds the newest publication; its own earlier proof is the last there was', () => {
    const run = foldHistory([repeat('c', '2026-12-28T10:41:00Z', { published: true }), version('b', '2026-12-27T10:00:00Z', { confirmed_at: '2026-12-27T10:01:00Z' }), older]);
    const state = newestState(run, requestRow('c', { ...NOT_CONFIRMED, retries_exhausted: true }), null);
    expect(state).toMatchObject({ label: c.notConfirmed, detail: null });
    expect(lastConfirmed(run, state)).toBeNull();
  });

  it('no last confirmation without the evidence, nor of a version withdrawn since', () => {
    const state = newestState(rows, requestRow('b', { ...NOT_CONFIRMED, live_retrying: true }), null);
    expect(lastConfirmed(foldHistory([newest, version('a', older.at)]), state)).toBeNull();
    expect(lastConfirmed(foldHistory([{ ...newest, after_withdrawal: true }, withdrawal('w', '2026-12-24T10:00:00Z'), older]), state)).toBeNull();
    expect(newestState(foldHistory([{ ...newest, first: true, fields: null }]), requestRow('b', { ...NOT_CONFIRMED, retries_exhausted: true }), null)?.detail).toBeNull();
  });
});

describe('onSiteLines (TM-09)', () => {
  const seen = (at: string | null, held: boolean | null = true) => ({ seen_at: at, seen_own: at !== null, held });
  const A = version('a', '2026-12-10T18:18:00Z', { first: true, fields: null, ...seen('2026-12-10T18:19:00Z') });
  const B = version('b', '2026-12-22T13:58:00Z', { published: true, ...seen('2026-12-22T13:59:00Z') });
  const lines = (items: HistoryItem[], request = requestRow(items[0]!.id)) => {
    const rows = foldHistory(items);
    return Object.fromEntries(onSiteLines(rows, newestState(rows, request, null), NOW));
  };
  const FROM_B = 'Á vefnum frá 22. des. kl. 13:59';
  const A_TO_B = 'Á vefnum frá 10. des. kl. 18:19 til 22. des. kl. 13:59';

  it('from when it was first seen, to when what came after it was', () => {
    expect(lines([B, A])).toEqual({ b: FROM_B, a: A_TO_B });
  });

  it('a withdrawal ends it, has no line of its own, and ends nothing it was not seen to end', () => {
    const w = (over: Partial<HistoryItem>) => withdrawal('w', '2026-12-24T10:00:00Z', over);
    const gone = { action: 'unpublish', latest_action: 'unpublish' } as const;
    expect(lines([w({ seen_at: '2026-12-24T10:01:00Z', seen_own: true }), { ...B, published: false }], requestRow('w', gone))).toEqual({ b: 'Á vefnum frá 22. des. kl. 13:59 til 24. des. kl. 10:01' });
    expect(lines([w({ seen_at: null }), { ...B, published: false }], requestRow('w', { ...gone, ...NOT_CONFIRMED }))).toEqual({});
  });

  it('the newest only while the site is proven to show it now', () => {
    expect(lines([B, A], requestRow('b', NOT_CONFIRMED))).toEqual({ a: A_TO_B });
    expect(lines([B, A], requestRow('b', { content_proof: 'pending' } as Partial<PublicationStatusRow>))).toEqual({ a: A_TO_B });
    // What is known speaks of another request than the newest the list has.
    expect(lines([B, A], requestRow('x'))).toEqual({ a: A_TO_B });
  });

  it.each([
    ['its beginning was not seen', [B, { ...A, ...seen(null) }], { b: FROM_B }],
    ['its end was not seen', [{ ...B, ...seen(null) }, A], {}],
    ['a release left it out meanwhile', [B, { ...A, held: false }], { b: FROM_B }],
    ['nothing is known of what was held', [B, { ...A, held: null }], { b: FROM_B }],
    ['the answer is from a database that does not say', [version('b', B.at, { published: true }), version('a', A.at)], {}],
  ])('says nothing where %s', (_name, items, expected) => {
    expect(lines(items as HistoryItem[])).toEqual(expected);
  });

  // Each as api.entry_history answers it (148_history_on_site.test.sql, section 5).
  it.each([
    ['confirmed by a send again days after its delivery', { seen_at: '2026-12-25T09:00:00Z', seen_own: false }, 'Á vefnum frá 25. des. kl. 09:00'],
    ['confirmed by a delivery retry hours later', { seen_at: '2026-12-22T19:30:00Z', seen_own: false }, 'Á vefnum frá 22. des. kl. 19:30'],
    // Its own release's: `held` of the version is about its releases since, and here the send again's is the only one read.
    ['left out of its own release, and confirmed by a send again', { seen_at: '2026-12-25T09:00:00Z', seen_own: false, held: false }, undefined],
    ['of a database that does not say whose it was', { seen_own: undefined }, FROM_B],
  ])('says nothing at all of a version whose successor was %s, and of that one only what a late sight can', (_name, over, newest) => {
    expect(lines([{ ...B, ...over }, A])).toEqual(newest === undefined ? {} : { b: newest });
  });

  it('nor when a withdrawal was seen to be carried out only later', () => {
    const w = withdrawal('w', '2026-12-24T10:00:00Z', { seen_at: '2026-12-24T12:00:00Z', seen_own: false });
    expect(lines([w, { ...B, published: false }], requestRow('w', { action: 'unpublish', latest_action: 'unpublish' }))).toEqual({});
  });

  it('a late sight of the version itself only shortens what is said', () => {
    expect(lines([B, { ...A, seen_at: '2026-12-12T09:00:00Z', seen_own: false }])).toEqual({ b: FROM_B, a: 'Á vefnum frá 12. des. kl. 09:00 til 22. des. kl. 13:59' });
  });

  it('a run of repeats counts from its first publication, and every one of them must have been held', () => {
    const again = (over: Partial<HistoryItem> = {}) => repeat('b2', '2026-12-23T09:12:00Z', { published: true, ...seen('2026-12-23T09:13:00Z'), ...over });
    const first = { ...B, published: false };
    expect(lines([again(), first, A])).toEqual({ b: FROM_B, a: A_TO_B });
    expect(lines([again({ held: false }), first, A])).toEqual({ a: A_TO_B });
    // Only the repeat was seen: when the version first came is not known, nor when the one before it went.
    expect(lines([again(), { ...first, seen_at: null }, A])).toEqual({});
    // The run's beginning is further back than what was read.
    expect(lines([again()])).toEqual({});
  });
});
