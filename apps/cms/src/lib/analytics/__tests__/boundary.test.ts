import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// Decision 100: the analytics page stands apart from editing, publishing, preview, the worker and
// the console. Only its page, its route (analytics/data) and the start page (its 30 days' figures,
// Einar 2026-12-18) may import the Umami loader, and only those two pages its components; nothing
// else in the CMS app reaches either. What they share with the browser (range.ts) holds no secret and
// reaches nothing, and is imported only by them, by the match of addresses to published entries
// (editor/server/top-pages.ts: the start page's most visited, and „Tölfræði“'s pages by title) and by
// the loader's own table of services (sources.ts, as pure as range.ts).
const SRC = fileURLToPath(new URL('../../..', import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : files(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

const importers = (pattern: RegExp) =>
  files(SRC)
    .filter((file) => pattern.test(readFileSync(file, 'utf8')))
    .map((file) => relative(SRC, file))
    .sort();

it('lets only the analytics page, its route and the start page import the Umami loader', () => {
  expect(importers(/from ['"](@\/lib\/analytics|[./]+(lib\/)?analytics)\/umami['"]|import\(['"][^'"]*analytics\/umami/)).toEqual([
    'app/(editor)/t/[tenant]/analytics/data/route.ts',
    'app/(editor)/t/[tenant]/analytics/page.tsx',
    'app/(editor)/t/[tenant]/page.tsx',
  ]);
});

it('lets only the loader, its table of services, the pages, the route, the components and the match of addresses import what they share', () => {
  const sharing = importers(/from ['"](@\/lib\/analytics|[./]+(lib\/)?analytics|\.)\/range['"]|import\(['"][^'"]*analytics\/range/);
  expect(sharing.filter((file) => !file.startsWith('editor/analytics/'))).toEqual([
    'app/(editor)/t/[tenant]/analytics/data/route.ts',
    'app/(editor)/t/[tenant]/analytics/page.tsx',
    'editor/server/top-pages.ts',
    'lib/analytics/sources.ts',
    'lib/analytics/umami.ts',
  ]);
});

it('lets only the analytics page and the start page import its components', () => {
  expect(importers(/from ['"]@\/editor\/analytics\/|import\(['"][^'"]*editor\/analytics\//)).toEqual(['app/(editor)/t/[tenant]/analytics/page.tsx', 'app/(editor)/t/[tenant]/page.tsx']);
});

it('lets only the loader import the table of services', () => {
  expect(importers(/from ['"](@\/lib\/analytics|[./]+(lib\/)?analytics|\.)\/sources['"]|import\(['"][^'"]*analytics\/sources/)).toEqual([
    'lib/analytics/umami.ts',
  ]);
});
