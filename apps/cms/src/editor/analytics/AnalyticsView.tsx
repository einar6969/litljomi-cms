'use client';

import { useEffect, useLayoutEffect, useReducer, useState, type ReactNode } from 'react';
import { StatusTabs } from '@/editor/StatusTabs';
import { t } from '@/i18n/is';
import { DAY_MS, parseRange, RANGE_DAYS, umamiDateRange, windowDates, type AnalyticsData, type AnalyticsResult, type Day, type RangeDays, type Source, type ShownEvents } from '@/lib/analytics/range';
import { HelpLink } from '@/ui/HelpLink';
import { InfoTip } from '@/ui/InfoTip';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { onSignOut } from '../unsaved';
import { ChartKey, ChartPlaceholder, DailyChart } from './DailyChart';
import { fetchRange } from './fetch-range';
import { reloadPage } from './reload';
import { changeLine, changePercent, chipClass, formatCount, periodLine } from './format';
import { pageLines, sourceLines, type Line } from './lines';
import { valueScale } from './scale';
import { createAnalyticsStore, type AnalyticsStore } from './store';

type Props = {
  tenantSlug: string;
  /** The range the page was rendered with (`?dagar=`). */
  initialRange: RangeDays;
  /** The server's request for that range, started when the page was asked for and not awaited, so the frame shows at once (lib/analytics/umami.ts). */
  result: Promise<AnalyticsResult>;
  /** When the server started it (ms since the epoch): the figures count as that old, and the dates are that day's until the editor chooses. */
  requestedAt: number;
  /** The card of counted events: the three contact actions, or the events the tenant's module names (editor/analytics/events.ts). */
  counted: ShownEvents;
};

/** How many rows a list holds at most (umami.ts cuts each to 10): the placeholder's rows before anything is held. */
const TOP = 10;

/**
 * How long a period chosen may take to read before the view turns to it with placeholders. Until
 * then the period in view stays as it is, so a read of the usual length (about 0.3 s, 2026-12-18)
 * goes straight from one period's figures to the next. stats.css holds a first read's shimmer back
 * as long.
 */
export const PENDING_MS = 400;

/**
 * „Tölfræði“'s periods and figures (decision 100), in the page's frame. Everything that doesn't
 * depend on the figures (the tabs, the period's dates, the labels, the headings, the chart's frame
 * and dates, the lists' column headings) is drawn at once and stays mounted while the editor
 * changes the period; only the figures wait, each in a placeholder of its own size.
 *
 * Choosing a period shows its own figures from the view's store: at once when they are held (with
 * „Uppfæri…“ while stale ones are read again). One not held is read, and the period in view stays,
 * its own tab marked and its own dates, with the chosen tab marked as pending, until the figures
 * come; if they take longer than PENDING_MS, the view turns to the chosen period with placeholders.
 * The tab, the address (`replaceState`, no request to the page), the dates and the figures change
 * together, so the figures of one period are never shown under another. The store lives and dies
 * with this view (editor/analytics/store.ts); the page keys the view by tenant.
 *
 * Nothing is read ahead on its own: a period is read when the pointer or the focus comes to its tab,
 * unless the period in view is still being read, and a click joins that read.
 */
export function AnalyticsView({ tenantSlug, initialRange, result, requestedAt, counted }: Props) {
  const [store] = useState<AnalyticsStore>(() =>
    createAnalyticsStore({
      fetcher: (range, signal) => fetchRange(tenantSlug, range, signal),
    }),
  );
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [selected, setSelected] = useState(initialRange);
  // A period chosen whose figures are being read, while the one in view stays.
  const [pending, setPending] = useState<RangeDays | null>(null);
  // Today, for the dates of a period whose figures aren't held: the server's until the editor chooses.
  const [today, setToday] = useState(requestedAt);
  // A new render of the page (the same address asked for again) brings a new request: follow it.
  const [rendered, setRendered] = useState(result);
  if (rendered !== result) {
    setRendered(result);
    setSelected(initialRange);
    setPending(null);
    setToday(requestedAt);
  }

  useEffect(() => {
    store.open();
    const off = store.subscribe(changed);
    return () => {
      off();
      store.close();
    };
    // Runs once per mounted view (keyed by tenant), when `selected` is still `initialRange`, which
    // the seed effect below reads; under StrictMode's double run the seed runs again after it.
  }, [store]);

  // A sign-out in this or another tab of the browser (decision 101.1): forget every period held,
  // and load the page again, so the server, not the held figures, decides what the tab may show.
  useEffect(
    () =>
      onSignOut(() => {
        store.close();
        setPending(null);
        changed();
        reloadPage();
      }),
    [store],
  );

  useEffect(() => {
    void store.seed(initialRange, result, requestedAt);
  }, [store, result, initialRange, requestedAt]);

  // A page brought back from the browser's history may hold the period of its first render under
  // an address that names another (the address changes in place): the address wins.
  useEffect(() => {
    const asked = parseRange(new URLSearchParams(window.location.search).get('dagar'));
    // The address already names it, so the view follows at once rather than waiting as a click does.
    if (asked !== initialRange) {
      store.select(asked);
      show(asked);
    }
    // Once per render of the page, as its request says.
  }, [result]);

  // The pending period's figures have come (or failed): turn to it before the browser paints.
  useLayoutEffect(() => {
    if (pending !== null && store.view(pending).state !== 'loading') show(pending);
  });
  // They are taking long: turn to it with placeholders.
  useEffect(() => {
    if (pending === null) return;
    const timer = window.setTimeout(() => show(pending), PENDING_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);

  const href = (range: RangeDays) => `/t/${encodeURIComponent(tenantSlug)}/analytics?dagar=${range}`;
  /** Turns the view to `range`: its tab, its address, its dates and its figures, together. */
  function show(range: RangeDays) {
    setPending(null);
    setSelected(range);
    setToday(Date.now());
    window.history.replaceState(null, '', href(range));
  }
  function choose(range: RangeDays) {
    store.select(range);
    // Stay on the period in view while the chosen one is read, but only when it has figures to keep
    // (not while it loads or shows a notice).
    if (range !== selected && store.view(range).state === 'loading' && store.view(selected).state === 'ok') setPending(range);
    else show(range);
  }
  // Read a period on the way to its tab, unless a period chosen is still being read.
  const intend = (range: RangeDays) => {
    if (!store.busy(selected) && (pending === null || !store.busy(pending))) void store.prefetch(range);
  };

  const view = store.view(selected);
  const data = view.state === 'ok' ? view.data : null;
  const window_ = data ? windowOf(data, today) : umamiDateRange(selected, new Date(today));
  const dates = data ? data.days.map((d) => d.date) : windowDates(window_.startAt, window_.endAt);
  const state = view.state === 'ok' && view.refreshing ? 'refreshing' : view.state;
  const reading = state === 'loading' || pending !== null;
  const held = store.latest();
  const tabs = RANGE_DAYS.map((days) => ({
    label: t.analytics.days.replace('{n}', String(days)),
    href: href(days),
    current: days === selected,
    pending: days === pending,
    onNavigate: () => choose(days),
    onIntent: () => intend(days),
  }));

  return (
    <>
      <PageHeader title={t.analytics.title} actions={<StatusTabs label={t.analytics.ranges} tabs={tabs} joined />}>
        <p className="lede">
          {t.analytics.lede} <HelpLink topic="analytics" />
        </p>
      </PageHeader>
      {/* `data-tip-bounds`: the totals' (i) tooltips keep inside the figures' column. `data-first`: nothing read yet, so the placeholders' shimmer waits (stats.css). */}
      <div
        className="stats"
        data-tip-bounds
        data-testid="analytics"
        data-state={state}
        data-first={held ? undefined : ''}
        aria-busy={reading || state === 'refreshing' || undefined}
      >
        <p className="help stats-period">
          <span>{periodLine(window_.startAt, window_.endAt)}</span>
          {/* Always there, so what it says is announced: the read under way, quietly. */}
          <span role="status" className="stats-status">
            {reading ? <span className="sr-only">{t.analytics.loading}</span> : null}
            {state === 'refreshing' ? (
              <span className="stats-refresh">
                <span className="stats-refresh-dot" aria-hidden="true" />
                {t.analytics.refreshing}
              </span>
            ) : null}
          </span>
        </p>
        {view.state === 'error' || view.state === 'not-configured' ? (
          <Notice tone={view.state === 'error' ? 'warning' : 'info'} data-testid="analytics-notice">
            {view.state === 'error' ? t.analytics.failed : t.analytics.notConfigured}
          </Notice>
        ) : (
          <Board counted={counted} data={data} range={selected} dates={dates} held={held} />
        )}
      </div>
    </>
  );
}

/** The window the figures were read for, from their own days, so the dates shown are always theirs. */
function windowOf(data: AnalyticsData, today: number): { startAt: number; endAt: number } {
  const first = data.days[0]?.date;
  const last = data.days.at(-1)?.date;
  if (!first || !last) return umamiDateRange(data.range, new Date(today));
  return {
    startAt: Date.parse(`${first}T00:00:00Z`),
    endAt: Date.parse(`${last}T00:00:00Z`) + DAY_MS - 1,
  };
}

const METRICS = [
  { key: 'visitors', label: t.analytics.visitors },
  { key: 'visits', label: t.analytics.visits },
  { key: 'pageviews', label: t.analytics.pageviews },
] as const;

/** A placeholder for one figure, its own size; never a figure. */
const Wait = ({ className }: { className: string }) => <span className={`ph ${className}`} aria-hidden="true" />;

/**
 * The overview and the lists, filled when the period's figures come: until then each figure is a
 * placeholder of its size, and the rest is drawn as it will be. `held`: figures of any period
 * already read, whose list lengths and widest value give the placeholders their size.
 */
function Board({ data, range, dates, held, counted }: { data: AnalyticsData | null; range: RangeDays; dates: string[]; held: AnalyticsData | null; counted: ShownEvents }) {
  const quiet = data !== null && data.totals.pageviews === 0 && data.totals.visitors === 0;
  const sizer = held ? formatCount(valueScale(Math.max(0, ...held.days.map((d) => Math.max(d.pageviews, d.visitors)))).top) : '00';
  // The lists in plain words (ST-05): a page by its entry's title, a referring site by its service's name.
  const pages = data ? pageLines(data.pages) : null;
  const sources = data ? sourceLines(sourcesOf(data)) : null;
  // A service's name over several hosts has no figure of its own: the (i) beside the heading says why.
  const grouped = sources?.some((line) => line.level === 'group') ?? false;
  return (
    <>
      {/* The overview: the period's three totals over its days, one panel; an (i) beside each total's name says what it counts. */}
      <div className="card stats-overview">
        <ul className="stats-totals">
          {METRICS.map(({ key, label }) => (
            <li key={key} className="stats-total">
              <span className="stats-label">
                {label}
                <InfoTip label={t.analytics.about.replace('{metric}', label)}>{t.analytics.explain[key]}</InfoTip>
              </span>
              <span className="stats-value num">{data ? <span className="stats-in">{formatCount(data.totals[key])}</span> : <Wait className="ph-value" />}</span>
              {data ? (
                <Change value={data.totals[key]} previous={data.previous[key]} />
              ) : (
                <span className="stats-change">
                  <Wait className="ph-change" />
                </span>
              )}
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
          {quiet ? (
            <p className="stats-empty">{t.analytics.noVisits}</p>
          ) : (
            <ChartSwap
              shown={{
                key: `${range}:${data ? 'data' : 'wait'}`,
                days: data?.days ?? null,
                dates,
                sizer,
              }}
            />
          )}
        </section>
      </div>
      <div className="stats-grid">
        <RankedList id="stats-pages" title={t.analytics.pages} column={t.analytics.page} rows={pages} wait={held?.pages.length || TOP} empty={t.analytics.noPages} />
        <div className="stats-side">
          <RankedList
            id="stats-referrers"
            title={t.analytics.referrers}
            about={grouped ? <InfoTip label={t.analytics.groupedAbout}>{t.analytics.groupedExplain}</InfoTip> : null}
            column={t.analytics.referrer}
            rows={sources}
            wait={(held ? sourceLines(sourcesOf(held)).length : 0) || TOP}
            empty={t.analytics.noReferrers}
          />
          <section className="card stats-card" aria-labelledby="stats-contacts-h">
            <h2 id="stats-contacts-h" className="stats-h">
              {counted.heading}
            </h2>
            <dl className="stats-contacts">
              {counted.events.map(({ event, label }) => {
                const count = data?.contacts.find((c) => c.event === event)?.count;
                return (
                  <div key={event}>
                    <dt>{label}</dt>
                    {/* A period that is read and has no count for this row (a view left open while the module's events changed) says so; only an unread period waits. */}
                    <dd className="num">{data === null ? <Wait className="ph-contact" /> : <span className="stats-in">{count === undefined ? '–' : formatCount(count)}</span>}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}

/**
 * A period's referring sites as the list draws them. Figures answered by a server from before the
 * hosts were gathered (a deploy under an open page) have none: each host is then its own row, as it was.
 */
const sourcesOf = (data: AnalyticsData): Source[] =>
  Array.isArray(data.sources) ? data.sources : (data.referrers ?? []).map((host) => ({ service: null, hosts: [host], visitors: host.visitors }));

type Shown = {
  key: string;
  days: Day[] | null;
  dates: string[];
  sizer: string;
};

/**
 * The chart, or its placeholder, crossfading into the next when the period or its state changes:
 * the one going out fades over the one coming in, in the same place, and is then removed. New
 * figures of the same period are drawn in place. With reduced motion, the change is at once.
 */
function ChartSwap({ shown }: { shown: Shown }) {
  const [current, setCurrent] = useState(shown);
  const [leaving, setLeaving] = useState<Shown | null>(null);
  // The first drawing is there from the start; only what replaces it fades in.
  const [swapped, setSwapped] = useState(false);
  if (current.key !== shown.key) {
    // Between two placeholders only the dates change; nothing to fade.
    setLeaving(current.days || shown.days ? current : null);
    setCurrent(shown);
    setSwapped(true);
  } else if (current.days !== shown.days || current.dates !== shown.dates || current.sizer !== shown.sizer) {
    setCurrent(shown);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), 400);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const draw = (s: Shown): ReactNode => (s.days ? <DailyChart days={s.days} /> : <ChartPlaceholder dates={s.dates} sizer={s.sizer} />);
  return (
    <div className="chart-stack">
      {leaving ? (
        <div key={`out:${leaving.key}`} className="chart-layer chart-out" aria-hidden="true" inert onAnimationEnd={() => setLeaving(null)}>
          {draw(leaving)}
        </div>
      ) : null}
      <div key={current.key} className={swapped ? 'chart-layer chart-in' : 'chart-layer'}>
        {draw(current)}
      </div>
    </div>
  );
}

/** A total's change from the period before: the percent as a chip (pale green up, pale red down), the words after it muted. */
function Change({ value, previous }: { value: number; previous: number }) {
  const percent = changePercent(value, previous);
  if (percent === null) {
    return (
      <span className="stats-change">
        <span className="stats-in">{changeLine(value, previous)}</span>
      </span>
    );
  }
  const [before = '', after = ''] = t.analytics.change.split('{change}');
  return (
    <span className="stats-change">
      <span className="stats-in">
        {before}
        <b className={chipClass(value, previous)}>{percent}</b>
        {after}
      </span>
    </span>
  );
}

// The placeholder rows' name widths, so they read as names of different lengths, not as figures.
const NAME_WIDTHS = [72, 54, 63, 45, 58, 38, 50, 66, 42, 56];

/**
 * Pages or referring sites, by visitors, as Umami ranks them (lines.ts says what each row is called):
 * under each name a thin bar gives its share of the list's largest figure, so the list reads at a
 * glance; titles and services' names as text, paths and hosts in mono, each cut to one line with the
 * address or host behind it in a tooltip. A service with several hosts is its name alone, with no
 * figure and no bar, over its hosts, each with the figure Umami gave it: nothing is added up
 * (lib/analytics/sources.ts). `about`: an (i) beside the heading. `rows` null: on their way, so
 * `wait` placeholder rows of the rows' own height under the real column headings.
 */
function RankedList({ id, title, about, column, rows, wait, empty }: { id: string; title: string; about?: ReactNode; column: string; rows: Line[] | null; wait: number; empty: string }) {
  const first = Math.max(1, ...(rows ?? []).map((row) => row.visitors ?? 0));
  return (
    <section className="card stats-card" aria-labelledby={`${id}-h`}>
      <div className="stats-h-row">
        <h2 id={`${id}-h`} className="stats-h">
          {title}
        </h2>
        {about}
      </div>
      {rows !== null && rows.length === 0 ? (
        <p className="stats-empty">
          <span className="stats-in">{empty}</span>
        </p>
      ) : (
        <table className="stats-rank">
          <thead>
            <tr>
              <th scope="col">{column}</th>
              <th scope="col">{t.analytics.visitors}</th>
            </tr>
          </thead>
          {rows === null ? (
            <tbody aria-hidden="true">
              {Array.from({ length: wait }, (_, i) => (
                <tr key={`wait-${i}`}>
                  <th scope="row">
                    <span className="stats-name mono">
                      <span
                        className="ph ph-name"
                        style={{
                          width: `${NAME_WIDTHS[i % NAME_WIDTHS.length]}%`,
                        }}
                      />
                    </span>
                    <span className="stats-bar" />
                  </th>
                  <td>
                    <Wait className="ph-count" />
                  </td>
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {rows.map(({ key, name, mono, tip, visitors, level, of }) =>
                visitors === null ? (
                  // A service's name over its hosts: no figure of its own, so no bar and no number.
                  <tr key={key} className="stats-in stats-group">
                    <th colSpan={2}>
                      <span className="stats-name">{name}</span>
                    </th>
                  </tr>
                ) : (
                  <tr key={key} className={level === 'host' ? 'stats-in stats-host' : 'stats-in'}>
                    <th scope="row" title={tip}>
                      <span className={mono ? 'stats-name mono' : 'stats-name'}>
                        {of ? <span className="sr-only">{of}: </span> : null}
                        {name}
                      </span>
                      <span className="stats-bar" aria-hidden="true">
                        <span
                          style={{
                            width: `${Math.max(1, (visitors / first) * 100)}%`,
                          }}
                        />
                      </span>
                    </th>
                    <td className="num">{formatCount(visitors)}</td>
                  </tr>
                ),
              )}
            </tbody>
          )}
        </table>
      )}
    </section>
  );
}
