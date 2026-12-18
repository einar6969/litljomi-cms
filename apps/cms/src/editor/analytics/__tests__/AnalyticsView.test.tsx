// @vitest-environment jsdom
// „Tölfræði“'s view: what it shows while figures are read, which range's figures it shows, what it
// asks for and when, and what it forgets (decision 101).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { umamiDateRange, windowDates, type AnalyticsResult, type RangeDays } from '@/lib/analytics/range';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The tabs as plain buttons: a click is the Link's client-side navigation, which the view takes over.
vi.mock('@/editor/StatusTabs', () => ({
  StatusTabs: ({ tabs }: { tabs: { label: string; href: string; current: boolean; pending?: boolean; onNavigate: () => void; onIntent: () => void }[] }) => (
    <nav>
      {tabs.map((tab) => (
        <button
          key={tab.href}
          type="button"
          data-href={tab.href}
          aria-current={tab.current ? 'true' : undefined}
          data-pending={tab.pending ? 'true' : undefined}
          onClick={tab.onNavigate}
          onFocus={tab.onIntent}
          onPointerEnter={tab.onIntent}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  ),
}));

const reloadPage = vi.hoisted(() => vi.fn());
vi.mock('../reload', () => ({ reloadPage }));

const { AnalyticsView } = await import('../AnalyticsView');
const { announceSignOut } = await import('../../unsaved');
const { FRESH_MS } = await import('../store');
const { PENDING_MS } = await import('../AnalyticsView');
const { periodLine } = await import('../format');

// 2026-12-17 14:30 in Reykjavík.
const NOW = Date.UTC(2026, 11, 17, 14, 30);
/** A range's figures, its visitors a number that says which range they are: 7 → 707, 30 → 3.030, 90 → 9.090. */
const figures = (range: RangeDays, visitors = range * 101): AnalyticsResult => {
  const { startAt, endAt } = umamiDateRange(range, new Date(NOW));
  return {
    status: 'ok',
    data: {
      range,
      totals: { visitors, visits: 1, pageviews: 2 },
      previous: { visitors: 1, visits: 1, pageviews: 1 },
      days: windowDates(startAt, endAt).map((date) => ({ date, visitors: 1, pageviews: 2 })),
      pages: [{ name: '/', visitors: 3 }],
      referrers: [{ name: 'google.com', visitors: 2 }],
      contacts: [
        { event: 'form-submit', count: 0 },
        { event: 'tel-click', count: 0 },
        { event: 'mailto-click', count: 0 },
      ],
    },
  };
};

type Asked = { range: number; signal: AbortSignal; answer: (result: AnalyticsResult | number) => Promise<void> };
let asked: Asked[];
let clock: number;
let container: HTMLDivElement;
let root: Root;
let watch: MutationObserver;
/** What the DOM showed, commit by commit: figures under another period's tab or dates, and whether a placeholder was drawn after figures were. */
let seen: { mismatch: string[]; placeholderAfterFigures: boolean; figuresShown: boolean };
const idleCallback = vi.fn();

beforeEach(() => {
  clock = NOW;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  asked = [];
  window.history.replaceState(null, '', '/t/acme/analytics');
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (input: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const request: Asked = {
            range: Number(new URL(input, 'http://localhost').searchParams.get('dagar')),
            signal: init.signal!,
            answer: async (result) => {
              await act(async () => resolve(typeof result === 'number' ? new Response('{}', { status: result }) : Response.json(result)));
            },
          };
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          expect(input).toBe(`/t/acme/analytics/data?dagar=${request.range}`);
          asked.push(request);
        }),
    ),
  );
  vi.stubGlobal('requestIdleCallback', idleCallback);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  seen = { mismatch: [], placeholderAfterFigures: false, figuresShown: false };
  watch = new MutationObserver(check);
  watch.observe(container, { subtree: true, childList: true, characterData: true, attributes: true });
});

/** The range whose figures a total of visitors names (`figures`): 707, 3.030 or 3.100, 9.090. */
const RANGE_OF: Record<string, number> = { '707': 7, '3.030': 30, '3.100': 30, '9.090': 90 };
/** The figures shown are always those of the tab in force, under that period's dates. */
function check() {
  const current = Number(container.querySelector('[aria-current="true"]')?.getAttribute('data-href')?.split('=')[1]);
  const value = container.querySelector('.stats-value .stats-in')?.textContent;
  const dates = container.querySelector('.stats-period > span')?.textContent ?? '';
  if (container.querySelector('.ph') && seen.figuresShown) seen.placeholderAfterFigures = true;
  if (!value) return;
  seen.figuresShown = true;
  const range = RANGE_OF[value];
  const { startAt, endAt } = umamiDateRange(current as RangeDays, new Date(Date.now()));
  if (range !== current || dates !== periodLine(startAt, endAt)) seen.mismatch.push(`${value} under ${current} (${dates})`);
}

afterEach(async () => {
  check();
  watch.disconnect();
  expect(seen.mismatch).toEqual([]);
  await act(async () => root.unmount());
  vi.useRealTimers();
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Renders the view with the server's request for `range`, and returns how to answer it. */
async function open(range: RangeDays = 30) {
  let resolve!: (result: AnalyticsResult) => void;
  const result = new Promise<AnalyticsResult>((r) => (resolve = r));
  await act(async () => root.render(<AnalyticsView tenantSlug="acme" initialRange={range} result={result} requestedAt={NOW} />));
  return (answer: AnalyticsResult) => act(async () => resolve(answer));
}

const stats = () => container.querySelector<HTMLElement>('[data-testid="analytics"]')!;
const text = () => stats().textContent ?? '';
const tab = (days: number) => container.querySelector<HTMLButtonElement>(`[data-href="/t/acme/analytics?dagar=${days}"]`)!;
const click = (days: number) => act(async () => tab(days).click());
const pending = (days: number) => tab(days).dataset.pending === 'true';
/** Lets `ms` pass on the view's timers (the tests that use it fake them). */
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('AnalyticsView', () => {
  it("draws the frame and each figure's placeholder while the server's request runs, and asks nothing itself", async () => {
    await open(30);
    expect(stats().dataset.state).toBe('loading');
    expect(stats().getAttribute('aria-busy')).toBe('true');
    expect(text()).toContain('Sæki tölfræði…');
    expect(text()).toContain('17. nóv. – 17. des. 2026');
    expect(container.querySelectorAll('.stats-value .ph')).toHaveLength(3);
    expect(container.querySelector('.chart-wait')).not.toBeNull();
    expect(tab(30).getAttribute('aria-current')).toBe('true');
    expect(asked).toEqual([]);
  });

  it("shows the server's figures when they come, under their own dates", async () => {
    const answer = await open(30);
    await answer(figures(30));
    expect(stats().dataset.state).toBe('ok');
    expect(stats().hasAttribute('aria-busy')).toBe(false);
    expect(text()).toContain('3.030');
    expect(container.querySelector('.ph')).toBeNull();
    expect(container.querySelector('.chart-svg')).not.toBeNull();
  });

  it('keeps the period in view, its tab, dates and address, while an unread one is read, and shows the new one whole when it comes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    expect(tab(30).getAttribute('aria-current')).toBe('true');
    expect(pending(7)).toBe(true);
    expect(stats().dataset.state).toBe('ok');
    expect(stats().getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Sæki tölfræði…');
    expect(text()).toContain('3.030');
    expect(text()).toContain('17. nóv. – 17. des. 2026');
    expect(window.location.search).toBe('');
    expect(asked.map((a) => a.range)).toEqual([7]);
    await wait(PENDING_MS - 50);
    await asked[0]!.answer(figures(7));
    expect(tab(7).getAttribute('aria-current')).toBe('true');
    expect(pending(7)).toBe(false);
    expect(stats().dataset.state).toBe('ok');
    expect(stats().hasAttribute('aria-busy')).toBe(false);
    expect(text()).toContain('707');
    expect(text()).toContain('10. des. – 17. des. 2026');
    expect(window.location.pathname + window.location.search).toBe('/t/acme/analytics?dagar=7');
    // No placeholder was drawn between the two.
    expect(seen.placeholderAfterFigures).toBe(false);
    // A held period shows at once, and asks nothing.
    await click(30);
    expect(tab(30).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('3.030');
    expect(asked).toHaveLength(1);
  });

  it("shows the new period's placeholders once its figures have taken PENDING_MS, never the figures before them; then its own", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = await open(30);
    await answer(figures(30));
    await click(90);
    await wait(PENDING_MS - 1);
    expect(tab(30).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('3.030');
    await wait(1);
    expect(tab(90).getAttribute('aria-current')).toBe('true');
    expect(pending(90)).toBe(false);
    expect(stats().dataset.state).toBe('loading');
    expect(container.querySelectorAll('.stats-value .ph')).toHaveLength(3);
    expect(text()).not.toContain('3.030');
    expect(text()).toContain('18. sep. – 17. des. 2026');
    expect(window.location.search).toBe('?dagar=90');
    // Placeholders after figures: they shimmer at once, the wait already being over.
    expect(stats().hasAttribute('data-first')).toBe(false);
    await asked[0]!.answer(figures(90));
    expect(stats().dataset.state).toBe('ok');
    expect(text()).toContain('9.090');
  });

  it('holds back the placeholders\' shimmer on a first read only', async () => {
    const answer = await open(30);
    expect(stats().hasAttribute('data-first')).toBe(true);
    await answer(figures(30));
    expect(stats().hasAttribute('data-first')).toBe(false);
  });

  it('changes period at once while the one in view is still being read: there are no figures to keep', async () => {
    await open(30);
    await click(7);
    expect(tab(7).getAttribute('aria-current')).toBe('true');
    expect(stats().dataset.state).toBe('loading');
    expect(text()).toContain('10. des. – 17. des. 2026');
    expect(asked.map((a) => a.range)).toEqual([7]);
  });

  it('follows an address brought back from history that names another period than the render', async () => {
    window.history.replaceState(null, '', '/t/acme/analytics?dagar=7');
    await open(30);
    expect(tab(7).getAttribute('aria-current')).toBe('true');
    expect(asked.map((a) => a.range)).toEqual([7]);
  });

  it('never lets a late answer overwrite the range in view', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await click(90);
    expect(pending(7)).toBe(false);
    expect(pending(90)).toBe(true);
    const [seven, ninety] = asked;
    await ninety!.answer(figures(90));
    await seven!.answer(figures(7));
    await wait(PENDING_MS * 2);
    expect(tab(90).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('9.090');
    expect(text()).not.toContain('707');
  });

  it('gives up a period chosen, still unread, when the one in view is chosen again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await click(30);
    expect(pending(7)).toBe(false);
    await wait(PENDING_MS * 2);
    expect(tab(30).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('3.030');
  });

  it("says a failure in the figures' place, keeps the frame, and asks again only when the range is chosen again", async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await asked[0]!.answer(500);
    expect(tab(7).getAttribute('aria-current')).toBe('true');
    expect(container.querySelector('[data-testid="analytics-notice"]')?.textContent).toBe('Ekki tókst að sækja tölfræðina. Reyndu aftur eftir smástund.');
    expect(container.querySelector('nav')).not.toBeNull();
    expect(text()).toContain('10. des. – 17. des. 2026');
    await click(7);
    expect(asked).toHaveLength(2);
    expect(stats().dataset.state).toBe('loading');
  });

  it('reads an expired session (401) as a failure', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(90);
    await asked[0]!.answer(401);
    expect(stats().dataset.state).toBe('error');
  });

  it('shows stale figures of the range chosen with „Uppfæri…“ beside the dates, then the new ones, and never on fresh ones', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await asked[0]!.answer(figures(7));
    expect(text()).not.toContain('Uppfæri…');
    clock = NOW + FRESH_MS;
    await click(30);
    expect(stats().dataset.state).toBe('refreshing');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Uppfæri…');
    expect(text()).toContain('3.030');
    expect(asked.map((a) => a.range)).toEqual([7, 30]);
    await asked[1]!.answer(figures(30, 3100));
    expect(stats().dataset.state).toBe('ok');
    expect(text()).toContain('3.100');
    expect(text()).not.toContain('Uppfæri…');
  });

  it('refuses figures answered for another range than the one asked', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await asked[0]!.answer(figures(90));
    expect(stats().dataset.state).toBe('error');
    expect(text()).not.toContain('9.090');
  });

  it('says when the figures are not connected', async () => {
    const answer = await open(30);
    await answer({ status: 'not-configured' });
    expect(container.querySelector('[data-testid="analytics-notice"]')?.textContent).toBe('Tölfræðin er ekki tengd enn.');
  });

  it('reads no other period on its own, idle or not: only what the editor points at or chooses', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = await open(30);
    await answer(figures(30));
    await wait(60_000);
    expect(idleCallback).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it('reads a period when the pointer or the focus comes to its tab, once, and the click joins that read', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await act(async () => tab(90).dispatchEvent(new Event('pointerover', { bubbles: true })));
    await act(async () => tab(90).focus());
    await act(async () => tab(90).blur());
    await act(async () => tab(90).focus());
    expect(asked.map((a) => a.range)).toEqual([90]);
    await click(90);
    expect(asked).toHaveLength(1);
    await asked[0]!.answer(figures(90));
    expect(tab(90).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('9.090');
  });

  it('reads nothing on intent while the period in view is still being read', async () => {
    await open(30);
    await act(async () => tab(7).focus());
    expect(asked).toEqual([]);
  });

  it('cancels what is under way when it is left, and forgets everything', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    const request = asked[0]!;
    await act(async () => root.unmount());
    expect(request.signal.aborted).toBe(true);
    root = createRoot(container);
    await open(30);
    expect(stats().dataset.state).toBe('loading');
  });

  it('forgets every range it holds and loads the page again when the browser signs out, in this tab or another', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await asked[0]!.answer(figures(7));
    expect(text()).toContain('707');
    reloadPage.mockClear();
    // announceSignOut runs this tab's listeners, as the broadcast from another tab does.
    await act(async () => announceSignOut());
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(stats().dataset.state).toBe('loading');
    expect(text()).not.toContain('707');
    await click(30);
    expect(text()).not.toContain('3.030');
    expect(asked).toHaveLength(1);
  });
});
