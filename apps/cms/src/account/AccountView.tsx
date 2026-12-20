import Link from 'next/link';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { PageHeader } from '@/ui/PageHeader';
import { SignOutForm } from '@/ui/SignOutForm';
import { TenantMark } from '@/ui/TenantMark';
import { NameCard } from './NameCard';
import { PasswordRow } from './PasswordRow';
import { SiteCard, type SiteCardProps } from './SiteCard';

/** A tenant the account edits, as the list outside a tenant shows it, with its module's brand mark if it has one. */
export type AccountSite = { name: string; href: string; mark?: string };

type Props = {
  /** The signed-in account's address, as Auth verifies it. */
  email: string;
  /** The account's name (`accountNameOf`), null without one. */
  name: string | null;
  /** The account has a verified TOTP factor (load.ts). */
  hasAuthenticator: boolean;
  /** Inside a tenant: its website, editors and invitations. */
  site?: SiteCardProps;
  /** Outside one: all of the editor's tenants. */
  sites?: AccountSite[];
  /** The sign-out server action, imported by the route so that it is registered there. */
  signOut: () => Promise<void>;
};

/**
 * The account page's content (decision 106): the reader's own two cards, who is signed in and how they
 * sign in (the password, whose form opens in place, and this device's „Skrá út“), then the website's,
 * with who else edits it and the invitations (decision 94). Outside a tenant the last one lists the
 * reader's sites instead. "Editor" is the only role there is, so no role is shown.
 */
export function AccountView({ email, name, hasAuthenticator, site, sites = [], signOut }: Props) {
  return (
    <main className="page">
      <PageHeader title={t.account.title} />
      <div className="acct-page">
        <div className="acct-cards">
          <NameCard email={email} name={name} />
          <div className="card acct-rows">
            <PasswordRow email={email} hasAuthenticator={hasAuthenticator} />
            <section className="acct-row" aria-labelledby="acct-session">
              <span className="icon-tile">
                <Icon name="device" />
              </span>
              <div className="acct-row-t">
                <h2 id="acct-session">{t.account.session}</h2>
                <p className="help">{t.account.sessionHelp}</p>
              </div>
              <SignOutForm signOut={signOut} className="btn btn-line acct-out" />
            </section>
          </div>
          {site ? <SiteCard {...site} /> : sites.length > 0 ? <Sites sites={sites} /> : null}
        </div>
      </div>
    </main>
  );
}

function Sites({ sites }: { sites: AccountSite[] }) {
  return (
    <section className="card acct-site-card" aria-labelledby="acct-sites">
      <h2 id="acct-sites" className="acct-sites-h">
        {sites.length === 1 ? t.account.site : t.tenants.title}
      </h2>
      <ul className="acct-list">
        {sites.map((site) => (
          <li key={site.href}>
            <Link href={site.href} className="acct-site">
              <TenantMark name={site.name} mark={site.mark} className="acct-mark" />
              <span>{site.name}</span>
              <Icon name="chevronRight" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
