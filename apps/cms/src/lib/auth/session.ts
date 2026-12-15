import 'server-only';
import { accountNameOf } from '@litljomi/cms-schema';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createEditorClient } from '../supabase/server';
import type { SupabaseClient } from '../supabase/types';

/**
 * The signed-in editor's user ID, verified by Supabase Auth; otherwise a redirect to the sign-in
 * page. Editor pages call this even though the proxy already redirects, so a page never relies on
 * the proxy's matcher alone.
 */
export async function requireUserId(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect('/login');
  return data.user.id;
}

/**
 * The signed-in editor as Supabase Auth verifies them: the user ID, the account's address, and its
 * name (`user_metadata.full_name` through `accountNameOf`), null when it has none. The name is the
 * account's own presentation data, which it can write itself: shown, never read for access.
 */
export type SignedInUser = { id: string; email: string; name: string | null };

/**
 * As `requireUserId`, with the account's address and name, for the pages that show who is signed in
 * (the sidebar's account entry, the start page's greeting and the account page). Auth answers it
 * (getUser), so a name just changed shows on the next render.
 */
export async function requireUser(client: SupabaseClient): Promise<SignedInUser> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect('/login');
  return { id: data.user.id, email: data.user.email ?? '', name: accountNameOf(data.user.user_metadata) };
}

/**
 * `requireUser` once per request, for a layout and the page under it, which render in parallel and
 * both show who is signed in (the tenant's sidebar and its start page's greeting).
 */
export const currentUser = cache(async (): Promise<SignedInUser> => requireUser(await createEditorClient()));
