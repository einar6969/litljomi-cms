// One file in another's place (MD-02), with no I/O: what the dialog lists and what became of each entry.
import type { BadgeTone } from '@/ui/StatusBadge';
import type { SeveralEntry } from '../publish/several';

/** The most entries one call changes; the page sends the next ones after it. */
export const REPLACE_AT_ONCE = 10;

/** A file as the dialog shows it. */
export type ReplaceFileCard = { id: string; kind: string; filename: string; width: number | null; height: number | null; bytes: number; thumbUrl: string | null };

/** What a replacement would do: the two files, and the entries it would change. */
export type ReplacePlan = { from: ReplaceFileCard; to: ReplaceFileCard; uses: ReplaceUse[] };

/** An entry whose draft uses the file, as the dialog lists it before anything is changed. */
export type ReplaceUse = { entryId: string; title: string | null; typeLabel: string | null; href: string; state: { label: string; tone: BadgeTone } };

/** An entry that still has the older file, and why. */
export type ReplaceFailure = { entryId: string; reason: 'outdated' | 'locked' | 'conflict' | 'auth' | 'error' };

/** `done`: the entries that have the new file now, as they can be published. One that no longer used the older file is in neither. */
export type Replaced = { done: SeveralEntry[]; failed: ReplaceFailure[] };
