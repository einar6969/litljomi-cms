import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { countWaitingPhotos, loadPhotoRequests, loadWaitingPhotos, type PhotoRequest, type WaitingPhoto } from '../photo-requests';
import { featureEnabled } from './feature-switch';

/** Whether the tenant may ask for photos: the switch alone. A read that fails is no. */
export const asksForPhotos = (client: SupabaseClient, tenantId: string): Promise<boolean> => featureEnabled(client, 'photo_request', tenantId);

/** The tenant's requests for a page; 'unread' when they could not be read, which the page says. Undefined where the switch is off. */
export async function readPhotoRequests(client: SupabaseClient, tenantId: string): Promise<{ offered: boolean; requests?: PhotoRequest[] | 'unread' }> {
  if (!(await asksForPhotos(client, tenantId))) return { offered: false };
  try {
    return { offered: true, requests: await loadPhotoRequests(client, tenantId) };
  } catch (error) {
    console.error('[editor] the photo requests could not be read:', error instanceof Error ? error.message : 'unknown error');
    return { offered: true, requests: 'unread' };
  }
}

/** The requests with the photos that wait in each; the photos null where they could not be read. */
export const readTrays = (client: SupabaseClient, tenantId: string, requests: readonly PhotoRequest[]): Promise<{ request: PhotoRequest; photos: WaitingPhoto[] | null }[]> =>
  Promise.all(
    requests.map(async (request) => ({
      request,
      photos: await loadWaitingPhotos(client, tenantId, request.id).catch((error: unknown) => {
        console.error('[editor] the photos of a request could not be read:', error instanceof Error ? error.message : 'unknown error');
        return null;
      }),
    })),
  );

/** How many photos wait, for the start page: whether the tenant asks for photos at all, and null where they could not be counted. */
export async function readWaitingPhotos(client: SupabaseClient, tenantId: string): Promise<{ offered: boolean; waiting: number | null }> {
  if (!(await asksForPhotos(client, tenantId))) return { offered: false, waiting: 0 };
  return { offered: true, waiting: await countWaitingPhotos(client, tenantId).catch(() => null) };
}
