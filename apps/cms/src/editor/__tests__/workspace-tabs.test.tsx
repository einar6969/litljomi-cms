// @vitest-environment jsdom
// The tabs of a workspace: what they say of the other pages, and how a link between two forms leaves one.
import { act, createElement, type ComponentProps, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { unsavedStore } from '../unsaved';
import { withStatuses, type Workspace, type WorkspacePage } from '../workspace';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
const EntryForm = vi.hoisted(() => vi.fn((props: { initialVersion: number }) => <p>form {props.initialVersion}</p>));
vi.mock('@/editor/form/EntryForm', () => ({ EntryForm }));

const { OthersWait, useWorkspacePages, WorkspaceTabs } = await import('../form/WorkspaceTabs');
const { FormLink, LeavingProvider } = await import('../form/leaving');
const { CurrentEntryForm } = await import('../form/CurrentEntryForm');
const { clearSavedVersions, noteSave, noteSavedVersion, noteVersion, SAVED_KEY_PREFIX } = await import('../seen-versions');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = '00000000-0000-4000-8000-0000000000b1';
const page = (type: string, label: string, within: string, status: string | null): WorkspacePage => ({ type, label, href: `/t/acme/${type}`, entryId: status === null ? null : `e-${type}`, status, words: { publish: `Birta ${type}`, published: `${label} hefur verið birt.`, within } });
const pages = (home: string, services: string | null, images: string | null) => [page('home', 'Forsíða', 'Forsíðu', home), page('services', 'Þjónusta', 'Þjónustu', services), page('images', 'Stakar myndir', 'Stökum myndum', images)];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (element: ReactElement) => act(async () => root.render(element));
const text = () => container.textContent!.replace(/\s+/g, ' ').trim();
const click = (el: Element, init: MouseEventInit = {}) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init })));

describe('WorkspaceTabs', () => {
  const tabs = () => [...container.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent, a.getAttribute('aria-current')]);

  it('says in words which pages have changes that are not on the site, this one by its own state', async () => {
    await render(<WorkspaceTabs label="Uppsetning" pages={pages('published', 'changed', 'draft')} current="home" unpublished={false} userId={USER} />);
    expect(tabs()).toEqual([['/t/acme/home', 'Forsíða', 'page'], ['/t/acme/services', 'Þjónusta Óbirt', null], ['/t/acme/images', 'Stakar myndir Óbirt', null]]);
    await render(<WorkspaceTabs label="Uppsetning" pages={pages('published', 'published', null)} current="home" unpublished userId={USER} />);
    expect(tabs().map((tab) => tab[1])).toEqual(['Forsíða Óbirt', 'Þjónusta', 'Stakar myndir']);
  });

  it('says when another page has changes only this browser tab holds', async () => {
    unsavedStore(USER).write('e-services', { version: 3, data: { a: 1 } });
    await render(<WorkspaceTabs label="Uppsetning" pages={pages('published', 'changed', 'published')} current="home" unpublished={false} userId={USER} />);
    expect(tabs().map((tab) => tab[1])).toEqual(['Forsíða', 'Þjónusta Óvistað', 'Stakar myndir']);
  });
});

describe('OthersWait', () => {
  const show = (p: WorkspacePage[], live: boolean) => render(<OthersWait pages={p} current="home" live={live} />);

  it('names what went out and where changes wait, in the module’s own forms', async () => {
    await show(pages('published', 'changed', 'published'), true);
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu.');
    await show(pages('published', 'changed', 'draft'), true);
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu og Stökum myndum.');
  });

  it('puts a page’s own words before its name, and says shared ones once', async () => {
    const [home, services, images] = pages('published', 'changed', 'changed') as [WorkspacePage, WorkspacePage, WorkspacePage];
    const about = { ...images, words: { ...images.words, before: 'á síðunni', within: '„Um okkur“' } };
    await show([home, about], true);
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn á síðunni „Um okkur“.');
    // The name alone is the link.
    expect(container.querySelector('a')!.textContent).toBe('„Um okkur“');
    await show([home, services, about], true);
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu og á síðunni „Um okkur“.');
    await show([home, about, services], true);
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn á síðunni „Um okkur“ og í Þjónustu.');
  });

  it('says nothing before this page saw its own publication confirmed, nor when nothing else waits', async () => {
    await show(pages('published', 'changed', 'published'), false);
    expect(text()).toBe('');
    await show(pages('published', 'published', null), true);
    expect(text()).toBe('');
  });
});

describe('useWorkspacePages', () => {
  const workspace: Workspace = { label: 'Uppsetning', pages: pages('published', 'published', 'published') };
  type Rows = { id: string; type: string; status: string }[] | null;
  const row = (type: string, status: string) => ({ id: `e-${type}`, type, status });
  function Shown({ live, read }: { live: boolean; read: () => Promise<Rows> }) {
    const { pages: now, afterLive } = useWorkspacePages({ workspace, tenantId: 't', live, read });
    return <p>{`${now.map((p) => `${p.type}:${p.status}`).join(' ')} ${afterLive}`}</p>;
  }

  it('reads the other pages as the form opens: a page the browser brought back holds old statuses', async () => {
    const read = vi.fn(async (): Promise<Rows> => [row('home', 'published'), row('services', 'changed'), row('images', 'published')]);
    await render(<Shown live={false} read={read} />);
    expect(read).toHaveBeenCalledExactlyOnceWith('t', ['home', 'services', 'images']);
    expect(text()).toBe('home:published services:changed images:published false');
  });

  it('once this page is live, speaks of the others only when they have been read after it', async () => {
    const answers: ((rows: Rows) => void)[] = [];
    const read = vi.fn(() => new Promise<Rows>((resolve) => answers.push(resolve)));
    await render(<Shown live={false} read={read} />);
    await render(<Shown live read={read} />);
    expect(read).toHaveBeenCalledTimes(2);
    expect(text()).toContain('false');
    await act(async () => answers[1]!([row('home', 'published'), row('services', 'changed'), row('images', 'published')]));
    expect(text()).toBe('home:published services:changed images:published true');
    // The older read answers last, and changes nothing.
    await act(async () => answers[0]!([row('home', 'changed'), row('services', 'published'), row('images', 'published')]));
    expect(text()).toBe('home:published services:changed images:published true');
  });

  // This page is confirmed on the site, and the editor comes back to the browser tab while the read
  // made after that is still on its way: two reads, both from after the confirmation.
  const twoAfterLive = async () => {
    const answers: ((rows: Rows) => void)[] = [];
    const read = vi.fn(() => new Promise<Rows>((resolve) => answers.push(resolve)));
    await render(<Shown live={false} read={read} />);
    await render(<Shown live read={read} />);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(read).toHaveBeenCalledTimes(3);
    return (n: number, rows: Rows) => act(async () => answers[n]!(rows));
  };
  const waiting = () => [row('home', 'published'), row('services', 'changed'), row('images', 'published')];

  it('a read that a newer one overtook still counts when the newer one fails', async () => {
    for (const order of [[1, 2], [2, 1]]) {
      const answer = await twoAfterLive();
      for (const n of order) await answer(n, n === 1 ? waiting() : null);
      expect(text()).toBe('home:published services:changed images:published true');
      await render(<></>);
    }
  });

  it('a newer read is enough when the one made at the confirmation fails', async () => {
    const answer = await twoAfterLive();
    await answer(1, null);
    expect(text()).toContain('false');
    await answer(2, waiting());
    expect(text()).toBe('home:published services:changed images:published true');
  });

  it('a read from before the confirmation that answers after it is not enough', async () => {
    const answer = await twoAfterLive();
    await answer(0, waiting());
    expect(text()).toBe('home:published services:changed images:published false');
    await answer(1, null);
    await answer(2, null);
    expect(text()).toContain('false');
  });

  it('keeps what it has when a read fails, and does not speak of the others from it', async () => {
    await render(<Shown live read={async () => null} />);
    expect(text()).toBe('home:published services:published images:published false');
  });
  it('a type with no entry has no status', () => {
    expect(withStatuses(workspace.pages, []).map((p) => [p.entryId, p.status])).toEqual([[null, null], [null, null], [null, null]]);
  });
});

describe('FormLink', () => {
  const link = () => container.querySelector('a')!;
  const show = (settle: () => Promise<boolean>, stuck = false) => render(<LeavingProvider value={{ settle, stuck }}><FormLink href="/t/acme/services">Þjónusta</FormLink></LeavingProvider>);

  it('saves first and then goes', async () => {
    let saved!: (ok: boolean) => void;
    await show(() => new Promise((resolve) => (saved = resolve)));
    await click(link());
    expect(router.push).not.toHaveBeenCalled();
    expect(link().getAttribute('aria-busy')).toBe('true');
    await act(async () => saved(true));
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/t/acme/services');
  });
  it('stays when the save fails, and goes at a second click, once the form says that it can’t save', async () => {
    await show(async () => false);
    await click(link());
    expect(router.push).not.toHaveBeenCalled();
    const settle = vi.fn(async () => false);
    await show(settle, true);
    await click(link());
    expect(settle).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledOnce();
  });
  it('leaves a click that opens a new tab to the browser', async () => {
    const settle = vi.fn(async () => true);
    await show(settle);
    await click(link(), { metaKey: true });
    expect(settle).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('CurrentEntryForm', () => {
  const form = (entryId: string, initialVersion: number) => render(createElement(CurrentEntryForm, { entryId, initialVersion } as ComponentProps<typeof CurrentEntryForm>));
  it('opens on the draft the page read', async () => {
    await form('fresh', 3);
    expect(text()).toBe('form 3');
    expect(router.refresh).not.toHaveBeenCalled();
  });
  it('reads a page again that the browser brought back with an older draft than this tab has saved', async () => {
    noteVersion('back', 5);
    await form('back', 3);
    expect(text()).toBe(t.singleton.opening);
    expect(router.refresh).toHaveBeenCalledOnce();
    await form('back', 5);
    expect(text()).toBe('form 5');
  });
  it('reads it once more when a save landed after the page was read again', async () => {
    noteVersion('raced', 5);
    await form('raced', 3);
    noteVersion('raced', 6);
    await form('raced', 5);
    expect(text()).toBe(t.singleton.opening);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    await form('raced', 6);
    expect(text()).toBe('form 6');
  });
  it('waits for a save this tab is sending, then reads the page again for it', async () => {
    let answer!: () => void;
    const save = noteSave('sending', new Promise<void>((resolve) => (answer = resolve)).then(() => noteVersion('sending', 4)));
    await form('sending', 3);
    expect(text()).toBe(t.singleton.opening);
    expect(router.refresh).not.toHaveBeenCalled();
    await act(async () => {
      answer();
      await save;
    });
    expect(router.refresh).toHaveBeenCalledOnce();
    await form('sending', 4);
    expect(text()).toBe('form 4');
  });
  it('opens on the draft there is when that save was refused', async () => {
    let fail!: (error: Error) => void;
    const save = noteSave('refused', new Promise<void>((_, reject) => (fail = reject)));
    await form('refused', 3);
    expect(text()).toBe(t.singleton.opening);
    await act(async () => {
      fail(new Error('offline'));
      await save.catch(() => undefined);
    });
    expect(text()).toBe('form 3');
  });
  it('offers to load the page anew when it cannot be read again', async () => {
    vi.useFakeTimers();
    noteVersion('offline', 5);
    await form('offline', 3);
    expect(container.querySelector('button')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(6000));
    expect(container.querySelector('button')!.textContent).toBe(t.editor.reload);
    vi.useRealTimers();
  });
  it('reads a page again that a reload brought from before the save the page before it heard of, and only once', async () => {
    // What that page left in the tab; its memory went with it.
    sessionStorage.setItem(`${SAVED_KEY_PREFIX}reloaded`, '6');
    await form('reloaded', 5);
    expect(text()).toBe(t.singleton.opening);
    expect(router.refresh).toHaveBeenCalledOnce();
    await form('reloaded', 6);
    expect(text()).toBe('form 6');
    // Taken as it was read: a server that really holds an older draft is not asked for ever.
    expect(sessionStorage.getItem(`${SAVED_KEY_PREFIX}reloaded`)).toBeNull();
  });
  it('keeps the version of an answered save in the tab until sign-out', () => {
    noteSavedVersion('kept', 7);
    expect(sessionStorage.getItem(`${SAVED_KEY_PREFIX}kept`)).toBe('7');
    clearSavedVersions();
    expect(sessionStorage.getItem(`${SAVED_KEY_PREFIX}kept`)).toBeNull();
  });
  it('stays open while its own saves move the version on', async () => {
    await form('open', 3);
    noteVersion('open', 4);
    await form('open', 3);
    expect(text()).toBe('form 3');
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
