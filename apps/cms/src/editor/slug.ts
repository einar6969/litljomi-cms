import { slugify } from '@litljomi/cms-schema/src/slugify.ts';

// How a slug is made, for the server, which sets it, and for the browser, which shows what it will be.

// Room for "-999" in the database's 200 characters.
const MAX_BASE_LENGTH = 190;

/** A text as a slug, cut short enough to store and take a suffix; empty when nothing is left. */
export function slugBase(text: string | null): string {
  return slugify(text ?? '')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/-+$/, '');
}
