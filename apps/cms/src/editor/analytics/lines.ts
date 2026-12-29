// What „Tölfræði“'s two lists say for each row (ST-05), with no drawing: a page by the title of its
// published entry, a referring site by its service's plain name. The figures are passed through as
// they came: nothing is added or made here (lib/analytics/sources.ts says why a service has no sum).
import { t } from '@/i18n/is';
import type { PageRow, Source } from '@/lib/analytics/range';

export type Line = {
  key: string;
  /** What the row is called. */
  name: string;
  /** An address or a host as it is, set in mono; a title or a service's name is set as text. */
  mono: boolean;
  /** The whole of it, for the row's tooltip: the address or the host behind a name. */
  tip: string;
  /** The row's figure. Null only for a service's name over its hosts, which has none. */
  visitors: number | null;
  /** `row`: on its own. `group`: a service's name over its hosts. `host`: one of those hosts. */
  level: 'row' | 'group' | 'host';
  /** For a host under a service: the service's name, said with it to a screen reader. */
  of?: string;
};

/**
 * The pages: the published entry's title where the address is an entry's, „Forsíða vefsins“ for the
 * root as on the start page, else the address as it is. One line for each address, in the order given:
 * two addresses of one entry are two lines, told apart by their tooltips.
 */
export function pageLines(pages: readonly PageRow[]): Line[] {
  return pages.map(({ name, visitors, title }): Line => {
    const plain = title || (name === '/' ? t.home.frontPage : null);
    return { key: name, name: plain ?? name, mono: plain === null, tip: name, visitors, level: 'row' };
  });
}

/** The service's plain name in the copy, or null for a key this page's copy does not have. */
const serviceName = (key: string): string | null => (Object.hasOwn(t.analytics.sources, key) ? (t.analytics.sources as Record<string, string>)[key]! : null);

/**
 * The referring sites: a host of no service as it is; a service by its plain name with its figure
 * where it has one of its own; otherwise the service's name with no figure, and each of its hosts
 * beneath with the figure Umami gave it. A service this page has no name for is its hosts, as they are.
 */
export function sourceLines(sources: readonly Source[]): Line[] {
  return sources.flatMap((source): Line[] => {
    const name = source.service === null ? null : serviceName(source.service);
    if (name === null) return source.hosts.map((host): Line => ({ key: host.name, name: host.name, mono: true, tip: host.name, visitors: host.visitors, level: 'row' }));
    if (source.visitors !== null) return [{ key: source.service!, name, mono: false, tip: source.hosts[0]?.name ?? name, visitors: source.visitors, level: 'row' }];
    return [
      { key: source.service!, name, mono: false, tip: name, visitors: null, level: 'group' },
      ...source.hosts.map((host): Line => ({ key: `${source.service}:${host.name}`, name: host.name, mono: true, tip: host.name, visitors: host.visitors, level: 'host', of: name })),
    ];
  });
}
