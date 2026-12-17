import 'server-only';
import { t } from '@/i18n/is';
import { loadAnalytics, umamiDateRange, type AnalyticsData, type RangeDays, type Ranked } from '@/lib/analytics/umami';
import { Notice } from '@/ui/Notice';
import { DailyChart } from './DailyChart';
import { changeLine, formatCount, periodLine } from './format';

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
  return (
    <div className="stats" data-testid="analytics-figures">
      <p className="help stats-period">{period}</p>
      <ul className="stats-totals">
        {metrics.map(({ key, label }) => (
          <li key={key} className="card stats-total">
            <span className="stats-label">{label}</span>
            <span className="stats-value num">{formatCount(data.totals[key])}</span>
            <span className="help">{changeLine(data.totals[key], data.previous[key])}</span>
          </li>
        ))}
      </ul>
      <section className="card stats-card" aria-labelledby="stats-chart-h">
        <h2 id="stats-chart-h" className="stats-h">
          {t.analytics.chart}
        </h2>
        {data.totals.pageviews === 0 && data.totals.visitors === 0 ? <p className="stats-empty">{t.analytics.noVisits}</p> : <DailyChart days={data.days} />}
      </section>
      <div className="stats-grid">
        <RankedTable id="stats-pages" title={t.analytics.pages} column={t.analytics.page} rows={data.pages} empty={t.analytics.noPages} />
        <RankedTable id="stats-referrers" title={t.analytics.referrers} column={t.analytics.referrer} rows={data.referrers} empty={t.analytics.noReferrers} />
        <section className="card stats-card" aria-labelledby="stats-contacts-h">
          <h2 id="stats-contacts-h" className="stats-h">
            {t.analytics.contacts}
          </h2>
          <table className="stats-tbl">
            <thead className="sr-only">
              <tr>
                <th scope="col">{t.analytics.contacts}</th>
                <th scope="col">{t.analytics.count}</th>
              </tr>
            </thead>
            <tbody>
              {data.contacts.map(({ event, count }) => (
                <tr key={event}>
                  <th scope="row">{t.analytics.contactEvents[event]}</th>
                  <td className="num">{formatCount(count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

/** Pages or referring sites, by visitors, as Umami ranks them; paths and hosts in mono. */
function RankedTable({ id, title, column, rows, empty }: { id: string; title: string; column: string; rows: Ranked[]; empty: string }) {
  return (
    <section className="card stats-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="stats-h">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="stats-empty">{empty}</p>
      ) : (
        <table className="stats-tbl">
          <thead>
            <tr>
              <th scope="col">{column}</th>
              <th scope="col">{t.analytics.visitors}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, visitors }) => (
              <tr key={name}>
                <th scope="row" className="mono">
                  {name}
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
      <ul className="stats-totals" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <li key={i} className="card stats-total">
            <span className="skel skel-line" />
            <span className="skel skel-value" />
            <span className="skel skel-line" />
          </li>
        ))}
      </ul>
      <div className="card stats-card" aria-hidden="true">
        <span className="skel skel-chart" />
      </div>
    </div>
  );
}
