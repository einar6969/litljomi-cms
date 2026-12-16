'use client';

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'rows'> & { value: string; onChange: (value: string) => void };

/**
 * One line of text that wraps instead of running out of view: a textarea as tall as its text (CSS
 * `field-sizing: content` from `.one-line`, and here where a browser lacks it). A line break is never
 * typed, and one that is pasted becomes a space.
 */
export function OneLine({ value, onChange, onKeyDown, className = '', ...props }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return;
    const fit = () => {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);
  return (
    <textarea
      {...props}
      ref={box}
      rows={1}
      className={`one-line ${className}`.trim()}
      value={value}
      onKeyDown={(e) => {
        // Enter that ends a composed character belongs to the keyboard's own input method.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault();
        onKeyDown?.(e);
      }}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))}
    />
  );
}
