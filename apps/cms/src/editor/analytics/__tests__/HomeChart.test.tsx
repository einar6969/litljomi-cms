// @vitest-environment jsdom
// The start page's figures and chart (HomeChart): Gestir and Síðuflettingar a switch of two that
// redraws the chart from the server's summary with no request, the axis rounded to the figure
// chosen, and a tooltip that names both periods, each by its own day.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { SummaryDay } from '@/lib/analytics/range';
import { HomeChart } from '../HomeChart';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const day = (n: number): SummaryDay => ({
  date: `2026-12-${String(n).padStart(2, '0')}`,
  prevDate: `2026-11-${String(n).padStart(2, '0')}`,
  visitors: n,
  pageviews: n * 30,
  prevVisitors: n + 1,
  prevPageviews: n * 3,
});
const DAYS = Array.from({ length: 10 }, (_, i) => day(i + 1));
const TOTALS = { visitors: 55, visits: 60, pageviews: 1650 };
const PREVIOUS = { visitors: 50, visits: 55, pageviews: 1800 };

let container: HTMLDivElement;
let root: Root;
const fetchSpy = vi.fn();

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  fetchSpy.mockReset();
});

const render = () => act(() => root.render(<HomeChart days={DAYS} totals={TOTALS} previous={PREVIOUS} />));
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>('.home-figure')];
const axisTop = () => container.querySelector('.chart-y-size')!.textContent;
const tableRow = (i: number) => [...container.querySelectorAll('tbody tr')[i]!.querySelectorAll('td')].map((td) => td.textContent);

describe('HomeChart', () => {
  it('starts on Gestir, pressed, with the other figure a button too', () => {
    render();
    expect(buttons().map((b) => [b.querySelector('.home-figure-l')!.textContent, b.getAttribute('aria-pressed')])).toEqual([
      [t.analytics.visitors, 'true'],
      [t.analytics.pageviews, 'false'],
    ]);
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe(t.home.chooseFigure);
    expect(tableRow(0)).toEqual(['1', '2']);
    expect(container.querySelector('caption')!.textContent).toBe(t.home.chartSummary.replace('{figure}', t.analytics.visitors));
  });

  it('switches to Síðuflettingar at once, its axis rounded to it, and asks nothing', () => {
    render();
    const visitorsTop = axisTop();
    act(() => buttons()[1]!.click());
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(tableRow(0)).toEqual(['30', '3']);
    expect(axisTop()).not.toBe(visitorsTop);
    expect(container.querySelector('caption')!.textContent).toBe(t.home.chartSummary.replace('{figure}', t.analytics.pageviews));
    act(() => buttons()[0]!.click());
    expect(tableRow(0)).toEqual(['1', '2']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("names both periods in the tooltip, the period before by its own day, and moves by day from the keyboard", () => {
    render();
    const plot = container.querySelector<HTMLElement>('[role="slider"]')!;
    act(() => plot.focus());
    act(() => plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
    const rows = [...container.querySelectorAll('.chart-tip-row')].map((r) => [r.querySelector('span')!.textContent, r.querySelector('b')!.textContent]);
    expect(rows).toEqual([
      [t.home.thisPeriod, '1'],
      [`${t.home.previousPeriod} · 1. nóv.`, '2'],
    ]);
    expect(plot.getAttribute('aria-valuetext')).toBe(`1. des.: ${t.home.thisPeriod} 1, ${t.home.previousPeriod} · 1. nóv. 2`);
    act(() => plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(plot.getAttribute('aria-valuenow')).toBe('1');
    expect(container.querySelector('.chart-hover')!.hasAttribute('data-on')).toBe(true);
    expect(container.querySelector('.chart-peak')!.hasAttribute('data-off')).toBe(true);
  });

  it('marks the dashed comparison and the peak of this period', () => {
    render();
    expect(container.querySelector('.chart')!.className).toContain('chart-compare');
    expect(container.querySelector('.chart-peak')!.textContent).toBe('10');
  });
});
