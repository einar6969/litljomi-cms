import { introducedBy, isSingleton, withIntro, type EntryIcon, type StructureItem, type StructureNode } from '@litljomi/cms-schema';
import type { IconName } from '@/ui/Icon';
import { t } from '@/i18n/is';
import { entryName } from '@/lib/page-title';
import { entryHref, type EntryAddress } from './entry-url';

/** `types`: every type the item leads to, for a workspace, which is one item in the sidebar. */
export type NavItem = { type: string; label: string; singleton: boolean; types?: string[]; create?: string; icon?: EntryIcon; createOnHome?: false };
export type NavSection = { heading: string; items: NavItem[]; grouped: boolean };

type Ungrouped = Exclude<StructureNode, { group: string }>;

const item = ({ type, label, singleton, create, icon, createOnHome }: StructureItem): NavItem => ({
  type,
  label,
  singleton: singleton === true,
  ...(create ? { create } : {}),
  ...(icon ? { icon } : {}),
  ...(createOnHome === false ? { createOnHome } : {}),
});

const itemsIn = (node: Ungrouped) => ('workspace' in node ? node.items : [node]);

/** A workspace's pages or lists, and a list's introduction, each as an item of its own. */
const pages = (node: Ungrouped): NavItem[] => itemsIn(node).flatMap(withIntro).map(item);

/** A workspace as one item, which opens its first page; a list and its introduction as the list. */
const entrance = (node: Ungrouped): NavItem[] => {
  const all = pages(node);
  const first = all[0]!;
  return [{ ...first, label: 'workspace' in node ? node.workspace : node.label, ...(all.length > 1 ? { types: all.map((i) => i.type) } : {}) }];
};

/**
 * Groups the module's structure into sections in declared order: each group is one section under
 * its own label, and each run of items outside a group is one section under "Efnisflokkar".
 */
function sectionsOf(structure: StructureNode[], itemsOf: (node: Ungrouped) => NavItem[]): NavSection[] {
  const out: NavSection[] = [];
  for (const node of structure) {
    const last = out.at(-1);
    if ('group' in node) out.push({ heading: node.group, items: node.items.flatMap(itemsOf), grouped: true });
    else if (last && !last.grouped) last.items.push(...itemsOf(node));
    else out.push({ heading: t.tenant.contentTypes, items: itemsOf(node), grouped: false });
  }
  return out;
}

/** The module's sections with every content type in them: the tenant home's, and where a type is looked up. */
export const navSections = (structure: StructureNode[]): NavSection[] => sectionsOf(structure, pages);

/** Where making an entry has an icon of its own; any other type shows its own (`newEntryTypes`). */
const NEW_ICONS: Partial<Record<EntryIcon, IconName>> = { layers: 'folderPlus', newspaper: 'notebookPencil', user: 'userPlus' };

/** A type an editor can make an entry of: what the button says, and the icon for making one. */
export type NewEntryType = { type: string; label: string; create: string; icon: IconName };

const lists = (structure: StructureNode[]): NavItem[] => navSections(structure).flatMap((section) => section.items).filter((i) => !i.singleton);

const newEntry = ({ type, label, create = label, icon = 'file' }: NavItem): NewEntryType => ({ type, label, create, icon: NEW_ICONS[icon] ?? icon });

/** The list types, in declared order, with the module's words for a new entry, or the list's own name. */
export const newEntryTypes = (structure: StructureNode[]): NewEntryType[] => lists(structure).map(newEntry);

/** The same for the start page's „Ný færsla“, without the lists the module keeps out of it (`createOnHome`). */
export const homeEntryTypes = (structure: StructureNode[]): NewEntryType[] =>
  lists(structure)
    .filter((i) => i.createOnHome !== false)
    .map(newEntry);

/** The sidebar's sections: the same, with each workspace as one item. */
export const sidebarSections = (structure: StructureNode[]): NavSection[] => sectionsOf(structure, entrance);

/**
 * Where the start page sends the editor to edit an entry: its own address, or for the single page that
 * introduces a list, that list, where it is edited in place. Its own address goes on working. Without
 * an entry (a single page not yet opened), the type's address.
 */
export function editingHref(structure: StructureNode[], tenantSlug: string, type: string, entry: EntryAddress | null): string {
  const list = introducedBy({ structure }, type);
  if (entry && !list) return entryHref(tenantSlug, type, entry);
  return `/t/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(list?.type ?? type)}`;
}

/** The module's words for making an entry of a type („Ný frétt“), or „Ný færsla“. */
export const createLabel = ({ structure }: { structure: StructureNode[] }, type: string): string => lists(structure).find((i) => i.type === type)?.create ?? t.entries.new;

/** What the structure calls a content type ("Fréttir"), which is the plural the type's label is not. */
export function structureLabel(structure: StructureNode[], type: string): string | undefined {
  for (const section of navSections(structure)) {
    const found = section.items.find((candidate) => candidate.type === type);
    if (found) return found.label;
  }
  return undefined;
}

/**
 * The name of a page there is one of: its label in the menu. Its title is only the first text in it, an
 * address or a whole introduction, and says nothing of which page it is. Undefined for a type with a list.
 */
export const singleName = (structure: StructureNode[], type: string): string | undefined => (isSingleton({ structure }, type) ? structureLabel(structure, type) : undefined);

/** An entry's name where entries of all types are listed together: a single page's own, else its title, or „Án titils“. */
export const listedName = (structure: StructureNode[], { type, title }: { type: string; title: string | null }): string => singleName(structure, type) ?? entryName(title);
