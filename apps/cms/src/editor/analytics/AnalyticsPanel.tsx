import 'server-only';
import { t } from '@/i18n/is';
import { loadAnalytics, umamiDateRange, type AnalyticsData, type RangeDays, type Ranked } from '@/lib/analytics/umami';
import { Notice } from '@/ui/Notice';
import { ChartKey, DailyChart } from './DailyChart';
import { changeLine, changePercent, formatCount, periodLine } from './format';

type Props = { websiteId: string; range: RangeDays };

/**
 * The figures of the analytics page, read from Umami for this request (lib/analytics/umami.ts). The
 * page renders it inside a Suspense boundary, so the shell and the sidebar never wait for Umami; a
 * failure, a timeout or a missing setting is said here, in this panel alone.
 */
export async function AnalyticsPanel({ websiteId, range }: Props) {
  const now = new Date();
  const result = await loadAnalytics(websiteId, range, now);
  if (result.status !== 'ok') {
    return (
      <Notice tone={result.status === 'error' ? 'warning' : 'info'} data-testid="analytics-notice">
        {result.status === 'error' ? t.analytics.failed : t.analytics.notConfigured}
      </Notice>
    );
  }
  const { startAt, endAt } = umamiDateRange(range, now);
  return <Figures data={result.data} period={periodLine(startAt, endAt)} />;
}

function Figures({ data, period }: { data: AnalyticsData; period: string }) {
  const metrics = [
    { key: 'visitors', label: t.analytics.visitors },
    { key: 'visits', label: t.analytics.visits },
    { key: 'pageviews', label: t.analytics.pageviews },
  ] as const;
  const quiet = data.totals.pageviews === 0 && data.totals.visitors === 0;
  return (
    <div className="stats" data-testid="analytics-figures">
      <p className="help stats-period">{period}</p>
      {/* The overview: the period's three totals over its days, one panel. */}
      <div className="card stats-overview">
        <ul className="stats-totals">
          {metrics.map(({ key, label }) => (
            <li key={key} className="stats-total">
              <span className="stats-label">{label}</span>
              <span className="stats-value num">{formatCount(data.totals[key])}</span>
              <Change value={data.totals[key]} previous={data.previous[key]} />
            </li>
          ))}
        </ul>
        <section className="stats-chart" aria-labelledby="stats-chart-h">
          <div className="stats-card-head">
            <h2 id="stats-chart-h" className="stats-h">
              {t.analytics.chart}
            </h2>
            {quiet ? null : <ChartKey />}
          </div>
          {quiet ? <p className="stats-empty">{t.analytics.noVisits}</p> : <DailyChart days={data.days} />}
        </section>
      </div>
      <div className="stats-grid">
        <RankedList id="stats-pages" title={t.analytics.pages} column={t.analytics.page} rows={data.pages} empty={t.analytics.noPages} />
        <div className="stats-side">
          <RankedList id="stats-referrers" title={t.analytics.referrers} column={t.analytics.referrer} rows={data.referrers} empty={t.analytics.noReferrers} />
          <section className="card stats-card" aria-labelledby="stats-contacts-h">
            <h2 id="stats-contacts-h" className="stats-h">
              {t.analytics.contacts}
            </h2>
            <dl className="stats-contacts">
              {data.contacts.map(({ event, count }) => (
                <div key={event}>
                  <dt>{t.analytics.contactEvents[event]}</dt>
                  <dd className="num">{formatCount(count)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}

/** A total's change from the period before: the percent in ink, the words after it muted. */
function Change({ value, previous }: { value: number; previous: number }) {
  const percent = changePercent(value, previous);
  if (percent === null) return <span className="stats-change">{changeLine(value, previous)}</span>;
  const [before = '', after = ''] = t.analytics.change.split('{change}');
  return (
    <span className="stats-change">
      {before}
      <b>{percent}</b>
      {after}
    </span>
  );
}

/**
 * Pages or referring sites, by visitors, as Umami ranks them: under each name a thin bar gives its
 * share of the first row's visitors, so the list reads at a glance; paths and hosts in mono, cut to
 * one line with the whole of it in a tooltip.
 */
function RankedList({ id, title, column, rows, empty }: { id: string; title: string; column: string; rows: Ranked[]; empty: string }) {
  const first = Math.max(1, rows[0]?.visitors ?? 0);
  return (
    <section className="card stats-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="stats-h">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="stats-empty">{empty}</p>
      ) : (
        <table className="stats-rank">
          <thead>
            <tr>
              <th scope="col">{column}</th>
              <th scope="col">{t.analytics.visitors}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, visitors }) => (
              <tr key={name}>
                <th scope="row" title={name}>
                  <span className="stats-name mono">{name}</span>
                  <span className="stats-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(1, (visitors / first) * 100)}%` }} />
                  </span>
                </th>
                <td className="num">{formatCount(visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** What the panel shows while Umami answers: the figures' boxes, empty, and a word for a screen reader. */
export function AnalyticsSkeleton() {
  return (
    <div className="stats stats-wait" aria-busy="true" data-testid="analytics-loading">
      <p role="status" className="sr-only">
        {t.analytics.loading}
      </p>
      <p className="stats-period" aria-hidden="true">
        <span className="skel skel-line" />
      </p>
      <div className="card stats-overview" aria-hidden="true">
        <ul className="stats-totals">
          {[0, 1, 2].map((i) => (
            <li key={i} className="stats-total">
              <span className="skel skel-line" />
              <span className="skel skel-value" />
              <span className="skel skel-line" />
            </li>
          ))}
        </ul>
        <div className="stats-chart">
          <span className="skel skel-chart" />
        </div>
      </div>
      <div className="stats-grid" aria-hidden="true">
        <div className="card stats-card">
          <span className="skel skel-list" />
        </div>
        <div className="card stats-card">
          <span className="skel skel-list" />
        </div>
      </div>
    </div>
  );
}
