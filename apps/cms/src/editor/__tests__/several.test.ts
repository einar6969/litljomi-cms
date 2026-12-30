// What became of entries published together (editor/publish/several.ts; decision 116.5 and 116.6): asked for, on its way and proven are never one count.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { countOutcomes, outcomeOf, rankOf, severalHeading, unprovenLine, type Outcome } from '../publish/several';
import type { PublicationStatusRow } from '../publish/status';

const row = (patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({
  request_id: 'r1', latest_request_id: patch.request_id ?? 'r1', latest_action: 'publish', tenant_id: 't', entry_id: 'e', action: 'publish', status: 'pending', error: null,
  requested_at: '2026-12-30T12:00:00Z', release_number: null, release_status: null, omitted: false, missing_assets: null, site_count: 1, sites_notified: 0, sites_live_ok: 0,
  sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0, ...patch,
});
const live = (patch: Partial<PublicationStatusRow> = {}) => row({ status: 'committed', release_number: 3, release_status: 'delivered', sites_notified: 1, sites_live_ok: 1, ...patch });
const ours = { requestId: 'r1' };
const kind = (asked: Parameters<typeof outcomeOf>[0], r?: PublicationStatusRow) => outcomeOf(asked, r, {}).kind;

describe('outcomeOf', () => {
  it('is live by its own proof alone', () => {
    expect(kind(undefined)).toBe('asking');
    expect(kind(ours)).toBe('pending');
    expect(kind(ours, row())).toBe('pending');
    expect(kind(ours, row({ status: 'committed', release_number: 3, release_status: 'building' }))).toBe('pending');
    expect(kind(ours, row({ status: 'committed', release_number: 3, release_status: 'delivered' }))).toBe('pending');
    expect(kind(ours, live())).toBe('live');
  });
  it('is refused when nothing was asked for or the worker said no, and claims nothing when no answer came', () => {
    expect(outcomeOf({ refused: 'Nei.' }, undefined, {})).toEqual({ kind: 'refused', reason: 'Nei.' });
    expect(kind(ours, row({ status: 'rejected', error: { code: 'version_conflict' } }))).toBe('refused');
    expect(kind({ unknown: 'Óvíst.' }, live())).toBe('unproven');
  });
  it('is unproven, never refused, once it was committed', () => {
    expect(kind(ours, row({ status: 'committed', release_number: 3, release_status: 'failed', retries_exhausted: true }))).toBe('unproven');
  });
  it("does not take a later request's refusal for ours, and takes its proof", () => {
    expect(outcomeOf(ours, row({ request_id: 'r2', status: 'rejected', error: { code: 'version_conflict' } }), {})).toEqual({ kind: 'unproven', reason: t.publish.several.changed });
    expect(kind(ours, row({ request_id: 'r2' }))).toBe('pending');
    expect(kind(ours, live({ request_id: 'r2' }))).toBe('live');
    // What was published before, sent again, proves nothing of ours.
    expect(kind(ours, live({ request_id: 'r2', action: 'redeliver' }))).toBe('unproven');
  });
});

describe('severalHeading', () => {
  const heading = (...kinds: Outcome['kind'][]) => severalHeading(countOutcomes(kinds.map((k) => ({ kind: k, reason: '' }) as Outcome)));
  it('counts each kind by itself, in Icelandic number', () => {
    expect(heading('live', 'live', 'pending', 'refused')).toBe('2 á vefnum, 1 á leiðinni, 1 birtist ekki');
    expect(heading('live', 'unproven', 'unproven', 'refused', 'refused')).toBe('1 á vefnum, 2 birtust ekki');
  });
  it('says in a sentence of its own what could not be confirmed, which is the heading when there is nothing else', () => {
    const line = (...kinds: Outcome['kind'][]) => unprovenLine(countOutcomes(kinds.map((k) => ({ kind: k, reason: '' }) as Outcome)));
    expect(line('live', 'unproven', 'unproven')).toBe('Ekki tókst að staðfesta birtingu 2 færslna.');
    expect(line('live', 'refused')).toBeNull();
    expect(heading('unproven')).toBe('Ekki tókst að staðfesta birtingu 1 færslu.');
  });
  it('says that all are on the site only when all are proven', () => {
    expect(heading('pending', 'pending')).toBe('2 færslur eru á leiðinni');
    expect(heading('live')).toBe('1 færsla er á vefnum');
    expect(heading('live', 'pending')).toBe('1 á vefnum, 1 á leiðinni');
    expect(heading('live', 'asking')).toBe(t.publish.several.asking);
  });
  it('shows what did not go first', () => {
    const kinds: Outcome[] = [{ kind: 'live' }, { kind: 'unproven', reason: '' }, { kind: 'refused', reason: '' }];
    expect(kinds.sort((a, b) => rankOf(a) - rankOf(b)).map((o) => o.kind)).toEqual(['refused', 'unproven', 'live']);
  });
});
