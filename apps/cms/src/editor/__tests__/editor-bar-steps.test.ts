// Phase C: the bar shows the steps only on the way to the site; never „Birt á vef“ before it is.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { stepsOf } from '../form/EditorBar';

const p = t.publish;

describe('stepsOf', () => {
  it('shows the first two steps while a request is on its way', () => {
    expect(stepsOf(p.inProgress, false)?.at).toBe(0);
    expect(stepsOf(p.revalidated, false)?.at).toBe(1);
  });

  it("names the live check's retry as the third step, never as „Birt á vef“, and never done", () => {
    const steps = stepsOf(p.notConfirmedRetrying, true)!;
    expect(steps.at).toBe(2);
    expect(steps.labels[2]).toBe(p.notConfirmedRetrying);
    expect(steps.labels).not.toContain(p.live);
  });

  it('shows „Birt á vef“ done only for the moment after this page saw it happen', () => {
    expect(stepsOf(p.live, true)?.at).toBe(3);
    expect(stepsOf(p.live, false)).toBeNull();
  });

  it('leaves every other state to the pill', () => {
    for (const label of [p.changed, p.none, p.loading, p.removed, p.deliveryFailed, p.notConfirmed, p.noSite, p.checkPending, `${p.invalid} Titill`, null]) {
      expect(stepsOf(label, true)).toBeNull();
    }
  });
});
