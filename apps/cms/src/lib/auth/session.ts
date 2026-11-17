import 'server-only';
import { redirect } from 'next/navigation';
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

/** The signed-in editor as Supabase Auth verifies them: the user ID and the account's address. */
export type SignedInUser = { id: string; email: string };

/**
 * As `requireUserId`, with the account's address, for the pages that show who is signed in (the
 * sidebar's account entry and the account page).
 */
export async function requireUser(client: SupabaseClient): Promise<SignedInUser> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect('/login');
  return { id: data.user.id, email: data.user.email ?? '' };
}
