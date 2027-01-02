import { parseVideoUrl, type StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { formatDayHeading } from '@/lib/icelandic-date';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { siteLabel } from '../overview';
import { dayDistance } from '../people';
import type { LinkState, ListedLink } from '../server/links';
import { editingHref, listedName } from '../structure';

/** As a person would write it: „is.wikipedia.org/wiki/Ísland“, not its escapes. An address with characters that don't show stays as it is. */
export function readable(address: string): string {
  try {
    const plain = decodeURI(address);
    return siteLabel(/[\p{C}\p{Z}]/u.test(plain) ? address : plain);
  } catch {
    return siteLabel(address);
  }
}

/** What is known of it and since when. */
function meta({ link }: ListedLink, now: Date): string {
  const l = t.links;
  if (link.state === 'broken' && link.first_failed_at) return (parseVideoUrl(link.address) ? l.videoSince : l.since).replace('{day}', formatDayHeading(link.first_failed_at, now));
  if (link.state === 'repaired' && link.repaired_at) return l.worksSince.replace('{day}', formatDayHeading(link.repaired_at, now));
  return link.last_checked_at ? l.checked.replace('{when}', dayDistance(link.last_checked_at.slice(0, 10), now)) : '';
}

/**
 * „Tenglar“: what the weekly check found, in three cards, each there only when it has something. An address stands once,
 * opens in a new tab, and has every entry it is in beside it, since that is where it is put right.
 */
export function LinkList({ links, tenantSlug, structure, now }: { links: readonly ListedLink[]; tenantSlug: string; structure: StructureNode[]; now: Date }) {
  const states: readonly LinkState[] = ['broken', 'repaired', 'uncertain'];
  return states.map((state) => {
    const listed = links.filter(({ link }) => link.state === state);
    if (listed.length === 0) return null;
    const words = t.links[state];
    return (
      <section key={state} className="home-card" aria-labelledby={`links-${state}`} data-testid={`links-${state}`}>
        <h2 id={`links-${state}`} className="links-h">
          {words.title}
        </h2>
        <p className="links-about">{words.about}</p>
        <ul>
          {listed.map((item) => (
            <li key={item.link.address} className="links-row">
              <a href={item.link.address} target="_blank" rel="noopener noreferrer" className="links-address">
                {readable(item.link.address)}
                <Icon name="arrowUpRight" />
              </a>
              <span className="links-meta">{meta(item, now)}</span>
              <span className="links-in">
                {item.entries.length === 1 ? t.links.inOne : t.links.inMany}
                {item.entries.map((entry) => (
                  <Link key={entry.id} href={editingHref(structure, tenantSlug, entry.type, entry)} prefetch={false}>
                    {listedName(structure, entry)}
                  </Link>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
