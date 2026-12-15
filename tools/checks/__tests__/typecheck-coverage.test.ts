// `pnpm typecheck` reads every TypeScript file here (R15): tsc silently ignores an `include` pattern it
// doesn't understand, such as `{ts,tsx}`, and CI then passes on files nobody checked.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
/** Not checked on purpose: the checks' own fixtures, some of them wrong by design. */
const FIXTURES = /^tools\/checks\/__tests__\/fixtures\//;

/** The files a project's `include` names, as tsc expands it. */
function included(config: string): string[] {
  const path = join(ROOT, config);
  const { fileNames } = ts.parseJsonConfigFileContent(ts.readConfigFile(path, ts.sys.readFile).config, ts.sys, dirname(path));
  return fileNames.map((name) => relative(ROOT, name).split(sep).join('/'));
}

it('every tracked TypeScript file is in a project that `pnpm typecheck` runs', () => {
  const script = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: { typecheck: string } }).scripts.typecheck;
  const projects = [...script.matchAll(/-p (\S+)/g)].map((match) => match[1]!);
  expect(projects).toContain('tsconfig.json');
  const checked = new Set(projects.flatMap(included));
  const tracked = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.mts', '*.cts'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  expect(tracked.length).toBeGreaterThan(0);
  expect(tracked.filter((file) => !checked.has(file) && !FIXTURES.test(file))).toEqual([]);
});
