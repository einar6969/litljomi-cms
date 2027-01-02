import { boolean, date, datetime, defineModule, defineType, group, image, link, list, number, reference, richText, select, text, video, type SiteEntry } from '@litljomi/cms-schema';

const eventType = defineType({
  name: 'event',
  version: 1,
  label: 'Event',
  fields: {
    title: text({ label: 'Title', required: true }),
    startDate: date({ label: 'Start date', required: true }),
    // WR-04: help that applies only when it applies.
    endDate: date({ label: 'End date', helpWhen: [{ field: 'category', equals: 'workshop', help: 'A workshop often runs over several days: add the day it ends.' }] }),
    location: text({ label: 'Location', help: 'Shown under the dates on the event’s own page.' }),
    description: richText({ label: 'Description', images: true }),
    // WR-10: a copied event's registration is another event's until somebody says otherwise.
    registration: link({ label: 'Registration', confirmOnCopy: true }),
    // One optional field of each scalar kind (M2-03); optional, so existing events stay valid.
    // A number, but the room is the same from one event to the next.
    capacity: number({ label: 'Capacity', min: 0, integer: true, confirmOnCopy: false }),
    freeEntry: boolean({ label: 'Free entry' }),
    category: select({
      label: 'Category',
      options: [
        { value: 'concert', label: 'Concert' },
        { value: 'workshop', label: 'Workshop' },
        { value: 'talk', label: 'Talk' },
      ],
    }),
    // Decision 122.4: the three options of a rich text, in a field of their own, with two made-up
    // components that the demo site draws (`apps/demo-site/src/app/events/inserts.tsx`).
    details: richText({
      label: 'More about the event',
      code: true,
      tables: true,
      components: [
        { name: 'countdown', label: 'Countdown to the event' },
        {
          name: 'attendance-chart',
          label: 'Attendance, chart',
          choices: [
            { value: 'bars', label: 'Bars' },
            { value: 'line', label: 'Line' },
          ],
        },
      ],
    }),
    doorsOpen: datetime({ label: 'Doors open' }),
    related: reference({ label: 'Related event', to: ['event'] }),
    // A group holding a list of references (M2-06), a list of videos (A11) and a list of images
    // (media library L6); optional, so existing events stay valid.
    program: group({
      label: 'Program',
      fields: {
        // WR-03: a length to aim for, so that it can be seen. Client modules have none.
        intro: text({ label: 'Introduction', multiline: true, target: { words: 25 } }),
        highlights: list(reference({ label: 'Event', to: ['event'] }), { label: 'Highlights', max: 10 }),
        videos: list(video({ label: 'Video' }), { label: 'Videos', max: 3 }),
        // MD-13: a smallest size, so that the notice can be seen. The demo site draws no gallery, so the
        // figure stands for no layout.
        gallery: list(image({ label: 'Photo', minWidth: 1600 }), { label: 'Gallery', max: 12 }),
      },
    }),
  },
  preview: { title: 'title', detail: 'location' },
  orderBy: 'startDate',
  // WR-06: a rule across fields. It is said under the end date, and refuses nothing.
  rules: [{ kind: 'notBefore', field: 'endDate', other: 'startDate' }],
  // The editor's headings; Program, a group with its own heading, follows them.
  sections: [
    { label: 'Basics', fields: ['startDate', 'endDate', 'doorsOpen', 'location', 'category'] },
    { label: 'Description', fields: ['description', 'details'] },
    { label: 'Details', fields: ['registration', 'capacity', 'freeEntry', 'related'] },
  ],
});

/**
 * A test type for schema evolution (M2-05; spec §5.3). Version 1 had one text field, `heading`;
 * version 2 renamed it to `title` and added `body`, so it ships the transform 1 → 2. It has no
 * site pages and is not in the editor's structure.
 */
const noticeType = defineType({
  name: 'notice',
  version: 2,
  label: 'Notice',
  fields: {
    title: text({ label: 'Title', required: true }),
    body: text({ label: 'Body', multiline: true }),
    // Added in M2-13, an additive change (no transform, §5.3): `orderBy` fills the `sort_at`
    // timestamp column, so it names a date field, not the title.
    date: date({ label: 'Date' }),
  },
  preview: { title: 'title' },
  orderBy: 'date',
  transforms: {
    1: (data) => {
      const { heading, ...rest } = data as Record<string, unknown>;
      return { ...rest, title: heading };
    },
  },
});

/**
 * A singleton test type (M2-09; spec §3.2, §10.1): the demo site's one "site info" entry. The
 * editor opens it directly, creating it on first open. It has no site pages.
 */
const siteInfoType = defineType({
  name: 'site-info',
  version: 1,
  label: 'Site info',
  fields: {
    title: text({ label: 'Site name', required: true }),
    tagline: text({ label: 'Tagline' }),
  },
  preview: { title: 'title' },
  orderBy: 'title',
});

/**
 * A singleton with no page of its own (A7; spec §3.2, §7.4): the events page's introduction and
 * featured events, shown on the shared `/events` page only, as a portfolio's home-page settings
 * are. Its title field is a list, never text, so it never gets a slug, and it needs none.
 */
const eventsPageType = defineType({
  name: 'events-page',
  version: 1,
  label: 'Events page',
  fields: {
    intro: text({ label: 'Introduction', multiline: true, required: true }),
    featured: list(reference({ label: 'Event', to: ['event'] }), { label: 'Featured events', max: 3 }),
  },
  preview: { title: 'featured' },
  orderBy: 'intro',
});

/**
 * The notice band (decision 113; TM-10): one prepared notice for the day everything changes, across the
 * top of every page while it is published, and gone by itself on the time set in „Taka af vef“. The
 * pattern a client's site takes: a singleton of its own, so that there is one band or none. The layout
 * draws it, and `/events` alone holds its marker, because an entry marker is never in a layout
 * (docs/architecture.md §7.3): one page proves it for them all, as they come from the same release.
 */
const noticeBandType = defineType({
  name: 'notice-band',
  version: 1,
  label: 'Notice band',
  fields: {
    text: text({ label: 'Text', required: true, max: 200, help: 'Shown at the top of every page while the band is published.' }),
    link: link({ label: 'Link', help: 'Where to read more. The band ends with „Nánar“ when there is one.' }),
  },
  preview: { title: 'text' },
  orderBy: 'text',
});

/**
 * A manually ordered test type (A12; spec §5.1): editors put the partners in order in the entry
 * list, and the bundle lists them in that order. It has no page of its own: the site's `/partners`
 * lists them all in that order, which is what proves the order there (decision 107).
 */
const partnerType = defineType({
  name: 'partner',
  version: 1,
  label: 'Partner',
  fields: {
    title: text({ label: 'Name', required: true }),
    website: link({ label: 'Website' }),
    // Decision 122.7: the one field here that takes SVG files too. The demo site draws no logo.
    logo: image({ label: 'Logo', svg: true }),
  },
  preview: { title: 'title' },
  orderBy: 'manual',
});

const eventPath = (e: SiteEntry): string => {
  if (e.slug === null) throw new Error(`event entry ${e.id} has no slug`);
  return '/events/' + e.slug;
};

export default defineModule({
  tenant: 'demo',
  locale: 'is',
  branding: { name: 'Demo' },
  types: [eventType, noticeType, siteInfoType, eventsPageType, noticeBandType, partnerType],
  // The review intervals Einar approved for demo alone (decision 117.14): people after 6 months, contact details after 12.
  review: { partner: 6, 'site-info': 12 },
  structure: [
    {
      group: 'Content',
      items: [
        { type: 'event', label: 'Events', create: 'New event', icon: 'calendar', views: ['table', 'grid'] },
        { type: 'partner', label: 'Partners', create: 'New partner', icon: 'users', views: ['table', 'grid'] },
      ],
    },
    {
      group: 'Website',
      items: [
        { type: 'site-info', label: 'Site info', singleton: true },
        { type: 'events-page', label: 'Events page', singleton: true },
        { type: 'notice-band', label: 'Notice band', singleton: true },
      ],
    },
  ],
  site: {
    event: {
      path: eventPath,
      // Decision 122.6: an event's address can be chosen until it is first published, so that it can be tried.
      chooseAddress: true,
      checks(e, release) {
        const expect = release.entries('event').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [
          { path: eventPath(e), expect },
          { path: '/events', expect },
        ];
      },
    },
    // No `path`: the entry is checked where it is shown, on the shared events page (A7).
    'events-page': {
      checks(e, release) {
        const expect = release.entries('events-page').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [{ path: '/events', expect }];
      },
    },
    // On every page, and proved on the one that holds its marker (see the type).
    'notice-band': {
      checks(e, release) {
        const expect = release.entries('notice-band').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [{ path: '/events', expect }];
      },
    },
    // No `path`: every partner is on the one page, in the editors' order. With this entry a published
    // or withdrawn partner is live-checked by its delivery like any other entry, so its status on
    // `demo` is real („Birt á vef“, or not confirmed), and the demo site must have `/partners`.
    partner: {
      checks(e, release) {
        const expect = release.entries('partner').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [{ path: '/partners', expect }];
      },
      ordered: (release) => [{ path: '/partners', ids: release.entries('partner').map((e) => e.id) }],
    },
  },
  // The help page's notes of a module's own (SV-02), one in the part that is the site's and one
  // beside a task, so that both places can be seen on the playground.
  help: {
    notes: [
      { title: 'Prufuvefur', text: 'Þetta er prufuvefur Litljóma. Efni hér má breyta, birta og eyða að vild.' },
      { topic: 'ordering', text: 'Röðin í „Partners“ er röðin á síðunni /partners á prufuvefnum.' },
    ],
  },
});
