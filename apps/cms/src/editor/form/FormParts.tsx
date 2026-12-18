'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import type { FieldDescriptor, FormSection } from './descriptors';
import { ListHeading } from './lists/ListFrame';

const sectionId = (index: number) => `sec-${index}`;

/** Kinds that stand two and two in a section with columns; everything else takes the whole width. */
const SHORT = new Set(['text', 'date', 'datetime', 'number', 'select', 'boolean']);
export const isWide = (field: FieldDescriptor): boolean => !SHORT.has(field.kind) || field.multiline === true;

/**
 * One part of the form: a white surface, with its heading and its line of help if it has them.
 * `lists`: the part is one list named as the part is, so the list's own heading, with its count, is
 * the part's, and the name isn't said twice.
 */
export function FormPart({ part, index, columns, lists, children }: { part: FormSection; index: number; columns?: 2 | 3; lists: boolean; children: ReactNode }) {
  if (part.label === null) return <div className={columns ? `ed-sec ed-cols ed-cols-${columns}` : 'ed-sec'}>{children}</div>;
  const id = sectionId(index);
  const own = lists && !part.help;
  return (
    <section id={id} className={part.help ? 'ed-sec ed-sec-aside' : 'ed-sec'} aria-label={own ? part.label : undefined} aria-labelledby={own ? undefined : `${id}-h`}>
      {own ? null : (
        <div className="ed-sec-h">
          <h2 id={`${id}-h`}>{part.label}</h2>
          {part.help ? <p className="help">{part.help}</p> : null}
        </div>
      )}
      <div className={part.columns ? 'ed-sec-b ed-sec-2' : 'ed-sec-b'}>
        <ListHeading.Provider value={own ? 'h2' : 'h3'}>{children}</ListHeading.Provider>
      </div>
    </section>
  );
}

/** How many sections a form has before it needs a way around them. */
const ENOUGH = 3;

/**
 * The form's sections by name, beside it: a way around a long entry. The one in view is marked. A
 * link moves the page and the focus to its section, and leaves the browser's Back as it was.
 */
export function SectionNav({ sections }: { sections: readonly FormSection[] }) {
  const named = sections.flatMap((part, index) => (part.label === null ? [] : [{ label: part.label, id: sectionId(index) }]));
  const ids = named.map((s) => s.id).join();
  const [here, setHere] = useState(named[0]?.id);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = new Set<string>();
    const all = ids.split(',');
    // What crosses the window's upper third is what is being read.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.isIntersecting ? seen.add(entry.target.id) : seen.delete(entry.target.id);
        const first = all.find((id) => seen.has(id));
        if (first) setHere(first);
      },
      { rootMargin: '-24px 0px -66% 0px' },
    );
    for (const id of all) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [ids]);
  if (named.length < ENOUGH) return null;
  return (
    <nav className="ed-toc" aria-labelledby="ed-toc-h">
      <p id="ed-toc-h">{t.editor.sections}</p>
      <ul>
        {named.map(({ id, label }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={here === id ? 'true' : undefined}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                const section = document.getElementById(id);
                if (!section) return;
                e.preventDefault();
                section.scrollIntoView();
                section.tabIndex = -1;
                section.focus({ preventScroll: true });
              }}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
