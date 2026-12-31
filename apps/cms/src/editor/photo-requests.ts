import type { Shape } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';

// The photo requests as the editor sees them (MD-10; architecture §8.1; 20270105100000_photo_request.sql). None says who
// made a request, and a link's key is nowhere to be read. Read with the editor's own session (RLS); each throws the
// database's code. While the switch is off they are empty.

export type PhotoRequest = {
  id: string;
  asked: string;
  shape: Shape | null;
  min_width: number | null;
  min_height: number | null;
  /** Days, `YYYY-MM-DD`. The last day is open to its end. */
  made_on: string;
  last_day: string;
  /** False once it was closed or its days are over: it is listed then for the files that wait. */
  open: boolean;
  waiting: number;
  places_left: number;
  /** The day the files that still wait are deleted; of an open one, if nobody closes it sooner. */
  deleted_on: string;
};

export type WaitingPhoto = {
  /** The place's, and the library file's when it is taken. */
  id: string;
  request_id: string;
  /** Both as they were given: they prove nothing. */
  file_name: string | null;
  sender_name: string;
  mime: string;
  bytes: number;
  /** As stored: a photo that is turned by its orientation has them the other way round, so the browser's are the ones to show. */
  width: number;
  height: number;
  waiting_since: string;
  /** Somebody is taking it now. */
  being_taken: boolean;
};

const REQUEST_COLUMNS = 'id, asked, shape, min_width, min_height, made_on, last_day, open, waiting, places_left, deleted_on';
const PHOTO_COLUMNS = 'id, request_id, file_name, sender_name, mime, bytes, width, height, waiting_since, being_taken';

/** The tenant's requests, ten at most: the open ones first, by the day they end. */
export async function loadPhotoRequests(client: SupabaseClient, tenantId: string): Promise<PhotoRequest[]> {
  const { data, error } = await client.from('photo_request_list').select(REQUEST_COLUMNS).eq('tenant_id', tenantId).order('open', { ascending: false }).order('last_day').order('id');
  if (error) throw new Error(`photo_request_list: ${error.code}`);
  return (data ?? []) as PhotoRequest[];
}

/** The files of a request that wait, 40 at most, in the order they came. */
export async function loadWaitingPhotos(client: SupabaseClient, tenantId: string, requestId: string): Promise<WaitingPhoto[]> {
  const { data, error } = await client.from('photo_inbox_list').select(PHOTO_COLUMNS).eq('tenant_id', tenantId).eq('request_id', requestId).order('waiting_since').order('id');
  if (error) throw new Error(`photo_inbox_list: ${error.code}`);
  return (data ?? []) as WaitingPhoto[];
}

/** How many files wait in the tenant, for „Bíður þín“. */
export async function countWaitingPhotos(client: SupabaseClient, tenantId: string): Promise<number> {
  const { data, error } = await client.from('photo_inbox_counts').select('waiting').eq('tenant_id', tenantId).maybeSingle();
  if (error) throw new Error(`photo_inbox_counts: ${error.code}`);
  return (data as { waiting: number } | null)?.waiting ?? 0;
}
