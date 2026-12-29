'use client';

import Link from 'next/link';
import { createContext, useContext, type ReactNode } from 'react';
import type { HelpTopic } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';
import { Icon } from './Icon';

// The address of the tenant's help page (`/t/<tenant>/help`, SV-02), or null where there is none to
// lead to: outside a tenant, and in a suspended one, whose pages are closed. The tenant's layout
// provides it, so a link needs no tenant handed to it and is not there where it would lead nowhere.
const HelpPageContext = createContext<string | null>(null);

export function HelpPageProvider({ href, children }: { href: string | null; children: ReactNode }) {
  return <HelpPageContext.Provider value={href}>{children}</HelpPageContext.Provider>;
}

/** The tenant's help page, at a task's anchor when one is named; null where there is no help page. */
export function useHelpHref(topic?: HelpTopic): string | null {
  const page = useContext(HelpPageContext);
  if (page === null) return null;
  return topic ? `${page}#${topic}` : page;
}

/**
 * The quiet way from a screen to the task it concerns on the help page: one word, „Leiðbeiningar“,
 * set as a link in the line it stands in. `newTab` where leaving would take the editor from work in
 * hand (an entry, a panel over it): the page then opens beside it, and the link says so.
 */
export function HelpLink({ topic, newTab = false }: { topic: HelpTopic; newTab?: boolean }) {
  const href = useHelpHref(topic);
  if (href === null) return null;
  if (newTab) {
    return (
      <a href={href} target="_blank" rel="noopener" className="help-link" aria-label={t.help.linkNewTab} data-help={topic}>
        {t.help.link}
        <Icon name="arrowUpRight" />
      </a>
    );
  }
  return (
    <Link href={href} prefetch={false} className="help-link" data-help={topic}>
      {t.help.link}
    </Link>
  );
}

/**
 * The help dialog's way to the help page (ui/HelpDialog). The dialog belongs to the sidebar, which
 * stays through the navigation, so following the link closes the dialog it stands in: the native
 * `close` is the dialog's own way out, which gives the focus back and unmounts it (ui/Dialog). A lock on
 * the dialog does not stop that `close`, so while a request is on its way (`held`) the link leads nowhere.
 */
export function HelpPageLink({ held = false }: { held?: boolean }) {
  const href = useHelpHref();
  if (href === null) return null;
  return (
    <p className="help-guide">
      <Link
        href={href}
        prefetch={false}
        className="help-link"
        data-testid="help-guide"
        aria-disabled={held || undefined}
        onClick={(event) => {
          if (held) {
            event.preventDefault();
            return;
          }
          const dialog = event.currentTarget.closest('dialog');
          if (dialog && typeof dialog.close === 'function') dialog.close();
        }}
      >
        {t.help.guide}
        <Icon name="arrowRight" />
      </Link>
    </p>
  );
}
