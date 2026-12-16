import { withIntro, type StructureNode } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';

/** `types`: every type the item leads to, for a workspace, which is one item in the sidebar. */
export type NavItem = { type: string; label: string; singleton: boolean; types?: string[] };
export type NavSection = { heading: string; items: NavItem[]; grouped: boolean };

type Ungrouped = Exclude<StructureNode, { group: string }>;

const item = (node: { type: string; label: string; singleton?: boolean | undefined }): NavItem => ({
  type: node.type,
  label: node.label,
  singleton: node.singleton === true,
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

/** The sidebar's sections: the same, with each workspace as one item. */
export const sidebarSections = (structure: StructureNode[]): NavSection[] => sectionsOf(structure, entrance);

/** What the structure calls a content type ("Fréttir"), which is the plural the type's label is not. */
export function structureLabel(structure: StructureNode[], type: string): string | undefined {
  for (const section of navSections(structure)) {
    const found = section.items.find((candidate) => candidate.type === type);
    if (found) return found.label;
  }
  return undefined;
}
