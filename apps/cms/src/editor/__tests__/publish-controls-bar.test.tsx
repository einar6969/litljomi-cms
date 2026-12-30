// @vitest-environment jsdom
// Stage 6, B.2: the publishing controls as the bar renders them, fed by the real usePublication (its
// row, its draft version and its own requests), so every combination here is one the hook produces:
// the column's two lines and the phone's foot (which one shows is the stylesheet's), the pill, the one
// action, „Reyna aftur“ at the site line with its states, and the „Birting“ panel's notices. The
// panel's focus, Escape and return are a browser's (e2e/publish.spec.ts): jsdom has no modal dialogs.
import { act, createRef, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PublishActionResult } from '@/app/(editor)/t/[tenant]/publish-actions';
import { publishControls } from '../publish/controls';
import type { EntryActionId, EntryActions } from '../entry-actions';
import type { PublicationStatusRow } from '../publish/status';
import type { Publication, PublicationOptions } from '../publish/use-publication';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));

const { EditorBar } = await import('../form/EditorBar');
const { HelpPageProvider } = await import('@/ui/HelpLink');
const { usePublication } = await import('../publish/use-publication');
const { findActions, runEntryAction, useOpenEntry } = await import('../entry-actions');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const c = t.publish.controls;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const SENT = '00000000-0000-4000-8000-0000000000d9';
const SITE = 'https://vefur.example/verk/torg';
const NOW = new Date('2026-12-28T12:00:00Z');

const row = (patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({
  request_id: REQUEST,
  latest_request_id: patch.request_id ?? REQUEST,
  latest_action: 'publish',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: ENTRY,
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-12-27T14:37:00Z',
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
const retrying = row({ sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
const building = row({ release_status: 'building', release_number: null, sites_notified: 0, sites_live_ok: 0 });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

type Setup = {
  /** What every status read answers (the page's own read on load, and each poll). */
  status: () => PublicationStatusRow | null;
  /** The draft has saved changes since the published version (its version is past it, the database says changed). */
  changed?: boolean;
  published?: boolean;
  /** The history has a revision (EntryForm's `everPublished`); by default, when the entry opened published. */
  ever?: boolean;
  sendAgain?: boolean;
  siteLink?: string | null;
  publish?: PublicationOptions['publish'];
  redeliver?: PublicationOptions['redeliver'];
  loadPublishedVersion?: PublicationOptions['loadPublishedVersion'];
  /** The last committed request as the page read it with the history, and what reading it again answers. */
  initialSite?: PublicationStatusRow | null;
  loadSite?: () => Promise<PublicationStatusRow | null>;
  /** The entry's own address on the site (EditorBar's `siteUrl`); null for a type with no page of its own. */
  siteUrl?: string | null;
  /** The other pages „Forskoða“ can open. */
  pages?: string[];
  /** EditorBar's `addressSure`: false while the address may still be the slug from before a first publish. */
  addressSure?: boolean;
  /** An entry of a list, whose controls have a column of their own from 1280 px (EditorBar's `column`). */
  column?: boolean;
  /** The tenant's help page, as its layout provides it (ui/HelpLink); without it there is none to lead to. */
  help?: string;
  /** A time set for the entry to leave the site (decision 113.1). */
  leavesAt?: string;
};

let current: Publication | null = null;
const FIELD_LABELS = {};
function Harness(setup: Setup) {
  const { status, changed = false, published = true, sendAgain = true, siteLink = SITE } = setup;
  // The loaders keep their identity across renders, as the page's do: the hook reads again when they change.
  const ref = useRef(setup);
  ref.current = setup;
  const [loaders] = useState(() => ({
    loadStatus: async () => ref.current.status(),
    loadPublishedVersion: async (id: string) => (ref.current.loadPublishedVersion ? ref.current.loadPublishedVersion(id) : (ref.current.published ?? true) ? 4 : null),
    loadDraftStatus: async () => ({ draftVersion: ref.current.changed ? 5 : 4, status: ref.current.changed ? 'changed' : 'published' }),
    publish: (id: string, version: number) => (ref.current.publish ?? (async (): Promise<PublishActionResult> => ({ requestId: SENT })))(id, version),
    redeliver: (id: string, version: number) => (ref.current.redeliver ?? (async (): Promise<PublishActionResult> => ({ requestId: SENT })))(id, version),
    unpublish: async (): Promise<PublishActionResult> => ({ requestId: SENT }),
    loadSite: setup.loadSite && (() => ref.current.loadSite!()),
  }));
  const [initialStatus] = useState(() => status());
  const publication = usePublication({
    entryId: ENTRY,
    version: changed ? 5 : 4,
    initiallyPublished: published,
    publishedVersion: published ? 4 : null,
    fieldLabels: FIELD_LABELS,
    initialStatus,
    initialSite: setup.initialSite,
    ...loaders,
  });
  current = publication;
  const controls = publishControls({
    request: publication.request,
    row: publication.answering,
    siteRow: publication.siteRow,
    loaded: publication.loaded,
    published: publication.published,
    // As the form has it: published now, or a revision in the history (an entry that opened published has one).
    everPublished: publication.published || (setup.ever ?? published),
    changed: publication.changed,
    publishedAt: '2026-12-27T14:37:05Z',
    sendAgain,
    publishing: publication.publishing,
    redelivering: publication.redelivering,
    refusedFields: 0,
    now: NOW,
  });
  return (
    <HelpPageProvider href={setup.help ?? null}>
      <EditorBar
        back={{ href: '/t/x/verk', label: 'Verk', name: 'Til baka' }}
        title="Torgið"
        heading={createRef()}
        publication={publication}
        save={<p role="status" className="save" />}
        saveWord={<span className="save" data-word={t.editor.saved} aria-hidden="true" />}
        blocked={false}
        preview={{ entryId: ENTRY, version: 4, unsaved: () => false, pages: setup.pages }}
        history={() => null}
        siteUrl={setup.siteUrl === undefined ? SITE : setup.siteUrl}
        addressSure={setup.addressSure}
        column={setup.column}
        siteLink={siteLink}
        scheduling={setup.leavesAt ? { ...NO_TIME, waiting: { at: setup.leavesAt } } : NO_TIME}
        appearing={{ ...NO_TIME, action: 'publish' }}
        publishLaterQuestion={() => null}
        unpublishQuestion={() => null}
        trashQuestion={null}
        notes={null}
        controls={controls}
      />
    </HelpPageProvider>
  );
}

const NO_TIME = { action: 'unpublish', offered: false, waiting: null, busy: false, set: async () => null, cancel: async () => false, forget: () => undefined, fired: false, problem: null, said: '' } as const;

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
async function renderBar(setup: Setup) {
  await act(async () => root.render(<Harness {...setup} />));
  await settle();
}
const q = (selector: string) => container.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)];
const buttons = (name: string) => all('button').filter((b) => b.textContent === name);
const links = (name: string) => all('a').filter((a) => a.textContent === name || a.getAttribute('aria-label') === name);

describe('the column: two lines and one action', () => {
  it('says what visitors see and its proof, and what is saved here', async () => {
    await renderBar({ status: () => row(), changed: true });
    const site = q('[data-testid="pub-site"]')!;
    expect(site.textContent).toContain(`Útgáfan frá 27. des. kl. 14:37`);
    expect(site.querySelector('.pub-mark')?.textContent).toBe(c.confirmed);
    const draft = q('[data-testid="pub-draft"]')!;
    expect(draft.textContent).toContain(t.publish.changed);
    expect(draft.querySelector('.pub-dot')).not.toBeNull();
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(buttons(t.publish.publish)).toHaveLength(1);
    expect(links(c.open)).toHaveLength(0);
  });

  it('with nothing to publish, „Opna á vef“ opens the entry on its site in a new tab, and „Birta“ is gone', async () => {
    await renderBar({ status: () => row() });
    expect(buttons(t.publish.publish)).toHaveLength(0);
    const open = links(c.open).find((a) => a.textContent === c.open)!;
    expect(open.getAttribute('href')).toBe(SITE);
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
  });

  it('without a site to open, the preview stays', async () => {
    await renderBar({ status: () => row(), siteLink: null });
    expect(links(c.open)).toHaveLength(0);
    expect(container.querySelector(`button[aria-label="${t.preview.openLabel}"]`)).not.toBeNull();
  });

  it('a publish that failed before its commit: the draft line says so beside the save word, and a green „Reyna aftur“ publishes', async () => {
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ requestId: SENT }));
    await renderBar({ status: () => row({ status: 'failed', release_number: null, release_status: null }), changed: true, publish });
    expect(q('[data-testid="pub-draft"] .pub-flag')?.textContent).toBe(c.failed);
    expect(q('[data-testid="pub-draft"] .save')).not.toBeNull();
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.nothingChanged);
    const again = buttons(c.retry);
    expect(again).toHaveLength(1);
    expect(again[0]!.className).toContain('btn-go');
    await act(async () => again[0]!.click());
    expect(publish).toHaveBeenCalledWith(ENTRY, 5);
  });
});

describe('while a request is on its way', () => {
  it('until its commit: „Birtir…“ waits, and the pill „Á leið“ is still the way into „Birting“', async () => {
    await renderBar({ status: () => row({ status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 }), changed: true });
    expect(current!.publishing).toBe(true);
    const busy = buttons(t.publish.publishing);
    expect(busy).toHaveLength(1);
    expect((busy[0] as HTMLButtonElement).disabled).toBe(true);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.onTheWay);
    expect(q('.steps')).not.toBeNull();
  });

  it('committed and building: the entry is published at its version, nothing waits, and the action is free', async () => {
    await renderBar({ status: () => building });
    expect(current!.publishing).toBe(false);
    expect(current!.inFlight).toBe(true);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.onTheWay);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.noChanges);
    expect(links(c.open).length).toBeGreaterThan(0);
  });

  it('retried by the system: status only, the pill „Reynt aftur“, and „Birta“ is not held back', async () => {
    await renderBar({ status: () => retrying, changed: true });
    expect(current!.publishing).toBe(false);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.retrying);
    expect(q('[data-testid="pub-site"]')!.textContent).toContain(c.retryingDetail);
    expect(buttons(c.retry)).toHaveLength(0);
    const birta = buttons(t.publish.publish);
    expect(birta).toHaveLength(1);
    expect((birta[0] as HTMLButtonElement).disabled).toBe(false);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.publishResolves);
  });

  it('says each state once: the polite live region is one element through the steps and the pill', async () => {
    let answer = row({ status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 });
    await renderBar({ status: () => answer });
    const spoken = q('[data-testid="publish-state"]')!;
    expect(spoken.getAttribute('aria-live')).toBe('polite');
    expect(spoken.textContent).toBe(t.publish.inProgress);
    answer = row();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(q('[data-testid="publish-state"]')).toBe(spoken);
    expect(spoken.textContent).toBe(t.publish.live);
    // No other live region says anything: the one beside „Afrita slóð“ (ST-02), which came with the
    // site's confirmation, is empty until an address is copied.
    const regions = [...container.querySelectorAll('[aria-live]')];
    expect(regions.filter((region) => region.textContent !== '')).toEqual([spoken]);
    expect(regions.filter((region) => region !== spoken).every((region) => region.closest('.pub-share, .pub-when') !== null)).toBe(true);
  });
});

describe('„Reyna aftur“ at the site line', () => {
  it('sends again at the published version when the system gave up, from the column and the phone’s foot alike', async () => {
    const redeliver = vi.fn(async (): Promise<PublishActionResult> => ({ requestId: SENT }));
    await renderBar({ status: () => exhausted, redeliver });
    expect(q('[data-testid="pub-site"]')!.textContent).toContain(c.exhaustedRetryDetail);
    const again = buttons(c.retry);
    expect(again).toHaveLength(2);
    expect(again.every((b) => b.className.includes('btn-line'))).toBe(true);
    await act(async () => again[0]!.click());
    expect(redeliver).toHaveBeenCalledExactlyOnceWith(ENTRY, 4);
  });

  it('stays in place, inert and busy, while its request is sent, so the focus is not lost', async () => {
    let answer: (value: PublishActionResult) => void = () => {};
    const redeliver = vi.fn(() => new Promise<PublishActionResult>((resolve) => (answer = resolve)));
    await renderBar({ status: () => exhausted, redeliver });
    const [first] = buttons(c.retry);
    first!.focus();
    await act(async () => first!.click());
    const again = buttons(c.retry);
    expect(again).toHaveLength(2);
    expect(again.every((b) => b.getAttribute('aria-disabled') === 'true' && b.getAttribute('aria-busy') === 'true')).toBe(true);
    expect(document.activeElement).toBe(first);
    // A second press does nothing.
    await act(async () => again[0]!.click());
    expect(redeliver).toHaveBeenCalledOnce();
    await act(async () => answer({ error: 'error' }));
  });

  it('is not there with the switch off, with unpublished changes, or for an entry left out for its content', async () => {
    await renderBar({ status: () => exhausted, sendAgain: false });
    expect(buttons(c.retry)).toHaveLength(0);
    const fresh = async (setup: Setup) => {
      await act(async () => root.unmount());
      root = createRoot(container);
      await renderBar(setup);
    };
    await fresh({ status: () => exhausted, changed: true });
    expect(buttons(c.retry)).toHaveLength(0);
    expect(buttons(t.publish.publish)).toHaveLength(1);
    await fresh({ status: () => row({ omitted: true }) });
    expect(buttons(c.retry)).toHaveLength(0);
  });
});

// ST-02: once the site has confirmed, the address is offered where the confirmation is said.
describe('„Afrita slóð“ and „Deila“ at the site line', () => {
  const share = vi.fn(async () => undefined);
  const writeText = vi.fn(async () => undefined);
  const media = (wide: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: wide && query.includes('1280'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  beforeEach(() => {
    share.mockClear();
    writeText.mockClear();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    vi.unstubAllGlobals();
  });
  const line = () => q('[data-testid="pub-site"]')!;
  const inLine = (name: string) => [...line().querySelectorAll('button')].filter((b) => b.textContent === name);
  const openMenu = async () => {
    const more = all('button').find((b) => b.getAttribute('aria-label') === t.entries.bar.more || b.textContent === t.entries.bar.more)!;
    await act(async () => void more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await settle();
    return all('[role="menuitem"]').map((item) => item.textContent ?? '');
  };

  it('are quiet buttons under the confirmed line, and the view keeps its one filled action', async () => {
    await renderBar({ status: () => row() });
    expect(line().textContent).toContain(c.confirmed);
    expect(line().querySelector('.pub-share [aria-live]')!.textContent).toBe('');
    const [copy] = inLine(t.entries.copyLink);
    const [send] = inLine(c.share);
    expect(copy!.className).toContain('btn-quiet');
    expect(send!.className).toContain('btn-quiet');
    expect(all('.btn-go, .btn-ink')).toHaveLength(0);
  });

  it('„Afrita slóð“ copies the entry\'s address and says so in place, for a moment', async () => {
    await renderBar({ status: () => row() });
    const [copy] = inLine(t.entries.copyLink);
    await act(async () => copy!.click());
    expect(writeText).toHaveBeenCalledExactlyOnceWith(SITE);
    expect(copy!.textContent).toBe(t.entries.linkCopied);
    // Said politely beside the button, in a region that was empty until now.
    const said = line().querySelector('.pub-share [aria-live="polite"]')!;
    expect(said.textContent).toBe(t.entries.linkCopied);
    expect(copy!.contains(said)).toBe(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
    expect(copy!.textContent).toBe(t.entries.copyLink);
    expect(said.textContent).toBe('');
  });

  it('a clipboard that refuses copies nothing, and nothing says it did', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    await renderBar({ status: () => row() });
    const [copy] = inLine(t.entries.copyLink);
    await act(async () => copy!.click());
    expect(copy!.textContent).toBe(t.entries.copyLink);
    expect(line().textContent).not.toContain(t.entries.linkCopied);
  });

  it('„Deila“ hands the browser the address and the entry\'s title; closing its sheet is no error', async () => {
    await renderBar({ status: () => row() });
    const [send] = inLine(c.share);
    await act(async () => send!.click());
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'Torgið', url: SITE });
    share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    await act(async () => send!.click());
    expect(share).toHaveBeenCalledTimes(2);
    expect(inLine(c.share)).toHaveLength(1);
  });

  it('„Deila“ is not shown where the browser cannot share, or says it cannot share an address', async () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    await renderBar({ status: () => row() });
    expect(inLine(t.entries.copyLink)).toHaveLength(1);
    expect(inLine(c.share)).toHaveLength(0);
    await act(async () => root.unmount());
    root = createRoot(container);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    await renderBar({ status: () => row() });
    expect(inLine(c.share)).toHaveLength(0);
  });

  it.each([
    ['on its way', building],
    ['retried', retrying],
    ['given up on', exhausted],
  ])('are not offered while the publication is %s: only the site\'s confirmation brings them', async (_name, state) => {
    await renderBar({ status: () => state });
    expect(inLine(t.entries.copyLink)).toHaveLength(0);
    expect(inLine(c.share)).toHaveLength(0);
  });


  it('are not offered while the address may still be the one from before a first publish', async () => {
    await renderBar({ status: () => row(), addressSure: false });
    expect(line().textContent).toContain(c.confirmed);
    expect(line().querySelector('.pub-share')).toBeNull();
  });
  it('are not offered for an entry with no page of its own, though the site confirmed it', async () => {
    await renderBar({ status: () => row(), siteUrl: null });
    expect(line().textContent).toContain(c.confirmed);
    expect(inLine(t.entries.copyLink)).toHaveLength(0);
    expect(inLine(c.share)).toHaveLength(0);
  });

  it('come when the page sees the site confirm, without a reload', async () => {
    let answer = building;
    await renderBar({ status: () => answer });
    expect(inLine(t.entries.copyLink)).toHaveLength(0);
    answer = row();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(inLine(t.entries.copyLink)).toHaveLength(1);
  });

  it('„Meira“ gives its own „Afrita slóð“ up only where the line with one is in view: the column', async () => {
    media(true);
    await renderBar({ status: () => row(), column: true });
    expect(inLine(t.entries.copyLink)).toHaveLength(1);
    expect(await openMenu()).not.toContain(t.entries.copyLink);
  });

  it('„Meira“ keeps „Afrita slóð“ where the lines are behind the pill: a narrower window, a single page', async () => {
    media(false);
    await renderBar({ status: () => row(), column: true });
    expect(await openMenu()).toContain(t.entries.copyLink);
    await act(async () => root.unmount());
    root = createRoot(container);
    media(true);
    await renderBar({ status: () => row(), column: false });
    expect(await openMenu()).toContain(t.entries.copyLink);
  });

  it('„Meira“ keeps „Afrita slóð“ in the column while the site has not confirmed, where the line offers none', async () => {
    media(true);
    await renderBar({ status: () => retrying, column: true });
    expect(inLine(t.entries.copyLink)).toHaveLength(0);
    expect(await openMenu()).toContain(t.entries.copyLink);
  });
});

// SV-02: the way from the publishing controls to their task on the help page, last in „Meira“.
describe('„Leiðbeiningar“ in „Meira“', () => {
  const trigger = () => all('button').find((b) => b.getAttribute('aria-label') === t.entries.bar.more || b.textContent === t.entries.bar.more);
  const openMenu = async () => {
    await act(async () => void trigger()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await settle();
    return all('[role="menuitem"]');
  };

  it('is the menu\'s last item: a link to the publishing task that opens beside the entry, and says so', async () => {
    await renderBar({ status: () => row(), help: '/t/x/help' });
    const items = await openMenu();
    expect(items.map((item) => item.textContent)).toEqual([t.entries.copyLink, t.publish.unpublishMenu, t.help.link]);
    const link = items.at(-1)!;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/t/x/help#publishing');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(link.getAttribute('aria-label')).toBe(t.help.linkNewTab);
  });

  it('gives an entry with nothing else in „Meira“ the menu for it', async () => {
    await renderBar({ status: () => null, published: false, siteUrl: null, help: '/t/x/help' });
    expect((await openMenu()).map((item) => item.textContent)).toEqual([t.help.link]);
  });

  it('is not there without a help page to lead to, and such an entry has no „Meira“', async () => {
    await renderBar({ status: () => row() });
    expect((await openMenu()).map((item) => item.textContent)).toEqual([t.entries.copyLink, t.publish.unpublishMenu]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderBar({ status: () => null, published: false, siteUrl: null });
    expect(trigger()).toBeUndefined();
  });
});

describe("the phone's foot and the pill", () => {
  it('one line about the site, which opens „Birting“, and the action under it', async () => {
    await renderBar({ status: () => row(), changed: true });
    const summary = q('.bar-sum')!;
    expect(summary.getAttribute('aria-haspopup')).toBe('dialog');
    expect(summary.textContent).toContain(`${c.site}: ${t.overview.yesterday} kl. 14:37`);
    expect(q('.bar-dock')!.hasAttribute('data-single')).toBe(false);
    expect(q('.bar-dock .bar-acts')!.textContent).toContain(t.publish.publish);
  });

  it('with nothing to do, one row: the line and „Opna á vef“ as a 44 px icon', async () => {
    await renderBar({ status: () => row() });
    expect(q('.bar-dock')!.hasAttribute('data-single')).toBe(true);
    const icon = q('.bar-sum-row a.bar-open')!;
    expect(icon.getAttribute('aria-label')).toBe(c.open);
    expect(icon.getAttribute('href')).toBe(SITE);
  });

  it('says what went wrong under the line, and the pill says the site first', async () => {
    await renderBar({ status: () => exhausted, changed: true });
    expect(q('.bar-note')?.textContent).toBe(c.publishResolves);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.notConfirmed);
    expect(q('.bar-pill')?.getAttribute('aria-label')).toBe(`${t.publish.heading}: ${c.pill.notConfirmed}`);
    expect(q('[data-testid="publish-state"]')?.textContent).toBe(t.publish.deliveryFailed);
  });

  it('says a time that waits also beside what went wrong', async () => {
    await renderBar({ status: () => exhausted, changed: true, leavesAt: '2099-01-05T10:00:00Z' });
    const notes = [...container.querySelectorAll('.bar-dock .bar-note')].map((note) => note.textContent);
    expect(notes).toEqual([c.publishResolves, expect.stringMatching(/^Fer af vef 5\. jan\. 2099 kl\. 10:00$/)]);
  });
});

describe('„Birting“', () => {
  it('says a refused request inside the panel, where the focus is', async () => {
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ error: 'error' }));
    await renderBar({ status: () => row(), changed: true, publish });
    await act(async () => q('.bar-pill')!.click());
    const panel = document.body.querySelector<HTMLElement>('[data-testid="publication-panel"]')!;
    expect(panel).not.toBeNull();
    const birta = [...panel.querySelectorAll('button')].find((b) => b.textContent === t.publish.publish)!;
    await act(async () => birta.click());
    await settle();
    expect(panel.querySelector('[role="alert"]')?.textContent).toBe(t.publish.requestFailed);
  });

  it('WR-17: a publish there that asks first gives its place to the question, whose focus goes back to what opened the panel', async () => {
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ ask: true, version: 5, copied: null, placeholder: { places: [{ key: 'title', name: 'Titill', itemKeys: [], controlId: 'field-title', count: 1 }], more: 0 } }));
    await renderBar({ status: () => row(), changed: true, publish });
    const pill = q('.bar-pill')!;
    await act(async () => pill.click());
    const panel = () => document.body.querySelector<HTMLElement>('[data-testid="publication-panel"]');
    const birta = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === t.publish.publish)!;
    birta.focus();
    await act(async () => birta.click());
    await settle();
    // The panel would keep the form inert, and the question's other choice leads into the form.
    expect(panel()).toBeNull();
    expect(current!.question?.placeholder?.places.map((place) => place.name)).toEqual(['Titill']);
    // The button that was pressed went with the panel: the focus returns to the pill.
    expect(current!.question?.returnFocus.current).toBe(pill);
    // Nothing was requested and nothing is said to have failed.
    expect(current!.publishing).toBe(false);
    expect(current!.notice).toBeNull();
  });

  it('WR-17: the question gives the focus back to the button pressed, also where a click does not focus it (Safari)', async () => {
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ ask: true, version: 5, copied: null, placeholder: { places: [{ key: 'title', name: 'Titill', itemKeys: [], controlId: 'field-title', count: 1 }], more: 0 } }));
    await renderBar({ status: () => row(), changed: true, publish });
    const birta = buttons(t.publish.publish)[0]!;
    // jsdom, as Safari, leaves the focus where it was on a click.
    await act(async () => birta.click());
    await settle();
    expect(current!.question?.returnFocus.current).toBe(birta);
  });

  it('when „Birta“ there becomes „Opna á vef“, the focus moves to it, not to the page', async () => {
    let answer = row({ status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 });
    await renderBar({ status: () => answer });
    await act(async () => q('.bar-pill')!.click());
    const panel = document.body.querySelector<HTMLElement>('[data-testid="publication-panel"]')!;
    const busy = [...panel.querySelectorAll('button')].find((b) => b.textContent === t.publish.publishing)!;
    // A button disabled under the focus: as the browser does when it leaves, the focus is nowhere.
    busy.removeAttribute('disabled');
    busy.focus();
    answer = row();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    const open = [...panel.querySelectorAll('a')].find((a) => a.textContent === c.open)!;
    expect(document.activeElement).toBe(open);
  });
});

describe('„Taka af vef…“', () => {
  const openMenu = async () => {
    const trigger = all('button').find((b) => b.getAttribute('aria-label') === t.entries.bar.more || b.textContent === t.entries.bar.more)!;
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    return all('[role="menuitem"]').find((item) => item.textContent?.includes(t.publish.unpublishMenu));
  };

  it('can be asked while a delivery is retried: the database takes a withdrawal then', async () => {
    await renderBar({ status: () => retrying });
    expect(current!.inFlight).toBe(true);
    expect(current!.publishing).toBe(false);
    const item = await openMenu();
    expect(item).toBeDefined();
    expect(item!.hasAttribute('data-disabled')).toBe(false);
  });

  it('waits only while a request has not reached its commit', async () => {
    await renderBar({ status: () => row({ status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 }) });
    const item = await openMenu();
    expect(item!.hasAttribute('data-disabled')).toBe(true);
  });
});

describe('the focus when the action changes', () => {
  it('„Reyna aftur“ gone once its request is on its way: the focus goes to the action there is now', async () => {
    let answer: PublicationStatusRow = exhausted;
    await renderBar({ status: () => answer });
    const again = buttons(c.retry)[0]!;
    again.focus();
    answer = row({ request_id: SENT, latest_request_id: SENT, action: 'redeliver', status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 });
    await act(async () => again.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(buttons(c.retry)).toHaveLength(0);
    expect(document.activeElement?.textContent).toBe(c.open);
  });

  it('„Opna á vef“ becoming „Birta“ under the focus: the focus goes to „Birta“, the primary action, not „Forskoða“', async () => {
    await renderBar({ status: () => row() });
    const open = links(c.open).find((a) => a.textContent === c.open)!;
    open.focus();
    await act(async () => root.render(<Harness status={() => row()} changed />));
    await settle();
    expect(document.activeElement?.textContent).toBe(t.publish.publish);
  });

  it('with no address to open and nothing left to publish, it goes to „Forskoða“, never to the menu beside it', async () => {
    let status = row({ release_status: 'building', release_number: null, sites_notified: 0, sites_live_ok: 0 });
    await renderBar({ status: () => status, changed: true, siteLink: null, pages: ['/'] });
    const birta = buttons(t.publish.publish)[0]!;
    birta.focus();
    status = row();
    await renderBar({ status: () => status, changed: false, siteLink: null, pages: ['/'] });
    expect(buttons(t.publish.publish)).toHaveLength(0);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(t.preview.openLabel);
  });

  it('a press elsewhere first: a later change pulls the focus nowhere', async () => {
    let answer: PublicationStatusRow = exhausted;
    await renderBar({ status: () => answer });
    const again = buttons(c.retry)[0]!;
    again.focus();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    answer = row({ request_id: SENT, latest_request_id: SENT, action: 'redeliver', status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 });
    await act(async () => again.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('usePublication', () => {
  it('a publish is applied at its commit: on its way, the draft is what is published and the action is free', async () => {
    let answer: PublicationStatusRow | null = row();
    await renderBar({ status: () => answer, changed: true });
    expect(current!.changed).toBe(true);
    await act(async () => buttons(t.publish.publish)[0]!.click());
    expect(current!.publishing).toBe(true);
    answer = row({ request_id: SENT, latest_request_id: SENT, release_status: 'building', release_number: null, sites_notified: 0, sites_live_ok: 0 });
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(current!.publishing).toBe(false);
    expect(current!.published).toBe(true);
    expect(current!.publishedVersion).toBe(5);
    expect(current!.changed).toBe(false);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.noChanges);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.onTheWay);
  });

  it('a first publish committed is no longer „Aldrei birt“ or „Ekki á vefnum“ while on its way', async () => {
    let answer: PublicationStatusRow | null = null;
    await renderBar({ status: () => answer, published: false, loadPublishedVersion: async () => 4 });
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.neverPublished);
    await act(async () => buttons(t.publish.publish)[0]!.click());
    answer = row({ request_id: SENT, latest_request_id: SENT, requested_at: '2026-12-28T09:14:00Z', sites_live_ok: 0 });
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(current!.published).toBe(true);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(c.noChanges);
    expect(q('[data-testid="pub-site"]')!.textContent).toContain(`Útgáfan frá 28. des. kl. 09:14`);
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.onTheWay);
  });

  it('a refused send again reads the published version and the status again', async () => {
    const loadPublishedVersion = vi.fn(async () => 4);
    let reads = 0;
    const redeliver = vi.fn(async (): Promise<PublishActionResult> => ({ error: 'error' }));
    await renderBar({ status: () => (reads++, exhausted), redeliver, loadPublishedVersion });
    const before = reads;
    await act(async () => buttons(c.retry)[0]!.click());
    await settle();
    expect(current!.notice).toBe(t.publish.requestFailed);
    expect(loadPublishedVersion).toHaveBeenCalled();
    expect(reads).toBeGreaterThan(before);
    expect(current!.publishing).toBe(false);
  });

  it('without a way to read the committed request behind a refused one, no version is stated, and the reading stops', async () => {
    const B = '00000000-0000-4000-8000-0000000000b2';
    const C = '00000000-0000-4000-8000-0000000000c3';
    // A confirmed, as the page opened.
    let answer: PublicationStatusRow = row();
    let reads = 0;
    const ids = [B, C];
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ requestId: ids.shift()! }));
    await renderBar({ status: () => (reads++, answer), changed: true, publish });
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.confirmed);
    // B committed, its proof being retried; then C refused before its commit (the view shows C only).
    answer = row({ request_id: B, latest_request_id: B, requested_at: '2026-12-28T09:14:00Z', sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(current!.siteRow?.request_id).toBe(B);
    // The draft changed again, and „Birta“ is free while B is proven: C is this page's own.
    expect(buttons(t.publish.publish)).toHaveLength(0);
    answer = row({ request_id: C, latest_request_id: C, status: 'failed_validation', release_number: null, release_status: null, error: { code: 'invalid', issues: [] } });
    await act(async () => void current!.publishNow());
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(current!.answering?.request_id).toBe(C);
    const site = q('[data-testid="pub-site"]')!;
    expect(site.querySelector('.pub-val')?.textContent).toBe('');
    expect(site.querySelector('.pub-mark')?.textContent).toBe(c.notConfirmed);
    expect(site.querySelector('.pub-mark')?.getAttribute('data-tone')).toBe('neutral');
    expect(q('.bar-pill')?.textContent).toBe(c.pill.notConfirmed);
    expect(site.textContent).not.toContain(c.confirmed);
    // The view shows only C: B can't be followed, so the reading ends and the site stays unknown.
    const before = reads;
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(reads).toBe(before);
  });

  it('a refused publish of this page reads the site as unknown, not as it was before the send', async () => {
    let answer: PublicationStatusRow = row();
    await renderBar({ status: () => answer, changed: true });
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.confirmed);
    answer = row({ request_id: SENT, latest_request_id: SENT, status: 'failed_validation', release_number: null, release_status: null, error: { code: 'invalid', issues: [] } });
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(current!.siteRow).toBeNull();
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
    expect(q('[data-testid="pub-site"] .pub-mark')?.getAttribute('data-tone')).toBe('neutral');
    expect(q('.bar-pill')?.textContent).toBe(c.pill.notConfirmed);
  });

  it('after B was left out, a new publish not yet committed states no version', async () => {
    const B = '00000000-0000-4000-8000-0000000000b2';
    let answer: PublicationStatusRow = row({ request_id: B, latest_request_id: B, requested_at: '2026-12-28T09:14:00Z', omitted: true });
    await renderBar({ status: () => answer, changed: true });
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.leftOut);
    answer = row({ request_id: SENT, latest_request_id: SENT, status: 'pending', release_number: null, release_status: null, sites_notified: 0, sites_live_ok: 0 });
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    expect(current!.answering?.status).toBe('pending');
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.onTheWay);
    // A reload while it is pending: still none.
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderBar({ status: () => answer, changed: true });
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
  });

  it('after B was left out, a withdrawal not yet decided states no version, nor after a reload', async () => {
    const B = '00000000-0000-4000-8000-0000000000b2';
    let answer: PublicationStatusRow = row({ request_id: B, latest_request_id: B, requested_at: '2026-12-28T09:14:00Z', omitted: true });
    await renderBar({ status: () => answer });
    answer = row({ request_id: SENT, latest_request_id: SENT, action: 'unpublish', latest_action: 'unpublish', sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
    await act(async () => void current!.unpublishNow());
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.retrying);
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderBar({ status: () => answer, published: false, ever: true });
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.retrying);
  });

  it('after a reload where the newest request ended before its commit, nothing of the site is known and no version is stated', async () => {
    await renderBar({ status: () => row({ status: 'failed', release_number: null, release_status: null }), changed: true });
    const site = q('[data-testid="pub-site"]')!;
    expect(site.querySelector('.pub-val')?.textContent).toBe('');
    expect(site.textContent).not.toContain('Útgáfan frá');
    expect(site.querySelector('.pub-mark')?.textContent).toBe(c.notConfirmed);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.notConfirmed);
  });

  it('a withdrawal committed is applied to the draft at once, and the site states no removal until it is confirmed', async () => {
    let answer: PublicationStatusRow = row();
    await renderBar({ status: () => answer });
    await act(async () => void current!.unpublishNow());
    answer = row({ request_id: SENT, latest_request_id: SENT, action: 'unpublish', latest_action: 'unpublish', requested_at: '2026-12-28T10:00:00Z', sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(current!.published).toBe(false);
    expect(current!.publishing).toBe(false);
    expect(q('[data-testid="pub-draft"]')!.textContent).toContain(t.publish.none);
    expect(buttons(t.publish.publish)).toHaveLength(1);
    // The site: nothing known behind the undecided withdrawal, so no version, and never a removal.
    expect(q('[data-testid="pub-site"] .pub-val')?.textContent).toBe('');
    expect(q('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(c.retrying);
    expect(q('[data-testid="pub-site"]')!.textContent).not.toContain(t.publish.removed);
  });
});

// Decision 111.4: a request that ended before its commit doesn't hide the site's state. The status view
// shows only the newest request; the committed one behind it comes with the history, or is read again.
describe('the site behind a request that ended before its commit', () => {
  const REFUSED = '00000000-0000-4000-8000-0000000000c3';
  const refused = (id = REFUSED) => row({ request_id: id, latest_request_id: id, status: 'failed_validation', release_number: null, release_status: null, error: { code: 'invalid', issues: [] } });
  const mark = () => q('[data-testid="pub-site"] .pub-mark')?.textContent;
  const value = () => q('[data-testid="pub-site"] .pub-val')?.textContent;
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('on load, over a proven publication: „Staðfest“ with its version, and nothing is read again', async () => {
    const loadSite = vi.fn(async () => row());
    await renderBar({ status: () => refused(), changed: true, initialSite: row(), loadSite });
    await wait(120_000);
    expect(mark()).toBe(c.confirmed);
    expect(value()).toContain('Útgáfan frá');
    expect(loadSite).not.toHaveBeenCalled();
  });

  it('on load, over one still being checked: on its way, then proven without a reload, and then the reading stops', async () => {
    let site = retrying;
    const loadSite = vi.fn(async () => site);
    await renderBar({ status: () => refused(), changed: true, initialSite: retrying, loadSite });
    expect(mark()).toBe(c.retrying);
    await wait(10_000);
    expect(loadSite.mock.calls.length).toBeGreaterThan(2);
    expect(mark()).toBe(c.retrying);
    site = row();
    await wait(5_000);
    expect(mark()).toBe(c.confirmed);
    const reads = loadSite.mock.calls.length;
    await wait(120_000);
    expect(loadSite).toHaveBeenCalledTimes(reads);
  });

  it('on load, over a withdrawal: „Tekið af vef“ once it is confirmed, and no version', async () => {
    await renderBar({ status: () => refused(), published: false, ever: true, initialSite: row({ action: 'unpublish', latest_action: 'unpublish' }), loadSite: async () => null });
    expect(value()).toContain(t.publish.removed);
    expect(q('.bar-pill')?.textContent).toBe(c.pill.withdrawn);
  });

  it('on load, with a request of someone else’s on its way: the version the site has proven', async () => {
    await renderBar({ status: () => row({ request_id: REFUSED, latest_request_id: REFUSED, status: 'pending', release_number: null, release_status: null }), changed: true, initialSite: row() });
    expect(mark()).toBe(c.onTheWay);
    expect(value()).toContain('Útgáfan frá');
  });

  it('after a refusal on the page: nothing is claimed while it is sent, then the site is read, and followed until it is decided', async () => {
    let answer = row();
    let site = retrying;
    const loadSite = vi.fn(async () => site);
    await renderBar({ status: () => answer, changed: true, initialSite: row(), loadSite });
    answer = row({ request_id: SENT, latest_request_id: SENT, status: 'pending', release_number: null, release_status: null });
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await wait(3_000);
    expect(current!.siteRow).toBeNull();
    expect(value()).toBe('');
    expect(loadSite).not.toHaveBeenCalled();
    answer = refused(SENT);
    await wait(3_000);
    expect(current!.answering?.status).toBe('failed_validation');
    expect(mark()).toBe(c.retrying);
    site = row();
    await wait(5_000);
    expect(mark()).toBe(c.confirmed);
    expect(value()).toContain('Útgáfan frá');
  });

  it('a failed read claims nothing, and is made again', async () => {
    let answers = 0;
    let answer = row();
    const loadSite = vi.fn(async () => {
      if (++answers === 1) throw new Error('offline');
      return row();
    });
    await renderBar({ status: () => answer, changed: true, initialSite: row(), loadSite });
    answer = refused(SENT);
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await wait(3_500);
    expect(answers).toBe(1);
    expect(q('[data-testid="pub-site"] .pub-mark')?.getAttribute('data-tone')).toBe('neutral');
    await wait(5_000);
    expect(mark()).toBe(c.confirmed);
  });

  it('an answer that comes after another request was sent, or the page left, is dropped', async () => {
    let release: (site: PublicationStatusRow) => void = () => undefined;
    const loadSite = vi.fn(() => new Promise<PublicationStatusRow>((resolve) => (release = resolve)));
    let answer = refused();
    await renderBar({ status: () => answer, changed: true, initialSite: retrying, loadSite });
    expect(loadSite).toHaveBeenCalledOnce();
    answer = row({ request_id: SENT, latest_request_id: SENT, status: 'pending', release_number: null, release_status: null });
    await act(async () => void current!.publishNow());
    await act(async () => release(row()));
    await wait(3_000);
    expect(current!.siteRow).toBeNull();
    expect(value()).toBe('');
    // The page gone: the reading ends.
    answer = refused(SENT);
    await wait(3_000);
    const reads = loadSite.mock.calls.length;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => release(retrying));
    await wait(120_000);
    expect(loadSite).toHaveBeenCalledTimes(reads);
  });

  it('a publish that could not be sent leaves the site read again, not unknown', async () => {
    const loadSite = vi.fn(async () => row());
    await renderBar({ status: () => refused(), changed: true, initialSite: row(), loadSite, publish: async () => ({ error: 'error' }) });
    await act(async () => void buttons(t.publish.publish)[0]!.click());
    await wait(3_000);
    expect(loadSite).toHaveBeenCalledOnce();
    expect(mark()).toBe(c.confirmed);
  });
});

// ⌘K finds what the bar offers (editor/entry-actions.ts); the palette itself is ui/__tests__/search-palette.test.tsx.
describe('the actions ⌘K finds', () => {
  const available = () => findActionsOf(['birta', 'forskoða', 'opna á vef', 'afrita slóð', 'saga', 'fela', 'eyða']);
  const findActionsOf = (words: string[]) => words.filter((word) => findActions(word, seen).found.length > 0);
  let seen: EntryActions | null = null;
  function Reader() {
    seen = useOpenEntry();
    return null;
  }
  const withReader = async (setup: Setup) => {
    await act(async () =>
      root.render(
        <>
          <Harness {...setup} />
          <Reader />
        </>,
      ),
    );
    await settle();
  };
  const start = (id: EntryActionId) => act(async () => runEntryAction(id));

  it('are those the bar has now: with nothing to publish no „Birta“, for a single page no „Eyða“', async () => {
    await withReader({ status: () => row() });
    expect(available()).toEqual(['forskoða', 'opna á vef', 'afrita slóð', 'saga', 'fela']);
  });

  it('for an entry never published: no address, no site, nothing to take down', async () => {
    await withReader({ status: () => null, published: false, changed: true, siteUrl: null });
    expect(available()).toEqual(['birta', 'forskoða', 'saga']);
  });

  it('„Birta“ opens „Birting“ and publishes nothing; „Taka af vef“ opens its question and withdraws nothing', async () => {
    const publish = vi.fn(async (): Promise<PublishActionResult> => ({ requestId: SENT }));
    await withReader({ status: () => row(), changed: true, publish });
    await start('publish');
    expect(all('[data-testid="publication-panel"]')).toHaveLength(1);
    expect(publish).not.toHaveBeenCalled();
    await start('unpublish');
    expect(all('[data-testid="publication-panel"]')).toHaveLength(0);
    expect(all('[data-testid="unpublish-dialog"]')).toHaveLength(1);
    // While that question stands, nothing found in the search puts it away.
    expect(available()).toEqual(['opna á vef', 'afrita slóð']);
    await start('history');
    expect(all('[data-testid="unpublish-dialog"]')).toHaveLength(1);
    expect(current!.published).toBe(true);
    expect(current!.publishing).toBe(false);
  });

  it('says that the address was copied, for a moment, and says so when it was not', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));
    await withReader({ status: () => row() });
    await start('copyLink');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(SITE);
    expect(q('[role="alert"]')?.textContent).toBe(t.entries.linkCopied);
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(q('[role="alert"]')).toBeNull();
    writeText.mockRejectedValueOnce(new Error('refused'));
    await start('copyLink');
    expect(q('[role="alert"]')?.textContent).toBe(t.search.linkNotCopied);
    vi.unstubAllGlobals();
  });

  it('go with the entry', async () => {
    await withReader({ status: () => row() });
    await act(async () => root.render(<Reader />));
    expect(seen).toBeNull();
    // Nothing is left to start.
    await start('unpublish');
    expect(all('[data-testid="unpublish-dialog"]')).toHaveLength(0);
  });
});
