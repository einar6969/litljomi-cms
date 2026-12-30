'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import type { AutosaveState } from '../autosave';

/** How long „Vistað“ stands out after the editor asked for a save (⌘S, WR-14). */
export const CONFIRM_MS = 2000;

/** A save did not land, and the notice above the form says why. */
const notLanded = (state: AutosaveState): boolean => state === 'error' || state === 'signed_out' || state === 'conflict' || state === 'outdated' || state === 'locked';

/**
 * Whether the entry is saved, in a quiet word beside the publication's state: „Vistar…“ from the first
 * keystroke until the save has landed, „Vistað“ with a check when nothing waits, and „Ekki vistað“ in
 * red when a save did not land. A copy of unsaved changes the tab kept is „Ekki vistað“ in the line's own
 * grey, since nothing failed. It never says saved before it is so.
 *
 * The line's text is exactly the autosave state's, or nothing, and it is `role="status"` except when a
 * save did not land, where the notice above is the alert. What is seen while that text is empty (at
 * rest, an edit not yet sent, the tab's copy waiting for the editor's choice) is generated content from
 * `data-word` with empty alternative text: seen, never announced.
 *
 * `asked` counts the saves the editor asked for with ⌘S (WR-14). Each is answered once: when what was
 * typed is saved, „Vistað“ is the line's text for CONFIRM_MS, written anew so that a screen reader
 * hears it also where the word already stood, and marked `data-asked`, which the stylesheet shows in
 * the text's own colour for that moment (a colour only: nothing moves). A save that did not land
 * answers the ask with nothing: the line and the notice say that instead.
 *
 * `nothing`: a new entry with nothing written in it (WR-12). There is nothing to be saved, so the line is
 * there, for what comes, and says nothing, an ask included.
 */
export function SaveLine({ state, pending, asked = 0, nothing = false }: { state: AutosaveState; pending: boolean; asked?: number; nothing?: boolean }) {
  const bad = notLanded(state);
  const rest = state === 'idle' && !pending;
  const saved = !nothing && (rest || state === 'saved');
  // The ask last answered, and the one whose „Vistað“ was last written (it never goes back, so the
  // word is written anew once per ask and not again when its moment ends).
  const answered = useRef(asked);
  const [said, setSaid] = useState(asked);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (asked === answered.current) return;
    if (nothing) {
      answered.current = asked;
      return;
    }
    // Not saved and nothing on its way: the ask is over, and nothing is confirmed.
    if (bad || state === 'restored') {
      answered.current = asked;
      return;
    }
    // On its way: answered when it lands.
    if (!saved) return;
    answered.current = asked;
    setSaid(asked);
    setLit(true);
  }, [asked, saved, bad, state, nothing]);
  useEffect(() => {
    if (!lit) return;
    const over = setTimeout(() => setLit(false), CONFIRM_MS);
    return () => clearTimeout(over);
    // `said`: a second ask starts the moment again.
  }, [lit, said]);
  // Something typed since: there is no „Vistað“ to stand out.
  const confirming = lit && saved;
  const text = state === 'saving' ? t.editor.saving : state === 'saved' || confirming ? t.editor.saved : bad ? t.editor.notSaved : '';
  const word = saved ? t.editor.saved : state === 'restored' ? t.editor.notSaved : t.editor.saving;
  if (nothing) return <p role="status" className="save" />;
  return (
    <p
      role={bad ? undefined : 'status'}
      className={bad ? 'save save-bad' : 'save'}
      data-rest={rest && !confirming ? '' : undefined}
      data-asked={confirming ? '' : undefined}
      data-word={text === '' ? word : undefined}
    >
      {saved ? <Icon name="check" /> : bad ? <Icon name="alert" /> : null}
      <span key={said}>{text}</span>
    </p>
  );
}

/**
 * The save line's word where the publishing controls show it a second time (the draft line in the
 * column and in the „Birting“ panel): seen only, never announced and never text, so the page keeps one
 * status (SaveLine) and nothing finds its word twice.
 */
export function SaveWord({ state, pending, nothing = false }: { state: AutosaveState; pending: boolean; nothing?: boolean }) {
  const bad = notLanded(state);
  const saved = (state === 'idle' && !pending) || state === 'saved';
  if (nothing) return null;
  const word = saved ? t.editor.saved : bad || state === 'restored' ? t.editor.notSaved : t.editor.saving;
  return (
    <span aria-hidden="true" className={bad ? 'save save-bad' : 'save'} data-word={word}>
      {saved ? <Icon name="check" /> : bad ? <Icon name="alert" /> : null}
    </span>
  );
}
