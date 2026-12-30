import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { tenantPeople, type PeopleAnswer } from './editors';

export type { PeopleAnswer, Person } from './editors';

/**
 * The entry for the names of the tenant's people (the start page's, and since decision 117.1 those on notes,
 * on a last change and of who has an entry open), which only the start page, its route for older activity and
 * the pages of a type and an entry may import from outside privileged/ (eslint.config.mjs). Apart from
 * editors-route.ts, so that they can't reach the editors' addresses or the invitations themselves:
 * they get names and a count.
 */
export const tenantPeopleAsEditor = async (slug: string): Promise<PeopleAnswer> =>
  tenantPeople({ editor: await createEditorClient(), admin: createAdminClient }, slug);
