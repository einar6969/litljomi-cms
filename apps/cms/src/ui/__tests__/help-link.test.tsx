// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A plain anchor, so that following the link is seen and no router is needed.
vi.mock('next/link', () => ({
  default: ({ href, prefetch: _prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { HelpLink, HelpPageLink, HelpPageProvider } = await import('../HelpLink');

const PAGE = '/t/acme/help';

describe('the link from a screen to its task (SV-02)', () => {
  it('leads to the task\'s anchor on the tenant\'s help page', () => {
    const markup = renderToStaticMarkup(
      <HelpPageProvider href={PAGE}>
        <HelpLink topic="ordering" />
      </HelpPageProvider>,
    );
    expect(markup).toBe('<a href="/t/acme/help#ordering" class="help-link" data-help="ordering">Leiðbeiningar</a>');
  });

  it('opens beside the work in hand where it is asked to, and says so', () => {
    const markup = renderToStaticMarkup(
      <HelpPageProvider href={PAGE}>
        <HelpLink topic="history" newTab />
      </HelpPageProvider>,
    );
    expect(markup).toContain('href="/t/acme/help#history"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).toContain('aria-label="Leiðbeiningar (opnast í nýjum flipa)"');
  });

  it('is not there where there is no help page: outside a tenant, and in a suspended one', () => {
    expect(renderToStaticMarkup(<HelpLink topic="trash" />)).toBe('');
    expect(
      renderToStaticMarkup(
        <HelpPageProvider href={null}>
          <HelpLink topic="trash" />
          <HelpPageLink />
        </HelpPageProvider>,
      ),
    ).toBe('');
  });
});

describe('the help dialog\'s link to the page', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('leads to the page, and closes the dialog it stands in as it is followed', async () => {
    const close = vi.fn();
    await act(async () =>
      root.render(
        <HelpPageProvider href={PAGE}>
          <dialog open>
            <HelpPageLink />
          </dialog>
        </HelpPageProvider>,
      ),
    );
    const dialog = container.querySelector('dialog')!;
    dialog.close = close;
    const link = container.querySelector<HTMLAnchorElement>('[data-testid="help-guide"]')!;
    expect(link.getAttribute('href')).toBe(PAGE);
    expect(link.textContent).toBe('Leiðbeiningar um vefstjórnina');
    // The navigation itself is the router's: here only what the link does besides.
    link.addEventListener('click', (event) => event.preventDefault());
    await act(async () => link.click());
    expect(close).toHaveBeenCalledOnce();
  });

  it('follows the link all the same where nothing stands around it', async () => {
    await act(async () =>
      root.render(
        <HelpPageProvider href={PAGE}>
          <HelpPageLink />
        </HelpPageProvider>,
      ),
    );
    const link = container.querySelector<HTMLAnchorElement>('[data-testid="help-guide"]')!;
    link.addEventListener('click', (event) => event.preventDefault());
    await act(async () => link.click());
    expect(link.getAttribute('href')).toBe(PAGE);
  });
});
