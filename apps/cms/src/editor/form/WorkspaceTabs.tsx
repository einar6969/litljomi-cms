'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Icon } from '@/ui/Icon';
import type { Publication } from '../publish/use-publication';
import { unsavedStore } from '../unsaved';
import { hasUnpublished, WORKSPACE_COLUMNS, withStatuses, type Workspace, type WorkspacePage, type WorkspaceRow } from '../workspace';
import { FormLink } from './leaving';

type Read = (tenantId: string, types: readonly string[]) => Promise<WorkspaceRow[] | null>;

/** The statuses of a workspace's entries, with the editor's own session (RLS); null when they can't be read. */
const readStatuses: Read = async (tenantId, types) => {
  const { data, error } = await createBrowserEditorClient().from('entry_list').select(WORKSPACE_COLUMNS).eq('tenant_id', tenantId).in('type', [...types]).is('archived_at', null);
  return error ? null : ((data ?? []) as WorkspaceRow[]);
};

/**
 * The other pages of the workspace as they are now: as the server read them, read again when the
 * editor comes back to the browser tab and once this page's own publication has been confirmed, so
 * what is said of them then is not from before. A read that fails keeps what is shown.
 */
export function useWorkspacePages({ workspace, tenantId, live, read = readStatuses }: { workspace: Workspace | null; tenantId: string; live: boolean; read?: Read }): WorkspacePage[] {
  const [pages, setPages] = useState<WorkspacePage[]>(workspace?.pages ?? []);
  const refresh = useCallback(() => {
    if (workspace === null) return;
    read(tenantId, workspace.pages.map((page) => page.type))
      .then((rows) => rows && setPages(withStatuses(workspace.pages, rows)))
      .catch(() => undefined);
  }, [workspace, tenantId, read]);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [refresh]);
  useEffect(() => {
    if (live) refresh();
  }, [live, refresh]);
  return pages;
}

type TabsProps = {
  label: string;
  pages: readonly WorkspacePage[];
  /** The type whose form this is. */
  current: string;
  /** Whether this form's own entry has content that is not on the site. */
  unpublished: boolean;
  userId: string;
};

/**
 * A workspace's tabs, under the bar's row: one link per page, saying in words which of them has changes
 * that are not on the site, and which has changes that are only in this browser tab (a save that did
 * not go through). Links, not a tab list: each page has its own address.
 */
export function WorkspaceTabs({ label, pages, current, unpublished, userId }: TabsProps) {
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const store = unsavedStore(userId);
    setUnsaved(new Set(pages.filter((page) => page.type !== current && page.entryId !== null && store.read(page.entryId) !== null).map((page) => page.type)));
  }, [pages, current, userId]);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = nav.current;
    const tab = box?.querySelector<HTMLElement>('[aria-current]');
    if (box && tab && tab.offsetLeft + tab.offsetWidth > box.clientWidth) box.scrollLeft = tab.offsetLeft + tab.offsetWidth - box.clientWidth;
  }, []);
  return (
    <nav ref={nav} className="tabs bar-tabs" aria-label={label}>
      <ul>
        {pages.map((page) => {
          const here = page.type === current;
          const note = unsaved.has(page.type) ? t.editor.workspace.unsaved : (here ? unpublished : hasUnpublished(page)) ? t.editor.workspace.unpublished : null;
          const inner = (
            <>
              {page.label}
              {note ? (
                <>
                  {' '}
                  <span className="tab-note" data-tone={unsaved.has(page.type) ? 'error' : undefined}>
                    <span className="dot" aria-hidden="true" />
                    {note}
                  </span>
                </>
              ) : null}
            </>
          );
          return (
            <li key={page.type}>
              <FormLink href={page.href} className="tab" aria-current={here ? 'page' : undefined} onClick={here ? (e) => e.preventDefault() : undefined}>
                {inner}
              </FormLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Said under the bar once this page is confirmed on the site (`publication.check`, so never before its
 * proof) while others still wait: what went out, by name, and where there are changes that did not.
 */
export function OthersWait({ pages, current, publication }: { pages: readonly WorkspacePage[]; current: string; publication: Publication }) {
  const here = pages.find((page) => page.type === current);
  const waiting = pages.filter((page) => page.type !== current && hasUnpublished(page));
  const said = publication.check === 'draw' && here !== undefined && waiting.length > 0;
  return (
    <div className="bar-others" aria-live="polite" data-testid="others-wait">
      {said ? (
        <p>
          <Icon name="info" />
          <span>
            {here.words.published} {t.editor.workspace.othersWait}{' '}
            {waiting.map((page, i) => (
              <Fragment key={page.type}>
                {i === 0 ? '' : i === waiting.length - 1 ? ` ${t.editor.workspace.and} ` : ', '}
                <FormLink href={page.href}>{page.words.within}</FormLink>
              </Fragment>
            ))}
            .
          </span>
        </p>
      ) : null}
    </div>
  );
}
