import Link from 'next/link';
import type { TopPage } from '@/editor/server/top-pages';
import { EntryThumb } from '@/editor/EntryThumb';
import { t } from '@/i18n/is';
import type { Ranked, SummaryResult } from '@/lib/analytics/range';
import { formatCount, periodLine } from './format';
import { HomeChart } from './HomeChart';

function PageLabel({ page }: { page: TopPage }) {
  if (page.entry) return <>{page.entry.title || t.entries.untitled}</>;
  if (page.path === '/') return <>{t.home.frontPage}</>;
  return <span className="mono">{page.path}</span>;
}

/**
 * The start page's figures (Einar, 2026-12-18): the 30 days' visitors and page views against the
 * period before, switchable in the chart (`HomeChart`, the one client part), a link to „Tölfræði“,
 * and the most visited pages with the most visited entry with a picture featured. It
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
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  return (
    <>
      <section className="home-card home-analytics" aria-labelledby="home-analytics-h">
        <div className="home-card-h">
          <div className="home-card-t">
            <h2 id="home-analytics-h">{t.home.analytics}</h2>
            <span className="home-muted">
              {t.home.analyticsRange}
              {first && last ? ` · ${periodLine(Date.parse(`${first}T12:00:00Z`), Date.parse(`${last}T12:00:00Z`))}` : ''}
            </span>
          </div>
          <Link href={analyticsHref} className="home-more" prefetch={false}>
            {t.home.openAnalytics} →
          </Link>
        </div>
        <HomeChart days={days} totals={totals} previous={previous} />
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
          {/* The loaded card's heading block, so nothing moves when the figures come; the dates come with them. */}
          <div className="home-card-t">
            <h2>{t.home.analytics}</h2>
            <span className="home-muted">{t.home.analyticsRange}</span>
          </div>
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
