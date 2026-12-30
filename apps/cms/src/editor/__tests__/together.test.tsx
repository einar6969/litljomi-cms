// @vitest-environment jsdom
// Decision 117 on an entry's page: notes, who else has the entry open, and who saved it last.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { historyPage } from './history-fixtures';
import { NOTE_MAX, type Note, type People } from '../people';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
const noteActions = vi.hoisted(() => ({ addNoteAction: vi.fn(), changeNoteAction: vi.fn(), removeNoteAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/people-actions', () => noteActions);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');
const { lastSavedLine, presentLine } = await import('../form/together/use-together');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const n = t.people.notes;
const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const ME = '00000000-0000-4000-8000-0000000000b1';
const BIRKIR = '00000000-0000-4000-8000-0000000000b2';
const LITLJOMI = '00000000-0000-4000-8000-0000000000b3';
const PEOPLE: People = { ok: true, you: ME, invitations: 0, people: [{ id: ME, name: 'Anna', litljomi: false }, { id: BIRKIR, name: 'Birkir', litljomi: false }, { id: LITLJOMI, name: null, litljomi: true }] };
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'excerpt', kind: 'text', label: 'Inngangur', required: false },
];
const NOW = new Date('2026-12-30T12:00:00Z');
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, entry_id: ENTRY, field: null, text: `Texti ${id}`, remind_on: null, author_id: BIRKIR, written_on: '2026-12-29', place: 1, ...over });

let container: HTMLDivElement;
let root: Root;
let wide = true;
let others: string[] = [];
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers({ now: NOW });
  vi.clearAllMocks();
  wide = true;
  others = [];
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)' && wide, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ others })));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Over = Partial<Parameters<typeof EntryForm>[0]> & { notes?: Note[] | null; names?: Promise<People> };
const form = ({ notes = [], names = Promise.resolve(PEOPLE), ...over }: Over = {}) => (
  <EntryForm
    schemaVersion={1}
    tenant={TENANT}
    userId={ME}
    entryId={ENTRY}
    fields={FIELDS}
    titleKey="title"
    initialData={{ title: 'Upphaf', excerpt: 'Inngangur' }}
    initialVersion={3}
    together={{ notes: notes === null ? { ok: false, code: 'x' } : { ok: true, value: notes }, names }}
    {...over}
  />
);
const render = (over: Over = {}) => act(async () => root.render(form(over)));
const settle = () => act(async () => vi.advanceTimersByTimeAsync(50));

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.body.querySelector<T>(selector);
const card = () => $('[data-testid="entry-notes"]');
const listed = () => [...(card()?.querySelectorAll<HTMLElement>('.memo') ?? [])];
const button = (name: string, within: ParentNode | null = document.body) => [...(within?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
const press = (el: HTMLElement | null | undefined) => act(async () => el!.click());
const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((i) => i.textContent);
/** Radix opens on the pointer's press, or a key. */
const openMenu = async (trigger: HTMLElement | null | undefined) => {
  await act(async () => {
    trigger!.focus();
    trigger!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await settle();
};
const choose = async (name: string) => {
  await press([...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === name));
  await settle();
};
const type = async (el: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const field = () => $<HTMLTextAreaElement>('[data-testid="note-form"] textarea');
const write = async (text: string) => {
  await press(button(n.addNamed, card()));
  await type(field()!, text);
};

describe('the notes of an entry', () => {
  it('the newest stands first, with its lines as they were typed and never as markup, its author and its day', async () => {
    await render({ notes: [note('a', { place: 1, author_id: ME, written_on: '2026-10-03' }), note('b', { place: 2, text: 'Fyrri lína\n<b>síðari</b>' }), note('c', { place: 3, author_id: LITLJOMI, written_on: '2026-12-30' })] });
    expect(listed().map((el) => el.querySelector('.memo-text')!.textContent)).toEqual(['Texti c', 'Fyrri lína\n<b>síðari</b>', 'Texti a']);
    expect(card()!.querySelector('b')).toBeNull();
    expect(listed().map((el) => el.querySelector('.memo-by')!.textContent)).toEqual(['Litljómi, í dag', 'Birkir, í gær', 'Þú, 3. október']);
  });

  it('a dated note asks for a look from its day on, and stays once the day has passed', async () => {
    await render({ notes: [note('a', { remind_on: '2026-12-30', place: 3 }), note('b', { remind_on: '2026-12-01', place: 2 }), note('c', { remind_on: '2027-04-01', place: 1 })] });
    expect(listed().map((el) => [el.querySelector('.memo-day [aria-hidden="true"]:not(svg)')!.textContent, el.querySelector('.memo-day')!.hasAttribute('data-due')])).toEqual([['Í dag', true], ['1. desember', true], ['1. apríl 2027', false]]);
  });

  it('„Breyta“ is in its author\'s menu alone; „Fjarlægja“ is in every one', async () => {
    await render({ notes: [note('mine', { author_id: ME, place: 2 }), note('theirs')] });
    await openMenu($('[data-memo-menu="mine"]'));
    expect(items()).toEqual([n.change, n.remove]);
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    await openMenu($('[data-memo-menu="theirs"]'));
    expect(items()).toEqual([n.remove]);
  });

  it('says that they could not be read, and never that there are none; a note written then brings them', async () => {
    await render({ notes: null });
    expect(card()!.textContent).toContain(n.notRead);
    noteActions.addNoteAction.mockResolvedValue({ ok: true, notes: [note('a'), note('b', { place: 2 })] });
    await write('Nýr');
    await press(button(n.save));
    expect(card()!.textContent).not.toContain(n.notRead);
    expect(listed()).toHaveLength(2);
  });

  it('a note on a field that is gone stands in the card and says so; one on a field of the form is a way to it', async () => {
    await render({ notes: [note('a', { field: 'horfinn' }), note('b', { field: 'excerpt', place: 2 })] });
    expect(listed()).toHaveLength(1);
    expect(listed()[0]!.textContent).toContain(n.goneField);
    expect(listed()[0]!.textContent).toContain('Texti a');
    expect([...card()!.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Inngangur']);
    await press(card()!.querySelector('a'));
    expect(document.activeElement?.id).toBe('field-excerpt');
    expect($('[data-testid="field-notes"]')!.textContent).toContain('Texti b');
  });

  it('a note on the title, which is typed as the heading, stands with the entry\'s own', async () => {
    await render({ notes: [note('a', { field: 'title' })] });
    expect(listed()[0]!.textContent).toContain('Texti a');
    expect(listed()[0]!.textContent).not.toContain(n.goneField);
  });
});

describe('writing a note', () => {
  it('saves what was typed, shows the notes it is answered with, and touches nothing of the draft', async () => {
    noteActions.addNoteAction.mockResolvedValue({ ok: true, notes: [note('a'), note('new', { author_id: ME, place: 2, text: 'Athuga gjaldið' })] });
    await render({ notes: [note('a')] });
    const status = $('[role="status"]')!.textContent;
    await write('Athuga gjaldið');
    await type($<HTMLInputElement>('[data-testid="note-form"] input[type="date"]')!, '2027-04-01');
    await press(button(n.save));
    expect(noteActions.addNoteAction).toHaveBeenCalledExactlyOnceWith({ tenant: 'acme', entryId: ENTRY, field: null, text: 'Athuga gjaldið', remindOn: '2027-04-01' });
    expect(listed().map((el) => el.querySelector('.memo-text')!.textContent)).toEqual(['Athuga gjaldið', 'Texti a']);
    expect($('[data-testid="notes-said"]')!.textContent).toBe(n.added);
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect($('[role="status"]')!.textContent).toBe(status);
  });

  it('one that was written closes its form even when the notes could not be read after it, and the card says so', async () => {
    noteActions.addNoteAction.mockResolvedValue({ ok: true, notes: null });
    await render({ notes: [note('a')] });
    await write('Athuga gjaldið');
    await press(button(n.save));
    expect(field()).toBeNull();
    expect(card()!.textContent).toContain(n.notRead);
    expect($('[data-testid="notes-said"]')!.textContent).toBe(n.added);
  });

  it.each([
    ['error', n.failed],
    ['invalid', n.failed],
    ['too_many', n.tooMany],
    ['not_found', t.editor.history.entryGone],
    ['auth', n.signedOut],
  ])('a failure (%s) keeps the text and says why; trying again sends it', async (code, words) => {
    noteActions.addNoteAction.mockResolvedValueOnce({ ok: false, code }).mockResolvedValueOnce({ ok: true, notes: [note('a')] });
    await render();
    await write('Athuga gjaldið');
    await press(button(n.save));
    expect($('[data-testid="note-form"] [role="alert"]')!.textContent).toBe(words);
    expect(field()!.value).toBe('Athuga gjaldið');
    await press(button(n.save));
    expect(noteActions.addNoteAction).toHaveBeenCalledTimes(2);
    expect(field()).toBeNull();
  });

  it('an answer that never comes is a failure too, and one press sends it once', async () => {
    let fail = (_: Error) => {};
    noteActions.addNoteAction.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await render();
    await write('Athuga gjaldið');
    await press(button(n.save));
    await press(button(n.save));
    expect(noteActions.addNoteAction).toHaveBeenCalledOnce();
    await act(async () => fail(new Error('network')));
    expect($('[data-testid="note-form"] [role="alert"]')!.textContent).toBe(n.failed);
    expect(field()!.value).toBe('Athuga gjaldið');
  });

  it('what is typed outlives the form\'s own edits and a window that gets narrower', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 4 });
    await render();
    await write('Hálfur minnispunktur');
    await type($<HTMLInputElement>('#field-excerpt')!, 'Nýr inngangur');
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(field()!.value).toBe('Hálfur minnispunktur');
    wide = false;
    await render({ schemaVersion: 1 });
    expect(card()!.dataset.place).toBe('under');
    expect(field()!.value).toBe('Hálfur minnispunktur');
  });

  it('nothing but blanks can\'t be saved, nor more than a note takes; the length is counted near the limit', async () => {
    await render();
    await write('  \n ');
    expect(button(n.save)!.disabled).toBe(true);
    await type(field()!, 'a'.repeat(NOTE_MAX - 10));
    expect($('[data-testid="note-form"] .help-count')!.textContent).toContain(String(NOTE_MAX));
    expect(button(n.save)!.disabled).toBe(false);
    await type(field()!, 'a'.repeat(NOTE_MAX + 1));
    expect(button(n.save)!.disabled).toBe(true);
    expect($('[data-testid="note-form"] .fnote')).not.toBeNull();
  });

  it('gives the focus to the text, and back to the button when it is given up', async () => {
    await render();
    await press(button(n.addNamed, card()));
    expect(document.activeElement).toBe(field());
    await act(async () => button(n.cancel)!.focus());
    await press(button(n.cancel));
    expect(document.activeElement).toBe(button(n.addNamed, card()));
  });
});

describe('changing and removing one', () => {
  it('changing sends the text and the day, in the note\'s place; one that is gone meanwhile says so, and goes with the form', async () => {
    noteActions.changeNoteAction.mockResolvedValue({ ok: false, code: 'not_found' });
    await render({ notes: [note('mine', { author_id: ME, remind_on: '2027-01-02' })] });
    await openMenu($('[data-memo-menu="mine"]'));
    await choose(n.change);
    expect(document.activeElement).toBe(field());
    expect(field()!.value).toBe('Texti mine');
    await type(field()!, 'Betri texti');
    await press(button(n.save));
    expect(noteActions.changeNoteAction).toHaveBeenCalledExactlyOnceWith({ tenant: 'acme', entryId: ENTRY, noteId: 'mine', text: 'Betri texti', remindOn: '2027-01-02' });
    expect($('[data-testid="note-form"] [role="alert"]')!.textContent).toBe(n.gone);
    expect(field()!.value).toBe('Betri texti');
    await press(button(n.cancel));
    expect(listed()).toHaveLength(0);
  });

  it('removing one shows what is left and gives the focus to the next; a failure is said at the note, which stays', async () => {
    noteActions.removeNoteAction.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValueOnce({ ok: true, notes: [note('b')] });
    await render({ notes: [note('a', { place: 2 }), note('b')] });
    await openMenu($('[data-memo-menu="a"]'));
    await choose(n.remove);
    expect(listed()[0]!.querySelector('[role="alert"]')!.textContent).toBe(n.removeFailed);
    await openMenu($('[data-memo-menu="a"]'));
    await choose(n.remove);
    expect(noteActions.removeNoteAction).toHaveBeenLastCalledWith({ tenant: 'acme', entryId: ENTRY, noteId: 'a' });
    expect(listed().map((el) => el.querySelector('.memo-text')!.textContent)).toEqual(['Texti b']);
    expect(document.activeElement).toBe($('[data-memo-menu="b"]'));
    expect($('[data-testid="notes-said"]')!.textContent).toBe(n.removed);
  });

  it('the browser\'s Back brings the page as it was read: what this tab has changed since is still there', async () => {
    const together = { notes: { ok: true as const, value: [note('a')] }, names: Promise.resolve(PEOPLE) };
    noteActions.removeNoteAction.mockResolvedValue({ ok: true, notes: [] });
    await render({ together });
    await openMenu($('[data-memo-menu="a"]'));
    await choose(n.remove);
    await act(async () => root.render(null));
    await render({ together });
    expect(listed()).toHaveLength(0);
  });
});

describe('where the notes are', () => {
  it('without a column: nothing under the title while there are none, and „Meira“ writes the first', async () => {
    wide = false;
    await render();
    expect(card()).toBeNull();
    await openMenu($('.bar-menu > button'));
    await choose(n.addNamed);
    expect(card()!.dataset.place).toBe('under');
    expect(document.activeElement).toBe(field());
    await press(button(n.cancel));
    expect(card()).toBeNull();
  });

  it('without a column: under the title once there is one, and then „Meira“ has no second way', async () => {
    wide = false;
    await render({ notes: [note('a')], trashable: true });
    expect(card()!.dataset.place).toBe('under');
    await openMenu($('.bar-menu > button'));
    expect(items()).not.toContain(n.addNamed);
  });

  it('a single page has no column, however wide the window is', async () => {
    await render({ frame: 'page', fixedHeading: 'Um okkur', notes: [note('a')] });
    expect(card()!.dataset.place).toBe('under');
  });

  it('an introduction above a list shows none of it, and says nothing of being open', async () => {
    await render({ inline: { publish: 'Birta' }, together: undefined, frame: 'page', fixedHeading: 'Inngangur' });
    expect(card()).toBeNull();
    expect($('.lab-end')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('a field\'s notes', () => {
  it('have a mark at the label, outside the field\'s name, and open under it with their age as the field gets the focus', async () => {
    await render({ notes: [note('a', { field: 'excerpt', written_on: '2026-09-30' })] });
    const input = $<HTMLInputElement>('#field-excerpt')!;
    expect(input.labels![0]!.textContent).toBe('Inngangur');
    expect(button(n.hasNote)!.getAttribute('aria-expanded')).toBe('false');
    expect($('[data-testid="field-notes"]')).toBeNull();
    await act(async () => input.focus());
    expect(button(n.hasNote)!.getAttribute('aria-expanded')).toBe('true');
    expect($('[data-testid="field-notes"]')!.textContent).toContain('Texti a');
    expect($('[data-testid="field-notes"]')!.textContent).toContain('Birkir, fyrir 3 mánuðum');
    // Closed by the mark, it stays closed as the focus comes and goes.
    await press(button(n.hasNote));
    await act(async () => input.blur());
    await act(async () => input.focus());
    expect($('[data-testid="field-notes"]')).toBeNull();
  });

  it('a new one is written under the field, and names it', async () => {
    noteActions.addNoteAction.mockResolvedValue({ ok: true, notes: [note('new', { field: 'excerpt', author_id: ME, text: 'Stutt' })] });
    await render();
    await press(button(n.addToField));
    expect($('[data-testid="field-notes"]')!.contains(field())).toBe(true);
    expect(document.activeElement).toBe(field());
    await type(field()!, 'Stutt');
    await press(button(n.save));
    expect(noteActions.addNoteAction).toHaveBeenCalledExactlyOnceWith({ tenant: 'acme', entryId: ENTRY, field: 'excerpt', text: 'Stutt', remindOn: null });
    expect($('[data-testid="field-notes"]')!.textContent).toContain('Stutt');
    expect(button(n.hasNote)).toBeDefined();
  });
});

describe('who else has the entry open', () => {
  it('is said by name, politely and not as the page\'s status', async () => {
    others = [BIRKIR];
    await render();
    const said = $('[data-testid="here"]')!;
    expect(said.textContent).toBe('Birkir er með þessa færslu opna');
    expect(said.getAttribute('aria-live')).toBe('polite');
    expect(document.body.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it('is never Litljómi, nor anybody while the names are not known', async () => {
    others = [LITLJOMI];
    await render();
    expect($('[data-testid="here"]')!.textContent).toBe('');
    expect($('.here-av')).toBeNull();
    others = [BIRKIR];
    await act(async () => root.render(null));
    await render({ names: Promise.reject(new Error('no names')) });
    expect($('[data-testid="here"]')!.textContent).toBe('');
    expect($('.here-av')).toBeNull();
  });

  it('two or more share one sentence', () => {
    const who = (name: string) => ({ name, tone: 'other' as const, initials: '' });
    expect(presentLine([])).toBe('');
    expect(presentLine([who('Birkir'), who('Sara')])).toBe('Birkir og Sara eru með þessa færslu opna');
    expect(presentLine([who('Birkir'), who('Sara'), who('Jón')])).toBe('Birkir, Sara og Jón eru með þessa færslu opna');
  });
});

describe('who saved the draft last', () => {
  const draft = { version: 3, saved_at: '2026-12-29T16:20:00Z', saved_by: BIRKIR };
  const line = () => $('[data-testid="last-saved"]')?.textContent ?? null;

  it('is said while it was somebody else, and gone once the reader\'s own save has gone through', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 4 });
    await render({ history: historyPage([], { draft }) });
    expect(line()).toBe('Birkir breytti síðast, í gær, 16:20');
    await type($<HTMLInputElement>('#field-excerpt')!, 'Nýr inngangur');
    expect(line()).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(actions.saveDraftAction).toHaveBeenCalledOnce();
    expect(line()).toBeNull();
  });

  it('names Litljómi, and never the reader; before the names have come it says nothing', () => {
    const say = (saved_by: string | null, people: People | null = PEOPLE) => lastSavedLine({ people, userId: ME, draft: { ...draft, saved_by } as typeof draft, version: 3, now: NOW });
    expect(say(LITLJOMI)).toBe('Litljómi breytti síðast, í gær, 16:20');
    expect(say(ME)).toBeNull();
    expect(say(null)).toBeNull();
    expect(say(BIRKIR, null)).toBeNull();
    expect(say(BIRKIR, { ok: false })).toBe('Annar ritstjóri breytti síðast, í gær, 16:20');
  });
});
