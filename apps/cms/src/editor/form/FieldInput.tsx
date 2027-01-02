'use client';

import { t } from '@/i18n/is';
import { Notice } from '@/ui/Notice';
import { CopiedNote } from './Copied';
import type { FieldDescriptor } from './descriptors';
import { useFieldGuide, useSiblings } from './FieldGuide';
import { fieldRegistry } from './field-registry';
import type { Siblings } from './guide';

type Props = {
  field: FieldDescriptor;
  /** The control's id; nested inputs derive their own ids from it. */
  id: string;
  /** The label shown, when it is not the field's own (a list item's "Event 2"). */
  label?: string;
  value: unknown;
  onChange: (value: unknown) => void;
  /** The values of the fields beside this one, where the caller holds them (the form: the entry's); else the nearest group's. */
  siblings?: Siblings;
};

/**
 * One field through the registry: the form's top-level fields, a list's items and a group's nested
 * fields all render here (M2-15). A kind with no component is shown as a notice, and its value is
 * left as it is. What guides the editor at the field is computed here, once, for every kind
 * (`useFieldGuide`): each component places `help` and `notices` in its frame. In a copied entry the line that
 * asks whether the value still applies stands under it (`CopiedNote`).
 */
export function FieldInput({ field, id, label = field.label, value, onChange, siblings }: Props) {
  const guide = useFieldGuide(id, field, value, useSiblings(siblings));
  const Component = fieldRegistry[field.kind];
  if (!Component) {
    return (
      <div className="fld">
        <span className="lab">{label}</span>
        <Notice role="note">{t.editor.unsupportedField}</Notice>
      </div>
    );
  }
  return (
    <>
      <Component
        id={id}
        label={label}
        required={field.required}
        help={guide.help}
        notices={guide.notices}
        max={field.max}
        multiline={field.multiline}
        min={field.min}
        integer={field.integer}
        options={field.options}
        to={field.to}
        of={field.of}
        fields={field.fields}
        still={field.still}
        images={field.images}
        documents={field.documents}
        code={field.code}
        tables={field.tables}
        components={field.components}
        links={field.links}
        view={field.view}
        firstLabel={field.firstLabel}
        words={field.words}
        empty={field.empty}
        minWidth={field.minWidth}
        svg={field.svg}
        minHeight={field.minHeight}
        frames={field.frames}
        slot={field.slot}
        value={value}
        onChange={onChange}
      />
      <CopiedNote id={id} />
    </>
  );
}
