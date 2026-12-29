'use client';

type Props = { id: string; name: string; defaultValue: string; options: readonly { value: string; label: string }[] };

/**
 * A menu that applies its choice at once by sending its form (the library's sort, a list's), so the toolbar
 * needs no „Sía“ button. Without JavaScript the choice goes with the next search, Enter in the field.
 */
export function SubmitOnChange({ id, name, defaultValue, options }: Props) {
  return (
    <select id={id} name={name} defaultValue={defaultValue} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
