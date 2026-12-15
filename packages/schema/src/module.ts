import type { ContentType } from './define-type.ts';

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
   * `shortName`: how the editor's browser titles name the tenant (`Verk | DLD Vefstjórn`); without
   * it they use the tenant's own name. `mark`: the tenant's brand mark as SVG markup, shown where
   * the editor otherwise shows the tenant's initial (the sidebar, the tenant chooser, the account
   * page); `checkMark` says what it may hold.
   */
  branding: { name: string; shortName?: string; mark?: BrandMark };
  types: ContentType[];
  /** Editor navigation (§3.2): items and groups of items, in the order the editor shows them. */
  structure: StructureNode[];
  /** Site integration per content type name. */
  site: Record<string, SiteIntegration>;
}

/** One content type in the editor's navigation. A singleton type has exactly one entry (§10.1). */
export interface StructureItem {
  type: string;
  label: string;
  singleton?: boolean;
}

/** A labelled group of navigation items. Groups do not nest. */
export interface StructureGroup {
  group: string;
  items: StructureItem[];
}

export type StructureNode = StructureItem | StructureGroup;

const isGroup = (node: StructureNode): node is StructureGroup => 'group' in node;

/** Every navigation item of the module, groups flattened, in navigation order. */
export function structureItems(m: Pick<ModuleManifest, 'structure'>): StructureItem[] {
  return m.structure.flatMap((node) => (isGroup(node) ? node.items : [node]));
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
  const seen = new Set<string>();
  for (const item of structureItems(m)) {
    if (!types.has(item.type)) throw new Error(`structure: unknown type "${item.type}"`);
    if (seen.has(item.type)) throw new Error(`structure: type "${item.type}" is listed twice`);
    seen.add(item.type);
    if (blank(item.label)) throw new Error(`structure: type "${item.type}" has no label`);
  }
}

/**
 * Names no content type may have: the editor's own pages and routes beside the type lists under
 * `/t/<tenant>/` (apps/cms/src/app/(editor)/t/[tenant]/). A type's list is `/t/<tenant>/<type>`, so
 * a type named after one of them could never be opened. The CMS app's tests hold this list to the
 * folders there.
 */
export const RESERVED_TYPE_NAMES: readonly string[] = Object.freeze(['assets', 'account', 'trash', 'reference-options']);

/**
 * The shape of a type name: lower-case kebab. Type names become delivered interface names
 * (`generateDeliveryTypes`) and editor addresses, so `defineModule` refuses any other, early,
 * instead of leaving `gen-types` to fail later.
 */
export const TYPE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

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
 * Declares a module. Throws when a type has a name that is not lower-case kebab (`TYPE_NAME`), a reserved name (`RESERVED_TYPE_NAMES`) or its
 * structure does not fit its types (see `checkStructure`), or its brand mark is not one it accepts (`checkMark`).
 */
export function defineModule(m: ModuleManifest): ModuleManifest {
  if (m.branding.shortName !== undefined && blank(m.branding.shortName)) throw new Error('branding: shortName is blank');
  checkMark(m.branding.mark);
  checkTypeNames(m);
  checkStructure(m);
  return m;
}
