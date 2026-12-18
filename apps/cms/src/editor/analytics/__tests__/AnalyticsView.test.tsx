// @vitest-environment jsdom
// „Tölfræði“'s view: what it shows while figures are read, which range's figures it shows, what it
// asks for and when, and what it forgets (decision 101).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { umamiDateRange, windowDates, type AnalyticsResult, type DetailsResult, type RangeDays, type SummaryResult } from '@/lib/analytics/range';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The tabs as plain buttons: a click is the Link's client-side navigation, which the view takes over.
vi.mock('@/editor/StatusTabs', () => ({
  StatusTabs: ({ tabs }: { tabs: { label: string; href: string; current: boolean; onNavigate: () => void; onIntent: () => void }[] }) => (
    <nav>
      {tabs.map((tab) => (
        <button key={tab.href} type="button" data-href={tab.href} aria-current={tab.current ? 'true' : undefined} onClick={tab.onNavigate} onFocus={tab.onIntent}>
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
let idle: (() => void)[];
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  clock = NOW;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  asked = [];
  idle = [];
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
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => (idle.push(callback), idle.length));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Renders the view with the server's request for `range`, and returns how to answer it: both parts, or each. */
async function open(range: RangeDays = 30) {
  let first!: (result: SummaryResult) => void;
  let rest!: (result: DetailsResult) => void;
  const summary = new Promise<SummaryResult>((resolve) => (first = resolve));
  const details = new Promise<DetailsResult>((resolve) => (rest = resolve));
  await act(async () => root.render(<AnalyticsView tenantSlug="acme" initialRange={range} summary={summary} details={details} requestedAt={NOW} />));
  const answer = async (result: AnalyticsResult) =>
    act(async () => {
      if (result.status !== 'ok') {
        first(result);
        rest(result);
        return;
      }
      const { pages, referrers, contacts, ...overview } = result.data;
      first({ status: 'ok', data: overview });
      rest({ status: 'ok', data: { pages, referrers, contacts } });
    });
  return Object.assign(answer, {
    summary: (result: SummaryResult) => act(async () => first(result)),
    details: (result: DetailsResult) => act(async () => rest(result)),
  });
}

const stats = () => container.querySelector<HTMLElement>('[data-testid="analytics"]')!;
const text = () => stats().textContent ?? '';
const tab = (days: number) => container.querySelector<HTMLButtonElement>(`[data-href="/t/acme/analytics?dagar=${days}"]`)!;
const click = (days: number) => act(async () => tab(days).click());
const runIdle = () => act(async () => idle.shift()?.());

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

  it("fills the overview when the server's summary is in, and the lists when the details are", async () => {
    const answer = await open(30);
    const whole = figures(30);
    if (whole.status !== 'ok') throw new Error();
    const { pages, referrers, contacts, ...overview } = whole.data;
    await answer.summary({ status: 'ok', data: overview });
    expect(stats().dataset.state).toBe('summary');
    expect(stats().getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('.stats-value')?.textContent).toBe('3.030');
    expect(container.querySelector('.chart-svg')).not.toBeNull();
    expect(container.querySelectorAll('.stats-rank .ph-name').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.stats-contacts .ph')).toHaveLength(3);
    await answer.details({ status: 'ok', data: { pages, referrers, contacts } });
    expect(stats().dataset.state).toBe('ok');
    expect(container.querySelector('.ph')).toBeNull();
    expect(text()).toContain('google.com');
  });

  it("keeps the overview and says the failure in the lists' place when only the details fail", async () => {
    const answer = await open(30);
    const whole = figures(30);
    if (whole.status !== 'ok') throw new Error();
    const { pages: _p, referrers: _r, contacts: _c, ...overview } = whole.data;
    await answer.summary({ status: 'ok', data: overview });
    await answer.details({ status: 'error' });
    expect(stats().dataset.state).toBe('error');
    expect(container.querySelector('.stats-value')?.textContent).toBe('3.030');
    expect(container.querySelector('.stats-grid')).toBeNull();
    expect(container.querySelector('[data-testid="analytics-notice"]')?.textContent).toBe('Ekki tókst að sækja tölfræðina. Reyndu aftur eftir smástund.');
  });

  it('shows placeholders, never the figures in view, for a range not yet held; then its own; and a held range at once', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    expect(window.location.pathname + window.location.search).toBe('/t/acme/analytics?dagar=7');
    expect(tab(7).getAttribute('aria-current')).toBe('true');
    expect(stats().dataset.state).toBe('loading');
    expect(text()).not.toContain('3.030');
    expect(text()).toContain('10. des. – 17. des. 2026');
    expect(asked.map((a) => a.range)).toEqual([7]);
    await asked[0]!.answer(figures(7));
    expect(text()).toContain('707');
    await click(30);
    expect(stats().dataset.state).toBe('ok');
    expect(text()).toContain('3.030');
    expect(asked).toHaveLength(1);
  });

  it('never lets a late answer overwrite the range in view', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await click(90);
    const [seven, ninety] = asked;
    await ninety!.answer(figures(90));
    await seven!.answer(figures(7));
    expect(tab(90).getAttribute('aria-current')).toBe('true');
    expect(text()).toContain('9.090');
    expect(text()).not.toContain('707');
  });

  it("says a failure in the figures' place, keeps the frame, and asks again only when the range is chosen again", async () => {
    const answer = await open(30);
    await answer(figures(30));
    await click(7);
    await asked[0]!.answer(500);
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

  it('reads the other ranges after the first, one at a time and only when the browser is idle', async () => {
    const answer = await open(30);
    expect(idle).toHaveLength(0);
    await answer(figures(30));
    expect(asked).toHaveLength(0);
    await runIdle();
    expect(asked.map((a) => a.range)).toEqual([7]);
    expect(idle).toHaveLength(0);
    await asked[0]!.answer(figures(7));
    await runIdle();
    expect(asked.map((a) => a.range)).toEqual([7, 90]);
    await asked[1]!.answer(figures(90));
    // All held and fresh: choosing any of them asks nothing and shows no placeholder.
    for (const days of [90, 7, 30] as const) {
      await click(days);
      expect(stats().dataset.state).toBe('ok');
    }
    expect(asked).toHaveLength(2);
  });

  it('reads nothing ahead after a failure, nor while the page is hidden', async () => {
    let answer = await open(30);
    await answer({ status: 'error' });
    expect(idle).toHaveLength(0);
    await act(async () => root.unmount());
    root = createRoot(container);
    answer = await open(30);
    await answer(figures(30));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await runIdle();
    expect(asked).toEqual([]);
  });

  it('reads a range early when its tab is about to be chosen, once', async () => {
    const answer = await open(30);
    await answer(figures(30));
    await act(async () => tab(90).focus());
    await act(async () => tab(90).blur());
    await act(async () => tab(90).focus());
    expect(asked.map((a) => a.range)).toEqual([90]);
    await click(90);
    expect(asked).toHaveLength(1);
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
  });
});
