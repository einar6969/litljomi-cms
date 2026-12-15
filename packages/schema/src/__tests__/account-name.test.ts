import { describe, expect, it } from 'vitest';
import { ACCOUNT_NAME_MAX, accountNameOf, givenNameOf, normalizeAccountName } from '../index.ts';

describe('normalizeAccountName', () => {
  it('keeps Icelandic letters and case as typed', () => {
    expect(normalizeAccountName('Dagný Ósk Jónsdóttir')).toBe('Dagný Ósk Jónsdóttir');
    expect(normalizeAccountName('Þórður Ægir Ðungal')).toBe('Þórður Ægir Ðungal');
    expect(normalizeAccountName('einar')).toBe('einar');
  });

  it('trims and makes runs of whitespace one space', () => {
    expect(normalizeAccountName('  Einar \t\n  Zoega ')).toBe('Einar Zoega');
    expect(normalizeAccountName('Einar Zoega')).toBe('Einar Zoega');
  });

  it('composes to NFC, so a decomposed á is the same name', () => {
    expect(normalizeAccountName('Dáni')).toBe('Dáni');
  });

  it('removes zero-width characters, which would hide inside a name', () => {
    expect(normalizeAccountName('\u200BJón\u200D\uFEFF')).toBe('Jón');
    expect(normalizeAccountName('Jó\u2060n')).toBe('Jón');
  });

  it('removes control and bidirectional characters', () => {
    expect(normalizeAccountName('Ein\u0000ar')).toBe('Ein ar');
    expect(normalizeAccountName('\u202EEinar\u202C')).toBe('Einar');
  });

  it('is null for what holds no letter, or is not a string', () => {
    for (const raw of ['', '   ', '123', '—', null, undefined, 42, {}, ['Einar']]) expect(normalizeAccountName(raw)).toBeNull();
  });

  it(`is null past ${ACCOUNT_NAME_MAX} characters, counted after normalising`, () => {
    expect(normalizeAccountName('Þ'.repeat(ACCOUNT_NAME_MAX))).toHaveLength(ACCOUNT_NAME_MAX);
    expect(normalizeAccountName('Þ'.repeat(ACCOUNT_NAME_MAX + 1))).toBeNull();
    expect(normalizeAccountName(`  ${'a'.repeat(ACCOUNT_NAME_MAX)}  `)).toHaveLength(ACCOUNT_NAME_MAX);
  });
});

describe('accountNameOf', () => {
  it('reads full_name from user_metadata, normalised', () => {
    expect(accountNameOf({ full_name: ' Dagný  Jónsdóttir ', email_verified: true })).toBe('Dagný Jónsdóttir');
  });

  it('falls back to null for absent or unusable metadata', () => {
    for (const meta of [undefined, null, 'Einar', {}, { name: 'Einar' }, { full_name: 7 }, { full_name: '   ' }]) expect(accountNameOf(meta)).toBeNull();
  });
});

describe('givenNameOf', () => {
  it.each([
    ['Dagný', 'Dagný'],
    ['Dagný Ósk Jónsdóttir', 'Dagný'],
    ['Einar Zoega', 'Einar'],
    ['Jón-Gunnar Ólafsson', 'Jón-Gunnar'],
    ['Anna María Jónsdóttir', 'Anna'],
    ['- Jón Jónsson', 'Jón'],
    ['$& Jón', 'Jón'],
  ])('%s is greeted %s', (full, given) => {
    expect(givenNameOf(full)).toBe(given);
  });
});
