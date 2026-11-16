import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Decision 42.2 (Q7): the CMS's favicon, served by the app router from src/app/icon.svg. The design is
// Einar's (2026-11-16): Litljómi's brand cloud (litljomi-icon-currentcolor.svg), white on the accent.
const svg = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8');

describe('the CMS icon', () => {
  it('is a self-contained SVG: an accent square with the cloud drawn in white', () => {
    expect(svg.trimStart().startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect([...svg.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((m) => m[0].toLowerCase()).sort()).toEqual(['#8ed462', '#ffffff']);
    expect(svg).toMatch(/<rect [^>]*fill="#8ed462"/);
    expect(svg).toMatch(/<path [^>]*stroke="#ffffff"/);
    expect(svg).not.toMatch(/currentColor|<text|<image|<script|href=|url\(|@import/i);
  });
});
