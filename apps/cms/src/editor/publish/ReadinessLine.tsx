'use client';

import { useId, useState } from 'react';
import { Icon } from '@/ui/Icon';
import { goToField } from '../form/go-to-field';
import { readinessLine, type Readiness } from './readiness';

type Props = {
  readiness: Readiness;
  /** Called before the form is gone to: what stands over it (the „Birting“ panel) closes first. */
  leave?: () => void;
  /**
   * Where it stands: with what the bar has to say (the column, or an introduction's frame), under the
   * bar where the bar is over the form, or in the „Birting“ panel.
   */
  place?: 'strip' | 'under' | 'sheet';
  /** Whether the list is open, where the form holds it: the line has two places, and a window that changes width shows the other. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * The readiness line (WR-05): one quiet sentence, „3 atriði vantar til að birta“, that opens to the
 * gaps by name, each a link that brings its field into view, opens its list item and puts the focus
 * in it, as a refusal's links do (`goToField`). It informs and blocks nothing: „Birta“ is as it was.
 * Not a status region: it changes with every save, and the save line is the page's one status.
 */
export function ReadinessLine({ readiness, leave, place = 'strip', open: held, onOpenChange }: Props) {
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const id = useId();
  return (
    <div className="ready" data-place={place} data-testid={place === 'under' ? 'readiness-under' : 'readiness'}>
      <button type="button" id={`${id}-sum`} className="lnk ready-sum" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {readinessLine(readiness)}
        <Icon name={open ? 'chevronUp' : 'chevronDown'} />
      </button>
      <ul id={id} className="ready-list" hidden={!open} aria-labelledby={`${id}-sum`}>
        {readiness.gaps.map((gap) => (
          <li key={gap.id}>
            <a
              href={`#field-${gap.key}`}
              className="ready-link"
              onClick={(e) => {
                e.preventDefault();
                leave?.();
                goToField(gap);
              }}
            >
              {gap.name}
              <Icon name="arrowRight" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
