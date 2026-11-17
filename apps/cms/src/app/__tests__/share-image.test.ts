import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config } from '../../proxy';

// The image a shared link to the CMS shows (Open Graph and Twitter), Einar's choice of 2026-11-17:
// the sign-in page's ink panel, the cloud and "Þitt efni, á þínum vef." The layout imports the file,
// so Next.js serves it under /_next/static/media/, which the proxy does not match: a link-preview
// crawler has no session and must get the image, not a redirect to /login.
const png = readFileSync(new URL('../share-image.png', import.meta.url));

describe('the share image', () => {
  it('is a 1200 × 630 PNG under the 5 MB the cards allow', () => {
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.byteLength).toBeLessThan(5 * 1024 * 1024);
  });

  it('is served from a path the proxy leaves alone, while pages are still matched', () => {
    const [matcher] = config.matcher;
    const matched = (path: string) => new RegExp(`^${matcher}$`).test(path);
    expect(matched('/_next/static/media/share-image.0a1b2c3d.png')).toBe(false);
    expect(matched('/login')).toBe(true);
    expect(matched('/share-image.png')).toBe(true);
  });
});
