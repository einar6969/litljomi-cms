'use client';

import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { useOthersHere } from '../../here';
import type { HistoryPage } from '../../history';
import type { Read } from '../../overview';
import { siteTime } from '../../publish/controls';
import { namedAs, presentPeople, type Named, type Note, type Names } from '../../people';
import { useNotes } from './use-notes';

/** What an entry's page reads of people working together: the notes with the form, and the names, which may come later. */
export type TogetherRead = { notes?: Read<Note[]>; names?: Promise<Names> };

/** The names once they have come: null until then, and „not read“ if they never do. The form waits for neither. */
function useNames(names: Promise<Names> | undefined): Names | null {
  const [people, setPeople] = useState<Names | null>(null);
  useEffect(() => {
    let here = true;
    names?.then(
      (read) => here && setPeople(read),
      () => here && setPeople({ ok: false }),
    );
    return () => {
      here = false;
    };
  }, [names]);
  return people;
}

const p = t.people;
/** „Birkir“, „Birkir og Sara“, „Birkir, Sara og Jón“. */
const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : p.and.replace('{a}', () => names.slice(0, -1).join(', ')).replace('{b}', () => names.at(-1)!));

/** „Birkir er með þessa færslu opna“, and '' for nobody. */
export function presentLine(present: readonly Named[]): string {
  if (present.length === 0) return '';
  return present.length === 1 ? p.present.one.replace('{name}', () => present[0]!.name) : p.present.two.replace('{names}', () => listed(present.map(({ name }) => name)));
}

/**
 * „Birkir breytti síðast í gær kl. 16:20“, or null: the reader saved last, nobody knows who did, the names could not be read, or the form holds a
 * later version than the one that was read (the reader's own save, or somebody's taken in a conflict).
 */
export function lastSavedLine({ people, userId, draft, version, now }: { people: Names | null; userId: string; draft: HistoryPage['draft']; version: number; now: Date }): string | null {
  if (people === null || !people.ok || draft === null || draft.saved_by === null || draft.saved_by === userId || draft.version !== version) return null;
  return p.lastSaved.replace('{name}', () => namedAs(people, draft.saved_by!).name).replace('{when}', siteTime(draft.saved_at, now));
}

/** Whoever wrote a note, by the reader's side; '' until the names have come, and where they could not be read. The reader is known without them. */
export const authorOf = (people: Names | null, userId: string, id: string): string => (id === userId ? t.home.you : people === null || !people.ok ? '' : namedAs(people, id).name);

/** People working together, as an entry's form shows it (decision 117): the notes, who else has the entry open, and who saved it last. */
export function useTogether({ tenantSlug, userId, entryId, version, draft, read, onForm }: { tenantSlug: string; userId: string; entryId: string | null; version: number; draft: HistoryPage['draft']; read: TogetherRead; onForm: ReadonlySet<string> }) {
  const people = useNames(read.names);
  const others = useOthersHere({ tenantSlug, userId, entryId, version });
  const notes = useNotes({ tenantSlug, userId, entryId, read: read.notes, onForm });
  return {
    notes: { ...notes, people },
    present: people === null ? [] : presentPeople(people, others),
    lastSaved: lastSavedLine({ people, userId, draft, version, now: new Date() }),
  };
}
