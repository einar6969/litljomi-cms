import {
  defineModule,
  defineType,
  extendType,
  group,
  image,
  link,
  list,
  newsType,
  reference,
  select,
  text,
  type LiveCheck,
  type ReleaseView,
  type SiteEntry,
} from '@litljomi/cms-schema';

// The LABAK tenant module, as approved by Einar; the reasons are in README.md.
// Type names, field keys, kinds, limits and required flags are final; labels were approved by Einar
// in the copy batch of 2026-11-23 (docs-1.0:docs/clients/labak/copy-batch.md).

/** How many news entries the home page lists (the site's `allArticles.slice(0, 6)`). */
export const HOME_LATEST_COUNT = 6;
/** How many members the home page lists (the first six, in the release's manual order). */
export const HOME_MEMBER_COUNT = 6;
/** How many cakes the home page shows (the first). */
export const HOME_CAKE_COUNT = 1;

/**
 * The three titles a member's manager can hold. A value is stored data: renaming one is a breaking
 * change, with a version bump and a transform (as `member` version 2 did for „Framkvæmdastjóri").
 */
export const MANAGER_TITLES = [
  { value: 'Framkvæmdastjóri', label: 'Framkvæmdastjóri' },
  { value: 'Meistari', label: 'Meistari' },
  { value: 'Framleiðslustjóri', label: 'Framleiðslustjóri' },
] as const;

/** The title as version 1 stored it, before the copy batch (stage 10, Einar 2026-11-23). */
const OLD_MANAGER_TITLE = 'Framkvæmdarstjóri';

const memberType = defineType({
  name: 'member',
  version: 2,
  label: 'Félagsmaður',
  fields: {
    name: text({ label: 'Nafn', required: true, max: 120 }),
    address: text({ label: 'Heimilisfang', max: 120 }),
    location: text({ label: 'Staður', required: true, max: 200 }),
    manager: text({ label: 'Stjórnandi', max: 120 }),
    managerTitle: select({ label: 'Starfsheiti stjórnanda', options: MANAGER_TITLES }),
    phone: text({ label: 'Sími', max: 40, format: 'phone', confirmOnCopy: true }),
    fax: text({ label: 'Fax', max: 40, format: 'phone' }),
    email: text({ label: 'Netfang', max: 200, format: 'email', confirmOnCopy: true }),
    website: link({ label: 'Vefsíða' }),
    facebook: link({ label: 'Facebook' }),
    instagram: link({ label: 'Instagram' }),
    logo: image({ label: 'Merki', required: true }),
  },
  preview: { title: 'name', media: 'logo' },
  sections: [
    { label: 'Grunnupplýsingar', fields: ['location', 'address', 'logo'] },
    { label: 'Stjórnandi', fields: ['manager', 'managerTitle'] },
    { label: 'Samskipti', fields: ['phone', 'fax', 'email', 'website', 'facebook', 'instagram'] },
  ],
  // Editors set the order by dragging in the list; a new member lands first.
  orderBy: 'manual',
  transforms: {
    // 1 -> 2, the copy batch: the title „Framkvæmdarstjóri" became „Framkvæmdastjóri". Every other
    // value, an absent or null title, and every other field are left as they are.
    1: (data) => {
      const d = data as Record<string, unknown>;
      return d.managerTitle === OLD_MANAGER_TITLE ? { ...d, managerTitle: 'Framkvæmdastjóri' } : d;
    },
  },
});

/** A singleton. `preview` and `orderBy` name `chairman` only because a type needs them. */
const boardType = defineType({
  name: 'board',
  version: 1,
  label: 'Stjórn',
  fields: {
    chairman: text({ label: 'Núverandi formaður', required: true, max: 120 }),
    members: list(text({ label: 'Nafn', max: 120 }), { label: 'Aðrir í stjórn', max: 10 }),
    deputies: list(text({ label: 'Nafn', max: 120 }), { label: 'Varamenn', max: 10 }),
    formerChairmen: list(
      group({
        label: 'Formaður',
        fields: {
          name: text({ label: 'Nafn', required: true, max: 120 }),
          years: text({ label: 'Tímabil', required: true, max: 40 }),
        },
      }),
      { label: 'Formenn frá upphafi', max: 60 },
    ),
  },
  preview: { title: 'chairman' },
  orderBy: 'chairman',
});

/** What the editor says where a news article is chosen. */
const NEWS_WORDS = {
  choose: 'Velja frétt',
  replace: 'Skipta um frétt',
  remove: 'Fjarlægja frétt',
  search: 'Leita að frétt',
  none: 'Engin frétt passar við leitina.',
};

const cakeType = defineType({
  name: 'cake',
  version: 1,
  label: 'Kaka ársins',
  fields: {
    year: text({ label: 'Ár', required: true, max: 4 }),
    name: text({ label: 'Heiti', required: true, max: 120 }),
    image: image({ label: 'Mynd', required: true }),
    description: text({ label: 'Lýsing', multiline: true, max: 1000 }),
    news: reference({ label: 'Tengd frétt', to: ['news'], words: NEWS_WORDS }),
  },
  // `year` is a text field, so the list's title can be text. Newest first, set by hand (A10).
  preview: { title: 'year', media: 'image' },
  orderBy: 'manual',
});

/** A singleton, DLD's shape. `preview` and `orderBy` name `email` only because a type needs them. */
const contactType = defineType({
  name: 'contact',
  version: 1,
  label: 'Tengiliðaupplýsingar',
  fields: {
    email: text({ label: 'Netfang', required: true, max: 200, format: 'email' }),
    phone: text({ label: 'Sími', max: 40, format: 'phone' }),
    address: group({
      label: 'Heimilisfang',
      fields: {
        line1: text({ label: 'Gata og húsnúmer', required: true, max: 120 }),
        line2: text({ label: 'Póstnúmer og staður', max: 120 }),
      },
    }),
    socials: list(
      group({
        label: 'Samfélagsmiðill',
        fields: {
          label: text({ label: 'Nafn miðils', required: true, max: 40 }),
          url: link({ label: 'Hlekkur', required: true }),
        },
      }),
      { label: 'Samfélagsmiðlar', max: 8 },
    ),
  },
  preview: { title: 'email' },
  orderBy: 'email',
});

const newsPath = (e: SiteEntry): string => {
  if (e.slug === null) throw new Error(`news entry ${e.id} has no slug`);
  return '/frettir/' + e.slug;
};

const has = (entries: SiteEntry[], e: SiteEntry): boolean => entries.some((x) => x.id === e.id);

const positionIn = (entries: SiteEntry[], e: SiteEntry): number => entries.findIndex((x) => x.id === e.id);

/**
 * Articles on one page of the site's `/frettir`: its `NEWS_PAGE_SIZE`
 * (`src/core/data/news/pagination.ts` in the site's repository, since 2026-11-23). Page 1 is
 * `/frettir`; page n is `/frettir/sida/<n>`.
 */
export const NEWS_PAGE_SIZE = 12;

/**
 * The imported articles that share their date with another, each day's in the old site's order:
 * the site's `JOOMLA_SAME_DAY_ORDER` (`src/core/data/source/news-order.ts`), mirrored so the module
 * places each article on the same page of `/frettir` as the site. Slugs, since a published entry's
 * slug never changes.
 */
export const JOOMLA_SAME_DAY_ORDER: readonly string[] = [
  'hatidarkvedja-stjorn-2024',
  'nina-metayer-kokugerdarmadur',
  'sveinsprof-2023',
  'ny-stjorn-labak-2023',
  'nemakeppni-kornax-forkeppni-2018',
  'kaka-arsins-2018-katrin-jakobsdottir',
  'nemakeppni-2017-urslit',
  'kona-i-stjorn-labak-2017',
  'adalfundur-labak-2017',
  'nemakeppni-2017',
];
const joomlaRank = new Map(JOOMLA_SAME_DAY_ORDER.map((slug, i) => [slug, i]));
const DAY = /^\d{4}-\d{2}-\d{2}/;

/** The day an article is listed under ("" when it has none: listed last), as the site reads its date. */
const dayOf = (e: SiteEntry): string => (e.sortAt !== null && DAY.test(e.sortAt) ? e.sortAt.slice(0, 10) : '');

/**
 * The site's order of news (its `newsOrder`, then its data layer's date sort): newest day first;
 * within a day the imported pairs first, in JOOMLA_SAME_DAY_ORDER, and the rest in the release's
 * order (the sort is stable).
 */
export function siteNewsOrder(entries: SiteEntry[]): SiteEntry[] {
  return [...entries].sort((a, b) => {
    const da = dayOf(a);
    const db = dayOf(b);
    if (da !== db) return da < db ? 1 : -1;
    const ra = a.slug === null ? undefined : joomlaRank.get(a.slug);
    const rb = b.slug === null ? undefined : joomlaRank.get(b.slug);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

/** The page of `/frettir` that lists the article at `position` (from 0) in the site's order. */
export const newsPageOf = (position: number): number => Math.floor(position / NEWS_PAGE_SIZE) + 1;

/** How many pages `/frettir` has for `total` articles: at least one (the site's `newsPageCount`). */
export const newsPageCount = (total: number): number => Math.max(1, Math.ceil(total / NEWS_PAGE_SIZE));

/** A page's address: `/frettir` for the first (the site's `newsPageHref`). */
export const newsPageHref = (page: number): string => (page === 1 ? '/frettir' : `/frettir/sida/${page}`);

/**
 * Checks for a type listed on one page and on the home page's first `homeCount` places, in the
 * release's own order (never re-sorted by date). While the entry is published the release decides;
 * once it is gone, the previous release says whether it was among those places.
 */
const listedChecks =
  (type: string, page: string, homeCount: number): ((e: SiteEntry, release: ReleaseView, previous: ReleaseView | null) => LiveCheck[]) =>
  (e, release, previous) => {
    const current = release.entries(type);
    const present = has(current, e);
    const expect: LiveCheck['expect'] = present ? 'present' : 'absent';
    const position = positionIn(present ? current : (previous?.entries(type) ?? []), e);
    const onHome = position !== -1 && position < homeCount;
    return [{ path: page, expect }, ...(onHome ? [{ path: '/', expect }] : [])];
  };

export default defineModule({
  tenant: 'labak',
  locale: 'is',
  branding: { name: 'LABAK' },
  types: [
    extendType(newsType, {
      label: 'Frétt',
      fieldOverrides: {
        title: { label: 'Titill' },
        date: { label: 'Dagsetning' },
        excerpt: { label: 'Inngangur' },
        image: { label: 'Aðalmynd' },
        body: { label: 'Meginmál', images: true },
        source: { label: 'Heimild' },
      },
      extraFields: {
        secondaryImage: image({ label: 'Aukamynd' }),
        // The label of the site's source button (decision 42.2, Q2); the site shows the button only
        // when an external source has a label.
        sourceLabel: text({ label: 'Texti á heimildahnappi', max: 80, help: 'Hnappurinn birtist aðeins ef hér er texti og heimildin er á öðrum vef.' }),
        gallery: list(image({ label: 'Mynd' }), { label: 'Fleiri myndir', max: 20 }),
      },
      sections: [
        { label: 'Grunnupplýsingar', fields: ['date', 'excerpt'] },
        { label: 'Myndir', fields: ['image', 'secondaryImage', 'gallery'] },
        { label: 'Texti', fields: ['body'] },
        { label: 'Heimild', fields: ['source', 'sourceLabel'] },
      ],
    }),
    memberType,
    cakeType,
    boardType,
    contactType,
  ],
  structure: [
    {
      group: 'Efni',
      items: [
        { type: 'news', label: 'Fréttir', create: 'Ný frétt', empty: 'Engar fréttir ennþá.', icon: 'newspaper' },
        { type: 'cake', label: 'Kaka ársins', create: 'Ný kaka ársins', empty: 'Engin kaka ársins ennþá.', icon: 'cake', views: ['grid'] },
      ],
    },
    {
      group: 'Sambandið',
      items: [
        { type: 'member', label: 'Félagsmenn', create: 'Nýr félagsmaður', empty: 'Engir félagsmenn ennþá.', icon: 'users', views: ['cards'], picture: 'whole' },
        { type: 'board', label: 'Stjórn', singleton: true },
        { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true },
      ],
    },
  ],
  site: {
    news: {
      path: newsPath,
      // In the site's order (siteNewsOrder), `/frettir` lists NEWS_PAGE_SIZE articles a page and the
      // home page the latest HOME_LATEST_COUNT. The release decides while the entry is published;
      // once it is gone, the previous release says where it was listed.
      checks(e, release, previous) {
        const current = siteNewsOrder(release.entries('news'));
        const before = previous ? siteNewsOrder(previous.entries('news')) : [];
        const pages = newsPageCount(current.length);
        const now = positionIn(current, e);
        const was = positionIn(before, e);
        if (now !== -1) {
          const page = newsPageOf(now);
          const checks: LiveCheck[] = [
            { path: newsPath(e), expect: 'present' },
            { path: newsPageHref(page), expect: 'present' },
            ...(now < HOME_LATEST_COUNT ? [{ path: '/', expect: 'present' as const }] : []),
          ];
          // Moved since the previous release (its date changed, or newer articles pushed it on): the
          // page of `/frettir` it left, where that page still exists, and the home page, if it left
          // the latest, no longer list it.
          if (was !== -1) {
            const left = newsPageOf(was);
            if (left !== page && left <= pages) checks.push({ path: newsPageHref(left), expect: 'absent' });
            if (was < HOME_LATEST_COUNT && now >= HOME_LATEST_COUNT) checks.push({ path: '/', expect: 'absent' });
          }
          return checks;
        }
        // Withdrawn: the page of `/frettir` it was on (the last page, when that one is gone; page 1
        // with no previous release) and the home page, if it was among the latest, no longer list it.
        const page = was === -1 ? 1 : Math.min(newsPageOf(was), pages);
        return [
          { path: newsPath(e), expect: 'absent' },
          { path: newsPageHref(page), expect: 'absent' },
          ...(was !== -1 && was < HOME_LATEST_COUNT ? [{ path: '/', expect: 'absent' as const }] : []),
        ];
      },
    },
    // No `path` on the rest: they have no page of their own and are checked where they show.
    member: { checks: listedChecks('member', '/um-felagid', HOME_MEMBER_COUNT) },
    cake: { checks: listedChecks('cake', '/kaka-arsins', HOME_CAKE_COUNT) },
    board: {
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('board'), e) ? 'present' : 'absent';
        return [{ path: '/um-felagid', expect }];
      },
    },
    contact: {
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('contact'), e) ? 'present' : 'absent';
        return [
          { path: '/', expect },
          { path: '/hafa-samband', expect },
        ];
      },
    },
  },
  // „Allt er rétt“: how many months each may stand before the editors are asked (Einar, 2027-01-02).
  review: { member: 12, board: 12, contact: 12 },
  // The help page's notes on this site (SV-02): what the constants above and the README's reasons
  // make of the model that an editor can't see in the form. Approved by Einar, 2026-12-29. A
  // name in „ “ is a label of this module's, as the editor shows it. The numbers are HOME_CAKE_COUNT,
  // HOME_MEMBER_COUNT, HOME_LATEST_COUNT and NEWS_PAGE_SIZE: the module's tests hold the notes to them.
  help: {
    notes: [
      { topic: 'ordering', text: 'Forsíða vefsins sýnir efstu kökuna í „Kaka ársins“ og sex efstu félagsmennina í „Félagsmenn“.' },
      { title: 'Fréttir', text: 'Fréttir raðast eftir „Dagsetning“, sú nýjasta fyrst. Forsíðan sýnir sex nýjustu fréttirnar og fréttasíðan tólf á hverri síðu.' },
      { title: 'Heimild fréttar', text: 'Hnappurinn sem vísar á heimild birtist aðeins þegar „Heimild“ vísar á annan vef og „Texti á heimildahnappi“ er fylltur út.' },
      {
        title: 'Fyrirspurnir af vefnum',
        text: 'Netfangið í „Tengiliðaupplýsingar“ er það sem vefurinn sýnir. Hvert fyrirspurnir úr forminu á vefnum eru sendar er stillt í vefnum sjálfum. Hafðu samband við Litljóma til að breyta því.',
      },
    ],
  },
});
