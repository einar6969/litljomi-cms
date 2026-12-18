import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import { describe, expect, it } from 'vitest';
import config from '../../../../../../next.config';

// „Tölfræði“ moved from /t/<tenant>/tolfraedi to /t/<tenant>/analytics: the old page address
// redirects for good, with its query, and nothing else does. The redirect is matched as Next.js
// matches a `source` (its own matcher, strict, as for redirects); Next.js passes the query on itself.
describe('the redirect from „Tölfræði“’s first address', async () => {
  const redirects = (await config.redirects?.()) ?? [];

  it('is one permanent redirect of the page to its new address', () => {
    expect(redirects).toEqual([{ source: '/t/:tenant/tolfraedi', destination: '/t/:tenant/analytics', permanent: true }]);
  });

  const match = getPathMatch(redirects[0]!.source, { strict: true, removeUnnamedParams: true });

  it('takes any tenant to the same page under its new address', () => {
    expect(match('/t/dld/tolfraedi')).toEqual({ tenant: 'dld' });
    expect(match('/t/no-such-tenant/tolfraedi')).toEqual({ tenant: 'no-such-tenant' });
  });

  it.each(['/t/dld/tolfraedi/gogn', '/t/dld/analytics', '/t/dld/analytics/data', '/t/dld', '/tolfraedi', '/t/dld/x/tolfraedi'])('leaves %s alone', (path) => {
    expect(match(path)).toBe(false);
  });
});
