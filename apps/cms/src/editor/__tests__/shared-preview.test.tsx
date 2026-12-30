// @vitest-environment jsdom
// „Deila forskoðun“ on the entry's page (architecture §7.5): the dialog, the card and what each asks the server.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PreviewAnswer, Shared } from '../shared-preview';

const actions = vi.hoisted(() => ({ sharePreviewAction: vi.fn(), updateSharedPreviewAction: vi.fn(), closeSharedPreviewAction: vi.fn(), removePreviewAnswerAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/share-actions', () => actions);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
const { SharePreviewQuestion, SharedCard } = await import('../form/share/SharePreview');
const { useSharedPreview } = await import('../form/share/use-shared-preview');
type SharedPreview = import('../form/share/use-shared-preview').SharedPreview;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s = t.sharedPreview;
const NOW = Date.parse('2027-01-04T12:00:00Z');
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const KEY = 'k'.repeat(43);
const LINK = { id: '1', question: 'Er þetta rétt?', copy: 1, draft_version: 4, ends_at: '2027-01-11T10:00:00Z', files_changed: false };
const answer = (o: Partial<PreviewAnswer> = {}): PreviewAnswer => ({ id: 'a1', question: LINK.question, name: 'Jóna', verdict: 'change', comment: 'Röng <b>dagsetning</b>', draft_version: 4, copy_replaced: false, link_open: true, answered_on: '2027-01-04', place: 1, ...o });
const NOTHING: Shared = { link: null, answers: [] };

let container: HTMLDivElement;
let root: Root;
const settle = vi.fn<() => Promise<boolean>>();
const load = vi.fn<() => Promise<Shared>>();
const close = vi.fn();
const lock = vi.fn();
const writeText = vi.fn<(text: string) => Promise<void>>();
let state: SharedPreview;
let setVersion: (version: number) => void;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of [settle, load, close, lock, writeText, ...Object.values(actions)]) mock.mockReset();
  settle.mockResolvedValue(true);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function Page({ initial, card = false }: { initial: Shared | 'unread'; card?: boolean }) {
  const [version, set] = useState(4);
  setVersion = set;
  state = useSharedPreview({ tenant: { id: 't', slug: 'demo' }, userId: 'u', entryId: ENTRY, offered: true, initial, version, settle, savedVersion: () => version, labels: { startDate: 'Dagsetning' }, load });
  return card ? <SharedCard sharing={state} place="column" onOpen={() => undefined} /> : <SharePreviewQuestion sharing={state} blocked={false} close={close} lock={lock} />;
}
const show = (initial: Shared | 'unread' = NOTHING, card = false) => act(async () => root.render(<Page initial={initial} card={card} />));
const button = (words: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === words);
const click = (words: string) => act(async () => button(words)!.click());
const alert = () => container.querySelector('[role="alert"]')?.textContent;
const at = { tenant: 'demo', userId: 'u', entryId: ENTRY };

describe('the dialog, with no link open', () => {
  it('saves what is on the screen, makes a link of that version, and shows its address once', async () => {
    actions.sharePreviewAction.mockResolvedValue({ ok: true, key: KEY, shared: { link: LINK, answers: [] } });
    await show();
    await click(s.make);
    expect(settle).toHaveBeenCalledOnce();
    expect(actions.sharePreviewAction).toHaveBeenCalledExactlyOnceWith({ ...at, version: 4, question: s.questionDefault });
    expect(lock.mock.calls).toEqual([[true], [false]]);
    const address = `${window.location.origin}/shared-preview#${KEY}`;
    expect(container.querySelector<HTMLInputElement>('[data-testid="shared-address"]')!.value).toBe(address);
    writeText.mockResolvedValue();
    await click(s.copy);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(address);
    expect(button(s.copied)).toBeDefined();
    // The dialog closes: the key is nowhere to be read again.
    await act(async () => state.forget());
    expect(container.innerHTML).not.toContain(KEY);
    expect(container.textContent).toContain(s.asked.replace('{question}', LINK.question));
  });
  it('claims no copy the browser refused', async () => {
    actions.sharePreviewAction.mockResolvedValue({ ok: true, key: KEY, shared: null });
    await show();
    await click(s.make);
    writeText.mockRejectedValue(new Error('no'));
    await click(s.copy);
    expect(button(s.copied)).toBeUndefined();
    expect(alert()).toBe(s.copyFailed);
  });
  it('makes none when the draft could not be saved, and says what a draft lacks', async () => {
    settle.mockResolvedValueOnce(false);
    await show();
    await click(s.make);
    expect(alert()).toBe(s.errors.unsaved);
    expect(actions.sharePreviewAction).not.toHaveBeenCalled();
    actions.sharePreviewAction.mockResolvedValue({ ok: false, code: 'draft_invalid', fields: ['startDate'] });
    await click(s.make);
    expect(alert()).toBe(t.preview.invalid.replace('{reitir}', 'Dagsetning'));
    actions.sharePreviewAction.mockResolvedValue({ ok: false, code: 'conflict' });
    await click(s.make);
    expect(alert()).toBe(s.errors.conflict);
  });
});

describe('the dialog, with a link open', () => {
  it('says until when, and offers no newer copy while there is none', async () => {
    await show({ link: LINK, answers: [] });
    expect(container.textContent).toContain('Hlekkurinn er opinn til 11. jan. kl. 10:00.');
    expect(button(s.update)).toBeUndefined();
  });
  it('shows the newest draft in it when the editor says so', async () => {
    await show({ link: LINK, answers: [] });
    await act(async () => setVersion(5));
    actions.updateSharedPreviewAction.mockResolvedValue({ ok: true, shared: { link: { ...LINK, copy: 2, draft_version: 5 }, answers: [] } });
    await click(s.update);
    expect(actions.updateSharedPreviewAction).toHaveBeenCalledExactlyOnceWith({ ...at, version: 5 });
    expect(button(s.update)).toBeUndefined();
    expect(container.textContent).toContain(s.updated);
  });
  it('offers the newest too when only a caption, or another detail of a file, has changed', async () => {
    await show({ link: { ...LINK, files_changed: true }, answers: [] });
    expect(container.textContent).toContain(s.older);
    actions.updateSharedPreviewAction.mockResolvedValue({ ok: true, shared: null });
    await click(s.update);
    expect(actions.updateSharedPreviewAction).toHaveBeenCalledExactlyOnceWith({ ...at, version: 4 });
    // It could not be read again, and what was just done is known all the same.
    expect(button(s.update)).toBeUndefined();
  });
  it('closes it', async () => {
    await show({ link: LINK, answers: [] });
    actions.closeSharedPreviewAction.mockResolvedValue({ ok: true, shared: NOTHING });
    await click(s.close);
    expect(actions.closeSharedPreviewAction).toHaveBeenCalledExactlyOnceWith(at);
    expect(container.textContent).toContain(s.closed);
    expect(button(s.make)).toBeDefined();
  });
  it('makes another in its place, with the question it had', async () => {
    await show({ link: LINK, answers: [] });
    await click(s.another);
    expect(container.querySelector('textarea')!.value).toBe(LINK.question);
    await click(s.back);
    expect(button(s.close)).toBeDefined();
  });
  it('that ended meanwhile is read again', async () => {
    await show({ link: LINK, answers: [] });
    await act(async () => setVersion(5));
    actions.updateSharedPreviewAction.mockResolvedValue({ ok: false, code: 'not_open' });
    load.mockResolvedValue(NOTHING);
    await click(s.update);
    expect(button(s.make)).toBeDefined();
    expect(alert()).toBe(s.errors.not_open);
  });
});

describe('what is known when it could not be read after a change', () => {
  it('a link that was closed is not open', async () => {
    await show({ link: LINK, answers: [answer()] }, true);
    actions.closeSharedPreviewAction.mockResolvedValue({ ok: true, shared: null });
    await act(async () => void (await state.close()));
    expect(state.shared).toEqual({ link: null, answers: [answer({ link_open: false })] });
    expect(state.read).toBe(false);
    expect(container.textContent).not.toContain('Hlekkurinn er opinn til');
  });
  it('one that was updated shows the newest draft, and a removed answer is gone', async () => {
    await show({ link: LINK, answers: [answer()] }, true);
    await act(async () => setVersion(5));
    actions.updateSharedPreviewAction.mockResolvedValue({ ok: true, shared: null });
    await act(async () => void (await state.update()));
    expect(state.shared.link!.draft_version).toBe(5);
    actions.removePreviewAnswerAction.mockResolvedValue({ ok: true, shared: null });
    await act(async () => void (await state.remove(answer())));
    expect(state.shared.answers).toEqual([]);
  });
});

it('a page left open past the seven days says that no link is open', async () => {
  await show({ link: LINK, answers: [answer()] }, true);
  await act(async () => void (await vi.advanceTimersByTimeAsync(Date.parse(LINK.ends_at) - NOW - 1000)));
  expect(container.textContent).toContain('Hlekkurinn er opinn til');
  await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
  expect(container.textContent).toContain(s.shut);
  expect(container.querySelectorAll('[data-testid="preview-answer"]')).toHaveLength(1);
});

it('says that a new link ends the one that is open, also where the page may not know of it', async () => {
  await show('unread');
  expect(container.textContent).toContain(s.endsAny);
  await act(async () => root.unmount());
  root = createRoot(container);
  await show({ link: LINK, answers: [] });
  expect(container.textContent).not.toContain(s.endsThis);
  await click(s.another);
  expect(container.textContent).toContain(s.endsThis);
});

it('keeps the focus in the dialog when what was pressed goes', async () => {
  const inside = () => container.querySelector('.dlg-ask');
  const press = async (words: string) => {
    button(words)!.focus();
    await click(words);
  };
  await show({ link: LINK, answers: [] });
  await act(async () => setVersion(5));
  actions.updateSharedPreviewAction.mockResolvedValue({ ok: true, shared: { link: { ...LINK, draft_version: 5 }, answers: [] } });
  await press(s.update);
  expect(document.activeElement).toBe(inside());
  await press(s.another);
  expect(document.activeElement).toBe(inside());
  await press(s.back);
  expect(document.activeElement).toBe(inside());
  actions.closeSharedPreviewAction.mockResolvedValue({ ok: true, shared: NOTHING });
  await press(s.close);
  expect(document.activeElement).toBe(inside());
  actions.sharePreviewAction.mockResolvedValue({ ok: true, key: KEY, shared: { link: LINK, answers: [] } });
  await press(s.make);
  expect(document.activeElement).toBe(button(s.copy));
});

describe('the answers', () => {
  it('are plain text, by the name as it was typed, and say when the draft has changed since', async () => {
    await show({ link: LINK, answers: [answer()] }, true);
    const item = container.querySelector('[data-testid="preview-answer"]')!;
    expect(item.querySelector('b')).toBeNull();
    expect(item.textContent).toContain('Röng <b>dagsetning</b>');
    expect(item.textContent).toContain('Jóna, í dag');
    expect(item.textContent).not.toContain(s.changedSince);
    expect(container.textContent).toContain(s.names);
    await act(async () => setVersion(5));
    expect(item.textContent).toContain(s.changedSince);
  });
  it.each<[string, Partial<PreviewAnswer>, Shared['link'], boolean]>([
    ['the link shows another copy, of the same version of the draft', { copy_replaced: true }, LINK, true],
    ['a caption has changed since the link was made', {}, { ...LINK, files_changed: true }, true],
    ['so it has, and the answer came by an older link', { link_open: false }, { ...LINK, files_changed: true }, false],
    ['the link is closed, and nothing has changed', { link_open: false }, null, false],
  ])('say so by what was answered: %s', async (_what, o, link, since) => {
    await show({ link, answers: [answer(o)] }, true);
    expect(container.querySelector('[data-testid="preview-answer"]')!.textContent!.includes(s.changedSince)).toBe(since);
  });
  it('are to an older copy once the link has been updated, though it could not be read again', async () => {
    await show({ link: { ...LINK, files_changed: true }, answers: [answer()] }, true);
    actions.updateSharedPreviewAction.mockResolvedValue({ ok: true, shared: null });
    await act(async () => void (await state.update()));
    expect(state.shared).toEqual({ link: LINK, answers: [answer({ copy_replaced: true })] });
  });
  it('to another question than the open link asks says which it was', async () => {
    await show({ link: null, answers: [answer({ link_open: false })] }, true);
    expect(container.textContent).toContain(s.askedThen.replace('{question}', LINK.question));
    expect(container.textContent).toContain(s.shut);
  });
  it('are removed by any editor, and the focus stays in the card', async () => {
    await show({ link: LINK, answers: [answer()] }, true);
    actions.removePreviewAnswerAction.mockResolvedValue({ ok: true, shared: { link: LINK, answers: [] } });
    await click(s.remove);
    expect(actions.removePreviewAnswerAction).toHaveBeenCalledExactlyOnceWith({ ...at, answerId: 'a1' });
    expect(container.querySelector('[data-testid="preview-answer"]')).toBeNull();
    expect(document.activeElement).toBe(button(s.show));
  });
  it('that could not be read are never said to be none', async () => {
    await show('unread', true);
    expect(container.textContent).toContain(s.notRead);
    expect(container.textContent).not.toContain(s.shut);
  });
  it('are read again as the dialog opens', async () => {
    await show();
    load.mockResolvedValue({ link: LINK, answers: [answer()] });
    await act(async () => state.opened());
    expect(container.querySelectorAll('[data-testid="preview-answer"]')).toHaveLength(1);
  });
});
