import { entryName as titled } from '@/lib/page-title';
import { getModule, getType } from '@/modules/registry';
import { singleName } from './structure';

/**
 * How an entry is named where entries of all types are listed together: by its title, with its type's
 * label beside it. A page there is one of goes by its label, whatever it holds (`singleName`), and the
 * label is not said twice.
 */
export function entryName(tenantSlug: string, type: string, title: string | null): { title: string | null; typeLabel: string | null } {
  const single = singleName(getModule(tenantSlug)?.structure ?? [], type);
  return single === undefined ? { title, typeLabel: getType(tenantSlug, type)?.label ?? type } : { title: single, typeLabel: null };
}

/** The same name alone, for a sentence: „Án titils“ for an entry without a title. */
export const nameInText = (tenantSlug: string, { type, title }: { type: string; title: string | null }): string => titled(entryName(tenantSlug, type, title).title);
