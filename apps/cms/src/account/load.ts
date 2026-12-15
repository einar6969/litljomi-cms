import 'server-only';
import { requireUser } from '@/lib/auth/session';
import type { SupabaseClient } from '@/lib/supabase/types';

/** What the account page shows of the signed-in account: its address, its name (null without one) and whether it has an authenticator. */
export type Account = { email: string; name: string | null; hasAuthenticator: boolean };

/**
 * The signed-in account for the account page: its address and name as Auth verifies them (a redirect to the
 * sign-in page without a session), and whether it has a verified TOTP factor, which Auth reads for
 * the session's own token: `nextLevel` is `aal2` exactly then. A failure there is thrown with its
 * code, never read as "no authenticator" (as app/auth/password/page.tsx).
 */
export async function loadAccount(client: SupabaseClient): Promise<Account> {
  const { email, name } = await requireUser(client);
  const { data: session } = await client.auth.getSession();
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(session.session?.access_token);
  if (error) throw new Error(`assurance level: ${error.code}`);
  return { email, name, hasAuthenticator: data.nextLevel === 'aal2' };
}
