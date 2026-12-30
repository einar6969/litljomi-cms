// @vitest-environment jsdom
// The bar in a page (CmsPreview.tsx, PreviewOverlay.tsx): it never takes the page down, reads a page that is
// always moving, and gives the keyboard no stop at a text that isn't shown. What it looks like and where it
// leads is the browser suite's (apps/demo-site/e2e/preview.spec.ts, apps/cms/e2e/click-to-field.spec.ts).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BundlePreview } from '../bundle.ts';
import { CmsPreview } from '../CmsPreview.tsx';
import { markedText } from '../marks.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PREVIEW = { entryId: 'e1', entryUrl: 'https://cms.example.is/t/a/event/1', gaps: [], fields: [{ path: 'title', label: 'Titill' }, { path: 'body', label: 'Texti' }] } as unknown as BundlePreview;
const SheetBefore = globalThis.CSSStyleSheet;
let root: Root;
let main: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<main></main><div id="last"></div>';
  main = document.querySelector('main')!;
  root = createRoot(document.getElementById('last')!);
  window.matchMedia ??= (() => ({ matches: false })) as never;
  globalThis.CSSStyleSheet = class {
    replaceSync() {}
  } as never;
  // jsdom lays nothing out: what is hidden says so by its own attribute here.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.closest('[hidden]') ? [] : [{}]) as never;
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  globalThis.CSSStyleSheet = SheetBefore;
});
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 250))));
const show = async (preview = PREVIEW) => {
  await act(async () => root.render(<CmsPreview preview={preview} />));
  await settle();
};
const links = () => [...(document.querySelector('[data-cms-preview]')?.shadowRoot?.querySelectorAll<HTMLAnchorElement>('a.edit') ?? [])];
const says = () => document.querySelector('[data-cms-preview]')?.shadowRoot?.querySelector('.bar')?.textContent ?? '';
const ONLY_PUBLISHED = 'Hér sést aðeins birt efni';
const marker = (id: string) => `<span hidden data-cms-entry="${id}" data-cms-hash="h"></span>`;

describe('a page that shows nothing of the draft', () => {
  it('says so, in the place of what the draft lacks', async () => {
    main.innerHTML = `${marker('e2')}<h1>Önnur færsla, eins og hún er birt</h1>`;
    await show({ ...PREVIEW, gaps: [{ path: 'body', label: 'Texti', text: '[Vantar: Texti]' }] });
    expect(says()).toContain(ONLY_PUBLISHED);
    expect(says()).not.toContain('vantar');
  });

  it.each([
    ['its marker', `${marker('e2')}${marker('e1')}<h1>Listi</h1>`],
    ['a text of its own, where there is no marker', `<aside>${markedText('Tilkynning', 'title')}</aside><h1>x</h1>`],
  ])('is not one with %s', async (_, html) => {
    main.innerHTML = html;
    await show();
    expect(says()).toContain('Forskoðun');
    expect(says()).not.toContain(ONLY_PUBLISHED);
  });

  it('is not one where only a script holds a text of the draft', async () => {
    main.innerHTML = `<script type="application/json">${markedText('Hús', 'title')}</script><h1>x</h1>`;
    await show();
    expect(says()).toContain(ONLY_PUBLISHED);
  });

  it('is known as the site draws another page in this one, and again on the way back', async () => {
    main.innerHTML = `${marker('e1')}<h1>Uppkastið</h1>`;
    await show();
    // The page's own components are kept, and another entry given to them.
    await act(async () => main.querySelector('[data-cms-entry]')!.setAttribute('data-cms-entry', 'e2'));
    expect(says()).toContain(ONLY_PUBLISHED);
    await act(async () => void (main.innerHTML = `${marker('e1')}<h1>Uppkastið</h1>`));
    expect(says()).not.toContain(ONLY_PUBLISHED);
  });
});

it('names the entry the preview is of, on a page that shows others beside it', async () => {
  main.innerHTML = `${marker('e2')}<h1>Önnur færsla</h1><aside>${marker('e1')}Fleira</aside>`;
  await show({ ...PREVIEW, name: 'Sumarhátíð' });
  expect(says()).toContain('ForskoðunSumarhátíð');
  expect(says()).not.toContain(ONLY_PUBLISHED);
});

describe('the reader of a shared link', () => {
  it('has no text outlined and nothing to change, though the texts are marked', async () => {
    main.innerHTML = `<h1>${markedText('Hús', 'title')}</h1><p>x</p>`;
    await show({ entryId: 'e1', gaps: [] } as unknown as BundlePreview);
    act(() => void main.querySelector('h1')!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
    expect(document.querySelector('[data-cms-preview]')!.shadowRoot!.querySelectorAll('.edge, a.edit')).toHaveLength(0);
    expect(says()).not.toContain(ONLY_PUBLISHED);
  });
  it('sees a gap outlined when they ask for it, and puts it away with Escape', async () => {
    main.innerHTML = `<h1>${markedText('[Vantar: Titill]', 'title')}</h1><p>x</p>`;
    // jsdom lays out no range.
    Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, width: 10, height: 10 }) as DOMRect;
    Element.prototype.scrollIntoView ??= () => undefined;
    await show({ entryId: 'e1', gaps: [{ path: 'title', label: 'Titill', text: '[Vantar: Titill]' }] } as unknown as BundlePreview);
    const shadow = document.querySelector('[data-cms-preview]')!.shadowRoot!;
    act(() => shadow.querySelector<HTMLButtonElement>('button')!.click());
    expect(shadow.querySelectorAll('.edge')).toHaveLength(1);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(shadow.querySelectorAll('.edge')).toHaveLength(0);
  });
});

describe('CmsPreview in a page', () => {
  it('a bar that fails is no bar, and the page stands', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    globalThis.CSSStyleSheet = class {
      constructor() {
        throw new TypeError('Illegal constructor');
      }
    } as never;
    main.innerHTML = '<h1>Síðan</h1>';
    await show();
    expect(document.querySelector('[data-cms-preview]')).toBeNull();
    expect(main.textContent).toBe('Síðan');
  });

  it('a text that is not shown is no stop for the keyboard', async () => {
    main.innerHTML = `<h1>${markedText('Hús', 'title')}</h1><div hidden><p>${markedText('Lokað', 'body')}</p></div><p>x</p>`;
    await show();
    expect(links().map((a) => [a.getAttribute('aria-label'), a.tabIndex, a.getAttribute('aria-hidden')])).toEqual([['Breyta: Titill', 0, null], ['Breyta: Texti', -1, 'true']]);
    // Opened without a change to what the page holds: known as Tab is pressed, before the focus moves.
    document.querySelector('[hidden]')!.removeAttribute('hidden');
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })));
    expect(links().map((a) => a.tabIndex)).toEqual([0, 0]);
    // Closed again by a click.
    main.querySelector('div')!.setAttribute('hidden', '');
    act(() => void main.click());
    await settle();
    expect(links().map((a) => a.tabIndex)).toEqual([0, -1]);
  });

  it('a page that never stops changing is read again all the same', async () => {
    main.innerHTML = `<h1>${markedText('Hús', 'title')}</h1><p id="clock">0</p>`;
    await show();
    expect(links()).toHaveLength(1);
    let n = 0;
    const ticking = setInterval(() => (document.getElementById('clock')!.textContent = String(++n)), 40);
    main.insertAdjacentHTML('beforeend', `<p>${markedText('Meira', 'body')}</p><p>x</p>`);
    await act(async () => void (await new Promise((done) => setTimeout(done, 500))));
    clearInterval(ticking);
    expect(links()).toHaveLength(2);
  });
});
