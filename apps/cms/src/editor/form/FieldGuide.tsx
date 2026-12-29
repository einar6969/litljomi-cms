'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { FieldNotice } from '@/ui/Field';
import type { FieldDescriptor } from './descriptors';
import { fieldNotices, helpLines, lengthMarks, NO_SIBLINGS, type Siblings } from './guide';

/**
 * The values of the fields beside the one being drawn: the entry's for a field of the form, a
 * group's for its nested fields. A list's items have none. Conditional help and the rules across
 * fields read it (`guide.ts`).
 */
export const SiblingValues = createContext<Siblings>(NO_SIBLINGS);

/**
 * The id of the control whose excess a refused publish says now („Textinn er 12 stöfum of langur …“),
 * in the field it wraps (EntryForm); null when it says none. The control's own notice about the same
 * excess then steps aside, so it is not read twice in two colours. The refusal counts from the form's
 * value as it is now, so it needs no notice beside it while the text is shortened either.
 */
export const RefusedExcess = createContext<string | null>(null);

/** How long the typing has paused before a notice about a half-typed value (a format) is shown. */
const PAUSE_MS = 700;

/** True once `value` has stood unchanged for `PAUSE_MS`; at once for the value the form opened with. */
function usePaused(value: unknown): boolean {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return;
    const timer = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [settled, value]);
  return Object.is(settled, value);
}

/**
 * What guides the editor at one field, from its descriptor, its value and the values beside it: the
 * help to place in the field's frame (the module's lines that apply now, then a text's length
 * against its limit or target; undefined when there is none) and its notices. The one place the form
 * computes them: `FieldInput` for every field through the registry, and the title, which is drawn
 * apart. A notice about a half-typed value waits for the typing to pause, and the one about a text over
 * its limit steps aside where a refusal says it (`RefusedExcess`). `id`: the control's.
 */
export function useFieldGuide(id: string, field: FieldDescriptor, value: unknown, siblings: Siblings): { help: ReactNode; notices: readonly FieldNotice[] } {
  // Only a field that can have such a notice waits for a pause; the others have nothing to time.
  const paused = usePaused(field.format === undefined ? null : value);
  const refused = useContext(RefusedExcess) === id;
  const lines = helpLines(field, siblings);
  const marks = field.kind === 'text' ? lengthMarks(field, value) : { count: null, target: null };
  const all = useMemo(() => fieldNotices(field, value, siblings), [field, value, siblings]);
  const notices = useMemo(() => all.filter((notice) => (paused || !notice.patient) && !(refused && notice.code === 'tooLong')).map(({ code, text, said }) => ({ code, text, ...(said ? { said } : {}) })), [all, paused, refused]);
  const help =
    lines.length === 0 && marks.count === null && marks.target === null ? undefined : (
      <>
        {lines.map((line, index) => (
          <span key={index} className="help-line" data-help="">
            {line}
          </span>
        ))}
        {marks.target ? (
          <span className="help-line help-target" data-target="">
            {marks.target.text}
            <span className="help-bar" aria-hidden="true">
              <span style={{ transform: `scaleX(${marks.target.share})` }} />
            </span>
          </span>
        ) : null}
        {marks.count ? (
          <span className="help-line help-count num" data-count="">
            {marks.count}
          </span>
        ) : null}
      </>
    );
  return { help, notices };
}

/** A kind's own help line with the field's guide after it, or undefined when there is neither. */
export function withHelp(own: ReactNode, guide: ReactNode): ReactNode {
  if (!own) return guide || undefined;
  if (!guide) return own;
  return (
    <>
      <span className="help-line">{own}</span>
      {guide}
    </>
  );
}

/** The siblings a field is drawn among: those given, else the nearest provider's. */
export function useSiblings(given?: Siblings): Siblings {
  const around = useContext(SiblingValues);
  return given ?? around;
}
