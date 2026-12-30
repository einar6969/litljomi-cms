import Link from 'next/link';
import type { ReactNode } from 'react';
import { LinkPending } from '@/ui/LinkPending';
import { StatusBadge, type BadgeTone } from '@/ui/StatusBadge';
import { t } from '@/i18n/is';
import { entryRowId } from './entry-url';
import { EntryPicture, type Pictures } from './EntryThumb';
import { RowActions } from './RowActions';

/** One row of an entry list, prepared by the page (no data from the database beyond what it shows). */
export type ListRow = {
  id: string;
  href: string;
  /** The entry's address on the site, for "Afrita slóð" (RowActions). */
  siteUrl: string | null;
  title: string | null;
  statusLabel: string;
  tone: BadgeTone;
  updatedAt: string;
  updatedText: string;
  /** The type's own date (`sort_at`), for a type ordered by a date; null when the entry has none. */
  date?: { iso: string; text: string } | null;
  /** The file id of the entry's list picture; null when it has none; absent when the type shows none. */
  media?: string | null;
  /** The type's contextual fact (`preview.detail`, cms.drafts.preview_detail); null when the entry has none. */
  detail?: string | null;
  /** The entry is on the site (published, with or without changes since): its move changes the site's order. */
  published?: boolean;
  /** Somebody else changed it since the reader opened it (ChangedMark): after the title. */
  mark?: ReactNode;
};

/** Icelandic: 1, 21, 31 … take the singular, 11 the plural. */
const singular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

/**
 * The list's summary line: „14 færslur“, „1 færsla“, or „Sýni 200 af 243 færslum“ when the list
 * reached its limit (`limit`) and there are more. A count read a moment apart from the rows never
 * reads as a cut list.
 */
export function entrySummary(shown: number, total: number, limit: number): string {
  const s = t.entries.summary;
  if (shown >= limit && total > shown) return (singular(total) ? s.cappedOne : s.cappedMany).replace('{shown}', String(shown)).replace('{total}', String(total));
  return (singular(total) ? s.one : s.many).replace('{n}', String(total));
}

/** After the summary, when nothing narrows the list: what waits, each with the mark its status has. */
export function WaitingSummary({ changed, drafts }: { changed: number; drafts: number }) {
  return (
    <>
      {changed > 0 ? (
        <span className="lede-part" data-tone="warning">
          {t.entries.waiting.replace('{n}', String(changed))}
        </span>
      ) : null}
      {drafts > 0 ? (
        <span className="lede-part" data-tone="draft">
          {(singular(drafts) ? t.entries.draftOne : t.entries.draftMany).replace('{n}', String(drafts))}
        </span>
      ) : null}
    </>
  );
}

/**
 * A row's cells, the same in the plain and the manually ordered list: its title with the quiet
 * actions, its date when the type has one (`withDate`), its status and when it was last changed.
 */
export function EntryCells({
  row,
  withDate = false,
  withDetail = false,
  fieldLabels,
  pictures,
}: {
  row: ListRow;
  withDate?: boolean;
  withDetail?: boolean;
  fieldLabels: Readonly<Record<string, string>>;
  pictures: Pictures;
}) {
  const titleId = `${entryRowId(row.id)}-t`;
  return (
    <>
      <td role="cell" className="c-title">
        <div className="row-title">
          {/* The picture is inside the link, so it never parts from the title when the title wraps. */}
          <Link id={titleId} href={row.href} prefetch={false} className={row.title ? 't' : 't text-muted'}>
            {row.media !== undefined ? <EntryPicture pictures={pictures} assetId={row.media} /> : null}
            <span>
              {row.title ?? t.entries.untitled}
              {row.mark}
            </span>
            <LinkPending />
          </Link>
          <RowActions entryId={row.id} titleId={titleId} siteUrl={row.siteUrl} fieldLabels={fieldLabels} />
          {/* In a narrow list the contextual fact is this line under the title, in place of its column. */}
          {withDetail && row.detail ? <span className="row-detail">{row.detail}</span> : null}
        </div>
      </td>
      {withDetail ? (
        <td role="cell" className="c-detail">
          {row.detail ?? null}
        </td>
      ) : null}
      {withDate ? (
        <td role="cell" className="c-date">
          {row.date ? (
            <time className="num" dateTime={row.date.iso}>
              {row.date.text}
            </time>
          ) : null}
        </td>
      ) : null}
      <td role="cell" className="c-status">
        <StatusBadge tone={row.tone}>{row.statusLabel}</StatusBadge>
        {/* In a narrow list the time of the last change is this line, in place of its column. */}
        <time className="row-time num" dateTime={row.updatedAt}>
          {row.updatedText}
        </time>
      </td>
      <td role="cell" className="c-time">
        <time className="num text-muted" dateTime={row.updatedAt}>
          {row.updatedText}
        </time>
      </td>
    </>
  );
}
