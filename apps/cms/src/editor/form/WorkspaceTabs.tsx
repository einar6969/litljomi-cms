'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Icon } from '@/ui/Icon';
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
 * The pages of the workspace as they are now: as the server read them, and read again as the form opens
 * (the browser's Back brings a page as it was when it was left), when the editor comes back to the
 * browser tab, and once this page's own publication has been confirmed. The newest read wins; one that
 * fails keeps what is shown. `afterLive`: the read made after that confirmation has answered, so what
 * is said of the others then is not from before it.
 */
export function useWorkspacePages({ workspace, tenantId, live, read = readStatuses }: { workspace: Workspace | null; tenantId: string; live: boolean; read?: Read }): { pages: WorkspacePage[]; afterLive: boolean } {
  const [pages, setPages] = useState<WorkspacePage[]>(workspace?.pages ?? []);
  const [afterLive, setAfterLive] = useState(false);
  const newest = useRef(0);
  const refresh = useCallback(async () => {
    if (workspace === null) return false;
    const mine = (newest.current += 1);
    const rows = await read(tenantId, workspace.pages.map((page) => page.type)).catch(() => null);
    if (rows !== null && mine === newest.current) setPages(withStatuses(workspace.pages, rows));
    return rows !== null;
  }, [workspace, tenantId, read]);
  useEffect(() => {
    void refresh();
    const look = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [refresh]);
  useEffect(() => {
    setAfterLive(false);
    if (!live) return;
    let here = true;
    void refresh().then((answered) => here && setAfterLive(answered));
    return () => {
      here = false;
    };
  }, [live, refresh]);
  return { pages, afterLive };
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
 * Said under the bar once this page has seen its own publication confirmed on the site (`live`, so never
 * before its proof) while others still wait: what went out, by name, and where there are changes that did not.
 */
export function OthersWait({ pages, current, live }: { pages: readonly WorkspacePage[]; current: string; live: boolean }) {
  const here = pages.find((page) => page.type === current);
  const waiting = pages.filter((page) => page.type !== current && hasUnpublished(page));
  const said = live && here !== undefined && waiting.length > 0;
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
