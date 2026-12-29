'use client';

// The kind's own bound, so the form and the save cannot disagree. A deep import: the package's
// barrel loads node:crypto, which a browser cannot.
import { draftLimit } from '@litljomi/cms-schema/src/fields/text.ts';
import { t } from '@/i18n/is';
import { describedByOf, FieldUnder } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { LostText, useLostPaste } from '@/ui/LostText';
import { OneLine } from '@/ui/OneLine';
import type { FieldDescriptor } from './descriptors';
import { useFieldGuide } from './FieldGuide';
import type { Siblings } from './guide';

/**
 * The title as the page's heading: the title field itself, in the headings' face. The line under it
 * and the pencil after it, which is its label, say that it is edited where it stands; „Án titils“ in
 * grey when it is empty. Under it stands what stands under any field (`FieldUnder`): the module's
 * help, its length near its limit, and its notices. Its limit binds publishing, not typing (WR-03).
 */
export function TitleInput({ field, value, siblings, onChange }: { field: FieldDescriptor; value: unknown; siblings: Siblings; onChange: (value: unknown) => void }) {
  const id = `field-${field.key}`;
  const text = typeof value === 'string' ? value : '';
  const { help, notices } = useFieldGuide(id, field, value, siblings);
  const bound = field.max === undefined ? undefined : draftLimit(field.max);
  const change = (next: string) => onChange(next === '' ? undefined : next);
  const paste = useLostPaste(bound);
  return (
    <>
      <div className="ed-title-row">
        <OneLine
          id={id}
          name={id}
          className="ed-title"
          value={text}
          required={field.required}
          maxLength={bound}
          placeholder={t.entries.untitled}
          autoComplete="off"
          aria-describedby={describedByOf(id, { help, notices })}
          onPaste={paste.taking(change)}
          onChange={change}
        />
        <label htmlFor={id} className="ed-title-pen">
          <span className="sr-only">{field.label}</span>
          <Icon name="pencil" />
        </label>
      </div>
      {/* A column of its own under the heading, as a field's frame is. */}
      <div className="fld ed-title-under">
        <FieldUnder id={id} help={help} notices={notices} after={<LostText text={paste.lost} onDismiss={paste.forget} testId={`${id}-lost`} />} />
      </div>
    </>
  );
}
