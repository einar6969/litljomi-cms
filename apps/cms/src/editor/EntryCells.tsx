import Link from 'next/link';
import { LinkPending } from '@/ui/LinkPending';
import { StatusBadge, type BadgeTone } from '@/ui/StatusBadge';
import { t } from '@/i18n/is';
import { entryRowId } from './entry-url';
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
};

/**
 * A row's cells, the same in the plain and the manually ordered list: its title with the quiet
 * actions, its date when the type has one (`withDate`), its status and when it was last changed.
 */
export function EntryCells({ row, withDate = false, fieldLabels }: { row: ListRow; withDate?: boolean; fieldLabels: Readonly<Record<string, string>> }) {
  const titleId = `${entryRowId(row.id)}-t`;
  return (
    <>
      <td role="cell" className="c-title">
        <div className="row-title">
          <Link id={titleId} href={row.href} prefetch={false} className={row.title ? 't' : 't text-muted'}>
            {row.title ?? t.entries.untitled}
            <LinkPending />
          </Link>
          <RowActions entryId={row.id} titleId={titleId} siteUrl={row.siteUrl} fieldLabels={fieldLabels} />
        </div>
      </td>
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
      </td>
      <td role="cell" className="c-time">
        <time className="num text-muted" dateTime={row.updatedAt}>
          {row.updatedText}
        </time>
      </td>
    </>
  );
}
