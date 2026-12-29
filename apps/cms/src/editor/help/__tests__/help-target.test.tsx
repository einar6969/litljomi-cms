// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HELP_TARGET, HelpTarget } from '../HelpTarget';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// SV-02: a screen's link lands on its task, and the page marks which. The router follows such a link
// without the browser's own fragment navigation, so `:target` is no use: the address is read instead.

let container: HTMLDivElement;
let root: Root;
const render = async () =>
  act(async () =>
    root.render(
      <>
        <main className="page-help">
          <HelpTarget />
          <section id="ordering" />
          <section id="trash" />
        </main>
        <section id="outside" />
      </>,
    ),
  );
const marked = () => [...document.querySelectorAll(`[${HELP_TARGET}]`)].map((el) => el.id);
const go = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.location.hash = '';
});

describe('the task an address names', () => {
  it('is marked as the page opens, also when no browser navigation brought the fragment', async () => {
    window.history.pushState(null, '', '#ordering');
    await render();
    expect(marked()).toEqual(['ordering']);
  });

  it('is the only one marked, and follows the address', async () => {
    await render();
    expect(marked()).toEqual([]);
    await go('#trash');
    expect(marked()).toEqual(['trash']);
    await go('#ordering');
    expect(marked()).toEqual(['ordering']);
    await go('');
    expect(marked()).toEqual([]);
  });

  it('is nothing for a fragment that names no part of the page, or is no encoding of anything', async () => {
    await render();
    await go('#nothing');
    expect(marked()).toEqual([]);
    await go('#outside');
    expect(marked()).toEqual([]);
    await go('#%E0%A4%A');
    expect(marked()).toEqual([]);
  });
});
