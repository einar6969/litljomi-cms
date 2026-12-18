'use client';

import { useRef, useState, type ReactNode } from 'react';
import { trashAssetsAction, type TrashAssetsResult, type TrashUse } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Notice';
import { UsesList } from '../trash/UsesList';
import { TrashQuestion } from './TrashQuestion';

type Props = {
  tenantSlug: string;
  assetId: string;
  /** Where the editor goes once the file is in the trash: the library. */
  libraryHref: string;
  trash?: (tenantSlug: string, ids: string[]) => Promise<TrashAssetsResult>;
  onTrashed?: (href: string) => void;
  /** What the foot shows before „Eyða": the link to the original. */
  children?: ReactNode;
};

type State = { step: 'idle' | 'deleting' | 'done' | 'signed_out' | 'failed' } | { step: 'in_use'; uses: TrashUse[] };

const goTo = (path: string) => window.location.assign(path);

/**
 * „Eyða" at the foot of a file's details (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7;
 * `api.trash_assets`): it asks first, in a dialog (TrashQuestion), then the file goes to the trash
 * and the editor back to the library. A file in use (by an entry's draft or its published version)
 * is refused in the panel, with each entry that uses it.
 */
export function TrashAsset({ tenantSlug, assetId, libraryHref, trash = trashAssetsAction, onTrashed = goTo, children }: Props) {
  const d = t.trash;
  const [state, setState] = useState<State>({ step: 'idle' });
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  const run = async () => {
    setState({ step: 'deleting' });
    let answer: TrashAssetsResult;
    try {
      answer = await trash(tenantSlug, [assetId]);
    } catch {
      answer = { ok: false, code: 'error' };
    }
    if (!answer.ok) return setState({ step: answer.code === 'auth' ? 'signed_out' : 'failed' });
    const row = answer.results.find((r) => r.id === assetId);
    if (row?.result === 'trashed' || row?.result === 'already_trashed') {
      setState({ step: 'done' });
      onTrashed(libraryHref);
    } else if (row?.result === 'in_use') setState({ step: 'in_use', uses: row.uses });
    else setState({ step: 'failed' });
  };

  const busy = state.step === 'deleting' || state.step === 'done';
  return (
    <>
      <div className="lib-foot" data-testid="asset-trash">
        {children}
        <Button ref={button} variant="quiet" className="lib-delete" aria-haspopup="dialog" disabled={busy} onClick={() => setAsking(true)}>
          {d.delete}
        </Button>
      </div>
      {asking ? (
        <Dialog title={d.file.title} icon={{ name: 'trash', danger: true }} onClosed={() => setAsking(false)} returnFocus={button} testId="asset-trash-confirm">
          {(close, lock) => <TrashQuestion count={1} run={run} close={close} lock={lock} />}
        </Dialog>
      ) : null}
      {state.step === 'in_use' ? (
        <Notice as="div" tone="error" role="alert">
          <strong>{d.file.inUse}</strong>
          <UsesList uses={state.uses} />
        </Notice>
      ) : state.step === 'failed' || state.step === 'signed_out' ? (
        <Notice tone="error" role="alert">
          {state.step === 'signed_out' ? t.editor.signedOut : d.file.failed}
        </Notice>
      ) : null}
    </>
  );
}
