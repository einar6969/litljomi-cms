// The publish mails (SV-04; decision 113.3; architecture §7.4): what each state of a publish means for
// them, and what they say. Which publishes are asked about at all (the hour, the three hours, the first
// mail sent or not, a newer request) is the database's, in supabase/tests/database/142_editor_mail; the
// whole path against the local stack is publish-mail.integration.test.ts.
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { displayState } = await import('@/editor/publish/status');
const { t } = await import('@/i18n/is');
const { mailIsDue, publishMail, publishMailState } = await import('../publish-mail');
type Row = import('@/editor/publish/status').PublicationStatusRow;
type MailState = import('../publish-mail').PublishMailState;

const REQUEST = '00000000-0000-4000-8000-0000000000e1';
const base: Row = {
  latest_request_id: REQUEST,
  latest_action: 'publish',
  request_id: REQUEST,
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: '00000000-0000-4000-8000-0000000000c1',
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-12-29T12:00:00Z',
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
  content_proof: null,
};
const row = (patch: Partial<Row> = {}): Row => ({ ...base, ...patch });
const p = t.publish;

// Every state a committed publish can be shown in (editor/publish/status.ts), by the page's own label.
const STATES: [name: string, row: Row, label: string, state: MailState][] = [
  ['in no release yet', row({ release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 }), p.inProgress, 'trying'],
  ['its release still building', row({ release_status: 'building', sites_notified: 0, sites_live_ok: 0 }), p.inProgress, 'trying'],
  ['delivered, a site not notified yet', row({ sites_notified: 1, sites_live_ok: 1 }), p.inProgress, 'trying'],
  ['every site notified, a check still running', row({ sites_live_ok: 1 }), p.revalidated, 'trying'],
  ['not confirmed, checked again', row({ sites_live_ok: 1, sites_not_confirmed: 1, live_retrying: true }), p.notConfirmedRetrying, 'trying'],
  ['not confirmed, nothing tries again', row({ sites_live_ok: 1, sites_not_confirmed: 1 }), p.notConfirmed, 'gave_up'],
  ['the retries ran out', row({ sites_live_ok: 1, sites_not_confirmed: 1, retries_exhausted: true }), p.deliveryFailed, 'gave_up'],
  ['the builds were given up on', row({ release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0, retries_exhausted: true }), p.deliveryFailed, 'gave_up'],
  ['left out of its release', row({ omitted: true }), p.deliveryFailed, 'gave_up'],
  ['confirmed on every site', row(), p.live, 'confirmed'],
  ['no site', row({ site_count: 0, sites_notified: 0, sites_live_ok: 0 }), p.noSite, 'none'],
  ['nothing checked for the type', row({ nothing_checked: true }), p.liveNothingChecked, 'none'],
  ['published before the site, its check to come', row({ sites_live_ok: 1, sites_not_confirmed: 1, sites_check_pending: 1 }), p.checkPending, 'none'],
  ['published before the site, the check ran out', row({ sites_live_ok: 1, sites_not_confirmed: 1, sites_check_unconfirmed: 1 }), p.checkFinal, 'none'],
  ['confirmed, a later change of content not proven yet', row({ content_proof: 'pending' }), p.revalidated, 'none'],
  ['confirmed, a later change of content never proven', row({ content_proof: 'unconfirmed' }), p.notConfirmed, 'none'],
];

describe('what a publish says for its mails', () => {
  it.each(STATES)('%s', (_name, r, label, state) => {
    // The fixture is the state the page shows under that label: mail and page read one function.
    expect(displayState(r).label).toBe(label);
    expect(publishMailState(r)).toBe(state);
  });

  it('the labels it reads are each one state of the page, and no two are the same words', () => {
    const labels = [p.inProgress, p.revalidated, p.notConfirmedRetrying, p.notConfirmed, p.deliveryFailed, p.live, p.noSite, p.liveNothingChecked, p.checkPending, p.checkFinal];
    expect(new Set(labels).size).toBe(labels.length);
  });

  it.each(STATES)('%s: a newer request of the entry, and nothing is said', (_name, r) => {
    expect(publishMailState({ ...r, latest_request_id: '00000000-0000-4000-8000-0000000000e2' })).toBe('none');
  });

  it.each(['unpublish', 'redeliver'] as const)('nothing for a %s, whatever its state', (action) => {
    for (const [, r] of STATES) expect(publishMailState({ ...r, action, latest_action: action })).toBe('none');
  });

  it.each(['pending', 'validating', 'failed_validation', 'superseded', 'rejected', 'failed'] as const)('nothing for a request that is %s: the editor saw a refusal at once, and nothing else has committed', (status) => {
    for (const [, r] of STATES) expect(publishMailState({ ...r, status })).toBe('none');
  });

  it('nothing for a row it cannot read: an unknown state is no failure to mail about', () => {
    expect(publishMailState(row({ sites_live_ok: 2, nothing_checked: undefined as never }))).toBe('none');
  });
});

describe('which mail a state calls for', () => {
  // The first mail, before it was sent: only while the site has not confirmed the publish's own delivery.
  // The second, after the first was sent: only once the page reads „Birt á vef“.
  it.each<[MailState, boolean, boolean]>([
    ['trying', true, false],
    ['gave_up', true, false],
    ['confirmed', false, true],
    ['none', false, false],
  ])('%s: first %s, second %s', (state, first, second) => {
    expect(mailIsDue('publish_unconfirmed', state)).toBe(first);
    expect(mailIsDue('publish_resolved', state)).toBe(second);
  });

  it('no state calls for both, so one sweep never sends a publish both mails', () => {
    for (const [, r] of STATES) {
      const state = publishMailState(r);
      expect(mailIsDue('publish_unconfirmed', state) && mailIsDue('publish_resolved', state)).toBe(false);
    }
  });

  it('a publish that was given up on gets no second mail while it stays so', () => {
    for (const [, r, , state] of STATES) if (state === 'gave_up') expect(mailIsDue('publish_resolved', publishMailState(r))).toBe(false);
  });
});

describe('the mails', () => {
  const ORIGIN = new URL('https://cms.example.is');
  const ENTRY = { id: '00000000-0000-4000-8000-0000000000c1', type: 'frettir', title: 'Jólaopnun <b>& fleira</b>' };
  const claim = { tenantSlug: 'bakari', tenantName: 'Bakaríið', entry: ENTRY };
  const LINK = 'https://cms.example.is/t/bakari/frettir/00000000-0000-4000-8000-0000000000c1';
  const all = [publishMail('publish_unconfirmed', 'trying', claim, ORIGIN), publishMail('publish_unconfirmed', 'gave_up', claim, ORIGIN), publishMail('publish_resolved', 'confirmed', claim, ORIGIN)];

  it('not confirmed, still trying: the entry, the site, what the site has not done, what the system does, and the entry in the CMS', () => {
    const [mail] = all;
    expect(mail!.to).toBe('account');
    expect(mail!.subject).toBe('Vefurinn hefur ekki staðfest birtinguna');
    expect(mail!.text).toBe(
      'Þú baðst um að birta „Jólaopnun <b>& fleira</b>“ á vefnum Bakaríið, en vefurinn hefur ekki enn staðfest að færslan hafi birst þar.\n\n' +
        'Kerfið reynir áfram sjálfkrafa. Þú getur fylgst með stöðunni á færslunni í vefstjórninni.\n\n' +
        `${LINK}\n\n` +
        'Þú færð þennan póst vegna þess að þú baðst um birtinguna.\nLitljómi vefstjórn. Þessi póstur var sendur sjálfvirkt; ekki svara honum.\n',
    );
  });

  it('not confirmed, given up: says that nothing more is tried by itself', () => {
    expect(all[1]!.subject).toBe(all[0]!.subject);
    expect(all[1]!.text).toContain('Kerfið reynir ekki aftur sjálfkrafa. Opnaðu færsluna í vefstjórninni til að sjá stöðuna.');
    expect(all[1]!.text).not.toContain('reynir áfram');
  });

  it('confirmed: says what the site confirmed, and no more', () => {
    expect(all[2]!.subject).toBe('Vefurinn hefur staðfest birtinguna');
    expect(all[2]!.text).toBe(
      'Vefurinn Bakaríið hefur nú staðfest birtinguna á „Jólaopnun <b>& fleira</b>“. Þú þarft ekkert að gera.\n\n' +
        `${LINK}\n\n` +
        'Þú færð þennan póst vegna þess að þú baðst um birtinguna.\nLitljómi vefstjórn. Þessi póstur var sendur sjálfvirkt; ekki svara honum.\n',
    );
  });

  it.each(all.map((mail, i) => [i, mail] as const))('mail %i: the title is escaped in HTML, and its two links are the entry, untracked', (_i, mail) => {
    expect(mail.html).toContain('„Jólaopnun &#60;b&#62;&#38; fleira&#60;/b&#62;“');
    expect(mail.html).not.toContain('<b>');
    const links = [...mail.html!.matchAll(/<a ([^>]*)>/g)].map((m) => m[1]!);
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain('clicktracking="off"');
      expect(link).toContain(`href="${LINK}"`);
    }
  });

  it.each(all.map((mail, i) => [i, mail] as const))('mail %i: no address, no token, and nothing of browsers, caches or search engines', (_i, mail) => {
    for (const part of [mail.subject, mail.text, mail.html!]) {
      expect(part).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/);
      expect(part).not.toMatch(/token|skyndiminni|leitarv/i);
    }
    // The shell's own line under the button says where to paste the address; the mail's words say nothing of browsers.
    for (const part of [mail.subject, mail.text]) expect(part).not.toMatch(/vafra/i);
  });

  it('the subject never carries the title: an editor wrote it', () => {
    for (const mail of all) expect(mail.subject).not.toContain('Jólaopnun');
  });

  it('an entry without a title is named as the lists name it', () => {
    const mail = publishMail('publish_unconfirmed', 'trying', { ...claim, entry: { ...ENTRY, title: null } }, ORIGIN);
    expect(mail.text).toContain('Þú baðst um að birta „Án titils“ á vefnum Bakaríið');
  });

  it('is not written without the entry it is about', () => {
    expect(() => publishMail('publish_resolved', 'confirmed', { ...claim, entry: null }, ORIGIN)).toThrow();
  });
});
