import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { publishControls, siteTime, type ControlsInput } from '../publish/controls';
import { displayState, IN_PROGRESS, type PublicationStatusRow } from '../publish/status';

// Stage 6, B.2 (Einar, 2026-12-28): what the two lines, the one action and the pill say for every
// state of board B7Stond, and the combined state.
const c = t.publish.controls;
const NOW = new Date('2026-12-28T12:00:00Z');
const YESTERDAY = '2026-12-27T14:37:00Z';
const TODAY = '2026-12-28T09:14:00Z';

const base: PublicationStatusRow = {
  latest_request_id: '00000000-0000-4000-8000-0000000000d1',
  latest_action: 'publish',
  request_id: '00000000-0000-4000-8000-0000000000d1',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: '00000000-0000-4000-8000-0000000000c1',
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: TODAY,
  release_number: 4,
  release_status: 'delivered',
  omitted: false,
  missing_assets: null,
  site_count: 1,
  sites_notified: 1,
  sites_live_ok: 1,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
  content_proof: null,
};
const row = (patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({ ...base, ...patch });

/** A delivery the site has not confirmed, its retries in progress. */
const retrying = row({ sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
/** The same, the retries exhausted: the sweep gave up after 24 hours. */
const exhausted = row({ sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true });
/** Left out of the release because of its content (§7.1). */
const omitted = row({ omitted: true });

/** The controls of a published entry whose latest request is `r`, the draft as published unless said. */
function of(r: PublicationStatusRow | null, patch: Partial<ControlsInput> = {}) {
  return publishControls({
    request: r ? displayState(r) : null,
    row: r,
    published: true,
    everPublished: true,
    changed: false,
    publishedAt: YESTERDAY,
    sendAgain: true,
    inFlight: false,
    redelivering: false,
    refusedFields: 0,
    now: NOW,
    ...patch,
  });
}

describe('siteTime', () => {
  it('says the day as the editor does elsewhere, with the time after „kl.“', () => {
    expect(siteTime(TODAY, NOW)).toBe(`${t.overview.today} kl. 09:14`);
    expect(siteTime(YESTERDAY, NOW)).toBe(`${t.overview.yesterday} kl. 14:37`);
    expect(siteTime('2026-11-02T13:12:00Z', NOW)).toBe('2. nóv. kl. 13:12');
    expect(siteTime('2025-11-02T13:12:00Z', NOW)).toBe('2. nóv. 2025 kl. 13:12');
  });
});

describe('publishControls: the twelve states of B7Stond', () => {
  it('unpublished changes: the site confirmed, the draft changed, „Birta“, the pill „Óbirt“', () => {
    const x = of(row(), { changed: true });
    expect(x.site).toMatchObject({ value: `Útgáfan frá ${t.overview.yesterday} kl. 14:37`, summary: `${t.overview.yesterday} kl. 14:37`, mark: { label: c.confirmed, tone: 'ok' }, detail: null, retry: false });
    expect(x.draft).toMatchObject({ value: t.publish.changed, dot: true, mark: null, detail: null });
    expect(x.action).toBe('publish');
    expect(x.pill).toEqual({ label: c.pill.changed, tone: 'warning' });
  });

  it('on its way: „Á leiðinni“ at the site, „Birtir…“ as the action, the pill „Á leið“', () => {
    const x = of(null, { request: IN_PROGRESS, inFlight: true });
    expect(x.site.mark).toEqual({ label: c.onTheWay, tone: 'pending' });
    expect(x.draft.value).toBe(c.noChanges);
    expect(x.action).toBe('publishing');
    expect(x.pill).toEqual({ label: c.pill.onTheWay, tone: 'pending' });
    // Notified, the live check still running, is on its way too.
    expect(of(row({ sites_live_ok: 0 }), { inFlight: true }).site.mark?.label).toBe(c.onTheWay);
  });

  it('all on the site: confirmed, no changes, „Opna á vef“, the pill „Á vef“', () => {
    const x = of(row());
    expect(x.site.mark).toEqual({ label: c.confirmed, tone: 'ok' });
    expect(x.draft).toMatchObject({ value: c.noChanges, dot: false });
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.onSite, tone: 'ok' });
  });

  it('a change from the library on its way (2b): „Á leiðinni“, never confirmed before its proof', () => {
    const x = of(row({ content_proof: 'pending' }));
    expect(x.site.mark?.label).toBe(c.onTheWay);
    expect(x.action).toBe('open');
    expect(x.pill.label).toBe(c.pill.onTheWay);
  });

  it('retries in progress after the commit: status only, no button', () => {
    const x = of(retrying);
    expect(x.site).toMatchObject({ mark: { label: c.retrying, tone: 'pending' }, detail: { text: c.retryingDetail, tone: 'muted' }, retry: false });
    expect(x.draft.value).toBe(c.noChanges);
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.retrying, tone: 'pending' });
  });

  it('retries exhausted after the commit: „Ekki staðfest“, its sentence, and „Reyna aftur“ at the site line', () => {
    const x = of(exhausted);
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed, tone: 'error' }, detail: { text: c.exhaustedDetail, tone: 'error' }, retry: true });
    expect(x.draft.value).toBe(c.noChanges);
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
    expect(x.note).toEqual({ text: c.exhaustedDetail, tone: 'error' });
  });

  it('a build that failed for 24 hours reads the same', () => {
    const x = of(row({ release_status: 'failed', release_number: null, retries_exhausted: true, sites_notified: 0, sites_live_ok: 0 }));
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed }, detail: { text: c.exhaustedDetail }, retry: true });
  });

  it('unpublished changes with an unresolved delivery: the problem at the site, „Birta“, the line that it resolves it, no „Reyna aftur“', () => {
    const x = of(exhausted, { changed: true });
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed }, retry: false });
    expect(x.draft).toMatchObject({ value: t.publish.changed, dot: true, detail: { text: c.publishResolves, tone: 'muted' } });
    expect(x.action).toBe('publish');
    // The site's state wins in the pill when it is not confirmed.
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
    expect(x.note).toEqual({ text: c.publishResolves, tone: 'muted' });
    // While retries are in progress too.
    expect(of(retrying, { changed: true }).draft.detail?.text).toBe(c.publishResolves);
  });

  it('left out for its content: „Komst ekki“, its sentence, and no retry', () => {
    const x = of(omitted);
    expect(x.site).toMatchObject({ mark: { label: c.leftOut, tone: 'error' }, detail: { text: c.leftOutDetail, tone: 'error' }, retry: false });
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
  });

  it('failed before the commit: „Birting mistókst“ at the draft, nothing changed, a green „Reyna aftur“', () => {
    const x = of(row({ status: 'failed', release_number: null, release_status: null }), { changed: true });
    expect(x.site.mark).toBeNull();
    expect(x.draft).toMatchObject({ value: t.publish.changed, mark: { label: c.failed, tone: 'error' }, detail: { text: c.nothingChanged, tone: 'error' } });
    expect(x.action).toBe('retry');
    expect(x.site.retry).toBe(false);
  });

  it('refused: how many fields at the draft line, and „Birta“ stays', () => {
    const r = row({ status: 'failed_validation', release_number: null, release_status: null, error: { code: 'invalid', issues: [{ path: ['a'] }, { path: ['b'] }] } });
    const x = of(r, { changed: true, refusedFields: 2 });
    expect(x.draft.mark).toEqual({ label: '2 reitir', tone: 'error' });
    expect(of(r, { changed: true, refusedFields: 1 }).draft.mark?.label).toBe('1 reitur');
    expect(x.action).toBe('publish');
    expect(x.site.retry).toBe(false);
  });

  it('never published: not on the site, „Aldrei birt“, „Birta“, the pill „Ekki á vef“', () => {
    const x = of(null, { published: false, everPublished: false, publishedAt: null });
    expect(x.site).toMatchObject({ value: c.notOnSite, summary: 'ekki á vefnum', muted: true, mark: null });
    expect(x.draft).toMatchObject({ value: c.neverPublished, dot: false });
    expect(x.action).toBe('publish');
    expect(x.pill).toEqual({ label: c.pill.notOnSite, tone: 'neutral' });
  });

  it('taken off the site: when, the draft not published, „Birta“, the pill „Tekið af vef“', () => {
    const x = of(row({ action: 'unpublish', requested_at: '2026-12-27T16:02:00Z' }), { published: false, publishedAt: null });
    expect(x.site).toMatchObject({ value: `${t.publish.removed} ${t.overview.yesterday} kl. 16:02`, muted: true, mark: null });
    expect(x.draft.value).toBe(t.publish.none);
    expect(x.action).toBe('publish');
    expect(x.pill).toEqual({ label: c.pill.withdrawn, tone: 'neutral' });
  });
});

describe('publishControls: „Reyna aftur“ only where it can help', () => {
  it('not with the switch off', () => {
    expect(of(exhausted, { sendAgain: false }).site.retry).toBe(false);
  });
  it('not with unpublished changes: „Birta“ is the one action', () => {
    expect(of(exhausted, { changed: true }).site.retry).toBe(false);
  });
  it('not for an entry left out for its content', () => {
    expect(of(row({ ...omitted, sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true })).site.retry).toBe(false);
  });
  it('not where nothing was checked', () => {
    expect(of(row({ ...exhausted, nothing_checked: true })).site.retry).toBe(false);
  });
  it('not while retries are in progress, nor for a confirmed entry', () => {
    expect(of(retrying).site.retry).toBe(false);
    expect(of(row()).site.retry).toBe(false);
  });
  it('kept in place while its own request is being sent (the button is disabled then), until the state moves on', () => {
    expect(of(exhausted, { inFlight: true, redelivering: true }).site.retry).toBe(true);
    expect(of(exhausted, { inFlight: true, redelivering: true }).action).toBe('open');
  });
  it('not for a withdrawal that was not confirmed, nor for an entry no longer published', () => {
    expect(of(row({ ...exhausted, action: 'unpublish' }), { published: false }).site.retry).toBe(false);
    expect(of(exhausted, { published: false }).site.retry).toBe(false);
  });
  it('not where no site is connected', () => {
    expect(of(row({ site_count: 0, sites_notified: 0, sites_live_ok: 0 })).site.retry).toBe(false);
  });
  it('for a final not-confirmed of a send again, as of a publish', () => {
    expect(of(row({ ...exhausted, action: 'redeliver' })).site.retry).toBe(true);
  });
  it('again after a send again that failed before its commit, but not after one that was rejected', () => {
    const failed = of(row({ action: 'redeliver', status: 'failed', release_number: null, release_status: null }));
    expect(failed.site).toMatchObject({ retry: true, detail: { text: t.publish.requestFailed, tone: 'error' } });
    // A send again publishes nothing: the draft line says nothing failed there, and the action is not a publish.
    expect(failed.draft.mark).toBeNull();
    expect(failed.action).toBe('open');
    const rejected = of(row({ action: 'redeliver', status: 'rejected', release_number: null, release_status: null }));
    expect(rejected.site.retry).toBe(false);
  });
  it('while a send again is on its way: it reads as a publish on its way, and the action is not „Birtir…“', () => {
    const x = of(row({ action: 'redeliver', status: 'pending', release_number: null, release_status: null }), { inFlight: true, redelivering: true });
    expect(x.site.mark?.label).toBe(c.onTheWay);
    expect(x.site.retry).toBe(false);
    expect(x.action).toBe('open');
  });
});

describe('publishControls: the pill', () => {
  it("says the site's state first whenever it is not confirmed", () => {
    expect(of(retrying, { changed: true }).pill.label).toBe(c.pill.retrying);
    expect(of(omitted, { changed: true }).pill.label).toBe(c.pill.notConfirmed);
    expect(of(null, { request: IN_PROGRESS, changed: true, inFlight: true }).pill.label).toBe(c.pill.onTheWay);
  });
  it('says „Óbirt“ or „Á vef“ only when the site is confirmed, and never green without proof', () => {
    expect(of(row(), { changed: true }).pill.label).toBe(c.pill.changed);
    expect(of(row()).pill).toEqual({ label: c.pill.onSite, tone: 'ok' });
    // Published, its proof not known (no row, a status that could not be read): no green.
    expect(of(null).pill).toEqual({ label: c.pill.onSite, tone: 'neutral' });
  });
  it('a warning the sweep can do nothing about stays amber, never green: no site, nothing checked', () => {
    const noSite = of(row({ site_count: 0, sites_notified: 0, sites_live_ok: 0 }));
    expect(noSite.pill).toEqual({ label: c.pill.notConfirmed, tone: 'warning' });
    expect(noSite.site).toMatchObject({ mark: { label: c.notConfirmed, tone: 'warning' }, detail: { text: t.publish.noSite } });
    const nothing = of(row({ nothing_checked: true }));
    expect(nothing.pill).toEqual({ label: c.pill.notConfirmed, tone: 'warning' });
    expect(nothing.site.detail?.text).toBe(t.publish.liveNothingCheckedDetail);
  });
  it('a final not-confirmed with retries left to no one says what is known, not that a day passed', () => {
    const x = of(row({ sites_live_ok: 0, sites_not_confirmed: 1 }));
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed, tone: 'error' }, detail: { text: t.publish.notConfirmedDetail } });
    expect(of(row({ content_proof: 'unconfirmed' })).site.mark?.label).toBe(c.notConfirmed);
  });
});

describe('publishControls: what still needs the strip under the bar', () => {
  it('a refusal, a publish superseded or rejected, and a failed withdrawal keep it', () => {
    const before = { release_number: null, release_status: null } as const;
    expect(of(row({ status: 'failed_validation', ...before }), { changed: true }).strip).toBe(true);
    expect(of(row({ status: 'superseded', ...before }), { changed: true }).strip).toBe(true);
    expect(of(row({ status: 'rejected', ...before }), { changed: true }).strip).toBe(true);
    expect(of(row({ status: 'failed', action: 'unpublish', ...before })).strip).toBe(true);
  });
  it('what the lines say themselves does not repeat there', () => {
    expect(of(exhausted).strip).toBe(false);
    expect(of(omitted).strip).toBe(false);
    expect(of(row({ status: 'failed', release_number: null, release_status: null }), { changed: true }).strip).toBe(false);
    expect(of(row({ action: 'redeliver', status: 'failed', release_number: null, release_status: null })).strip).toBe(false);
    expect(of(row()).strip).toBe(false);
    expect(of(retrying).strip).toBe(false);
  });
});
