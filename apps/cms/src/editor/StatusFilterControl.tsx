'use client';

import { useRef } from 'react';
import { useSegGlider } from '@/ui/seg-glider';

type Props = {
  legend: string;
  options: { value: string; label: string }[];
  current: string;
};

/**
 * The list's status filter as a segmented control (the Motion Lab's, Einar, 2026-11-16): one
 * click on a status applies it, by submitting the list's own GET form, so the filter is the
 * server's as before (entry-list-filter.ts). The arrow keys only move the choice, so a keyboard
 * can look along it without a page load per key; "Sía" (or Enter) applies it then, and without
 * JavaScript it is an ordinary radio group in the form.
 */
export function StatusFilterControl({ legend, options, current }: Props) {
  const seg = useRef<HTMLFieldSetElement>(null);
  const pressed = useRef(false);
  useSegGlider(seg);
  return (
    <fieldset
      ref={seg}
      className="seg seg-filter"
      // A choice made with the pointer (anywhere on its label) is applied; one made with the keys is not.
      onPointerDown={() => {
        pressed.current = true;
      }}
      onKeyDown={() => {
        pressed.current = false;
      }}
      onChange={(event) => {
        const input = event.target;
        if (pressed.current && input instanceof HTMLInputElement) input.form?.requestSubmit();
        pressed.current = false;
      }}
    >
      <legend className="sr-only">{legend}</legend>
      <span className="glider" aria-hidden="true" />
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name="status" value={option.value} defaultChecked={option.value === current} />
          <span className="seg-text" data-text={option.label}>
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
