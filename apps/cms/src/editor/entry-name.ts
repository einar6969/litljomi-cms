import { isSingleton } from '@litljomi/cms-schema';
import { getModule, getType } from '@/modules/registry';

/**
 * How an entry is named where entries of all types are listed together: by its title, with its type's
 * label beside it. A page there is one of has no title of its own, so the label is its name and is not
 * said twice.
 */
export function entryName(tenantSlug: string, type: string, title: string | null): { title: string | null; typeLabel: string | null } {
  const label = getType(tenantSlug, type)?.label ?? type;
  const known = getModule(tenantSlug);
  return title === null && known && isSingleton(known, type) ? { title: label, typeLabel: null } : { title, typeLabel: label };
}
