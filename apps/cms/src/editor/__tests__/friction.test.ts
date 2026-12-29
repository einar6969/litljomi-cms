// The friction record's vocabulary (SV-10): the same pairs as the table's check, and a refused publish
// told by one word of it, whatever the refusal holds.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FRICTION, publishRefusalOf, type Friction } from '../friction';

const migration = readFileSync(fileURLToPath(new URL('../../../../../supabase/migrations/20261230120000_friction.sql', import.meta.url)), 'utf8');

describe('the pairs', () => {
  it('are the ones the table takes, no more and no fewer', () => {
    const inSql = Object.fromEntries(
      [...migration.matchAll(/kind = '(\w+)' and reason in \(([^)]*)\)/g)].map(([, kind, reasons]) => [kind, [...reasons!.matchAll(/'(\w+)'/g)].map((m) => m[1])]),
    );
    expect(inSql).toEqual(FRICTION);
  });

  it('are all that compiles', () => {
    const text: string = 'Fyrirsögn';
    // @ts-expect-error a reason of another kind
    const crossed: Friction = ['search_empty', 'too_long'];
    // @ts-expect-error any text
    const free: Friction = ['publish_refused', text];
    expect([crossed, free]).toHaveLength(2);
  });
});

describe('publishRefusalOf', () => {
  const refused = (error: unknown, status: 'failed_validation' | 'superseded' | 'rejected' | 'failed' = 'failed_validation') => publishRefusalOf({ action: 'publish', status, error });
  const invalid = (...codes: string[]) => refused({ code: 'invalid_data', issues: codes.map((code) => ({ code, path: ['title'], message: 'Leyndarmál' })) });

  it('tells the validator\'s refusal by its first problem\'s kind', () => {
    expect(invalid('invalid_type')).toBe('missing_value');
    expect(invalid('too_small', 'too_big')).toBe('missing_value');
    expect(invalid('too_big', 'invalid_type')).toBe('too_long');
    expect(invalid('custom')).toBe('invalid_value');
    expect(invalid()).toBe('invalid_value');
  });

  it.each(['invalid_reference', 'slug_required', 'asset_missing', 'asset_mismatch', 'projection_failed'])('%s is its own', (code) => {
    expect(refused({ code, assetIds: ['x'] })).toBe(code);
  });

  it('a draft that moved on, and an entry in the trash', () => {
    expect(refused({ code: 'superseded', newer_request_id: 'x' }, 'superseded')).toBe('superseded');
    expect(refused({ code: 'trashed' }, 'superseded')).toBe('trashed');
  });

  it('is other for what would point at a client or a person, and for whatever it does not know', () => {
    for (const code of ['tenant_inactive', 'forbidden', 'asset_kind', 'draft_outdated', 'unknown_type', 'too_deep', 'unexpected', 'Fyrirsögn', 7, undefined]) expect(refused({ code }, 'rejected')).toBe('other');
    expect(refused(null, 'failed')).toBe('other');
    expect(refused('text', 'failed')).toBe('other');
  });

  it('is nothing for a request undecided or committed, or that was no publish', () => {
    for (const status of ['pending', 'validating', 'committed'] as const) expect(publishRefusalOf({ action: 'publish', status, error: null })).toBeNull();
    for (const action of ['unpublish', 'redeliver'] as const) expect(publishRefusalOf({ action, status: 'rejected', error: { code: 'forbidden' } })).toBeNull();
  });
});
