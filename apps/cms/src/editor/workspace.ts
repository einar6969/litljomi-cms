import type { WorkspaceItem } from '@litljomi/cms-schema';

/** A page of a workspace as its tabs show it: its entry, once it has one, and that entry's status. */
export type WorkspacePage = Pick<WorkspaceItem, 'type' | 'label' | 'words'> & { href: string; entryId: string | null; status: string | null };

export type Workspace = { label: string; pages: WorkspacePage[] };

export type WorkspaceRow = { id: string; type: string; status: string };

/** The columns of `api.entry_list` the tabs read. */
export const WORKSPACE_COLUMNS = 'id, type, status';

/** The pages with their entries' statuses as just read; a type the read did not return has no entry. */
export const withStatuses = (pages: readonly WorkspacePage[], rows: readonly WorkspaceRow[]): WorkspacePage[] =>
  pages.map((page) => {
    const row = rows.find((r) => r.type === page.type);
    return { ...page, entryId: row?.id ?? null, status: row?.status ?? null };
  });

/** Whether the page has content that is not on the site: changed since it was published, or never published. */
export const hasUnpublished = (page: Pick<WorkspacePage, 'status'>): boolean => page.status === 'changed' || page.status === 'draft';
