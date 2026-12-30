import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { ACTIVITY_DAYS, ACTIVITY_LIMIT } from '@/editor/activity';
import { initialsOf } from '@/editor/initials';
import { isSingular, type Read } from '@/editor/overview';
import type { People } from '@/editor/people';
import type { ActivityFacts } from '@/editor/server/activity';
import { activityLines } from '@/editor/server/activity-lines';
import { t } from '@/i18n/is';
import { ActivityLog } from './ActivityLog';
import { AloneEditors } from './AloneEditors';
import { Avatar } from './Avatar';

export type { People };

/**
 * „Virkni“: the first page of the diary (editor/activity.ts) with its people named. It waits for the
 * names alone; the rest was read with the page. Names that could not be read leave every line to
 * „Annar ritstjóri“, never a guess. With nothing in `ACTIVITY_DAYS` days it opens to no line, and says so.
 */
export async function Activity({ activity, peoplePromise, tenantSlug, structure, typeLabel, showWaiting, now }: { activity: Read<ActivityFacts>; peoplePromise: Promise<People>; tenantSlug: string; structure: StructureNode[]; typeLabel: (type: string) => string | undefined; showWaiting: boolean; now: Date }) {
  const people = await peoplePromise;
  const lines = activity.ok ? activityLines(activity.value, { people, tenantSlug, structure, typeLabel, now }) : [];
  const recent = lines[0] !== undefined && now.getTime() - Date.parse(lines[0].to.at) <= ACTIVITY_DAYS * 86_400_000;
  return <ActivityLog tenantSlug={tenantSlug} first={lines} opened={recent ? Math.min(lines.length, ACTIVITY_LIMIT) : 0} next={activity.ok ? activity.value.next : null} failed={!activity.ok} showWaiting={showWaiting} />;
}

/**
 * „Ritstjórar“: where more than one person edits the site or an invitation waits, and, to an editor who is
 * alone, with a word about it that can be closed (PP-10; decision 117.6). Names, the
 * reader marked „(þú)“, and how many invitations wait; inviting is on the account page (decision 94).
 * Accounts marked as Litljómi's are not listed, as on the account page.
 */
export async function Editors({ peoplePromise, tenantSlug }: { peoplePromise: Promise<People>; tenantSlug: string }) {
  const people = await peoplePromise;
  if (!people.ok) return null;
  const editors = people.people.filter((p) => !p.litljomi);
  if (editors.length < 2 && people.invitations === 0) {
    // Alone is said to the one editor there is, never to Litljómi, whose accounts are not counted.
    const [only] = editors;
    return only && only.id === people.you ? <AloneEditors tenantSlug={tenantSlug} name={only.name} /> : null;
  }
  const sorted = [...editors].sort((a, b) => Number(b.id === people.you) - Number(a.id === people.you));
  const invites = (isSingular(people.invitations) ? t.home.invitesOne : t.home.invitesMany).replace('{n}', String(people.invitations));
  return (
    <section className="home-card home-editors" aria-labelledby="home-editors-h">
      <div className="home-card-h">
        <h2 id="home-editors-h">{t.home.editors}</h2>
        <Link href={`/t/${encodeURIComponent(tenantSlug)}/account`} className="home-more" prefetch={false}>
          {t.home.account} →
        </Link>
      </div>
      <ul className="home-people">
        {sorted.map((p) => (
          <li key={p.id} className="home-person">
            <Avatar who={{ initials: initialsOf(p.name), tone: p.id === people.you ? 'you' : 'other' }} />
            <span>
              {p.name ?? (p.id === people.you ? t.home.you : t.home.otherEditor)}
              {p.name && p.id === people.you ? <span className="home-muted"> {t.home.youSuffix}</span> : null}
            </span>
          </li>
        ))}
        {people.invitations > 0 ? (
          <li className="home-person home-person-invite">
            <span className="home-av home-av-invite" aria-hidden="true">
              +{people.invitations}
            </span>
            <span className="home-muted">{invites}</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
