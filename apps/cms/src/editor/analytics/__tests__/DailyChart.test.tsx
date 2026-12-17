import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DailyChart } from '../DailyChart';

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
