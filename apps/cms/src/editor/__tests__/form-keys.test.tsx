// @vitest-environment jsdom
// WR-14: the keys people already press. ⌘S (Ctrl+S) saves now, and the browser's own „save page“
// never opens; „?“ lists the keys there are, but not while typing and not over another dialog.
// ⌘Enter does nothing here: publishing stays a deliberate press (decision 113, WR-14).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the element but not its modal behaviour.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const { FormKeys, keyGroups, textKeys } = await import('../form/FormKeys');
const { isTyping } = await import('../SearchShortcut');

const k = t.editor.keys;
let container: HTMLDivElement;
let root: Root;
const onSave = vi.fn();

beforeEach(async () => {
  onSave.mockClear();
  container = document.createElement('div');
  container.innerHTML = '<input id="text" /><textarea id="area"></textarea><select id="pick"><option>a</option></select><div id="rich" contenteditable="true"><p id="para">texti</p></div><button id="btn">Hnappur</button>';
  document.body.append(container);
  const host = document.createElement('div');
  container.append(host);
  root = createRoot(host);
  await act(async () => root.render(<FormKeys onSave={onSave} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
});

/** Presses a key on an element (or the page), and answers whether the browser's own action was prevented. */
async function press(key: string, init: KeyboardEventInit = {}, on: Element = document.body): Promise<boolean> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => void on.dispatchEvent(event));
  return event.defaultPrevented;
}
const el = (id: string) => document.getElementById(id)!;
const dialog = () => document.querySelector<HTMLDialogElement>('dialog[data-testid="keys-dialog"]');

describe('⌘S in the entry form', () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])('saves now and keeps the browser\'s save dialog away (%o)', async (modifier) => {
    expect(await press('s', modifier)).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    // With Caps Lock on, the key is „S“.
    expect(await press('S', modifier)).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('works while typing in a field, a text area and the rich text', async () => {
    for (const id of ['text', 'area', 'para']) expect(await press('s', { metaKey: true }, el(id))).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(3);
  });

  it('a key held down saves once, and still never opens the browser\'s dialog', async () => {
    await press('s', { metaKey: true });
    expect(await press('s', { metaKey: true, repeat: true })).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('leaves the plain letter, ⌘⇧S and ⌥⌘S alone', async () => {
    expect(await press('s', {}, el('text'))).toBe(false);
    expect(await press('s', { metaKey: true, shiftKey: true })).toBe(false);
    expect(await press('s', { metaKey: true, altKey: true })).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('⌘Enter is not a key of the form: nothing is prevented, saved or published', async () => {
    expect(await press('Enter', { metaKey: true })).toBe(false);
    expect(await press('Enter', { ctrlKey: true }, el('text'))).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    // Nor is it listed: no row is ⌘ or Ctrl with Enter, and none publishes.
    for (const mac of [true, false]) {
      const rows = keyGroups(mac).flatMap((group) => group.rows);
      expect(rows.some((row) => row.keys.some((combo) => combo.includes('Enter') && (combo.includes('⌘') || combo.includes('Ctrl'))))).toBe(false);
      expect(rows.map((row) => row.does).join(' ')).not.toMatch(/birta/i);
    }
  });
});

describe('„?“ lists the keys', () => {
  it('those of code and tables only where a text of the form takes them, at any depth', () => {
    const rich = (over: object) => ({ key: 'b', kind: 'richText', label: 'B', required: false, ...over });
    const list = [{ key: 'l', kind: 'list', label: 'L', required: false, of: { key: 'g', kind: 'group', label: 'G', required: false, fields: [rich({ tables: true })] } }];
    expect(textKeys([rich({})])).toEqual({ code: false, tables: false });
    expect(textKeys([rich({ code: true }), ...list])).toEqual({ code: true, tables: true });
    const does = (text?: object) => keyGroups(true, text).flatMap((group) => group.rows.map((row) => row.does));
    expect(does({ code: false, tables: false })).toEqual(does());
    expect(does({ code: true, tables: true }).filter((row) => !does().includes(row))).toEqual([t.editor.richText.code, k.tableCell, k.tableRow]);
  });
  it('opens the dialog from the page and from a button, with the keys in groups', async () => {
    el('btn').focus();
    expect(await press('?', { shiftKey: true }, el('btn'))).toBe(true);
    const d = dialog()!;
    expect(d.open).toBe(true);
    expect(d.querySelector('h2')!.textContent).toBe(k.title);
    expect([...d.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([k.general, k.text, k.typed, k.lists]);
    expect(d.textContent).toContain(k.save);
    expect(d.textContent).toContain(k.search);
    expect(d.textContent).toContain(t.editor.richText.bold);
    expect(d.textContent).toContain(k.moveItem);
    // Every row is a name with its keys.
    for (const row of d.querySelectorAll('.keys-row')) {
      expect(row.querySelector('dt')!.textContent).not.toBe('');
      expect(row.querySelectorAll('dd kbd').length).toBeGreaterThan(0);
    }
  });

  it.each(['text', 'area', 'pick', 'para'])('does nothing while typing in #%s: the character is typed', async (id) => {
    expect(await press('?', { shiftKey: true }, el(id))).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('does nothing with ⌘, Ctrl or Alt held', async () => {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) expect(await press('?', modifier)).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('does nothing while another dialog or a menu is open', async () => {
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    expect(await press('?', {}, other)).toBe(false);
    expect(dialog()).toBeNull();
    other.remove();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    expect(await press('?')).toBe(false);
    expect(dialog()).toBeNull();
    menu.remove();
    expect(await press('?')).toBe(true);
    expect(dialog()).not.toBeNull();
  });

  it('pressed again while it is open, opens no second one; ⌘S still saves under it', async () => {
    await press('?');
    await press('?', {}, dialog()!);
    expect(document.querySelectorAll('dialog[data-testid="keys-dialog"]')).toHaveLength(1);
    expect(await press('s', { metaKey: true }, dialog()!)).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('without `help`, the form has ⌘S and no list of keys (the introduction above a list)', async () => {
    await act(async () => root.render(<FormKeys onSave={onSave} help={false} />));
    expect(await press('?')).toBe(false);
    expect(dialog()).toBeNull();
    expect(await press('s', { ctrlKey: true })).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('the keys listed', () => {
  it('are written for a Mac with its signs, and elsewhere with Ctrl, Alt and Shift', () => {
    const keysOf = (mac: boolean) => keyGroups(mac).flatMap((group) => group.rows.flatMap((row) => row.keys.flat()));
    expect(keysOf(true)).toEqual(expect.arrayContaining(['⌘', '⌥', '⇧', 'K', 'S']));
    expect(keysOf(true)).not.toEqual(expect.arrayContaining(['Ctrl']));
    expect(keysOf(false)).toEqual(expect.arrayContaining(['Ctrl', 'Alt', 'Shift', 'K', 'S']));
    expect(keysOf(false)).not.toEqual(expect.arrayContaining(['⌘']));
  });

  it('names the search, the save, the list itself, the text\'s keys and the keys that reorder', () => {
    const rows = keyGroups(true).flatMap((group) => group.rows);
    const keysFor = (does: string) => rows.find((row) => row.does === does)?.keys;
    expect(keysFor(k.search)).toEqual([['⌘', 'K']]);
    expect(keysFor(k.listSearch)).toEqual([['/']]);
    expect(keysFor(k.save)).toEqual([['⌘', 'S']]);
    expect(keysFor(k.show)).toEqual([['?']]);
    expect(keysFor(t.editor.richText.bold)).toEqual([['⌘', 'B']]);
    expect(keysFor(t.editor.richText.italic)).toEqual([['⌘', 'I']]);
    // ⌘K is the search's, and in a text with words selected or the caret in a link the link control's (WR-01).
    expect(keysFor(k.link)).toEqual([['⌘', 'K']]);
    expect(keyGroups(true).find((group) => group.label === k.text)!.rows.map((row) => row.does)).toContain(k.link);
    expect(keysFor(k.moveItem)).toEqual([['↑'], ['↓']]);
    expect(keysFor(k.moveLine)).toEqual([['⌥', '↑'], ['⌥', '↓']]);
  });
});

describe('the typing guard', () => {
  it('is true in a field, a text area, a select and inside text edited in place, false elsewhere', () => {
    for (const id of ['text', 'area', 'pick', 'rich', 'para']) expect(isTyping(el(id))).toBe(true);
    expect(isTyping(el('btn'))).toBe(false);
    expect(isTyping(document.body)).toBe(false);
    expect(isTyping(null)).toBe(false);
    expect(isTyping(window)).toBe(false);
  });
});
