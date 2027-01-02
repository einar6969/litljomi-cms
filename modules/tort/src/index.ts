import {
  defineModule,
  defineType,
  group,
  image,
  link,
  list,
  richText,
  text,
  type LiveCheck,
  type ReleaseView,
  type SiteEntry,
} from '@litljomi/cms-schema';

// The TORT tenant module, as approved by Einar on 2026-12-15; the reasons are in README.md.
// Type names, field keys and kinds are final; a limit or a required flag may only be loosened.

/** What a lawyer and another member of staff have in common. */
const personFields = () => ({
  name: text({ label: 'Nafn', required: true, max: 120 }),
  jobTitle: text({ label: 'Starfsheiti', required: true, max: 120 }),
  // A copy made for somebody new would otherwise publish the first one's address unseen.
  email: text({ label: 'Netfang', max: 200, format: 'email', confirmOnCopy: true }),
  portrait: image({ label: 'Andlitsmynd', required: true }),
});

const lawyerType = defineType({
  name: 'lawyer',
  version: 1,
  label: 'Lögmaður',
  fields: {
    ...personFields(),
    intro: text({ label: 'Kynning', multiline: true, max: 1500 }),
    cv: list(
      group({
        label: 'Hluti',
        fields: {
          heading: text({ label: 'Fyrirsögn', required: true, max: 80 }),
          items: list(text({ label: 'Atriði', max: 300 }), { label: 'Atriði undir fyrirsögn', required: true, max: 20 }),
        },
      }),
      { label: 'Menntun og ferill', max: 6 },
    ),
  },
  preview: { title: 'name', media: 'portrait', detail: 'jobTitle' },
  sections: [
    { label: 'Grunnupplýsingar', fields: ['jobTitle', 'email', 'portrait'] },
    { label: 'Kynning og ferill', fields: ['intro', 'cv'] },
  ],
  orderBy: 'manual',
});

const staffType = defineType({
  name: 'staff',
  version: 1,
  label: 'Starfsmaður',
  fields: personFields(),
  preview: { title: 'name', media: 'portrait', detail: 'jobTitle' },
  orderBy: 'manual',
});

const practiceAreaType = defineType({
  name: 'practice-area',
  version: 1,
  label: 'Starfssvið',
  fields: {
    // The site sizes the name to fill the page's width: a longer one is too small to read on a phone.
    name: text({ label: 'Heiti', required: true, max: 40, help: 'Hafðu heitið stutt. Vefurinn stækkar það í fulla breidd síðunnar, svo langt heiti verður smátt í síma.' }),
    summary: text({ label: 'Stutt lýsing (á forsíðu og efst á síðunni Starfssvið)', required: true, multiline: true, max: 600 }),
    body: richText({ label: 'Nánari texti (aðeins á síðunni Starfssvið)' }),
  },
  preview: { title: 'name' },
  orderBy: 'manual',
});

// The five single pages. `preview` and `orderBy` name a field only because a type needs them.

const homeType = defineType({
  name: 'home',
  version: 2,
  label: 'Forsíða',
  fields: {
    headline: text({ label: 'Aðalfyrirsögn', required: true, max: 120 }),
    introShort: text({ label: 'Stuttur inngangur', required: true, multiline: true, max: 400 }),
    introLead: text({ label: 'Inngangur með stóru letri', required: true, multiline: true, max: 400 }),
    servicesHeading: text({ label: 'Fyrirsögn þjónustulista', required: true, max: 80 }),
    services: list(text({ label: 'Atriði', max: 80 }), { label: 'Þjónusta', required: true, max: 10 }),
  },
  preview: { title: 'headline' },
  sections: [
    // A single page keeps its title field in the form, and a field no section names comes last.
    { label: 'Inngangur', fields: ['headline', 'introShort', 'introLead'] },
    { label: 'Þjónusta', fields: ['servicesHeading', 'services'] },
  ],
  orderBy: 'headline',
  transforms: {
    // 1 -> 2: the site's new look has no „Reynsla“ section, so its two fields are gone. Nothing else changes.
    1: (data) => {
      const { experienceHeading: _heading, experience: _groups, ...rest } = data as Record<string, unknown>;
      return rest;
    },
  },
});

const aboutType = defineType({
  name: 'about',
  version: 1,
  label: 'Um TORT',
  fields: {
    lead: text({ label: 'Inngangur með stóru letri', required: true, multiline: true, max: 200 }),
    body: richText({ label: 'Texti', required: true }),
    factsHeading: text({ label: 'Fyrirsögn staðreynda', required: true, max: 80 }),
    facts: list(
      group({
        label: 'Staðreynd',
        fields: {
          label: text({ label: 'Heiti', required: true, max: 40 }),
          text: text({ label: 'Texti', required: true, max: 200 }),
        },
      }),
      { label: 'Staðreyndir', required: true, max: 8 },
    ),
  },
  preview: { title: 'lead' },
  orderBy: 'lead',
});

const practicePageType = defineType({
  name: 'practice-page',
  version: 1,
  label: 'Inngangur að starfssviðum',
  fields: { intro: text({ label: 'Inngangur', required: true, multiline: true, max: 400 }) },
  preview: { title: 'intro' },
  orderBy: 'intro',
});

const contactType = defineType({
  name: 'contact',
  version: 1,
  label: 'Tengiliðaupplýsingar',
  fields: {
    phone: text({ label: 'Sími', required: true, max: 40, format: 'phone' }),
    // Where enquiries are sent is a server setting on the site, never in the CMS (README).
    email: text({
      label: 'Netfang sem birtist á vefnum',
      required: true,
      max: 200,
      format: 'email',
      help: 'Aðeins netfangið sem gestir sjá. Það ræður ekki hvert fyrirspurnir úr forminu á vefnum eru sendar.',
    }),
    address: group({
      label: 'Heimilisfang',
      required: true,
      fields: {
        line1: text({ label: 'Gata og húsnúmer', required: true, max: 120 }),
        line2: text({ label: 'Póstnúmer og staður', required: true, max: 120 }),
      },
    }),
    hours: text({ label: 'Afgreiðslutími', required: true, max: 120 }),
    mapUrl: link({ label: 'Hlekkur á kort', required: true }),
  },
  preview: { title: 'email' },
  orderBy: 'email',
});

const privacyType = defineType({
  name: 'privacy',
  version: 1,
  label: 'Persónuverndarstefna',
  fields: {
    intro: text({ label: 'Inngangur', required: true, multiline: true, max: 1000 }),
    sections: list(
      group({
        label: 'Kafli',
        fields: {
          heading: text({ label: 'Fyrirsögn', required: true, max: 120 }),
          body: richText({ label: 'Texti', required: true }),
        },
      }),
      { label: 'Kaflar', required: true, max: 20 },
    ),
  },
  preview: { title: 'intro' },
  orderBy: 'intro',
});

const has = (release: ReleaseView, e: SiteEntry): boolean => release.entries(e.type).some((x) => x.id === e.id);
const expectOf = (release: ReleaseView, e: SiteEntry): LiveCheck['expect'] => (has(release, e) ? 'present' : 'absent');
/** The type's entries' ids in the release's order: for a type ordered by hand, the editors' order. */
const ids = (release: ReleaseView, type: string): string[] => release.entries(type).map((e) => e.id);

/** Checks for a type shown on fixed pages only. */
const shownOn =
  (...paths: string[]) =>
  (e: SiteEntry, release: ReleaseView): LiveCheck[] =>
    paths.map((path) => ({ path, expect: expectOf(release, e) }));

/** The site's fixed pages. Each shows the contact details, in its header or footer. */
const FIXED_PAGES = ['/', '/um-tort', '/starfssvid', '/starfsfolk', '/hafa-samband', '/personuvernd'];

const lawyerPath = (e: SiteEntry): string => {
  if (e.slug === null) throw new Error(`lawyer entry ${e.id} has no slug`);
  return '/starfsfolk/' + e.slug;
};

export default defineModule({
  tenant: 'tort',
  locale: 'is',
  branding: { name: 'TORT lögmenn' },
  types: [lawyerType, staffType, practiceAreaType, homeType, aboutType, practicePageType, contactType, privacyType],
  structure: [
    {
      group: 'Efni',
      items: [
        {
          workspace: 'Starfsfólk',
          items: [
            { type: 'lawyer', label: 'Lögmenn', create: 'Nýr lögmaður', empty: 'Engir lögmenn ennþá.', icon: 'scale', views: ['cards'] },
            { type: 'staff', label: 'Aðrir starfsmenn', create: 'Nýr starfsmaður', empty: 'Engir aðrir starfsmenn ennþá.', icon: 'user', views: ['cards'] },
          ],
        },
        { type: 'practice-area', label: 'Starfssvið', create: 'Nýtt starfssvið', empty: 'Engin starfssvið ennþá.', icon: 'briefcase', intro: { type: 'practice-page', label: 'Inngangur að starfssviðum', publish: 'Birta inngang' } },
      ],
    },
    {
      group: 'Vefurinn',
      items: [
        {
          workspace: 'Uppsetning',
          items: [
            { type: 'home', label: 'Forsíða', singleton: true, words: { publish: 'Birta forsíðu', published: 'Forsíða hefur verið birt.', within: 'Forsíðu' } },
            { type: 'about', label: 'Um TORT', singleton: true, words: { publish: 'Birta „Um TORT“', published: 'Síðan „Um TORT“ hefur verið birt.', before: 'á síðunni', within: '„Um TORT“' } },
          ],
        },
        { type: 'privacy', label: 'Persónuverndarstefna', singleton: true },
        { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true },
      ],
    },
  ],
  site: {
    lawyer: {
      path: lawyerPath,
      // A published lawyer is not checked on the home page: the site shows no people there.
      // An unpublished one must be gone from it all the same, whatever the site shows.
      checks(e, release) {
        const expect = expectOf(release, e);
        return [
          { path: lawyerPath(e), expect },
          { path: '/starfsfolk', expect },
          ...(expect === 'absent' ? [{ path: '/', expect }] : []),
        ];
      },
      // Decision 107 (plan §3.1): /starfsfolk lists every lawyer in the editors' order. The order
      // check reads one type's markers at a time, so staff prove theirs on the same page.
      ordered: (release) => [{ path: '/starfsfolk', ids: ids(release, 'lawyer') }],
    },
    staff: {
      // The home page as for a lawyer.
      checks(e, release) {
        const expect = expectOf(release, e);
        return [{ path: '/starfsfolk', expect }, ...(expect === 'absent' ? [{ path: '/', expect }] : [])];
      },
      ordered: (release) => [{ path: '/starfsfolk', ids: ids(release, 'staff') }],
    },
    // Every practice area, in the editors' order, as cards on the home page and in full on /starfssvid.
    'practice-area': {
      checks: shownOn('/', '/starfssvid'),
      ordered: (release) => ['/', '/starfssvid'].map((path) => ({ path, ids: ids(release, 'practice-area') })),
    },
    home: { checks: shownOn('/') },
    about: { checks: shownOn('/um-tort') },
    'practice-page': { checks: shownOn('/starfssvid') },
    contact: { checks: shownOn(...FIXED_PAGES) },
    privacy: { checks: shownOn('/personuvernd') },
  },
  // „Allt er rétt“: how many months each may stand before the editors are asked (Einar, 2027-01-02).
  review: { lawyer: 6, staff: 6, contact: 12, privacy: 12 },
  // The help page's notes on this site (SV-02): what the README's reasons make of the model that an
  // editor can't see in the form. Approved by Einar, 2026-12-29. A name in „ “ is a label of
  // this module's, as the editor shows it; a page of the site is named without quotes.
  help: {
    notes: [
      {
        topic: 'ordering',
        text: 'Röð lögmanna og annarra starfsmanna ræður röðinni á síðunni Starfsfólk. Röð starfssviða ræður röðinni á forsíðunni og á síðunni Starfssvið.',
      },
      {
        title: 'Lögmenn og aðrir starfsmenn',
        text: 'Hver lögmaður í „Lögmenn“ á sína síðu á vefnum, með kynningu og ferli. Þeir sem eru í „Aðrir starfsmenn“ sjást aðeins á síðunni Starfsfólk. Færist einhver á milli þarf að stofna nýja færslu í hinum listanum.',
      },
      {
        title: 'Heiti starfssviðs',
        text: 'Vefurinn stækkar heiti starfssviðs þar til það fyllir breidd síðunnar. Þess vegna má það mest vera 40 stafir: lengra heiti yrði of smátt á síma.',
      },
      {
        title: 'Fyrirspurnir af vefnum',
        text: '„Netfang sem birtist á vefnum“ er aðeins það sem síðurnar sýna. Hvert fyrirspurnir úr forminu á vefnum eru sendar er stillt í vefnum sjálfum. Hafðu samband við Litljóma til að breyta því.',
      },
      {
        title: 'Það sem er ekki í vefstjórninni',
        text: 'Valmyndin, fastar fyrirsagnir, textar á hnöppum og í formum og merki stofunnar eru hluti af vefnum sjálfum. Hafðu samband við Litljóma til að breyta þeim.',
      },
    ],
  },
});
