// What is read from a page's head (privileged/preview/share-card-head.ts; ST-01).
import { markedText } from '../../../../../../packages/sdk/src/marks';
import { describe, expect, it } from 'vitest';
import { decodeEntities, readHead, MAX_DESCRIPTION, MAX_TITLE } from '../share-card-head';

const page = (head: string, body = '') => `<!doctype html><html lang="is"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

describe('readHead', () => {
  it('reads the title, the description, the canonical address, the Open Graph fields and the card', () => {
    const head = readHead(
      page(
        `<title>Fundur &#x27;um&#x27; vor &amp; haust</title><meta name="description" content="L&yacute;sing &quot;hér&quot;"/>` +
          `<link rel="canonical" href="https://site.example/events/fundur"/>` +
          `<meta property="og:title" content="Fundur"/><meta property="og:description" content="Stutt"/>` +
          `<meta property="og:image" content="https://site.example/a.jpg"/><meta property="og:site_name" content="Félagið"/>` +
          `<meta name="twitter:card" content="summary_large_image"/>`,
      ),
    );
    expect(head).toEqual({
      title: "Fundur 'um' vor & haust",
      description: 'Lýsing "hér"',
      canonical: 'https://site.example/events/fundur',
      ogTitle: 'Fundur',
      ogDescription: 'Stutt',
      ogImage: 'https://site.example/a.jpg',
      ogSiteName: 'Félagið',
      twitterCard: 'summary_large_image',
      ended: true,
    });
  });

  it('tolerates the ways a tag is written: capitals, single or no quotes, new lines, name for property, > inside a value', () => {
    const head = readHead(`<HEAD><META NAME=description CONTENT='a > b'><meta
      content = "Ti" name="og:title"
    ><link href=/x rel="alternate canonical"></HEAD>`);
    expect(head).toMatchObject({ description: 'a > b', ogTitle: 'Ti', canonical: '/x', ended: true });
  });

  it('takes the first of each, and nothing from comments, scripts, styles or the body', () => {
    const head = readHead(
      page(
        `<!-- <meta property="og:title" content="comment"> --><script>const x = '</head><meta property="og:title" content="script">';</script>` +
          `<style>a::after{content:"<title>style</title>"}</style><noscript><meta name="description" content="noscript"></noscript>` +
          `<meta property="og:title" content="first"><meta property="og:title" content="second">`,
        '<title>body</title><meta name="description" content="body">',
      ),
    );
    expect(head).toMatchObject({ ogTitle: 'first', title: null, description: null });
  });

  it('says whether the head has ended, so that reading can stop there', () => {
    expect(readHead('<head><title>a</title>').ended).toBe(false);
    expect(readHead('<head><title>a</title></head>').ended).toBe(true);
    expect(readHead('<title>a</title><body>').ended).toBe(true);
    expect(readHead('<head><meta name="description" content="</head>').ended).toBe(false);
    expect(readHead('<head><script></head>').ended).toBe(false);
  });

  it('takes off the preview\'s invisible marks', () => {
    const title = markedText('Fundur', 'title');
    expect(title).not.toBe('Fundur');
    expect(readHead(page(`<title>${title}</title><meta name="description" content="${title}">`))).toMatchObject({ title: 'Fundur', description: 'Fundur' });
  });

  it('collapses white space, leaves an empty value out, and bounds every length', () => {
    const head = readHead(page(`<title>  a\n\n  b  </title><meta name="description" content="   "><meta property="og:description" content="${'x'.repeat(5000)}"><meta property="og:title" content="${'y'.repeat(5000)}">`));
    expect(head.title).toBe('a b');
    expect(head.description).toBeNull();
    expect(head.ogDescription).toHaveLength(MAX_DESCRIPTION);
    expect(head.ogTitle).toHaveLength(MAX_TITLE);
  });

  it('is done with a hostile page quickly', () => {
    const started = Date.now();
    readHead(`<a ${'x="'.repeat(100_000)}`);
    readHead('<a "'.repeat(130_000));
    readHead('<!--'.repeat(130_000));
    readHead('<script>'.repeat(60_000));
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('decodeEntities', () => {
  it('decodes numbered and named references and leaves what is none', () => {
    expect(decodeEntities('&#254;&#xE6;&thorn;&Aacute;&nbsp;&hellip;&ndash; &bogus; & &#1114112;')).toBe('þæþÁ …– &bogus; & &#1114112;');
  });
});
