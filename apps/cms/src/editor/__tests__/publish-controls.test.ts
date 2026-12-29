import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { publishControls, restoredLine, siteTime, versionTime, type ControlsInput } from '../publish/controls';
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
  // The request that committed the version the history names (published yesterday at 14:37).
  requested_at: YESTERDAY,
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
    siteRow: null,
    loaded: true,
    published: true,
    everPublished: true,
    changed: false,
    publishedAt: YESTERDAY,
    sendAgain: true,
    publishing: false,
    redelivering: false,
    refusedFields: 0,
    now: NOW,
    ...patch,
  });
}

// OB-01: after a restore the page says what to do next, and nothing of the site.
describe('restoredLine', () => {
  const h = t.editor.history;
  const AT = '2026-12-21T16:31:00Z';

  it('asks for a publish when the restored draft differs from what is published', () => {
    expect(restoredLine(AT, { published: true, changed: true }, NOW)).toBe(h.restored.replace('{when}', '21. des. kl. 16:31'));
  });

  it('asks for a publish when nothing is published (never, or taken off the site)', () => {
    expect(restoredLine(AT, { published: false, changed: false }, NOW)).toBe(h.restored.replace('{when}', '21. des. kl. 16:31'));
    expect(restoredLine(AT, { published: false, changed: true }, NOW)).toBe(h.restored.replace('{when}', '21. des. kl. 16:31'));
  });

  it('says there is nothing to publish when the restored draft is what is published', () => {
    const line = restoredLine(AT, { published: true, changed: false }, NOW);
    expect(line).toBe(h.restoredSame.replace('{when}', '21. des. kl. 16:31'));
    expect(line).not.toBe(restoredLine(AT, { published: true, changed: true }, NOW));
  });

  it('claims nothing of the site in that sentence: whether the site has it is the publication status\'s to say (§7.4)', () => {
    expect(h.restoredSame).not.toMatch(/vefnum|á vef\b|vefinn|staðfest/i);
  });
});

// ST-02: the entry's address is offered for copying and sharing at the site line only once the site
// has confirmed the publication (§7.4): never on the way, retried, given up on, left out or unknown.
describe('offering the address at the site line', () => {
  it('only a publication the site confirmed, with or without changes waiting', () => {
    expect(of(row()).site.share).toBe(true);
    expect(of(row(), { changed: true }).site.share).toBe(true);
  });

  it('a request that ended before its commit keeps what the last committed one proved', () => {
    const failed = row({ status: 'failed', release_number: null, release_status: null });
    expect(of(failed, { changed: true, siteRow: row() }).site.share).toBe(true);
    expect(of(failed, { changed: true, siteRow: null }).site.share).toBe(false);
    expect(of(failed, { changed: true, siteRow: exhausted }).site.share).toBe(false);
  });

  it.each([
    ['on its way', row({ sites_notified: 0, sites_live_ok: 0 })],
    ['waiting for the site', row({ sites_live_ok: 0 })],
    ['retried', retrying],
    ['given up on', exhausted],
    ['left out', omitted],
    ['nothing checked', row({ nothing_checked: true })],
    ['no site', row({ site_count: 0, sites_notified: 0, sites_live_ok: 0 })],
    ['a later change not yet proven', row({ content_proof: 'pending' })],
    ['a later change whose proof ran out', row({ content_proof: 'unconfirmed' })],
    ['not yet committed', row({ status: 'pending', release_number: null, release_status: null })],
  ])('not while %s', (_name, r) => {
    expect(of(r).site.share).toBe(false);
  });

  it('not for an entry taken off the site, never published, or before anything is known', () => {
    expect(of(row({ action: 'unpublish' }), { published: false }).site.share).toBe(false);
    expect(of(null, { published: false, everPublished: false }).site.share).toBe(false);
    expect(of(null).site.share).toBe(false);
    expect(of(null, { loaded: false }).site.share).toBe(false);
  });
});

describe('versionTime', () => {
  it('is always the date, also today and yesterday, with the year when it is not this one', () => {
    expect(versionTime(TODAY, NOW)).toBe('28. des. kl. 09:14');
    expect(versionTime(YESTERDAY, NOW)).toBe('27. des. kl. 14:37');
    expect(versionTime('2025-11-02T13:12:00Z', NOW)).toBe('2. nóv. 2025 kl. 13:12');
  });
});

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
    expect(x.site).toMatchObject({ value: `Útgáfan frá 27. des. kl. 14:37`, summary: `${t.overview.yesterday} kl. 14:37`, mark: { label: c.confirmed, tone: 'ok' }, detail: null, retry: false });
    expect(x.draft).toMatchObject({ value: t.publish.changed, dot: true, mark: null, detail: null });
    expect(x.action).toBe('publish');
    expect(x.pill).toEqual({ label: c.pill.changed, tone: 'warning' });
  });

  it('until its commit: „Á leiðinni“ at the site, „Birtir…“ as the action, the pill „Á leið“', () => {
    const x = of(null, { request: IN_PROGRESS, publishing: true });
    expect(x.site.mark).toEqual({ label: c.onTheWay, tone: 'pending' });
    expect(x.draft.value).toBe(c.noChanges);
    expect(x.action).toBe('publishing');
    expect(x.pill).toEqual({ label: c.pill.onTheWay, tone: 'pending' });
  });

  it('committed and on its way (building, notified, live check running): still „Á leiðinni“, and the action is free', () => {
    for (const r of [row({ release_status: 'building', release_number: null, sites_notified: 0, sites_live_ok: 0 }), row({ sites_live_ok: 0 })]) {
      const x = of(r);
      expect(x.site.mark?.label).toBe(c.onTheWay);
      expect(x.pill.label).toBe(c.pill.onTheWay);
      expect(x.action).toBe('open');
      expect(of(r, { changed: true }).action).toBe('publish');
    }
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
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed, tone: 'error' }, detail: { text: c.exhaustedRetryDetail, tone: 'error' }, retry: true });
    expect(x.draft.value).toBe(c.noChanges);
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
    expect(x.note).toEqual({ text: c.exhaustedRetryDetail, tone: 'error' });
    // The phone's line says it, so the strip steps aside there too.
    expect(x.noted).toBe(true);
  });

  it('a build that failed for 24 hours reads the same', () => {
    const x = of(row({ release_status: 'failed', release_number: null, retries_exhausted: true, sites_notified: 0, sites_live_ok: 0 }));
    expect(x.site).toMatchObject({ mark: { label: c.notConfirmed }, detail: { text: c.exhaustedRetryDetail }, retry: true });
  });

  // OB-05: the sentence appears only once the system has given up, so it says that nothing more
  // happens by itself, and names „Reyna aftur“ only where that button stands.
  it('the sentence points to „Reyna aftur“ only where the button is: not with the switch off, changes waiting, a withdrawal or nothing checked', () => {
    expect(c.exhaustedRetryDetail).toContain(`„${c.retry}“`);
    expect(c.exhaustedDetail).not.toContain(c.retry);
    const without = [
      of(exhausted, { sendAgain: false }),
      of(exhausted, { changed: true }),
      of(row({ action: 'unpublish', sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true }), { published: false }),
      of(row({ sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true, nothing_checked: true })),
    ];
    for (const x of without) {
      expect(x.site.retry).toBe(false);
      expect(x.site.detail).toEqual({ text: c.exhaustedDetail, tone: 'error' });
    }
  });

  it('every sentence of a delivery the system gave up on says that it does not try again by itself, and promises no time', () => {
    for (const text of [c.exhaustedDetail, c.exhaustedRetryDetail, c.leftOutDetail, t.publish.deliveryFailedDetail]) {
      expect(text).toContain('reynir ekki aftur sjálfkrafa');
      expect(text).not.toMatch(/innan|fljótlega|bráðum|klukkustund|mínút/);
    }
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

  it('left out for its content: „Komst ekki“, its sentence, no retry, and never the left-out version’s time', () => {
    const x = of(omitted);
    expect(x.site).toMatchObject({ value: '', summary: '', mark: { label: c.leftOut, tone: 'error' }, detail: { text: c.leftOutDetail, tone: 'error' }, retry: false });
    expect(x.action).toBe('open');
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
  });

  it('failed before the commit: „Birting mistókst“ at the draft, nothing changed, a green „Reyna aftur“', () => {
    // The site's state as this page last read it (here a confirmed one); after a reload it is not known.
    const x = of(row({ status: 'failed', release_number: null, release_status: null }), { changed: true, siteRow: row() });
    expect(x.site.mark).toEqual({ label: c.confirmed, tone: 'ok' });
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

  it('taken off the site, confirmed: when, the draft not published, „Birta“, the pill „Tekið af vef“', () => {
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
  it('kept in place while its own request is being sent (inert then), until the state moves on', () => {
    expect(of(exhausted, { publishing: true, redelivering: true }).site.retry).toBe(true);
    expect(of(exhausted, { publishing: true, redelivering: true }).action).toBe('open');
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
    expect(failed.site).toMatchObject({ retry: true, mark: { label: c.notConfirmed }, detail: { text: t.publish.requestFailed, tone: 'error' } });
    expect(failed.pill.label).toBe(c.pill.notConfirmed);
    // A send again publishes nothing: the draft line says nothing failed there, and the action is not a publish.
    expect(failed.draft.mark).toBeNull();
    expect(failed.action).toBe('open');
    const rejected = of(row({ action: 'redeliver', status: 'rejected', release_number: null, release_status: null }));
    expect(rejected.site.retry).toBe(false);
    expect(rejected.site.mark?.label).toBe(c.notConfirmed);
  });
  it('while a send again is on its way: it reads as a publish on its way, and the action is not „Birtir…“', () => {
    const x = of(row({ action: 'redeliver', status: 'pending', release_number: null, release_status: null }), { publishing: true, redelivering: true });
    expect(x.site.mark?.label).toBe(c.onTheWay);
    expect(x.site.retry).toBe(false);
    expect(x.action).toBe('open');
  });
});

describe('publishControls: the pill', () => {
  it("says the site's state first whenever it is not confirmed", () => {
    expect(of(retrying, { changed: true }).pill.label).toBe(c.pill.retrying);
    expect(of(omitted, { changed: true }).pill.label).toBe(c.pill.notConfirmed);
    expect(of(null, { request: IN_PROGRESS, changed: true, publishing: true }).pill.label).toBe(c.pill.onTheWay);
  });
  it('says „Óbirt“ or „Á vef“ only when the site is confirmed, and never green without proof', () => {
    expect(of(row(), { changed: true }).pill.label).toBe(c.pill.changed);
    expect(of(row()).pill).toEqual({ label: c.pill.onSite, tone: 'ok' });
    // Before the first read nothing is claimed; published with its proof not known, „Ekki staðfest“, quietly.
    expect(of(null, { loaded: false }).pill).toEqual({ label: t.publish.loading, tone: 'neutral' });
    expect(of(null).pill).toEqual({ label: c.pill.notConfirmed, tone: 'neutral' });
    expect(of(null).site).toMatchObject({ value: '', mark: { label: c.notConfirmed, tone: 'neutral' } });
    expect(of(null, { changed: true }).pill).toEqual({ label: c.pill.notConfirmed, tone: 'neutral' });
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

describe('publishControls: what the lines say themselves (the strip steps aside in the column)', () => {
  const before = { release_number: null, release_status: null } as const;
  it('a delivery not confirmed or left out, a publish or a send again failed before its commit', () => {
    expect(of(exhausted).lined).toBe(true);
    expect(of(omitted).lined).toBe(true);
    expect(of(row({ status: 'failed', ...before }), { changed: true }).lined).toBe(true);
    expect(of(row({ action: 'redeliver', status: 'failed', ...before })).lined).toBe(true);
  });
  it('not a refusal, a publish superseded or rejected, a failed withdrawal, or anything that is no failure', () => {
    expect(of(row({ status: 'failed_validation', ...before }), { changed: true }).lined).toBe(false);
    expect(of(row({ status: 'superseded', ...before }), { changed: true }).lined).toBe(false);
    expect(of(row({ status: 'rejected', ...before }), { changed: true }).lined).toBe(false);
    expect(of(row({ status: 'failed', action: 'unpublish', ...before })).lined).toBe(false);
    expect(of(row()).lined).toBe(false);
    expect(of(retrying).lined).toBe(false);
  });
});

describe('publishControls: nothing on the site, or gone from it, before its proof (§7.4)', () => {
  const before = { release_number: null, release_status: null } as const;
  const away = (patch: Partial<PublicationStatusRow>) => row({ action: 'unpublish', requested_at: '2026-12-28T10:00:00Z', ...patch });
  it('a withdrawal not yet decided keeps a version only the site confirmed, with the mark; else nothing', () => {
    // Asked, not committed: the version the site confirmed stands; nothing where none was confirmed.
    const going = of(away({ status: 'pending', ...before }), { publishing: true, siteRow: row() });
    expect(going.site).toMatchObject({ value: `Útgáfan frá 27. des. kl. 14:37`, mark: { label: c.onTheWay } });
    expect(of(away({ status: 'pending', ...before }), { publishing: true }).site).toMatchObject({ value: '', mark: { label: c.onTheWay } });
    expect(of(away({ status: 'pending', ...before }), { publishing: true, siteRow: omitted }).site.value).toBe('');
    // Committed and retried: the hook knows nothing of the site behind it (siteRow null).
    const retried = of(away({ sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true }), { published: false });
    expect(retried.site).toMatchObject({ value: '', mark: { label: c.retrying } });
  });

  it('while a new publish has not reached its commit, a version only the site confirmed: never one left out', () => {
    const pending = row({ status: 'pending', ...before, sites_notified: 0, sites_live_ok: 0 });
    expect(of(pending, { publishing: true, siteRow: omitted }).site).toMatchObject({ value: '', mark: { label: c.onTheWay } });
    expect(of(pending, { publishing: true, siteRow: null }).site.value).toBe('');
    expect(of(pending, { publishing: true, siteRow: row() }).site.value).toBe(`Útgáfan frá 27. des. kl. 14:37`);
    // This page's own request without its row yet: the same.
    expect(of(null, { request: IN_PROGRESS, publishing: true, siteRow: omitted }).site.value).toBe('');
  });
  it('a withdrawal is applied to the draft at its commit: „Birta“ and „Ekki birt“', () => {
    const x = of(away({ sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true }), { published: false });
    expect(x.draft.value).toBe(t.publish.none);
    expect(x.action).toBe('publish');
    // The site's line: nothing is known of the site behind an undecided withdrawal, so no version.
    expect(x.site).toMatchObject({ value: '', summary: '', mark: { label: c.retrying } });
    expect(x.pill.label).toBe(c.pill.retrying);
  });

  it('a withdrawal never confirmed says no removal, on the line or on the phone', () => {
    const x = of(away({ sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true }), { published: false, publishedAt: null });
    expect(x.site).toMatchObject({ value: '', summary: '', mark: { label: c.notConfirmed, tone: 'error' } });
    expect(x.pill).toEqual({ label: c.pill.notConfirmed, tone: 'error' });
    const unchecked = of(away({ nothing_checked: true }), { published: false, publishedAt: null });
    expect(unchecked.site).toMatchObject({ value: '', mark: { label: c.notConfirmed, tone: 'warning' } });
    expect(unchecked.pill.label).toBe(c.pill.notConfirmed);
  });
  it('a first publish left out is not on the site at all: no time, no „Útgáfan frá“', () => {
    const x = of(omitted, { publishedAt: null });
    expect(x.site.value).toBe('');
    expect(x.site.summary).toBe('');
  });
  it('a request ended before its commit says nothing of the site: the last state this page saw stands', () => {
    // A refused publish after a left-out one keeps „Komst ekki“.
    const refused = of(row({ status: 'failed_validation', ...before }), { siteRow: omitted, changed: true, refusedFields: 1 });
    expect(refused.site).toMatchObject({ value: '', mark: { label: c.leftOut } });
    expect(refused.pill.label).toBe(c.pill.notConfirmed);
    // A failed publish after a confirmed one: the site still „Staðfest“, the draft says what failed.
    const failed = of(row({ status: 'failed', ...before }), { siteRow: row(), changed: true });
    expect(failed.site.mark?.label).toBe(c.confirmed);
    expect(failed.pill.label).toBe(c.pill.changed);
    expect(failed.draft.mark?.label).toBe(c.failed);
    // Nothing of the site known (a reload where the newest request ended before its commit, or the last
    // committed one still undecided): no version is stated, and the mark and pill say so quietly.
    const unknown = of(row({ status: 'failed', ...before }), { changed: true });
    expect(unknown.site).toMatchObject({ value: '', summary: '', mark: { label: c.notConfirmed, tone: 'neutral' } });
    expect(unknown.pill).toEqual({ label: c.pill.notConfirmed, tone: 'neutral' });
    // A first publish that ended so is truly not on the site.
    expect(of(row({ status: 'failed', ...before }), { published: false, everPublished: false }).site.value).toBe(c.notOnSite);
  });
  it('a republish committed while the history has not caught up gives the new time', () => {
    const x = of(row({ requested_at: TODAY, sites_live_ok: 0 }), { publishedAt: YESTERDAY });
    expect(x.site.value).toBe(`Útgáfan frá 28. des. kl. 09:14`);
  });
});

describe('publishControls: the strip on a phone', () => {
  it('steps aside only where the foot says the same failure', () => {
    expect(of(exhausted).noted).toBe(true);
    expect(of(omitted).noted).toBe(true);
    // Changes typed since: the foot says „Birting sendir nýju útgáfuna á vefinn.“, the strip the failure.
    expect(of(exhausted, { changed: true }).noted).toBe(false);
    // A publish or a send again that failed before its commit: the strip names it.
    expect(of(row({ status: 'failed', release_number: null, release_status: null }), { changed: true }).noted).toBe(false);
    expect(of(row({ action: 'redeliver', status: 'failed', release_number: null, release_status: null })).noted).toBe(false);
  });
});
