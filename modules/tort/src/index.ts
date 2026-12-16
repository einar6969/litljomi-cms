import {
  defineModule,
  defineType,
  group,
  image,
  link,
  list,
  reference,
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
  email: text({ label: 'Netfang', max: 200 }),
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
    name: text({ label: 'Heiti', required: true, max: 40 }),
    summary: text({ label: 'Stutt lýsing (á forsíðu og efst á síðunni Starfssvið)', required: true, multiline: true, max: 600 }),
    body: richText({ label: 'Nánari texti (aðeins á síðunni Starfssvið)' }),
  },
  preview: { title: 'name' },
  orderBy: 'manual',
});

// The five single pages. `preview` and `orderBy` name a field only because a type needs them.

const homeType = defineType({
  name: 'home',
  version: 1,
  label: 'Forsíða',
  fields: {
    headline: text({ label: 'Aðalfyrirsögn', required: true, max: 120 }),
    introShort: text({ label: 'Stuttur inngangur', required: true, multiline: true, max: 400 }),
    introLead: text({ label: 'Inngangur með stóru letri', required: true, multiline: true, max: 400 }),
    servicesHeading: text({ label: 'Fyrirsögn þjónustulista', required: true, max: 80 }),
    services: list(text({ label: 'Atriði', max: 80 }), { label: 'Þjónusta', required: true, max: 10 }),
    experienceHeading: text({ label: 'Fyrirsögn um reynslu', required: true, max: 80 }),
    experience: list(
      group({
        label: 'Hópur',
        fields: {
          heading: text({ label: 'Fyrirsögn hóps', required: true, max: 120 }),
          people: list(
            group({
              label: 'Lögmaður í hópi',
              fields: {
                lawyer: reference({ label: 'Lögmaður', required: true, to: ['lawyer'] }),
                note: text({ label: 'Athugasemd, t.d. ártöl', max: 40 }),
              },
            }),
            { label: 'Lögmenn', required: true, max: 14 },
          ),
        },
      }),
      // Optional: TORT can take the section down. The site then shows neither it nor its heading.
      { label: 'Hópar', max: 6 },
    ),
  },
  preview: { title: 'headline' },
  sections: [
    // A single page keeps its title field in the form, and a field no section names comes last.
    { label: 'Inngangur', fields: ['headline', 'introShort', 'introLead'] },
    { label: 'Þjónusta', fields: ['servicesHeading', 'services'] },
    { label: 'Reynsla', fields: ['experienceHeading', 'experience'] },
  ],
  orderBy: 'headline',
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
    phone: text({ label: 'Sími', required: true, max: 40 }),
    email: text({ label: 'Netfang sem birtist á vefnum', required: true, max: 200 }),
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
  branding: { name: 'TORT lögmenn', shortName: 'TORT' },
  types: [lawyerType, staffType, practiceAreaType, homeType, aboutType, practicePageType, contactType, privacyType],
  structure: [
    {
      group: 'Efni',
      items: [
        {
          workspace: 'Starfsfólk',
          items: [
            { type: 'lawyer', label: 'Lögmenn' },
            { type: 'staff', label: 'Aðrir starfsmenn' },
          ],
        },
        { type: 'practice-area', label: 'Starfssvið', intro: { type: 'practice-page', label: 'Inngangur að starfssviðum', publish: 'Birta inngang' } },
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
      // A published lawyer is not checked on the home page: the site's new look shows no people there.
      // An unpublished one must be gone from it all the same, whichever look the site has.
      checks(e, release) {
        const expect = expectOf(release, e);
        return [
          { path: lawyerPath(e), expect },
          { path: '/starfsfolk', expect },
          ...(expect === 'absent' ? [{ path: '/', expect }] : []),
        ];
      },
    },
    staff: {
      // The home page as for a lawyer.
      checks(e, release) {
        const expect = expectOf(release, e);
        return [{ path: '/starfsfolk', expect }, ...(expect === 'absent' ? [{ path: '/', expect }] : [])];
      },
    },
    'practice-area': { checks: shownOn('/', '/starfssvid') },
    home: { checks: shownOn('/') },
    about: { checks: shownOn('/um-tort') },
    'practice-page': { checks: shownOn('/starfssvid') },
    contact: { checks: shownOn(...FIXED_PAGES) },
    privacy: { checks: shownOn('/personuvernd') },
  },
});
