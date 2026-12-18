"use client";

import { useEffect, useReducer, useState, type ReactNode } from "react";
import { StatusTabs } from "@/editor/StatusTabs";
import { t } from "@/i18n/is";
import {
  CONTACT_EVENTS,
  DAY_MS,
  parseRange,
  RANGE_DAYS,
  umamiDateRange,
  windowDates,
  type Day,
  type Details,
  type DetailsResult,
  type RangeDays,
  type Ranked,
  type Summary,
  type SummaryResult,
} from "@/lib/analytics/range";
import { Notice } from "@/ui/Notice";
import { ChartKey, ChartPlaceholder, DailyChart } from "./DailyChart";
import { fetchRange } from "./fetch-range";
import { changeLine, changePercent, formatCount, periodLine } from "./format";
import { valueScale } from "./scale";
import {
  createAnalyticsStore,
  prefetchInTurn,
  type AnalyticsStore,
} from "./store";

type Props = {
  tenantSlug: string;
  /** The range the page was rendered with (`?dagar=`). */
  initialRange: RangeDays;
  /**
   * The server's request for that range, started when the page was asked for and not awaited, so
   * the frame shows at once: the overview's figures first, then the lists' (lib/analytics/umami.ts).
   */
  summary: Promise<SummaryResult>;
  details: Promise<DetailsResult>;
  /** When the server started it (ms since the epoch): the figures count as that old, and the dates are that day's until the editor chooses. */
  requestedAt: number;
};

/** How many rows a list holds at most (umami.ts asks for 10): the placeholder's rows before anything is held. */
const TOP = 10;

/**
 * „Tölfræði“'s periods and figures (decision 100), in the page's frame. Everything that doesn't
 * depend on the figures (the tabs, the period's dates, the labels, the headings, the chart's frame
 * and dates, the lists' column headings) is drawn at once and stays mounted while the editor
 * changes the period; only the figures wait, each in a placeholder of its own size.
 *
 * Choosing a period changes the address in place (`replaceState`, no request to the page) and
 * shows the period's own figures from the view's store: at once when they are fresh, with
 * „Uppfæri…“ while stale ones are refreshed, or as placeholders while they are read. The figures of
 * one period are never shown under another. The store lives and dies with this view
 * (editor/analytics/store.ts); the page keys the view by tenant.
 *
 * After the first period's figures arrive, the other two are read one at a time when the browser is
 * idle, and a period is read early when the pointer or the focus comes to its tab.
 */
export function AnalyticsView({
  tenantSlug,
  initialRange,
  summary,
  details,
  requestedAt,
}: Props) {
  const [store] = useState<AnalyticsStore>(() =>
    createAnalyticsStore({
      fetcher: (range, signal) => fetchRange(tenantSlug, range, signal),
    }),
  );
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [selected, setSelected] = useState(initialRange);
  // Today, for the dates of a period whose figures aren't held: the server's until the editor chooses.
  const [today, setToday] = useState(requestedAt);
  // A new render of the page (the same address asked for again) brings a new request: follow it.
  const [rendered, setRendered] = useState(summary);
  if (rendered !== summary) {
    setRendered(summary);
    setSelected(initialRange);
    setToday(requestedAt);
  }

  useEffect(() => {
    store.open();
    const off = store.subscribe(changed);
    return () => {
      off();
      store.close();
    };
  }, [store]);

  useEffect(() => {
    let gone = false;
    void store
      .seed(initialRange, { summary, details }, requestedAt)
      .then((ok) => {
        if (!ok || gone) return;
        void prefetchInTurn(
          RANGE_DAYS.filter((range) => range !== initialRange),
          (range) => store.prefetch(range),
          () => whenIdle(() => gone),
        );
      });
    return () => {
      gone = true;
    };
  }, [store, summary, details, initialRange, requestedAt]);

  // A page brought back from the browser's history may hold the period of its first render under
  // an address that names another (the address changes in place): the address wins.
  useEffect(() => {
    const asked = parseRange(
      new URLSearchParams(window.location.search).get("dagar"),
    );
    if (asked !== initialRange) choose(asked);
    // Once per render of the page, as its request says.
  }, [summary]);

  const href = (range: RangeDays) =>
    `/t/${encodeURIComponent(tenantSlug)}/tolfraedi?dagar=${range}`;
  function choose(range: RangeDays) {
    setSelected(range);
    setToday(Date.now());
    store.select(range);
    window.history.replaceState(null, "", href(range));
  }
  // Read a period early on the way to its tab, unless the period in view is still being read.
  const intend = (range: RangeDays) => {
    if (!store.busy(selected)) void store.prefetch(range);
  };

  const view = store.view(selected);
  // The overview's figures, and the lists': both of the range in view, or none.
  const overview =
    view.state === "ok"
      ? view.data
      : view.state === "loading" || view.state === "error"
        ? view.summary
        : null;
  const lists = view.state === "ok" ? view.data : null;
  const window_ = overview
    ? windowOf(overview)
    : umamiDateRange(selected, new Date(today));
  const dates = overview
    ? overview.days.map((d) => d.date)
    : windowDates(window_.startAt, window_.endAt);
  const state =
    view.state === "ok"
      ? view.refreshing
        ? "refreshing"
        : "ok"
      : view.state === "loading" && overview
        ? "summary"
        : view.state;
  const tabs = RANGE_DAYS.map((days) => ({
    label: t.analytics.days.replace("{n}", String(days)),
    href: href(days),
    current: days === selected,
    onNavigate: () => choose(days),
    onIntent: () => intend(days),
  }));

  return (
    <>
      <div className="list-bar">
        <StatusTabs label={t.analytics.ranges} tabs={tabs} />
      </div>
      <div
        className="stats"
        data-testid="analytics"
        data-state={state}
        aria-busy={
          state === "loading" ||
          state === "summary" ||
          state === "refreshing" ||
          undefined
        }
      >
        <p className="help stats-period">
          <span>{periodLine(window_.startAt, window_.endAt)}</span>
          {/* Always there, so what it says is announced: the read under way, quietly. */}
          <span role="status" className="stats-status">
            {state === "loading" || state === "summary" ? (
              <span className="sr-only">{t.analytics.loading}</span>
            ) : null}
            {state === "refreshing" ? (
              <span className="stats-refresh">
                <span className="stats-refresh-dot" aria-hidden="true" />
                {t.analytics.refreshing}
              </span>
            ) : null}
          </span>
        </p>
        {(view.state === "error" && !overview) ||
        view.state === "not-configured" ? (
          <Notice
            tone={view.state === "error" ? "warning" : "info"}
            data-testid="analytics-notice"
          >
            {view.state === "error"
              ? t.analytics.failed
              : t.analytics.notConfigured}
          </Notice>
        ) : (
          <Board
            overview={overview}
            lists={lists}
            listsFailed={view.state === "error"}
            range={selected}
            dates={dates}
            held={store.latest()}
          />
        )}
      </div>
    </>
  );
}

/** The window the figures were read for, from their own days, so the dates shown are always theirs. */
function windowOf(data: Summary): { startAt: number; endAt: number } {
  const first = data.days[0]?.date;
  const last = data.days.at(-1)?.date;
  if (!first || !last) return umamiDateRange(data.range, new Date());
  return {
    startAt: Date.parse(`${first}T00:00:00Z`),
    endAt: Date.parse(`${last}T00:00:00Z`) + DAY_MS - 1,
  };
}

/** Resolves when the browser is idle; false when the view is gone, the page is hidden or the connection saves data. */
function whenIdle(gone: () => boolean): Promise<boolean> {
  const go = () =>
    !gone() &&
    !document.hidden &&
    !(navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection?.saveData;
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === "function")
      window.requestIdleCallback(() => resolve(go()), { timeout: 3000 });
    else window.setTimeout(() => resolve(go()), 600);
  });
}

const METRICS = [
  { key: "visitors", label: t.analytics.visitors },
  { key: "visits", label: t.analytics.visits },
  { key: "pageviews", label: t.analytics.pageviews },
] as const;

/** A placeholder for one figure, its own size; never a figure. */
const Wait = ({ className }: { className: string }) => (
  <span className={`ph ${className}`} aria-hidden="true" />
);

/**
 * The overview and the lists, each filled when its figures come (the overview first): until then
 * each figure is a placeholder of its size, and the rest is drawn as it will be. `listsFailed`: the
 * lists' figures could not be read after the overview's were, so a notice takes the lists' place.
 * `held`: figures of any period already read, whose list lengths and widest value give the
 * placeholders their size.
 */
function Board({
  overview,
  lists,
  listsFailed,
  range,
  dates,
  held,
}: {
  overview: Summary | null;
  lists: Details | null;
  listsFailed: boolean;
  range: RangeDays;
  dates: string[];
  held: (Summary & Details) | null;
}) {
  const data = overview;
  const quiet =
    data !== null && data.totals.pageviews === 0 && data.totals.visitors === 0;
  const sizer = held
    ? formatCount(
        valueScale(
          Math.max(
            0,
            ...held.days.map((d) => Math.max(d.pageviews, d.visitors)),
          ),
        ).top,
      )
    : "00";
  return (
    <>
      {/* The overview: the period's three totals over its days, one panel. */}
      <div className="card stats-overview">
        <ul className="stats-totals">
          {METRICS.map(({ key, label }) => (
            <li key={key} className="stats-total">
              <span className="stats-label">{label}</span>
              <span className="stats-value num">
                {data ? (
                  <span className="stats-in">
                    {formatCount(data.totals[key])}
                  </span>
                ) : (
                  <Wait className="ph-value" />
                )}
              </span>
              {data ? (
                <Change
                  value={data.totals[key]}
                  previous={data.previous[key]}
                />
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
                key: `${range}:${data ? "data" : "wait"}`,
                days: data?.days ?? null,
                dates,
                sizer,
              }}
            />
          )}
        </section>
      </div>
      {listsFailed ? (
        <Notice tone="warning" data-testid="analytics-notice">
          {t.analytics.failed}
        </Notice>
      ) : (
        <div className="stats-grid">
          <RankedList
            id="stats-pages"
            title={t.analytics.pages}
            column={t.analytics.page}
            rows={lists?.pages ?? null}
            wait={held?.pages.length || TOP}
            empty={t.analytics.noPages}
          />
          <div className="stats-side">
            <RankedList
              id="stats-referrers"
              title={t.analytics.referrers}
              column={t.analytics.referrer}
              rows={lists?.referrers ?? null}
              wait={held?.referrers.length || TOP}
              empty={t.analytics.noReferrers}
            />
            <section
              className="card stats-card"
              aria-labelledby="stats-contacts-h"
            >
              <h2 id="stats-contacts-h" className="stats-h">
                {t.analytics.contacts}
              </h2>
              <dl className="stats-contacts">
                {CONTACT_EVENTS.map((event) => {
                  const count = lists?.contacts.find(
                    (c) => c.event === event,
                  )?.count;
                  return (
                    <div key={event}>
                      <dt>{t.analytics.contactEvents[event]}</dt>
                      <dd className="num">
                        {count === undefined ? (
                          <Wait className="ph-contact" />
                        ) : (
                          <span className="stats-in">{formatCount(count)}</span>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          </div>
        </div>
      )}
    </>
  );
}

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
  } else if (
    current.days !== shown.days ||
    current.dates !== shown.dates ||
    current.sizer !== shown.sizer
  ) {
    setCurrent(shown);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), 400);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const draw = (s: Shown): ReactNode =>
    s.days ? (
      <DailyChart days={s.days} />
    ) : (
      <ChartPlaceholder dates={s.dates} sizer={s.sizer} />
    );
  return (
    <div className="chart-stack">
      {leaving ? (
        <div
          key={`out:${leaving.key}`}
          className="chart-layer chart-out"
          aria-hidden="true"
          inert
          onAnimationEnd={() => setLeaving(null)}
        >
          {draw(leaving)}
        </div>
      ) : null}
      <div
        key={current.key}
        className={swapped ? "chart-layer chart-in" : "chart-layer"}
      >
        {draw(current)}
      </div>
    </div>
  );
}

/** A total's change from the period before: the percent in ink, the words after it muted. */
function Change({ value, previous }: { value: number; previous: number }) {
  const percent = changePercent(value, previous);
  if (percent === null) {
    return (
      <span className="stats-change">
        <span className="stats-in">{changeLine(value, previous)}</span>
      </span>
    );
  }
  const [before = "", after = ""] = t.analytics.change.split("{change}");
  return (
    <span className="stats-change">
      <span className="stats-in">
        {before}
        <b>{percent}</b>
        {after}
      </span>
    </span>
  );
}

// The placeholder rows' name widths, so they read as names of different lengths, not as figures.
const NAME_WIDTHS = [72, 54, 63, 45, 58, 38, 50, 66, 42, 56];

/**
 * Pages or referring sites, by visitors, as Umami ranks them: under each name a thin bar gives its
 * share of the first row's visitors, so the list reads at a glance; paths and hosts in mono, cut to
 * one line with the whole of it in a tooltip. `rows` null: on their way, so `wait` placeholder rows
 * of the rows' own height under the real column headings.
 */
function RankedList({
  id,
  title,
  column,
  rows,
  wait,
  empty,
}: {
  id: string;
  title: string;
  column: string;
  rows: Ranked[] | null;
  wait: number;
  empty: string;
}) {
  const first = Math.max(1, rows?.[0]?.visitors ?? 0);
  return (
    <section className="card stats-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="stats-h">
        {title}
      </h2>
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
              {rows.map(({ name, visitors }) => (
                <tr key={name} className="stats-in">
                  <th scope="row" title={name}>
                    <span className="stats-name mono">{name}</span>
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
              ))}
            </tbody>
          )}
        </table>
      )}
    </section>
  );
}
