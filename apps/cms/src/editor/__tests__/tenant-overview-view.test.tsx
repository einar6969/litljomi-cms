import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { Band, StatusSummary } from '../overview';
import { summarizeStatus } from '../overview';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ createEntryAction: vi.fn() }));
// Each link's `prefetch`, by its address, so the tests see which links are not prefetched.
const prefetched = vi.hoisted(() => new Map<string, boolean | undefined>());
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
    prefetched.set(href, prefetch);
    return <a href={href} {...rest}>{children}</a>;
  },
}));

const { greeting, TenantOverview } = await import('../TenantOverview');

type Overview = React.ComponentProps<typeof TenantOverview>['overview'];

const NOW = new Date('2026-11-05T15:00:00Z');
const ENTRY = { id: 'e1', type: 'news', title: 'Jólabakstur', status: 'published' as const, updated_at: '2026-11-05T14:32:00Z' };
const UP_TO_DATE: Band = { heading: t.overview.upToDate, tag: true, lastPublished: '2026-11-05T14:32:00Z', viewChanges: false, siteUrl: 'https://example.test' };
const summary: StatusSummary = summarizeStatus([]);

const overview = (over: Partial<Overview> = {}): Overview => ({
  band: UP_TO_DATE,
  counts: new Map(),
  recent: { ok: true, value: [ENTRY] },
  waiting: { ok: true, value: [] },
  waitingTotal: 0,
  showingWaiting: false,
  thumbs: new Map(),
  pages: [],
  pagesFailed: false,
  status: { ok: true, value: summary },
  ...over,
});

const typeLabel = (type: string) => (type === 'news' ? 'Fréttir' : undefined);

const render = (over: Partial<Overview> = {}, structure: React.ComponentProps<typeof TenantOverview>['structure'] = [{ type: 'news', label: 'Fréttir' }], missingAlt: number | null = null) =>
  renderToStaticMarkup(<TenantOverview tenantSlug="acme" tenantName="Acme" structure={structure} typeLabel={typeLabel} overview={overview(over)} now={NOW} missingAlt={missingAlt} />);

describe('the tenant overview', () => {
  it('keeps the tenant name as the only h1, over the greeting', () => {
    const html = render();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="kicker">Acme</h1>');
    expect(html).toContain(t.tenant.greeting);
  });

  it('greets an account with a name by its given name, under the same tenant kicker', () => {
    const html = renderToStaticMarkup(
      <TenantOverview tenantSlug="acme" tenantName="Acme" givenName="Dagný" structure={[]} typeLabel={typeLabel} overview={overview()} now={NOW} missingAlt={null} />,
    );
    expect(html).toContain('<h1 class="kicker">Acme</h1>');
    expect(html).toContain('<p class="greet">Góðan daginn, Dagný.</p>');
  });

  it('keeps „Góðan daginn.“ for an account without a name', () => {
    expect(greeting(null)).toBe('Góðan daginn.');
    expect(greeting(undefined)).toBe('Góðan daginn.');
    expect(greeting('Jón-Gunnar')).toBe('Góðan daginn, Jón-Gunnar.');
    // A name goes in as it is: no replacement pattern in it is read as one.
    expect(greeting("$&$'x")).toBe("Góðan daginn, $&$'x.");
    expect(render()).toContain('<p class="greet">Góðan daginn.</p>');
  });

  it('labels the band by its heading', () => {
    const html = render();
    expect(html).toMatch(/<section class="dash-sec" aria-labelledby="site-state">/);
    expect(html).toContain(`<h2 id="site-state">${t.overview.upToDate}</h2>`);
  });

  it('shows the tag, last published and the site link from the band', () => {
    const html = render();
    // The tag is the site link's green dot, and said in words for a screen reader.
    expect(html).toContain(`<span class="sr-only">${t.overview.live}</span>`);
    expect(html).toContain('<span class="dot dot-live" aria-hidden="true">');
    expect(html).toContain(t.overview.lastPublished);
    expect(html).toContain('<time dateTime="2026-11-05T14:32:00Z" class="num');
    expect(html).toContain('í dag, 14:32');
    expect(html).toMatch(/<a href="https:\/\/example.test" target="_blank" rel="noopener noreferrer" class="btn btn-line site-link">/);
    expect(html).toContain(`<span class="sr-only">${t.overview.viewSite}: </span><span class="site-host">example.test</span>`);
  });

  it('shows none of them when the band has none', () => {
    const html = render({ band: { heading: t.publish.statusUnavailable, tag: false, lastPublished: null, viewChanges: false, siteUrl: null } });
    expect(html).toContain(t.publish.statusUnavailable);
    expect(html).not.toContain('tag-go');
    expect(html).not.toContain('dot-live');
    expect(html).not.toContain(t.overview.live);
    expect(html).not.toContain(t.overview.lastPublished);
    expect(html).not.toContain(t.overview.viewSite);
    expect(html).not.toContain(t.overview.showAll);
  });

  it('keeps the site link but no green dot when nothing proves the site out', () => {
    const html = render({ band: { ...UP_TO_DATE, tag: false } });
    expect(html).toContain('<span class="dot" aria-hidden="true">');
    expect(html).not.toContain('dot-live');
    expect(html).not.toContain(t.overview.live);
  });

  it('lists the waiting entries under the band, each with its type, time and pill', () => {
    const changed = { ...ENTRY, id: 'w1', title: 'Breytt frétt', status: 'changed' as const };
    const html = render({ band: { ...UP_TO_DATE, heading: '1 breyting bíður birtingar.', viewChanges: true }, waiting: { ok: true, value: [changed] }, waitingTotal: 1 });
    const list = /<ul class="wait-list"[^>]*>(.*?)<\/ul>/.exec(html)![1];
    expect(list).toContain('<a href="/t/acme/news/w1" class="t">Breytt frétt</a>');
    expect(list).toContain('Fréttir · ');
    expect(list).toContain(t.entries.statuses.changed);
    // All of them are listed, so there is nothing more to show.
    expect(html).not.toContain(t.overview.showAll);
  });

  it('offers „Sýna allar“ when more wait than are listed, linking to the waiting view', () => {
    const html = render({ waiting: { ok: true, value: [ENTRY] }, waitingTotal: 9 });
    expect(html).toMatch(/<a href="\/t\/acme\?breytingar=1#site-state" class="dash-more">Sýna allar<\/a>/);
  });

  it('shows a picture box only for an entry whose type has a list picture', () => {
    const a = { ...ENTRY, id: 'w1' };
    const b = { ...ENTRY, id: 'w2', type: 'notice' };
    const html = render({ waiting: { ok: true, value: [a, b] }, waitingTotal: 2, thumbs: new Map([['w1', null]]) });
    expect(html.match(/class="row-thumb"/g)).toHaveLength(1);
  });

  it('says a failed waiting read, never an empty list', () => {
    const html = render({ waiting: { ok: false, code: '42501' }, waitingTotal: 3 });
    expect(html).toContain(t.editor.reference.loadError);
    expect(html).not.toContain('wait-list');
    expect(html).not.toContain('42501');
  });

  it('heads the recent table with id="recent" and states its roles', () => {
    const html = render();
    expect(html).toMatch(/<h2[^>]*id="recent"[^>]*>/);
    expect(html).toMatch(/<table[^>]*role="table"[^>]*class="[^"]*entry-table/);
    expect(html.match(/<th[^>]*role="columnheader"/g)).toHaveLength(3);
  });

  it('links a row by its id and keeps the type label out of the link', () => {
    const html = render();
    expect(html).toContain('<a href="/t/acme/news/e1" class="t">Jólabakstur</a>');
    expect(html).toContain('Fréttir</span>');
    const link = /<a href="\/t\/acme\/news\/e1"[^>]*>(.*?)<\/a>/.exec(html)![1];
    expect(link).not.toContain('Fréttir');
  });

  it('shows a singleton without a title by its type label, printed once on the row', () => {
    const home = { id: 'h1', type: 'home', title: null, status: 'published' as const, updated_at: '2026-11-05T14:32:00Z' };
    const html = renderToStaticMarkup(
      <TenantOverview
        tenantSlug="acme"
        tenantName="Acme"
        structure={[{ type: 'news', label: 'Fréttir' }, { type: 'home', label: 'Forsíða', singleton: true }]}
        typeLabel={(type) => (type === 'home' ? 'Forsíða' : 'Fréttir')}
        overview={overview({ recent: { ok: true, value: [home] } })}
        now={NOW}
        missingAlt={null}
      />,
    );
    expect(html).toContain('<a href="/t/acme/home/h1" class="t">Forsíða</a>');
    expect(html).not.toContain(t.entries.untitled);
    expect(html).not.toContain('class="ov-type"');
  });

  it('keeps the untitled fallback and the type label for an untitled entry of a list type', () => {
    const untitled = { ...ENTRY, title: null };
    const html = render({ recent: { ok: true, value: [untitled] } });
    expect(html).toContain(t.entries.untitled);
    expect(html).toContain('<span class="ov-type">Fréttir</span>');
  });

  it('keeps a singleton\'s own title and its type label', () => {
    const titled = { id: 'h1', type: 'home', title: 'Velkomin', status: 'published' as const, updated_at: '2026-11-05T14:32:00Z' };
    const html = renderToStaticMarkup(
      <TenantOverview tenantSlug="acme" tenantName="Acme" structure={[{ type: 'home', label: 'Forsíða', singleton: true }]} typeLabel={() => 'Forsíða'} overview={overview({ recent: { ok: true, value: [titled] } })} now={NOW} missingAlt={null} />,
    );
    expect(html).toContain('class="t">Velkomin</a>');
    expect(html).toContain('<span class="ov-type">Forsíða</span>');
  });

  it('shows the label it is given, whatever the structure says', () => {
    const html = renderToStaticMarkup(
      <TenantOverview tenantSlug="acme" tenantName="Acme" structure={[]} typeLabel={() => 'Tilkynning'} overview={overview({ recent: { ok: true, value: [{ ...ENTRY, type: 'notice' }] } })} now={NOW} missingAlt={null} />,
    );
    expect(html).toContain('<span class="ov-type">Tilkynning</span>');
  });

  it('renders no type label when there is none, and never the key', () => {
    const html = render({ recent: { ok: true, value: [{ ...ENTRY, type: 'notice' }] } });
    expect(html).not.toContain('ov-type');
    expect(html).not.toContain('>notice<');
  });

  it('encodes the slug and the type, and names an untitled entry', () => {
    const html = renderToStaticMarkup(
      <TenantOverview
        tenantSlug="a b"
        tenantName="Acme"
        structure={[{ type: 'x/y', label: 'X' }]}
        typeLabel={typeLabel}
        overview={overview({ recent: { ok: true, value: [{ ...ENTRY, type: 'x/y', title: null }] } })}
        now={NOW}
        missingAlt={null}
      />,
    );
    expect(html).toContain('href="/t/a%20b/x%2Fy/e1"');
    expect(html).toContain(t.entries.untitled);
  });

  it('shows the empty text for an empty list', () => {
    const html = render({ recent: { ok: true, value: [] } });
    expect(html).toContain(t.entries.empty);
    expect(html).not.toContain('<table');
  });

  it('shows the load error for a failed list, never the empty text', () => {
    const html = render({ recent: { ok: false, code: '42501' } });
    expect(html).toContain(t.editor.reference.loadError);
    expect(html).not.toContain(t.entries.empty);
    expect(html).not.toContain('42501');
  });

  it('offers the way back from the waiting view only', () => {
    expect(render()).not.toContain(t.entries.filter.clear);
    const html = render({ showingWaiting: true });
    expect(html).toContain(t.entries.filter.clear);
    expect(html).toMatch(/<a href="\/t\/acme"[^>]*>Hreinsa síu<\/a>/);
  });

  it('gives a tenant with no singletons no Síður card, and the table the full width', () => {
    const html = render();
    expect(html).not.toContain(`>${t.overview.pages}<`);
    expect(html).not.toContain('pages-h');
  });

  it('lists the singletons in the Síður card, with a pill only when there is an entry', () => {
    const pages = [
      { type: 'about', label: 'Um okkur', entry: { ...ENTRY, id: 's1', type: 'about', status: 'changed' as const } },
      { type: 'hours', label: 'Opnunartímar', entry: null },
    ];
    const html = render({ pages }, [{ type: 'about', label: 'Um okkur', singleton: true }, { type: 'hours', label: 'Opnunartímar', singleton: true }]);
    expect(html).toContain(`>${t.overview.pages}<`);
    expect(html).toContain('<a href="/t/acme/about" class="side-t">Um okkur</a>');
    expect(html).toMatch(/<li class="side-row pg-row"><a href="\/t\/acme\/hours" class="side-t">Opnunartímar<\/a><\/li>/);
    expect(html).toContain(t.entries.statuses.changed);
  });

  it('leads to a list’s introduction where it is edited, above the list, from every place that names it', () => {
    const lead = { id: 'i1', type: 'lead', title: 'Um svið', status: 'changed' as const, updated_at: '2026-11-05T14:32:00Z' };
    const html = render({ recent: { ok: true, value: [lead] }, waiting: { ok: true, value: [lead] }, waitingTotal: 1, pages: [{ type: 'lead', label: 'Inngangur', entry: lead }] }, [{ type: 'news', label: 'Fréttir', intro: { type: 'lead', label: 'Inngangur', publish: 'Birta' } }]);
    expect(html).not.toContain('/t/acme/lead');
    // The content type's own row, the waiting row, the recent row and the page's.
    expect(html.match(/href="\/t\/acme\/news"/g)).toHaveLength(4);
  });

  it('prefetches neither the recent entries nor the pages, whose addresses read an entry when rendered', () => {
    prefetched.clear();
    render({ pages: [{ type: 'about', label: 'Um okkur', entry: null }] }, [{ type: 'about', label: 'Um okkur', singleton: true }]);
    expect(prefetched.get('/t/acme/news/e1')).toBe(false);
    expect(prefetched.get('/t/acme/about')).toBe(false);
  });

  it('keeps the Síður rows with no pills and shows the load error when their read failed', () => {
    const html = render({ pages: [{ type: 'about', label: 'Um okkur', entry: null }], pagesFailed: true }, [{ type: 'about', label: 'Um okkur', singleton: true }]);
    expect(html).toContain('href="/t/acme/about"');
    expect(html).toContain(t.editor.reference.loadError);
  });

  it('nudges to the library filter only when images lack alt text', () => {
    expect(render({}, undefined, null)).not.toContain('nudge');
    expect(render({}, undefined, 0)).not.toContain('nudge');
    const one = render({}, undefined, 1);
    expect(one).toContain('1 mynd vantar alt-texta.');
    expect(one).toContain(`<a href="/t/acme/assets?filter=missing-alt" class="nudge-link">${t.overview.altLinkOne}</a>`);
    const many = render({}, undefined, 3);
    expect(many).toContain('3 myndir vantar alt-texta.');
    expect(many).toContain(t.overview.altLinkMany);
  });

  it('lets an unproven state replace green in the list', () => {
    const status = summarizeStatus([
      {
        entry_id: 'e1', action: 'publish', status: 'pending', requested_at: '2026-11-05T12:00:00Z', release_status: null, omitted: false, site_count: 1,
        sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, latest_action: 'publish', nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0,
      },
    ]);
    const html = render({ status: { ok: true, value: status } });
    expect(html).toContain(t.publish.inProgress);
    expect(html).not.toContain('pill-ok');
  });

  it('shows a refusal as „Ekki hægt að birta“, the whole of it in the title only', () => {
    const status = summarizeStatus([
      {
        entry_id: 'e1', action: 'publish', status: 'failed_validation', requested_at: '2026-11-05T12:00:00Z', release_status: null, omitted: false, site_count: 1,
        sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, latest_action: 'publish', nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0,
      },
    ]);
    const html = render({ status: { ok: true, value: status } });
    expect(html).toMatch(/<span class="pill pill-error" title="Ekki hægt að birta: [^"]+"><span aria-hidden="true" class="dot"><\/span><span>Ekki hægt að birta<\/span><\/span>/);
  });

  it('never shows the ok tone when the status read failed', () => {
    const html = render({ status: { ok: false, code: 'capped' } });
    expect(html).toContain(t.entries.statuses.published);
    expect(html).not.toContain('pill-ok');
  });
});
