import { canonicalUuid } from '@litljomi/rich-text';
import { isManuallyOrdered, type ContentType } from './define-type.ts';

/** An entry as a site integration sees it: enough to compute its public path and to find it in a release. */
export interface SiteEntry {
  id: string;
  type: string;
  slug: string | null;
  sortAt: string | null;
}

/** The published entries of one release. */
export interface ReleaseView {
  /**
   * Entries of the type, sorted by `sortAt` descending; a manually ordered type's (`orderBy:
   * 'manual'`, §5.1) in the editors' order, as the bundle lists them.
   */
  entries(type: string): SiteEntry[];
}

/** A page of the live site to fetch after delivery: the entry's link must be there (`present`) or gone (`absent`). */
export type LiveCheck = { path: string; expect: 'present' | 'absent' };

/**
 * A page of the live site that lists entries of a manually ordered type, and the exact sequence of
 * entry ids it must show: every one of the type's entries on the page, in order, and no other of the
 * type. Paging and partial lists („the first six“) are the module's to state as that sequence.
 */
export type OrderedPage = { path: string; ids: string[] };

export interface SiteIntegration {
  /**
   * The entry's own public path on the site. Absent for content the site shows on shared
   * pages (a staff list), and for a single page that is itself a page (`ownPage`, below): such an entry needs no slug, an
   * `absent` check is never held to 404, and preview opens its first checked page (§3.2, §7.4, §7.5).
   */
  path?(e: SiteEntry): string;
  /**
   * A single page (`singleton`) that is itself a page of the site: the home page, or a page the site
   * shows nothing else on. That page is the first its `checks` name, which is what „Forskoða“ opens.
   * Only the share card asks (§7.5): without this, an entry with no `path` is said to have no page of
   * its own, which is right of contact details in a footer and wrong of a home page. A type with a
   * `path` says it already.
   */
  ownPage?: true;
  /**
   * An editor may choose the address of an entry of the type until its first publication (decision 122.6), in place of the
   * one made from its title. Only for a type with a `path`, among others of its kind (`defineModule` refuses any
   * other). How the editor behaves, and no part of the schema: it is turned on or off with no new version. Turned
   * off, an address that was chosen stays until its editor gives it up, which the page then still offers, and no other can be chosen.
   */
  chooseAddress?: true;
  /**
   * The live checks for a release, declared per entry; `previous` is the release before it (null
   * for the first). An entry with no check is delivered but never confirmed live (§7.4).
   */
  checks(e: SiteEntry, release: ReleaseView, previous: ReleaseView | null): LiveCheck[];
  /**
   * The pages whose order proves the editors' order of a manually ordered type (decision 107, §7.4),
   * computed from the release as the checks are. Only for such a type (`defineModule` refuses any
   * other). What is proven is the order of the markers in the document; declaring a page says that
   * this is also the order a visitor sees, at every width. A page where the two differ, or that
   * features an entry out of order, isn't declared. Without any, a new order is delivered and never
   * confirmed.
   */
  ordered?(release: ReleaseView): OrderedPage[];
}

/**
 * A tenant's brand mark: a compact symbol or monogram, as SVG markup, that reads on white at 26 px.
 * The editor shows it through an `<img>` (a data URI), where an SVG runs no script and loads nothing.
 */
export interface BrandMark {
  svg: string;
}

/** The largest brand mark accepted, in UTF-8 bytes: a compact mark, optimised, is far smaller. */
export const BRAND_MARK_MAX_BYTES = 8192;

/** What a tenant module declares (spec §3.1). Core reads modules only through the registry. */
export interface ModuleManifest {
  tenant: string;
  locale: 'is';
  /**
   * `mark`: the tenant's brand mark as SVG markup, shown where the editor otherwise shows the
   * tenant's initial (the sidebar, the tenant chooser, the account page); `checkMark` says what it
   * may hold.
   */
  branding: { name: string; mark?: BrandMark };
  types: ContentType[];
  /** Editor navigation (§3.2): items and groups of items, in the order the editor shows them. */
  structure: StructureNode[];
  /** Site integration per content type name. */
  site: Record<string, SiteIntegration>;
  /**
   * The site's figures in the editor („Tölfræði“, decision 100): the site's website in Litljómi's
   * Umami. The analytics page reads this id from here, for the tenant of the request, and never
   * from a request; without it the tenant has no such page. The id is public: the site's pages carry it.
   */
  analytics?: ModuleAnalytics;
  /**
   * The module's own notes on the editor's help page (`/t/<tenant>/help`, SV-02): what is particular
   * to this client's site and editing. `checkHelp` says what a note may hold.
   */
  help?: ModuleHelp;
  /**
   * The types whose content goes stale, each with the whole months it may stand before the editor asks
   * whether it is still right (TM-03, decision 117.14): from the later of its last change and the last
   * „Allt er rétt“. A type not named here is never asked about and has no such button.
   */
  review?: Readonly<Record<string, number>>;
}

/** One event „Tölfræði“ counts (decision 122.8): the custom event's name as the site sends it to Umami, and what the page calls it. */
export interface AnalyticsEvent {
  event: string;
  /** In the content's own words, a whole phrase: „Tilboðsferli hafið“. */
  label: string;
}

/** The most events a module names: the page's card is a short list, and Umami is asked for 100 event rows in all. */
export const ANALYTICS_EVENTS_MAX = 12;
const ANALYTICS_EVENT_NAME = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const ANALYTICS_EVENT_NAME_MAX = 50;
const ANALYTICS_LABEL_MAX = 60;

/**
 * A module's analytics (§3.2): its website's id in Umami, a canonical lowercase UUID.
 *
 * `events` (decision 122.8): the events the page counts for this site, in the order shown, each
 * with its label. The page then shows these and no others, under `eventsHeading` or the editor's
 * own heading for named events. A module that names none has the three contact actions, as before:
 * naming events is how a site without telephone links leaves the telephone's row out.
 */
export interface ModuleAnalytics {
  umamiWebsiteId: string;
  events?: readonly AnalyticsEvent[];
  /** The heading over the named events, a whole phrase; only with `events`. */
  eventsHeading?: string;
}

/**
 * The tasks of the editor's help page (SV-02), in the page's order. A name is the task's anchor
 * (`/t/<tenant>/help#ordering`) and what a module's note names as its `topic`. The CMS app writes
 * the instructions, one for each name here (its type refuses a set without one); `helpTopics` says
 * which of them a tenant's editors are shown.
 */
export const HELP_TOPICS = [
  'writing',
  'preview',
  'publishing',
  'site-status',
  'unpublishing',
  'history',
  'images',
  'text-images',
  'text-more',
  'documents',
  'library',
  'photo-requests',
  'ordering',
  'trash',
  'editors',
  'password',
  'keys',
  'analytics',
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

/**
 * One note of a module's on the help page: whole sentences in Icelandic about this client's site or
 * its editing (which field becomes a page's main picture, how a type shows on the site). With a
 * `topic` it stands beside that task; without one, in the part of the page that is the site's own.
 * Never an agreement's terms, a price or a person's contact details: this repository is public.
 */
export interface HelpNote {
  topic?: HelpTopic;
  /** A short heading over the note. */
  title?: string;
  text: string;
}

/** A module's part of the help page (§3.2). */
export interface ModuleHelp {
  notes: readonly HelpNote[];
}

/** The most notes a module may have: a handful, so the page stays one an editor reads. */
export const HELP_NOTES_MAX = 8;
/** The longest note, in characters: a few sentences. */
export const HELP_NOTE_MAX_LENGTH = 400;
const HELP_TITLE_MAX_LENGTH = 80;

/**
 * How the editor can show a list: a table; image cards, for entries known by their pictures; compact
 * cards, for a few entries known by name (people), with or without a picture.
 */
export const ENTRY_VIEWS = ['table', 'grid', 'cards'] as const;
export type EntryView = (typeof ENTRY_VIEWS)[number];

/** The icons a type can have in the editor, each one of ui/Icon's (whose type refuses a set without one). */
export const ENTRY_ICONS = ['briefcase', 'cake', 'calendar', 'file', 'layers', 'newspaper', 'scale', 'user', 'users'] as const;
export type EntryIcon = (typeof ENTRY_ICONS)[number];

/** One content type in the editor's navigation. A singleton type has exactly one entry (§10.1). */
export interface StructureItem {
  type: string;
  label: string;
  singleton?: boolean;
  /** On a list: the views the editor offers, the first being the default. Without them, the table alone. */
  views?: readonly EntryView[];
  /**
   * On a list shown as cards: `'whole'` shows each picture whole, on white, for pictures that lose
   * their meaning when cut, as logos do. Without it a picture fills its box and is cut by its focal point.
   */
  picture?: 'whole';
  /** On a list: the button that makes an entry, whole („Nýtt verk“), so that the core declines no name. */
  create?: string;
  /** On a list: what the editor says while it holds no entry, whole („Engin verk ennþá.“). Without it, „Engar færslur ennþá.“ */
  empty?: string;
  /** On a list: the type's icon, where the editor offers to make one. */
  icon?: EntryIcon;
  /** On a list: `false` leaves it out of the start page's „Ný færsla“. The list's own button and the search still offer it. */
  createOnHome?: false;
  /** On a list: the single page that introduces it on the site, edited in place above the list. */
  intro?: StructureIntro;
}

/**
 * A single page shown above a list, where it is edited in place. It stays an entry of its own, with
 * its own address, draft, history, preview and publishing; only where the editor meets it changes. Its
 * type has one text field.
 */
export interface StructureIntro {
  type: string;
  label: string;
  /** The publish button, whole: „Birta inngang“. */
  publish: string;
}

/**
 * Single pages the editor works on side by side: one item in the sidebar, and a tab for each page at
 * the top of every one of them. Only the way between them is shared. Each stays an entry of its own,
 * with its own address, draft, history, preview and publishing, so what „Birta“ sends is said by name:
 * `words`.
 */
export interface StructureWorkspace {
  /** The sidebar's word for it („Uppsetning“). */
  workspace: string;
  items: WorkspaceItem[];
}

export interface WorkspaceItem extends StructureItem {
  singleton: true;
  /** What the editor says of this page, whole, so that no name is ever declined by the core. */
  words: {
    /** The publish button: „Birta forsíðu“. */
    publish: string;
    /** Once it is confirmed on the site: „Forsíða hefur verið birt.“ */
    published: string;
    /** The name after „í“, where unpublished changes are said to be: „Forsíðu“. */
    within: string;
    /** What stands before `within` where it isn't „í“: „á síðunni“. */
    before?: string;
  };
}

/**
 * Lists the editor thinks of as one place: one item in the sidebar, and a tab for each list over
 * every one of them. Each stays a list of its own, with its own type, entries and order.
 */
export interface StructureListWorkspace {
  workspace: string;
  items: StructureItem[];
}

/** A labelled group of navigation items. Groups do not nest. */
export interface StructureGroup {
  group: string;
  items: (StructureItem | StructureWorkspace | StructureListWorkspace)[];
}

export type StructureNode = StructureItem | StructureWorkspace | StructureListWorkspace | StructureGroup;

const isGroup = (node: StructureNode): node is StructureGroup => 'group' in node;
type Ungrouped = Exclude<StructureNode, StructureGroup>;
const isAnyWorkspace = (node: Ungrouped): node is StructureWorkspace | StructureListWorkspace => 'workspace' in node;
/** The views of a type's list, the default first. */
export const entryViews = (m: Pick<ModuleManifest, 'structure'>, type: string): readonly EntryView[] => structureItems(m).find((item) => item.type === type)?.views ?? ['table'];
/** A workspace holds single pages or lists, never both (`checkStructure`), so its first item says which. */
const isWorkspace = (node: Ungrouped): node is StructureWorkspace => isAnyWorkspace(node) && node.items[0]?.singleton === true;
const isListWorkspace = (node: Ungrouped): node is StructureListWorkspace => isAnyWorkspace(node) && node.items[0]?.singleton !== true;

const ungrouped = (m: Pick<ModuleManifest, 'structure'>): Ungrouped[] => m.structure.flatMap((node): Ungrouped[] => (isGroup(node) ? node.items : [node]));

/** An item and, after a list, the single page that introduces it. */
export const withIntro = (item: StructureItem): StructureItem[] => (item.intro ? [item, { type: item.intro.type, label: item.intro.label, singleton: true }] : [item]);

/** Every content type in the module's navigation, groups, workspaces and introductions flattened, in navigation order. */
export function structureItems(m: Pick<ModuleManifest, 'structure'>): StructureItem[] {
  return ungrouped(m).flatMap((node) => (isAnyWorkspace(node) ? node.items : [node])).flatMap(withIntro);
}

/** The workspace a single page is a tab of, or undefined when it stands alone. */
export function workspaceOf(m: Pick<ModuleManifest, 'structure'>, type: string): StructureWorkspace | undefined {
  return ungrouped(m).filter(isWorkspace).find((w) => w.items.some((item) => item.type === type));
}

/** The workspace a list is a tab of, or undefined when it stands alone. */
export function listWorkspaceOf(m: Pick<ModuleManifest, 'structure'>, type: string): StructureListWorkspace | undefined {
  return ungrouped(m).filter(isListWorkspace).find((w) => w.items.some((item) => item.type === type));
}

/** The list a single page introduces, or undefined when it introduces none. */
export function introducedBy(m: Pick<ModuleManifest, 'structure'>, type: string): StructureItem | undefined {
  return structureItems(m).find((item) => item.intro?.type === type);
}

/** True when the module's structure declares the type a singleton. */
export function isSingleton(m: Pick<ModuleManifest, 'structure'>, type: string): boolean {
  return structureItems(m).some((item) => item.type === type && item.singleton === true);
}

type FieldLike = { kind?: string; images?: unknown; documents?: unknown; code?: unknown; tables?: unknown; components?: unknown; svg?: unknown; of?: unknown; fields?: Record<string, unknown> };

/** Whether a field, or a field inside it (a list's items, a group's fields), is one `is` accepts. */
function someField(field: unknown, is: (f: FieldLike) => boolean): boolean {
  const f = field as FieldLike | null | undefined;
  if (f === null || typeof f !== 'object') return false;
  if (is(f)) return true;
  if (f.kind === 'list') return someField(f.of, is);
  if (f.kind === 'group') return Object.values(f.fields ?? {}).some((inner) => someField(inner, is));
  return false;
}

/** Whether some field of one of the module's types, at any depth, is one `is` accepts. */
const hasField = (m: Pick<ModuleManifest, 'types'>, is: (f: FieldLike) => boolean): boolean => m.types.some((t) => Object.values(t.fields).some((f) => someField(f, is)));

/** Whether some text of the module takes inline code, tables or the site's components (decision 122.4), each by its option. */
export function textOptions(m: Pick<ModuleManifest, 'types'>): { code: boolean; tables: boolean; components: boolean } {
  const has = (is: (f: FieldLike) => boolean): boolean => hasField(m, (f) => f.kind === 'richText' && is(f));
  return { code: has((f) => f.code === true), tables: has((f) => f.tables === true), components: has((f) => f.components !== undefined) };
}

/** Whether a field, or a field inside it (a list's items, a group's fields), is rich text with `documents` on. */
const hasDocuments = (field: unknown): boolean => someField(field, (f) => f.kind === 'richText' && f.documents === true);

/**
 * True when the module takes PDF documents (LB-32): some field of one of its types is rich text with
 * the `documents` option. The library then says „Myndir og skjöl“ and takes PDFs; otherwise the CMS
 * server refuses a PDF upload. Derived from the types, never declared on its own.
 */
export function supportsDocuments(m: Pick<ModuleManifest, 'types'>): boolean {
  return m.types.some((t) => Object.values(t.fields).some(hasDocuments));
}

/** Whether a field is an image field with the `svg` option on. */
const takesSvg = (f: FieldLike): boolean => f.kind === 'image' && f.svg === true;

/**
 * True when the module takes SVG files (decision 122.7): some image field of one of its types, at any
 * depth, has the `svg` option. Otherwise the CMS server refuses an SVG upload, the worker an SVG, and the
 * import one in its folder. Derived from the types, never declared on its own.
 */
export const supportsSvg = (m: Pick<ModuleManifest, 'types'>): boolean => hasField(m, takesSvg);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The SVG files that stand in an entry's data where none may, each id once: anywhere but as the value of an
 * image field with the `svg` option. The data is walked by the type's fields, and what no field accounts
 * for (a text, a link, a key the type doesn't know) may hold none, so a place this doesn't know refuses.
 */
export function misplacedSvgs(type: Pick<ContentType, 'fields'>, data: unknown, isSvg: (assetId: string) => boolean): string[] {
  const found = new Set<string>();
  const none = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(none);
    else if (isRecord(value)) {
      if (value._kind === 'asset' && typeof value._ref === 'string' && isSvg(value._ref)) found.add(value._ref);
      Object.values(value).forEach(none);
    }
  };
  const inField = (field: unknown, value: unknown): void => {
    const f = field as FieldLike | undefined;
    if (f !== undefined && takesSvg(f) && isRecord(value)) none({ ...value, _ref: null });
    else if (f?.kind === 'group' && isRecord(value)) inFields(f.fields ?? {}, value);
    else if (f?.kind === 'list' && Array.isArray(value)) {
      for (const item of value) {
        if (isRecord(item)) for (const [key, inner] of Object.entries(item)) inField(key === 'value' ? f.of : undefined, inner);
        else none(item);
      }
    } else none(value);
  };
  const inFields = (fields: Record<string, unknown>, value: Record<string, unknown>): void => {
    for (const [key, inner] of Object.entries(value)) inField(Object.hasOwn(fields, key) ? fields[key] : undefined, inner);
  };
  if (isRecord(data)) inFields(type.fields, data);
  else none(data);
  return [...found];
}

/** The lists of the module's navigation whose entries the editors order by hand (§5.1), in navigation order. */
export function manuallyOrderedLists(m: Pick<ModuleManifest, 'types' | 'structure'>): StructureItem[] {
  return structureItems(m).filter((item) => {
    const type = m.types.find((t) => t.name === item.type);
    return item.singleton !== true && type !== undefined && isManuallyOrdered(type);
  });
}

/**
 * Which tasks of the help page a tenant's editors are shown (SV-02), decided from the manifest alone
 * so that nobody reads of what their editor doesn't have: no previewing without a site integration,
 * nothing on pictures where no field holds one, on images in a text, on code, tables and
 * „Innskot“ or on PDF documents where no text takes them, on ordering where no list is ordered by hand, or on the figures where the module
 * names no website. The rest every editor has. In the page's order (`HELP_TOPICS`). A task whose every
 * line waits for one of the tenant's switches (`photo-requests`) is here all the same; the page leaves it
 * out while no line of it is said.
 */
export function helpTopics(m: Pick<ModuleManifest, 'types' | 'structure' | 'site' | 'analytics'>): HelpTopic[] {
  const textImages = hasField(m, (f) => f.kind === 'richText' && f.images === true);
  const shown: Partial<Record<HelpTopic, boolean>> = {
    preview: Object.keys(m.site).length > 0,
    images: textImages || hasField(m, (f) => f.kind === 'image'),
    'text-images': textImages,
    'text-more': Object.values(textOptions(m)).includes(true),
    documents: supportsDocuments(m),
    ordering: manuallyOrderedLists(m).length > 0,
    analytics: m.analytics !== undefined,
  };
  return HELP_TOPICS.filter((topic) => shown[topic] ?? true);
}

const blank = (s: unknown): boolean => typeof s !== 'string' || s.trim() === '';

/** An introduction stands over its list, so it is one text: a page with more to it has its own place. */
const isOneText = (type: ContentType | undefined): boolean => {
  const fields = Object.values(type?.fields ?? {}) as { kind?: string }[];
  return type === undefined || (fields.length === 1 && fields[0]!.kind === 'text');
};

/**
 * Checks the structure against the module's types: every item names a type of the module, no type
 * is listed twice (also across groups), groups have a label, are unique and are not empty.
 */
function checkStructure(m: ModuleManifest): void {
  const types = new Set(m.types.map((t) => t.name));
  const groups = new Set<string>();
  for (const node of m.structure) {
    if (!isGroup(node)) continue;
    if (blank(node.group)) throw new Error('structure: a group has no label');
    if (groups.has(node.group)) throw new Error(`structure: group "${node.group}" is listed twice`);
    groups.add(node.group);
    if (node.items.length === 0) throw new Error(`structure: group "${node.group}" is empty`);
  }
  for (const { workspace, items } of ungrouped(m).filter(isAnyWorkspace)) {
    if (blank(workspace)) throw new Error('structure: a workspace has no label');
    if (items.length < 2) throw new Error(`structure: workspace "${workspace}" needs at least two pages`);
    const single = items[0]!.singleton === true;
    for (const item of items) {
      const { type, singleton } = item;
      if ((singleton === true) !== single) throw new Error(`structure: workspace "${workspace}" holds single pages or lists, not both`);
      if (!single) continue;
      const { words } = item as WorkspaceItem;
      if (blank(words?.publish) || blank(words?.published) || blank(words?.within) || (words.before !== undefined && blank(words.before))) throw new Error(`structure: type "${type}" needs its words in workspace "${workspace}"`);
    }
  }
  const seen = new Set<string>();
  for (const item of structureItems(m)) {
    if (item.intro && item.singleton) throw new Error(`structure: type "${item.type}" is a single page, so it has no list to introduce`);
    if (item.intro && blank(item.intro.publish)) throw new Error(`structure: the introduction "${item.intro.type}" needs its publish words`);
    if (item.intro && !isOneText(m.types.find((t) => t.name === item.intro!.type))) throw new Error(`structure: the introduction "${item.intro.type}" is not a type with one text field`);
    if (!types.has(item.type)) throw new Error(`structure: unknown type "${item.type}"`);
    if (seen.has(item.type)) throw new Error(`structure: type "${item.type}" is listed twice`);
    seen.add(item.type);
    if (blank(item.label)) throw new Error(`structure: type "${item.type}" has no label`);
    if (item.singleton && (item.views ?? item.picture ?? item.create ?? item.icon ?? item.createOnHome ?? item.empty) !== undefined) throw new Error(`structure: type "${item.type}" is a single page, so it has no views, picture, create, icon, createOnHome or empty`);
    if (item.create !== undefined && blank(item.create)) throw new Error(`structure: type "${item.type}" has an empty create`);
    if (item.empty !== undefined && blank(item.empty)) throw new Error(`structure: type "${item.type}" has a blank empty`);
    if (item.icon !== undefined && !ENTRY_ICONS.includes(item.icon)) throw new Error(`structure: type "${item.type}" has an unknown icon "${item.icon}"`);
    if (item.views !== undefined && (item.views.length === 0 || new Set(item.views).size !== item.views.length || item.views.some((view) => !ENTRY_VIEWS.includes(view))))
      throw new Error(`structure: type "${item.type}"'s views must be one or more of ${ENTRY_VIEWS.join(', ')}, each once`);
    if (item.picture !== undefined && (item.picture !== 'whole' || !item.views?.some((view) => view !== 'table') || m.types.find((t) => t.name === item.type)?.preview.media === undefined))
      throw new Error(`structure: type "${item.type}"'s picture may only be "whole", on a list shown as cards whose type has a list picture`);
  }
}

/** Every shortcut of a type leads to an image field of one of the module's singletons. */
function checkShortcuts(m: ModuleManifest): void {
  for (const type of m.types) {
    for (const { type: to, field } of type.shortcuts ?? []) {
      const target = m.types.find((t) => t.name === to);
      const kind = (target?.fields as Record<string, { kind?: string }> | undefined)?.[field]?.kind;
      if (!target || !isSingleton(m, to) || kind !== 'image') throw new Error(`types: type "${type.name}" has a shortcut to "${to}.${field}", which is not an image field of a singleton`);
    }
  }
}

/**
 * Names no content type may have: the editor's own pages and routes beside the type lists under
 * `/t/<tenant>/` (apps/cms/src/app/(editor)/t/[tenant]/). A type's list is `/t/<tenant>/<type>`, so
 * a type named after one of them could never be opened. The CMS app's tests hold this list to the
 * folders there. `tolfraedi` was „Tölfræði“'s first address and is now a redirect to `analytics`
 * (apps/cms/next.config.ts), so it stays reserved too.
 */
export const RESERVED_TYPE_NAMES: readonly string[] = Object.freeze(['assets', 'account', 'trash', 'reference-options', 'analytics', 'tolfraedi', 'search', 'help', 'save-draft', 'here', 'links']);

/**
 * The shape of a type name: lower-case kebab. Type names become delivered interface names
 * (`generateDeliveryTypes`) and editor addresses, so `defineModule` refuses any other, early,
 * instead of leaving `gen-types` to fail later.
 */
export const TYPE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Each type to review is one of the module's, after 1 to 60 whole months. */
function checkReview(m: ModuleManifest): void {
  for (const [name, months] of Object.entries(m.review ?? {})) {
    if (!m.types.some((type) => type.name === name)) throw new Error(`review: "${name}" is not one of the module's types`);
    if (!Number.isInteger(months) || months < 1 || months > 60) throw new Error(`review: "${name}" is reviewed after 1 to 60 whole months`);
  }
}

/** Only a type the editors order has an order to prove: `ordered` on any other is a mistake. */
function checkOrdered(m: ModuleManifest): void {
  for (const [name, integration] of Object.entries(m.site)) {
    if (integration.ordered === undefined) continue;
    const type = m.types.find((t) => t.name === name);
    if (!type || !isManuallyOrdered(type)) throw new Error(`site: type "${name}" declares ordered pages but is not ordered by hand`);
  }
}

/** Whether an entry of the type has a page of its own on the site, by its `path`, or is one (`ownPage`). */
export const hasOwnPage = ({ path, ownPage }: SiteIntegration): boolean => path !== undefined || ownPage === true;

/** `ownPage` is for a single page with no `path`: of an entry among others it would say that they all are one page. */
function checkOwnPage(m: ModuleManifest): void {
  for (const [name, integration] of Object.entries(m.site)) {
    if (integration.ownPage === undefined) continue;
    if (!isSingleton(m, name)) throw new Error(`site: type "${name}" is said to be a page itself but is not a single page`);
    if (integration.path !== undefined) throw new Error(`site: type "${name}" has a path, which says already that it has a page of its own`);
  }
}

/** Whether the module lets an editor choose the address of an entry of the type before its first publication. */
export const choosesAddress = (m: Pick<ModuleManifest, 'site'>, type: string): boolean => Object.hasOwn(m.site, type) && m.site[type]!.chooseAddress === true;

/** `chooseAddress` is for entries that each have a page of their own, whose address is their slug's. */
function checkChooseAddress(m: ModuleManifest): void {
  for (const [name, integration] of Object.entries(m.site)) {
    if (integration.chooseAddress === undefined) continue;
    if (integration.chooseAddress !== true) throw new Error(`site: type "${name}" has a chooseAddress that is not true`);
    if (!m.types.some((type) => type.name === name)) throw new Error(`site: type "${name}" lets an address be chosen but is not one of the module's types`);
    if (isSingleton(m, name)) throw new Error(`site: type "${name}" lets an address be chosen but is a single page`);
    if (integration.path === undefined) throw new Error(`site: type "${name}" lets an address be chosen but has no path`);
  }
}

function checkTypeNames(m: ModuleManifest): void {
  for (const type of m.types) {
    if (!TYPE_NAME.test(type.name)) throw new Error(`types: type name "${type.name}" is not a lower-case kebab name`);
    if (RESERVED_TYPE_NAMES.includes(type.name)) throw new Error(`types: type "${type.name}" is the name of an editor page; choose another name`);
  }
}

/**
 * Checks the brand mark: one SVG element with a `viewBox` (so it scales to its box), at most
 * `BRAND_MARK_MAX_BYTES`, and nothing that runs or embeds: no script, `foreignObject`, embedded
 * image or event attribute. The `<img>` it is shown in would not run or load them anyway; the check
 * keeps a mark to what it is for, and fails the module early when a file is the wrong one.
 */
function checkMark(mark: BrandMark | undefined): void {
  if (mark === undefined) return;
  const svg = typeof mark.svg === 'string' ? mark.svg.trim() : '';
  if (!svg.startsWith('<svg') || !svg.endsWith('</svg>')) throw new Error('branding: mark is not one <svg> element');
  if (new TextEncoder().encode(svg).length > BRAND_MARK_MAX_BYTES) throw new Error(`branding: mark is larger than ${BRAND_MARK_MAX_BYTES} bytes`);
  if (!/^<svg\b[^>]*\sviewBox=/.test(svg)) throw new Error('branding: mark has no viewBox');
  if (/<(?:script|foreignObject|image|iframe|object|embed)\b|\son[a-z]+\s*=/i.test(svg)) {
    throw new Error('branding: mark holds a script, an embedded object or an event attribute');
  }
}

/**
 * Checks the analytics: the website id is a canonical lowercase UUID, so it goes into Umami's
 * address as one path segment and nothing else.
 */
function checkAnalytics(analytics: ModuleAnalytics | undefined): void {
  if (analytics === undefined) return;
  if (!canonicalUuid.safeParse(analytics?.umamiWebsiteId).success) throw new Error('analytics: umamiWebsiteId is not a canonical lowercase UUID');
  const unknown = Object.keys(analytics).filter((key) => !['umamiWebsiteId', 'events', 'eventsHeading'].includes(key));
  if (unknown.length > 0) throw new Error(`analytics: unknown option "${unknown[0]}"`);
  const { events, eventsHeading } = analytics;
  if (eventsHeading !== undefined) {
    if (events === undefined) throw new Error('analytics: eventsHeading stands over named events, and the module names none');
    if (typeof eventsHeading !== 'string' || blank(eventsHeading) || eventsHeading.length > ANALYTICS_LABEL_MAX) throw new Error(`analytics: eventsHeading is empty or longer than ${ANALYTICS_LABEL_MAX} characters`);
  }
  if (events === undefined) return;
  if (!Array.isArray(events) || events.length === 0) throw new Error('analytics: events is empty; leave it out for the three contact actions');
  if (events.length > ANALYTICS_EVENTS_MAX) throw new Error(`analytics: more than ${ANALYTICS_EVENTS_MAX} events`);
  const seen = new Set<string>();
  for (const named of events as readonly AnalyticsEvent[]) {
    const name = typeof named?.event === 'string' ? named.event : '';
    if (name.length > ANALYTICS_EVENT_NAME_MAX || !ANALYTICS_EVENT_NAME.test(name)) throw new Error(`analytics: event "${name}" is not a name of lowercase letters, digits, hyphens and underscores`);
    if (seen.has(name)) throw new Error(`analytics: event "${name}" is named twice`);
    seen.add(name);
    if (typeof named.label !== 'string' || blank(named.label) || named.label.length > ANALYTICS_LABEL_MAX) throw new Error(`analytics: event "${name}" has no label, or one longer than ${ANALYTICS_LABEL_MAX} characters`);
  }
}

/** What a note must not hold, each by what it looks like: this repository is public (CLAUDE.md). */
const PRIVATE_MATTERS: readonly [RegExp, string][] = [
  [/[^\s@]+@[^\s@]+\.[^\s@]+/, 'an email address'],
  [/(?:\d[ -]?){7,}/, 'a telephone or identity number'],
  // The amount first („15.000 kr.“, „15 þús. kr.“, „15 millj. kr.“, „500 krónum“), or the currency first
  // („kr. 15.000“, „ISK 5000“, „€50“). A word that only begins or ends as a currency does is none
  // („3 krækiber“, „3 krónublöð“).
  [/\d[\d.,]*\s?(?:(?:þús(?:und(?:um|ir)?)?|millj(?:ón(?:ir|um|a|ar)?|arð(?:ur|ar|a|i)?|örð(?:um)?)?)\.?\s?)?(?:(?:kr|mkr|krón(?:a|u|ur|um|an|una|unum|urnar|unnar)|ISK|EUR|USD)(?!\p{L})|€|\$)/iu, 'a price'],
  [/(?:(?<!\p{L})(?:kr\.?|krónur|ISK|EUR|USD)|€|\$)\s?\d/iu, 'a price'],
];

/**
 * Checks the module's notes for the help page: one to `HELP_NOTES_MAX` of them, each one paragraph of
 * at most `HELP_NOTE_MAX_LENGTH` characters, under an optional short title, beside a topic the
 * module's editors are shown (`helpTopics`) or under none; no note twice, and no option it doesn't
 * know. A note that holds what looks like an email address, a telephone or identity number or a
 * price is refused: a guard against a slip, since what a note says is for a reader to judge.
 */
function checkHelp(m: ModuleManifest): void {
  if (m.help === undefined) return;
  const help = m.help as unknown;
  const notes = help !== null && typeof help === 'object' ? (help as { notes?: unknown }).notes : undefined;
  if (!Array.isArray(notes) || notes.length === 0) throw new Error('help: notes must be a list of one or more notes');
  const unknown = Object.keys(help as object).find((key) => key !== 'notes');
  if (unknown !== undefined) throw new Error(`help: unknown option "${unknown}"`);
  if (notes.length > HELP_NOTES_MAX) throw new Error(`help: at most ${HELP_NOTES_MAX} notes`);
  const shown = helpTopics(m);
  const seen: string[] = [];
  notes.forEach((value: unknown, i) => {
    const n = i + 1;
    const note = (value !== null && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const { topic, title, text } = note;
    if (blank(text)) throw new Error(`help: note ${n} has no text`);
    const words = (text as string).trim();
    const extra = Object.keys(note).find((key) => !['topic', 'title', 'text'].includes(key));
    if (extra !== undefined) throw new Error(`help: note ${n} has an unknown option "${extra}"`);
    if (/[\r\n]/.test(words)) throw new Error(`help: note ${n} is more than one paragraph`);
    if (words.length > HELP_NOTE_MAX_LENGTH) throw new Error(`help: note ${n} is longer than ${HELP_NOTE_MAX_LENGTH} characters`);
    if (title !== undefined && blank(title)) throw new Error(`help: note ${n} has an empty title`);
    if (typeof title === 'string' && title.trim().length > HELP_TITLE_MAX_LENGTH) throw new Error(`help: note ${n} has a title longer than ${HELP_TITLE_MAX_LENGTH} characters`);
    if (topic !== undefined && !(HELP_TOPICS as readonly unknown[]).includes(topic)) throw new Error(`help: note ${n} names an unknown topic "${String(topic)}"`);
    if (topic !== undefined && !shown.includes(topic as HelpTopic)) throw new Error(`help: note ${n} is about "${String(topic)}", which this module's editors are not shown`);
    for (const [looks, what] of PRIVATE_MATTERS) {
      if (looks.test(`${typeof title === 'string' ? title : ''} ${words}`)) throw new Error(`help: note ${n} holds what looks like ${what}`);
    }
    const before = seen.indexOf(words);
    if (before !== -1) throw new Error(`help: note ${n} repeats note ${before + 1}`);
    seen.push(words);
  });
}

/**
 * Declares a module. Throws when a type has a name that is not lower-case kebab (`TYPE_NAME`), a reserved name (`RESERVED_TYPE_NAMES`) or its
 * structure does not fit its types (see `checkStructure`), its brand mark is not one it accepts (`checkMark`), its
 * analytics name no canonical website id (`checkAnalytics`), a type that isn't ordered by hand
 * declares ordered pages (`checkOrdered`), a type that isn't a single page is said to be one (`checkOwnPage`), an address may be
 * chosen for a type whose entries have none of their own (`checkChooseAddress`), or its notes for the help page are not ones it accepts
 * (`checkHelp`).
 */
export function defineModule(m: ModuleManifest): ModuleManifest {
  checkMark(m.branding.mark);
  checkAnalytics(m.analytics);
  checkTypeNames(m);
  checkStructure(m);
  checkShortcuts(m);
  checkOrdered(m);
  checkOwnPage(m);
  checkChooseAddress(m);
  checkReview(m);
  checkHelp(m);
  return m;
}
