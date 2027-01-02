import { choosesAddress, entryViews, manuallyOrderedLists, structureItems, supportsDocuments, textOptions, workspaceOf, type ModuleManifest } from '@litljomi/cms-schema';
import { is } from '@/i18n/is';
import type { HelpWhen } from '@/i18n/help';

/** What the help page reads of a module; a tenant without one has the tasks every editor has. */
export type HelpModule = Pick<ModuleManifest, 'types' | 'structure' | 'site' | 'analytics' | 'help'>;
export const NO_MODULE: HelpModule = { types: [], structure: [], site: {} };

/** What the page reads beside the manifest: whether the tenant's automatic releases are on (the switch `shared_releases`), whether a time can be set for an entry to leave the site (`scheduled_withdrawal`) or to be published at (`scheduled_publishing`), whether links are checked (`link_check`), whether an entry's preview can be shared (`shared_preview`, and a site that previews), and whether photos can be asked for (`photo_request`). */
export type HelpSwitches = { autoReleases: boolean; schedules?: boolean; publishLater?: boolean; linkCheck?: boolean; sharesPreview?: boolean; asksForPhotos?: boolean };

/**
 * The facts about a tenant that decide which lines of a task are said (`HelpWhen`, i18n/help.ts),
 * from its manifest and its switches. Which tasks are shown at all is `helpTopics`, in the schema
 * package, where a module's notes are held to them.
 */
export function helpFacts(m: HelpModule, { autoReleases, schedules = false, publishLater = false, linkCheck = false, sharesPreview = false, asksForPhotos = false }: HelpSwitches): Record<HelpWhen, boolean> {
  const items = structureItems(m);
  const views = manuallyOrderedLists(m).map((item) => entryViews(m, item.type));
  const table = views.some((v) => v.includes('table'));
  const cards = views.some((v) => v.includes('grid') || v.includes('cards'));
  const inText = textOptions(m);
  return {
    lists: items.some((item) => item.singleton !== true),
    workspace: items.some((item) => workspaceOf(m, item.type) !== undefined),
    singletons: items.some((item) => item.singleton === true),
    orderedTable: table,
    orderedBoth: table && cards,
    orderedCards: cards && !table,
    autoReleases,
    nextPublish: !autoReleases,
    schedules,
    publishLater,
    linkCheck,
    sharesPreview,
    asksForPhotos,
    choosesAddress: items.some((item) => choosesAddress(m, item.type)),
    // „Tölfræði“'s card of counted events (decision 122.8): the module's own, or the three contact actions.
    contactActions: m.analytics?.events === undefined,
    namedActions: m.analytics?.events !== undefined,
    // What a text of the module takes besides the ordinary (decision 122.4).
    textCode: inText.code,
    textTables: inText.tables,
    textComponents: inText.components,
  };
}

/** Names in „ “, joined as a sentence lists them: „A“, „B“ og „C“. */
export function quotedList(names: readonly string[]): string {
  const quoted = names.map((name) => `„${name}“`);
  if (quoted.length <= 1) return quoted.join('');
  return `${quoted.slice(0, -1).join(', ')} ${is.editor.workspace.and} ${quoted.at(-1)}`;
}

/** The library's name for the module: „Myndir og skjöl“ where it takes PDF documents. */
export const libraryTitle = (m: Pick<ModuleManifest, 'types'>): string => (supportsDocuments(m) ? is.library.titleDocuments : is.library.title);
