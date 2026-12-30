// The alt-text session's rounds (MD-01; decision 116.2 and 116.5), with no I/O: what an image waiting for its
// alt text is, and the words that count them.
import { t } from '@/i18n/is';
import type { BadgeTone } from '@/ui/StatusBadge';
import { isSingular } from '../overview';

/** The images one round goes through: few enough to finish. */
export const ROUND_SIZE = 10;

/** The most images a session keeps as skipped: far more than anyone skips, and a bound for the server's read. */
export const MAX_SKIPPED = 500;

/** One use: the entry, and where in its draft the image stands. */
export type UseKey = { entryId: string; path: string };

export const useId = ({ entryId, path }: UseKey): string => `${entryId}${path}`;

/** One image to answer, in the place it is used. */
export type AltItem = UseKey & {
  assetId: string;
  title: string | null;
  typeLabel: string | null;
  /** The field the image stands in, „Aðalmynd“ or „Myndir 3“. */
  place: string | null;
  href: string;
  state: { label: string; tone: BadgeTone };
  /** A signed URL of its thumbnail, or null. */
  thumbUrl: string | null;
  /** The file's own alt text, which the answer starts from. */
  defaultAlt: string | null;
};

export type AltRound = {
  items: AltItem[];
  /** Every image that waits, the ones skipped included. */
  waiting: number;
};

const counted = (n: number, words: { one: string; many: string }): string => (isSingular(n) ? words.one : words.many).replace('{n}', String(n));

/** „23 myndir bíða alt-texta.“ */
export const waitingLine = (n: number): string => counted(n, t.library.alts.waiting);
/** „Alt-texta vantar á 23 stöðum í færslum.“ */
export const placesLine = (n: number): string => counted(n, t.library.alts.places);
/** „13 bíða enn.“ */
export const stillWaitingLine = (n: number): string => (n === 0 ? t.library.alts.noneWait : counted(n, t.library.alts.stillWaiting));
/** „10 myndir yfirfarnar“. */
export const reviewedHeading = (n: number): string => counted(n, t.library.alts.reviewed);
/** „4 alt-textar“, and where some were marked as decoration, „4 myndir“. */
export const answeredCount = (texts: number, decorative: number): string => counted(texts + decorative, decorative === 0 ? t.library.alts.texts : t.library.alts.images);

/** An answer as it is stored: one line, its spaces single. */
export const altLine = (typed: string): string => typed.replace(/\s+/g, ' ').trim();
