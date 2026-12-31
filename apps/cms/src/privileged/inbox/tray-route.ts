import 'server-only';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';
import { createAdminClient } from '../admin-client';
import { declinePhoto, takePhoto, trayAddresses, type DeclineResult, type TakeResult, type TrayFailure } from './tray';

export type { DeclineResult, TakeResult, TrayFailure } from './tray';

/**
 * The entry for the photo request's server actions (`app/(editor)/t/[tenant]/photo-actions.ts`), the only
 * file outside privileged/ that may import it. Each verifies the session with Auth and resolves the active
 * tenant with it (`inTenant`) before anything of ./tray.ts runs, which asks for the place with that session
 * and makes the secret-key client only then.
 */
type Asked = { tenant: string; userId: string };

export const trayAddressesAsEditor = ({ tenant, userId }: Asked, placeIds: readonly string[]): Promise<{ ok: true; urls: Record<string, string> } | { ok: false; code: TrayFailure } | TenantFailure> =>
  inTenant(tenant, userId, (editor, on) => trayAddresses({ editor, admin: createAdminClient }, on, placeIds));

export const takePhotoAsEditor = ({ tenant, userId }: Asked, placeId: string): Promise<TakeResult | TenantFailure> =>
  inTenant<TakeResult>(tenant, userId, (editor, on) => takePhoto({ editor, admin: createAdminClient }, on, placeId));

export const declinePhotoAsEditor = ({ tenant, userId }: Asked, placeId: string): Promise<DeclineResult | TenantFailure> =>
  inTenant<DeclineResult>(tenant, userId, (editor, on) => declinePhoto({ editor, admin: createAdminClient }, on, placeId));
