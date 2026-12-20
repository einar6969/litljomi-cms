import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../Sidebar';

vi.mock('next/navigation', () => ({ usePathname: () => '/t/acme', useRouter: () => ({ push: () => undefined }) }));

const avatar = (name: string | null) =>
  renderToStaticMarkup(<Sidebar account={{ email: 'a@b.is', name, href: '/account' }} signOut={async () => undefined} />).match(/<span class="acct-av" aria-hidden="true">(.*?)<\/span>/)?.[1];

describe('the account at the sidebar’s foot', () => {
  it('has the initials of its name, hidden from a screen reader, which reads the name', () => {
    expect(avatar('Anna Jónsdóttir')).toBe('AJ');
  });
  it('has a person’s icon while it has no name', () => {
    expect(avatar(null)).toMatch(/^<svg class="ic"/);
    expect(avatar(' ')).toMatch(/^<svg class="ic"/);
  });
});
