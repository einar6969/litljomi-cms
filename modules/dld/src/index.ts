import {
  date,
  defineModule,
  defineType,
  group,
  image,
  link,
  list,
  reference,
  richText,
  select,
  text,
  video,
  type LiveCheck,
  type SiteEntry,
} from '@litljomi/cms-schema';
import { DLD_MARK } from './mark.ts';

// The DLD tenant module, as approved by Einar; the reasons are in README.md.
// Type names, field keys and kinds are final; a limit or a required flag may only be loosened.

/** How many news entries the home page lists (the site shows the three newest). */
export const HOME_LATEST_COUNT = 3;

/** DLD's seven project categories, stored value and label, in today's order. Never rename a value. */
export const CATEGORIES = [
  { value: 'fraedsluefni', label: 'Fræðsluefni' },
  { value: 'honnun', label: 'Hönnun' },
  { value: 'samkeppnir', label: 'Samkeppnir' },
  { value: 'skipulag-utivist', label: 'Skipulag / útivist' },
  { value: 'voruhonnun', label: 'Vöruhönnun' },
  { value: 'thatttokuhonnun', label: 'Þátttökuhönnun' },
  { value: 'throunarverkefni', label: 'Þróunarverkefni, sýningar og innsetningar' },
] as const;

/** What the editor says where projects are chosen. */
const PROJECT_WORDS = {
  choose: 'Velja verk',
  replace: 'Skipta um verk',
  remove: 'Fjarlægja verk',
  search: 'Leita að verki',
  none: 'Ekkert verk passar við leitina.',
};

/** One service's featured works: up to three projects, none required. */
const serviceWorks = (label: string) => list(reference({ label: 'Verk', to: ['project'] }), { label, max: 3, view: 'cards', words: PROJECT_WORDS });

const projectType = defineType({
  name: 'project',
  version: 1,
  label: 'Verk',
  fields: {
    title: text({ label: 'Titill', required: true, max: 120 }),
    lead: text({ label: 'Inngangur', max: 300 }),
    categories: list(select({ label: 'Flokkur', options: CATEGORIES }), { label: 'Flokkar', max: 7 }),
    heroVideo: video({ label: 'Myndband efst', still: 'optional' }),
    images: list(image({ label: 'Mynd' }), { label: 'Myndir (sú fyrsta er aðalmynd)', required: true, min: 1, max: 40 }),
    body: richText({ label: 'Texti', documents: true }),
    // One question for the whole group in a copied project: each fact is the other project's (Einar, 2027-01-02).
    facts: group({
      label: 'Staðreyndir',
      confirmOnCopy: true,
      fields: {
        client: text({ label: 'Verkkaupi', max: 300 }),
        year: text({ label: 'Framkvæmt (ár)', max: 300 }),
        contractors: text({ label: 'Verktakar', max: 300 }),
        collaborators: text({ label: 'Samstarf', max: 300 }),
        location: text({ label: 'Staðsetning', max: 300 }),
        role: text({ label: 'Hlutverk DLD', max: 300 }),
        award: text({ label: 'Viðurkenning', max: 300 }),
      },
    }),
    videos: list(video({ label: 'Myndband', still: 'required' }), { label: 'Myndbönd', max: 6 }),
  },
  preview: { title: 'title', media: 'images', detail: 'categories' },
  // The editor's headings (Phase C copy batch); Staðreyndir has the name of its one group.
  sections: [
    { label: 'Grunnupplýsingar', fields: ['lead', 'categories'] },
    { label: 'Myndir og myndbönd', fields: ['images', 'heroVideo', 'videos'] },
    { label: 'Texti', fields: ['body'] },
    { label: 'Staðreyndir', fields: ['facts'], columns: 2 },
  ],
  // No sort date: editors set the order by dragging in the list; a new project lands first (A12).
  orderBy: 'manual',
});

/**
 * A tenant type, not an extension of the shared library `news` type: `excerpt` and `source` are left
 * out because DLD's site shows neither. `title`, `date` and `body` are as in the library type; `image`
 * is optional here, because a post may be a video or a text alone.
 */
const newsType = defineType({
  name: 'news',
  version: 1,
  label: 'Frétt',
  fields: {
    title: text({ label: 'Titill', required: true, max: 200 }),
    // The site shows a Christmas card by its year alone (its `news-date.ts`), and its image whole.
    date: date({ label: 'Dagsetning', required: true, helpWhen: [{ field: 'kind', equals: 'jolakvedja', help: 'Á jólakveðju sýnir vefurinn aðeins ártalið.' }] }),
    kind: select({
      label: 'Tegund færslu',
      required: true,
      options: [
        { value: 'frett', label: 'Frétt eða verkefnapistill' },
        { value: 'jolakvedja', label: 'Jólakveðja' },
      ],
    }),
    lead: text({ label: 'Inngangur', max: 300 }),
    image: image({
      label: 'Aðalmynd',
      help: 'Má vera tóm. Þá notar vefurinn kyrrmynd úr myndbandi fréttarinnar, ef hún er til, á spjöldum og þegar fréttinni er deilt.',
      helpWhen: [{ field: 'kind', equals: 'jolakvedja', help: 'Á jólakveðju er myndin sýnd í heild, óskorin.' }],
    }),
    heroVideo: video({ label: 'Myndband efst', still: 'optional' }),
    gallery: list(image({ label: 'Mynd' }), { label: 'Fleiri myndir', max: 20 }),
    body: richText({ label: 'Texti', documents: true }),
    relatedProject: reference({ label: 'Tengt verk', to: ['project'], words: PROJECT_WORDS }),
    videos: list(video({ label: 'Myndband', still: 'required' }), { label: 'Myndbönd', max: 6 }),
  },
  preview: { title: 'title', media: 'image' },
  orderBy: 'date',
  sections: [
    { label: 'Grunnupplýsingar', fields: ['date', 'kind', 'lead', 'relatedProject'] },
    { label: 'Myndir og myndbönd', fields: ['image', 'heroVideo', 'gallery', 'videos'] },
    { label: 'Texti', fields: ['body'] },
  ],
});

const personType = defineType({
  name: 'person',
  version: 1,
  label: 'Starfsmaður',
  fields: {
    name: text({ label: 'Nafn', required: true, max: 120 }),
    jobTitle: text({ label: 'Starfsheiti', required: true, max: 120 }),
    role: text({ label: 'Hlutverk hjá DLD', max: 200 }),
    // In a copied entry it is somebody else's: looked over before it is published (Einar, 2027-01-02).
    email: text({ label: 'Netfang', max: 200, format: 'email', confirmOnCopy: true }),
    portrait: image({ label: 'Andlitsmynd', required: true }),
    bio: list(
      group({
        label: 'Hluti',
        fields: {
          heading: text({ label: 'Fyrirsögn', required: true, max: 80 }),
          items: list(text({ label: 'Atriði', max: 300 }), { label: 'Atriði undir fyrirsögn', max: 20 }),
        },
      }),
      { label: 'Menntun og ferill', max: 6 },
    ),
  },
  preview: { title: 'name', media: 'portrait', detail: 'jobTitle' },
  sections: [{ label: 'Grunnupplýsingar', fields: ['jobTitle', 'role', 'email', 'portrait'] }],
  // Editors set the order by dragging in the list (A12).
  orderBy: 'manual',
});

/**
 * The shapes the site cuts a slide to: the hero fills the window (`min-h-svh`, `object-cover`, at the
 * focal point), so these are two windows, a laptop's and a phone's with the browser's bars in view.
 * Measured on the site, 2026-12-16; a change of the hero there is a change here.
 */
const HERO_FRAMES = [
  { label: 'Tölva', width: 1440, height: 900 },
  { label: 'Sími', width: 390, height: 664 },
] as const;

/** A singleton. `preview` and `orderBy` name a field only because a type needs them. */
const homeType = defineType({
  name: 'home',
  version: 1,
  label: 'Forsíða',
  fields: {
    slides: list(image({ label: 'Mynd', frames: HERO_FRAMES }), { label: 'Myndir efst á forsíðu', min: 1, max: 8, view: 'gallery' }),
    featured: list(reference({ label: 'Verk', to: ['project'] }), { label: 'Verk á forsíðu', max: 6, view: 'cards', words: PROJECT_WORDS }),
    // The site's h1 is the first slogan; the others take turns in its place.
    slogans: list(text({ label: 'Slagorð', max: 120 }), {
      label: 'Slagorð á forsíðu',
      max: 12,
      view: 'lines',
      firstLabel: 'Aðalfyrirsögn',
      help: 'Slagorðin skiptast á efst á forsíðunni, eitt með hverri mynd. Það fyrsta er aðalfyrirsögn síðunnar.',
      empty: 'Engin slagorð enn.',
    }),
  },
  // Each list by itself, under its own name.
  sections: [
    { label: 'Myndir efst á forsíðu', fields: ['slides'] },
    { label: 'Verk á forsíðu', fields: ['featured'] },
    { label: 'Slagorð á forsíðu', fields: ['slogans'] },
  ],
  // On the same page of the site, under the hero, but an image of `site-images`.
  shortcuts: [{ after: 'slides', type: 'site-images', field: 'homeIntro', label: 'Mynd við kynningu' }],
  preview: { title: 'slogans' },
  orderBy: 'slogans',
});

/**
 * A singleton: what each service on `/thjonusta` features. Eight optional lists of up to three projects;
 * a key is the service's slug on the site. `preview` and `orderBy` name a field only because a type needs them.
 */
const servicesType = defineType({
  name: 'services',
  version: 1,
  label: 'Þjónusta',
  columns: 2,
  fields: {
    thatttokuhonnun: serviceWorks('Þátttökuhönnun'),
    skipulag: serviceWorks('Skipulag'),
    utivistarsvaedi: serviceWorks('Útivist og ferðaþjónusta'),
    leiksvaedi: serviceWorks('Leiksvæði'),
    torg: serviceWorks('Torg og bæjarrými'),
    einkalodir: serviceWorks('Einkalóðir'),
    throunarverkefni: serviceWorks('Þróunarverkefni, sýningar og landlist'),
    voruhonnun: serviceWorks('Vöruhönnun'),
  },
  preview: { title: 'thatttokuhonnun' },
  orderBy: 'thatttokuhonnun',
});

/**
 * A singleton: the site's three fixed images. Each is optional; the site falls back to today's file when one is empty.
 * `preview` and `orderBy` name a field only because a type needs them.
 */
const siteImagesType = defineType({
  name: 'site-images',
  version: 1,
  label: 'Stakar myndir',
  columns: 3,
  // The frames are the site's own boxes (Home/Intro, UmOkkur/Intro).
  fields: {
    homeIntro: image({
      label: 'Mynd við kynningu',
      help: 'Sést við kynningartextann á forsíðunni.',
      frames: [{ label: 'Tölva og sími', width: 4, height: 3 }],
      slot: { page: 'Forsíða', empty: 'Sjálfgefin mynd vefsins birtist hér.' },
    }),
    // The site shows this image in place of the Um okkur video (Einar, 2026-12-03).
    aboutIntro: image({
      label: 'Mynd efst',
      help: 'Kemur í stað myndbandsins efst á Um okkur.',
      frames: [
        { label: 'Tölva', width: 8, height: 3 },
        { label: 'Sími', width: 3, height: 2 },
      ],
      slot: { page: 'Um okkur', empty: 'Myndbandið birtist hér.', emptyKind: 'video', remove: 'Nota myndbandið aftur' },
    }),
    // No frames: the site sends the whole image, and each service that shows it cuts it in its own way.
    shareImage: image({
      label: 'Deilimynd',
      help: 'Sést þegar síðum vefsins er deilt. Verk og fréttir nota sína eigin mynd. Helst 1200 × 630.',
      slot: { page: 'Allar síður', empty: 'Sjálfgefin mynd vefsins birtist hér.' },
    }),
  },
  preview: { title: 'homeIntro' },
  orderBy: 'homeIntro',
});

/** A singleton. `preview` and `orderBy` name a field only because a type needs them. */
const contactType = defineType({
  name: 'contact',
  version: 1,
  label: 'Upplýsingar',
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
    mapUrl: link({ label: 'Hlekkur á Google Maps' }),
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
    footerText: text({ label: 'Texti aftan við höfundarréttarmerki í fæti', max: 200 }),
  },
  sections: [
    { label: 'Netfang og sími', fields: ['email', 'phone'], columns: 2, help: 'Í fæti vefsins og á síðunni „Hafðu samband“.' },
    { label: 'Heimilisfang', fields: ['address', 'mapUrl'], columns: 2, help: 'Í fæti vefsins (með hlekk á kort) og á síðunni „Hafðu samband“.' },
    { label: 'Samfélagsmiðlar', fields: ['socials'], help: 'Efst á hverri síðu og í fæti vefsins.' },
    { label: 'Fótur', fields: ['footerText'], help: 'Á eftir nafni og kennitölu stofunnar í fæti vefsins.' },
  ],
  preview: { title: 'email' },
  orderBy: 'email',
});

const slugOf = (e: SiteEntry): string => {
  if (e.slug === null) throw new Error(`${e.type} entry ${e.id} has no slug`);
  return e.slug;
};
const projectPath = (e: SiteEntry): string => '/verk/' + slugOf(e);
const newsPath = (e: SiteEntry): string => '/frettir/' + slugOf(e);

const has = (entries: SiteEntry[], e: SiteEntry): boolean => entries.some((x) => x.id === e.id);

/**
 * Newest first, then slug ascending, as the site sorts. The release view orders by `sortAt`
 * descending only and does not break ties, so the module sorts again. An entry without a date goes last.
 */
const newsOrder = (entries: SiteEntry[]): SiteEntry[] =>
  [...entries].sort((a, b) => {
    if (a.sortAt !== b.sortAt) {
      if (a.sortAt === null) return 1;
      if (b.sortAt === null) return -1;
      return a.sortAt < b.sortAt ? 1 : -1;
    }
    const sa = a.slug ?? '';
    const sb = b.slug ?? '';
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });

const positionIn = (entries: SiteEntry[], e: SiteEntry): number => entries.findIndex((x) => x.id === e.id);

export default defineModule({
  tenant: 'dld',
  locale: 'is',
  branding: { name: 'Dagný Land Design', mark: { svg: DLD_MARK } },
  // dld.is in Litljómi's Umami (decision 100): the editor's „Tölfræði“. Public: dld.is's pages carry it.
  analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219' },
  types: [projectType, newsType, personType, homeType, contactType, servicesType, siteImagesType],
  structure: [
    {
      group: 'Efni',
      items: [
        { type: 'project', label: 'Verk', create: 'Nýtt verk', empty: 'Engin verk ennþá.', icon: 'layers', views: ['table', 'grid'] },
        { type: 'news', label: 'Fréttir', create: 'Ný frétt', empty: 'Engar fréttir ennþá.', icon: 'newspaper', views: ['table', 'grid'] },
        { type: 'person', label: 'Starfsfólk', create: 'Nýr starfsmaður', empty: 'Ekkert starfsfólk ennþá.', icon: 'user', views: ['cards'], createOnHome: false },
      ],
    },
    {
      group: 'Vefurinn',
      items: [
        {
          workspace: 'Uppsetning',
          items: [
            { type: 'home', label: 'Forsíða', singleton: true, words: { publish: 'Birta forsíðu', published: 'Forsíða hefur verið birt.', within: 'Forsíðu' } },
            { type: 'services', label: 'Þjónusta', singleton: true, words: { publish: 'Birta þjónustu', published: 'Þjónusta hefur verið birt.', within: 'Þjónustu' } },
            { type: 'site-images', label: 'Stakar myndir', singleton: true, words: { publish: 'Birta stakar myndir', published: 'Stakar myndir hafa verið birtar.', within: 'Stökum myndum' } },
          ],
        },
        // Not „Tengiliðaupplýsingar“: the entry also holds the social links and the footer's text.
        { type: 'contact', label: 'Upplýsingar', singleton: true },
      ],
    },
  ],
  site: {
    project: {
      path: projectPath,
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('project'), e) ? 'present' : 'absent';
        return [
          { path: projectPath(e), expect },
          { path: '/verk', expect },
        ];
      },
      // Decision 107 (plan §3.1): /verk lists every project in the editors' order, in a grid read row
      // by row (its category filter is client-side; the page as served is „Allt“). The home page's
      // featured projects, „Tengd verk“ and „Fleiri verk“ are other selections in other orders.
      ordered: (release) => [{ path: '/verk', ids: release.entries('project').map((e) => e.id) }],
    },
    news: {
      path: newsPath,
      checks(e, release, previous) {
        const current = newsOrder(release.entries('news'));
        const present = has(current, e);
        const expect: LiveCheck['expect'] = present ? 'present' : 'absent';
        // The home page lists the three newest. The release decides while the entry is published;
        // once it is gone, the previous release says whether it was listed.
        const position = positionIn(present ? current : newsOrder(previous?.entries('news') ?? []), e);
        const onHome = position !== -1 && position < HOME_LATEST_COUNT;
        return [
          { path: newsPath(e), expect },
          { path: '/frettir', expect },
          ...(onHome ? [{ path: '/', expect }] : []),
        ];
      },
    },
    // No `path` from here on: none has an address of its own by its slug, and each is checked where it shows (A7).
    // `home` and `services` are themselves pages of the site.
    person: {
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('person'), e) ? 'present' : 'absent';
        return [{ path: '/um-okkur', expect }];
      },
      // Decision 107 (plan §3.1): /um-okkur shows every person in the editors' order.
      ordered: (release) => [{ path: '/um-okkur', ids: release.entries('person').map((e) => e.id) }],
    },
    home: {
      ownPage: true,
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('home'), e) ? 'present' : 'absent';
        return [{ path: '/', expect }];
      },
    },
    contact: {
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('contact'), e) ? 'present' : 'absent';
        return [
          { path: '/', expect },
          { path: '/hafdu-samband', expect },
        ];
      },
    },
    services: {
      ownPage: true,
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('services'), e) ? 'present' : 'absent';
        return [{ path: '/thjonusta', expect }];
      },
    },
    'site-images': {
      checks(e, release) {
        const expect: LiveCheck['expect'] = has(release.entries('site-images'), e) ? 'present' : 'absent';
        // The home page first: „Forskoða“ opens the first page named here (§7.5).
        return [
          { path: '/', expect },
          { path: '/um-okkur', expect },
        ];
      },
    },
  },
  // „Allt er rétt“: how many months each may stand before the editors are asked (Einar, 2027-01-02).
  review: { person: 12, contact: 12 },
  // The help page's notes on this site (SV-02): what the README's reasons make of the model that an
  // editor can't see in the form. Approved by Einar, 2026-12-29. A name in „ “ is a label of
  // this module's, as the editor shows it; a page of the site is named without quotes.
  help: {
    notes: [
      {
        topic: 'ordering',
        text: 'Röð verka ræður röðinni á síðunni Verk og röð starfsfólks röðinni á síðunni Um okkur. Verkin á forsíðunni og verkin við hverja þjónustu eru valin sérstaklega, í „Forsíða“ og „Þjónusta“.',
      },
      {
        title: 'Frétt án aðalmyndar',
        text: 'Frétt þarf ekki „Aðalmynd“. Vanti hana notar vefurinn kyrrmyndina úr „Myndband efst“, annars kyrrmynd fyrsta myndbandsins sem hefur slíka. Frétt án myndar og myndbands er sýnd með texta eingöngu í yfirliti frétta.',
      },
      { title: 'Jólakveðjur', text: 'Þegar „Tegund færslu“ er „Jólakveðja“ sýnir vefurinn aðeins ártalið úr dagsetningunni.' },
      { title: 'Verk við þjónustu', text: 'Verkin sem þú velur í „Þjónusta“ eru þau sem vefurinn sýnir við hverja þjónustu. Þjónusta án valinna verka sýnir engin.' },
      {
        title: 'Það sem er ekki í vefstjórninni',
        text: 'Textar þjónustusíðunnar, fyrirsagnir og textar á öðrum síðum, valmyndin og heiti verkflokkanna eru hluti af vefnum sjálfum. Hafðu samband við Litljóma til að breyta þeim.',
      },
    ],
  },
});
