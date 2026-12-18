// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InfoTip } from '../InfoTip';

// React's act() warns unless the environment says it is a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

async function render(): Promise<void> {
  const mounted = createRoot(document.body.appendChild(document.createElement('div')));
  root = mounted;
  await act(async () =>
    mounted.render(
      <>
        <p>
          Gestir <InfoTip label="Hvað merkir „Gestir“?">Áætlaður fjöldi gesta.</InfoTip>
        </p>
        <p>
          Heimsóknir <InfoTip label="Hvað merkir „Heimsóknir“?">Fjöldi heimsókna.</InfoTip>
        </p>
        <button type="button" id="elsewhere">
          Annað
        </button>
      </>,
    ),
  );
}

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button.tip-btn')];
const tips = () => [...document.querySelectorAll<HTMLElement>('[role="tooltip"]')];
const isOpen = (i = 0) => tips()[i]!.hasAttribute('data-open');

/** A pointer event of the given kind; React's enter and leave come from `pointerover` and `pointerout`. */
function pointer(target: EventTarget, type: string, pointerType: 'mouse' | 'touch' | 'pen' = 'mouse', relatedTarget: EventTarget | null = null) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget: relatedTarget as Element | null });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}
const enter = (target: Element, type: 'mouse' | 'touch' = 'mouse') => act(async () => pointer(target, 'pointerover', type, document.body));
const leave = (target: Element, to: Element = document.body) => act(async () => pointer(target, 'pointerout', 'mouse', to));
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const key = (k: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

describe('<InfoTip />', () => {
  it('is a real button with its own name, described by its tooltip, not a native title', async () => {
    await render();
    const [button] = buttons();
    expect(button!.type).toBe('button');
    expect(button!.getAttribute('aria-label')).toBe('Hvað merkir „Gestir“?');
    expect(button!.hasAttribute('title')).toBe(false);
    const id = button!.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    expect(document.getElementById(id!)?.getAttribute('role')).toBe('tooltip');
    expect(document.getElementById(id!)?.textContent).toBe('Áætlaður fjöldi gesta.');
    expect(isOpen()).toBe(false);
  });

  it('opens under a mouse after a short pause, and closes a moment after it leaves', async () => {
    await render();
    await enter(buttons()[0]!);
    expect(isOpen()).toBe(false);
    await wait(200);
    expect(isOpen()).toBe(true);
    await leave(buttons()[0]!);
    expect(isOpen()).toBe(true);
    await wait(300);
    expect(isOpen()).toBe(false);
  });

  it('opens nothing for a pointer that only passes over it', async () => {
    await render();
    await enter(buttons()[0]!);
    await wait(50);
    await leave(buttons()[0]!);
    await wait(500);
    expect(isOpen()).toBe(false);
  });

  it('stays open while the pointer moves onto the tooltip itself (WCAG 1.4.13, hoverable)', async () => {
    await render();
    await enter(buttons()[0]!);
    await wait(200);
    await leave(buttons()[0]!, tips()[0]!);
    await enter(tips()[0]!);
    await wait(500);
    expect(isOpen()).toBe(true);
  });

  it('opens at once on keyboard focus, and closes when the focus leaves', async () => {
    await render();
    await act(async () => buttons()[0]!.focus());
    expect(isOpen()).toBe(true);
    await act(async () => document.getElementById('elsewhere')!.focus());
    expect(isOpen()).toBe(false);
  });

  it('closes on Escape without moving the focus or the pointer (dismissable)', async () => {
    await render();
    await act(async () => buttons()[0]!.focus());
    await key('Escape');
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(buttons()[0]);
    // Hovered open, Escape closes it too.
    await enter(buttons()[1]!);
    await wait(200);
    expect(isOpen(1)).toBe(true);
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(isOpen(1)).toBe(false);
  });

  it('opens on a tap, which a touch never hovers, stays open, and closes on a second tap or a tap elsewhere', async () => {
    await render();
    const [button] = buttons();
    await enter(button!, 'touch');
    await wait(500);
    expect(isOpen()).toBe(false);
    await act(async () => pointer(button!, 'pointerdown', 'touch'));
    await act(async () => button!.click());
    expect(isOpen()).toBe(true);
    await wait(5000);
    expect(isOpen()).toBe(true);
    await act(async () => pointer(button!, 'pointerdown', 'touch'));
    await act(async () => button!.click());
    expect(isOpen()).toBe(false);
    await act(async () => pointer(button!, 'pointerdown', 'touch'));
    await act(async () => button!.click());
    expect(isOpen()).toBe(true);
    await act(async () => pointer(document.body, 'pointerdown', 'touch'));
    expect(isOpen()).toBe(false);
  });

  it('keeps open what a click pinned after hovering, and does not open on the focus a click gives', async () => {
    await render();
    const [button] = buttons();
    await enter(button!);
    await wait(200);
    await act(async () => pointer(button!, 'pointerdown'));
    await act(async () => button!.focus());
    await act(async () => button!.click());
    await leave(button!);
    await wait(500);
    expect(isOpen()).toBe(true);
    await act(async () => button!.click());
    expect(isOpen()).toBe(false);
  });

  it('shows one tooltip at a time', async () => {
    await render();
    await act(async () => buttons()[0]!.click());
    expect(isOpen(0)).toBe(true);
    await act(async () => buttons()[1]!.click());
    expect(isOpen(1)).toBe(true);
    expect(isOpen(0)).toBe(false);
  });
});

describe('<InfoTip /> placement', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shifts inside the nearest [data-tip-bounds], and goes below the icon where there is no room above', async () => {
    const mounted = createRoot(document.body.appendChild(document.createElement('div')));
    root = mounted;
    await act(async () =>
      mounted.render(
        <div data-tip-bounds>
          <InfoTip label="Hvað merkir „Gestir“?">Texti.</InfoTip>
        </div>,
      ),
    );
    // A 375 px window. The tooltip would stand from 2 px to 266 px, 4 px from the window's top; its bounds start at 16 px.
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(375);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const rect = this.hasAttribute('data-tip-bounds') ? { left: 16, right: 359, top: 0, bottom: 800 } : { left: 2, right: 266, top: 4, bottom: 76 };
      return { ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top, x: rect.left, y: rect.top, toJSON: () => ({}) } as DOMRect;
    });
    await act(async () => buttons()[0]!.click());
    expect(tips()[0]!.style.getPropertyValue('--tip-shift')).toBe('14px');
    expect(tips()[0]!.hasAttribute('data-below')).toBe(true);
  });
});
