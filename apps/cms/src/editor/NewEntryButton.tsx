import Link from 'next/link';
import { t } from '@/i18n/is';
import { linkButtonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { newEntryHref } from './new-entry';

/** Opens the form of a new entry of the type, which is made once something is written in it. `label`: the module's words for it („Nýtt verk“). */
export function NewEntryButton({ tenantSlug, type, label = t.entries.new }: { tenantSlug: string; type: string; label?: string }) {
  return (
    <div className="new-entry">
      <Link href={newEntryHref(tenantSlug, type)} prefetch={false} className={linkButtonClasses('ink')}>
        <Icon name="plus" />
        {label}
        <LinkPending />
      </Link>
    </div>
  );
}
