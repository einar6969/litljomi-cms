import { useEffect, useRef, useSyncExternalStore } from 'react';
import { t } from '@/i18n/is';
import type { IconName } from '@/ui/Icon';

// What an open entry can be asked to do from ⌘K (ui/SearchPalette). The entry's bar (EditorBar) says
// what each does and whether it can be done now; the search only finds it and starts it. **Nothing here
// publishes, withdraws or deletes:** those three open the panel or the question the bar's own button
// opens, and the editor's press there does the rest.
//
// To add an action: a line in ACTIONS, its other words in `t.search.words`, and a line where the bar
// registers (`useEntryActions`).

/** Every action there is, in the order the search lists them: known also where no entry is open, so the search can say where it is done. */
const ACTIONS = {
  publish: { label: t.publish.publish, icon: 'globe' },
  preview: { label: t.preview.open, icon: 'eye' },
  openSite: { label: t.publish.controls.open, icon: 'arrowUpRight' },
  copyLink: { label: t.entries.copyLink, icon: 'copy' },
  // After the address: „afrita“ finds both, and a quick Enter should rather copy an address than make an entry.
  copyEntry: { label: t.entries.copy, icon: 'layers' },
  history: { label: t.editor.history.title, icon: 'clock' },
  unpublish: { label: t.publish.unpublishMenu, icon: 'eyeOff' },
  trash: { label: t.trash.entry.menu, icon: 'trash' },
} as const satisfies Record<keyof typeof t.search.words, { label: string; icon: IconName }>;

export type EntryActionId = keyof typeof ACTIONS;
/** What the open entry says of one: whether it can be done now, and what starts it. */
export type EntryAction = { available: boolean; run: () => void };
export type EntryActions = Record<EntryActionId, EntryAction>;

// One entry's bar at a time: the page has one (an introduction's frame registers nothing).
let current: { owner: object; actions: EntryActions } | null = null;
const listeners = new Set<() => void>();
function set(next: typeof current) {
  current = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Registers the open entry's actions while the caller is mounted; null (a form with no entry yet) registers none. */
export function useEntryActions(actions: EntryActions | null): void {
  const owner = useRef({}).current;
  const clear = () => {
    if (current?.owner === owner) set(null);
  };
  // After every render, so that what is run is what the bar would do now.
  useEffect(() => {
    if (actions) set({ owner, actions });
    else clear();
  });
  useEffect(() => clear, []);
}

/** The open entry's actions as the search reads them, or null when none is open. */
export const useOpenEntry = (): EntryActions | null => useSyncExternalStore(subscribe, () => current?.actions ?? null, () => null);

/** Starts an action of the entry that is open now, if it can still be done. */
export function runEntryAction(id: EntryActionId): void {
  const action = current?.actions[id];
  if (action?.available) action.run();
}

export type FoundAction = { id: EntryActionId; label: string; icon: IconName };

const lower = (text: string) => text.toLocaleLowerCase('is');
const MIN = 2;
/** What is typed on the way to another word („ey“, „sag“) is no question about an action. */
const MIN_NOTE = 4;

/**
 * The open entry's actions that `query` names, by the words on their buttons or their other words, from the
 * start of any word in them; and a sentence where it names one that can't be done here: no entry is open,
 * or the open one doesn't have it now.
 */
export function findActions(query: string, open: EntryActions | null): { found: FoundAction[]; note: string | null } {
  const q = lower(query.trim());
  if (q.length < MIN) return { found: [], note: null };
  const named = (Object.keys(ACTIONS) as EntryActionId[]).filter((id) => [ACTIONS[id].label, ...t.search.words[id].split(', ')].some((words) => ` ${lower(words)}`.includes(` ${q}`)));
  const found = named.filter((id) => open?.[id].available).map((id) => ({ id, ...ACTIONS[id] }));
  const first = named[0];
  if (!first || found.length > 0 || q.length < MIN_NOTE) return { found, note: null };
  return { found, note: (open ? t.search.notNow : t.search.openFirst).replace('{action}', ACTIONS[first].label.replace(/…$/, '')) };
}
