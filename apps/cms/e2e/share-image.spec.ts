// The share image (Open Graph and Twitter): the sign-in page's HTML names it with an absolute URL,
// and the image answers without a session, as a link-preview crawler asks for it.
import { t } from '../src/i18n/is';
import { CMS_URL, requireLoopback } from './support/local';
import { expect, test } from './support/test';

test('the sign-in page names the share image, and the image answers signed out', async ({ request }) => {
  const page = await request.get(`${CMS_URL}/login`, { maxRedirects: 0 });
  expect(page.status()).toBe(200);
  const html = await page.text();
  const meta = (key: string): string | undefined =>
    html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1]?.replaceAll('&amp;', '&');

  const image = meta('og:image');
  expect(image).toMatch(new RegExp(`^${CMS_URL}/_next/static/media/[^"?]+\\.png$`));
  expect(meta('twitter:image')).toBe(image);
  expect(meta('og:image:width')).toBe('1200');
  expect(meta('og:image:height')).toBe('630');
  expect(meta('og:image:alt')).toBe(t.app.title);
  expect(meta('twitter:card')).toBe('summary_large_image');

  const file = await request.get(requireLoopback(image!).href, { maxRedirects: 0 });
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('image/png');
  expect((await file.body()).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
});
