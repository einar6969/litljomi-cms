import type { ImageFrame, ImageSlot, ListView, ListWords } from '@litljomi/cms-schema';
import type { ComponentType } from 'react';
import type { FieldDescriptor, SelectChoice } from './descriptors';
import { BooleanField } from './fields/BooleanField';
import { DateField } from './fields/DateField';
import { DateTimeField } from './fields/DateTimeField';
import { GroupField } from './fields/GroupField';
import { ImageField } from './fields/ImageField';
import { LinkField } from './fields/LinkField';
import { ListField } from './fields/ListField';
import { NumberField } from './fields/NumberField';
import { ReferenceField } from './fields/ReferenceField';
import { RichTextField } from './fields/RichTextField';
import { SelectField } from './fields/SelectField';
import { TextField } from './fields/TextField';
import { VideoField } from './fields/VideoField';

/** What every field component receives. `onChange(undefined)` clears the field. */
export type FieldProps = {
  id: string;
  label: string;
  required: boolean;
  /** Help text the module gives the field (`FieldKind.help`). Shown by the image field so far. */
  help?: string;
  value: unknown;
  onChange: (value: unknown) => void;
  /** A text field's longest length, a number field's largest value, or a list's most items. */
  max?: number;
  multiline?: boolean;
  /** A number field's smallest value, or a list's fewest items on publish. */
  min?: number;
  integer?: boolean;
  options?: SelectChoice[];
  /** A reference field's allowed target types. */
  to?: readonly string[];
  /** A list's item field (M2-15). */
  of?: FieldDescriptor;
  /** A group's nested fields (M2-15). */
  fields?: readonly FieldDescriptor[];
  /** A video field's still image: required on publish, or optional (A11). */
  still?: 'required' | 'optional';
  /** A rich-text field's editor can insert images from the library. */
  images?: boolean;
  /** A rich-text field's text may link to PDFs of the library (LB-32). */
  documents?: boolean;
  /** A rich-text field: the content types a link in its text may lead to (WR-02); none, and it offers no such link. */
  links?: readonly string[];
  /** How a list shows its items; without it, each in a box of its own. */
  view?: ListView;
  /** What the first item of a list of lines is on the site. */
  firstLabel?: string;
  /** What a list of cards says of the entries chosen. */
  words?: ListWords;
  /** The shapes the site cuts an image to, the main one first. */
  frames?: readonly ImageFrame[];
  /** An image's fixed place on the site: the field is shown as a card. */
  slot?: ImageSlot;
};

/**
 * The field components by field kind. A kind with no component is shown by the form as a notice,
 * and its value is saved unchanged.
 */
export const fieldRegistry: Record<string, ComponentType<FieldProps>> = {
  text: TextField,
  date: DateField,
  datetime: DateTimeField,
  number: NumberField,
  boolean: BooleanField,
  select: SelectField,
  link: LinkField,
  image: ImageField,
  richText: RichTextField,
  reference: ReferenceField,
  list: ListField,
  group: GroupField,
  video: VideoField,
};
