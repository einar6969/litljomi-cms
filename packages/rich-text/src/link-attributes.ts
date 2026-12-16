// How a delivered link opens (architecture §5.2): the one rule for links in rich text and for a
// site's own links from `link` and `video` fields. It reads the address alone, never the text,
// the marks or the block around it.

export interface LinkAttributes {
  href: string;
  target?: '_blank';
  rel?: 'noopener noreferrer';
}

// Where a path on the site resolves to. `.invalid` is reserved, so no real address has this host.
const THIS_SITE = 'site.invalid';

const siteHost = (url: string): string => new URL(url).host.replace(/^www\./, '');

/**
 * The hosts of the site's own addresses, without `www.`. Throws on one that is not a whole URL
 * (`example.is` for `https://example.is`): skipped, it would quietly send the site's own links to a new tab.
 */
export function siteHosts(siteUrls: readonly string[]): ReadonlySet<string> {
  const hosts = siteUrls.map((url) => {
    const host = siteHost(url);
    if (host === '') throw new TypeError(`siteUrls: "${url}" is not a whole address such as https://example.is`);
    return host;
  });
  return new Set(hosts);
}

export function attributesFor(href: string, ownHosts: ReadonlySet<string>): LinkAttributes {
  let url: URL;
  try {
    // Parsed, so `HTTPS:`, stray tabs and `//host` are read as a browser reads them.
    url = new URL(href, `https://${THIS_SITE}`);
  } catch {
    return { href };
  }
  // Every address has `rel`, whichever tab it opens in; a path on the site is a plain link (§5.2).
  const rel = 'noopener noreferrer';
  if (url.protocol === 'mailto:') return { href, rel };
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.host === THIS_SITE) return { href };
  return ownHosts.has(siteHost(url.href)) ? { href, rel } : { href, target: '_blank', rel };
}

/**
 * The attributes of an `<a>` to an address from the CMS. An `http(s)` address on another site opens
 * in a new tab; a path, an anchor, `mailto:`, `tel:` and the site's own addresses stay in the same
 * one. `siteUrls` are the site's own addresses (`https://example.is`), past and future ones too:
 * the scheme and `www.` make no difference, any other subdomain does. Without them, an absolute
 * address on the site itself counts as another site.
 */
export function linkAttributes(href: string, siteUrls: readonly string[] = []): LinkAttributes {
  return attributesFor(href, siteHosts(siteUrls));
}
