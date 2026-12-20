import { CmsEntryMarker, type BundleEntry } from '@litljomi/cms-sdk';
import { linkAttributes } from '@litljomi/rich-text';
import type { PartnerEntry } from '../../types/cms';
import { SITE_URLS } from '../../lib/site';

export type PartnerItem = BundleEntry<PartnerEntry>;

/** The marker sits here, in the component that renders the partner, so it comes from the data shown. */
export function Partner({ partner }: { partner: PartnerItem }) {
  const { title, website } = partner.data;
  return (
    <li>
      <CmsEntryMarker entry={partner} />
      {website && 'href' in website ? <a {...linkAttributes(website.href, SITE_URLS)}>{title}</a> : title}
    </li>
  );
}
