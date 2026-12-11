'use client';

import { useState } from 'react';
import { trashEntryAction, type TrashEntryResult } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';

type Props = {
  entryId: string;
  /** True while the form cannot act on the entry (a save conflict, a lost session). */
  disabled?: boolean;
  /** The entry is on the site, or a request is on its way there: deleting it also takes it off. */
  onSite?: boolean;
  trash?: (entryId: string) => Promise<TrashEntryResult>;
  /** Called once the entry is in the trash, before leaving the page: the form drops its unsaved copy. */
  beforeLeave?: () => void;
  /** Where the editor goes once the entry is in the trash: its list. */
  onTrashed?: (listPath: string) => void;
};

type State = 'idle' | 'confirm' | 'deleting' | 'done' | 'signed_out' | 'failed';

const goTo = (path: string) => window.location.assign(path);

/**
 * „Eyða" on an entry's page (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7; `api.trash_entry`): on
 * every entry but a singleton, published or not. It asks first; for an entry on the site the
 * question says it is taken off the site too (the database requests the withdrawal, as „Taka af
 * vef" does). The entry goes to the trash, where it can be restored for 30 days, and the editor to
 * the entry's list.
 */
export function TrashEntry({ entryId, disabled = false, onSite = false, trash = trashEntryAction, beforeLeave, onTrashed = goTo }: Props) {
  const d = t.trash;
  const [state, setState] = useState<State>('idle');

  const run = async () => {
    setState('deleting');
    let result: TrashEntryResult;
    try {
      result = await trash(entryId);
    } catch {
      result = { ok: false, code: 'error' };
    }
    if (result.ok) {
      setState('done');
      beforeLeave?.();
      onTrashed(result.listPath);
      return;
    }
    setState(result.code === 'auth' ? 'signed_out' : 'failed');
  };

  const busy = state === 'deleting' || state === 'done';
  return (
    <section aria-labelledby="trash-entry-heading" className="card sub">
      <h2 id="trash-entry-heading">{d.entry.title}</h2>
      {state === 'confirm' || busy ? (
        <>
          <p className="text-sm">{onSite ? d.entry.confirmPublished : d.entry.confirm}</p>
          <div className="acts">
            <Button variant="danger" size="sm" disabled={disabled || busy} onClick={() => void run()}>
              {busy ? d.deleting : d.confirmButton}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setState('idle')}>
              {d.cancel}
            </Button>
          </div>
        </>
      ) : (
        <Button size="sm" className="self-start" disabled={disabled} onClick={() => setState('confirm')}>
          {d.delete}
        </Button>
      )}
      {state === 'failed' || state === 'signed_out' ? (
        <Notice tone="error" role="alert">
          {state === 'signed_out' ? t.editor.signedOut : d.entry.failed}
        </Notice>
      ) : null}
    </section>
  );
}
