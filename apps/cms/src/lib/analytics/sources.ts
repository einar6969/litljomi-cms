// „Tölfræði“'s referring sites under one plain name per service (ST-05; decision 113.5). Umami lists
// each referring host on its own, and one service has several: `facebook.com`, `m.facebook.com`,
// `l.facebook.com`, and, for a link opened in an Android app, the app's identifier
// (`com.facebook.katana`, from `android-app://com.facebook.katana/`). This table says which service
// a host is, and `groupSources` gathers a service's hosts under it. Pure, generic and the same for
// every tenant; the names an editor reads are in the copy (`t.analytics.sources`), by `key`.
//
// What a figure here may say (Einar, 2026-12-29: "Ensure grouping analytics sources does not
// introduce misleading visitor figures. Approximate wording alone is not sufficient."). Umami
// v3.5.1 answers `metrics?type=referrer` with, for each host, the number of DISTINCT visitors
// (sessions) that have an event from that host in the period (src/queries/sql/pageviews/
// getPageviewMetrics.ts: `select referrer_domain x, count(distinct website_event.session_id) as y …
// group by 1`; `uniq(session_id)` on ClickHouse). One visitor who came by two hosts of a service is
// counted once for each, so the hosts' figures do not add up to the service's visitors: a sum would
// overstate, by an amount nothing here can know. Therefore:
// - a row has a figure only if Umami counted it: a host's own;
// - a service with several hosts shows each host with its own figure under the service's name, and
//   has no figure of its own; nothing is ever added, averaged or estimated;
// - a service with one host carries that host's figure only when Umami gave every row it had
//   (`complete`): otherwise another of its hosts may be among the rows not given, and the figure
//   stays with the host it is the figure of.
import type { Ranked, Source } from './range';

type Service = {
  key: string;
  /** Domains: the host is one of them, or a subdomain of one. */
  domains?: readonly string[];
  /** Names registered under many country endings: `google` is google.com, google.is, google.co.uk, and their subdomains. */
  brands?: readonly string[];
  /** Whole host names: a host under another service's domain, a link shortener, an Android app's identifier. */
  hosts?: readonly string[];
};

// A whole host name is looked for first, in every service, so a service's host under another's
// domain (`mail.google.com`) is its own; then the domains; then the names with a country ending.
const SERVICES = [
  { key: 'google', brands: ['google'], hosts: ['com.google.android.googlequicksearchbox'] },
  { key: 'gmail', hosts: ['mail.google.com', 'com.google.android.gm'] },
  { key: 'gemini', hosts: ['gemini.google.com'] },
  { key: 'youtube', domains: ['youtube.com', 'youtu.be'], hosts: ['com.google.android.youtube'] },
  { key: 'bing', domains: ['bing.com'] },
  { key: 'duckduckgo', domains: ['duckduckgo.com'], hosts: ['com.duckduckgo.mobile.android'] },
  { key: 'yahoo', brands: ['yahoo'] },
  { key: 'ecosia', domains: ['ecosia.org'] },
  { key: 'brave', domains: ['brave.com'] },
  { key: 'yandex', brands: ['yandex'] },
  { key: 'baidu', domains: ['baidu.com'] },
  { key: 'facebook', domains: ['facebook.com', 'fb.com', 'fb.me'], hosts: ['com.facebook.katana', 'com.facebook.lite'] },
  { key: 'messenger', domains: ['messenger.com'], hosts: ['com.facebook.orca'] },
  { key: 'instagram', domains: ['instagram.com'], hosts: ['com.instagram.android'] },
  { key: 'threads', domains: ['threads.net', 'threads.com'], hosts: ['com.instagram.barcelona'] },
  { key: 'whatsapp', domains: ['whatsapp.com', 'wa.me'], hosts: ['com.whatsapp'] },
  { key: 'linkedin', domains: ['linkedin.com', 'lnkd.in'], hosts: ['com.linkedin.android'] },
  { key: 'x', domains: ['x.com', 'twitter.com', 't.co'], hosts: ['com.twitter.android'] },
  { key: 'pinterest', brands: ['pinterest'], domains: ['pin.it'], hosts: ['com.pinterest'] },
  { key: 'reddit', domains: ['reddit.com', 'redd.it'], hosts: ['com.reddit.frontpage'] },
  { key: 'tiktok', domains: ['tiktok.com'], hosts: ['com.zhiliaoapp.musically'] },
  { key: 'snapchat', domains: ['snapchat.com'], hosts: ['com.snapchat.android'] },
  { key: 'telegram', domains: ['telegram.org', 't.me'], hosts: ['org.telegram.messenger'] },
  { key: 'bluesky', domains: ['bsky.app'] },
  { key: 'chatgpt', domains: ['chatgpt.com'], hosts: ['chat.openai.com'] },
  { key: 'perplexity', domains: ['perplexity.ai'] },
  { key: 'claude', domains: ['claude.ai'] },
  { key: 'copilot', hosts: ['copilot.microsoft.com'] },
  { key: 'outlook', hosts: ['outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'com.microsoft.office.outlook'] },
] as const satisfies readonly Service[];

export type ServiceKey = (typeof SERVICES)[number]['key'];
export const SERVICE_KEYS: readonly ServiceKey[] = SERVICES.map((service) => service.key);

const BY_HOST = new Map<string, ServiceKey>(SERVICES.flatMap((service: Service & { key: ServiceKey }) => (service.hosts ?? []).map((host) => [host, service.key] as const)));
const BY_DOMAIN: readonly (readonly [string, ServiceKey])[] = SERVICES.flatMap((service: Service & { key: ServiceKey }) => (service.domains ?? []).map((domain) => [domain, service.key] as const));
// `google.is`, `google.co.uk`, `google.com.au`, and anything before them; never `google.example.com`,
// and never a look-alike under an ending that is no country's (`google.top`, `pinterest.xyz`).
const BY_BRAND: readonly (readonly [RegExp, ServiceKey])[] = SERVICES.flatMap((service: Service & { key: ServiceKey }) =>
  (service.brands ?? []).map((brand) => [new RegExp(`(^|\\.)${brand}\\.([a-z]{2}|com|net|org|com?\\.[a-z]{2})$`), service.key] as const),
);

/** The service a referring host belongs to, or null: by its whole name, then its domain, then its name under any country ending. */
export function serviceOf(host: string): ServiceKey | null {
  const name = host.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (name === '') return null;
  const whole = BY_HOST.get(name);
  if (whole) return whole;
  for (const [domain, key] of BY_DOMAIN) if (name === domain || name.endsWith(`.${domain}`)) return key;
  for (const [pattern, key] of BY_BRAND) if (pattern.test(name)) return key;
  return null;
}

/**
 * Umami's referring hosts, largest first, as the rows the page shows: each service's hosts gathered
 * under it, then cut to `limit` rows, so a service's small hosts are not lost to the cut. A row
 * stands where its largest host stands; between equals, Umami's order is kept.
 *
 * `complete`: Umami answered with fewer rows than were asked for, so these are all the hosts it has
 * for the period. Only then is a service with one host given that host's figure as its own.
 *
 * No figure is made here: every number in the result is one Umami gave for a host.
 */
export function groupSources(rows: readonly Ranked[], { limit, complete }: { limit: number; complete: boolean }): Source[] {
  const sources: Source[] = [];
  const byService = new Map<ServiceKey, Source>();
  for (const row of rows) {
    const service = serviceOf(row.name);
    const host = { name: row.name, visitors: row.visitors };
    if (service === null) {
      sources.push({ service: null, hosts: [host], visitors: row.visitors });
      continue;
    }
    const group = byService.get(service);
    if (group) group.hosts.push(host);
    else {
      const made: Source = { service, hosts: [host], visitors: null };
      byService.set(service, made);
      sources.push(made);
    }
  }
  const largest = (source: Source) => Math.max(...source.hosts.map((host) => host.visitors));
  for (const group of byService.values()) {
    // `sort` is stable: equal hosts keep Umami's order.
    group.hosts.sort((a, b) => b.visitors - a.visitors);
    group.visitors = complete && group.hosts.length === 1 ? group.hosts[0]!.visitors : null;
  }
  return sources.sort((a, b) => largest(b) - largest(a)).slice(0, limit);
}
