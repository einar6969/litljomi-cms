import {
  boolean,
  date,
  defineModule,
  defineType,
  group,
  image,
  link,
  list,
  number,
  reference,
  richText,
  select,
  text,
  type LiveCheck,
  type ReleaseView,
  type SiteEntry,
} from '@litljomi/cms-schema';
import { LITLJOMI_MARK } from './mark.ts';

// Litljómi's own tenant module (decision 122, points 10 to 16); the reasons, and the site's key for
// every field, are in README.md. Type names, field keys and kinds are final; a limit or a required
// flag may only be loosened. Einar approved the structure and the copy on 2027-01-02: a change to a
// string goes to him.

/** The service a work was: the words the site prints, so a value is never renamed without a new version. */
export const SERVICES = [
  { value: 'Hönnun & vefþróun', label: 'Hönnun & vefþróun' },
  { value: 'Hönnun & þróun', label: 'Hönnun & þróun' },
  { value: 'Hönnun & full-stack þróun', label: 'Hönnun & full-stack þróun' },
] as const;

/** The site's `TECH` registry, whose keys these are: it holds each one's icon, so a new one is a change in both. */
export const TECHNOLOGIES = [
  { value: 'nextjs', label: 'Next.js' },
  { value: 'react', label: 'React' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'tailwind', label: 'Tailwind CSS' },
  { value: 'motion', label: 'Motion' },
  { value: 'gsap', label: 'GSAP' },
  { value: 'supabase', label: 'Supabase' },
  { value: 'sanity', label: 'Sanity' },
  { value: 'wordpress', label: 'WordPress' },
  { value: 'vite', label: 'Vite' },
] as const;

/** The site's `ArticleCategory`, which is also the value in its addresses (`?flokkur=`). */
export const ARTICLE_CATEGORIES = [
  { value: 'leidarvisar', label: 'Leiðarvísir' },
  { value: 'taekni', label: 'Tækni' },
  { value: 'verkefni', label: 'Verkefni' },
] as const;

/**
 * The charts the site draws, each a name the site looks up in its own code, with its data and its words
 * (README, "The charts"). A new chart is built in the site first, then named here. A name is never reused.
 */
export const CHARTS = [
  { value: 'security-headers', label: 'Vefir sem senda enga öryggishausa' },
  { value: 'performance-scores', label: 'Frammistaða: WordPress og JS-rammar' },
  { value: 'loading-times', label: 'Hleðslutími: WordPress og JS-rammar' },
  { value: 'nextjs-in-iceland', label: 'Hverjir nota Next.js á Íslandi' },
  { value: 'nextjs-abroad', label: 'Hverjir nota Next.js erlendis' },
] as const;

const WORK_WORDS = {
  choose: 'Velja verk',
  replace: 'Skipta um verk',
  remove: 'Fjarlægja verk',
  search: 'Leita að verki',
  none: 'Ekkert verk passar við leitina.',
};
const ARTICLE_WORDS = {
  choose: 'Velja grein',
  replace: 'Skipta um grein',
  remove: 'Fjarlægja grein',
  search: 'Leita að grein',
  none: 'Engin grein passar við leitina.',
};

/** What the site's measuring script finds for one website. A score it could not find is left empty. */
const scores = (help?: string) => {
  const score = (label: string) => number({ label, min: 0, max: 100, integer: true });
  return group({
    label: 'Mældar einkunnir',
    ...(help === undefined ? {} : { help }),
    fields: {
      performance: score('Frammistaða'),
      seo: score('SEO'),
      accessibility: score('Aðgengi'),
      bestPractices: score('Bestu venjur'),
      lcpMs: number({ label: 'LCP (ms)', min: 0, integer: true }),
      measuredOn: date({ label: 'Mælt' }),
    },
  });
};

const workType = defineType({
  name: 'work',
  version: 1,
  label: 'Verk',
  fields: {
    name: text({ label: 'Nafn viðskiptavinar', required: true, max: 60 }),
    nameAccusative: text({
      label: 'Nafn í þolfalli',
      max: 60,
      help: 'Aðeins ef það er ólíkt nafninu. Vefurinn notar það á eftir „fyrir“, til dæmis „Vefsíða fyrir Bókastofuna“.',
      confirmOnCopy: true,
    }),
    about: text({ label: 'Um viðskiptavininn í einni línu', required: true, max: 120 }),
    year: text({ label: 'Ár', required: true, max: 4 }),
    liveUrl: link({ label: 'Hlekkur á vefinn', required: true, confirmOnCopy: true }),
    service: select({ label: 'Þjónusta', required: true, options: SERVICES }),
    mainImage: image({ label: 'Aðalmynd', required: true }),
    images: list(image({ label: 'Mynd' }), { label: 'Myndir', required: true, max: 12 }),
    menuImage: image({ label: 'Mynd í valmynd', help: 'Standandi mynd í hlutföllunum 4:5. Vanti hana notar vefurinn aðalmyndina.' }),
    mark: image({
      label: 'Merki viðskiptavinar',
      svg: true,
      help: 'Alhvítt SVG-merki á gegnsæjum grunni. Það birtist á dökkum fleti á síðunni Vefsíðugerð. Verk án merkis er ekki sýnt þar.',
    }),
    statement: text({ label: 'Verkið í einni setningu', required: true, max: 200, help: 'Birtist sem stór fyrirsögn á síðu verksins.' }),
    points: list(text({ label: 'Atriði', max: 200 }), { label: 'Helstu atriði', required: true, max: 12, empty: 'Engin atriði enn.' }),
    narrative: richText({ label: 'Texti', required: true }),
    outcomes: list(
      group({
        label: 'Spjald',
        fields: {
          value: text({ label: 'Tala', required: true, max: 12 }),
          label: text({ label: 'Heiti', required: true, max: 24, help: 'Eitt eða tvö orð.' }),
          body: text({ label: 'Skýring', max: 160 }),
        },
      }),
      { label: 'Árangur', max: 4, empty: 'Engin spjöld enn.' },
    ),
    // One list of pairs: the site sets each challenge beside its solution, so the two can't fall out of step.
    challenges: list(
      group({
        label: 'Áskorun og lausn',
        fields: {
          challenge: text({ label: 'Áskorun', required: true, multiline: true, max: 200 }),
          solution: text({ label: 'Lausn', required: true, multiline: true, max: 200 }),
        },
      }),
      { label: 'Áskoranir og lausnir', max: 6, empty: 'Engar áskoranir enn.' },
    ),
    technologies: list(select({ label: 'Tækni', options: TECHNOLOGIES }), { label: 'Tækni', required: true, max: TECHNOLOGIES.length }),
    seoDescription: text({ label: 'Lýsing fyrir leitarvélar', required: true, multiline: true, max: 250 }),
    proofCard: boolean({ label: 'Sýna sem dæmi í Vefskoðun' }),
    inAverage: boolean({ label: 'Telja með í meðaltali' }),
    matchWords: list(text({ label: 'Orð', max: 30 }), {
      label: 'Orð í slóðum skyldra vefja',
      max: 12,
      view: 'lines',
      help: 'Ef slóð vefs sem er mældur inniheldur eitt orðanna getur þetta verk verið sýnt sem dæmi. Lágstafir án íslenskra stafa, minnst þrír, til dæmis „logmenn“.',
      empty: 'Engin orð enn.',
    }),
    scores: scores(),
  },
  preview: { title: 'name', media: 'mainImage' },
  sections: [
    { label: 'Grunnupplýsingar', fields: ['nameAccusative', 'about', 'year', 'liveUrl', 'service', 'technologies'] },
    { label: 'Myndir', fields: ['mainImage', 'images', 'menuImage', 'mark'] },
    { label: 'Um verkið', fields: ['statement', 'points', 'narrative'] },
    { label: 'Árangur og áskoranir', fields: ['outcomes', 'challenges'], help: 'Má vera tómt. Vefurinn sýnir aðeins það sem er fyllt út.' },
    { label: 'Leitarvélar', fields: ['seoDescription'] },
    { label: 'Vefskoðun', fields: ['proofCard', 'inAverage', 'matchWords', 'scores'] },
  ],
  // Curated by hand, never by year: on the site two law firms never stand side by side. It also decides
  // between equal scores among Vefskoðun's proof cards (README).
  orderBy: 'manual',
});

const articleType = defineType({
  name: 'article',
  version: 1,
  label: 'Grein',
  fields: {
    title: text({ label: 'Titill', required: true, max: 120 }),
    category: select({ label: 'Flokkur', required: true, options: ARTICLE_CATEGORIES }),
    excerpt: text({ label: 'Inngangur', required: true, multiline: true, max: 300, help: 'Birtist efst í greininni og í yfirliti greina.' }),
    seoDescription: text({ label: 'Lýsing fyrir leitarvélar', required: true, multiline: true, max: 250 }),
    date: date({ label: 'Dagsetning', required: true }),
    updated: date({ label: 'Endurskoðuð', help: 'Aðeins ef greinin var endurskoðuð eftir birtingu.' }),
    cover: image({ label: 'Aðalmynd' }),
    shareImage: image({ label: 'Deilimynd', help: 'Sést þegar greininni er deilt og í valmynd vefsins, ekki í greininni sjálfri. Sé aðalmynd til er hún notuð þegar greininni er deilt. Helst 1200 × 630.' }),
    body: richText({
      label: 'Texti',
      required: true,
      images: true,
      code: true,
      tables: true,
      // Each name is the site's own block type (README).
      components: [
        { name: 'chart', label: 'Skýringarmynd', choices: CHARTS },
        { name: 'vefskodun', label: 'Vefskoðun, reitur til að mæla vef' },
      ],
    }),
  },
  preview: { title: 'title', media: 'shareImage', detail: 'category' },
  sections: [
    { label: 'Grunnupplýsingar', fields: ['category', 'date', 'updated', 'excerpt'] },
    { label: 'Texti', fields: ['body'] },
    { label: 'Myndir', fields: ['cover', 'shareImage'] },
    { label: 'Leitarvélar', fields: ['seoDescription'] },
  ],
  rules: [{ kind: 'notBefore', field: 'updated', other: 'date' }],
  orderBy: 'date',
});

// The single pages. `preview` and `orderBy` name a field only because a type needs them.

const frontType = defineType({
  name: 'front',
  version: 1,
  label: 'Í forgrunni',
  fields: {
    works: list(
      group({
        label: 'Verk á forsíðu',
        fields: {
          work: reference({ label: 'Verk', required: true, to: ['work'], words: WORK_WORDS }),
          line: text({ label: 'Lína á forsíðu', required: true, max: 160 }),
        },
      }),
      { label: 'Verk á forsíðu', required: true, max: 6, empty: 'Engin verk enn.' },
    ),
    // One field, so that two articles can't be in front (122.12).
    featuredArticle: reference({ label: 'Valin grein', to: ['article'], words: ARTICLE_WORDS, help: 'Birtist fremst á síðunni Greinar og í valmynd vefsins. Án hennar er nýjasta greinin þar.' }),
  },
  preview: { title: 'works' },
  orderBy: 'works',
});

/** Questions and answers on one of the site's pages: three types of one shape (122.12). */
const faqType = <N extends string>(name: N, label: string) =>
  defineType({
    name,
    version: 1,
    label,
    fields: {
      groups: list(
        group({
          label: 'Flokkur',
          fields: {
            heading: text({ label: 'Heiti flokks', max: 60, help: 'Má vera tómt ef síðan hefur aðeins einn flokk.' }),
            questions: list(
              group({
                label: 'Spurning',
                fields: {
                  question: text({ label: 'Spurning', required: true, max: 160 }),
                  answer: richText({ label: 'Svar', required: true }),
                },
              }),
              { label: 'Spurningar', required: true, max: 12, empty: 'Engar spurningar enn.' },
            ),
          },
        }),
        { label: 'Spurningar og svör', required: true, max: 8, empty: 'Engir flokkar enn.' },
      ),
    },
    preview: { title: 'groups' },
    orderBy: 'groups',
  });

const detailsType = defineType({
  name: 'details',
  version: 1,
  label: 'Upplýsingar',
  fields: {
    // Where enquiries are sent is a server setting on the site, never in the CMS (README).
    email: text({ label: 'Netfang', required: true, max: 200, format: 'email', help: 'Netfangið sem gestir sjá. Það ræður ekki hvert fyrirspurnir úr formunum á vefnum eru sendar.' }),
    location: text({ label: 'Staðsetning', required: true, max: 80, help: 'Birtist í fæti vefsins.' }),
    profiles: list(link({ label: 'Hlekkur' }), {
      label: 'Síður stofunnar á öðrum vefjum',
      max: 8,
      help: 'Til dæmis fyrirtækjasíða á Google. Leitarvélar lesa hlekkina, en gestir sjá þá ekki.',
      empty: 'Engir hlekkir enn.',
    }),
    scores: scores('Einkunnir vefs Litljóma. Þær teljast með í meðaltalinu í Vefskoðun.'),
  },
  preview: { title: 'email' },
  orderBy: 'email',
});

const slugOf = (e: SiteEntry): string => {
  if (e.slug === null) throw new Error(`${e.type} entry ${e.id} has no slug`);
  return e.slug;
};
const workPath = (e: SiteEntry): string => '/verkefni/' + slugOf(e);
const articlePath = (e: SiteEntry): string => '/greinar/' + slugOf(e);

const expectOf = (release: ReleaseView, e: SiteEntry): LiveCheck['expect'] => (release.entries(e.type).some((x) => x.id === e.id) ? 'present' : 'absent');

/** Checks for a type shown on fixed pages only. The first is the page „Forskoða“ opens. */
const shownOn =
  (...paths: string[]) =>
  (e: SiteEntry, release: ReleaseView): LiveCheck[] =>
    paths.map((path) => ({ path, expect: expectOf(release, e) }));

export default defineModule({
  tenant: 'litljomi',
  locale: 'is',
  branding: { name: 'Litljómi', mark: { svg: LITLJOMI_MARK } },
  // litljomi.is in Litljómi's Umami. Public: the site's pages carry it. The site has no telephone link (122.8).
  analytics: {
    umamiWebsiteId: 'b82f8ef4-2492-4bbc-824d-cd0494201b6b',
    events: [
      { event: 'form-submit', label: 'Fyrirspurn send' },
      { event: 'tilbod-byrjad', label: 'Byrjað að fylla út tilboðsbeiðni' },
      { event: 'tilbod-yfirlit', label: 'Tilboðsbeiðni fyllt út að yfirliti' },
      { event: 'mailto-click', label: 'Smellt á netfang' },
    ],
  },
  types: [
    workType,
    articleType,
    frontType,
    faqType('faq-web-design', 'Spurt og svarað um vefsíðugerð'),
    faqType('faq-cms', 'Spurt og svarað um efnisstjórnun'),
    faqType('faq-email', 'Spurt og svarað um netföng'),
    detailsType,
  ],
  structure: [
    {
      group: 'Efni',
      items: [
        { type: 'work', label: 'Verk', create: 'Nýtt verk', empty: 'Engin verk ennþá.', icon: 'layers', views: ['grid'] },
        { type: 'article', label: 'Greinar', create: 'Ný grein', empty: 'Engar greinar ennþá.', icon: 'newspaper' },
      ],
    },
    {
      group: 'Vefurinn',
      items: [
        { type: 'front', label: 'Í forgrunni', singleton: true },
        {
          // The tabs are named as the site's own menu names the pages.
          workspace: 'Spurt og svarað',
          items: [
            { type: 'faq-web-design', label: 'Vefsíðugerð', singleton: true, words: { publish: 'Birta spurningar um vefsíðugerð', published: 'Spurningar um vefsíðugerð hafa verið birtar.', within: 'Spurningum um vefsíðugerð' } },
            { type: 'faq-cms', label: 'Efnisstjórnun', singleton: true, words: { publish: 'Birta spurningar um efnisstjórnun', published: 'Spurningar um efnisstjórnun hafa verið birtar.', within: 'Spurningum um efnisstjórnun' } },
            { type: 'faq-email', label: 'Netföng', singleton: true, words: { publish: 'Birta spurningar um netföng', published: 'Spurningar um netföng hafa verið birtar.', within: 'Spurningum um netföng' } },
          ],
        },
        { type: 'details', label: 'Upplýsingar', singleton: true },
      ],
    },
  ],
  site: {
    work: {
      path: workPath,
      chooseAddress: true,
      checks(e, release) {
        const expect = expectOf(release, e);
        return [
          { path: workPath(e), expect },
          { path: '/verkefni', expect },
          // Which works the home page shows is in `front`, which a check can't read: only a withdrawn one is known, to be gone.
          ...(expect === 'absent' ? [{ path: '/', expect }] : []),
        ];
      },
      // Decision 107: /verkefni lists every work in the editors' order, one row under another at every
      // width („Listi“ is drawn in the browser, so the page as served holds one list).
      ordered: (release) => [{ path: '/verkefni', ids: release.entries('work').map((e) => e.id) }],
    },
    article: {
      path: articlePath,
      chooseAddress: true,
      // /greinar lists every article on one page.
      checks(e, release) {
        const expect = expectOf(release, e);
        return [
          { path: articlePath(e), expect },
          { path: '/greinar', expect },
        ];
      },
    },
    // The lineup on the home page, the featured article on /greinar.
    front: { checks: shownOn('/', '/greinar') },
    'faq-web-design': { checks: shownOn('/vefsidugerd') },
    'faq-cms': { checks: shownOn('/efnisstjornunarkerfi') },
    'faq-email': { checks: shownOn('/netfong') },
    // The address is in every page's footer, and a marker is never in a layout: proved on the contact page. The scores count on /vefskodun.
    details: { checks: shownOn('/hafa-samband', '/vefskodun') },
  },
  // „Allt er rétt“ after twelve months, and never of an article (122.15).
  review: { work: 12, 'faq-web-design': 12, 'faq-cms': 12, 'faq-email': 12, details: 12 },
  // The help page's notes on this site. A name in „ “ is a label of this module's, as the editor shows
  // it; a page of the site is named without quotes.
  help: {
    notes: [
      { topic: 'ordering', text: 'Röð verka ræður röðinni á síðunni Verkefni og því hvort tveggja jafnhraðra verka kemur fyrr í Vefskoðun. Verkin á forsíðunni og röð þeirra eru valin sérstaklega, í „Í forgrunni“.' },
      { topic: 'text-more', text: 'Vefurinn teiknar skýringarmyndirnar sjálfur, með tölum og texta. Nýja skýringarmynd þarf fyrst að smíða í vefnum áður en hægt er að velja hana í grein.' },
      { title: 'Röð greina', text: 'Greinar raðast eftir „Dagsetning“, sú nýjasta fyrst. Séu fleiri en ein frá sama degi raðast þær í stafrófsröð eftir slóð.' },
      {
        title: 'Einkunnir í Vefskoðun',
        text: 'Vefskoðun ber vef gestsins saman við meðaltal verkanna þar sem „Telja með í meðaltali“ er valið. Einkunnirnar eru mældar utan vefstjórnarinnar og skráðar í „Mældar einkunnir“. Einkunn sem ekki náðist að mæla er höfð tóm.',
      },
      {
        title: 'Það sem er ekki í vefstjórninni',
        text: 'Aðrir textar síðnanna, tilboðsformið, Vefskoðun, listinn yfir viðbótarþjónustu, valmyndin og leitartextar föstu síðnanna eru hluti af vefnum sjálfum og breytast aðeins þar.',
      },
    ],
  },
});
