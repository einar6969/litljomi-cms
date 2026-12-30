import { HELP_TOPICS } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { keyGroups } from '@/editor/form/FormKeys';
import { PLACEHOLDER } from '@/editor/help/build';
import { helpText, LITERAL_KEYS, type HelpLine, type HelpValues } from '../help';
import { is } from '../is';

// SV-02: the help page's text names the interface's controls, so it is held to the interface. A
// control is never retyped: it is a key of is.ts in braces, which the page fills in. So an
// instruction can't name a button that isn't there, and a renamed one is renamed on the page.

type Tree = { readonly [key: string]: Tree | string };
const textAt = (path: string): unknown => path.split('.').reduce<unknown>((node, key) => (node !== null && typeof node === 'object' ? (node as Tree)[key] : undefined), is);

const textOf = (line: HelpLine): string => (typeof line === 'string' ? line : line.text);
/** Every string of the page's text, with where it stands. */
const all: [string, string][] = [
  ['lede', helpText.lede],
  ...HELP_TOPICS.flatMap((topic): [string, string][] => [
    [`tasks.${topic}.title`, helpText.tasks[topic].title],
    ...helpText.tasks[topic].lines.map((line, i): [string, string] => [`tasks.${topic}.lines.${i}`, textOf(line)]),
  ]),
  ['contact.before', helpText.contact.before],
  ['contact.after', helpText.contact.after],
  ...helpText.included.map((line, i): [string, string] => [`included.${i}`, line]),
];
const names = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map((match) => match[1]!);
/** The page's own values: a name without a dot. */
const VALUES: (keyof HelpValues)[] = ['library', 'orderedLists', 'passwordMin', 'email'];

describe('the help page\'s text', () => {
  it('has a task for every topic, and no other', () => {
    expect(Object.keys(helpText.tasks).sort()).toEqual([...HELP_TOPICS].sort());
  });

  it('is non-empty text everywhere, and a task is a heading over three to eight lines', () => {
    for (const [where, text] of all) expect(text.trim(), where).not.toBe('');
    // Up to six are said to any one tenant (editor/help/__tests__/build.test.ts): the rest are alternatives.
    for (const topic of HELP_TOPICS) {
      expect(helpText.tasks[topic].lines.length, topic).toBeGreaterThanOrEqual(3);
      expect(helpText.tasks[topic].lines.length, topic).toBeLessThanOrEqual(8);
    }
  });

  it('names only keys of is.ts and the page\'s own values', () => {
    for (const [where, text] of all) {
      for (const name of names(text)) {
        if (name.includes('.')) expect(typeof textAt(name), `${where}: {${name}}`).toBe('string');
        else expect(VALUES, `${where}: {${name}}`).toContain(name);
      }
      // Nothing that only looks like a name: every brace is one the page fills in.
      expect(text.replace(PLACEHOLDER, ''), where).not.toMatch(/[{}]/);
    }
  });

  it('retypes no control: inside „ “ stands one name in braces, or a key as it is pressed', () => {
    for (const [where, text] of all) {
      for (const [, quoted] of text.matchAll(/„([^“]*)“/g)) {
        if (LITERAL_KEYS.includes(quoted!)) continue;
        expect(quoted, where).toMatch(/^\{[A-Za-z][\w.]*\}$/);
      }
      // Quotes are the interface's own, and they pair.
      expect(text, where).not.toMatch(/["”]/);
      expect((text.match(/„/g) ?? []).length, where).toBe((text.match(/“/g) ?? []).length);
    }
  });

  it('writes the two literal keys as the list of keys has them', () => {
    const rows = keyGroups(true).flatMap((group) => group.rows);
    const keysOf = (does: string) => rows.find((row) => row.does === does)?.keys.flat();
    expect(LITERAL_KEYS).toEqual(['?', '/']);
    expect(keysOf(is.editor.keys.show)).toEqual(['?']);
    expect(keysOf(is.editor.keys.listSearch)).toEqual(['/']);
    // ⌘S and ⌘K, which the lines write out.
    expect(keysOf(is.editor.keys.save)).toEqual(['⌘', 'S']);
    expect(keysOf(is.editor.keys.search)).toEqual(['⌘', 'K']);
  });

  it('speaks in the product\'s voice: no exclamation mark, and nobody addressed as „skráð/ur“', () => {
    for (const [where, text] of all) {
      expect(text, where).not.toContain('!');
      expect(text, where).not.toMatch(/\p{L}\/(ur|ir|inn|in|n)(?!\p{L})/u);
      expect(text, where).toBe(text.trim());
    }
  });

  // docs/working.md, "What an editor sees": no text promises that withdrawn content is gone from
  // browsers, CDNs or search engines. The one line that names them says that copies may remain.
  it('promises nothing of browsers, caches or search engines', () => {
    const naming = all.filter(([, text]) => /vafra|skyndiminni|leitarvél/i.test(text));
    expect(naming.map(([where]) => where)).toEqual(['tasks.unpublishing.lines.5']);
    expect(naming[0]![1]).toMatch(/^Eldri afrit geta enn verið til/);
    for (const [where, text] of all) expect(text, where).not.toMatch(/hverfur (alls staðar|strax)|eytt af netinu|horfin af netinu/i);
  });

  it('keeps „Hvað er innifalið“ general: no amount, no time and no term of an agreement', () => {
    for (const line of helpText.included) {
      expect(line).not.toMatch(/\d/);
      expect(line).not.toMatch(/kr\.|krón|verð|gjald|klukkustund|virk(a|um) dag|innan \S+ (daga|tíma)/i);
    }
  });
});
