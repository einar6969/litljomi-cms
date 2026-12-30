import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { Suspense } from 'react';
import { EntryThumb } from '@/editor/EntryThumb';
import { compactPillLabel, entryPill, formatOverviewTime, type Read, type StatusSummary } from '@/editor/overview';
import { namedAs, shownOf, SHOWN, type People } from '@/editor/people';
import type { ChangedEntry } from '@/editor/server/people';
import { editingHref } from '@/editor/structure';
import { t } from '@/i18n/is';
import { LinkPending } from '@/ui/LinkPending';
import { UnreadLine } from './WaitingLine';
import { Changer } from './Who';

type Props = {
  changes: Read<ChangedEntry[]>;
  thumbs: ReadonlyMap<string, string | null>;
  status: Read<StatusSummary>;
  peoplePromise: Promise<People>;
  tenantSlug: string;
  structure: StructureNode[];
  typeLabel: (type: string) => string | undefined;
  showAll: boolean;
  now: Date;
};

/** „Breytt frá síðustu heimsókn“ (decision 117): what somebody else has changed and the reader has not opened. Gone when there is nothing. */
export function Changes({ changes, thumbs, status, peoplePromise, tenantSlug, structure, typeLabel, showAll, now }: Props) {
  if (changes.ok && changes.value.length === 0) return null;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const { shown, hidden } = shownOf(changes.ok ? changes.value : [], SHOWN.changes, showAll);
  const unknown = namedAs({ ok: false }, '');
  return (
    <section className="home-card home-changes" aria-labelledby="home-changes-h">
      <div className="home-card-h">
        <h2 id="home-changes-h">{t.people.changes.title}</h2>
      </div>
      <ul className="home-work-list">
        {changes.ok ? null : <UnreadLine id="home-changes-unread" message={t.people.changes.notRead} href={showAll ? `${base}?breytingar=1` : base} />}
        {shown.map(({ item, entry }) => {
          const thumb = thumbs.get(entry.id);
          const state = compactPillLabel(entryPill(entry, status).label).toLocaleLowerCase('is');
          const id = `home-changed-${entry.id}`;
          return (
            <li key={entry.id}>
              {/* The whole row opens the entry, so it is the link; its name is the title alone. */}
              <Link href={editingHref(structure, tenantSlug, entry.type, entry)} prefetch={false} className="home-changed" aria-labelledby={`${id}-t`} aria-describedby={`${id}-m`}>
                {thumb !== undefined ? <EntryThumb tenantSlug={tenantSlug} assetId={thumb} /> : <span className="row-thumb home-thumb-none" aria-hidden="true" />}
                <span className="home-work-main">
                  <span className="home-changed-title" id={`${id}-t`}>
                    {entry.title || t.entries.untitled}
                    <LinkPending />
                  </span>
                  <span className="home-work-meta" id={`${id}-m`}>
                    {typeLabel(entry.type) ? `${typeLabel(entry.type)} · ` : ''}
                    {state} · <time dateTime={item.saved_at}>{formatOverviewTime(item.saved_at, now)}</time>
                  </span>
                </span>
                <Suspense
                  fallback={
                    <span className="home-who">
                      <span className="home-who-n">{unknown.name}</span>
                    </span>
                  }
                >
                  <Changer peoplePromise={peoplePromise} id={item.saved_by} />
                </Suspense>
              </Link>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && !showAll ? (
        <Link href={`${base}?breytingar=1`} className="home-more">
          {t.overview.showAll}
        </Link>
      ) : showAll && shown.length > SHOWN.changes ? (
        <Link href={base} className="home-more">
          {t.overview.showFewer}
        </Link>
      ) : null}
    </section>
  );
}
