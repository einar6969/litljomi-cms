import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { shownOf, SHOWN } from '@/editor/people';
import { aheadLine } from '@/editor/publish/schedule';
import type { Agenda as AgendaRead } from '@/editor/server/schedule';
import { editingHref, listedName } from '@/editor/structure';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { UnreadLine } from './WaitingLine';

type Props = {
  agenda: AgendaRead;
  tenantSlug: string;
  structure: StructureNode[];
  showAll: boolean;
  now: Date;
};

/**
 * „Á dagskrá“ (decision 113.1): what is set to happen by itself, the soonest first. Gone when
 * nothing is. What did not go through is no longer here: it is in „Bíður þín“, as any request that failed.
 */
export function Agenda({ agenda, tenantSlug, structure, showAll, now }: Props) {
  if (agenda.ok && agenda.value.length === 0) return null;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const { shown, hidden } = shownOf(agenda.ok ? agenda.value : [], SHOWN.agenda, showAll);
  return (
    <section className="home-card home-changes" aria-labelledby="home-agenda-h">
      <div className="home-card-h">
        <h2 id="home-agenda-h">{t.publish.schedule.agenda}</h2>
      </div>
      <ul className="home-work-list">
        {agenda.ok ? null : <UnreadLine id="home-agenda-unread" message={t.publish.schedule.agendaNotRead} href={showAll ? `${base}?breytingar=1` : base} />}
        {shown.map(({ item, entry }) => {
          const id = `home-agenda-${item.action}-${entry.id}`;
          return (
            <li key={id}>
              <Link href={editingHref(structure, tenantSlug, entry.type, entry)} prefetch={false} className="home-changed" aria-labelledby={`${id}-t`} aria-describedby={`${id}-m`}>
                <span className="home-line-i">
                  <Icon name={item.action === 'publish' ? 'calendar' : 'eyeOff'} />
                </span>
                <span className="home-work-main">
                  <span className="home-changed-title" id={`${id}-t`}>
                    {listedName(structure, entry)}
                    <LinkPending />
                  </span>
                  <span className="home-work-meta" id={`${id}-m`}>
                    <time dateTime={item.due_at}>{aheadLine(item.action, item.due_at, now)}</time>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && !showAll ? (
        <Link href={`${base}?breytingar=1`} className="home-more">
          {t.overview.showAll}
        </Link>
      ) : showAll && shown.length > SHOWN.agenda ? (
        <Link href={base} className="home-more">
          {t.overview.showFewer}
        </Link>
      ) : null}
    </section>
  );
}
