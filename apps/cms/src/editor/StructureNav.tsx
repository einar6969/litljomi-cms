import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { t } from '@/i18n/is';
import { NewEntryButton } from './NewEntryButton';
import { entriesLine, type EntryCount } from './overview';
import { navSections } from './structure';
import { LinkPending } from '@/ui/LinkPending';

/**
 * The tenant home's content types (spec §3.2 `structure`), in its side column: the tenant's groups
 * and list types in the module's order, each type a row with its count and a quiet „Ný færsla“. A
 * singleton has one entry and no list, so it is a row of the overview's Síður instead (its page
 * opens that entry, §10.1), and a section with only singletons is left out. A type with no count,
 * because its read failed, shows none.
 */
export function StructureNav({
  tenantSlug,
  structure,
  counts = new Map(),
}: {
  tenantSlug: string;
  structure: StructureNode[];
  counts?: ReadonlyMap<string, EntryCount>;
}) {
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const sections = navSections(structure)
    .map((section) => ({ ...section, items: section.items.filter((item) => !item.singleton) }))
    .filter((section) => section.items.length > 0);
  if (sections.length === 0) return null;
  return (
    <nav aria-label={t.tenant.navigation} className="side-secs">
      {sections.map((section, i) => (
        <section key={i}>
          <h2 className="side-h">{section.heading}</h2>
          <ul className="side-list">
            {section.items.map((item) => {
              const count = counts.get(item.type);
              return (
                <li key={item.type} className="side-row">
                  <Link href={`${base}/${encodeURIComponent(item.type)}`} className="side-t">
                    {item.label}
                    <LinkPending />
                  </Link>
                  {count ? (
                    <span className="side-n num" title={entriesLine(count.total, count.drafts)}>
                      <span aria-hidden="true">{count.total}</span>
                      <span className="sr-only">{entriesLine(count.total, count.drafts)}</span>
                    </span>
                  ) : null}
                  <NewEntryButton tenantSlug={tenantSlug} type={item.type} quiet={`${item.label}: ${t.entries.new}`} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}
