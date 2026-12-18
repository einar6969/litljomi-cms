import { describe, expect, it } from 'vitest';
import { inOneColumn } from '../drag-order';

// What a drag does is the browser specs' (entry-views.spec.ts, workspace.spec.ts): jsdom has no layout.
describe('inOneColumn', () => {
  it('says whether cards stand one under another, so a drop is above or below and not beside', () => {
    expect(inOneColumn([{ left: 12 }, { left: 12.4 }, { left: 12 }])).toBe(true);
    expect(inOneColumn([{ left: 12 }, { left: 190 }])).toBe(false);
    expect(inOneColumn([])).toBe(true);
  });
});
