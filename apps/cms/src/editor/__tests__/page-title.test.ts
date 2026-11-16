import { describe, expect, it } from 'vitest';
import { tenantPageTitle } from '../page-title';

// The browser title of a tenant's pages (Einar, 2026-11-16): `{page} | {short name} Vefstjórn`.
describe('tenantPageTitle', () => {
  it('names the tenant by its module\'s short name', () => {
    expect(tenantPageTitle('Verk', { slug: 'dld', name: 'Dagný Land Design' })).toBe('Verk | DLD Vefstjórn');
    expect(tenantPageTitle('Fréttir', { slug: 'labak', name: 'Landssamband bakarameistara' })).toBe('Fréttir | LABAK Vefstjórn');
  });

  it('uses the tenant\'s own name when its module has no short name, or there is no module', () => {
    expect(tenantPageTitle('Yfirlit', { slug: 'demo', name: 'Demo' })).toBe('Yfirlit | Demo Vefstjórn');
    expect(tenantPageTitle('Yfirlit', { slug: 'no-module', name: 'Engin eining' })).toBe('Yfirlit | Engin eining Vefstjórn');
  });

  it('keeps a page name as written, placeholders and replacement patterns included', () => {
    expect(tenantPageTitle('{tenant} og $& {page}', { slug: 'dld', name: 'Dagný Land Design' })).toBe('{tenant} og $& {page} | DLD Vefstjórn');
  });
});
