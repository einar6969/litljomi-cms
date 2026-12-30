'use client';

import { t } from '@/i18n/is';
import { fieldHelpId } from './Field';
import { Icon } from './Icon';
import { LostText, useLostPaste } from './LostText';

type Props = {
  id: string;
  /** Which image the text is for, where one control is shown for more than one. */
  about?: string;
  /** This use's alt text. */
  value: string;
  /** It stands as the library has it (the file's default), not typed for this use. */
  fromLibrary: boolean;
  /** The use is marked as decoration: an empty text is then its answer, not a missing one. */
  decorative?: boolean;
  maxLength: number;
  onChange: (value: string) => void;
  name?: string;
  testId?: string;
};

/**
 * The alt text of one use of an image: the picker's details and the image field. Empty, its label's
 * line says „Vantar“ with the warning's icon, and no more; marked as decoration (`decorative`), it says so
 * instead. The line under
 * it says what the text reaches: this use alone, never the file's default in the library. Its limit
 * is hard, since the text may become the file's own, in a column with that limit: a paste that does
 * not fit is cut with what was left out shown under it (WR-03).
 */
export function AltField({ id, about, value, fromLibrary, decorative = false, maxLength, onChange, name, testId }: Props) {
  const a = t.editor.alt;
  const paste = useLostPaste(maxLength, true, about);
  const empty = value.trim() === '';
  const missing = empty && !decorative;
  return (
    <div className="fld">
      <div className="alt-line">
        <label htmlFor={id} className="lab">
          {a.label}
        </label>
        {missing ? (
          <span id={`${id}-missing`} className="alt-none">
            <Icon name="warning" />
            {a.missing}
          </span>
        ) : empty ? (
          <span className="help">{a.decorative}</span>
        ) : null}
      </div>
      <input
        id={id}
        name={name}
        type="text"
        maxLength={maxLength}
        placeholder={a.placeholder}
        value={value}
        aria-describedby={missing ? `${id}-missing ${fieldHelpId(id)}` : fieldHelpId(id)}
        data-testid={testId}
        onPaste={paste.taking(onChange)}
        onChange={(e) => onChange(e.target.value)}
      />
      <span id={fieldHelpId(id)} className="help">
        {empty && decorative ? a.decorativeHelp : fromLibrary && !empty ? a.fromLibrary : a.here}
      </span>
      <LostText text={paste.lost} onDismiss={paste.forget} testId={testId ? `${testId}-lost` : `${id}-lost`} />
    </div>
  );
}
