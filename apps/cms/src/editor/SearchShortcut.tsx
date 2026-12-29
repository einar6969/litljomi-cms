'use client';

import { useEffect } from 'react';

/**
 * Whether a key was pressed where it is text: in a field, a text area or a select, or inside text
 * edited in place (the rich text). A key that means something on its own, as `/` and `?` do, is then
 * the character and nothing else.
 */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest('[contenteditable=""], [contenteditable="true"]') !== null || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** `/` jumps to the search box, unless the person is already typing; Esc leaves it again. */
export function SearchShortcut({ inputId }: { inputId: string }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const input = document.getElementById(inputId);
      if (!(input instanceof HTMLInputElement)) return;
      if (event.key === 'Escape' && document.activeElement === input) {
        input.blur();
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      input.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inputId]);
  return null;
}
