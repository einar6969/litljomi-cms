import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { loadPhotoRequests, type PhotoRequest } from '../photo-requests';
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
