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

// The LABAK tenant module, as approved in docs/clients/labak/content-model.md (sections 2 and 3).
// Type names, field keys, kinds, limits and required flags are final; labels were approved by Einar
// in the copy batch of 2026-11-23 (docs/clients/labak/copy-batch.md).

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
    phone: text({ label: 'Sími', max: 40 }),
    fax: text({ label: 'Fax', max: 40 }),
    email: text({ label: 'Netfang', max: 200 }),
    website: link({ label: 'Vefsíða' }),
    facebook: link({ label: 'Facebook' }),
    instagram: link({ label: 'Instagram' }),
    logo: image({ label: 'Merki', required: true }),
  },
  preview: { title: 'name' },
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

const cakeType = defineType({
  name: 'cake',
  version: 1,
  label: 'Kaka ársins',
  fields: {
    year: text({ label: 'Ár', required: true, max: 4 }),
    name: text({ label: 'Heiti', required: true, max: 120 }),
    image: image({ label: 'Mynd', required: true }),
    description: text({ label: 'Lýsing', multiline: true, max: 1000 }),
    news: reference({ label: 'Tengd frétt', to: ['news'] }),
  },
  // `year` is a text field, so the list's title can be text. Newest first, set by hand (A10).
  preview: { title: 'year' },
  orderBy: 'manual',
});

/** A singleton, DLD's shape. `preview` and `orderBy` name `email` only because a type needs them. */
const contactType = defineType({
  name: 'contact',
  version: 1,
  label: 'Tengiliðaupplýsingar',
  fields: {
    email: text({ label: 'Netfang', required: true, max: 200 }),
    phone: text({ label: 'Sími', max: 40 }),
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
  branding: { name: 'LABAK', shortName: 'LABAK' },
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
        sourceLabel: text({ label: 'Texti á heimildahnappi', max: 80 }),
        gallery: list(image({ label: 'Mynd' }), { label: 'Fleiri myndir', max: 20 }),
      },
    }),
    memberType,
    cakeType,
    boardType,
    contactType,
  ],
  structure: [
    { type: 'news', label: 'Fréttir' },
    { type: 'member', label: 'Félagsmenn' },
    { type: 'cake', label: 'Kaka ársins' },
    { type: 'board', label: 'Stjórn', singleton: true },
    { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true },
  ],
  site: {
    news: {
      path: newsPath,
      checks(e, release, previous) {
        const current = release.entries('news');
        const present = has(current, e);
        const expect: LiveCheck['expect'] = present ? 'present' : 'absent';
        // The home page lists the latest HOME_LATEST_COUNT entries. The release decides while the
        // entry is published; once it is gone, the previous release says whether it was listed.
        const position = positionIn(present ? current : (previous?.entries('news') ?? []), e);
        const onHome = position !== -1 && position < HOME_LATEST_COUNT;
        return [
          { path: newsPath(e), expect },
          { path: '/frettir', expect },
          ...(onHome ? [{ path: '/', expect }] : []),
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
});
