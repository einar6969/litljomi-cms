'use client';

import { createContext, useContext, type ReactNode } from 'react';

const Ends = createContext<{ id: string; end: ReactNode } | null>(null);

/** What stands at the end of the label of the field whose control has this id (a note's mark, in an entry's form). */
export const LabelEnds = Ends.Provider;

/**
 * The place for it: every field's frame puts one beside its label, outside it, so that nothing in it becomes part
 * of the field's name, and `.fld:has(> .lab-end)` (notes.css) sets the two on one line. Nothing for any other field.
 */
export function LabelEnd({ id }: { id: string }): ReactNode {
  const given = useContext(Ends);
  return given !== null && given.id === id ? <span className="lab-end">{given.end}</span> : null;
}
