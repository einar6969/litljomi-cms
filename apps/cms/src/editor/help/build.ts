import { helpTopics, manuallyOrderedLists, type HelpTopic } from '@litljomi/cms-schema';
import { helpText, type HelpLine, type HelpValues } from '@/i18n/help';
import { is, PASSWORD_MIN_LENGTH } from '@/i18n/is';
import { helpFacts, libraryTitle, NO_MODULE, quotedList, type HelpModule, type HelpSwitches } from './facts';

/** A note of the module's own, as the page shows it. */
export type HelpPageNote = { title?: string; text: string };
/** One task: its anchor, its heading, its lines, and the module's notes that stand beside it. */
export type HelpPageTask = { id: HelpTopic; title: string; lines: string[]; notes: HelpPageNote[] };
/** The whole page for one tenant, every word filled in. */
export type HelpPage = {
  lede: string;
  tasks: HelpPageTask[];
  /** The module's notes that belong to no task: the part of the page that is the site's own. */
  notes: HelpPageNote[];
  contact: { before: string; email: string; after: string };
  included: string[];
};

type Tree = { readonly [key: string]: Tree | string };

/** The text of a key of is.ts, by its dotted path; undefined when it names no text. */
function textAt(path: string): string | undefined {
  let node: Tree | string | undefined = is as Tree;
  for (const key of path.split('.')) {
    if (typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The names a line may hold in braces: a key of is.ts (dotted), or one of the page's own values. */
export const PLACEHOLDER = /\{([A-Za-z][\w.]*)\}/g;

/**
 * A line with its names filled in: `{publish.publish}` from is.ts, `{library}` from the page's values.
 * A name that is neither is a mistake in the text, and throws: the page is never shown with a brace
 * in it, and its test fills every line for every module.
 */
export function fillHelp(template: string, values: HelpValues): string {
  return template.replace(PLACEHOLDER, (_whole, name: string) => {
    const text: unknown = name.includes('.') ? textAt(name) : Object.hasOwn(values, name) ? values[name as keyof HelpValues] : undefined;
    if (typeof text !== 'string') throw new Error(`help: "{${name}}" names no text`);
    return text;
  });
}

/**
 * The help page of one tenant (SV-02): the tasks its editors have (`helpTopics`), each with the lines
 * that are true of it (`helpFacts`) and the module's notes on it; the module's other notes; whom to
 * contact; and what is included. Decided from the manifest and the tenant's switches, with no
 * tenant named: a module's own words come from its `help`.
 */
export function buildHelp(module: HelpModule | undefined, switches: HelpSwitches): HelpPage {
  const m = module ?? NO_MODULE;
  const facts = helpFacts(m, switches);
  const values: HelpValues = {
    library: libraryTitle(m),
    orderedLists: quotedList(manuallyOrderedLists(m).map((item) => item.label)),
    passwordMin: String(PASSWORD_MIN_LENGTH),
    email: is.app.helpEmail,
  };
  const said = (line: HelpLine): boolean => typeof line === 'string' || facts[line.when];
  const notes = (m.help?.notes ?? []).map(({ topic, title, text }) => ({ topic, note: { ...(title ? { title } : {}), text } }));
  return {
    lede: helpText.lede,
    tasks: helpTopics(m)
      .map((id) => ({
        id,
        title: fillHelp(helpText.tasks[id].title, values),
        lines: helpText.tasks[id].lines.filter(said).map((line) => fillHelp(typeof line === 'string' ? line : line.text, values)),
        notes: notes.filter((n) => n.topic === id).map((n) => n.note),
      }))
      // A task that is one of the tenant's switches' alone has no line while that is off.
      .filter((task) => task.lines.length > 0),
    notes: notes.filter((n) => n.topic === undefined).map((n) => n.note),
    contact: { before: fillHelp(helpText.contact.before, values), email: values.email, after: fillHelp(helpText.contact.after, values) },
    included: helpText.included.map((line) => fillHelp(line, values)),
  };
}

/** A task's address on the page: its topic is its anchor. */
export const helpHref = (tenantSlug: string, topic?: HelpTopic): string => `/t/${encodeURIComponent(tenantSlug)}/help${topic ? `#${topic}` : ''}`;
