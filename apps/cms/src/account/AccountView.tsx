import { t } from '@/i18n/is';
import { SignOutForm } from '@/ui/SignOutForm';
import { ChangePasswordForm } from './ChangePasswordForm';

type Props = {
  /** The signed-in account's address, as Auth verifies it. */
  email: string;
  /** The account has a verified TOTP factor (load.ts). */
  hasAuthenticator: boolean;
  /** The names of the tenants shown with the account: the one the page is in, or all of the editor's. */
  sites: string[];
  /** The sign-out server action, imported by the route so that it is registered there. */
  signOut: () => Promise<void>;
};

/**
 * The account page's content: what the system holds about the account, view only (its address and
 * the tenants it edits; Auth holds no name, and "editor" is the only role there is), the password
 * form, and "Skrá út", which lives here and nowhere else in the editor.
 */
export function AccountView({ email, hasAuthenticator, sites, signOut }: Props) {
  return (
    <main className="page page-acct">
      <h1>{t.account.title}</h1>
      <section className="card sub" aria-label={t.account.title}>
        <dl className="meta acct-meta">
          <dt>{t.login.emailLabel}</dt>
          <dd data-testid="account-email">{email}</dd>
          {sites.length > 0 ? (
            <>
              <dt>{sites.length === 1 ? t.account.site : t.account.sites}</dt>
              <dd>{sites.join(', ')}</dd>
            </>
          ) : null}
        </dl>
      </section>
      <section className="card sub" aria-labelledby="change-password">
        <h2 id="change-password">{t.account.changePassword}</h2>
        <ChangePasswordForm email={email} hasAuthenticator={hasAuthenticator} />
      </section>
      <div className="acct-out">
        <SignOutForm signOut={signOut} className="btn btn-line" />
      </div>
    </main>
  );
}
