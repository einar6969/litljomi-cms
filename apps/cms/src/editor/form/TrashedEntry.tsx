'use client';

import { useState } from 'react';
import { restoreEntryAction, type RestoreEntryResult } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';

type Props = {
  entryId: string;
  restore?: (entryId: string) => Promise<RestoreEntryResult>;
  /** Once restored: the entry's page again, which now opens its form. */
  onRestored?: (href: string) => void;
};

type State = 'idle' | 'restoring' | 'done' | 'slug_taken' | 'singleton_taken' | 'signed_out' | 'failed';

const goTo = (path: string) => window.location.assign(path);

const REFUSALS: Partial<Record<State, string>> = {
  slug_taken: t.trash.entry.slugTaken,
  singleton_taken: t.trash.entry.singletonTaken,
  signed_out: t.editor.signedOut,
  failed: t.trash.failed,
};

/**
 * The page of an entry in the trash (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7), reached by an
 * old link: it says so and offers „Endurheimta" (`api.restore_entry`), and nothing else: no form,
 * no publishing. A restored entry is never published by the restore; its page then opens its form.
 */
export function TrashedEntry({ entryId, restore = restoreEntryAction, onRestored = goTo }: Props) {
  const [state, setState] = useState<State>('idle');

  const run = async () => {
    setState('restoring');
    let result: RestoreEntryResult;
    try {
      result = await restore(entryId);
    } catch {
      result = { ok: false, code: 'error' };
    }
    if (result.ok) {
      setState('done');
      onRestored(result.href);
      return;
    }
    setState(result.code === 'auth' ? 'signed_out' : result.code === 'slug_taken' || result.code === 'singleton_taken' ? result.code : 'failed');
  };

  const busy = state === 'restoring' || state === 'done';
  const refusal = REFUSALS[state];
  return (
    <div className="trashed" data-testid="trashed-entry">
      <Notice as="div" tone="warning">
        <strong>{t.trash.entry.inTrash}</strong>
        <div className="note-acts">
          <Button size="sm" variant="ink" disabled={busy} onClick={() => void run()}>
            {busy ? t.trash.restoring : t.trash.restore}
          </Button>
        </div>
      </Notice>
      {refusal ? (
        <Notice tone="error" role="alert">
          {refusal}
        </Notice>
      ) : null}
    </div>
  );
}
