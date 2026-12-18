import Link from 'next/link';
import type { TopPage } from '@/editor/server/top-pages';
import { EntryThumb } from '@/editor/EntryThumb';
import { t } from '@/i18n/is';
import type { Ranked, SummaryDay, SummaryResult } from '@/lib/analytics/range';
import { formatDayMonth } from '@/lib/icelandic-date';
import { changeLine, changePercent, chipClass, formatCount } from './format';

const W = 600;
const H = 180;

/** A round top for the value axis: 5, 10, 20, 50, 100, 200, 500 … at least the largest value. */
export function niceMax(max: number): number {
  if (max <= 5) return 5;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

function line(values: readonly number[], top: number): string {
  const n = values.length;
  return values
    .map((v, i) => {
      const x = n === 1 ? W / 2 : (i * W) / (n - 1);
      const y = H - (v / top) * H;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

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

/** The chart: this period's visitors by day over the period before's, with a value axis and dates. */
function Chart({ days }: { days: readonly SummaryDay[] }) {
  const current = days.map((d) => d.visitors);
  const previous = days.map((d) => d.previous);
  const top = niceMax(Math.max(1, ...current, ...previous));
  const path = line(current, top);
  const peak = current.indexOf(Math.max(...current));
  const ticks = [top, top / 2, 0];
  const dates = [0, 7, 14, 21].filter((i) => i < days.length);
  return (
    <figure className="home-chart" aria-label={t.home.chartSummary}>
      <div className="home-chart-plot">
        <div className="home-chart-y" aria-hidden="true">
          {ticks.map((v) => (
            <span key={v} style={{ top: `${(1 - v / top) * 100}%` }}>
              {formatCount(v)}
            </span>
          ))}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {ticks.map((v) => (
            <line key={v} className={v === 0 ? 'home-chart-base' : 'home-chart-grid'} x1="0" x2={W} y1={H - (v / top) * H} y2={H - (v / top) * H} vectorEffect="non-scaling-stroke" />
          ))}
          <path className="home-chart-fill" d={`${path} L${W} ${H} L0 ${H} Z`} />
          <path className="home-chart-prev" d={line(previous, top)} vectorEffect="non-scaling-stroke" />
          <path className="home-chart-line" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        {current[peak] ? (
          <span className="home-chart-peak" style={{ left: `${days.length > 1 ? (peak / (days.length - 1)) * 100 : 50}%`, top: `${(1 - (current[peak] ?? 0) / top) * 100}%` }} aria-hidden="true">
            <span>{formatCount(current[peak] ?? 0)}</span>
          </span>
        ) : null}
      </div>
      <div className="home-chart-x" aria-hidden="true">
        {dates.map((i) => (
          <span key={i} style={{ left: `${days.length > 1 ? (i / (days.length - 1)) * 100 : 0}%` }}>
            {formatDayMonth(new Date(`${days[i]?.date}T12:00:00Z`))}
          </span>
        ))}
        <span className="home-chart-today">{t.overview.today}</span>
      </div>
      <figcaption className="home-legend">
        <span className="home-legend-i home-legend-line">{t.home.thisPeriod}</span>
        <span className="home-legend-i home-legend-prev">{t.home.previousPeriod}</span>
      </figcaption>
      <div className="sr-only">
      <table>
        <caption>{t.home.chartSummary}</caption>
        <thead>
          <tr>
            <th scope="col">{t.analytics.day}</th>
            <th scope="col">{t.home.thisPeriod}</th>
            <th scope="col">{t.home.previousPeriod}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{formatDayMonth(new Date(`${d.date}T12:00:00Z`))}</th>
              <td>{d.visitors}</td>
              <td>{d.previous}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}

function PageLabel({ page }: { page: TopPage }) {
  if (page.entry) return <>{page.entry.title || t.entries.untitled}</>;
  if (page.path === '/') return <>{t.home.frontPage}</>;
  return <span className="mono">{page.path}</span>;
}

/**
 * The start page's figures (Einar, 2026-12-18): the 30 days' visitors and page views against the
 * period before, the chart, and the most visited pages with the most visited entry featured. It
 * awaits its own promise, streamed in its own boundary, so nothing else on the page waits for Umami.
 * `resolve` matches the pages to published entries (editor/server/top-pages.ts).
 */
export async function HomeCard({ summary, resolve, tenantSlug, analyticsHref }: { summary: Promise<SummaryResult>; resolve: (pages: readonly Ranked[]) => Promise<TopPage[]>; tenantSlug: string; analyticsHref: string }) {
  const result = await summary;
  if (result.status === 'not-configured') return null;
  if (result.status === 'error') {
    return (
      <section className="home-card home-analytics" aria-labelledby="home-analytics-h">
        <div className="home-card-h">
          <h2 id="home-analytics-h">{t.home.analytics}</h2>
        </div>
        <p className="home-empty">{t.home.analyticsFailed}</p>
      </section>
    );
  }
  const { totals, previous, days, pages } = result.data;
  const top = await resolve(pages);
  const featured = top.find((p) => p.entry?.thumb);
  return (
    <>
      <section className="home-card home-analytics" aria-labelledby="home-analytics-h">
        <div className="home-card-h">
          <h2 id="home-analytics-h">{t.home.analytics}</h2>
          <span className="home-muted">{t.home.analyticsRange}</span>
        </div>
        <div className="home-figures">
          <div className="home-figure">
            <span className="home-figure-l">{t.analytics.visitors}</span>
            <span className="home-figure-n">{formatCount(totals.visitors)}</span>
            <Change value={totals.visitors} previous={previous.visitors} />
          </div>
          <div className="home-figure">
            <span className="home-figure-l">{t.analytics.pageviews}</span>
            <span className="home-figure-n home-figure-quiet">{formatCount(totals.pageviews)}</span>
            <Change value={totals.pageviews} previous={previous.pageviews} />
          </div>
        </div>
        <Chart days={days} />
      </section>
      <section className="home-card home-top" aria-labelledby="home-top-h">
        <div className="home-card-h">
          <h2 id="home-top-h">{t.home.top}</h2>
          <Link href={analyticsHref} className="home-more" prefetch={false}>
            {t.home.openAnalytics} →
          </Link>
        </div>
        {featured?.entry ? (
          <Link href={featured.entry.href} className="home-featured" prefetch={false}>
            <EntryThumb tenantSlug={tenantSlug} assetId={featured.entry.thumb} />
            <span className="home-featured-t">
              <span className="home-featured-l">{t.home.featured}</span>
              <span className="home-featured-title">{featured.entry.title || t.entries.untitled}</span>
              <span className="home-featured-n">
                <b>{formatCount(featured.visitors)}</b> {t.home.topUnit}
              </span>
            </span>
          </Link>
        ) : null}
        {top.length === 0 ? (
          <p className="home-empty">{t.home.noPages}</p>
        ) : (
          <ol className="home-ranks">
            {top.map((page, i) => {
              const share = top[0]?.visitors ? Math.max(2, Math.round((page.visitors / top[0].visitors) * 100)) : 0;
              const body = (
                <>
                  <span className="home-rank-n num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="home-rank-t">
                    <span className="home-rank-label">
                      <PageLabel page={page} />
                    </span>
                    <span className="home-rank-bar" aria-hidden="true">
                      <span style={{ width: `${share}%` }} />
                    </span>
                  </span>
                  <span className="home-rank-v num">{formatCount(page.visitors)}</span>
                </>
              );
              return (
                <li key={page.path}>
                  {page.entry ? (
                    <Link href={page.entry.href} className="home-rank" prefetch={false}>
                      {body}
                    </Link>
                  ) : (
                    <span className="home-rank">{body}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </>
  );
}

/** What the figures' place shows while Umami answers: the card's frame, with placeholders of its size. */
export function HomeCardLoading() {
  return (
    <>
      <section className="home-card home-analytics" aria-busy="true" aria-label={t.home.analyticsLoading}>
        <div className="home-card-h">
          <h2>{t.home.analytics}</h2>
          <span className="home-muted">{t.home.analyticsRange}</span>
        </div>
        <div className="home-figures">
          <span className="home-ph home-ph-fig" />
          <span className="home-ph home-ph-fig" />
        </div>
        <span className="home-ph home-ph-chart" />
      </section>
      <section className="home-card home-top" aria-busy="true">
        <div className="home-card-h">
          <h2>{t.home.top}</h2>
        </div>
        <span className="home-ph home-ph-row" />
        <span className="home-ph home-ph-row" />
        <span className="home-ph home-ph-row" />
      </section>
    </>
  );
}
