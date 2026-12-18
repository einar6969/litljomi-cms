import { t } from '@/i18n/is';
import { fieldHelpId } from './Field';
import { Icon } from './Icon';

type Props = {
  id: string;
  /** This use's alt text. */
  value: string;
  /** It stands as the library has it (the file's default), not typed for this use. */
  fromLibrary: boolean;
  maxLength: number;
  onChange: (value: string) => void;
  name?: string;
  testId?: string;
};

/**
 * The alt text of one use of an image: the picker's details and the image field. Empty, its label's
 * line says „Vantar“ with the warning's icon, and no more: an image may be decoration. The line under
 * it says what the text reaches: this use alone, never the file's default in the library.
 */
export function AltField({ id, value, fromLibrary, maxLength, onChange, name, testId }: Props) {
  const a = t.editor.alt;
  const missing = value.trim() === '';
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
        onChange={(e) => onChange(e.target.value)}
      />
      <span id={fieldHelpId(id)} className="help">
        {fromLibrary && !missing ? a.fromLibrary : a.here}
      </span>
    </div>
  );
}
