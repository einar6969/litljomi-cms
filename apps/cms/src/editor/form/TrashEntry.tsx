'use client';

import { useEffect, useId, useState } from 'react';
import { trashEntryAction, type TrashEntryResult } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { UsesLine } from './EntryUses';

type Props = {
  entryId: string;
  /** True while the form cannot act on the entry (a save conflict, a lost session). */
  disabled?: boolean;
  /** The entry is on the site, or a request is on its way there: deleting it also takes it off. */
  onSite?: boolean;
  /** The page shows the entries that refer to this one (ST-06), so the question says how many do. */
  askUses?: boolean;
  /** And there were some as the page was read: the line's room is kept from the start. */
  usesKnown?: boolean;
  /** „Hætta við“: closes the question. */
  cancel: () => void;
  /** Told while the request is on its way, so the dialog stays open for its answer. */
  onBusyChange?: (busy: boolean) => void;
  trash?: (entryId: string) => Promise<TrashEntryResult>;
  /** Called once the entry is in the trash, before leaving the page: the form drops its unsaved copy. */
  beforeLeave?: () => void;
  /** Where the editor goes once the entry is in the trash: its list. */
  onTrashed?: (listPath: string) => void;
};

type State = 'confirm' | 'deleting' | 'done' | 'signed_out' | 'failed';

const goTo = (path: string) => window.location.assign(path);

/**
 * „Eyða færslu“'s question, in its dialog (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7;
 * `api.trash_entry`): on every entry but a singleton, published or not. For an entry on the site the
 * question says it is taken off the site too (the database requests the withdrawal, as „Taka af
 * vef" does). The entry goes to the trash, where it can be restored for 30 days, and the editor to
 * the entry's list. „Hætta við“ takes the focus first. A failure is said here, and the question stays.
 */
export function TrashEntry({ entryId, disabled = false, onSite = false, askUses = false, usesKnown = false, cancel, onBusyChange, trash = trashEntryAction, beforeLeave, onTrashed = goTo }: Props) {
  const d = t.trash;
  const questionId = useId();
  const [state, setState] = useState<State>('confirm');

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
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);
  return (
    <div className="dlg-ask" role="group" aria-labelledby={questionId}>
      <p id={questionId}>{onSite ? d.entry.confirmPublished : d.entry.confirm}</p>
      {askUses ? <UsesLine entryId={entryId} known={usesKnown} /> : null}
      {state === 'failed' || state === 'signed_out' ? (
        <Notice tone="error" role="alert">
          {state === 'signed_out' ? t.editor.signedOut : d.entry.failed}
        </Notice>
      ) : null}
      <div className="dlg-acts">
        <Button disabled={busy} onClick={cancel} data-autofocus="">
          {d.cancel}
        </Button>
        <Button variant="danger" disabled={disabled || busy} onClick={() => void run()}>
          {busy ? d.deleting : d.confirmButton}
        </Button>
      </div>
    </div>
  );
}
