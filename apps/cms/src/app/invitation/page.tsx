import type { Metadata } from 'next';
// Imported here, on the server, so that `signOut` is registered on this route (login/page.tsx).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { requireUser } from '@/lib/auth/session';
import { pageTitle } from '@/lib/page-title';
import { createEditorClient } from '@/lib/supabase/server';
import { pendingInvitationsOfVisitor } from '@/privileged/editors/editors-route';
import { AuthFrame } from '@/ui/AuthFrame';
import { Button, linkButtonClasses } from '@/ui/Button';
import { KeepSessionFresh } from '@/ui/KeepSessionFresh';
import { SignOutForm } from '@/ui/SignOutForm';
import { acceptInvitationAction } from './actions';

export const metadata: Metadata = { title: pageTitle(t.invitation.title) };

/**
 * The invited person's page (decision 94): which site they are invited to edit, and „Samþykkja boð“.
 * Every invitation is accepted here, one site at a time, so nobody joins a site they weren't shown: a
 * new account comes from setting its password (through the start page), an existing one from the
 * invitation's mail. Opening the page changes nothing.
 *
 * It names the account, because an invitation is to one address: someone signed in to another one
 * sees that nothing waits for it, and can sign out.
 */
export default async function InvitationPage() {
  const { email } = await requireUser(await createEditorClient());
  const invitations = await pendingInvitationsOfVisitor();
  return (
    <AuthFrame>
      <KeepSessionFresh />
      <h1>{t.invitation.title}</h1>
      <p>
        {t.password.account} <strong>{email}</strong>.
      </p>
      {invitations.length === 0 ? (
        <>
          <p className="lede">{t.invitation.none}</p>
          {/* A full load: the start page decides where the account goes. */}
          <a href="/" className={`${linkButtonClasses()} btn-wide`}>
            {t.tenants.title}
          </a>
        </>
      ) : (
        invitations.map(({ id, tenantName }) => (
          <form key={id} action={acceptInvitationAction} className="flex flex-col gap-3.5">
            <p id={`invitation-${id}`}>{t.invitation.text.replace('{site}', () => tenantName)}</p>
            <input type="hidden" name="id" value={id} />
            <Button type="submit" variant="ink" className="btn-wide" aria-describedby={`invitation-${id}`}>
              {t.invitation.accept}
            </Button>
          </form>
        ))
      )}
      <SignOutForm signOut={signOut} className={linkButtonClasses()} />
    </AuthFrame>
  );
}
