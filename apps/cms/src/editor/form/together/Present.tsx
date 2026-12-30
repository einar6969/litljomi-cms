'use client';

import type { ReactNode } from 'react';
import { InfoTip } from '@/ui/InfoTip';
import { Avatar } from '../../home/Avatar';
import type { Named } from '../../people';
import { presentLine } from './use-together';

/** Faces beside the sentence: it has all the names. */
const FACES = 3;

const Face = ({ who }: { who: Named }) => (
  <span className="here-av">
    <Avatar who={who} />
  </span>
);

/**
 * Who else has the entry open (PP-06): the sentence at the end of the way back's row where an entry has its column,
 * and a face in the bar everywhere else, whose press shows the sentence (notes.css says which). Each has a place of
 * its own, so nothing moves as they come and go. What is heard is one line that is always there, polite, and never
 * the page's status, which is the save line.
 */
export function present(who: readonly Named[]): { line: ReactNode; face: ReactNode } {
  const words = presentLine(who);
  return {
    line: (
      <>
        <span className="sr-only" aria-live="polite" data-testid="here">
          {words}
        </span>
        {words ? (
          <span className="here-line" aria-hidden="true">
            {who.slice(0, FACES).map((one, i) => (
              <Face key={i} who={one} />
            ))}
            <span className="here-words">{words}</span>
          </span>
        ) : null}
      </>
    ),
    face: words ? (
      <span className="here-face">
        <InfoTip label={words} face={<Face who={who[0]!} />}>
          {words}
        </InfoTip>
      </span>
    ) : null,
  };
}
