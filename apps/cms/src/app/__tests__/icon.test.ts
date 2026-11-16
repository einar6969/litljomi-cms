import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Decision 42.2 (Q7): the CMS's favicon, served by the app router from src/app/icon.svg. The design is
// Einar's (2026-11-16): Litljómi's brand cloud (the master is assets/brand/icon/litljomi-icon-currentcolor.svg
// in the Litljómi folder, outside this repository), white on the accent. The path's `d` is the master's,
// checked in review; this test pins the structure around it, not the artwork.
const svg = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8');

describe('the CMS icon', () => {
  it('is a self-contained SVG: an accent square with the cloud drawn in white', () => {
    expect(svg.trimStart().startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect([...svg.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((m) => m[0].toLowerCase()).sort()).toEqual(['#8ed462', '#ffffff']);
    expect(svg).toMatch(/<svg [^>]*viewBox="0 0 512 512"/);
    expect(svg).toMatch(/<rect width="512" height="512" fill="#8ed462"\/>/);
    const path = svg.match(/<path [^>]*\/>/g) ?? [];
    expect(path).toHaveLength(1);
    for (const attr of ['transform="translate(60 360.8) scale(0.3176)"', 'fill="none"', 'stroke="#ffffff"', 'stroke-width="91"', 'stroke-linecap="round"', 'stroke-linejoin="round"']) {
      expect(path[0]).toContain(attr);
    }
    expect(svg).not.toMatch(/currentColor|<text|<image|<script|href=|url\(|@import/i);
  });
});
