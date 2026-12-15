import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/t/acme' }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/editor/unsaved', () => ({ onSignOut: () => () => undefined }));

const { TenantMark, tenantInitial } = await import('../TenantMark');
const { Sidebar } = await import('../Sidebar');

const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 1"><path d="M0 0h4v1H0z"/></svg>';

describe('TenantMark', () => {
  it('shows the brand mark as a decorative image of its SVG, in the box marked has-mark', () => {
    expect(renderToStaticMarkup(<TenantMark name="Acme" mark={MARK} className="tile" />)).toBe(
      `<span class="tile has-mark" aria-hidden="true"><img src="data:image/svg+xml,${encodeURIComponent(MARK)}" alt=""/></span>`,
    );
  });

  it('falls back to the initial without a mark', () => {
    expect(renderToStaticMarkup(<TenantMark name="Acme" className="acct-mark" />)).toBe('<span class="acct-mark" aria-hidden="true">A</span>');
    expect(renderToStaticMarkup(<TenantMark name="Acme" mark="" className="tile" />)).toBe('<span class="tile" aria-hidden="true">A</span>');
  });

  it('takes the initial as a whole character, upper-cased as Icelandic is', () => {
    expect(tenantInitial(' ísbúð')).toBe('Í');
    expect(tenantInitial('þing')).toBe('Þ');
    expect(tenantInitial('𝒜cme')).toBe('𝒜');
    expect(tenantInitial('')).toBe('');
  });
});

describe('the sidebar with a brand mark', () => {
  it('shows the mark beside the tenant name, which stays its link text', () => {
    const html = renderToStaticMarkup(<Sidebar tenant={{ slug: 'acme', name: 'Acme', mark: MARK }} account={{ email: 'a@b.is', name: null, href: '/account' }} />);
    expect(html).toMatch(/<a href="\/t\/acme" class="ten" data-testid="header-tenant"><span class="tile has-mark" aria-hidden="true"><img src="data:image\/svg\+xml,[^"]+" alt=""\/><\/span><span>Acme<\/span><\/a>/);
  });
});
