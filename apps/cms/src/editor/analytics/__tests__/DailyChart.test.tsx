// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DailyChart } from '../DailyChart';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const days = [
  { date: '2026-12-16', visitors: 10, pageviews: 30 },
  { date: '2026-12-17', visitors: 5, pageviews: 20 },
];
const path = (html: string, cls: string) => new RegExp(`class="${cls}" d="([^"]+)"`).exec(html)?.[1];

describe('DailyChart', () => {
  it('draws visitors and page views as two lines on the same scale, never one on top of the other', () => {
    const html = renderToStaticMarkup(<DailyChart days={days} />);
    // A scale of 0 to 30, a 100 high: 10 visitors at a third of the height, 30 page views at the top.
    expect(path(html, 'chart-v')).toBe(`M0,${100 - (10 / 30) * 100}L10,${100 - (5 / 30) * 100}`);
    expect(path(html, 'chart-pv')).toBe(`M0,0L10,${100 - (20 / 30) * 100}`);
  });

  it('gives a screen reader the same figures as a table', () => {
    const html = renderToStaticMarkup(<DailyChart days={days} />);
    expect(html).toContain('<caption>Gestir og síðuflettingar á dag</caption>');
    expect(html).toContain('<th scope="row">17. des.</th><td>5</td><td>20</td>');
  });
});

describe("DailyChart's tooltip", () => {
  // A week: 11.–17. des. 2026, the 17th a Thursday. The scale's top is 40.
  const week = [10, 12, 9, 14, 20, 16, 5].map((visitors, i) => ({ date: `2026-12-${11 + i}`, visitors, pageviews: visitors * 2 }));
  let root: Root | undefined;

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function render(days = week) {
    const mounted = createRoot(document.body.appendChild(document.createElement('div')));
    root = mounted;
    await act(async () => mounted.render(<DailyChart days={days} />));
    // jsdom lays nothing out: the plot is 600 px wide from x = 100, the tooltip 160 px.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { left: 100, top: 0, width: 600, height: 220, right: 700, bottom: 220, x: 100, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('chart-tip') ? 160 : 600;
    });
  }

  const plot = () => document.querySelector<HTMLElement>('[role="slider"]')!;
  const hover = () => document.querySelector<HTMLElement>('.chart-hover')!;
  const tip = () => document.querySelector<HTMLElement>('.chart-tip')!;
  const shown = () => hover().hasAttribute('data-on');
  const key = (k: string) => act(async () => void plot().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
  function pointer(type: string, clientX: number, pointerType = 'mouse', target: EventTarget = plot()) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, relatedTarget: type === 'pointerover' ? document.body : null });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    return act(async () => void target.dispatchEvent(event));
  }

  it('has no native tooltips: no <title>, and the day is a slider a keyboard and a screen reader can use', async () => {
    const html = renderToStaticMarkup(<DailyChart days={week} />);
    expect(html).not.toContain('<title>');
    expect(html).not.toContain(' title=');
    await render();
    expect(plot().tabIndex).toBe(0);
    expect(plot().getAttribute('aria-label')).toBe('Dagur');
    expect(plot().getAttribute('aria-valuemin')).toBe('0');
    expect(plot().getAttribute('aria-valuemax')).toBe('6');
    expect(plot().getAttribute('aria-valuenow')).toBe('6');
    expect(plot().getAttribute('aria-valuetext')).toBe('17. des.: Gestir 5, Síðuflettingar 10');
    expect(hover().getAttribute('aria-hidden')).toBe('true');
    expect(shown()).toBe(false);
  });

  it('shows the day under a mouse: its date in Icelandic, each series with its own mark and figure, a guide and its points', async () => {
    await render();
    // 100 px into the plot of six steps of 100 px: the second day, 12. des.
    await pointer('pointerover', 200);
    await pointer('pointermove', 200);
    expect(shown()).toBe(true);
    expect(tip().querySelector('.chart-tip-date')?.textContent).toBe('Laugardagur 12. des. 2026');
    const rows = [...tip().querySelectorAll('.chart-tip-row')].map((row) => [row.querySelector('i')?.className, row.textContent]);
    expect(rows).toEqual([
      ['chart-tip-mark chart-tip-mark-v', 'Gestir12'],
      ['chart-tip-mark chart-tip-mark-pv', 'Síðuflettingar24'],
    ]);
    expect(hover().style.getPropertyValue('--x')).toBe(`${(1 / 6) * 100}%`);
    // Points on their values, on the scale of 0 to 40.
    expect(hover().querySelector<HTMLElement>('.chart-point-v')!.style.top).toBe(`${(1 - 12 / 40) * 100}%`);
    expect(hover().querySelector<HTMLElement>('.chart-point-pv')!.style.top).toBe(`${(1 - 24 / 40) * 100}%`);
    expect(plot().getAttribute('aria-valuenow')).toBe('1');
    // Right of the guide: 100 px + 12 px.
    expect(tip().style.transform).toBe('translateX(112px)');
    await pointer('pointerout', 200);
    expect(shown()).toBe(false);
  });

  it('turns to the left of the guide near the right edge, and stays inside the plot', async () => {
    await render();
    await pointer('pointerover', 690);
    await pointer('pointermove', 690);
    expect(tip().querySelector('.chart-tip-date')?.textContent).toBe('Fimmtudagur 17. des. 2026');
    // The last day is at 600 px: 600 − 12 − 160.
    expect(tip().style.transform).toBe('translateX(428px)');
    await pointer('pointermove', 100);
    expect(tip().style.transform).toBe('translateX(12px)');
  });

  it('follows a finger that taps and drags across, and keeps the day after the finger lifts until a tap elsewhere', async () => {
    await render();
    await pointer('pointerover', 400, 'touch');
    await pointer('pointerdown', 400, 'touch');
    expect(plot().getAttribute('aria-valuenow')).toBe('3');
    expect(shown()).toBe(true);
    await pointer('pointermove', 500, 'touch');
    expect(plot().getAttribute('aria-valuenow')).toBe('4');
    await pointer('pointerup', 500, 'touch');
    await pointer('pointerout', 500, 'touch');
    expect(shown()).toBe(true);
    await pointer('pointerdown', 0, 'touch', document.body);
    expect(shown()).toBe(false);
  });

  it('moves by day with the arrow keys from the last day, Home and End to the ends, and Escape hides it', async () => {
    await render();
    await act(async () => plot().focus());
    expect(shown()).toBe(true);
    expect(tip().querySelector('.chart-tip-date')?.textContent).toBe('Fimmtudagur 17. des. 2026');
    await key('ArrowLeft');
    expect(plot().getAttribute('aria-valuenow')).toBe('5');
    expect(plot().getAttribute('aria-valuetext')).toBe('16. des.: Gestir 16, Síðuflettingar 32');
    await key('Home');
    expect(plot().getAttribute('aria-valuenow')).toBe('0');
    await key('ArrowLeft');
    expect(plot().getAttribute('aria-valuenow')).toBe('0');
    await key('End');
    expect(plot().getAttribute('aria-valuenow')).toBe('6');
    await key('ArrowRight');
    expect(plot().getAttribute('aria-valuenow')).toBe('6');
    await key('Escape');
    expect(shown()).toBe(false);
    await key('ArrowLeft');
    expect(shown()).toBe(true);
    await act(async () => plot().blur());
    expect(shown()).toBe(false);
  });

  it('shows a single day in the middle', async () => {
    await render([{ date: '2026-12-17', visitors: 3, pageviews: 4 }]);
    await pointer('pointerover', 650);
    await pointer('pointermove', 650);
    expect(hover().style.getPropertyValue('--x')).toBe('50%');
    expect(tip().textContent).toContain('Gestir3');
  });
});
