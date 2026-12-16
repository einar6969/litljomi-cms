// @vitest-environment jsdom
// The tabs of a workspace: what they say of the other pages, and how a link between two forms leaves one.
import { act, createElement, type ComponentProps, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { Publication } from '../publish/use-publication';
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
const { noteVersion } = await import('../seen-versions');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = '00000000-0000-4000-8000-0000000000b1';
const page = (type: string, label: string, within: string, status: string | null): WorkspacePage => ({ type, label, href: `/t/acme/${type}`, entryId: status === null ? null : `e-${type}`, status, words: { publish: `Birta ${type}`, published: `${label} hefur verið birt.`, within } });
const pages = (home: string, services: string | null, images: string | null) => [page('home', 'Forsíða', 'Forsíðu', home), page('services', 'Þjónusta', 'Þjónustu', services), page('images', 'Stakar myndir', 'Stökum myndum', images)];
const publication = (check?: 'draw' | 'still') => ({ check }) as Publication;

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
  const show = (p: WorkspacePage[], check?: 'draw' | 'still') => render(<OthersWait pages={p} current="home" publication={publication(check)} />);

  it('names what went out and where changes wait, in the module’s own forms', async () => {
    await show(pages('published', 'changed', 'published'), 'draw');
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu.');
    await show(pages('published', 'changed', 'draft'), 'draw');
    expect(text()).toBe('Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu og Stökum myndum.');
  });

  it('says nothing before this page saw its own publication confirmed, nor when nothing else waits', async () => {
    await show(pages('published', 'changed', 'published'));
    expect(text()).toBe('');
    await show(pages('published', 'changed', 'published'), 'still');
    expect(text()).toBe('');
    await show(pages('published', 'published', null), 'draw');
    expect(text()).toBe('');
  });
});

describe('useWorkspacePages', () => {
  const workspace: Workspace = { label: 'Uppsetning', pages: pages('published', 'changed', 'published') };
  function Shown({ live, read }: { live: boolean; read: () => Promise<never> }) {
    return <p>{useWorkspacePages({ workspace, tenantId: 't', live, read }).map((p) => `${p.type}:${p.status}`).join(' ')}</p>;
  }
  it('reads the other pages again once this one is confirmed, and keeps what it has when that fails', async () => {
    const read = vi.fn(async () => [{ id: 'e-home', type: 'home', status: 'published' }, { id: 'e-services', type: 'services', status: 'published' }] as never);
    await render(<Shown live={false} read={read} />);
    expect(read).not.toHaveBeenCalled();
    await render(<Shown live read={read} />);
    expect(read).toHaveBeenCalledExactlyOnceWith('t', ['home', 'services', 'images']);
    expect(text()).toBe('home:published services:published images:null');
    const failing = vi.fn(async () => null as never);
    await render(<Shown live read={failing} />);
    expect(failing).toHaveBeenCalled();
    expect(text()).toBe('home:published services:published images:null');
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
  it('offers to load the page anew when it cannot be read again', async () => {
    vi.useFakeTimers();
    noteVersion('offline', 5);
    await form('offline', 3);
    expect(container.querySelector('button')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(6000));
    expect(container.querySelector('button')!.textContent).toBe(t.editor.reload);
    vi.useRealTimers();
  });
  it('stays open while its own saves move the version on', async () => {
    await form('open', 3);
    noteVersion('open', 4);
    await form('open', 3);
    expect(text()).toBe('form 3');
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
