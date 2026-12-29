// @vitest-environment jsdom
// ⌘K opens universal search anywhere in a tenant (ui/Sidebar), but not where something took the key
// first: a text with words selected, or the caret in a link, opens „Tengill“ and marks the event as
// handled (WR-01, editor/form/rich-text-links).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSearchKey } from '../search-key';

vi.mock('next/navigation', () => ({ usePathname: () => '/t/acme', useRouter: () => ({ push: () => undefined }) }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../SearchPalette', () => ({ default: () => <div data-testid="palette" /> }));

const { Sidebar } = await import('../Sidebar');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no media queries: the sidebar asks one where its account menu should open.
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;

let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  container = document.createElement('div');
  container.innerHTML = '<div id="text" contenteditable="true"></div><div id="host"></div>';
  document.body.append(container);
  root = createRoot(container.querySelector('#host')!);
  await act(async () => root.render(<Sidebar tenant={{ slug: 'acme', name: 'Acme' }} account={{ email: 'a@b.is', href: '/account' }} signOut={async () => undefined} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const palette = () => document.querySelector('[data-testid="palette"]');
const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...init });
/** Sends the key from the text, and answers whether the sidebar took it. */
async function press(event: KeyboardEvent): Promise<boolean> {
  const before = event.defaultPrevented;
  await act(async () => void container.querySelector('#text')!.dispatchEvent(event));
  await act(async () => vi.dynamicImportSettled());
  return !before && event.defaultPrevented;
}

describe('⌘K and the sidebar', () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])('opens the search from anywhere, a text included (%o)', async (modifier) => {
    expect(await press(key(modifier))).toBe(true);
    expect(palette()).not.toBeNull();
  });

  it('leaves a key that was already taken alone: the search stays closed', async () => {
    const event = key({ metaKey: true });
    // What the text does when the key is its own: ProseMirror prevents the default of a handled key.
    container.querySelector('#text')!.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    await act(async () => void container.querySelector('#text')!.dispatchEvent(event));
    await act(async () => vi.dynamicImportSettled());
    expect(event.defaultPrevented).toBe(true);
    expect(palette()).toBeNull();
    // The next press, not taken, opens it as always.
    expect(await press(key({ metaKey: true }))).toBe(true);
    expect(palette()).not.toBeNull();
  });

  it('is ⌘K or Ctrl+K alone, in either case', () => {
    for (const taken of [{ metaKey: true }, { ctrlKey: true }, { metaKey: true, key: 'K' }]) expect(isSearchKey(key(taken))).toBe(true);
    for (const other of [{}, { metaKey: true, shiftKey: true }, { ctrlKey: true, altKey: true }, { metaKey: true, key: 'j' }]) expect(isSearchKey(key(other))).toBe(false);
  });
});
