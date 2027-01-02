import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { CONTACT_EVENTS } from '@/lib/analytics/range';
import { shownEvents } from '../events';

// Decision 122.8: the card of counted events. A tenant whose module names none keeps exactly what
// every tenant had; one that names its own has those alone, so an event that doesn't apply to its
// site (a telephone click where there is no telephone link) is simply not there.
describe('shownEvents', () => {
  it('is the three contact actions, in their order and the editor\'s words, where the module names none', () => {
    expect(shownEvents(undefined, t.analytics)).toEqual({
      heading: t.analytics.contacts,
      events: CONTACT_EVENTS.map((event) => ({ event, label: t.analytics.contactEvents[event] })),
    });
  });

  it("is the module's events alone, in its order and by its labels, under the editor's heading for named events", () => {
    const named = { events: [{ event: 'mailto-click', label: 'Smellt á netfang' }, { event: 'quote-started', label: 'Tilboðsferli hafið' }] };
    expect(shownEvents(named, t.analytics)).toEqual({ heading: t.analytics.actions, events: named.events });
  });

  it("stands under the module's own heading where it gives one", () => {
    expect(shownEvents({ events: [{ event: 'a', label: 'A' }], heading: 'Aðgerðir gesta' }, t.analytics).heading).toBe('Aðgerðir gesta');
  });
});
