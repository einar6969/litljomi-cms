'use client';

import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { useCreateEntry } from './use-create-entry';

/** Makes an empty entry of the type and opens it. `label`: the module's words for it („Nýtt verk“). */
export function NewEntryButton({ tenantSlug, type, label = t.entries.new }: { tenantSlug: string; type: string; label?: string }) {
  const { state, create } = useCreateEntry(tenantSlug);
  return (
    <div className="new-entry">
      <Button variant="ink" disabled={state === 'creating'} onClick={() => void create(type)}>
        {state === 'creating' ? <span className="spin" /> : <Icon name="plus" />}
        {state === 'creating' ? t.entries.creating : label}
      </Button>
      {state === 'failed' ? (
        <Notice tone="error" role="alert">
          {t.entries.createFailed}
        </Notice>
      ) : null}
    </div>
  );
}
