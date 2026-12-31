// What the photo request's two integration files share: a tenant of their own with the switch on, two editors and one who is
// neither, the sender's three routes called as the page calls them, and a clock that is moved by moving the rows.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient as AnyClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { editorApiClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { newLinkKey } from '@/lib/link-key';
import type { PhotoArrival, PhotoPlace } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { createAdminClient } from '../../admin-client';
import { handleRequestArrived, handleRequestOpen, handleRequestPlace, type SenderDeps } from '../sender';
import { clearInbox, judgeUnreported, tendRequests } from '../tend';

export const ORIGIN = 'http://cms.local';
export const JPEG = new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: '#c87828' } }).jpeg().toBuffer());
export const HTML = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

const tenants: string[] = [];
const call = async <T>(c: AnyClient, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await c.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
};
const operator = <T>(fn: string, args: Record<string, unknown>) => call<T>(secretClient(), fn, args);

export type Editors = { a: SupabaseClient; b: SupabaseClient; stranger: SupabaseClient };
export const signIn = async (): Promise<Editors> => ({ a: await editorApiClient('editor_demo'), b: await editorApiClient('editor_labak'), stranger: await editorApiClient('outsider') });

export const setSwitch = (tenant: string, on: boolean) =>
  ownerQuery(on ? `insert into cms.feature_switches (feature, tenant_id) values ('photo_request', $1) on conflict do nothing` : `delete from cms.feature_switches where feature = 'photo_request' and tenant_id = $1`, [tenant]);
export const setStatus = (tenant: string, status: 'active' | 'suspended') => operator('admin_set_tenant_status', { p_tenant_id: tenant, p_status: status });

export async function newTenant(): Promise<MyTenant> {
  const slug = `pr-${randomUUID().slice(0, 8)}`;
  const name = `Vefur ${slug}`;
  const id = await operator<string>('admin_create_tenant', { p_slug: slug, p_name: name });
  tenants.push(id);
  for (const who of ['editor_demo', 'editor_labak'] as const) await operator('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS[who].id });
  await setSwitch(id, true);
  return { id, slug, name, status: 'active' };
}

/** Every tenant made here loses its switch, its requests and its files in the bucket, and its editors. */
export async function forgetTenants(): Promise<void> {
  await ownerQuery(`delete from cms.feature_switches where feature = 'photo_request' and tenant_id = any($1::uuid[])`, [tenants]);
  await ownerQuery('delete from cms.photo_requests where tenant_id = any($1::uuid[])', [tenants]);
  await clearInbox(createAdminClient());
  for (const id of tenants) await setStatus(id, 'suspended');
  await ownerQuery('delete from cms.memberships where tenant_id = any($1::uuid[])', [tenants]);
}

export type Link = { id: string; key: string };
export async function openRequest(editor: SupabaseClient, tenant: string): Promise<Link> {
  const { key, hash } = newLinkKey();
  const { data, error } = await editor.rpc('open_photo_request', { p_tenant_id: tenant, p_asked: 'Þrjár myndir', p_last_day: null, p_shape: null, p_min_width: null, p_min_height: null, p_key_hash: hash });
  if (error) throw new Error(error.message);
  return { id: data as string, key };
}

export type Said<T = Record<string, unknown>> = { status: number; body: T };
const post = async <T>(handler: (req: Request, d: () => SenderDeps) => Promise<Response>, body: object, admin: SupabaseClient): Promise<Said<T>> => {
  const res = await handler(new Request(`${ORIGIN}/api/photo-request/x`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) }), () => ({ admin }));
  return { status: res.status, body: (await res.json()) as T };
};
/** The page of somebody with the link. */
export const sender = (admin: SupabaseClient = createAdminClient()) => ({
  open: (key: string) => post(handleRequestOpen, { key }, admin),
  place: (key: string, place?: string, name = 'Jóna') => post<PhotoPlace & { error?: string }>(handleRequestPlace, { key, name, file: { name: 'IMG_1.jpg', type: 'image/jpeg', size: JPEG.byteLength }, ...(place && { place }) }, admin),
  arrived: (key: string, place: string) => post<PhotoArrival & { error?: string }>(handleRequestArrived, { key, place }, admin),
});

/** As the page puts a file: the address, the bytes and their type, and nothing of a session. */
export const put = (url: string, bytes: Uint8Array = JPEG, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg', ...headers }, body: Uint8Array.from(bytes) });

/** A file that waits: placed, sent and judged. Its place's id. */
export async function sendPhoto(key: string, bytes: Uint8Array = JPEG): Promise<string> {
  const { body } = await sender().place(key);
  await put(body.url!, bytes);
  await sender().arrived(key, body.place);
  return body.place;
}

/** Everything of the tenant's requests happened this much earlier. */
export const pass = (tenant: string, time: string) =>
  ownerQuery(`do $$ begin
    alter table cms.photo_requests disable trigger user;
    alter table cms.photo_request_places disable trigger user;
    update cms.photo_requests set made_at = made_at - interval '${time}', ends_at = ends_at - interval '${time}', closed_at = closed_at - interval '${time}' where tenant_id = '${tenant}';
    update cms.photo_request_places set addressed_at = addressed_at - interval '${time}', judging_until = judging_until - interval '${time}',
      waiting_since = waiting_since - interval '${time}', taking_until = taking_until - interval '${time}' where tenant_id = '${tenant}';
    alter table cms.photo_requests enable trigger user;
    alter table cms.photo_request_places enable trigger user;
  end $$`);

/** The sweep's step, as sweep.ts runs it. */
export async function sweep(admin: SupabaseClient = createAdminClient()): Promise<void> {
  await tendRequests(admin);
  await judgeUnreported(admin);
  await clearInbox(admin);
}

export type PlaceRow = { id: string; request_id: string; path: string; state: 'reserved' | 'waiting' | 'settled'; outcome: string | null; judgings: number; file_name: string | null; sender_name: string | null };
export const placesOf = (tenant: string) => ownerQuery<PlaceRow>('select id, request_id, path, state, outcome, judgings, file_name, sender_name from cms.photo_request_places where tenant_id = $1 order by id', [tenant]);
export const objectsOf = async (bucket: string, tenant: string) => (await ownerQuery<{ name: string }>('select name from storage.objects where bucket_id = $1 and name like $2 order by name', [bucket, `${tenant}/%`])).map((o) => o.name);
export const assetsOf = async (tenant: string) => (await ownerQuery<{ id: string }>('select id from cms.assets where tenant_id = $1 order by id', [tenant])).map((a) => a.id);

/** A client whose process ends at a step: that call, or everything after it, never answers. Nothing after it reaches the stack. */
export function cut(editor: SupabaseClient, step: string, when: 'before' | 'after'): SupabaseClient {
  let dead = false;
  const through = async <T>(name: string, call: () => PromiseLike<T>): Promise<T> => {
    if (dead || (name === step && when === 'before')) {
      dead = true;
      throw new Error('cut short');
    }
    const answer = await call();
    if (name === step) {
      dead = true;
      throw new Error('cut short');
    }
    return answer;
  };
  return {
    rpc: (fn: string, args: Record<string, unknown>) => through(fn, () => editor.rpc(fn, args)),
    from: (view: string) => editor.from(view),
    storage: {
      from: (bucket: string) => {
        const real = editor.storage.from(bucket);
        return { upload: (...args: Parameters<typeof real.upload>) => through('upload', () => real.upload(...args)), download: (path: string) => through('download', () => real.download(path)) };
      },
    },
  } as unknown as SupabaseClient;
}
