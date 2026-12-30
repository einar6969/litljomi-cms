import { FIELD_PATH_MAX } from '@litljomi/cms-sdk/src/marks.ts';
import { locate, type Place, type Step } from '../publish/places';
import type { FieldDescriptor } from './descriptors';

// An entry's page opened at one of its fields, `#reitur=<path>`: the preview's „Breyta“ leads here (§7.5,
// SDK 0.5.0). The path is as the preview endpoint writes it: keys with `/` between them, `@<_key>` for a
// list's item. An address is anybody's to write, so its shape is checked before it is looked up.

const PREFIX = '#reitur=';
const MAX_STEPS = 20;
/** The keys the database takes (decision 29), and a list item's `_key`. */
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The steps an address names, or null for one that names none. */
export function fieldInAddress(hash: string): Step[] | null {
  if (!hash.startsWith(PREFIX) || hash.length > PREFIX.length + 3 * FIELD_PATH_MAX) return null;
  let path: string;
  try {
    path = decodeURIComponent(hash.slice(PREFIX.length));
  } catch {
    return null;
  }
  const parts = path.split('/');
  if (path.length > FIELD_PATH_MAX || parts.length > MAX_STEPS) return null;
  const steps: Step[] = [];
  for (const [i, part] of parts.entries()) {
    const item = part.startsWith('@');
    if (!KEY.test(item ? part.slice(1) : part) || (item && i === 0)) return null;
    if (item) steps.push({ item: part.slice(1) }, 'value');
    else steps.push(part);
  }
  return steps;
}

/** The place in the form; for an item that is no longer there, or never was (a gap the preview filled), the list it belongs in. */
export function placeInForm(fields: readonly FieldDescriptor[], steps: readonly Step[], data: Record<string, unknown>): Place | null {
  let rest = steps;
  for (;;) {
    const place = locate(fields, rest, data);
    if (place !== 'gone') return place;
    rest = rest.slice(0, rest.findLastIndex((step) => typeof step !== 'string'));
  }
}
