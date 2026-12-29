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
   * The entry's own public path on the site. Absent for content with no page of its own (a staff
   * list, a home page's settings), shown only on shared pages: such an entry needs no slug, an
   * `absent` check is never held to 404, and preview opens its first checked page (§3.2, §7.4, §7.5).
   */
  path?(e: SiteEntry): string;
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
}

/** A module's analytics (§3.2): its website's id in Umami, a canonical lowercase UUID. */
export interface ModuleAnalytics {
  umamiWebsiteId: string;
}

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

/** Whether a field, or a field inside it (a list's items, a group's fields), is rich text with `documents` on. */
function hasDocuments(field: unknown): boolean {
  const f = field as { kind?: string; documents?: unknown; of?: unknown; fields?: Record<string, unknown> };
  if (f?.kind === 'richText') return f.documents === true;
  if (f?.kind === 'list') return hasDocuments(f.of);
  if (f?.kind === 'group') return Object.values(f.fields ?? {}).some(hasDocuments);
  return false;
}

/**
 * True when the module takes PDF documents (LB-32): some field of one of its types is rich text with
 * the `documents` option. The library then says „Myndir og skjöl“ and takes PDFs; otherwise the CMS
 * server refuses a PDF upload. Derived from the types, never declared on its own.
 */
export function supportsDocuments(m: Pick<ModuleManifest, 'types'>): boolean {
  return m.types.some((t) => Object.values(t.fields).some(hasDocuments));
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
    if (item.singleton && (item.views ?? item.create ?? item.icon ?? item.createOnHome ?? item.empty) !== undefined) throw new Error(`structure: type "${item.type}" is a single page, so it has no views, create, icon, createOnHome or empty`);
    if (item.create !== undefined && blank(item.create)) throw new Error(`structure: type "${item.type}" has an empty create`);
    if (item.empty !== undefined && blank(item.empty)) throw new Error(`structure: type "${item.type}" has a blank empty`);
    if (item.icon !== undefined && !ENTRY_ICONS.includes(item.icon)) throw new Error(`structure: type "${item.type}" has an unknown icon "${item.icon}"`);
    if (item.views !== undefined && (item.views.length === 0 || new Set(item.views).size !== item.views.length || item.views.some((view) => !ENTRY_VIEWS.includes(view))))
      throw new Error(`structure: type "${item.type}"'s views must be one or more of ${ENTRY_VIEWS.join(', ')}, each once`);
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
export const RESERVED_TYPE_NAMES: readonly string[] = Object.freeze(['assets', 'account', 'trash', 'reference-options', 'analytics', 'tolfraedi', 'search']);

/**
 * The shape of a type name: lower-case kebab. Type names become delivered interface names
 * (`generateDeliveryTypes`) and editor addresses, so `defineModule` refuses any other, early,
 * instead of leaving `gen-types` to fail later.
 */
export const TYPE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Only a type the editors order has an order to prove: `ordered` on any other is a mistake. */
function checkOrdered(m: ModuleManifest): void {
  for (const [name, integration] of Object.entries(m.site)) {
    if (integration.ordered === undefined) continue;
    const type = m.types.find((t) => t.name === name);
    if (!type || !isManuallyOrdered(type)) throw new Error(`site: type "${name}" declares ordered pages but is not ordered by hand`);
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
}

/**
 * Declares a module. Throws when a type has a name that is not lower-case kebab (`TYPE_NAME`), a reserved name (`RESERVED_TYPE_NAMES`) or its
 * structure does not fit its types (see `checkStructure`), its brand mark is not one it accepts (`checkMark`), its
 * analytics name no canonical website id (`checkAnalytics`), or a type that isn't ordered by hand
 * declares ordered pages (`checkOrdered`).
 */
export function defineModule(m: ModuleManifest): ModuleManifest {
  checkMark(m.branding.mark);
  checkAnalytics(m.analytics);
  checkTypeNames(m);
  checkStructure(m);
  checkShortcuts(m);
  checkOrdered(m);
  return m;
}
