import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { entryName, pageTitle } from '../page-title';

// The browser title of every page (Einar, 2026-12-28): `{page} | Vefstjórn`, with no tenant in it.
describe('pageTitle', () => {
  it('names the page, then the product', () => {
    expect(pageTitle('Verk')).toBe('Verk | Vefstjórn');
  });

  it('keeps a page name as written, placeholders and replacement patterns included', () => {
    expect(pageTitle('{page} og $& $1')).toBe('{page} og $& $1 | Vefstjórn');
  });
});

describe('entryName', () => {
  it('is the title, or „Án titils“ for one that is missing, blank or not text', () => {
    expect(entryName('Sumarhús')).toBe('Sumarhús');
    for (const none of [undefined, null, '', '  ', 7]) expect(entryName(none)).toBe(t.entries.untitled);
  });
});

describe('every page of the app', () => {
  const app = join(import.meta.dirname, '..', '..', 'app');
  const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((path) => /(^|\/)(page|not-found)\.tsx$/.test(path));

  it('is found', () => {
    expect(pages.length).toBeGreaterThanOrEqual(19);
  });

  // A page without one would show the root layout's title, the product's name alone.
  it.each(pages)('%s has a title of its own', (path) => {
    const source = readFileSync(join(app, path), 'utf8');
    expect(source, relative(app, path)).toMatch(/export const metadata\b|export (async function|const) generateMetadata\b/);
    expect(source, relative(app, path)).toMatch(/pageTitle\(|tenantMetadata\(|consoleMetadata\(/);
  });
});
