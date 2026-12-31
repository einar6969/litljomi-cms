// The photo request's words and small judgements (MD-10; docs/design-system.md, "The media library and the picker"), with
// no I/O. The sender's page says what is asked in the same words.
import type { AddressesResult, RequestFailure } from '@/app/(editor)/t/[tenant]/photo-actions';
import { t } from '@/i18n/is';
import { formatDayHeading } from '@/lib/icelandic-date';
import { LAST_DAY_MAX, type Shape } from '@/lib/photo-request';

const p = t.photoRequests;

export type Asked = { shape: Shape | null; min_width: number | null; min_height: number | null };

/** The shape and the smallest size, a line each: „Á breiddina“, „Minnst 1600 × 1200 px“. None where neither is asked for. */
export function asksFor({ shape, min_width: width, min_height: height }: Asked): string[] {
  const size = width !== null && height !== null ? p.atLeast : width !== null ? p.atLeastWidth : height !== null ? p.atLeastHeight : null;
  return [shape === null ? null : p.shapes[shape], size && size.replace('{width}', String(width)).replace('{height}', String(height))].filter((line): line is NonNullable<typeof line> => line !== null);
}

/** „14. janúar“, of a `YYYY-MM-DD`. */
export const dayName = (day: string, now: Date): string => formatDayHeading(`${day}T00:00:00Z`, now);

/** The day so many days from today, on the site's calendar, as a date field and the database write it. */
export const dayFromNow = (days: number, now: Date): string => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** A picture whose sides differ by less than this part of the longer is square to look at. */
const NEARLY = 0.03;
const shapeOf = (width: number, height: number): Shape => (Math.abs(width - height) <= NEARLY * Math.max(width, height) ? 'square' : width > height ? 'landscape' : 'portrait');

/** What a photo is not that was asked for, by its size as the browser drew it. It informs; the editor decides. */
export function differsFrom(asked: Asked, { width, height }: { width: number; height: number }): string[] {
  return [
    (asked.min_width !== null && width < asked.min_width) || (asked.min_height !== null && height < asked.min_height) ? p.smaller : null,
    asked.shape !== null && shapeOf(width, height) !== asked.shape ? p.otherShape : null,
  ].filter((line): line is NonNullable<typeof line> => line !== null);
}

/** What stands in the way of a request, or of a photo in the tray. */
export type FailureCode = RequestFailure['code'] | Extract<AddressesResult, { ok: false }>['code'];

/** Why something was not done, in words. */
export function failureWords(code: FailureCode, now: Date): string {
  if (code === 'last_day') return p.errors.last_day.replace('{day}', dayName(dayFromNow(LAST_DAY_MAX, now), now));
  // `gone` is said where the photo was, by its name (PhotoTray).
  return code === 'invalid' || code === 'gone' ? p.errors.error : p.errors[code];
}
