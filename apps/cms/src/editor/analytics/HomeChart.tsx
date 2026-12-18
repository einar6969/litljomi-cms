'use client';

import { useState } from 'react';
import { t } from '@/i18n/is';
import type { SummaryDay, Totals } from '@/lib/analytics/range';
import { LineChart } from './DailyChart';
import { changeLine, changePercent, chipClass, dayLabel, formatCount } from './format';

type Metric = 'visitors' | 'pageviews';

function Change({ value, previous }: { value: number; previous: number }) {
  const percent = changePercent(value, previous);
  if (percent === null) return <span className="home-change">{changeLine(value, previous)}</span>;
  const [before = '', after = ''] = t.analytics.change.split('{change}');
  return (
    <span className="home-change">
      {before}
      <b className={chipClass(value, previous)}>{percent}</b>
      {after}
    </span>
  );
}

/**
 * The start page's figures and chart (Einar, 2026-12-18): Gestir and Síðuflettingar are a switch of
 * two, and the chart draws the one chosen, this period's line over the period before's, its axis
 * rounded to that figure. Everything comes from the server's one summary (umami.ts `loadSummary`):
 * choosing asks nothing. The chart is „Tölfræði“'s own (`LineChart`), with its tooltip, pointer,
 * touch and keyboard.
 */
export function HomeChart({ days, totals, previous }: { days: SummaryDay[]; totals: Totals; previous: Totals }) {
  const [metric, setMetric] = useState<Metric>('visitors');
  const figures: { key: Metric; label: string }[] = [
    { key: 'visitors', label: t.analytics.visitors },
    { key: 'pageviews', label: t.analytics.pageviews },
  ];
  const now = days.map((d) => (metric === 'visitors' ? d.visitors : d.pageviews));
  const before = days.map((d) => (metric === 'visitors' ? d.prevVisitors : d.prevPageviews));
  const name = metric === 'visitors' ? t.analytics.visitors : t.analytics.pageviews;
  return (
    <>
      <div className="home-figures" role="group" aria-label={t.home.chooseFigure}>
        {figures.map((f) => (
          <button key={f.key} type="button" className="home-figure" aria-pressed={metric === f.key} onClick={() => setMetric(f.key)}>
            <span className="home-figure-l">{f.label}</span>
            <span className="home-figure-n">{formatCount(totals[f.key])}</span>
            <Change value={totals[f.key]} previous={previous[f.key]} />
          </button>
        ))}
      </div>
      <figure className="home-chart">
        <LineChart
          className="chart-home"
          compare
          peak
          dates={days.map((d) => d.date)}
          first={{ name: `${name}, ${t.home.thisPeriod.toLocaleLowerCase('is')}`, values: now, label: () => t.home.thisPeriod }}
          second={{ name: `${name}, ${t.home.previousPeriod.toLocaleLowerCase('is')}`, values: before, label: (i) => `${t.home.previousPeriod} · ${dayLabel(days[i]?.prevDate ?? '')}` }}
          caption={t.home.chartSummary.replace('{figure}', name)}
        />
        <figcaption className="home-legend">
          <span className="home-legend-i home-legend-line">{t.home.thisPeriod}</span>
          <span className="home-legend-i home-legend-prev">{t.home.previousPeriod}</span>
        </figcaption>
      </figure>
    </>
  );
}
