import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { tenantPeople, type PeopleAnswer } from './editors';

export type { PeopleAnswer, Person } from './editors';

/**
 * The entry for the start page's names (the timeline's and „Ritstjórar“), the only file outside
 * privileged/ that may import it (eslint.config.mjs). Apart from editors-route.ts, so that the start
 * page can't reach the editors' addresses or the invitations themselves: it gets names and a count.
 */
export const tenantPeopleAsEditor = async (slug: string): Promise<PeopleAnswer> =>
  tenantPeople({ editor: await createEditorClient(), admin: createAdminClient }, slug);
