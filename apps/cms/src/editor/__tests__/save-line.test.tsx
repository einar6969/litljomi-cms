// The save status: what is announced is the autosave's state alone, and what is seen never says saved
// while an edit waits.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import type { AutosaveState } from '../autosave';
import { SaveLine, SaveWord } from '../form/SaveLine';

const line = (state: AutosaveState, pending = false) => {
  const html = renderToStaticMarkup(<SaveLine state={state} pending={pending} />);
  const text = html.match(/<span>(.*?)<\/span>/)![1]!;
  return { status: html.includes('role="status"'), text, seen: text || html.match(/data-word="(.*?)"/)?.[1], icon: html.includes('<svg'), rest: html.includes('data-rest'), bad: html.includes('save-bad') };
};
const { saving, saved, notSaved } = t.editor;

describe('the save line', () => {
  it('says saved at rest, unannounced', () => {
    expect(line('idle')).toEqual({ status: true, text: '', seen: saved, icon: true, rest: true, bad: false });
  });
  it('says saving from the first edit, and announces it once the save is sent', () => {
    expect(line('idle', true)).toEqual({ status: true, text: '', seen: saving, icon: false, rest: false, bad: false });
    expect(line('saving', true)).toEqual({ status: true, text: saving, seen: saving, icon: false, rest: false, bad: false });
  });
  it('says saved when the save has landed', () => {
    expect(line('saved')).toEqual({ status: true, text: saved, seen: saved, icon: true, rest: false, bad: false });
  });
  it.each(['error', 'signed_out', 'conflict'] as const)('says not saved after %s, in red, and leaves the alert to the notice', (state) => {
    expect(line(state, true)).toEqual({ status: false, text: notSaved, seen: notSaved, icon: true, rest: false, bad: true });
  });
  it('says nothing for a new entry with nothing written in it: no word, no check, but the status that later speaks', () => {
    expect(renderToStaticMarkup(<SaveLine state="idle" pending={false} nothing asked={2} />)).toBe('<p role="status" class="save"></p>');
    expect(renderToStaticMarkup(<SaveWord state="idle" pending={false} nothing />)).toBe('');
  });
  it('says not saved, unannounced, while the tab’s copy waits for a choice', () => {
    expect(line('restored', true)).toEqual({ status: true, text: '', seen: notSaved, icon: false, rest: false, bad: false });
  });
});
