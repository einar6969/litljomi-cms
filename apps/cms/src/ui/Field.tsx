import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { LabelEnd } from './LabelEnd';

/**
 * A notice under a field: a quiet line that informs and never refuses. It is no part of validation,
 * and blocks neither saving nor publishing. `said` is what a screen reader is told when the notice
 * appears, where `text` holds a figure that changes with every keystroke. `elsewhere`: the ids of lines
 * about the field that stand outside its frame (a refused publish's); the frame draws nothing for them,
 * and the control is described by them too.
 */
export type FieldNotice = { code: string; text: string; said?: string; elsewhere?: string };

/** The code of a notice that says its field, inside a group, is what a refused publish is about: the frame then carries the mark (entry.css). */
export const REFUSED_HERE = 'refusedHere';

type Props = {
  label: string;
  /** The id of the control inside, as the label's `for`. */
  htmlFor: string;
  children: ReactNode;
  /** Help text under the control, with the id `fieldHelpId(htmlFor)`. */
  help?: ReactNode;
  /**
   * Notices under the help, in amber, with the id `fieldNoticeId(htmlFor)`: lines that inform and never
   * refuse (`FieldNotice`). A field that can have them passes the list even while it is empty, so that
   * the region a screen reader hears them from is in the page before the first one is.
   */
  notices?: readonly FieldNotice[];
  /** An error under the control, announced as an alert, with the id `fieldErrorId(htmlFor)`. */
  error?: ReactNode;
  /** Under everything else: what a notice needs more than a line for (text that did not fit, with its copy button). */
  after?: ReactNode;
  /**
   * Shows the required marker after the label. The marker is only visual (`aria-hidden`); the
   * control's own `required` attribute is what assistive technology announces.
   */
  required?: boolean;
  /**
   * A control at the end of the field's own control, such as a password field's "Sýna lykilorð"
   * (ui/PasswordField.tsx). It is drawn over the control's end but sits outside the label, so its
   * name is no part of the field's.
   */
  trailing?: ReactNode;
  /**
   * A link at the end of the label's line, such as the sign-in's „Gleymt lykilorð?“, or a button that
   * looks like one (`button.lnk`, the account page's). It sits outside
   * the label, so it is no part of the field's name; it comes after the control in the tab order.
   */
  labelAside?: ReactNode;
  /**
   * The label is read by a screen reader but not shown, where the field's name is already in view
   * beside it (a settings row's own heading, as the account page's „Nafn“).
   */
  labelHidden?: boolean;
};

/** The id of a field's help text, for the control's `aria-describedby`. */
export const fieldHelpId = (htmlFor: string) => `${htmlFor}-help`;
/** The id of a field's error text, for the control's `aria-describedby`. */
export const fieldErrorId = (htmlFor: string) => `${htmlFor}-error`;
/** The id of a field's notices, for the control's `aria-describedby`. */
export const fieldNoticeId = (htmlFor: string) => `${htmlFor}-notice`;

/**
 * A form field: the label above the control, then help, notices and error text (`FieldUnder`, the
 * one frame every field kind of the entry form ends in). The control sits inside the label, so the
 * label's text is its accessible name. Help, notices and error sit outside the label, so they never
 * become part of that name (Task 31 spec-quality r1); a control that has them refers to them with
 * `aria-describedby`.
 */
export function Field({ label, htmlFor, children, help, notices, error, after, required = false, trailing, labelAside, labelHidden = false }: Props) {
  const labelled = (
    <label htmlFor={htmlFor} className="fld">
      <LabelText label={label} required={required} hidden={labelHidden} />
      {children}
    </label>
  );
  return (
    <div className={labelAside ? 'fld fld-aside' : 'fld'}>
      {trailing ? (
        <div className="fld-trail">
          {labelled}
          {trailing}
        </div>
      ) : (
        labelled
      )}
      <LabelEnd id={htmlFor} />
      {labelAside ? <span className="fld-aside-l">{labelAside}</span> : null}
      <FieldUnder id={htmlFor} help={help} notices={notices} error={error} after={after} />
    </div>
  );
}

/**
 * A group of controls with one label, such as radio buttons: a fieldset whose legend is the label,
 * with the same required marker, help and error text as `Field`. `id` is the group's own id; the
 * help and error ids derive from it, for the fieldset's `aria-describedby`.
 */
export function FieldGroup({ id, label, children, help, notices, error, required = false, describedBy }: Omit<Props, 'htmlFor' | 'labelAside'> & { id: string; describedBy?: string }) {
  return (
    <div className="fld">
      <fieldset id={id} aria-describedby={describedBy} className="fld">
        <legend className="mb-1.5">
          <LabelText label={label} required={required} />
        </legend>
        <LabelEnd id={id} />
        {children}
      </fieldset>
      <FieldUnder id={id} help={help} notices={notices} error={error} />
    </div>
  );
}

const isDrawn = (notice: FieldNotice): boolean => notice.elsewhere === undefined;

/** The `aria-describedby` value for a control with the given help, notices and error, or undefined for none. */
export function describedByOf(id: string, { help, error, notices = [] }: { help?: unknown; error?: unknown; notices?: readonly FieldNotice[] }): string | undefined {
  const ids = [help ? fieldHelpId(id) : null, notices.some(isDrawn) ? fieldNoticeId(id) : null, error ? fieldErrorId(id) : null, ...notices.map((notice) => notice.elsewhere ?? null)].filter((x) => x !== null && x !== '');
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function LabelText({ label, required, hidden = false }: { label: string; required: boolean; hidden?: boolean }) {
  return (
    <span className={hidden ? 'lab sr-only' : 'lab'}>
      {label}
      {required ? <RequiredMarker /> : null}
    </span>
  );
}

/**
 * The required marker after a label, for a field whose label is not a `Field` or `FieldGroup`
 * (the rich-text box). Only visual: the control states it with `required` or `aria-required`.
 */
export function RequiredMarker() {
  return (
    <span aria-hidden="true" data-required-marker="" className="req">
      *
    </span>
  );
}

/**
 * What stands under a control, the same for every field: help in quiet text, then the notices, then
 * an error. `Field` and `FieldGroup` end in it, and a field kind with a frame of its own (a list, an
 * image, a reference, a text with a toolbar, the title) places it itself, so help and notices look
 * and are announced alike wherever they are.
 */
export function FieldUnder({ id, help, notices, error, after }: { id: string; help?: ReactNode; notices?: readonly FieldNotice[]; error?: ReactNode; after?: ReactNode }) {
  return (
    <>
      {help ? (
        <span id={fieldHelpId(id)} className="help">
          {help}
        </span>
      ) : null}
      {notices ? <FieldNotices id={id} notices={notices} /> : null}
      {error ? (
        <span id={fieldErrorId(id)} role="alert" className="err">
          {error}
        </span>
      ) : null}
      {after}
    </>
  );
}

/**
 * A field's notices: each a line in the warning's colour with its icon, never an error's red and
 * never an alert. The lines are what the control is described by; the region beside them is what a
 * screen reader hears when one appears, politely, without the focus moving. It is always in the page,
 * also while there is nothing to say.
 */
export function FieldNotices({ id, notices: all }: { id: string; notices: readonly FieldNotice[] }) {
  const notices = all.filter(isDrawn);
  return (
    <>
      {all.some((notice) => notice.code === REFUSED_HERE) ? <span hidden data-refused-here="" /> : null}
      {notices.length > 0 ? (
        <span id={fieldNoticeId(id)} className="fnotes">
          {notices.map((notice) => (
            <span key={notice.code} className="fnote" data-notice={notice.code}>
              <Icon name="warning" />
              <span>{notice.text}</span>
            </span>
          ))}
        </span>
      ) : null}
      {/* Not role="status": the form's save status is the page's one status region. */}
      <span className="sr-only" aria-live="polite" data-notice-live="">
        {notices.map((notice) => notice.said ?? notice.text).join(' ')}
      </span>
    </>
  );
}
