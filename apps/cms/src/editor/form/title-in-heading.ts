// Where an entry's page puts the title: as the page's heading, above the form's parts, or in the form
// where the type's sections have it. The page and the order in which places are named both read it.
import type { FieldDescriptor } from './descriptors';

/** The title is the page's heading, edited in place, when it is one line of text; a single page keeps its name as its heading, and its title field stays in the form. */
export function titleInHeading(fields: readonly FieldDescriptor[], titleKey: string, singleton: boolean): boolean {
  const field = fields.find((f) => f.key === titleKey);
  return !singleton && field?.kind === 'text' && !field.multiline;
}
