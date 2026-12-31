// An uploaded image reaches sharp only through the two files that bound what it is given (architecture
// §5.6): the reader of its header, and the thumbnail maker. The upload, the worker and the import
// command use those.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));

it('only the header reader and the thumbnail maker load sharp', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', '*.ts', '*.tsx'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '' && !/(^|\/)(__tests__|e2e|tests)\//.test(file));
  expect(files.length).toBeGreaterThan(100);
  const loads = (code: string) => /^import (?!type\b)[^;]*?['"]sharp['"]|(?:import|require)\(\s*['"`]sharp['"`]/m.test(code);
  expect(loads("import sharp, { type Metadata } from 'sharp';") && loads("await import('sharp')") && !loads("import type { Metadata } from 'sharp';")).toBe(true);
  expect(files.filter((file) => loads(readFileSync(`${root}${file}`, 'utf8')))).toEqual([
    'apps/cms/src/editor/server/image-header.ts',
    'apps/cms/src/editor/server/thumbnail-maker.ts',
  ]);
});
