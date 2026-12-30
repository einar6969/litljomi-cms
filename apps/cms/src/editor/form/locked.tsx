'use client';

import { createContext, useContext, type ReactNode } from 'react';

const LockedContext = createContext(false);

/** For what a disabled `fieldset` doesn't hold back by itself: a text's editor, a file dropped on a picture, an item dragged in a list, and a list that opens. */
export const useLocked = (): boolean => useContext(LockedContext);

/**
 * A field's control while a time is set for the draft to be published: it is read, and nothing changes it until then
 * (§6.1). Always there, so that a field keeps its state as the lock comes and goes; it takes no room (entry.css).
 */
export function Locked({ locked, children }: { locked: boolean; children: ReactNode }) {
  return (
    <fieldset className="as-one" disabled={locked}>
      <LockedContext value={locked}>{children}</LockedContext>
    </fieldset>
  );
}

/** A picture's alt text beside it while the form is locked: the panel that holds it can't be opened then. */
export function LockedAlt({ alt }: { alt: string | undefined }) {
  const text = alt?.trim();
  return useLocked() && text ? <p className="help pic-read">{text}</p> : null;
}
