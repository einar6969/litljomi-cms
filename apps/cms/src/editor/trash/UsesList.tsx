import Link from 'next/link';
import type { TrashUse } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';

/**
 * Where an item that cannot be deleted is used (H2): one line per entry, a link to it with its
 * type, and whether its draft or its published version uses it. An entry using it in both places
 * is listed once.
 */
export function UsesList({ uses }: { uses: readonly TrashUse[] }) {
  const byEntry = new Map<string, { use: TrashUse; where: Set<TrashUse['where']> }>();
  for (const use of uses) {
    const seen = byEntry.get(use.entryId);
    if (seen) seen.where.add(use.where);
    else byEntry.set(use.entryId, { use, where: new Set([use.where]) });
  }
  return (
    <ul className="trash-uses">
      {[...byEntry.values()].map(({ use, where }) => (
        <li key={use.entryId}>
          <Link href={use.href} className={use.title ? undefined : 'text-muted'}>
            {use.title ?? t.entries.untitled}
          </Link>
          <span className="help">
            {[...(use.typeLabel ? [use.typeLabel] : []), ...(where.has('published') ? [t.library.usage.live] : []), ...(where.has('draft') ? [t.library.usage.draft] : [])].join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}
