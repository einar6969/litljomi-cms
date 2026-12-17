import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// Decision 100: the analytics page stands apart from editing, publishing, preview, the worker and
// the console. Only its page and its own components may import the Umami loader, and only the page
// its components; nothing else in the CMS app reaches either.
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

it('lets only the analytics page and its components import the Umami loader', () => {
  expect(importers(/from ['"](@\/lib\/analytics|[./]+(lib\/)?analytics)\/umami['"]|import\(['"][^'"]*analytics\/umami/)).toEqual(['app/(editor)/t/[tenant]/tolfraedi/page.tsx', 'editor/analytics/AnalyticsPanel.tsx', 'editor/analytics/DailyChart.tsx']);
});

it('lets only the analytics page import its components', () => {
  expect(importers(/from ['"]@\/editor\/analytics\/|import\(['"][^'"]*editor\/analytics\//)).toEqual(['app/(editor)/t/[tenant]/tolfraedi/page.tsx']);
});
