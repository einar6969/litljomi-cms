// Supabase Storage's two public routes, as the fixture servers answer them. With a base URL of this
// shape the SDK reads the current release from the pointer's object row on the uncached origin route
// and only the bundles from the public one (architecture §7.3, SDK 0.3.0), as every live site does.
// A base URL without `/storage/v1/object/public/` would make it read the pointer file instead.

/** The delivery base URL's path (`CMS_DELIVERY_BASE_URL` = origin + this). */
export const DELIVERY_BASE_PATH = '/storage/v1/object/public/delivery';

const PUBLIC_PATH = '/storage/v1/object/public/';
const ORIGIN_PATH = '/storage/v1/object/info/public/';

/** Which route a request is for, and the file it names under the fixtures root; null for any other path. */
export function storageRoute(pathname: string): { route: 'origin' | 'public'; file: string } | null {
  if (pathname.startsWith(ORIGIN_PATH)) return { route: 'origin', file: pathname.slice(ORIGIN_PATH.length) };
  if (pathname.startsWith(PUBLIC_PATH)) return { route: 'public', file: pathname.slice(PUBLIC_PATH.length) };
  return null;
}

/** The origin route's answer for a pointer file: its object row, with the pointer as its user metadata. */
export function objectRow(file: string, pointer: Buffer): Buffer {
  const name = file.slice(file.indexOf('/') + 1); // without the bucket
  return Buffer.from(JSON.stringify({ name, metadata: JSON.parse(pointer.toString('utf8')) as unknown }));
}
