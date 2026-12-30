import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { Read } from '../overview';
import { LISTED } from '../people';
import { SCHEDULE_COLUMNS, scheduleOf, type Schedule, type ScheduleRow } from '../publish/schedule';
import { withEntries, type WithEntry } from './people';
import { rows } from './tenant-overview';

// The times that wait (20270102100000_timed_withdrawal.sql; decision 113.1), read with the editor's own session:
// RLS decides the rows, and every read is scoped to the tenant besides.

type Row = ScheduleRow & { entry_id: string };

/** The time that waits for this entry, null for none, and 'unread' when it could not be read: the page says so. */
export async function readSchedule(client: SupabaseClient, tenantId: string, entryId: string): Promise<Schedule | null | 'unread'> {
  const read = await rows<ScheduleRow>(client.from('entry_schedule_list').select(SCHEDULE_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).eq('action', 'unpublish').limit(1));
  if (!read.ok) return 'unread';
  const row = read.value[0];
  return row ? scheduleOf(row) : null;
}

export type Agenda = Read<WithEntry<Row>[]>;

/** What waits in the tenant, the soonest first, `LISTED` at most, each beside its entry. */
export const readAgenda = async (client: SupabaseClient, tenantId: string): Promise<Agenda> =>
  withEntries(client, tenantId, await rows<Row>(client.from('entry_schedule_list').select(`entry_id, ${SCHEDULE_COLUMNS}`).eq('tenant_id', tenantId).eq('action', 'unpublish').order('due_at').order('entry_id').limit(LISTED)));
