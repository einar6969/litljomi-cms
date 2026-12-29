'use client';

import { t } from '@/i18n/is';
import type { Removed } from './undo';

/**
 * The one undo line (WR-15): what was removed or set, by name, and „Afturkalla“ beside it. A list's
 * heading, a field that lost its image or its reference, and a field set from an earlier version all
 * say it with this. It stays until its field next changes or the form is left; whoever renders it
 * decides that (`undo.ts`).
 */
export function UndoLine({ line, onUndo, className = '' }: { line: string; onUndo: () => void; className?: string }) {
  return (
    <span className={`undo-line ${className}`.trim()} data-testid="undo-line">
      {line}{' '}
      <button type="button" className="lnk" onClick={onUndo}>
        {t.editor.list.undo}
      </button>
    </span>
  );
}

/**
 * A field's own removal, beside the field: the undo line while it stands, and what a screen reader is
 * told. `onUndone`: after the value is back, where the focus goes (the line and its button are gone).
 * The live line is always there, so its first words are announced. Not role="status": the form's save
 * status is the page's one status region.
 */
export function RemovedLine({ removed, announcement, onUndone }: Pick<Removed, 'removed' | 'announcement'> & { onUndone?: () => void }) {
  return (
    <>
      {removed ? (
        <UndoLine
          line={removed.line}
          onUndo={() => {
            removed.undo();
            onUndone?.();
          }}
        />
      ) : null}
      <span aria-live="polite" className="sr-only" data-testid="undo-announcement">
        {announcement}
      </span>
    </>
  );
}
