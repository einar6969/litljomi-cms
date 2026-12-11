import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The documentation's links: a relative link in a Markdown file of this repository names a file that
// exists, and its `#fragment` a heading there. Web addresses are not fetched. Code spans and
// fenced code are not links, so a path in backticks (`docs-1.0:docs/…`, history) is not checked.

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const tracked = (): string[] =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(root, file)));

/** The text without fenced blocks and code spans. A code span ends in its paragraph, so a stray backtick hides no more than that. */
const prose = (text: string): string =>
  text
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[^\n]*$/gm, '')
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, ''))
    .join('\n\n');

/** A heading's fragment, as GitHub makes it. */
const slug = (heading: string): string =>
  heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

function fragments(file: string): Set<string> {
  const text = readFileSync(file, 'utf8').replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[^\n]*$/gm, '');
  const found = new Set<string>();
  for (const [, heading] of text.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*#*$/gm)) {
    const base = slug(heading!);
    let name = base;
    for (let n = 1; found.has(name); n += 1) name = `${base}-${n}`;
    found.add(name);
  }
  return found;
}

export function brokenLinks(file: string, text: string): string[] {
  const broken: string[] = [];
  // Only inline links are checked, so the other form is refused rather than passed over.
  for (const [definition] of prose(text).matchAll(/^ {0,3}\[[^\]]+\]:[ \t]+\S+/gm)) broken.push(`${definition}: write the link inline`);
  const targets = [...prose(text).matchAll(/\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)].map((m) => m[1]!);
  for (const target of targets) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const [path = '', fragment] = target.split('#');
    const to = path === '' ? file : resolve(dirname(file), decodeURIComponent(path));
    if (!existsSync(to)) broken.push(`${target}: no such file`);
    else if (fragment && statSync(to).isFile() && to.endsWith('.md') && !fragments(to).has(decodeURIComponent(fragment).toLowerCase()))
      broken.push(`${target}: no such heading`);
  }
  return broken;
}

describe('documentation links', () => {
  it('finds a missing file and a missing heading, and skips code and web addresses', () => {
    const here = join(root, 'CLAUDE.md');
    expect(brokenLinks(here, '[a](docs/nothing.md) [b](docs/decisions.md#999)')).toEqual([
      'docs/nothing.md: no such file',
      'docs/decisions.md#999: no such heading',
    ]);
    expect(brokenLinks(here, '[a](docs/decisions.md#72) `[b](nothing.md)` [c](https://example.com/x)\n```\n[d](nothing.md)\n```\n')).toEqual([]);
    expect(brokenLinks(here, "a stray ` here\n\n[a](nothing.md 'title') and ` there\n\n[r]: nothing.md")).toEqual([
      '[r]: nothing.md: write the link inline',
      'nothing.md: no such file',
    ]);
  });

  it.each(tracked())('%s', (file) => {
    expect(brokenLinks(join(root, file), readFileSync(join(root, file), 'utf8')), relative(root, file)).toEqual([]);
  });
});
