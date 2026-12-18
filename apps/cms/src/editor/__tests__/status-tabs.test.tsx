// @vitest-environment jsdom
// StatusTabs' own wiring of `onNavigate` and `onIntent`: a plain click is taken over without the
// navigation (the Link's onNavigate with preventDefault), and a tab without them is a plain link.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Link as Next calls it: onNavigate on a plain left click only; the navigation happens unless prevented.
const navigated = vi.hoisted(() => [] as string[]);
vi.mock('next/link', () => ({
  default: ({ href, onNavigate, children, prefetch: _prefetch, ...rest }: { href: string; onNavigate?: (e: { preventDefault: () => void }) => void; prefetch?: boolean; children: React.ReactNode } & Record<string, unknown>) => (
    <a
      href={href}
      {...rest}
      onClick={(event) => {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        let prevented = false;
        onNavigate?.({ preventDefault: () => (prevented = true) });
        if (!prevented) navigated.push(href);
      }}
    >
      {children}
    </a>
  ),
}));

const { StatusTabs } = await import('../StatusTabs');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  navigated.length = 0;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('StatusTabs', () => {
  it('takes a plain click over with onNavigate, without navigating, and hears intent on pointer and focus', async () => {
    const onNavigate = vi.fn();
    const onIntent = vi.fn();
    await act(async () => root.render(<StatusTabs label="Tímabil" tabs={[{ label: '7 dagar', href: '/x?dagar=7', current: false, onNavigate, onIntent }]} />));
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/x?dagar=7');
    await act(async () => link.click());
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(navigated).toEqual([]);
    await act(async () => link.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
    await act(async () => link.focus());
    expect(onIntent).toHaveBeenCalled();
  });

  it('leaves a modified click to the browser, and a tab without onNavigate navigates as a link', async () => {
    const onNavigate = vi.fn();
    await act(async () =>
      root.render(
        <StatusTabs
          label="Staða"
          tabs={[
            { label: 'A', href: '/a', current: true, onNavigate },
            { label: 'B', href: '/b', current: false },
          ]}
        />,
      ),
    );
    const [a, b] = [...container.querySelectorAll('a')];
    await act(async () => a!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })));
    expect(onNavigate).not.toHaveBeenCalled();
    await act(async () => b!.click());
    expect(navigated).toEqual(['/b']);
  });
});
