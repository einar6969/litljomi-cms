'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { REFUSED_HERE, type FieldNotice } from '@/ui/Field';
import type { FieldDescriptor } from './descriptors';
import { fieldNotices, helpLines, lengthMarks, NO_SIBLINGS, placeholderNotice, type Siblings } from './guide';

/**
 * The values of the fields beside the one being drawn: the entry's for a field of the form, a
 * group's for its nested fields. A list's items have none. Conditional help and the rules across
 * fields read it (`guide.ts`).
 */
export const SiblingValues = createContext<Siblings>(NO_SIBLINGS);

/** A refused publish's lines under a field, as the controls in it need them (EntryForm). */
export type RefusedHere = {
  /** The id of the field's own control. */
  control: string;
  /** The ids of the lines, for `aria-describedby`. */
  lines: string;
  /** The id of the control whose excess a line says now („Textinn er 12 stöfum of langur …“); null when none does. */
  excess: string | null;
  /** The control inside a group that the line is about, marked where it stands; `own`: its own notice says it already. */
  at: { control: string; own?: true } | null;
};

/** The refusal's lines under the field it wraps; null when there are none. */
export const Refused = createContext<RefusedHere | null>(null);

/**
 * What a refused publish says of the control `id`, in lines that stand under its field. The control is
 * described by them (`described`, a notice the frame draws nothing for). Where one says by how much the
 * text is too long (`excess`), the control's own notice of the same steps aside, so it is not read twice
 * in two colours: the refusal counts from the form's value as it is now, and is gone once the text fits.
 */
export function useRefused(id: string): { excess: boolean; described: readonly FieldNotice[] } {
  const here = useContext(Refused);
  const excess = here !== null && here.excess === id;
  const marked = here !== null && here.at?.control === id;
  const lines = here === null ? null : marked && here.at?.own ? '' : excess || marked || here.control === id ? here.lines : null;
  return useMemo(() => ({ excess, described: lines === null ? [] : [{ code: marked ? REFUSED_HERE : 'refused', text: '', elsewhere: lines }] }), [excess, marked, lines]);
}

/** How long the typing has paused before a notice about a half-typed value (a format) is shown. */
const PAUSE_MS = 700;

/** The value as it last stood unchanged for `PAUSE_MS`; at once for the value the form opened with. */
function useSettled(value: unknown): unknown {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return;
    const timer = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [settled, value]);
  return settled;
}

/** The kinds whose notice of „XX“ is about something being typed in the field itself (`placeholderNotice`). */
const TAKES_PLACEHOLDER: ReadonlySet<string> = new Set(['text', 'image', 'video', 'list']);

/**
 * What guides the editor at one field, from its descriptor, its value and the values beside it: the
 * help to place in the field's frame (the module's lines that apply now, then a text's length
 * against its limit or target; undefined when there is none) and its notices. The one place the form
 * computes them: `FieldInput` for every field through the registry, and the title, which is drawn
 * apart. A notice about a half-typed value waits for the typing to pause (one of „XX“ that
 * already stands stays while more is typed), and the one about a text over
 * its limit steps aside where a refusal says it (`useRefused`). `id`: the control's.
 */
export function useFieldGuide(id: string, field: FieldDescriptor, value: unknown, siblings: Siblings): { help: ReactNode; notices: readonly FieldNotice[] } {
  // Only a field that can have such a notice waits for a pause; the others have nothing to time.
  const timed = field.format !== undefined || TAKES_PLACEHOLDER.has(field.kind) ? value : null;
  const settled = useSettled(timed);
  const paused = Object.is(settled, timed);
  const refused = useRefused(id);
  const lines = helpLines(field, siblings);
  const marks = field.kind === 'text' ? lengthMarks(field, value) : { count: null, target: null };
  const all = useMemo(() => fieldNotices(field, value, siblings), [field, value, siblings]);
  const notices = useMemo(() => {
    const stood = (code: string) => code === 'placeholder' && placeholderNotice(field, settled) !== null;
    const shown = all.filter((notice) => (paused || !notice.patient || stood(notice.code)) && !(refused.excess && notice.code === 'tooLong'));
    return [...shown.map(({ code, text, said }) => ({ code, text, ...(said ? { said } : {}) })), ...refused.described];
  }, [all, paused, field, settled, refused]);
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
