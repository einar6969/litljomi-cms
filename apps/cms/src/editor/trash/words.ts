// The trash's words with numbers (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7), with no I/O.
// Days are counted in Reykjavík's calendar through `@/lib/icelandic-date`, never with the browser's
// locale data. The page writes them on the server; the client components get the text.
import { t } from '@/i18n/is';
import { reykjavikParts } from '@/lib/icelandic-date';

const DAY_MS = 86_400_000;
const isSingular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;
const pick = (n: number, one: string, many: string) => (isSingular(n) ? one : many).replace('{n}', String(n));

/** The Reykjavík calendar day of a moment as a day number, or null for one it cannot read. */
function dayNumber(date: Date): number | null {
  const parts = reykjavikParts(date);
  return parts === null ? null : Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS;
}

/** "Eytt í dag", "Eytt í gær", "Eytt fyrir 3 dögum": calendar days in Reykjavík; '' for a bad time. */
export function deletedLine(trashedAt: string, now: Date): string {
  const then = dayNumber(new Date(trashedAt));
  const today = dayNumber(now);
  if (then === null || today === null) return '';
  const days = today - then;
  if (days <= 0) return t.trash.page.deletedToday;
  if (days === 1) return t.trash.page.deletedYesterday;
  return pick(days, t.trash.page.deletedDaysOne, t.trash.page.deletedDaysMany);
}

/**
 * "Eyðist sjálfkrafa eftir 12 daga": whole days until `purge_after`, rounded up. Once it has passed
 * (an item the sweep has not deleted yet, or cannot: it is in use), "innan skamms".
 */
export function purgeLine(purgeAfter: string, now: Date): string {
  const at = new Date(purgeAfter).getTime();
  if (Number.isNaN(at)) return '';
  const left = at - now.getTime();
  if (left <= 0) return t.trash.page.purgeSoon;
  return pick(Math.ceil(left / DAY_MS), t.trash.page.purgeInOne, t.trash.page.purgeInMany);
}

/** "3 skrár valdar". */
export const selectedLine = (n: number): string => pick(n, t.trash.library.selectedOne, t.trash.library.selectedMany);

/** "3 skrár fóru í ruslakörfuna." */
export const trashedLine = (n: number): string => pick(n, t.trash.library.trashedOne, t.trash.library.trashedMany);
