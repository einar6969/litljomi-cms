'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { t } from '@/i18n/is';
import { LibraryFiles, type LibraryFile } from './LibraryFiles';
import { filesLine } from './library-format';
import type { FileRow } from './publication-state';
import { useLibraryBadges } from './use-library-badges';

/** An entry and the files it uses, in its draft or on the site. `typeLabel` is null where the title is the type's own; `count` while more files may follow. */
export type EntryFiles = { entryId: string; href: string; title: string | null; typeLabel: string | null; count: number | null; files: LibraryFile[] };

type Props = {
  entries: EntryFiles[];
  activeId: string | null;
  /** Stage 6's badges, as `LibrarySelect` has them. */
  publication?: { tenantId: string; rows: FileRow[] };
};

const NO_ROWS: FileRow[] = [];

/**
 * The library by entry (MD-05): a section for each entry, the one changed last first, with the files it
 * uses. The order is the content's own, so nobody has to file a picture anywhere. A file that several
 * entries use is in each. Files are not ticked here: every one of them is in use, and a file in use
 * can't be deleted.
 */
export function LibraryByEntry({ entries, activeId, publication }: Props) {
  const badges = useLibraryBadges(publication?.tenantId ?? null, publication?.rows ?? NO_ROWS);
  // The file open as the page loaded: no card was opened for it, so its first one takes the focus back.
  const [first] = useState(() => (activeId === null ? undefined : entries.find((entry) => entry.files.some((file) => file.id === activeId))?.entryId));
  return (
    <div className="lib-entries" data-testid="library-entries">
      {entries.map((entry) => (
        <section key={entry.entryId} aria-labelledby={`lib-entry-${entry.entryId}`} style={{ '--files': entry.files.length } as CSSProperties}>
          <div className="lib-entry-h">
            <h2 id={`lib-entry-${entry.entryId}`}>
              <Link href={entry.href}>{entry.title ?? t.entries.untitled}</Link>
            </h2>
            <span className="help">{[entry.typeLabel, entry.count === null ? null : filesLine(entry.count)].filter(Boolean).join(' · ')}</span>
          </div>
          <LibraryFiles view="grid" files={entry.files} activeId={activeId} badges={badges} group={entry.entryId} reopened={entry.entryId === first} />
        </section>
      ))}
    </div>
  );
}
