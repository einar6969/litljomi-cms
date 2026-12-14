'use client';

import { useId, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';

type Props = {
  /** How many files the question is about: one file's sentence, or the count's. */
  count: number;
  /** Sends the files to the trash; the dialog stays open, locked, until it has answered. */
  run: () => Promise<void>;
  close: () => void;
  lock: (locked: boolean) => void;
};

/**
 * „Eyða“'s question for files, in its dialog (ui/Dialog): the library's selection and a file's
 * details ask the same. „Hætta við“ takes the focus first. While the request is on its way nothing
 * closes the dialog; then it closes, and the answer (sent to the trash, or refused because a file is
 * in use, with where) is said beside the control that asked.
 */
export function TrashQuestion({ count, run, close, lock }: Props) {
  const d = t.trash;
  const questionId = useId();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    lock(true);
    try {
      await run();
    } catch {
      // `run` says its own failures; nothing more to say here.
    } finally {
      lock(false);
      setBusy(false);
      close();
    }
  };
  return (
    <div className="dlg-ask" role="group" aria-labelledby={questionId}>
      <p id={questionId}>{count === 1 ? d.file.confirm : d.library.confirmMany.replace('{n}', String(count))}</p>
      <div className="dlg-acts">
        <Button disabled={busy} onClick={close} data-autofocus="">
          {d.cancel}
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => void go()}>
          {busy ? d.deleting : d.confirmButton}
        </Button>
      </div>
    </div>
  );
}
