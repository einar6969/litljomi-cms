// What a release changed (decision 107, point 4; spec §7.1): the comparison of a new bundle with the
// one it replaces, by entry id and content hash.
import { describe, expect, it } from 'vitest';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { releaseChanges } from '../release-changes';

const entry = (id: string, contentHash: string): BundleEntry => ({
  id,
  revisionId: `rev-${id}`,
  contentHash,
  slug: id,
  title: id,
  sortAt: null,
  firstPublishedAt: '2026-12-01T00:00:00.000Z',
  lastPublishedAt: '2026-12-01T00:00:00.000Z',
  schemaVersion: 1,
  data: {},
});
const bundle = (release: number, entries: Record<string, BundleEntry[]>): Bundle => ({
  format: 1,
  tenant: 'prufa',
  release,
  generatedAt: '2026-12-20T00:00:00.000Z',
  entries,
});

describe('releaseChanges', () => {
  it('with no previous bundle, every entry is added, with its hash', () => {
    expect(releaseChanges(null, bundle(1, { news: [entry('a', 'h-a'), entry('b', 'h-b')], cards: [entry('c', 'h-c')] }))).toEqual([
      { entryId: 'a', change: 'added', contentHash: 'h-a' },
      { entryId: 'b', change: 'added', contentHash: 'h-b' },
      { entryId: 'c', change: 'added', contentHash: 'h-c' },
    ]);
  });

  it('lists added, changed and removed entries, and leaves an unchanged one out', () => {
    const previous = bundle(1, { news: [entry('same', 'h1'), entry('edited', 'h2'), entry('gone', 'h3')] });
    const next = bundle(2, { news: [entry('same', 'h1'), entry('edited', 'h2-new'), entry('new', 'h4')] });
    expect(releaseChanges(previous, next)).toEqual([
      { entryId: 'edited', change: 'changed', contentHash: 'h2-new' },
      { entryId: 'gone', change: 'removed', contentHash: null },
      { entryId: 'new', change: 'added', contentHash: 'h4' },
    ]);
  });

  it('two identical bundles change nothing', () => {
    const entries = { news: [entry('a', 'h-a')], cards: [entry('b', 'h-b')] };
    expect(releaseChanges(bundle(1, entries), bundle(2, entries))).toEqual([]);
  });

  // The hash covers an entry's whole delivered record (§7.2), so it is the only thing compared. A
  // type's order is the list's, not the record's: a move alone changes no entry.
  it('decides by the content hash alone: another order in the list is not a change', () => {
    const previous = bundle(1, { news: [entry('a', 'h-a'), entry('b', 'h-b')] });
    const next = bundle(2, { news: [entry('b', 'h-b'), entry('a', 'h-a')] });
    expect(releaseChanges(previous, next)).toEqual([]);
  });

  it('compares by entry id across all types: a type that disappears removes its entries, a new one adds them', () => {
    const previous = bundle(1, { old: [entry('x', 'h-x')], news: [entry('a', 'h-a')] });
    const next = bundle(2, { news: [entry('a', 'h-a')], fresh: [entry('y', 'h-y')] });
    expect(releaseChanges(previous, next)).toEqual([
      { entryId: 'x', change: 'removed', contentHash: null },
      { entryId: 'y', change: 'added', contentHash: 'h-y' },
    ]);
  });

  it('an empty new bundle removes everything the previous one held', () => {
    expect(releaseChanges(bundle(1, { news: [entry('a', 'h-a')], cards: [entry('b', 'h-b')] }), bundle(2, {}))).toEqual([
      { entryId: 'a', change: 'removed', contentHash: null },
      { entryId: 'b', change: 'removed', contentHash: null },
    ]);
  });

  it('answers in entry id order, each entry once', () => {
    const changes = releaseChanges(bundle(1, { b: [entry('m', 'h1')], a: [entry('z', 'h2')] }), bundle(2, { a: [entry('c', 'h3')], b: [entry('m', 'h1-new')] }));
    expect(changes.map((c) => c.entryId)).toEqual(['c', 'm', 'z']);
    expect(new Set(changes.map((c) => c.entryId)).size).toBe(changes.length);
  });
});
