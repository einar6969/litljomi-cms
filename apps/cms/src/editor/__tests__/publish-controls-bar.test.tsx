// @vitest-environment jsdom
// Stage 6, B.2: the publishing controls as the bar renders them, the column's two lines and the phone's
// foot (which one shows is the stylesheet's), and „Reyna aftur“ at the site line with its states. The
// „Birting“ panel's focus, Escape and return are a browser's (e2e/publish.spec.ts): jsdom has no modal
// dialogs.
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { publishControls, type ControlsInput } from '../publish/controls';
import { displayState, type PublicationStatusRow } from '../publish/status';
import type { Publication } from '../publish/use-publication';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn() }));

const { EditorBar } = await import('../form/EditorBar');
const { usePublication } = await import('../publish/use-publication');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const c = t.publish.controls;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const SITE = 'https://vefur.example/verk/torg';

const row = (patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({
  request_id: REQUEST,
  latest_request_id: REQUEST,
  latest_action: 'publish',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: ENTRY,
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-12-28T09:14:00Z',
  release_number: 3,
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
  ...patch,
});
const exhausted = row({ sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const publicationOf = (r: PublicationStatusRow | null, patch: Partial<Publication> = {}): Publication => {
  const state = r ? displayState(r) : null;
  return {
    state,
    request: state,
    label: state?.label ?? t.publish.none,
    track: undefined,
    check: undefined,
    answering: r,
    titles: {},
    loadFailed: false,
    notice: null,
    published: true,
    changed: false,
    inFlight: false,
    redelivering: false,
    publishedVersion: 3,
    publishNow: vi.fn(async () => {}),
    unpublishNow: vi.fn(async () => {}),
    redeliverNow: vi.fn(async () => {}),
    ...patch,
  };
};

async function renderBar(publication: Publication, input: Partial<ControlsInput> = {}, siteLink: string | null = SITE) {
  const controls = publishControls({
    request: publication.request,
    row: publication.answering,
    published: publication.published,
    everPublished: true,
    changed: publication.changed,
    publishedAt: '2026-12-27T14:37:00Z',
    sendAgain: true,
    inFlight: publication.inFlight,
    redelivering: publication.redelivering,
    refusedFields: 0,
    now: new Date('2026-12-28T12:00:00Z'),
    ...input,
  });
  await act(async () =>
    root.render(
      <EditorBar
        back={{ href: '/t/x/verk', label: 'Verk', name: 'Til baka' }}
        title="Torgið"
        heading={createRef()}
        publication={publication}
        save={<p role="status" className="save" />}
        saveWord={<span className="save" data-word={t.editor.saved} aria-hidden="true" />}
        blocked={false}
        preview={{ entryId: ENTRY, version: 4, unsaved: () => false }}
        history={() => null}
        siteUrl={SITE}
        siteLink={siteLink}
        unpublishQuestion={() => null}
        trashQuestion={null}
        notes={null}
        controls={controls}
      />,
    ),
  );
}

const q = (selector: string) => container.querySelector<HTMLElement>(selector);
const buttons = (name: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent === name);
const links = (name: string) => [...container.querySelectorAll('a')].filter((a) => a.textContent === name || a.getAttribute('aria-label') === name);

describe('the column: two lines and one action', () => {
  it('says what visitors see and its proof, and what is saved here', async () => {
    await renderBar(publicationOf(row(), { changed: true }));
    const site = q('[data-testid="pub-site"]')!;
    expect(site.textContent).toContain(c.site);
    expect(site.textContent).toContain(`Útgáfan frá ${t.overview.yesterday} kl. 14:37`);
    expect(site.querySelector('.pub-mark')?.textContent).toBe(c.confirmed);
    const draft = q('[data-testid="pub-draft"]')!;
    expect(draft.textContent).toContain(c.draft);
    expect(draft.textContent).toContain(t.publish.changed);
    expect(draft.querySelector('.pub-dot')).not.toBeNull();
    // The save word is shown there, the page's one status stays the save line.
    expect(draft.querySelector('[data-word]')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(buttons(t.publish.publish)).toHaveLength(1);
    expect(links(c.open)).toHaveLength(0);
  });

  it('with nothing to publish, „Opna á vef“ opens the entry on its site in a new tab, and „Birta“ is gone', async () => {
    await renderBar(publicationOf(row()));
    expect(buttons(t.publish.publish)).toHaveLength(0);
    const open = links(c.open).find((a) => a.textContent === c.open)!;
    expect(open.getAttribute('href')).toBe(SITE);
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
  });

  it('without a site to open, the preview stays', async () => {
    await renderBar(publicationOf(row()), {}, null);
    expect(links(c.open)).toHaveLength(0);
    expect(container.querySelector(`button[aria-label="${t.preview.openLabel}"]`)).not.toBeNull();
  });

  it('a publish that failed before its commit: the draft line says so, and the action is a green „Reyna aftur“ that publishes', async () => {
    const publication = publicationOf(row({ status: 'failed', release_number: null, release_status: null }), { changed: true });
    await renderBar(publication);
    expect(q('[data-testid="pub-draft"] .pub-mark')?.textContent).toBe(c.failed);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.nothingChanged);
    const again = buttons(c.retry);
    expect(again).toHaveLength(1);
    expect(again[0]!.className).toContain('btn-go');
    await act(async () => again[0]!.click());
    expect(publication.publishNow).toHaveBeenCalledTimes(1);
    expect(publication.redeliverNow).not.toHaveBeenCalled();
  });
});

describe('„Reyna aftur“ at the site line', () => {
  it('sends again when the system gave up on a delivery, from the column and from the phone’s foot alike', async () => {
    const publication = publicationOf(exhausted);
    await renderBar(publication);
    expect(q('[data-testid="pub-site"]')!.textContent).toContain(c.exhaustedDetail);
    const again = buttons(c.retry);
    // The column's (in the site line) and the phone's (in the foot); the stylesheet shows one.
    expect(again).toHaveLength(2);
    expect(again.every((b) => b.className.includes('btn-line'))).toBe(true);
    await act(async () => again[0]!.click());
    expect(publication.redeliverNow).toHaveBeenCalledTimes(1);
    expect(publication.publishNow).not.toHaveBeenCalled();
  });

  it('is disabled while any request of the entry is on its way, and busy while its own is sent', async () => {
    await renderBar(publicationOf(exhausted, { inFlight: true, redelivering: true }));
    const again = buttons(c.retry);
    expect(again.length).toBeGreaterThan(0);
    expect(again.every((b) => b.disabled && b.getAttribute('aria-busy') === 'true')).toBe(true);
  });

  it('is not there with the switch off, with unpublished changes, or for an entry left out for its content', async () => {
    await renderBar(publicationOf(exhausted), { sendAgain: false });
    expect(buttons(c.retry)).toHaveLength(0);
    await renderBar(publicationOf(exhausted, { changed: true }));
    expect(buttons(c.retry)).toHaveLength(0);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.publishResolves);
    expect(buttons(t.publish.publish)).toHaveLength(1);
    await renderBar(publicationOf(row({ omitted: true })));
    expect(buttons(c.retry)).toHaveLength(0);
  });
});

describe("the phone's foot", () => {
  it('one line about the site, which opens „Birting“, and the action under it', async () => {
    await renderBar(publicationOf(row(), { changed: true }));
    const summary = q('.bar-sum')!;
    expect(summary.tagName).toBe('BUTTON');
    expect(summary.getAttribute('aria-haspopup')).toBe('dialog');
    expect(summary.textContent).toContain(`${c.site}: ${t.overview.yesterday} kl. 14:37`);
    expect(summary.textContent).toContain(c.confirmed);
    expect(q('.bar-dock')!.hasAttribute('data-single')).toBe(false);
    expect(q('.bar-dock .bar-acts')!.textContent).toContain(t.publish.publish);
  });

  it('with nothing to do, one row: the line and „Opna á vef“ as a 44 px icon', async () => {
    await renderBar(publicationOf(row()));
    expect(q('.bar-dock')!.hasAttribute('data-single')).toBe(true);
    const icon = q('.bar-sum-row a.bar-open')!;
    expect(icon.getAttribute('aria-label')).toBe(c.open);
    expect(icon.getAttribute('href')).toBe(SITE);
    expect(icon.getAttribute('target')).toBe('_blank');
  });

  it('says what went wrong under the line, and the pill says the site first', async () => {
    await renderBar(publicationOf(exhausted, { changed: true }));
    expect(q('.bar-note')?.textContent).toBe(c.publishResolves);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.notConfirmed);
    expect(q('.bar-pill')?.getAttribute('aria-label')).toBe(`${t.publish.heading}: ${c.pill.notConfirmed}`);
    // The state's whole label is still said, politely.
    expect(q('[data-testid="publish-state"]')?.textContent).toBe(t.publish.deliveryFailed);
    expect(q('[data-testid="publish-state"]')?.getAttribute('aria-live')).toBe('polite');
  });
});

describe('usePublication: a send again', () => {
  let captured: Publication | null = null;
  function Probe(props: Parameters<typeof usePublication>[0]) {
    captured = usePublication(props);
    return null;
  }
  const load = vi.fn(async () => exhausted);
  const render = (redeliver: NonNullable<Parameters<typeof usePublication>[0]['redeliver']>) =>
    act(async () =>
      root.render(
        <Probe entryId={ENTRY} version={3} initiallyPublished publishedVersion={3} fieldLabels={{}} initialStatus={exhausted} loadStatus={load} redeliver={redeliver} loadPublishedVersion={async () => 3} />,
      ),
    );

  it('asks at the published version the page knows, and reads as on its way, not as a publish of the draft', async () => {
    const redeliver = vi.fn(async () => ({ requestId: '00000000-0000-4000-8000-0000000000d9' }));
    await render(redeliver);
    await act(async () => void captured!.redeliverNow());
    expect(redeliver).toHaveBeenCalledWith(ENTRY, 3);
    expect(captured!.inFlight).toBe(true);
    expect(captured!.redelivering).toBe(true);
    expect(captured!.request?.label).toBe(t.publish.inProgress);
  });

  it('a refusal says the request was not sent, and changes nothing', async () => {
    const redeliver = vi.fn(async () => ({ error: 'error' as const }));
    await render(redeliver);
    await act(async () => void captured!.redeliverNow());
    expect(captured!.notice).toBe(t.publish.requestFailed);
    expect(captured!.inFlight).toBe(false);
    expect(captured!.redelivering).toBe(false);
    expect(captured!.request?.label).toBe(t.publish.deliveryFailed);
  });
});
