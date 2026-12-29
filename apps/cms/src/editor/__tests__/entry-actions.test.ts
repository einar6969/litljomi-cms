// What ⌘K finds of an open entry's actions (editor/entry-actions.ts) by what is typed, what it says where
// one can't be done, and what it marks in a line of text (editor/search.ts). Registering and starting them
// is in publish-controls-bar.test.tsx and ui/__tests__/search-palette.test.tsx.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { findActions, type EntryActions } from '../entry-actions';
import { aroundMatch } from '../search';

const open = (off: string[] = []) => Object.fromEntries(Object.keys(t.search.words).map((id) => [id, { available: !off.includes(id), run: () => undefined }])) as EntryActions;
const ids = (query: string, entry: EntryActions | null = open()) => findActions(query, entry).found.map((a) => a.id);

describe('findActions', () => {
  it.each([
    ['fela', ['unpublish']],
    ['Taka niður', ['unpublish']],
    ['EYÐA', ['trash']],
    ['henda', ['trash']],
    ['gefa út', ['publish']],
    ['saga', ['history']],
    ['deila', ['copyLink']],
    ['skoða', ['preview']],
    [' vef ', ['publish', 'openSite', 'unpublish']],
  ])('%s', (query, found) => expect(ids(query)).toEqual(found));

  it('finds a word from its start only, and nothing for one character', () => {
    for (const query of ['', 'f', 'ela', 'yða', 'fela þetta']) expect(ids(query)).toEqual([]);
  });

  it('says where it is done with no entry open, and that it is not available now; not for a word that is only begun', () => {
    expect(findActions('eyða', null)).toEqual({ found: [], note: t.search.openFirst.replace('{action}', 'Eyða færslu') });
    expect(findActions('eyða', open(['trash']))).toEqual({ found: [], note: t.search.notNow.replace('{action}', 'Eyða færslu') });
    expect(findActions('eyð', null).note).toBeNull();
    expect(findActions('jólakveðja', null).note).toBeNull();
    // Another that fits can be done: that is the answer.
    expect(findActions('á vef', open(['openSite'])).note).toBeNull();
  });
});

describe('aroundMatch', () => {
  it('parts a text around what was asked for, as the text writes it', () => {
    expect(aroundMatch('Við Bökum laufabrauð', 'bökum LAUFA')).toEqual(['Við ', 'Bökum laufa', 'brauð']);
    expect(aroundMatch('10 kr. af', '\u00a010\u00a0k\u00adr. ')).toEqual(['', '10 kr.', ' af']);
  });
  it('marks a match asked for with its accents apart', () => {
    expect(aroundMatch('Við seljum jólakökur', 'JÓLA'.normalize('NFD'))).toEqual(['Við seljum ', 'jóla', 'kökur']);
  });
  it('marks nothing it cannot place', () => {
    expect(aroundMatch('Hönnun', 'honnun')).toBeNull();
    expect(aroundMatch('İİ punktur', 'punktur')).toBeNull();
    expect(aroundMatch('x', ' ')).toBeNull();
  });
});
