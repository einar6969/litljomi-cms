import type { BundleEntry } from '@litljomi/cms-sdk';
import { linkAttributes } from '@litljomi/rich-text';
import { SITE_URLS } from '../lib/site';
import type { NoticeBandEntry } from '../types/cms';

export type NoticeBandItem = BundleEntry<NoticeBandEntry>;

/** The band across the top of every page while its entry is published. No entry marker here: a layout never holds one. */
export function NoticeBand({ band }: { band: NoticeBandItem }) {
  const { text, link } = band.data;
  const href = !link ? null : 'href' in link ? link.href : (link.entry?.path ?? null);
  return (
    <aside aria-label="Tilkynning" style={{ padding: '12px 16px', background: '#1c1c1a', color: '#fff', fontWeight: 600 }}>
      {text}
      {href ? (
        <>
          {' '}
          <a {...linkAttributes(href, SITE_URLS)} style={{ color: 'inherit' }}>
            Nánar
          </a>
        </>
      ) : null}
    </aside>
  );
}
