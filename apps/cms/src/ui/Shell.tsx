'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

type ShellState = { open: () => void; close: () => void; menuButton: RefObject<HTMLButtonElement | null> };

const ShellContext = createContext<ShellState>({ open: () => undefined, close: () => undefined, menuButton: { current: null } });

/** Opens and closes the drawer from anything inside the shell. */
export const useShell = () => useContext(ShellContext);

/**
 * The app's frame: a sidebar and the work area. There is one sidebar in the page: from 1024 px up
 * it stands beside the work, below that it is a drawer. Esc and a new page close the drawer.
 */
export function Shell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  // True for the drawer's closing slide only (app/styles): crossing 1024 px changes it at once.
  const [isClosing, setIsClosing] = useState(false);
  const pathname = usePathname();
  const menuButton = useRef<HTMLButtonElement>(null);
  const state = useMemo(() => ({ open: () => setIsOpen(true), close: () => setIsOpen(false), menuButton }), []);

  useEffect(() => setIsOpen(false), [pathname]);
  // When the drawer closes with focus left inside it, or lost to <body> because the control that held
  // it just went hidden, the menu button that opened it takes focus.
  const wasOpen = useRef(false);
  useEffect(() => {
    const closed = wasOpen.current && !isOpen;
    wasOpen.current = isOpen;
    if (!closed) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('aside.side')) menuButton.current?.focus();
    setIsClosing(true);
    const done = setTimeout(() => setIsClosing(false), 200);
    return () => clearTimeout(done);
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  return (
    <ShellContext.Provider value={state}>
      <div className={isOpen ? 'app app-ed is-open' : isClosing ? 'app app-ed is-closing' : 'app app-ed'}>
        {sidebar}
        <div className="scrim" aria-hidden="true" onClick={state.close} />
        <div className="work">{children}</div>
      </div>
    </ShellContext.Provider>
  );
}
