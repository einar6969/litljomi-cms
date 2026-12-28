import 'server-only';
import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { consoleAccess, type ConsoleAccess } from '@/lib/console-access';
import { pageTitle } from '@/lib/page-title';

/**
 * `generateMetadata` for a console page. Its title says no more than the page does: for anyone who is
 * not a platform admin it is the 404's, and `page` is asked nothing. `null` from `page` is a 404 too.
 */
export async function consoleMetadata(page: (access: Exclude<ConsoleAccess, 'none'>) => string | null | Promise<string | null>): Promise<Metadata> {
  const access = await consoleAccess();
  const name = access === 'none' ? null : await page(access);
  return { title: pageTitle(name ?? t.notFound.title) };
}
