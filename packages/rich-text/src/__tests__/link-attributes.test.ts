import { expect, it } from 'vitest';
import { linkAttributes } from '../index.ts';

const SITE = ['https://example.is', 'https://old.example.com'];
const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' };

it('opens an http(s) address on another site in a new tab, with rel', () => {
  for (const href of [
    'https://www.youtube.com/watch?v=x',
    'http://other.is/',
    'HTTPS://Other.is',
    'ht\ttps://other.is',
    // A document on another host (the library's PDFs are on the CMS's storage).
    'https://media.test/storage/v1/object/public/media-public/t/a.pdf',
    // Not the site's own host, however alike.
    'https://shop.example.is/',
    'https://example.is.other.com/',
    'https://notexample.is/',
    'https://example.is:8443/',
    'https://example.is@other.com/',
    'https://other.com/?u=https://example.is/',
    // Never stored (`canonicalHref` refuses them), but a browser reads them as another host.
    '//other.com/x',
    '/\\other.com/x',
  ]) {
    expect(linkAttributes(href, SITE), href).toEqual({ href, ...NEW_TAB });
  }
});

it("keeps the site's own addresses in the same tab, with rel, whatever the scheme and www.", () => {
  for (const href of [
    'https://example.is',
    'https://example.is/verk/x?a=1#b',
    'http://example.is/verk',
    'https://www.example.is/verk',
    'HTTPS://EXAMPLE.IS/verk',
    'https://example.is:443/',
    'https://example.is/skjol/a.pdf',
    'https://old.example.com/verk',
  ]) {
    expect(linkAttributes(href, SITE), href).toEqual({ href, rel: NEW_TAB.rel });
  }
  expect(linkAttributes('https://example.is/', ['https://www.example.is/'])).toEqual({ href: 'https://example.is/', rel: NEW_TAB.rel });
});

it('keeps paths, files on the site and anchors in the same tab, with or without site addresses', () => {
  for (const href of ['/', '/verk/x', '/verk?flokkur=x', '/um-okkur#ferlid', '#ferlid', '/skjol/a.pdf', '/verk/%C3%B0']) {
    expect(linkAttributes(href), href).toEqual({ href });
    expect(linkAttributes(href, SITE), href).toEqual({ href });
  }
});

it('opens no tab for mailto: and tel:', () => {
  expect(linkAttributes('mailto:a@example.is', SITE)).toEqual({ href: 'mailto:a@example.is', rel: 'noopener noreferrer' });
  expect(linkAttributes('tel:+3545551234', SITE)).toEqual({ href: 'tel:+3545551234' });
});

it('takes an absolute address on the site for another site when the site does not say its own', () => {
  expect(linkAttributes('https://example.is/verk')).toEqual({ href: 'https://example.is/verk', ...NEW_TAB });
});

it('refuses a site address that is not a whole one, rather than ignore it', () => {
  for (const url of ['example.is', 'example.is:443', '/', '']) {
    expect(() => linkAttributes('/verk', [url]), url).toThrow();
  }
});
