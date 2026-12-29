// What „Fyrri útgáfur“ says (decision 111; the approved copy is `editor.history`), with no I/O: which
// publications are one row, how pages of the history are put together, the words of a row, and what the
// site's state lets the newest row claim.
import { t } from '@/i18n/is';
import { formatDate, formatTime } from '@/lib/icelandic-date';
import type { BadgeTone } from '@/ui/StatusBadge';
import type { HistoryCursor, HistoryItem, HistoryPage } from '../history';
import { isSingular } from '../overview';
import { committedSite, siteTime, versionTime, type SiteKind } from '../publish/controls';
import type { PublicationStatusRow } from '../publish/status';

const h = t.editor.history;
const c = t.publish.controls;

/** One row of the list: a version, with the publications that repeated it (newest first), or a withdrawal. */
export type HistoryRow = { item: HistoryItem; repeats: HistoryItem[] };

/** Exactly the content of the publication just before it, and nothing in between. */
const repeatsTheOneBefore = (item: HistoryItem): boolean => item.action === 'publish' && !item.first && !item.after_withdrawal && item.fields?.length === 0;

/**
 * The rows for a history, newest first. An unbroken run of identical publications is one row, the
 * oldest's: the version, when it was first published. A withdrawal, another version or a new schema
 * version ends a run. Asked over all that has been read, never page by page.
 */
export function foldHistory(items: readonly HistoryItem[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let run: HistoryItem[] = [];
  const close = () => {
    const item = run.pop();
    if (item) rows.push({ item, repeats: run });
    run = [];
  };
  for (const item of items) {
    if (item.action === 'unpublish') close();
    run.push(item);
    if (!repeatsTheOneBefore(item)) close();
  }
  close();
  return rows;
}

/** The history as the form holds it: every page read, each with where it starts (its names are asked for by that). */
export type HeldHistory = { pages: { before: HistoryCursor | null; items: HistoryItem[] }[]; next: HistoryCursor | null; draft: HistoryPage['draft'] };

export const holdHistory = (page: HistoryPage | null): HeldHistory => ({ pages: page ? [{ before: null, items: page.items }] : [], next: page?.next ?? null, draft: page?.draft ?? null });

/** The page that „Sýna eldri“ read from `before`, added; not when the history has moved on since. */
export const withOlder = (held: HeldHistory, before: HistoryCursor, page: HistoryPage): HeldHistory =>
  held.next?.id === before.id ? { ...held, pages: [...held.pages, { before, items: page.items }], next: page.next } : held;

/**
 * The first page read again: what was read past its end stays. When the page doesn't reach what is held,
 * it stands alone, so that nothing is missing without „Sýna eldri“ under it.
 */
export function withFirst(held: HeldHistory, page: HistoryPage): HeldHistory {
  const fresh = holdHistory(page);
  const last = page.items.at(-1)?.id;
  const at = held.pages.findIndex((p) => p.items.some((i) => i.id === last));
  if (at === -1) return fresh;
  const rest = held.pages[at]!.items.slice(held.pages[at]!.items.findIndex((i) => i.id === last) + 1);
  const older = [...(rest.length > 0 ? [{ before: page.next, items: rest }] : []), ...held.pages.slice(at + 1)];
  return older.length > 0 ? { ...fresh, pages: [...fresh.pages, ...older], next: held.next } : fresh;
}

const sameDay = (a: string, b: string): boolean => formatDate(a) === formatDate(b);

/** A repeat's time as its row says it: the hour alone on the row's own day. */
export const repeatTime = (at: string, rowAt: string, now: Date): string => (sameDay(at, rowAt) ? formatTime(at) : siteTime(at, now));

/** „Birt aftur óbreytt …“ for a row with repeats. */
export function repeatsLine({ item, repeats }: HistoryRow, now: Date): string {
  const latest = repeats[0]!.at;
  const n = repeats.length;
  if (n === 1) return sameDay(latest, item.at) ? h.repeatedToday.replace('{time}', formatTime(latest)) : h.repeatedOther.replace('{when}', siteTime(latest, now));
  return (isSingular(n) ? h.repeatedOne : h.repeatedMany).replace('{n}', String(n)).replace('{when}', repeatTime(latest, item.at, now));
}

/** A field as the form names it. */
type Named = { key: string; label: string };

/** At most three of the changed fields, in the form's order, and how many more; null when the form names none of them. */
function changedFieldNames(keys: readonly string[], fields: readonly Named[]): string | null {
  const names = fields.filter((f) => f.label !== '' && keys.includes(f.key)).map((f) => f.label).slice(0, 3);
  if (names.length === 0) return null;
  const more = keys.length - names.length;
  return more === 0 ? names.join(', ') : h.changedMore.replace('{fields}', () => names.join(', ')).replace('{n}', () => String(more));
}

/** A row's line, in parts: `quiet` is what stands back („Breytt:“). `fields` are the form's, in its order. */
export function whatHappened(item: HistoryItem, fields: readonly Named[], now: Date): { text: string; quiet?: true }[] {
  if (item.action === 'unpublish') return [{ text: h.withdrawn }];
  if (item.first) return [{ text: h.first }];
  if (item.restored_from) return [{ text: h.restoredFrom.replace('{when}', versionTime(item.restored_from.at, now)) }];
  const names = item.fields === null ? null : changedFieldNames(item.fields, fields);
  if (item.after_withdrawal && (names !== null || item.fields?.length === 0)) {
    const line = names === null ? h.backUnchanged : h.backChanged.replace('{fields}', () => names);
    const dot = line.indexOf(' · ');
    return [{ text: line.slice(0, dot) }, { text: line.slice(dot), quiet: true }];
  }
  // A repeat whose version is further back than what was read (a run past the function's bound).
  if (item.fields?.length === 0) return [{ text: h.repeatedToday.replace('{time}', formatTime(item.at)) }];
  return names === null ? [{ text: h.schemaChanged }] : [{ text: `${h.changed} `, quiet: true }, { text: names }];
}

/** What the newest row says of the site: its pill, a sentence where there is one, and whether the site has proven it. */
export type NewestState = { kind: SiteKind; label: string; tone: BadgeTone; detail: string | null };

const OPEN: ReadonlySet<SiteKind> = new Set<SiteKind>(['onTheWay', 'retrying', 'notConfirmed', 'leftOut']);
const confirmedAt = ({ item, repeats }: HistoryRow): string | null => [...repeats, item].map((i) => i.confirmed_at).filter((at) => at !== null).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;

/**
 * The state of the newest row, from the same rows as the publishing controls (`committedSite`), so the
 * two never disagree. Null when nothing is known of the site, or what is known speaks of a request the
 * list doesn't have yet: then nothing is claimed.
 */
export function newestState(rows: readonly HistoryRow[], request: PublicationStatusRow | null, siteRow: PublicationStatusRow | null): NewestState | null {
  const row = rows[0];
  const site = committedSite(request, siteRow);
  if (!row || !site) return null;
  const newest = row.repeats[0] ?? row.item;
  const known = request?.status === 'committed' ? request : siteRow;
  // A send again publishes nothing: it speaks of the version that is published.
  if (!(known === null || known.action === 'redeliver' ? newest.published : known.request_id === newest.id)) return null;
  const { kind } = site;
  const withdrawal = newest.action === 'unpublish';
  // Two versions the site may show: the one before this, unless it was this very content or was withdrawn.
  const uncertain = confirmedAt(row) === null && rows[1]?.item.action === 'publish';
  const said = (label: string, tone: BadgeTone, detail: string | null = null): NewestState => ({ kind, label, tone, detail });
  switch (kind) {
    case 'confirmed':
      return said(h.current, 'ok');
    case 'removed':
      return said(h.notOnSite, 'neutral');
    case 'onTheWay':
      return said(c.onTheWay, 'pending');
    case 'retrying':
      return said(c.retrying, 'pending', withdrawal ? h.withdrawalDetail : h.retryingDetail);
    case 'notConfirmed':
      return said(c.notConfirmed, 'error', withdrawal ? h.withdrawalDetail : uncertain ? h.uncertainDetail : null);
    case 'leftOut':
      return said(c.leftOut, 'error');
    case 'warning':
      return withdrawal ? said(c.notConfirmed, 'neutral', h.withdrawalDetail) : said(h.notChecked, 'neutral');
  }
}

/**
 * When the version before an unproven newest one was last confirmed, or null: only for the row just
 * under it, only while the newest is unproven, and only with the evidence recorded. When the newest is
 * the same content published again and was itself confirmed, that is the last confirmed one.
 */
export function lastConfirmed(rows: readonly HistoryRow[], state: NewestState | null): string | null {
  const [newest, before] = rows;
  if (!state || !OPEN.has(state.kind) || !newest || before?.item.action !== 'publish' || confirmedAt(newest) !== null) return null;
  return confirmedAt(before);
}

/**
 * „Á vefnum frá … til …“ for each row, by its item's id, over all that has been read (TM-09): the version was
 * on the site from when its first publication was first seen there until what came after it was. A row has
 * a line only where the evidence is recorded for all of it (decision 111.3):
 *
 * - from: the first publication of the row was itself seen. A later repeat that alone was seen says
 *   nothing of when it began, nor does a run whose beginning was not read;
 * - in between: no release left the entry out or served an older version, for any publication of the row;
 * - to: what stands just above, a new version or a withdrawal, was seen, promptly and by its own request
 *   (`seen_own`). One seen first by a late retry or a send again may have been there long before, so the row says
 *   nothing at all, never a „frá“ alone;
 * - the newest row, which has no end, only while the site is proven to show it now (`newestState`).
 */
export function onSiteLines(rows: readonly HistoryRow[], state: NewestState | null, now: Date): ReadonlyMap<string, string> {
  const lines = new Map<string, string>();
  rows.forEach((row, i) => {
    const { item, repeats } = row;
    const from = item.seen_at;
    if (item.action !== 'publish' || !from || repeatsTheOneBefore(item) || ![item, ...repeats].every((p) => p.held === true)) return;
    const above = rows[i - 1];
    if (above === undefined) {
      if (state?.kind === 'confirmed') lines.set(item.id, h.onSiteFrom.replace('{from}', versionTime(from, now)));
      return;
    }
    const to = above.item.seen_own === true ? above.item.seen_at : null;
    if (to && Date.parse(to) >= Date.parse(from)) lines.set(item.id, h.onSiteFromTo.replace('{from}', versionTime(from, now)).replace('{to}', versionTime(to, now)));
  });
  return lines;
}
