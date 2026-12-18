import { t } from '@/i18n/is';
import type { Day } from '@/lib/analytics/range';
import { dayLabel, formatCount } from './format';
import { dateTicks, valueScale } from './scale';

/** The drawing's own units: a day is STEP wide, the plot HEIGHT high; it stretches to the card. */
const STEP = 10;
const HEIGHT = 100;

/**
 * Visitors and page views per day, on the same axes and never added up: the visitors as an ink line
 * over a faint ground, the page views as a quieter grey line. Inline SVG, no library. The axes'
 * numbers and dates are HTML, placed by percent, so the stretched drawing never distorts them. A
 * pointer finds each day's figures in its tooltip, with a guide and the day's points; a screen
 * reader reads the same figures as a table.
 */
export function DailyChart({ days }: { days: Day[] }) {
  const { top, ticks } = valueScale(Math.max(...days.map((d) => Math.max(d.pageviews, d.visitors))));
  const last = Math.max(1, days.length - 1);
  const width = last * STEP;
  const x = (i: number) => (days.length === 1 ? width / 2 : i * STEP);
  const y = (value: number) => HEIGHT - (value / top) * HEIGHT;
  const line = (pick: (d: Day) => number) => days.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(pick(d))}`).join('');
  const visitors = line((d) => d.visitors);
  return (
    <div className={days.length <= 8 ? 'chart chart-few' : 'chart'}>
      <div className="chart-plot">
        <div className="chart-y num" aria-hidden="true">
          {/* The widest number, unseen, sets the column's width; the others are placed on their lines. */}
          <span className="chart-y-size">{formatCount(top)}</span>
          {ticks.map((v) => (
            <span key={v} style={{ top: `${(1 - v / top) * 100}%` }}>
              {formatCount(v)}
            </span>
          ))}
        </div>
        <svg className="chart-svg" viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="chart-fade" x1="0" x2="0" y1="0" y2="1">
              <stop className="chart-fade-top" offset="0" />
              <stop className="chart-fade-end" offset="1" />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <line key={v} className={v === 0 ? 'chart-base' : 'chart-grid'} x1="0" x2={width} y1={y(v)} y2={y(v)} vectorEffect="non-scaling-stroke" />
          ))}
          <path className="chart-area" d={`${visitors}L${x(days.length - 1)},${HEIGHT}L${x(0)},${HEIGHT}Z`} />
          <path className="chart-pv" d={line((d) => d.pageviews)} vectorEffect="non-scaling-stroke" />
          <path className="chart-v" d={visitors} vectorEffect="non-scaling-stroke" />
          {days.map((d, i) => (
            <g key={d.date} className="chart-day">
              <title>{`${dayLabel(d.date)}: ${t.analytics.visitors} ${formatCount(d.visitors)}, ${t.analytics.pageviews} ${formatCount(d.pageviews)}`}</title>
              <rect className="chart-hit" x={Math.max(0, x(i) - STEP / 2)} y="0" width={Math.min(width, x(i) + STEP / 2) - Math.max(0, x(i) - STEP / 2)} height={HEIGHT} />
              <line className="chart-guide" x1={x(i)} x2={x(i)} y1="0" y2={HEIGHT} vectorEffect="non-scaling-stroke" />
              {/* A zero-length stroke with round caps: a dot the stretched drawing can't flatten. */}
              <path className="chart-dot chart-dot-pv" d={`M${x(i)},${y(d.pageviews)}h0`} vectorEffect="non-scaling-stroke" />
              <path className="chart-dot chart-dot-v" d={`M${x(i)},${y(d.visitors)}h0`} vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
        <DateAxis dates={days.map((d) => d.date)} />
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

/** The chart's key, beside its heading: which line is which. */
export function ChartKey() {
  return (
    <div className="chart-key" aria-hidden="true">
      <span>
        <i className="chart-swatch chart-swatch-v" />
        {t.analytics.visitors}
      </span>
      <span>
        <i className="chart-swatch chart-swatch-pv" />
        {t.analytics.pageviews}
      </span>
    </div>
  );
}

/**
 * The dates under the chart, a week apart counted back from today (`dateTicks`), placed by percent
 * as the drawing's days are. Known from the range alone, so the placeholder shows the same ones.
 */
function DateAxis({ dates }: { dates: string[] }) {
  const named = dateTicks(dates.length);
  const last = Math.max(1, dates.length - 1);
  return (
    <div className="chart-x" aria-hidden="true">
      {named.map((i, n) => (
        <span
          key={i}
          // Below 600 px every other date steps aside, counted from today's.
          className={[i === 0 ? 'chart-x-first' : i === dates.length - 1 ? 'chart-x-last' : '', (named.length - 1 - n) % 2 ? 'chart-x-alt' : ''].filter(Boolean).join(' ') || undefined}
          style={{ left: `${dates.length === 1 ? 50 : (i / last) * 100}%` }}
        >
          {dayLabel(dates[i]!)}
        </span>
      ))}
    </div>
  );
}

// The placeholder's line: a slow, even wave, the same for every range, so it can't be read as figures.
const WAVE = 'M0,64C10,62 16,50 27,51S44,63 56,58S76,42 88,45S97,52 100,50';

/**
 * The chart while its figures are on their way: the chart's own frame (its gridlines, its base and
 * the range's dates) with a faint dashed wave in place of the lines, which a slow glint travels
 * along, and no values on the axis. Nothing in it is a figure. With reduced motion the wave is still.
 * `sizer` is the widest value label expected (that of figures already held), so the frame's columns
 * don't move when the figures come.
 */
export function ChartPlaceholder({ dates, sizer }: { dates: string[]; sizer: string }) {
  return (
    <div className={dates.length <= 8 ? 'chart chart-few chart-wait' : 'chart chart-wait'} aria-hidden="true">
      <div className="chart-plot">
        <div className="chart-y num">
          <span className="chart-y-size">{sizer}</span>
        </div>
        <svg className="chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id="chart-glint-fill" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id="chart-glint" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
              <rect className="chart-glint" x="-40" y="0" width="40" height="100" fill="url(#chart-glint-fill)" />
            </mask>
          </defs>
          {[0, 25, 50, 75].map((y) => (
            <line key={y} className="chart-grid" x1="0" x2="100" y1={y} y2={y} vectorEffect="non-scaling-stroke" />
          ))}
          <line className="chart-base" x1="0" x2="100" y1="100" y2="100" vectorEffect="non-scaling-stroke" />
          <path className="chart-wait-line" d={WAVE} vectorEffect="non-scaling-stroke" />
          <path className="chart-wait-glow" d={WAVE} mask="url(#chart-glint)" vectorEffect="non-scaling-stroke" />
        </svg>
        <DateAxis dates={dates} />
      </div>
    </div>
  );
}
