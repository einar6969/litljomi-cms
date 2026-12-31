// The links of a release (architecture §8.4): which addresses its content leads to, and where each is asked about.
import { parseVideoUrl } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';

/** The longest address that is kept and asked, in bytes; the table's own limit. */
export const MAX_ADDRESS_BYTES = 2_000;

/**
 * A delivered object that carries an address: a link's (`href`, in a text's mark and in a link field alike), or a
 * video's. An image has a `url` too, and is not one.
 */
function addressOf(node: Record<string, unknown>): string | null {
  if (typeof node.href === 'string') return node.href;
  return typeof node.provider === 'string' && typeof node.id === 'string' && typeof node.url === 'string' ? node.url : null;
}

/** The address as it is kept: http or https, without its fragment, which leads to a place on the page and not to another. Null for a path, `mailto:` and the like. */
function kept(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  url.hash = '';
  return url.href.length <= MAX_ADDRESS_BYTES ? url.href : null;
}

/**
 * Each address in the release's content, once, with the ids of the entries it is in. Read from what the sites are
 * served, whatever the module, so nothing here has to know its fields. Left out: a path on the site, which is how a
 * link to an entry is delivered, and the tenant's own files (`ownMedia`, the public address they all start with).
 */
export function linksIn(bundle: Bundle, ownMedia: string): Map<string, string[]> {
  const links = new Map<string, Set<string>>();
  for (const entry of Object.values(bundle.entries).flat()) {
    const nodes: unknown[] = [entry.data];
    while (nodes.length > 0) {
      const node = nodes.pop();
      if (typeof node !== 'object' || node === null) continue;
      nodes.push(...Object.values(node));
      const address = Array.isArray(node) ? null : addressOf(node as Record<string, unknown>);
      const link = address === null || address.startsWith(ownMedia) ? null : kept(address);
      if (link !== null) links.set(link, (links.get(link) ?? new Set()).add(entry.id));
    }
  }
  return new Map([...links].map(([address, ids]) => [address, [...ids].sort()] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Where an address is asked about. A page of YouTube's or Vimeo's answers 200 for a video that is gone, so a video is
 * asked about through its provider's public oEmbed address, which says so.
 */
export function askedAt(address: string): string {
  const video = parseVideoUrl(address);
  if (video === null) return address;
  if (video.provider === 'youtube') return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)}`;
  // An unlisted video is found only with its key, which the player's address carries.
  const key = new URL(address).searchParams.get('h');
  return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${video.id}${key !== null && /^[0-9a-z]+$/i.test(key) ? `/${key}` : ''}`)}`;
}
