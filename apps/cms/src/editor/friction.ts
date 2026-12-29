// The friction record's vocabulary (SV-10; spec §4.3, §4.6): the only things it can be told. By Einar's
// ruling (2026-12-29) it is strictly anonymous: a day, a kind, a reason and a count, and never a user,
// a tenant, an entry, a file, a path, a search, a message or any text. So every reason is a word written
// here, and what calls for one is typed by these lists: no value of an editor's can be passed on.
//
// The table's check lists the same pairs (20261230120000_friction.sql), and a test holds the two equal.
// A reason only some clients could produce is not named: it would point at them. It is `other`, or the
// nearest reason that everyone shares.
//
// Neutral code, for the browser and the server.
import type { PublicationStatusRow } from './publish/status';

export const FRICTION = {
  publish_refused: [
    'version_conflict',
    'superseded',
    'trashed',
    'missing_value',
    'too_long',
    'invalid_value',
    'invalid_reference',
    'slug_required',
    'asset_missing',
    'asset_mismatch',
    'projection_failed',
    'other',
  ],
  upload_rejected: ['type', 'size', 'other'],
  search_empty: ['none', 'other'],
  page_error: ['page', 'other'],
} as const;

export type FrictionKind = keyof typeof FRICTION;
export type FrictionReason<K extends FrictionKind> = (typeof FRICTION)[K][number];
/** A kind with a reason of its own: no other pair compiles. */
export type Friction = { [K in FrictionKind]: readonly [kind: K, reason: FrictionReason<K>] }[FrictionKind];

/** The worker's codes that are a reason under their own name. */
const SAME_NAME = ['superseded', 'trashed', 'invalid_reference', 'slug_required', 'asset_missing', 'asset_mismatch', 'projection_failed'] as const;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Why a publish that was requested ended before its commit, or null for any other row: a request still
 * undecided or committed, a withdrawal, a send again. A refusal by the validator is told by the kind of
 * its first problem alone; which field it is in, what it holds and how many there are stay here.
 */
export function publishRefusalOf(row: Pick<PublicationStatusRow, 'action' | 'status' | 'error'>): FrictionReason<'publish_refused'> | null {
  if (row.action !== 'publish' || row.status === 'pending' || row.status === 'validating' || row.status === 'committed') return null;
  const code = isObject(row.error) ? row.error.code : undefined;
  if (code === 'invalid_data') {
    const issues = isObject(row.error) && Array.isArray(row.error.issues) ? row.error.issues : [];
    const first: unknown = isObject(issues[0]) ? issues[0].code : undefined;
    if (first === 'invalid_type' || first === 'too_small') return 'missing_value';
    return first === 'too_big' ? 'too_long' : 'invalid_value';
  }
  return SAME_NAME.find((known) => known === code) ?? 'other';
}
