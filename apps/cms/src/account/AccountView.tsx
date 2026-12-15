import type { ReactNode } from 'react';
import Link from 'next/link';
import { t } from '@/i18n/is';
import { SignOutForm } from '@/ui/SignOutForm';
import { TenantMark } from '@/ui/TenantMark';
import { EditorsRow, type EditorsRowProps } from './EditorsRow';
import { NameRow } from './NameRow';
import { PasswordRow } from './PasswordRow';

/** A tenant the account edits, as its row lists it, with its module's brand mark if it has one. */
export type AccountSite = { name: string; href: string; mark?: string };

type Props = {
  /** The signed-in account's address, as Auth verifies it. */
  email: string;
  /** The account's name (`accountNameOf`), null without one. */
  name: string | null;
  /** The account has a verified TOTP factor (load.ts). */
  hasAuthenticator: boolean;
  /** The tenants shown with the account: the one the page is in, or all of the editor's. */
  sites: AccountSite[];
  /** The tenant's editors and invitations, inside a tenant only. */
  editors?: EditorsRowProps;
  /** The tenant the page is in, as the kicker over the heading; none outside a tenant. */
  tenantName?: string;
  /** The sign-out server action, imported by the route so that it is registered there. */
  signOut: () => Promise<void>;
};

/** One settings row: its label and a line of help on the left, the value or control on the right. */
function Row({ id, label, help, children }: { id: string; label: string; help?: string; children: ReactNode }) {
  return (
    <section className="srow" aria-labelledby={id}>
      <div className="srow-l">
        <h2 id={id}>{label}</h2>
        {help ? <p className="help">{help}</p> : null}
      </div>
      <div className="srow-r">{children}</div>
    </section>
  );
}

/**
 * The account page's content, as settings rows (Phase C, `Adgangur`): the account's name, which
 * opens its field in place; what the system holds about the account, view only (its address and the
 * tenants it edits; "editor" is the only role there is); inside a tenant, who else edits it and the
 * invitations (decision 94); the password, which opens its form in
 * place; and "Skrá út", which lives here and nowhere else in the editor.
 */
export function AccountView({ email, name, hasAuthenticator, sites, editors, tenantName, signOut }: Props) {
  const a = t.account;
  return (
    <main className="page page-acct">
      <div className="hello">
        {tenantName ? <span className="kicker">{tenantName}</span> : null}
        <h1>{a.title}</h1>
      </div>
      <div className="srows">
        <Row id="acct-name" label={a.name} help={a.nameHelp}>
          <NameRow name={name} />
        </Row>
        <Row id="acct-email" label={t.login.emailLabel} help={a.emailHelp}>
          <p className="srow-v" data-testid="account-email">
            {email}
          </p>
        </Row>
        {sites.length > 0 ? (
          <Row id="acct-sites" label={sites.length === 1 ? a.site : a.sites}>
            <ul className="acct-sites">
              {sites.map((site) => (
                <li key={site.href}>
                  <Link href={site.href} className="acct-site">
                    <TenantMark name={site.name} mark={site.mark} className="acct-mark" />
                    {site.name}
                  </Link>
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
        {editors ? (
          <Row id="acct-editors" label={t.editors.title} help={t.editors.help}>
            <EditorsRow {...editors} />
          </Row>
        ) : null}
        <Row id="acct-password" label={t.login.passwordLabel} help={a.passwordHelp}>
          <PasswordRow email={email} hasAuthenticator={hasAuthenticator} />
        </Row>
        <Row id="acct-out" label={t.app.signOut} help={a.signOutHelp}>
          <div className="acct-out">
            <SignOutForm signOut={signOut} className="btn btn-line" />
          </div>
        </Row>
      </div>
    </main>
  );
}
