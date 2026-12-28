import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { arrivedAt, type Line } from './publication-state';

/**
 * The line after a save (or an undo) of a file's details (stage 6, Direction I): „Vistað“ (or
 * „Afturkallað“), then where the change is: „Á leið á vefinn…“ with a spinner, „Komið á vefinn kl.
 * 09:32“ with a green check, the amber warning „Hefur ekki enn sést á vefnum. Kerfið reynir aftur.“ while
 * the system still tries, or „Hefur ekki enn sést á vefnum.“ alone once nothing tries again.
 * Empty before the first save. Announced without moving the focus: a status in a file's panel; in an
 * entry's form, which has one status element (its save line), `aria-live` alone.
 */
export function SavedLine({ line, undone = false, testId, inForm = false }: { line: Line | null; undone?: boolean; testId: string; inForm?: boolean }) {
  const first = (
    <span className="pub-step">
      <Icon name={undone ? 'restore' : 'check'} />
      {undone ? t.library.undo.undone : t.editor.saved}
    </span>
  );
  return (
    <p {...(inForm ? { 'aria-live': 'polite' as const } : { role: 'status' })} className={line === null ? 'pub-line' : `pub-line pub-${line.kind}`} data-testid={testId}>
      {line === null ? null : line.kind === 'saved' ? (
        first
      ) : line.kind === 'pending' ? (
        <>
          {first}
          <span className="pub-sep" aria-hidden="true">
            ·
          </span>
          <span className="pub-step">
            <span className="spin" aria-hidden="true" />
            {t.library.publication.onTheWay}
          </span>
        </>
      ) : line.kind === 'arrived' ? (
        <span className="pub-step">
          <Icon name="check" />
          {t.library.publication.arrived}
          {arrivedAt(line.at) ? <span className="pub-at"> {arrivedAt(line.at)}</span> : null}
        </span>
      ) : line.kind === 'final' ? (
        // Tried no more (a proof ran out, or the release left it out): not „Kerfið reynir aftur“.
        <span className="pub-step">
          <Icon name="warning" />
          {t.library.publication.badgeProblem}
        </span>
      ) : (
        <span className="pub-step">
          <Icon name="warning" />
          {t.library.publication.notSeen}
        </span>
      )}
    </p>
  );
}
