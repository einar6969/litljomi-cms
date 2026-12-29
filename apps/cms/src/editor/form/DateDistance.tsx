'use client';

import { siteDay } from '@/lib/icelandic-date';
import { useHydrated } from '@/ui/useHydrated';
import { dateDistance, type Day } from './date-distance';

/**
 * Beside a date: its weekday and how far away it is („föstudagur, eftir 6 daga“; WR-08), or null for
 * no day. Quiet text in the field's help, which its input is described by; never a notice, and never
 * announced by itself. It depends on the day it is read, so the server writes none and the browser
 * adds it once it has hydrated: the two never disagree. It is counted again whenever the form draws.
 */
export function useDateDistance(day: Day | null) {
  const hydrated = useHydrated();
  const today = hydrated ? siteDay(new Date()) : null;
  if (day === null || today === null) return null;
  return (
    <span className="help-far" data-far="">
      {dateDistance(day, today)}
    </span>
  );
}
