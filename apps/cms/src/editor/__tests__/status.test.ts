import { describe, expect, it } from 'vitest';
import { DRAFT_OUTDATED } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';
import { displayState, IN_PROGRESS, isFinal, type PublicationStatusRow, type RequestStatus } from '../publish/status';

const base: PublicationStatusRow = {
  latest_request_id: '00000000-0000-4000-8000-0000000000d1',
  latest_action: 'publish',
  request_id: '00000000-0000-4000-8000-0000000000e1',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: '00000000-0000-4000-8000-0000000000c1',
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-11-02T12:00:00Z',
  release_number: 4,
  release_status: 'delivered',
  omitted: false,
  missing_assets: null,
  site_count: 2,
  sites_notified: 2,
  sites_live_ok: 2,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
};
const row = (patch: Partial<PublicationStatusRow>): PublicationStatusRow => ({ ...base, ...patch });
const unpublish = (patch: Partial<PublicationStatusRow> = {}) => row({ action: 'unpublish', ...patch });

// Every value the view can give a delivered release's counts over two active sites: 0..2 notified,
// live ok and not confirmed (not more than the sites), with the retries exhausted or not (M3-02),
// a live check retried or not (M3-03), and the entry recorded with nothing to check or not (A7).
function* deliveredCombinations(): Generator<PublicationStatusRow> {
  for (const action of ['publish', 'unpublish'] as const)
    for (const omitted of [false, true])
      for (let notified = 0; notified <= 2; notified++)
        for (let live = 0; live <= notified; live++)
          for (let notConfirmed = 0; live + notConfirmed <= notified; notConfirmed++)
            for (const exhausted of [false, true])
              for (const retrying of [false, true])
                for (const nothing_checked of [false, true])
                  yield row({
                    action,
                    omitted,
                    sites_notified: notified,
                    sites_live_ok: live,
                    sites_not_confirmed: notConfirmed,
                    retries_exhausted: exhausted,
                    live_retrying: retrying && notConfirmed > 0 && !exhausted,
                    nothing_checked,
                  });
}

describe('displayState: requested, committed and delivered (§7.4)', () => {
  it.each<RequestStatus>(['pending', 'validating'])('%s is "Í birtingu…", not final', (status) => {
    for (const action of ['publish', 'unpublish'] as const) {
      const state = displayState(row({ status, action, release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 }));
      expect(state).toEqual({ label: 'Í birtingu…', tone: 'pending' });
      expect(isFinal(state)).toBe(false);
    }
  });

  it('committed without a release yet, or with a release still building or failed before delivery, is "Í birtingu…"', () => {
    for (const release_status of [null, 'building', 'failed'] as const) {
      for (const action of ['publish', 'unpublish'] as const) {
        // Counts from an earlier release cannot show through: the release is not delivered.
        const state = displayState(row({ action, release_status, release_number: release_status ? 5 : null }));
        expect(state).toEqual({ label: 'Í birtingu…', tone: 'pending' });
      }
    }
  });

  it('delivered with a site not yet notified (retrying, retries left) is "Í birtingu…"', () => {
    expect(displayState(row({ sites_notified: 1, sites_live_ok: 1, retries_exhausted: false }))).toEqual({
      label: 'Í birtingu…',
      tone: 'pending',
    });
    expect(displayState(row({ sites_notified: 0, sites_live_ok: 0 })).label).toBe('Í birtingu…');
  });

  it('revalidated: every active site notified, a live check still running, is "Bíður eftir vefnum"', () => {
    const state = displayState(row({ sites_notified: 2, sites_live_ok: 1, sites_not_confirmed: 0 }));
    expect(state).toEqual({ label: 'Bíður eftir vefnum', tone: 'pending' });
    expect(isFinal(state)).toBe(false);
    // One site not confirmed while the other is still checking: not final yet.
    expect(displayState(row({ sites_notified: 2, sites_live_ok: 0, sites_not_confirmed: 1 })).label).toBe('Bíður eftir vefnum');
  });
});

// Decision 107, point 4: what is published goes out again, and is proven the same way.
describe('displayState: a send again', () => {
  it('reads as a publish of the same entry in every state, with the published content on its way, proven or not', () => {
    const states: Array<Partial<PublicationStatusRow>> = [
      ...(['pending', 'validating', 'rejected', 'failed'] as const).map((status) => ({ status })),
      { release_status: null, release_number: null },
      ...[...deliveredCombinations()].filter((r) => r.action === 'publish'),
      { sites_live_ok: 0, sites_not_confirmed: 2, sites_check_pending: 2 },
      { sites_live_ok: 0, sites_not_confirmed: 2, sites_check_unconfirmed: 2 },
      { site_count: 0 },
    ];
    for (const state of states) expect(displayState(row({ ...state, action: 'redeliver', latest_action: 'redeliver' })), JSON.stringify(state)).toEqual(displayState(row({ ...state, action: 'publish' })));
  });
});

describe('displayState: live (decision 35)', () => {
  it('"Birt á vef" when every active site\'s live_status is ok', () => {
    const state = displayState(row({}));
    expect(state).toEqual({ label: 'Birt á vef', tone: 'ok' });
    expect(isFinal(state)).toBe(true);
    expect(displayState(row({ site_count: 1, sites_notified: 1, sites_live_ok: 1 })).label).toBe('Birt á vef');
  });

  it('"Birt á vef" appears for no other combination', () => {
    let live = 0;
    for (const r of deliveredCombinations()) {
      const state = displayState(r);
      const everySiteOk = r.sites_live_ok === r.site_count;
      if (state.label === 'Birt á vef') {
        live++;
        expect(r).toMatchObject({ action: 'publish', status: 'committed', release_status: 'delivered', omitted: false, nothing_checked: false });
        expect(everySiteOk).toBe(true);
      }
      if (r.action === 'publish' && !r.omitted && !r.nothing_checked && everySiteOk) expect(state.label).toBe('Birt á vef');
    }
    expect(live).toBeGreaterThan(0);
    for (const status of ['pending', 'validating', 'failed_validation', 'superseded', 'rejected', 'failed'] as const) {
      expect(displayState(row({ status })).label).not.toBe('Birt á vef');
    }
    for (const release_status of [null, 'building', 'failed'] as const) {
      expect(displayState(row({ release_status })).label).not.toBe('Birt á vef');
    }
  });

  // The exact state ("Enginn vefur tengdur", a warning) is pinned below.
  it('never "Birt á vef" for a tenant without an active site (no proof exists)', () => {
    expect(displayState(row({ site_count: 0, sites_notified: 0, sites_live_ok: 0 })).label).not.toBe('Birt á vef');
  });

  it('every combination maps to one of the §7.4 labels', () => {
    const labels = new Set<string>([
      t.publish.inProgress,
      t.publish.revalidated,
      t.publish.live,
      t.publish.removed,
      t.publish.liveNothingChecked,
      t.publish.removedNothingChecked,
      t.publish.deliveryFailed,
      t.publish.notConfirmed,
      t.publish.notConfirmedRetrying,
    ]);
    for (const r of deliveredCombinations()) expect(labels).toContain(displayState(r).label);
  });
});

// A7, §7.4: an entry with no page check was delivered, and the site accepted the notification, but
// nothing on the site was looked at: never the confirmed tick, never "Tekið af vef".
describe('displayState: nothing to check (A7)', () => {
  it('a publish is "published, not confirmed", a final warning with its reason in words', () => {
    const state = displayState(row({ nothing_checked: true }));
    expect(state).toEqual({ label: t.publish.liveNothingChecked, tone: 'warning', detail: t.publish.liveNothingCheckedDetail });
    expect(state.label).not.toContain('✓');
    expect(isFinal(state)).toBe(true);
  });

  it('an unpublish is "withdrawn, not confirmed", a final warning, never "Tekið af vef"', () => {
    const state = displayState(unpublish({ nothing_checked: true }));
    expect(state).toEqual({ label: t.publish.removedNothingChecked, tone: 'warning', detail: t.publish.removedNothingCheckedDetail });
    expect(isFinal(state)).toBe(true);
  });

  it('applies only once every active site accepted the release: before that, and on any failure, the state is as without it', () => {
    for (const r of deliveredCombinations()) {
      if (!r.nothing_checked) continue;
      const state = displayState(r);
      const without = displayState({ ...r, nothing_checked: false });
      if (without.label === t.publish.live || without.label === t.publish.removed) {
        expect(state.label).toBe(r.action === 'publish' ? t.publish.liveNothingChecked : t.publish.removedNothingChecked);
      } else {
        expect(state).toEqual(without);
      }
    }
  });

  it('a row that does not say (the column not read) fails closed: never the confirmed tick', () => {
    const { nothing_checked: _, ...unread } = base;
    expect(displayState(unread as PublicationStatusRow).label).toBe(t.publish.liveNothingChecked);
  });
});

describe('displayState: failures', () => {
  it('omitted from the release is "Birting á vef mistókst", final, whatever the sites say', () => {
    for (const r of deliveredCombinations()) {
      if (r.action !== 'publish' || !r.omitted) continue;
      const state = displayState(r);
      expect(state).toMatchObject({ label: 'Birting á vef mistókst', tone: 'error' });
      expect(isFinal(state)).toBe(true);
    }
  });

  it('retries exhausted (24 hours of failed notifications, M3-02) is "Birting á vef mistókst", final', () => {
    for (const action of ['publish', 'unpublish'] as const) {
      const state = displayState(row({ action, sites_notified: 1, sites_live_ok: 1, retries_exhausted: true }));
      expect(state).toMatchObject({ label: 'Birting á vef mistókst', tone: 'error' });
      expect(isFinal(state)).toBe(true);
      expect(displayState(row({ action, sites_notified: 0, sites_live_ok: 0, retries_exhausted: true })).label).toBe('Birting á vef mistókst');
    }
  });

  it('build retries exhausted (24 hours of failed builds, M3-02) is "Birting á vef mistókst" before any release is delivered', () => {
    for (const release_status of [null, 'failed'] as const) {
      for (const action of ['publish', 'unpublish'] as const) {
        const state = displayState(row({ action, release_status, release_number: null, sites_notified: 0, sites_live_ok: 0, retries_exhausted: true }));
        expect(state).toMatchObject({ label: 'Birting á vef mistókst', tone: 'error' });
        expect(isFinal(state)).toBe(true);
      }
    }
  });

  it('every active site live ok wins over a stale exhausted flag (success is proven)', () => {
    expect(displayState(row({ retries_exhausted: true })).label).toBe('Birt á vef');
  });

  it('live not confirmed and retried (M3-03): "Ekki enn staðfest á vef, reynt aftur…", pending (it changes on its own)', () => {
    for (const action of ['publish', 'unpublish'] as const) {
      const state = displayState(row({ action, sites_live_ok: 1, sites_not_confirmed: 1, live_retrying: true }));
      expect(state).toMatchObject({ label: t.publish.notConfirmedRetrying, tone: 'pending' });
      expect(state.label).toBe('Ekki enn staðfest á vef, reynt aftur…');
      expect(isFinal(state)).toBe(false);
    }
  });

  it('a retried publish says the entry has not been seen yet', () => {
    const state = displayState(row({ sites_live_ok: 1, sites_not_confirmed: 1, live_retrying: true }));
    expect(state.detail).toBe(t.publish.notConfirmedRetryingDetail);
  });

  it('a retried unpublish says the entry has not left the site yet (approved text)', () => {
    const state = displayState(unpublish({ sites_live_ok: 1, sites_not_confirmed: 1, live_retrying: true }));
    expect(state).toEqual({ label: t.publish.notConfirmedRetrying, tone: 'pending', detail: t.publish.notConfirmedRetryingUnpublishDetail });
    expect(state.detail).toBe('Beiðnin var send á vefinn en færslan hefur ekki enn horfið þaðan. Kerfið reynir aftur sjálfkrafa.');
  });

  it('live not confirmed with its retries exhausted (M3-03: 24 hours) is "Birting á vef mistókst", final', () => {
    const state = displayState(row({ sites_live_ok: 1, sites_not_confirmed: 1, retries_exhausted: true }));
    expect(state).toMatchObject({ label: 'Birting á vef mistókst', tone: 'error' });
    expect(isFinal(state)).toBe(true);
  });

  it('live not confirmed, no retry (a newer release superseded it): "Ekki staðfest á vef", final', () => {
    for (const action of ['publish', 'unpublish'] as const) {
      const state = displayState(row({ action, sites_live_ok: 1, sites_not_confirmed: 1 }));
      expect(state).toMatchObject({ label: 'Ekki staðfest á vef', tone: 'error' });
      expect(isFinal(state)).toBe(true);
      expect(displayState(row({ action, sites_live_ok: 0, sites_not_confirmed: 2 })).label).toBe('Ekki staðfest á vef');
    }
  });

  it('live not confirmed: the detail says the entry did not show for a publish, and that it is not proven gone for an unpublish', () => {
    expect(displayState(row({ action: 'publish', sites_live_ok: 1, sites_not_confirmed: 1 })).detail).toBe(
      'Færslan var send á vefinn en ekki tókst að staðfesta að hún birtist þar.',
    );
    const unpublish = displayState(row({ action: 'unpublish', sites_live_ok: 1, sites_not_confirmed: 1 }));
    expect(unpublish.detail).toBe('Beiðnin var send á vefinn en ekki tókst að staðfesta að færslan sé horfin þaðan.');
    expect(unpublish.detail).not.toContain('birtist');
  });

  // M5-01: the view skips a superseded repeat, so the publish it cancelled can be the shown request.
  it('a publish cancelled by a newer unpublish: says so, never "publish again"', () => {
    const state = displayState(row({ status: 'superseded', latest_request_id: 'u', latest_action: 'unpublish', release_status: null }));
    expect(state).toEqual({ label: t.publish.cancelled, tone: 'neutral' });
    expect(isFinal(state)).toBe(true);
  });

  it('superseded: "Færslunni var breytt eftir að þú ýttir á Birta. Birtu aftur."', () => {
    const state = displayState(row({ status: 'superseded', error: { code: 'superseded' }, release_status: null }));
    expect(state).toMatchObject({ label: 'Færslunni var breytt eftir að þú ýttir á Birta. Birtu aftur.', tone: 'error' });
    expect(isFinal(state)).toBe(true);
  });

  it('rejected: "Ekki heimilt að birta"; failed: "Birting mistókst. Reyndu aftur síðar."', () => {
    expect(displayState(row({ action: 'publish', status: 'rejected', error: { code: 'forbidden' } }))).toMatchObject({ label: 'Ekki heimilt að birta', tone: 'error' });
    expect(displayState(row({ action: 'publish', status: 'failed', error: { code: 'unexpected', attempts: 5 } }))).toMatchObject({ label: 'Birting mistókst. Reyndu aftur síðar.', tone: 'error' });
  });

  // Decision 113.1: a withdrawal the clock asked for ends where nobody looks, so its words say which it was.
  it('a withdrawal rejected or failed says that it was the withdrawal', () => {
    expect(displayState(row({ action: 'unpublish', status: 'rejected', error: { code: 'forbidden' } }))).toMatchObject({ label: t.publish.rejectedUnpublish, tone: 'error' });
    expect(displayState(row({ action: 'unpublish', status: 'failed', error: { code: 'unexpected', attempts: 5 } }))).toMatchObject({ label: t.publish.failedUnpublish, tone: 'error' });
  });

  it('a status the display does not know is an error, never a success', () => {
    const state = displayState(row({ status: 'something_else' as RequestStatus }));
    expect(state.tone).toBe('error');
    expect(isFinal(state)).toBe(true);
    // The same final state as a request that failed (Task 25 quality r1: one branch for both).
    expect(state).toEqual(displayState(row({ status: 'failed' })));
  });
});

// An entry published before its site was connected: the site's state is the entry's own check
// there (20261116120000_site_entry_checks.sql). Pending and its final "not checked" state are never
// a failure and never the tick; a genuine failure on any site keeps today's error.
describe('displayState: published before the site was connected', () => {
  const before = (patch: Partial<PublicationStatusRow> = {}) =>
    row({ site_count: 1, sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 1, sites_check_pending: 1, ...patch });

  it('a check still to run is "Bíður athugunar á vefnum", pending, with the approved text', () => {
    const state = displayState(before());
    expect(state).toEqual({ label: t.publish.checkPending, tone: 'pending', detail: t.publish.checkPendingDetail, reconciling: true });
    expect(state.label).toBe('Bíður athugunar á vefnum');
    expect(state.detail).toBe('Færslan var birt áður en vefurinn var tengdur. Kerfið athugar hana þar sjálfkrafa.');
    expect(isFinal(state)).toBe(false);
  });

  it('checks that ran out are "Birt, ekki athugað á vef", a final warning with the approved text', () => {
    const state = displayState(before({ sites_check_pending: 0, sites_check_unconfirmed: 1 }));
    expect(state).toEqual({ label: t.publish.checkFinal, tone: 'warning', detail: t.publish.checkFinalDetail });
    expect(state.label).toBe('Birt, ekki athugað á vef');
    expect(state.detail).toBe('Færslan var birt áður en vefurinn var tengdur og hefur ekki verið athuguð þar.');
    expect(isFinal(state)).toBe(true);
  });

  it('stays pending while any site still checks, also beside one confirmed or one that ran out', () => {
    expect(displayState(before({ site_count: 2, sites_notified: 1, sites_live_ok: 1 })).label).toBe(t.publish.checkPending);
    expect(displayState(before({ site_count: 2, sites_not_confirmed: 2, sites_check_unconfirmed: 1 })).label).toBe(t.publish.checkPending);
    expect(displayState(before({ site_count: 2, sites_live_ok: 1, sites_check_pending: 0, sites_check_unconfirmed: 1 })).label).toBe(t.publish.checkFinal);
  });

  it('a confirmed check is the confirmed state, nothing else', () => {
    expect(displayState(row({ site_count: 1, sites_notified: 1, sites_live_ok: 1 }))).toEqual({ label: t.publish.live, tone: 'ok' });
  });

  it('a genuine failure on another site keeps today\'s state: "Ekki staðfest á vef", or its retry', () => {
    const two = { site_count: 2, sites_not_confirmed: 2 };
    expect(displayState(before(two))).toMatchObject({ label: t.publish.notConfirmed, tone: 'error' });
    expect(displayState(before({ ...two, live_retrying: true }))).toMatchObject({ label: t.publish.notConfirmedRetrying, tone: 'pending' });
    expect(displayState(before({ ...two, live_retrying: true })).reconciling).toBeUndefined();
    expect(displayState(before({ ...two, sites_check_pending: 0, sites_check_unconfirmed: 1 }))).toMatchObject({ label: t.publish.notConfirmed, tone: 'error' });
  });

  it('a failure the release recorded wins: omitted, or retries exhausted', () => {
    expect(displayState(before({ omitted: true })).label).toBe(t.publish.deliveryFailed);
    expect(displayState(before({ retries_exhausted: true })).label).toBe(t.publish.deliveryFailed);
  });

  it('never applies to an unpublish (the view never counts one), nor while a site is still being notified', () => {
    expect(displayState(before({ action: 'unpublish' })).label).toBe(t.publish.notConfirmed);
    expect(displayState(before({ site_count: 2 })).label).toBe(t.publish.inProgress);
  });

  it('a row that does not carry the counts (an older view) is today\'s "Ekki staðfest á vef", never the tick', () => {
    const { sites_check_pending: _p, sites_check_unconfirmed: _u, ...unread } = before();
    expect(displayState(unread as PublicationStatusRow).label).toBe(t.publish.notConfirmed);
  });
});

describe('displayState: failed_validation, "Ekki hægt að birta: …"', () => {
  const failed = (error: unknown, patch: Partial<PublicationStatusRow> = {}) =>
    displayState(row({ status: 'failed_validation', error, release_status: null, ...patch }), { fieldLabels: { title: 'Titill', startDate: 'Upphaf', image: 'Mynd' } });

  it('names the fields of invalid_data and projection_failed, once each, by their labels', () => {
    const state = failed({
      code: 'invalid_data',
      issues: [
        { code: 'too_small', path: ['title'], message: 'x' },
        { code: 'invalid_type', path: ['startDate'], message: 'y' },
        { code: 'too_small', path: ['title'], message: 'z' },
      ],
    });
    expect(state).toMatchObject({ label: 'Ekki hægt að birta: Titill, Upphaf', tone: 'error' });
    expect(isFinal(state)).toBe(true);
    expect(failed({ code: 'projection_failed', issues: [{ code: 'custom', path: ['image', 'alt'], message: 'x' }] }).label).toBe('Ekki hægt að birta: Mynd');
  });

  it('a field without a label is named by its key; a malformed issue list is generic', () => {
    expect(failed({ code: 'invalid_data', issues: [{ path: ['location'] }] }).label).toBe('Ekki hægt að birta: location');
    expect(failed({ code: 'invalid_data', issues: 'nope' }).label).toBe(`Ekki hægt að birta: ${t.publish.invalidGeneric}`);
    expect(failed({ code: 'invalid_data', issues: [{ path: [] }, { path: [7] }, null] }).label).toBe(`Ekki hægt að birta: ${t.publish.invalidGeneric}`);
  });

  it('names the fields of invalid references from their jsonpath', () => {
    const state = failed({
      code: 'invalid_reference',
      refs: [
        { path: '$."image"', kind: 'asset', id: 'a', reason: 'archived' },
        { path: '$."body"."content"[0]."attrs"', kind: 'entry', id: 'b', reason: 'unpublished' },
      ],
    });
    expect(state.label).toBe('Ekki hægt að birta: Mynd, body');
  });

  // A10: a refusal for a reference says which one, in words: the field (and the list item), the
  // entry by its title when the panel could read it, and why.
  it('names each refused reference in words: field, item, entry title and reason', () => {
    const A = '00000000-0000-4000-8000-00000000aaa1';
    const B = '00000000-0000-4000-8000-00000000bbb1';
    const C = '00000000-0000-4000-8000-00000000ccc1';
    const error = {
      code: 'invalid_reference',
      refs: [
        { path: '$."related"[2]', kind: 'entry', id: A, reason: 'unpublished' },
        { path: '$."body"."content"[0]."content"[0]."marks"[0]."attrs"."entry"', kind: 'entry', id: B, reason: 'archived' },
        { path: '$."related"[0]', kind: 'entry', id: C, reason: 'not_found' },
        { path: '$."image"', kind: 'asset', id: 'x', reason: 'archived' },
      ],
    };
    const state = displayState(row({ status: 'failed_validation', error, release_status: null }), {
      fieldLabels: { related: 'Tengd verk', body: 'Meginmál', image: 'Mynd' },
      entryTitles: { [A]: 'Vorhátíð', [B]: null },
    });
    expect(state.label).toBe('Ekki hægt að birta: Tengd verk, Meginmál, Mynd');
    const p = t.publish.reference;
    expect(state.lines).toEqual([
      `Tengd verk 3: „Vorhátíð“ ${p.unpublished}`,
      `Meginmál: „${t.entries.untitled}“ ${p.archived}`,
      `Tengd verk 1: ${p.unknownEntry} ${p.notFound}`,
      `Mynd: ${p.image} ${p.notFound}`,
    ]);
    expect(state.detail).toBe(p.detail);
  });

  it('an unpublished reference whose title is not known yet is still named by field and reason', () => {
    const state = displayState(
      row({ status: 'failed_validation', release_status: null, error: { code: 'invalid_reference', refs: [{ path: '$."related"[0]', kind: 'entry', id: 'q', reason: 'unpublished' }] } }),
      { fieldLabels: { related: 'Tengd verk' } },
    );
    expect(state.lines).toEqual([`Tengd verk 1: ${t.publish.reference.unknownEntry} ${t.publish.reference.unpublished}`]);
  });

  it('slug_required names the slug field', () => {
    expect(failed({ code: 'slug_required' }).label).toBe(`Ekki hægt að birta: ${t.editor.slug.label}`);
  });

  it('asset_missing names the missing images by filename (decision 36.4)', () => {
    const state = failed({ code: 'asset_missing', assetIds: ['x', 'y'] }, { missing_assets: ['rugbraud.jpg', 'kaka.png'] });
    expect(state).toEqual({ label: 'Ekki hægt að birta: rugbraud.jpg, kaka.png', tone: 'error', detail: t.publish.missingImageDetail });
    // An image the editor cannot see any more is still reported, without a name.
    expect(failed({ code: 'asset_missing', assetIds: ['x'] }, { missing_assets: null }).label).toBe(`Ekki hægt að birta: ${t.publish.missingImage}`);
  });

  it(`${DRAFT_OUTDATED} (M2-05) says in plain words that the draft is outdated and how to fix it (M2-14)`, () => {
    const state = failed({ code: DRAFT_OUTDATED, draftSchemaVersion: 1, currentSchemaVersion: 2 });
    expect(state).toEqual({ label: `Ekki hægt að birta: ${t.publish.outdated}`, tone: 'error', detail: t.publish.outdatedDetail });
    expect(isFinal(state)).toBe(true);
    // The versions are the worker's, not the editor's words: they are not shown.
    expect(JSON.stringify(state)).not.toMatch(/[12]/);
  });

  it('other codes (schema, type) are generic', () => {
    for (const error of [{ code: 'upcast_failed' }, { code: 'draft_schema_ahead' }, { code: 'unknown_type' }, null, 'x']) {
      expect(failed(error).label).toBe(`Ekki hægt að birta: ${t.publish.invalidGeneric}`);
    }
  });

  it('labels without options use the field keys', () => {
    const state = displayState(row({ status: 'failed_validation', error: { code: 'invalid_data', issues: [{ path: ['title'] }] } }));
    expect(state.label).toBe('Ekki hægt að birta: title');
  });
});

describe('displayState: no active site (decision 39.3)', () => {
  it('a delivered release in a tenant without an active site is "Enginn vefur tengdur", a final warning, never a success', () => {
    for (const action of ['publish', 'unpublish'] as const) {
      const state = displayState(row({ action, site_count: 0, sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 0 }));
      expect(state).toEqual({ label: 'Enginn vefur tengdur', tone: 'warning' });
      expect(isFinal(state)).toBe(true);
    }
  });

  it('before delivery it is still "Í birtingu…", and an omitted publish is still "Birting á vef mistókst"', () => {
    for (const release_status of [null, 'building', 'failed'] as const) {
      expect(displayState(row({ site_count: 0, sites_notified: 0, sites_live_ok: 0, release_status })).label).toBe('Í birtingu…');
    }
    expect(displayState(row({ status: 'pending', site_count: 0, sites_notified: 0, sites_live_ok: 0 })).label).toBe('Í birtingu…');
    expect(displayState(row({ omitted: true, site_count: 0, sites_notified: 0, sites_live_ok: 0 })).label).toBe('Birting á vef mistókst');
  });

  it('a tenant with an active site never shows it', () => {
    for (const r of deliveredCombinations()) expect(displayState(r).label).not.toBe('Enginn vefur tengdur');
  });
});

describe('displayState: unpublish', () => {
  it('confirmed on every active site is "Tekið af vef", final and neutral, and its detail never claims removal from caches', () => {
    const state = displayState(unpublish());
    expect(state).toMatchObject({ label: 'Tekið af vef', tone: 'neutral' });
    expect(isFinal(state)).toBe(true);
    expect(state.detail).toBe(t.publish.removedDetail);
    // The detail says copies may remain; it never says they were removed.
    expect(state.detail).not.toMatch(/fjarlægð|eytt|horfin/i);
    expect(state.detail).toMatch(/skyndiminni/);
  });

  it('an unpublish is never "Birt á vef", and is "Tekið af vef" only when every active site confirmed', () => {
    for (const r of deliveredCombinations()) {
      if (r.action !== 'unpublish') continue;
      const label = displayState(r).label;
      expect(label).not.toBe('Birt á vef');
      if (label === 'Tekið af vef') expect(r.sites_live_ok).toBe(r.site_count);
    }
  });

  it('an omitted flag never affects an unpublish (withdrawal: nothing to omit)', () => {
    expect(displayState(unpublish({ omitted: true })).label).toBe('Tekið af vef');
  });
});

// Stage 2b (20261227100000_status_by_content_proofs.sql): with status_by_content on, a later release
// that changed the entry's content (a caption, a referenced entry) must be proven on the site before
// the tick stands. Null with the switch off, and in every row it does not speak of.
describe('displayState: the content a later release gave the entry (stage 2b)', () => {
  it('not yet proven is "Bíður eftir vefnum", pending on the sweep (the panel keeps reading, neither button waits)', () => {
    const state = displayState(row({ content_proof: 'pending' }));
    expect(state).toEqual({ label: t.publish.revalidated, tone: 'pending', reconciling: true });
    expect(state.label).toBe('Bíður eftir vefnum');
    expect(isFinal(state)).toBe(false);
  });

  it('a proof that ran out is "Ekki staðfest á vef", a final error, with the existing words', () => {
    const state = displayState(row({ content_proof: 'unconfirmed' }));
    expect(state).toEqual({ label: t.publish.notConfirmed, tone: 'error', detail: t.publish.notConfirmedDetail });
    expect(isFinal(state)).toBe(true);
  });

  it('null, or a row without the column (an older view, the switch off), reads as today', () => {
    const { content_proof: _c, ...unread } = row({});
    expect(displayState(row({ content_proof: null }))).toEqual({ label: t.publish.live, tone: 'ok' });
    expect(displayState(unread as PublicationStatusRow)).toEqual({ label: t.publish.live, tone: 'ok' });
  });

  it('only ever turns the tick into pending or unconfirmed: every other state is as it was', () => {
    let turned = 0;
    for (const r of deliveredCombinations()) {
      const before = displayState(r);
      for (const content_proof of ['pending', 'unconfirmed'] as const) {
        const after = displayState({ ...r, content_proof });
        expect(after.label).not.toBe(t.publish.live);
        if (before.label === t.publish.live) {
          turned++;
          expect(after.label).toBe(content_proof === 'pending' ? t.publish.revalidated : t.publish.notConfirmed);
        } else {
          expect(after, JSON.stringify(r)).toEqual(before);
        }
      }
    }
    expect(turned).toBeGreaterThan(0);
    for (const status of ['pending', 'validating', 'failed_validation', 'superseded', 'rejected', 'failed'] as const) {
      expect(displayState(row({ status, content_proof: 'pending' }))).toEqual(displayState(row({ status })));
    }
    expect(displayState(row({ site_count: 0, content_proof: 'pending' }))).toEqual(displayState(row({ site_count: 0 })));
  });

  // 138_status_by_content_proofs, section 6: the view gives an entry left out of the request's release,
  // or by the latest, `omitted`, whatever content_proof says beside it.
  it('an entry left out reads „Birting á vef mistókst“ first, whatever content_proof says', () => {
    const failed = { label: t.publish.deliveryFailed, tone: 'error', detail: t.publish.deliveryFailedDetail };
    for (const content_proof of ['pending', 'unconfirmed', null] as const) {
      expect(displayState(row({ omitted: true, content_proof }))).toEqual(failed);
      expect(displayState(row({ action: 'redeliver', latest_action: 'redeliver', omitted: true, content_proof }))).toEqual(failed);
    }
  });

  it('a send again reads it as a publish does', () => {
    for (const content_proof of ['pending', 'unconfirmed', null] as const) {
      expect(displayState(row({ action: 'redeliver', latest_action: 'redeliver', content_proof }))).toEqual(displayState(row({ content_proof })));
    }
  });
});

describe('tones', () => {
  it('only "Birt á vef" is ok, only "Tekið af vef" is neutral, and only "Enginn vefur tengdur" and the nothing-checked states are warnings', () => {
    const rows = [...deliveredCombinations()].flatMap((r) => [r, { ...r, site_count: 0, sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 0 }]);
    const warnings = new Set<string>([t.publish.noSite, t.publish.liveNothingChecked, t.publish.removedNothingChecked]);
    for (const r of rows) {
      const { label, tone } = displayState(r);
      expect(tone === 'ok', label).toBe(label === t.publish.live);
      expect(tone === 'neutral', label).toBe(label === t.publish.removed);
      expect(tone === 'warning', label).toBe(warnings.has(label));
    }
  });
});

describe('IN_PROGRESS', () => {
  it('is the one "Í birtingu…" state: pending and not final, the same object displayState returns', () => {
    expect(IN_PROGRESS).toEqual({ label: t.publish.inProgress, tone: 'pending' });
    expect(isFinal(IN_PROGRESS)).toBe(false);
    expect(displayState(row({ status: 'pending', release_status: null }))).toBe(IN_PROGRESS);
  });
});

describe('isFinal', () => {
  it('is true for ok, neutral, warning and error, false for pending', () => {
    expect(isFinal({ label: 'x', tone: 'ok' })).toBe(true);
    expect(isFinal({ label: 'x', tone: 'neutral' })).toBe(true);
    expect(isFinal({ label: 'x', tone: 'warning' })).toBe(true);
    expect(isFinal({ label: 'x', tone: 'error' })).toBe(true);
    expect(isFinal({ label: 'x', tone: 'pending' })).toBe(false);
  });
});
