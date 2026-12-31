'use server';

import { z } from 'zod';
import { loadPhotoRequests, type PhotoRequest } from '@/editor/photo-requests';
import { authOrError, type ApiError } from '@/editor/server/entry-context';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';
import { newLinkKey } from '@/lib/link-key';
import { ASKED_MAX, MIN_SIDE_MAX, PLACES_MAX, SHAPES, type Shape } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import { declinePhotoAsEditor, takePhotoAsEditor, trayAddressesAsEditor, type DeclineResult, type TakeResult, type TrayFailure } from '@/privileged/inbox/tray-route';

// The photo request (MD-10; decision 120; architecture §8.1; 20270105100000_photo_request.sql). Every export is an
// endpoint any signed-in user can call with any arguments: each validates them, takes the tenant from the caller's
// own, and lets RLS and the `api` functions decide under the caller's session. What reaches the bucket of what was
// sent goes through one entry of the privileged zone. Nothing here publishes.

const base = { tenant: z.string().max(100), userId: z.uuid() };
const side = z.number().int().min(1).max(MIN_SIDE_MAX);

export type RequestFailure = TenantFailure | { ok: false; code: 'off' | 'too_many' | 'last_day' };
/** The tenant's requests after the change; null when the change was made and they could not be read after it. */
export type RequestsResult = { ok: true; requests: PhotoRequest[] | null } | RequestFailure;
/** With the link's key, this once: it is stored nowhere. `photoRequestAddress` makes the address of it. */
export type OpenedResult = { ok: true; id: string; key: string; requests: PhotoRequest[] | null } | RequestFailure;
export type AddressesResult = { ok: true; urls: Record<string, string> } | { ok: false; code: TrayFailure } | TenantFailure;

const CODES: Record<string, RequestFailure['code']> = {
  not_found: 'invalid',
  tenant_inactive: 'invalid',
  feature_off: 'off',
  too_many: 'too_many',
  last_day: 'last_day',
};

function refused(error: ApiError, status?: number): RequestFailure {
  const known = error.code === 'P0001' && Object.hasOwn(CODES, error.message ?? '') ? CODES[error.message!] : undefined;
  return { ok: false, code: known ?? authOrError({ error, status }) };
}

const after = (client: SupabaseClient, tenantId: string): Promise<PhotoRequest[] | null> => loadPhotoRequests(client, tenantId).catch(() => null);

const openArgs = z.strictObject({
  ...base,
  asked: z.string().trim().min(1).max(ASKED_MAX),
  /** `YYYY-MM-DD`, open to its end; null for the 14 days. */
  lastDay: z.iso.date().nullable(),
  shape: z.enum(SHAPES).nullable(),
  minWidth: side.nullable(),
  minHeight: side.nullable(),
});

/** A new request, and its link's key. */
export async function openPhotoRequestAction(input: {
  tenant: string;
  userId: string;
  asked: string;
  lastDay: string | null;
  shape: Shape | null;
  minWidth: number | null;
  minHeight: number | null;
}): Promise<OpenedResult> {
  const args = openArgs.safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, asked, lastDay, shape, minWidth, minHeight } = args.data;
  return inTenant<OpenedResult>(tenant, userId, async (client, { id }) => {
    const { key, hash } = newLinkKey();
    const { data, error, status } = await client.rpc('open_photo_request', {
      p_tenant_id: id,
      p_asked: asked,
      p_last_day: lastDay,
      p_shape: shape,
      p_min_width: minWidth,
      p_min_height: minHeight,
      p_key_hash: hash,
    });
    return error ? refused(error, status) : { ok: true, id: data as string, key, requests: await after(client, id) };
  });
}

/** Ends a request's link at once; one that is ended already is no error. What waits goes on waiting. */
export async function closePhotoRequestAction(input: { tenant: string; userId: string; requestId: string }): Promise<RequestsResult> {
  const args = z.strictObject({ ...base, requestId: z.uuid() }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, requestId } = args.data;
  return inTenant<RequestsResult>(tenant, userId, async (client, { id }) => {
    const { error, status } = await client.rpc('close_photo_request', { p_request_id: requestId });
    return error ? refused(error, status) : { ok: true, requests: await after(client, id) };
  });
}

/** An address for each of these files that waits, by its id, good for five minutes; one that doesn't wait is left out. */
export async function photoAddressesAction(input: { tenant: string; userId: string; placeIds: string[] }): Promise<AddressesResult> {
  const args = z.strictObject({ ...base, placeIds: z.array(z.uuid()).min(1).max(PLACES_MAX) }).safeParse(input);
  return args.success ? trayAddressesAsEditor(args.data, args.data.placeIds) : { ok: false, code: 'invalid' };
}

const placeArgs = z.strictObject({ ...base, placeId: z.uuid() });

/** „Taka í safn“. One the library has already, by an earlier attempt or another editor, is no error. */
export async function takePhotoAction(input: { tenant: string; userId: string; placeId: string }): Promise<TakeResult | TenantFailure> {
  const args = placeArgs.safeParse(input);
  return args.success ? takePhotoAsEditor(args.data, args.data.placeId) : { ok: false, code: 'invalid' };
}

/** „Hafna“. The file is deleted at once, and nothing brings it back. */
export async function declinePhotoAction(input: { tenant: string; userId: string; placeId: string }): Promise<DeclineResult | TenantFailure> {
  const args = placeArgs.safeParse(input);
  return args.success ? declinePhotoAsEditor(args.data, args.data.placeId) : { ok: false, code: 'invalid' };
}
