import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { summarizeStatus, type OverviewStatusRow, type Read, type StatusSummary } from '../overview';
import { arrivedAt, badgeOf, lineWaits, orderStep, saveLine, usagePill, type PublicationRow } from '../media/publication-state';

const row = (o: Partial<PublicationRow> = {}): PublicationRow => ({
  version: 3,
  tracked: true,
  state: 'pending',
  changed_at: '2026-12-28T09:30:00Z',
  read_at: null,
  confirmed_at: null,
  ...o,
});
const on = { enabled: true, tracked: true };

describe('saveLine (Direction I)', () => {
  it('is the save alone where automatic releases are off, after a save that changed nothing, and for a file nothing on the site uses', () => {
    expect(saveLine(3, row({ state: null, confirmed_at: '2026-12-28T09:32:00Z' }), { enabled: false, tracked: true })).toEqual({ kind: 'saved' });
    expect(saveLine(null, row(), on)).toEqual({ kind: 'saved' });
    expect(saveLine(3, row({ tracked: false, state: null }), on)).toEqual({ kind: 'saved' });
    expect(saveLine(3, undefined, { enabled: true, tracked: false })).toEqual({ kind: 'saved' });
  });

  it('is on its way until a read of this version or a later one says otherwise, never on the site before', () => {
    expect(saveLine(3, undefined, on)).toEqual({ kind: 'pending' });
    // A read from before the save, of version 2 on the site, says nothing of version 3.
    expect(saveLine(3, row({ version: 2, state: null, confirmed_at: '2026-12-28T09:00:00Z' }), on)).toEqual({ kind: 'pending' });
    expect(saveLine(3, row({ state: 'pending' }), on)).toEqual({ kind: 'pending' });
    expect(saveLine(3, row({ version: 4, state: 'pending' }), on)).toEqual({ kind: 'pending' });
  });

  it('is the save alone when a delivered release read it but no page confirmed it (nothing_checked): nothing claimed of the site', () => {
    expect(saveLine(3, row({ state: 'unchecked', read_at: '2026-12-28T09:31:00Z' }), on)).toEqual({ kind: 'saved' });
    expect(lineWaits(saveLine(3, row({ state: 'unchecked', read_at: '2026-12-28T09:31:00Z' }), on))).toBe(false);
    expect(badgeOf(row({ state: 'unchecked', read_at: '2026-12-28T09:31:00Z' }))).toBeNull();
    expect(orderStep(row({ state: 'unchecked' }))).toBeNull();
  });

  it('never arrives without a confirmation time: a change no longer recent keeps what was last seen, or claims nothing', () => {
    const old = row({ state: null, read_at: null, confirmed_at: null });
    expect(saveLine(3, old, on)).toEqual({ kind: 'saved' });
    expect(saveLine(3, old, { ...on, last: { kind: 'late' } })).toEqual({ kind: 'late' });
    expect(saveLine(3, old, { ...on, last: { kind: 'final' } })).toEqual({ kind: 'final' });
    expect(saveLine(3, old, { ...on, last: { kind: 'arrived', at: '2026-12-28T09:32:00Z' } })).toEqual({ kind: 'saved' });
    expect(orderStep(old)).toBeNull();
    expect(orderStep(old, 'late')).toBe('late');
  });

  it('is final, without „Kerfið reynir aftur“, when nothing tries again; its badge is the problem one', () => {
    expect(saveLine(3, row({ state: 'unconfirmed' }), on)).toEqual({ kind: 'final' });
    expect(lineWaits({ kind: 'final' })).toBe(false);
    expect(badgeOf(row({ state: 'unconfirmed' }))).toBe('problem');
    expect(orderStep(row({ state: 'unconfirmed' }))).toBe('final');
  });

  it('is on the site, at the confirmation time, only for a read with no state; late for a problem', () => {
    expect(saveLine(3, row({ state: null, read_at: '2026-12-28T09:31:00Z', confirmed_at: '2026-12-28T09:32:00Z' }), on)).toEqual({ kind: 'arrived', at: '2026-12-28T09:32:00Z' });
    expect(saveLine(3, row({ state: 'problem' }), on)).toEqual({ kind: 'late' });
  });

  it('waits while on its way or late, and says the time as HH:MM in Reykjavík', () => {
    expect([{ kind: 'pending' }, { kind: 'late' }, { kind: 'final' }, { kind: 'arrived', at: 'x' }, { kind: 'saved' }].map((l) => lineWaits(l as never))).toEqual([true, true, false, false, false]);
    expect(arrivedAt('2026-12-28T09:32:00Z')).toBe('kl. 09:32');
    expect(arrivedAt('not a date')).toBe('');
  });
});

describe('badgeOf (variant 2)', () => {
  it('shows on its way and a problem only, and nothing for a file on the site, untracked or unread', () => {
    expect(badgeOf(row({ state: 'pending' }))).toBe('pending');
    expect(badgeOf(row({ state: 'problem' }))).toBe('problem');
    expect(badgeOf(row({ state: null, confirmed_at: '2026-12-28T09:32:00Z' }))).toBeNull();
    expect(badgeOf(row({ tracked: false, state: 'pending' }))).toBeNull();
    expect(badgeOf(undefined)).toBeNull();
  });
});

describe('usagePill („Notkun“)', () => {
  const ENTRY = 'e1';
  const status = (o: Partial<OverviewStatusRow> = {}): OverviewStatusRow => ({
    request_id: 'r1',
    entry_id: ENTRY,
    action: 'publish',
    status: 'committed',
    requested_at: '2026-11-01T10:00:00Z',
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
    ...o,
  });
  const proof = (rows: OverviewStatusRow[]): Read<StatusSummary> => ({ ok: true, value: summarizeStatus(rows) });
  const used = { entry_id: ENTRY, in_published: true };

  it('is on its way for every published use while no delivered release has read the change, though the entry reads as live', () => {
    expect(usagePill(used, row({ state: 'pending', read_at: null }), proof([status()]))).toEqual({ label: t.library.usage.pending, tone: 'pending' });
    expect(usagePill(used, row({ state: 'problem', read_at: null }), proof([status()]))).toEqual({ label: t.library.usage.pending, tone: 'pending' });
  });

  it('once read, is the entry\'s own state: on its way while its new content is unproven, on the site only when proven', () => {
    const read = row({ state: 'pending', read_at: '2026-12-28T09:31:00Z' });
    expect(usagePill(used, read, proof([status({ content_proof: 'pending' })]))).toEqual({ label: t.library.usage.pending, tone: 'pending' });
    expect(usagePill(used, read, proof([status()]))).toEqual({ label: t.library.usage.live, tone: 'ok' });
    expect(usagePill(used, read, proof([status({ content_proof: 'unconfirmed' })]))).toEqual({ label: t.publish.notConfirmed, tone: 'error' });
  });

  it('for a change tried no more (left out), is the entry\'s own state, not „Á leiðinni“', () => {
    const left = row({ state: 'unconfirmed', read_at: null });
    expect(usagePill(used, left, proof([status({ omitted: true })]))).not.toEqual({ label: t.library.usage.pending, tone: 'pending' });
    expect(usagePill(used, left, proof([status({ omitted: true })]))).toEqual(usagePill(used, undefined, proof([status({ omitted: true })])));
  });

  it('is in a draft for a draft use, and never on the site when the status could not be read', () => {
    expect(usagePill({ entry_id: ENTRY, in_published: false }, row(), proof([status()]))).toEqual({ label: t.library.usage.draft, tone: 'neutral' });
    expect(usagePill(used, undefined, { ok: false, code: 'x' }).label).not.toBe(t.library.usage.live);
  });
});

describe('orderStep (the move line)', () => {
  it('is on its way until a read after the move says otherwise', () => {
    expect(orderStep(undefined)).toBe('pending');
    expect(orderStep(row({ state: 'pending' }))).toBe('pending');
    expect(orderStep(row({ state: 'problem' }))).toBe('late');
    expect(orderStep(row({ state: null, confirmed_at: '2026-12-28T09:41:00Z' }))).toBe('arrived');
    expect(orderStep(row({ tracked: false, state: null }))).toBeNull();
  });
});
