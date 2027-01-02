import type { AnalyticsEvent } from '@litljomi/cms-schema';
import { CONTACT_EVENTS, type ShownEvents } from '@/lib/analytics/range';

/** The editor's own words for the card of counted events (`t.analytics`). */
type Words = { contacts: string; actions: string; contactEvents: Record<(typeof CONTACT_EVENTS)[number], string> };

/**
 * The card of counted events for a tenant (decision 122.8). A module that names events has exactly
 * those, in its order and by its labels, under its own heading or the editor's heading for named
 * events. A module that names none has the three contact actions in the editor's words, as every
 * tenant had before: nothing is added to them and none is left out.
 */
export function shownEvents(named: { events: readonly AnalyticsEvent[]; heading?: string } | undefined, words: Words): ShownEvents {
  if (named === undefined) return { heading: words.contacts, events: CONTACT_EVENTS.map((event) => ({ event, label: words.contactEvents[event] })) };
  return { heading: named.heading ?? words.actions, events: named.events.map(({ event, label }) => ({ event, label })) };
}
