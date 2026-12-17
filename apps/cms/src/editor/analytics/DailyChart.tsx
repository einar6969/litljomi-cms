import { t } from '@/i18n/is';
import type { Day } from '@/lib/analytics/umami';
import { dayLabel, formatCount } from './format';

/** The chart's height in its own units; it stretches to the card's width. */
const HEIGHT = 100;

/**
 * Visitors and page views per day, as bars: a day's page views in grey with its visitors in ink over
 * them, as Umami draws them. Inline SVG, no library. The drawing is hidden from a screen reader,
 * which reads the same figures as a table; a pointer finds each day's figures in its tooltip.
 */
export function DailyChart({ days }: { days: Day[] }) {
  const top = Math.max(1, ...days.map((d) => Math.max(d.pageviews, d.visitors)));
  const bar = (value: number) => (value / top) * HEIGHT;
  const width = days.length * 10;
  const middle = days[Math.floor((days.length - 1) / 2)];
  return (
    <div className="chart">
      <div className="chart-legend" aria-hidden="true">
        <span>
          <i className="chart-key chart-key-v" />
          {t.analytics.visitors}
        </span>
        <span>
          <i className="chart-key chart-key-pv" />
          {t.analytics.pageviews}
        </span>
      </div>
      <div className="chart-plot">
        <span className="chart-top num" aria-hidden="true">
          {formatCount(top)}
        </span>
        <svg className="chart-svg" viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <line className="chart-grid" x1="0" x2={width} y1="0.5" y2="0.5" vectorEffect="non-scaling-stroke" />
          {days.map((d, i) => (
            <g key={d.date}>
              <title>{`${dayLabel(d.date)}: ${t.analytics.visitors} ${formatCount(d.visitors)}, ${t.analytics.pageviews} ${formatCount(d.pageviews)}`}</title>
              <rect className="chart-hit" x={i * 10} y="0" width="10" height={HEIGHT} />
              <rect className="chart-pv" x={i * 10 + 1.5} y={HEIGHT - bar(d.pageviews)} width="7" height={bar(d.pageviews)} />
              <rect className="chart-v" x={i * 10 + 1.5} y={HEIGHT - bar(d.visitors)} width="7" height={bar(d.visitors)} />
            </g>
          ))}
          <line className="chart-base" x1="0" x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="chart-x help" aria-hidden="true">
        <span>{dayLabel(days[0]!.date)}</span>
        {days.length > 2 && middle ? <span>{dayLabel(middle.date)}</span> : null}
        <span>{dayLabel(days[days.length - 1]!.date)}</span>
      </div>
      {/* A table sizes to its rows whatever its own height, so the hiding is on a box around it. */}
      <div className="sr-only">
        <table>
          <caption>{t.analytics.chartTable}</caption>
          <thead>
            <tr>
              <th scope="col">{t.analytics.day}</th>
              <th scope="col">{t.analytics.visitors}</th>
              <th scope="col">{t.analytics.pageviews}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <th scope="row">{dayLabel(d.date)}</th>
                <td>{formatCount(d.visitors)}</td>
                <td>{formatCount(d.pageviews)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
