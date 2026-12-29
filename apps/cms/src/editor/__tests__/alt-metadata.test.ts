// @vitest-environment node
// The alt text a picture's own file carries (editor/server/alt-metadata.ts; MD-09, decision 116.2).
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_ALT_LENGTH } from '../media/asset-metadata';
import { altTextOfImage, altTextOfXmp } from '../server/alt-metadata';

const xmp = (inner: string, prefix = 'Iptc4xmpCore') => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:${prefix}="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/">${inner}</rdf:Description></rdf:RDF></x:xmpmeta>`;
const alt = (items: string, prefix = 'Iptc4xmpCore') => `<${prefix}:AltTextAccessibility><rdf:Alt>${items}</rdf:Alt></${prefix}:AltTextAccessibility>`;
const li = (text: string, language = 'x-default') => `<rdf:li xml:lang="${language}">${text}</rdf:li>`;

const OTHERS = `<dc:description><rdf:Alt>${li('LÝSING')}</rdf:Alt></dc:description><dc:title><rdf:Alt>${li('TITILL')}</rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>LJÓSMYNDARI</rdf:li></rdf:Seq></dc:creator><photoshop:Credit>HEIMILD</photoshop:Credit><photoshop:Headline>FYRIRSÖGN</photoshop:Headline>
<Iptc4xmpCore:ExtDescrAccessibility><rdf:Alt>${li('LENGRI LÝSING')}</rdf:Alt></Iptc4xmpCore:ExtDescrAccessibility>`;

describe('altTextOfXmp', () => {
  it('reads the accessibility field, decoded and on one line', () => {
    expect(altTextOfXmp(xmp(alt(li('Brauð &amp;\n  smjör &#225; bor&#xF0;i'))))).toBe('Brauð & smjör á borði');
    expect(altTextOfXmp(xmp(alt(li('Brauð'), 'a'), 'a'))).toBe('Brauð');
  });
  it('takes the Icelandic text first, then the default, then the first there is', () => {
    expect(altTextOfXmp(xmp(alt(li('Bread') + li('Brauð', 'is-IS'))))).toBe('Brauð');
    expect(altTextOfXmp(xmp(alt(li('Brot', 'de') + li('Bread'))))).toBe('Bread');
    expect(altTextOfXmp(xmp(alt(li('Brot', 'de') + li('Pain', 'fr'))))).toBe('Brot');
  });
  it('never takes a description, a title, a creator, a credit or the extended description', () => {
    expect(altTextOfXmp(xmp(OTHERS))).toBeNull();
    expect(altTextOfXmp(xmp(OTHERS + alt(li('Brauð'))))).toBe('Brauð');
  });
  it('answers null for an empty, a marked-up, a broken or an overlong text, and for a field of another vocabulary', () => {
    for (const inner of [alt(li('  ')), alt('<rdf:li xml:lang="x-default"/>'), alt(li('<b>Brauð</b>')), '<Iptc4xmpCore:AltTextAccessibility><rdf:li>Brauð', alt(li('a'.repeat(MAX_ALT_LENGTH + 1)))])
      expect(altTextOfXmp(xmp(inner)), inner.slice(0, 80)).toBeNull();
    expect(altTextOfXmp(xmp(alt(li('Brauð'))).replace('iptc.org', 'example.com'))).toBeNull();
    expect(altTextOfXmp('')).toBeNull();
  });
  it('leaves out control characters and marks that turn the reading direction', () => {
    expect(altTextOfXmp(xmp(alt(li('Brauð\u0000 á &#x202E;borði'))))).toBe('Brauð á borði');
    expect(altTextOfXmp(xmp(alt(li('\u0000'))))).toBeNull();
  });
  it('reads a hostile packet in linear time', () => {
    const started = performance.now();
    altTextOfXmp(xmp(`<Iptc4xmpCore:AltTextAccessibility>${'<rdf:li'.repeat(140_000)}`));
    altTextOfXmp(xmp(alt(li('&'.repeat(1_000_000)))));
    expect(performance.now() - started).toBeLessThan(1000);
  });
  it('never composes a long run of combining marks, which takes quadratic time', () => {
    const marks = '\u0301'.repeat(50_000) + '\u0316'.repeat(50_000);
    const most = '\u0301'.repeat(MAX_ALT_LENGTH) + '\u0316'.repeat(MAX_ALT_LENGTH);
    const started = performance.now();
    expect(altTextOfXmp(xmp(alt(li(`a${marks}`))))).toBeNull();
    expect(altTextOfXmp(xmp(alt(li(most).repeat(50))))).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
  });
  it('takes no other language in place of an overlong text, and composes a decomposed one', () => {
    expect(altTextOfXmp(xmp(alt(li('Bread') + li('a'.repeat(5 * MAX_ALT_LENGTH), 'is'))))).toBeNull();
    expect(altTextOfXmp(xmp(alt(li('o\u0308'.repeat(MAX_ALT_LENGTH)))))).toBe('ö'.repeat(MAX_ALT_LENGTH));
  });
});

describe('altTextOfImage', () => {
  const picture = () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } });
  it.each(['jpeg', 'png', 'webp'] as const)('reads it from a %s', async (format) => {
    await expect(altTextOfImage(await picture().withXmp(xmp(alt(li('Brauð á borði')))).toFormat(format).toBuffer())).resolves.toBe('Brauð á borði');
  });
  it('answers null for a picture without metadata and for bytes that are no picture', async () => {
    await expect(altTextOfImage(await picture().jpeg().toBuffer())).resolves.toBeNull();
    await expect(altTextOfImage(new Uint8Array([1, 2, 3]))).resolves.toBeNull();
  });
});
