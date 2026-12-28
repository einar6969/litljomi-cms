import { accountNameOf } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
// Imported here, on the server, so that `signOut` is registered on this route (a client import
// registers only the actions it names; login/page.tsx).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { AuthFrame } from '@/ui/AuthFrame';
import { KeepSessionFresh } from '@/ui/KeepSessionFresh';
import { SignOutForm } from '@/ui/SignOutForm';
import { SetPasswordForm } from './SetPasswordForm';
import { readPasswordStep } from './step';

export const metadata: Metadata = { title: pageTitle(t.password.title) };

/**
 * The set-password page (spec §4.4; PW-03): where an invitation or a reset link lands, before any
 * other page (the proxy sends every other page here while the step lasts; lib/auth/password-step.ts).
 * It names the account the link signed in to and asks for its password. Without a session it sends
 * the visitor to sign in; without the step for this session, home: it is not a page for changing a
 * password at will.
 *
 * After an invitation it also asks for the account's name (`user_metadata.full_name`), which the
 * same call to Auth saves with the password; after a reset it does not (the step says which).
 *
 * It offers the sign-out too (S29): someone who opened the link on a shared computer can end the
 * session without setting a password. Signing out also ends the step.
 *
 * The browser keeps the session fresh while the page is open (R7), as on the other signed-in pages.
 *
 * Auth sets the password of an account with a verified factor only from an `aal2` session (GoTrue
 * answers `insufficient_aal`), and a link's session is `aal1`. So an account with TOTP, a platform
 * admin's (§4.4), gives its code first, on the form.
 */
export default async function SetPasswordPage() {
  const client = await createEditorClient();
  const user = await verifiedUser(client);
  if (user === null) redirect('/login');
  const { email } = user;
  const { data } = await client.auth.getSession();
  const accessToken = data.session?.access_token;
  const step = await readPasswordStep(accessToken);
  if (step === null) redirect('/');
  const needsCode = await needsTotpCode(client, accessToken);
  return (
    <AuthFrame>
      <KeepSessionFresh />
      <h1>{step.invite ? t.password.titleInvite : t.password.title}</h1>
      <p>
        {t.password.account} <strong>{email}</strong>.
      </p>
      <p className="lede">{step.invite ? t.password.introInvite : t.password.intro}</p>
      <SetPasswordForm email={email} needsCode={needsCode} name={step.invite ? { current: user.name } : null} />
      <SignOutForm signOut={signOut} />
    </AuthFrame>
  );
}

/**
 * The address and name of the signed-in user as Auth verifies them, or null; anything that fails
 * counts as signed out. The name prefills an invitation's field when the account already has one.
 */
async function verifiedUser(client: SupabaseClient): Promise<{ email: string; name: string | null } | null> {
  try {
    const { data, error } = await client.auth.getUser();
    return error || !data.user ? null : { email: data.user.email ?? '', name: accountNameOf(data.user.user_metadata) };
  } catch {
    return null;
  }
}

/**
 * Whether the session of `accessToken` is below `aal2` while the account has a verified factor. Auth
 * reads the factors for the token (getUser), not from the cookies. A failure is thrown with its code,
 * never read as "no code", as the console does (lib/console-access.ts).
 */
async function needsTotpCode(client: SupabaseClient, accessToken: string | undefined): Promise<boolean> {
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(accessToken);
  if (error) throw new Error(`assurance level: ${error.code}`);
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}
