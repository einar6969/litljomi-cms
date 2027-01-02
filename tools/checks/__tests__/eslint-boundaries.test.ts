import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { afterEach, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const eslint = new ESLint({ cwd: root });

async function ruleIds(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, path) });
  // Messages without a rule id are parse errors ("fatal:") or ESLint's own notes ("note:").
  return (result?.messages ?? []).map((m) => m.ruleId ?? `${m.fatal ? 'fatal' : 'note'}:${m.message}`);
}

const RESTRICTED_SYNTAX = 'no-restricted-syntax';
const IMPORT = 'no-restricted-imports';

const tempDirs: string[] = [];
/** A fresh temp directory, removed after the test. */
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('module imports', () => {
  it('forbids importing a module outside the registry', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import m from '@litljomi/module-labak'`)).toEqual([IMPORT]);
  });
  it('forbids a relative path into modules/ from packages', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `import m from '../../../modules/labak/src/index'`)).toEqual([IMPORT]);
  });
  // Static imports are reported by the import rule, dynamic ones by the syntax rule.
  it.each([
    [`import m from '@/modules/labak/x'`, IMPORT],
    [`import m from './modules/labak/x'`, IMPORT],
    [`import('@litljomi/module-labak')`, RESTRICTED_SYNTAX],
    [`require('@litljomi/module-labak')`, RESTRICTED_SYNTAX],
    ['import(`@litljomi/module-labak`)', RESTRICTED_SYNTAX],
    [`import('@/modules/labak/x')`, RESTRICTED_SYNTAX],
    [`require('./modules/labak/x')`, RESTRICTED_SYNTAX],
    [`import('../../modules/labak/x')`, RESTRICTED_SYNTAX],
  ])('forbids %s outside the registry', async (code, ruleId) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([ruleId]);
  });
  it('forbids dynamic module imports from packages', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `import('@litljomi/module-labak')`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds('packages/sdk/src/x.ts', `require('../../../modules/labak/src/index')`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('still forbids module imports, static and dynamic, inside privileged/', async () => {
    const path = 'apps/cms/src/privileged/worker/x.ts';
    expect(await ruleIds(path, `import m from '@litljomi/module-labak'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `import m from '@/modules/labak/x'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `import('@litljomi/module-labak')`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(path, `require('@litljomi/module-labak')`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(path, `require('../../modules/labak/x')`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('does not let the registry read the secret key', async () => {
    expect(await ruleIds('apps/cms/src/modules/registry.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('allows dynamic imports of the registry and of unrelated packages', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import('@/modules/registry'); import('./modules/registry'); require('zod')`)).toEqual([]);
  });
  it('allows the registry to import modules dynamically', async () => {
    expect(await ruleIds('apps/cms/src/modules/registry.ts', `import('@litljomi/module-labak'); require('@litljomi/module-labak')`)).toEqual([]);
  });
  it('allows the registry to import modules', async () => {
    expect(await ruleIds('apps/cms/src/modules/registry.ts', `import m from '@litljomi/module-labak'`)).toEqual([]);
  });
  it('allows core to import the registry', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import r from '@/modules/registry'; import s from '../modules/registry'`)).toEqual([]);
  });
  it('allows the registry with a file extension', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import r from '@/modules/registry.ts'; import('./modules/registry.js')`)).toEqual([]);
  });
});

// The registry is exempt only when `registry` (optionally with an extension) is the last segment,
// so a path that normalizes elsewhere (`registry.x/../labak`) or climbs out with `..` is not.
describe('registry exception', () => {
  it.each([
    [`import m from '@/modules/registry.ts/../labak'`, IMPORT],
    [`import m from '@/modules/registry./../labak'`, IMPORT],
    [`import m from '#modules/registry.x/../labak'`, IMPORT],
    [`import m from '../../../../modules/registry.x/../labak/src'`, IMPORT],
    [`import('modules/registry.x/../labak')`, RESTRICTED_SYNTAX],
    [`import m from '@/modules/registry/../labak'`, IMPORT],
    [`import m from '@/modules/../modules/registry'`, IMPORT],
    [`require('./modules/registry/..')`, RESTRICTED_SYNTAX],
  ])('forbids %s in apps', async (code, ruleId) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([ruleId]);
  });
  it.each([
    [`import m from '../../../modules/registry.x/../labak/src/index'`, IMPORT],
    [`require('../../../modules/registry.x/../labak/src/index')`, RESTRICTED_SYNTAX],
  ])('forbids %s in packages', async (code, ruleId) => {
    expect(await ruleIds('packages/sdk/src/x.ts', code)).toEqual([ruleId]);
  });
  it.each([
    [`import { c } from '@/privileged/../privileged/admin-client'`, IMPORT],
    [`import('#privileged/x/../admin-client')`, RESTRICTED_SYNTAX],
  ])('forbids %s outside privileged/ (a `..` after privileged/ is not exempt either)', async (code, ruleId) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([ruleId]);
  });
});

describe('admin client', () => {
  it('forbids the admin client outside privileged/', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import { createAdminClient } from '@/privileged/admin-client'`)).toEqual([IMPORT]);
  });
  it('forbids a relative path into privileged/ outside privileged/', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import { c } from '../privileged/admin-client'`)).toEqual([IMPORT]);
  });
  it.each([
    [`import('@/privileged/admin-client')`],
    [`require('../privileged/admin-client')`],
    [`import('./privileged/admin-client')`],
  ])('forbids %s outside privileged/', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids the dynamic admin client from packages and modules', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `import('@/privileged/admin-client')`)).toEqual([RESTRICTED_SYNTAX]);
    // Two reports, not a typo: the path matches both the privileged/ selector and the apps/ selector.
    expect(await ruleIds('modules/labak/src/x.ts', `require('../../../apps/cms/src/privileged/admin-client')`)).toEqual([
      RESTRICTED_SYNTAX,
      RESTRICTED_SYNTAX,
    ]);
  });
  it('allows the dynamic admin client inside privileged/', async () => {
    expect(await ruleIds('apps/cms/src/privileged/worker/x.ts', `import('@/privileged/admin-client'); require('./admin-client')`)).toEqual([]);
  });
  it('allows other environment variables', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `const a = process.env.OTHER; const b = process.env['OTHER']; const { OTHER } = process.env`)).toEqual([]);
  });
  it.each([
    [`const k = process['env'].SUPABASE_SECRET_KEY`],
    [`const k = process['env']['SUPABASE_SECRET_KEY']`],
    [`const { SUPABASE_SECRET_KEY } = process['env']`],
  ])('forbids %s', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids reading SUPABASE_SECRET_KEY outside privileged/', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids the computed spelling', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `const k = process.env['SUPABASE_SECRET_KEY']`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids destructuring', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `const { SUPABASE_SECRET_KEY } = process.env`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds('apps/cms/src/editor/x.ts', `const { SUPABASE_SECRET_KEY: k } = process.env`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('applies outside apps/cms too', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('allows both inside privileged/', async () => {
    expect(
      await ruleIds(
        'apps/cms/src/privileged/worker/x.ts',
        `import { createAdminClient } from '@/privileged/admin-client'; const k = process.env.SUPABASE_SECRET_KEY`,
      ),
    ).toEqual([]);
  });
  it('allows the secret key in tools/cli', async () => {
    expect(await ruleIds('tools/cli/src/x.ts', `const k = process.env.SUPABASE_SECRET_KEY; const { SUPABASE_SECRET_KEY } = process.env`)).toEqual([]);
  });
});

// The tests below build their inputs so this file never contains the bare key name as a whole
// string: the boundary rules forbid that here too.
describe('secret key name', () => {
  it.each([
    [`import { env } from 'node:process'; const k = env.SUPABASE_SECRET_KEY`],
    [`const e = process.env; const k = e.SUPABASE_SECRET_KEY`],
    [`const k = globalThis.process.env.SUPABASE_SECRET_KEY`],
    ['const k = process.env[`SUPABASE_SECRET_KEY`]'],
    [`const k = Reflect.get(process.env, 'SUPABASE_SECRET_KEY')`],
    [`type E = { SUPABASE_SECRET_KEY: string }`],
  ])('forbids %s outside privileged/', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids a central env schema that names the key', async () => {
    expect(
      await ruleIds(
        'apps/cms/src/env.ts',
        `import { z } from 'zod'; export const env = z.object({ SUPABASE_SECRET_KEY: z.string() }).parse(process.env)`,
      ),
    ).toEqual([RESTRICTED_SYNTAX]);
  });
  // Shorthand syntax holds the name in two nodes at the same place; it is still one report.
  it.each([
    [`const { env: { SUPABASE_SECRET_KEY } } = process`],
    [`function f({ SUPABASE_SECRET_KEY } = process.env) {}`],
    [`const { SUPABASE_SECRET_KEY } = process.env as Record<string, string>`],
    [`({ SUPABASE_SECRET_KEY } = process.env)`],
    [`const { SUPABASE_SECRET_KEY = 'x' } = env`],
    [`const o = { SUPABASE_SECRET_KEY }`],
    [`import { SUPABASE_SECRET_KEY } from '@/env'`],
    [`export { SUPABASE_SECRET_KEY } from '@/env'`],
  ])('reports the shorthand %s exactly once', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it.each([
    [`import { SUPABASE_SECRET_KEY as k } from '@/env'`],
    [`import { k as SUPABASE_SECRET_KEY } from '@/env'`],
    [`export { SUPABASE_SECRET_KEY as k } from '@/env'`],
    [`export { k as SUPABASE_SECRET_KEY } from '@/env'`],
    [`const { k: SUPABASE_SECRET_KEY } = env`],
    [`const { SUPABASE_SECRET_KEY: k = 'x' } = env`],
  ])('still reports the renamed %s', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('reports each access once', async () => {
    expect(
      await ruleIds('apps/cms/src/editor/x.ts', `const k = process.env.SUPABASE_SECRET_KEY; const { SUPABASE_SECRET_KEY: j } = process.env`),
    ).toEqual([RESTRICTED_SYNTAX, RESTRICTED_SYNTAX]);
  });
  it('allows other names and strings that merely contain the key', async () => {
    expect(
      await ruleIds(
        'apps/cms/src/editor/x.ts',
        `const a = process.env.OTHER; const SUPABASE_SECRET_KEY_HINT = 1; const s = 'SUPABASE_SECRET_KEY is set'`,
      ),
    ).toEqual([]);
  });
  it.each([['apps/cms/src/privileged/env.ts'], ['tools/cli/src/env.ts']])('allows the name in %s', async (path) => {
    const code =
      `import { env } from 'node:process'; import { z } from 'zod';` +
      ` export const e = z.object({ SUPABASE_SECRET_KEY: z.string() }).parse(env);` +
      ` const k = Reflect.get(env, 'SUPABASE_SECRET_KEY'); const j = globalThis.process.env.SUPABASE_SECRET_KEY`;
    expect(await ruleIds(path, code)).toEqual([]);
  });
  it('exempts only eslint.config.mjs among root files', async () => {
    const code = `const KEY = 'SUPABASE_` + `SECRET_KEY'`;
    expect(await ruleIds('eslint.config.mjs', code)).toEqual([]);
    expect(await ruleIds('vitest.workspace.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
});

describe('inline configuration', () => {
  const secretRead = 'const k = process.env.SUPABASE_SECRET_KEY';
  // ESLint notes that the comment has no effect, then reports the violation.
  const ignoredComment = expect.stringMatching(/^note:.*noInlineConfig/);
  it.each([
    ['// eslint-disable-next-line no-restricted-syntax'],
    ['/* eslint-disable */'],
    ['/* eslint no-restricted-syntax: off */'],
  ])('%s does not silence a secret read', async (comment) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `${comment}\n${secretRead}`)).toEqual([ignoredComment, RESTRICTED_SYNTAX]);
  });
  it('does not silence a forbidden import', async () => {
    const code = `// eslint-disable-next-line no-restricted-imports\nimport { c } from '@/privileged/admin-client'`;
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([ignoredComment, IMPORT]);
  });
});

describe('tools/cli', () => {
  const path = 'tools/cli/src/x.ts';
  const adminClient = '../../../apps/cms/src/privileged/admin-client';
  it('forbids importing the admin client statically', async () => {
    expect(await ruleIds(path, `import { c } from '${adminClient}'`)).toEqual([IMPORT]);
  });
  it('forbids importing the admin client dynamically', async () => {
    expect(await ruleIds(path, `import('${adminClient}')`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(path, `require('${adminClient}')`)).toEqual([RESTRICTED_SYNTAX]);
  });
});

describe('alias forms', () => {
  it.each([
    [`import m from '~/modules/labak'`, IMPORT],
    [`import m from '#modules/labak'`, IMPORT],
    [`import m from 'modules/labak'`, IMPORT],
    [`import('~/modules/labak')`, RESTRICTED_SYNTAX],
    [`require('#modules/labak')`, RESTRICTED_SYNTAX],
    [`import('modules/labak')`, RESTRICTED_SYNTAX],
    [`import { c } from '#privileged/admin-client'`, IMPORT],
    [`import('#privileged/admin-client')`, RESTRICTED_SYNTAX],
  ])('forbids %s outside its zone', async (code, ruleId) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([ruleId]);
  });
  it('still allows the registry through each module form', async () => {
    const code = `import a from '~/modules/registry'; import b from '#modules/registry'; import c from 'modules/registry'; import('#modules/registry')`;
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([]);
  });
});

describe('ignores', () => {
  it('lints __tests__/fixtures folders outside tools/checks', async () => {
    expect(await ruleIds('apps/cms/src/editor/__tests__/fixtures/x.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([
      RESTRICTED_SYNTAX,
    ]);
  });
  it('still ignores the tools/checks fixtures', async () => {
    expect(await eslint.isPathIgnored(join(root, 'tools/checks/__tests__/fixtures/core-with-slug/bad.ts'))).toBe(true);
  });
});

describe('apps boundary', () => {
  it('forbids packages importing from apps', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `import x from '../../../apps/cms/src/x'`)).toEqual([IMPORT]);
  });
  it('forbids modules importing from apps', async () => {
    expect(await ruleIds('modules/labak/src/x.ts', `import x from '../../../apps/cms/src/x'`)).toEqual([IMPORT]);
  });
});

// ESLint 10 (and ESLint 9 with the v10_config_lookup_from_file flag) looks up the config next to
// each file, so a nested eslint.config.* would replace the root config for its folder. The lint
// script names the root config, which keeps it in force everywhere.
describe('lint script', () => {
  const lintArgs = (): string[] => {
    const script: string = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.lint;
    const [command, ...args] = script.split(/\s+/);
    expect(command).toBe('eslint');
    return args;
  };
  const eslintBin = join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');

  it('ignores a nested config that turns the boundary rules off', () => {
    const dir = tempDir('lint-lookup-');
    copyFileSync(join(root, 'eslint.config.mjs'), join(dir, 'eslint.config.mjs'));
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    mkdirSync(join(dir, 'apps', 'cms', 'src', 'editor'), { recursive: true });
    writeFileSync(
      join(dir, 'apps', 'cms', 'eslint.config.mjs'),
      `export default [{ files: ['**/*.ts'], rules: { 'no-restricted-syntax': 'off', 'no-restricted-imports': 'off' } }];\n`,
    );
    writeFileSync(join(dir, 'apps', 'cms', 'src', 'editor', 'x.ts'), 'export const k = process.env.SUPABASE_SECRET_KEY;\n');
    const lint = (args: string[]) =>
      spawnSync(process.execPath, [eslintBin, ...args], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, ESLINT_FLAGS: 'v10_config_lookup_from_file' },
      });

    // Without the root config named, the nested config wins: the setup really is a bypass.
    expect(lint(['.']).status).toBe(0);

    const result = lint(lintArgs());
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(join('apps', 'cms', 'src', 'editor', 'x.ts'));
    expect(result.stdout).toContain('no-restricted-syntax');
  }, 30_000);
});

describe('rich-text editor entry', () => {
  it.each([
    [`import { x } from '@litljomi/rich-text/editor'`, IMPORT],
    [`import { x } from '@litljomi/rich-text/editor/extra'`, IMPORT],
    [`import { x } from '../../rich-text/src/tiptap'`, IMPORT],
    [`import { x } from '../../rich-text/src/./tiptap'`, IMPORT],
    [`import { x } from '../../rich-text/./src/tiptap.ts'`, IMPORT],
    [`import { x } from '../../rich-text/src/../src/tiptap'`, IMPORT],
    [`import { x } from '..\\\\..\\\\rich-text\\\\src\\\\tiptap'`, IMPORT],
    [`import('@litljomi/rich-text/editor')`, RESTRICTED_SYNTAX],
    [`require('@litljomi/rich-text/editor')`, RESTRICTED_SYNTAX],
    ['import(`@litljomi/rich-text/editor`)', RESTRICTED_SYNTAX],
  ])('forbids %s in packages and modules', async (code, ruleId) => {
    expect(await ruleIds('packages/schema/src/x.ts', code)).toEqual([ruleId]);
    expect(await ruleIds('modules/labak/src/x.ts', code)).toEqual([ruleId]);
  });
  it('allows the CMS app to import the editor entry', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import { x } from '@litljomi/rich-text/editor'; import('@litljomi/rich-text/editor')`)).toEqual([]);
  });
  it('allows the main entry from packages', async () => {
    expect(await ruleIds('packages/schema/src/x.ts', `import { x } from '@litljomi/rich-text'`)).toEqual([]);
  });
  // Spec §3.1: a module depends only on the schema package and core extension-point types.
  it.each([
    [`import { x } from '@litljomi/rich-text'`, IMPORT],
    [`import { x } from '../../../packages/rich-text/src/index'`, IMPORT],
    [`import('@litljomi/rich-text')`, RESTRICTED_SYNTAX],
  ])('forbids %s in modules', async (code, ruleId) => {
    expect(await ruleIds('modules/labak/src/x.ts', code)).toEqual([ruleId]);
  });
  it('lets the rich-text package import its own files', async () => {
    expect(await ruleIds('packages/rich-text/src/x.ts', `import { x } from './tiptap.ts'; import { y } from '../tiptap'`)).toEqual([]);
  });
});

describe('module-to-module imports', () => {
  it.each([
    [`import m from '@litljomi/module-demo'`, IMPORT],
    [`import m from '@litljomi/module-demo/src/index'`, IMPORT],
    [`import m from '../../../modules/demo/src/index'`, IMPORT],
    [`import m from 'modules/demo'`, IMPORT],
    [`import('@litljomi/module-demo')`, RESTRICTED_SYNTAX],
    [`require('../../../modules/demo/src/index')`, RESTRICTED_SYNTAX],
    ['import(`@litljomi/module-demo`)', RESTRICTED_SYNTAX],
  ])('forbids %s inside a module', async (code, ruleId) => {
    expect(await ruleIds('modules/labak/src/x.ts', code)).toEqual([ruleId]);
  });
  it('allows a module to import the schema package, its own files and its fixtures', async () => {
    expect(
      await ruleIds('modules/labak/src/x.ts', `import { x } from '@litljomi/cms-schema'; import { y } from './y.ts'; import f from '../fixtures/news.json'`),
    ).toEqual([]);
  });
});

// Decision 35: the worker and cron route handlers may import the pipeline entry from privileged/
// (and internal-auth, their secret check), and nothing else from it; the secret-key and module
// rules still apply to them.
describe('worker and cron route exception', () => {
  const ROUTES = ['apps/cms/src/app/api/internal/worker/route.ts', 'apps/cms/src/app/api/cron/sweep/route.ts'];
  const pipelineImports = [
    `import { sweep } from '@/privileged/worker/pipeline'`,
    `import { sweep } from '@/privileged/worker/pipeline.ts'`,
    `import { sweep } from '../../../../privileged/worker/pipeline'`,
    `import('@/privileged/worker/pipeline')`,
    `import { verifyCronSecret } from '@/privileged/internal-auth'`,
    `import { verifyCronSecret } from '../../../../privileged/internal-auth.ts'`,
  ];
  it.each(ROUTES)('lets %s import the pipeline entry', async (path) => {
    expect(await ruleIds(path, pipelineImports.join('; '))).toEqual([]);
  });
  it.each(ROUTES.flatMap((path) => [
    [path, `import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [path, `import { x } from '@/privileged/worker/process-request'`, IMPORT],
    [path, `import { x } from '@/privileged/worker/pipeline/../../admin-client'`, IMPORT],
    [path, `import { x } from '@/privileged/worker/pipeline.ts/../../admin-client'`, IMPORT],
    [path, `import { x } from '@/privileged/./worker/pipeline'`, IMPORT],
    [path, `import { x } from '@/privileged\\\\worker\\\\pipeline'`, IMPORT],
    [path, `import { x } from '@/privileged\\\\worker/pipeline'`, IMPORT],
    [path, `import { x } from '@/privileged/worker'`, IMPORT],
    [path, `import { x } from '@/privileged/internal-auth/../admin-client'`, IMPORT],
    [path, `import { x } from '@/privileged/worker/internal-auth'`, IMPORT],
    [path, `import('@/privileged/admin-client')`, RESTRICTED_SYNTAX],
    [path, `require('../../../../privileged/admin-client')`, RESTRICTED_SYNTAX],
  ]))('still forbids, in %s, %s', async (path, code, ruleId) => {
    expect(await ruleIds(path, code)).toEqual([ruleId]);
  });
  it.each(ROUTES)('keeps the secret-key and module rules in %s', async (path) => {
    expect(await ruleIds(path, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(path, `import m from '@litljomi/module-labak'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `import('@/modules/labak/x')`)).toEqual([RESTRICTED_SYNTAX]);
  });
  // The exception is the two exact files: siblings, other routes and other extensions are not covered.
  it.each([
    'apps/cms/src/app/api/internal/worker/handler.ts',
    'apps/cms/src/app/api/internal/worker/route.tsx',
    'apps/cms/src/app/api/internal/worker/x/route.ts',
    'apps/cms/src/app/api/internal/other/route.ts',
    'apps/cms/src/app/api/cron/route.ts',
    'apps/cms/src/app/api/cron/sweep/route.js',
    'apps/cms/src/app/api/cron/sweep/__tests__/route.ts',
    'apps/cms/src/app/(editor)/route.ts',
    'apps/cms/src/app/route.ts',
    'apps/demo-site/src/app/api/cron/sweep/route.ts',
  ])('does not cover %s', async (path) => {
    expect(await ruleIds(path, `import { sweep } from '@/privileged/worker/pipeline'`)).toEqual([IMPORT]);
  });
  it('applies the exception to exactly the two route files', async () => {
    const config = (path: string) => eslint.calculateConfigForFile(join(root, path));
    const rule = async (path: string) => JSON.stringify((await config(path)).rules['no-restricted-imports']);
    const exempt = await rule(ROUTES[0]!);
    expect(await rule(ROUTES[1]!)).toBe(exempt);
    expect(await rule('apps/cms/src/app/api/internal/worker/x.ts')).not.toBe(exempt);
  });
});

// Decision 117.8 (§7.5): what marks the gaps of an unfinished draft is the preview's alone.
describe('the marks of an unfinished draft', () => {
  it.each([
    [`import { fillDraft } from '../preview/fill'`, IMPORT],
    [`import { judgeDraft } from '@/privileged/preview/draft'`, IMPORT],
    [`export * from '../preview/fill.ts'`, IMPORT],
    [`import('../preview/fill')`, RESTRICTED_SYNTAX],
    [`require('@/privileged/preview/fill')`, RESTRICTED_SYNTAX],
  ])('forbids %s in the worker and the rest of privileged/', async (code, ruleId) => {
    for (const path of ['worker/build-release.ts', 'worker/process-request.ts', 'worker/__tests__/x.test.ts', 'trash/purge.ts', 'x.ts']) {
      expect(await ruleIds(`apps/cms/src/privileged/${path}`, code), path).toEqual([ruleId]);
    }
  });
  it('forbids it in the rest of the app, as all of privileged/', async () => {
    for (const path of ['apps/cms/src/lib/x.ts', 'apps/cms/src/editor/x.ts', 'packages/schema/src/x.ts']) {
      expect(await ruleIds(path, `import { fillDraft } from '@/privileged/preview/fill'`), path).toEqual([IMPORT]);
    }
  });
  it('lets the preview use it, and the worker use what only sounds like it', async () => {
    expect(await ruleIds('apps/cms/src/privileged/preview/draft.ts', `import { fillDraft } from './fill'; import { callRpc } from '../worker/rpc'`)).toEqual([]);
    expect(await ruleIds('apps/cms/src/privileged/worker/x.ts', `import { previewPages } from '@/lib/preview-pages'`)).toEqual([]);
  });
});

// M3-10 (spec §7.5): the preview token route handler may import its entry,
// privileged/preview/token-route, and nothing else from privileged/; the other rules still apply.
describe('preview token route exception', () => {
  const ROUTE = 'apps/cms/src/app/api/preview-token/route.ts';
  it('lets the route import its entry', async () => {
    const code = [
      `import { previewTokenPost } from '@/privileged/preview/token-route'`,
      `import { previewTokenPost } from '@/privileged/preview/token-route.ts'`,
      `import { previewTokenPost } from '../../../privileged/preview/token-route'`,
    ].join('; ');
    expect(await ruleIds(ROUTE, code)).toEqual([]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { mintPreviewToken } from '@/privileged/preview/token'`, IMPORT],
    [`import { sweep } from '@/privileged/worker/pipeline'`, IMPORT],
    [`import { x } from '@/privileged/preview/token-route/../../admin-client'`, IMPORT],
    [`import { x } from '@/privileged\\\\preview\\\\token-route'`, IMPORT],
    [`import('@/privileged/admin-client')`, RESTRICTED_SYNTAX],
  ])('still forbids %s', async (code, ruleId) => {
    expect(await ruleIds(ROUTE, code)).toEqual([ruleId]);
  });
  it('keeps the secret-key and Supabase rules', async () => {
    expect(await ruleIds(ROUTE, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(ROUTE, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each([
    'apps/cms/src/app/api/preview-token/handler.ts',
    'apps/cms/src/app/api/preview-token/route.tsx',
    'apps/cms/src/app/api/preview/route.ts',
    'apps/cms/src/app/api/internal/worker/route.ts',
    'apps/cms/src/app/(editor)/route.ts',
  ])('does not cover %s', async (path) => {
    expect(await ruleIds(path, `import { previewTokenPost } from '@/privileged/preview/token-route'`)).toEqual([IMPORT]);
  });
});

// M3-11 (spec §7.5): the preview endpoint's route handler may import its entry,
// privileged/preview/endpoint-route, and nothing else from privileged/; the other rules still apply.
describe('preview endpoint route exception', () => {
  const ROUTE = 'apps/cms/src/app/api/preview/[tenant]/route.ts';
  it('lets the route import its entry', async () => {
    const code = [
      `import { previewGet } from '@/privileged/preview/endpoint-route'`,
      `import { previewGet } from '@/privileged/preview/endpoint-route.ts'`,
      `import { previewGet } from '../../../../privileged/preview/endpoint-route'`,
    ].join('; ');
    expect(await ruleIds(ROUTE, code)).toEqual([]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { readPreview } from '@/privileged/preview/endpoint'`, IMPORT],
    [`import { previewTokenPost } from '@/privileged/preview/token-route'`, IMPORT],
    [`import { x } from '@/privileged/preview/endpoint-route/../../admin-client'`, IMPORT],
    [`import { x } from '@/privileged\\\\preview\\\\endpoint-route'`, IMPORT],
    [`import('@/privileged/admin-client')`, RESTRICTED_SYNTAX],
  ])('still forbids %s', async (code, ruleId) => {
    expect(await ruleIds(ROUTE, code)).toEqual([ruleId]);
  });
  it('keeps the secret-key and Supabase rules', async () => {
    expect(await ruleIds(ROUTE, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(ROUTE, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each([
    'apps/cms/src/app/api/preview/t/route.ts',
    'apps/cms/src/app/api/preview/[tenant]/handler.ts',
    'apps/cms/src/app/api/preview/[tenant]/route.tsx',
    'apps/cms/src/app/api/preview-token/route.ts',
    'apps/cms/src/app/(editor)/route.ts',
  ])('does not cover %s', async (path) => {
    expect(await ruleIds(path, `import { previewGet } from '@/privileged/preview/endpoint-route'`)).toEqual([IMPORT]);
  });
});

// „Deila forskoðun“ (spec §7.5): the page's three routes import the reader's entry, the editor's actions the
// editor's, and neither the other's or anything else of privileged/.
describe('shared preview exceptions', () => {
  const ROUTES = ['read', 'open', 'answer'].map((act) => `apps/cms/src/app/api/shared-preview/${act}/route.ts`);
  const ACTIONS = 'apps/cms/src/app/(editor)/t/[tenant]/share-actions.ts';
  const READER = `import { sharedPreviewRead } from '@/privileged/preview/reader-route'`;
  const SHARE = `import { draftPreviews } from '@/privileged/preview/share-route'`;
  it('lets each import its own entry', async () => {
    for (const route of ROUTES) expect(await ruleIds(route, READER)).toEqual([]);
    expect(await ruleIds(ACTIONS, SHARE)).toEqual([]);
  });
  it('and not the other', async () => {
    for (const route of ROUTES) expect(await ruleIds(route, SHARE)).toEqual([IMPORT]);
    expect(await ruleIds(ACTIONS, READER)).toEqual([IMPORT]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { readShared } from '@/privileged/preview/shared'`, IMPORT],
    [`import { x } from '@/privileged/preview/reader-route/../../admin-client'`, IMPORT],
    [`import { x } from '@/privileged/preview/share-route/../token'`, IMPORT],
    [`import('@/privileged/admin-client')`, RESTRICTED_SYNTAX],
    [`const k = process.env.SUPABASE_SECRET_KEY`, RESTRICTED_SYNTAX],
    [`import { createClient } from '@supabase/supabase-js'`, IMPORT],
  ])('still forbids %s', async (code, ruleId) => {
    for (const path of [ROUTES[0]!, ACTIONS]) expect(await ruleIds(path, code)).toEqual([ruleId]);
  });
  it.each(['apps/cms/src/app/api/shared-preview/other/route.ts', 'apps/cms/src/app/shared-preview/page.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/actions.ts'])('does not cover %s', async (path) => {
    expect(await ruleIds(path, READER)).toEqual([IMPORT]);
    expect(await ruleIds(path, SHARE)).toEqual([IMPORT]);
  });
});

// The photo request (spec §8.1; decision 120): the sender's three routes import the sender's entry, the editor's actions the
// tray's, and neither the other's or anything else of privileged/.
describe('photo request exceptions', () => {
  const ROUTES = ['open', 'place', 'arrived'].map((act) => `apps/cms/src/app/api/photo-request/${act}/route.ts`);
  const ACTIONS = 'apps/cms/src/app/(editor)/t/[tenant]/photo-actions.ts';
  const SENDER = `import { photoRequestOpen } from '@/privileged/inbox/sender-route'`;
  const TRAY = `import { takePhotoAsEditor } from '@/privileged/inbox/tray-route'`;
  it('lets each import its own entry, and not the other', async () => {
    for (const route of ROUTES) expect([await ruleIds(route, SENDER), await ruleIds(route, TRAY)]).toEqual([[], [IMPORT]]);
    expect([await ruleIds(ACTIONS, TRAY), await ruleIds(ACTIONS, SENDER)]).toEqual([[], [IMPORT]]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { placePhoto } from '@/privileged/inbox/sender'`, IMPORT],
    [`import { x } from '@/privileged/inbox/sender-route/../tray'`, IMPORT],
    [`import { x } from '@/privileged/inbox/tray-route/../../admin-client'`, IMPORT],
    [`import('@/privileged/inbox/judging')`, RESTRICTED_SYNTAX],
    [`const k = process.env.SUPABASE_SECRET_KEY`, RESTRICTED_SYNTAX],
  ])('still forbids %s', async (code, ruleId) => {
    for (const path of [ROUTES[0]!, ACTIONS]) expect(await ruleIds(path, code)).toEqual([ruleId]);
  });
  it.each(['apps/cms/src/app/api/photo-request/other/route.ts', 'apps/cms/src/app/photo-request/page.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/asset-actions.ts'])('does not cover %s', async (path) => {
    expect([await ruleIds(path, SENDER), await ruleIds(path, TRAY)]).toEqual([[IMPORT], [IMPORT]]);
  });
});

// H2 (docs-1.0:docs/plans/2026-12-03-trash.md section 3): the trash's server actions may import their entry,
// privileged/trash/purge-route, and nothing else from privileged/; the other rules still apply.
describe('trash actions exception', () => {
  const ACTIONS = 'apps/cms/src/app/(editor)/t/[tenant]/trash-actions.ts';
  it('lets the actions import their entry', async () => {
    const code = [
      `import { purgeTrashedAsEditor } from '@/privileged/trash/purge-route'`,
      `import { purgeTrashedAsEditor } from '@/privileged/trash/purge-route.ts'`,
      `import { purgeTrashedAsEditor } from '../../../../privileged/trash/purge-route'`,
    ].join('; ');
    expect(await ruleIds(ACTIONS, code)).toEqual([]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { purgeTrashed } from '@/privileged/trash/purge'`, IMPORT],
    [`import { previewTokenPost } from '@/privileged/preview/token-route'`, IMPORT],
    [`import { x } from '@/privileged/trash/purge-route/../../admin-client'`, IMPORT],
    [`import { x } from '@/privileged\\\\trash\\\\purge-route'`, IMPORT],
    [`import('@/privileged/admin-client')`, RESTRICTED_SYNTAX],
  ])('still forbids %s', async (code, ruleId) => {
    expect(await ruleIds(ACTIONS, code)).toEqual([ruleId]);
  });
  it('keeps the secret-key and Supabase rules', async () => {
    expect(await ruleIds(ACTIONS, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(ACTIONS, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each([
    'apps/cms/src/app/(editor)/t/[tenant]/actions.ts',
    'apps/cms/src/app/(editor)/t/[tenant]/trash/page.tsx',
    'apps/cms/src/app/(editor)/t/[tenant]/trash-actions.tsx',
    'apps/cms/src/app/(editor)/t/x/trash-actions.ts',
    'apps/cms/src/app/api/preview-token/route.ts',
  ])('does not cover %s', async (path) => {
    expect(await ruleIds(path, `import { purgeTrashedAsEditor } from '@/privileged/trash/purge-route'`)).toEqual([IMPORT]);
  });
});

// Decision 122.7: the action that registers an upload may import privileged/refused/discard-route, which removes a
// refused one, and nothing else from privileged/; the other rules still apply.
describe('refused upload exception', () => {
  const ENTRY = `import { x } from '@/privileged/refused/discard-route'`;
  const PATH = 'apps/cms/src/app/(editor)/t/[tenant]/asset-actions.ts';
  it('lets the action import the entry, and nothing else privileged', async () => {
    expect(await ruleIds(PATH, ENTRY)).toEqual([]);
    for (const other of ['admin-client', 'refused/discard', 'trash/purge-route', 'inbox/tray-route', 'refused/discard-route/../../admin-client']) {
      expect(await ruleIds(PATH, `import { x } from '@/privileged/${other}'`), other).toEqual([IMPORT]);
    }
    expect(await ruleIds(PATH, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(PATH, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each(['apps/cms/src/app/(editor)/t/[tenant]/photo-actions.ts', 'apps/cms/src/editor/server/register-original.ts', 'apps/cms/src/app/(editor)/t/[tenant]/assets/page.tsx'])('does not cover %s', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([IMPORT]);
  });
});

// Decision 94: the five files that show who edits a tenant, invite and accept may import
// privileged/editors/editors-route, and nothing else from privileged/; the other rules still apply.
describe('editor invitations exception', () => {
  const ENTRY = `import { x } from '@/privileged/editors/editors-route'`;
  const FILES = [
    'apps/cms/src/app/(editor)/t/[tenant]/account/page.tsx',
    'apps/cms/src/app/(editor)/t/[tenant]/editor-actions.ts',
    'apps/cms/src/app/(editor)/page.tsx',
    'apps/cms/src/app/invitation/page.tsx',
    'apps/cms/src/app/invitation/actions.ts',
  ];
  it.each(FILES)('lets %s import the entry, and nothing else privileged', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([]);
    for (const other of ['admin-client', 'editors/editors', 'editors/mail', 'trash/purge-route', 'editors/editors-route/../../admin-client']) {
      expect(await ruleIds(path, `import { x } from '@/privileged/${other}'`), other).toEqual([IMPORT]);
    }
    expect(await ruleIds(path, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(path, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each(['apps/cms/src/account/SiteCard.tsx', 'apps/cms/src/app/(editor)/account/page.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/page.tsx', 'apps/cms/src/app/auth/password/actions.ts'])('does not cover %s', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([IMPORT]);
  });
});

// Decision 95: the route that names a history's publishers may import privileged/editors/publishers-route
// alone: not the editors' entry, which reads addresses.
describe('history publishers exception', () => {
  const ENTRY = `import { x } from '@/privileged/editors/publishers-route'`;
  const PATH = 'apps/cms/src/app/(editor)/t/[tenant]/account/publishers/route.ts';
  it('lets the route import the entry, and nothing else privileged', async () => {
    expect(await ruleIds(PATH, ENTRY)).toEqual([]);
    for (const other of ['admin-client', 'editors/editors-route', 'editors/editors', 'editors/mail', 'trash/purge-route', 'editors/publishers-route/../../admin-client']) {
      expect(await ruleIds(PATH, `import { x } from '@/privileged/${other}'`), other).toEqual([IMPORT]);
    }
    expect(await ruleIds(PATH, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(PATH, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each(['apps/cms/src/app/(editor)/t/[tenant]/account/page.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/actions.ts', 'apps/cms/src/editor/form/RevisionHistory.tsx'])('does not cover %s', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([IMPORT]);
  });
});

// The start page and its route for older activity (decision 111.5) may import privileged/editors/people-route
// alone, which gives names and never an address.
describe("the start page's names exception", () => {
  const ENTRY = `import { x } from '@/privileged/editors/people-route'`;
  const PATHS = ['apps/cms/src/app/(editor)/t/[tenant]/page.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/account/activity/route.ts'];
  it.each(PATHS)('lets %s import the entry, and nothing else privileged', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([]);
    for (const other of ['admin-client', 'editors/editors-route', 'editors/publishers-route', 'editors/editors', 'editors/people-route/../../admin-client']) {
      expect(await ruleIds(path, `import { x } from '@/privileged/${other}'`), other).toEqual([IMPORT]);
    }
    expect(await ruleIds(path, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it.each(['apps/cms/src/editor/server/activity.ts', 'apps/cms/src/editor/home/ActivityLog.tsx', 'apps/cms/src/app/(editor)/t/[tenant]/account/page.tsx'])('does not cover %s', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([IMPORT]);
  });
});

// SV-01 (decision 113.3): the „Hjálp“ dialog's server action may import privileged/mail/help-route alone:
// not the mail functions themselves, which take the secret-key client, nor any other entry.
describe('the request for help exception', () => {
  const ENTRY = `import { x } from '@/privileged/mail/help-route'`;
  const PATH = 'apps/cms/src/app/(editor)/t/[tenant]/help-actions.ts';
  it('lets the action import the entry, and nothing else privileged', async () => {
    expect(await ruleIds(PATH, ENTRY)).toEqual([]);
    for (const other of ['admin-client', 'mail/help', 'mail/editor-mail', 'mail/due', 'editors/editors-route', 'editors/editors', 'trash/purge-route', 'mail/help-route/../../admin-client']) {
      expect(await ruleIds(PATH, `import { x } from '@/privileged/${other}'`), other).toEqual([IMPORT]);
    }
    expect(await ruleIds(PATH, `import('@/privileged/admin-client')`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(PATH, `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds(PATH, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
  });
  it.each([
    'apps/cms/src/ui/HelpRequest.tsx',
    'apps/cms/src/ui/HelpDialog.tsx',
    'apps/cms/src/app/(editor)/t/[tenant]/layout.tsx',
    'apps/cms/src/app/(editor)/t/[tenant]/editor-actions.ts',
    'apps/cms/src/app/(editor)/t/x/help-actions.ts',
    'apps/cms/src/app/error.tsx',
  ])('does not cover %s', async (path) => {
    expect(await ruleIds(path, ENTRY)).toEqual([IMPORT]);
  });
});

// Decision 35 (Task 19): triggerWorker lives outside privileged/, in lib/, so the editor's publish
// action can call it. It needs no Supabase credentials, and lib/ (outside lib/supabase) gets no
// exception: privileged/, the secret key and Supabase libraries stay forbidden there.
describe('lib/worker-trigger.ts', () => {
  const PATH = 'apps/cms/src/lib/worker-trigger.ts';
  it('lints clean as written', async () => {
    const code = readFileSync(join(root, PATH), 'utf8');
    expect(await ruleIds(PATH, code)).toEqual([]);
  });
  it.each([
    [`import { createAdminClient } from '@/privileged/admin-client'`, IMPORT],
    [`import { processRequestById } from '../privileged/worker/process-request'`, IMPORT],
    [`import { createClient } from '@supabase/supabase-js'`, IMPORT],
    [`const k = process.env.SUPABASE_SECRET_KEY`, RESTRICTED_SYNTAX],
  ])('forbids %s there', async (code, ruleId) => {
    expect(await ruleIds(PATH, code)).toEqual([ruleId]);
  });
});

describe('admin client from editor routes', () => {
  it.each([
    'apps/cms/src/app/(editor)/t/[tenant]/actions.ts',
    'apps/cms/src/app/(editor)/t/[tenant]/[type]/page.tsx',
    'apps/cms/src/app/(editor)/layout.tsx',
  ])('forbids importing admin-client from %s', async (path) => {
    expect(await ruleIds(path, `import { createAdminClient } from '@/privileged/admin-client'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `import { createAdminClient } from '../../../../privileged/admin-client'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `import('@/privileged/admin-client')`)).toEqual([RESTRICTED_SYNTAX]);
  });
});

// Decision C-S2b (Task 17): in apps/cms, Supabase clients are created only in src/lib/supabase
// (publishable key) and src/privileged (secret key). Other code takes a client from those files.
describe('Supabase client libraries', () => {
  const code = [
    `import { createClient } from '@supabase/supabase-js'`,
    `import type { SupabaseClient } from '@supabase/supabase-js'`,
    `import { createServerClient } from '@supabase/ssr'`,
    `import { x } from '@supabase/supabase-js/dist/module'`,
  ];
  it.each(code)('forbids %s in apps/cms outside lib/supabase and privileged/', async (line) => {
    expect(await ruleIds('apps/cms/src/app/(editor)/t/[tenant]/actions.ts', line)).toEqual([IMPORT]);
    expect(await ruleIds('apps/cms/src/editor/x.ts', line)).toEqual([IMPORT]);
  });
  it('forbids the dynamic form', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import('@supabase/supabase-js')`)).toEqual([RESTRICTED_SYNTAX]);
  });
  it.each(['apps/cms/src/lib/supabase/server.ts', 'apps/cms/src/lib/supabase/browser.ts', 'apps/cms/src/privileged/admin-client.ts'])(
    'allows them in %s',
    async (path) => {
      expect(await ruleIds(path, code.join('; '))).toEqual([]);
    },
  );
  it('keeps the secret key out of lib/supabase', async () => {
    expect(await ruleIds('apps/cms/src/lib/supabase/server.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds('apps/cms/src/lib/supabase/server.ts', `import { c } from '@/privileged/admin-client'`)).toEqual([IMPORT]);
  });
  it.each(['packages/sdk/src/x.ts', 'modules/labak/src/x.ts'])('forbids them in %s', async (path) => {
    expect(await ruleIds(path, `import { createClient } from '@supabase/supabase-js'`)).toEqual([IMPORT]);
    expect(await ruleIds(path, `require('@supabase/ssr')`)).toEqual([RESTRICTED_SYNTAX]);
  });
});

// tests/integration holds the local secret key at run time (secretClient()), so app code reaches
// it only from test files.
describe('integration-test helpers', () => {
  it.each([
    `import { secretClient } from '../../../../tests/integration/src/clients'`,
    `import { secretClient } from '@litljomi/integration-tests/src/clients'`,
  ])('forbids %s in app source', async (line) => {
    expect(await ruleIds('apps/cms/src/privileged/worker/x.ts', line)).toEqual([IMPORT]);
    expect(await ruleIds('apps/cms/src/editor/x.ts', line)).toEqual([IMPORT]);
  });
  it('allows them in app test files', async () => {
    const line = `import { secretClient } from '../../../../../tests/integration/src/clients'`;
    expect(await ruleIds('apps/cms/src/privileged/worker/__tests__/x.integration.test.ts', line)).toEqual([]);
  });
});

// S6: packages and modules must not reach an app through its workspace package name either.
describe('app package names', () => {
  it.each([
    [`import x from 'cms'`, IMPORT],
    [`import x from 'cms/src/privileged/admin-client'`, IMPORT],
    [`import x from 'demo-site/src/x'`, IMPORT],
    [`import('cms')`, RESTRICTED_SYNTAX],
  ])('forbids %s in packages and modules', async (code, ruleId) => {
    expect(await ruleIds('packages/sdk/src/x.ts', code)).toContain(ruleId);
    expect(await ruleIds('modules/labak/src/x.ts', code)).toContain(ruleId);
  });
  it('allows packages whose names merely start with an app name', async () => {
    expect(await ruleIds('packages/sdk/src/x.ts', `import x from 'cmsx'; import y from 'demo-sites'`)).toEqual([]);
  });
});

// Task 14 review: only the editor entry (packages/rich-text/src/tiptap.ts) and its tests load Tiptap.
describe('Tiptap and ProseMirror imports', () => {
  it.each([
    [`import { Editor } from '@tiptap/core'`, IMPORT],
    [`import { EditorState } from '@tiptap/pm/state'`, IMPORT],
    [`import { Schema } from 'prosemirror-model'`, IMPORT],
    [`import('@tiptap/core')`, RESTRICTED_SYNTAX],
    [`require('prosemirror-state')`, RESTRICTED_SYNTAX],
  ])('forbids %s in packages outside the editor entry', async (code, ruleId) => {
    expect(await ruleIds('packages/rich-text/src/index.ts', code)).toEqual([ruleId]);
    expect(await ruleIds('packages/rich-text/src/renderer.tsx', code)).toEqual([ruleId]);
    expect(await ruleIds('packages/schema/src/x.ts', code)).toEqual([ruleId]);
    expect(await ruleIds('packages/sdk/src/x.ts', code)).toEqual([ruleId]);
  });
  it('forbids them in modules', async () => {
    expect(await ruleIds('modules/labak/src/x.ts', `import { Editor } from '@tiptap/core'`)).toEqual([IMPORT]);
  });
  it('allows them in the editor entry and its tests', async () => {
    const code = `import { Editor } from '@tiptap/core'; import StarterKit from '@tiptap/starter-kit'; import { Schema } from 'prosemirror-model'`;
    expect(await ruleIds('packages/rich-text/src/tiptap.ts', code)).toEqual([]);
    expect(await ruleIds('packages/rich-text/src/__tests__/tiptap.test.ts', code)).toEqual([]);
  });
  it('keeps the other package rules in the editor entry', async () => {
    expect(await ruleIds('packages/rich-text/src/tiptap.ts', `const k = process.env.SUPABASE_SECRET_KEY`)).toEqual([RESTRICTED_SYNTAX]);
    expect(await ruleIds('packages/rich-text/src/tiptap.ts', `import m from '@litljomi/module-labak'`)).toEqual([IMPORT]);
    expect(await ruleIds('packages/rich-text/src/tiptap.ts', `import x from '../../../apps/cms/src/x'`)).toEqual([IMPORT]);
  });
  it('allows the CMS app to use Tiptap', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import { Editor } from '@tiptap/core'`)).toEqual([]);
  });
});

// N1: a backslash counts as a path separator in every boundary path rule.
describe('backslash separators', () => {
  it.each([
    ['apps/cms/src/editor/x.ts', `import { c } from '../privileged\\\\admin-client'`, IMPORT],
    ['apps/cms/src/editor/x.ts', `import('@/privileged\\\\admin-client')`, RESTRICTED_SYNTAX],
    ['apps/cms/src/editor/x.ts', `import m from '@/modules\\\\labak'`, IMPORT],
    ['apps/cms/src/editor/x.ts', `import m from '@/modules/registry.x\\\\..\\\\labak'`, IMPORT],
    ['apps/cms/src/editor/x.ts', `import('./modules/registry.x\\\\..\\\\labak')`, RESTRICTED_SYNTAX],
    ['apps/cms/src/editor/x.ts', `import m from '..\\\\modules\\\\registry.x\\\\..\\\\labak'`, IMPORT],
    ['packages/sdk/src/x.ts', `import x from '..\\\\..\\\\..\\\\apps\\\\cms/src/x'`, IMPORT],
    ['modules/labak/src/x.ts', `import m from '..\\\\..\\\\demo\\\\src\\\\index'`, IMPORT],
  ])('in %s, forbids %s', async (path, code, ruleId) => {
    expect(await ruleIds(path, code)).toEqual([ruleId]);
  });
  it('still allows the registry', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import r from '..\\\\modules\\\\registry'`)).toEqual([]);
  });
});

// Task 16 review: a module reaching a sibling module by a relative path. The rule matches the
// names of the folders under modules/ as path segments of a relative specifier.
describe('module-to-module relative imports', () => {
  it.each([
    [`import m from '../../demo/src/index'`, IMPORT],
    [`import m from '../../demo'`, IMPORT],
    [`import('../../demo/src/index.ts')`, RESTRICTED_SYNTAX],
    [`export * from '../../demo/src/index'`, IMPORT],
    [`import '../../demo/fixtures/event.json'`, IMPORT],
    [`import m from '../../labak/../demo/src/index'`, IMPORT],
  ])('forbids %s from modules/labak', async (code, ruleId) => {
    expect(await ruleIds('modules/labak/src/x.ts', code)).toEqual([ruleId]);
  });
  it('forbids the reverse direction too', async () => {
    expect(await ruleIds('modules/demo/src/x.ts', `import m from '../../labak/src/index'`)).toEqual([IMPORT]);
  });
  it('allows a module its own files by relative path, including through its own folder name', async () => {
    expect(await ruleIds('modules/labak/src/a/x.ts', `import a from '../b'; import f from '../../fixtures/news.json'; import i from '../../../labak/src/index'`)).toEqual([]);
  });
  // Documented limit: a specifier that reaches a sibling without naming it (an absolute path, a
  // path built at run time, or `..` past the modules folder and back through a link) is not caught.
  it('does not catch an absolute path to a sibling module (documented limit)', async () => {
    expect(await ruleIds('modules/labak/src/x.ts', `import m from '/repo/modules-copy/x'`)).toEqual([]);
  });
});

// Spec §3.1: a site imports only the SDK, the rich-text main entry and its generated types (Task 26
// security r1 F3; Task 17 security r1). Checked on the demo site's source.
describe('site imports', () => {
  const SITE = 'apps/demo-site/src/app/events/x.ts';
  it.each([
    [`import '@litljomi/rich-text/editor'`, IMPORT],
    [`import { text } from '@litljomi/cms-schema'`, IMPORT],
    [`import x from '@litljomi/cms-sdk/src/client'`, IMPORT],
    [`import x from '@litljomi/module-demo'`, IMPORT],
    [`import x from '@tiptap/core'`, IMPORT],
    [`import x from '@supabase/supabase-js'`, IMPORT],
    [`import x from '../../../../cms/src/lib/supabase/server'`, IMPORT],
    [`import x from '../../../../../apps/cms/src/x'`, IMPORT],
    [`import x from 'cms/src/x'`, IMPORT],
    [`import x from '../../../../../modules/demo/src/index'`, IMPORT],
    [`import x from '../../../../../packages/schema/src/index'`, IMPORT],
    [`import('@litljomi/module-demo')`, RESTRICTED_SYNTAX],
    [`import('@litljomi/cms-schema')`, RESTRICTED_SYNTAX],
    [`import('../../../../cms/src/x')`, RESTRICTED_SYNTAX],
    [`require('@litljomi/rich-text/editor')`, RESTRICTED_SYNTAX],
  ])('forbids %s', async (code, ruleId) => {
    expect(await ruleIds(SITE, code)).toEqual([ruleId]);
  });
  it('allows the SDK, the rich-text main entry, Next.js, React and the site’s own files', async () => {
    const code = [
      `import { createCmsClient } from '@litljomi/cms-sdk'`,
      `import { RichText } from '@litljomi/rich-text'`,
      `import { notFound } from 'next/navigation'`,
      `import { revalidateTag } from 'next/cache'`,
      `import type { ReactNode } from 'react'`,
      `import { cms } from '../../lib/cms'`,
      `import type { EventEntry } from '../../types/cms'`,
      `import { EventDetail } from './event'`,
    ].join('\n');
    expect(await ruleIds(SITE, code)).toEqual([]);
  });
  it('does not apply to the site’s test harness, which builds fixtures with the schema package', async () => {
    expect(await ruleIds('apps/demo-site/e2e/fixtures/generate.ts', `import { text } from '@litljomi/cms-schema'`)).toEqual([]);
  });
});

// Task 17 security r1: the dynamic selectors match case-insensitively, as no-restricted-imports does.
describe('dynamic imports in another letter case', () => {
  it.each([
    [`import('@/Privileged/admin-client')`],
    [`require('@/PRIVILEGED/admin-client')`],
    ['import(`@/Privileged/admin-client`)'],
  ])('forbids %s outside privileged/', async (code) => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', code)).toEqual([RESTRICTED_SYNTAX]);
  });
  it('forbids a module import in another case', async () => {
    expect(await ruleIds('apps/cms/src/editor/x.ts', `import('@litljomi/Module-labak')`)).toEqual([RESTRICTED_SYNTAX]);
  });
});
