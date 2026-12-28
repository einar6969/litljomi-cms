import { t } from '@/i18n/is';

/**
 * The browser title of every page: `{page} | Vefstjórn` (Einar, 2026-12-28), the page's name as its
 * heading has it, and never the tenant's. The name is put in as written, whatever it holds.
 */
export const pageTitle = (page: string): string => t.app.pageTitle.replace('{page}', () => page);

/** An entry's name where it is shown: its title, or „Án titils“ for one without. */
export const entryName = (title: unknown): string => (typeof title === 'string' && title.trim() !== '' ? title : t.entries.untitled);
