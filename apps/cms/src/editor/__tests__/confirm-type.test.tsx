// @vitest-environment jsdom
// „Allt er rétt“ (editor/ConfirmType.tsx; decision 117.11): it calls its one action, the start page's line
// leaves with the focus moved on and the news announced, and a failure is said beside the button.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
const actions = vi.hoisted(() => ({ confirmTypeAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/people-actions', () => actions);
const { Confirmations, HeldBack, StaleLine, StaleLines, TypeReviewLine, UntilSaved } = await import('../ConfirmType');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const r = t.people.review;
let root: Root;
let container: HTMLElement;
const render = (node: ReactElement) => act(async () => root.render(node));
const button = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${r.buttonFor.replace('{type}', name)}"]`)!;
const press = (el: HTMLElement) => act(async () => el.click());
const line = (type: string, label: string) => <StaleLine tenantSlug="acme" userId="u1" type={type} label={label} text="Síðast breytt" href={`/t/acme/${type}`} />;
const start = () =>
  render(
    <Confirmations>
      <p className="home-greet" tabIndex={-1}>
        Hæ
      </p>
      <ul>
        {line('staff', 'Starfsfólk')}
        {line('info', 'Upplýsingar')}
      </ul>
    </Confirmations>,
  );
const announced = () => container.querySelector('[data-testid="confirmed"]')!.textContent;

beforeEach(() => {
  actions.confirmTypeAction.mockReset().mockResolvedValue({ ok: true, on: '2026-12-30' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('on the start page', () => {
  it('calls only its action, takes the line away, moves the focus to the next and announces it', async () => {
    await start();
    expect(announced()).toBe('');
    await press(button('Starfsfólk'));
    expect(actions.confirmTypeAction.mock.calls).toEqual([[{ tenant: 'acme', userId: 'u1', type: 'staff' }]]);
    expect(container.querySelectorAll('li')).toHaveLength(1);
    expect(document.activeElement?.getAttribute('href')).toBe('/t/acme/info');
    expect(announced()).toBe(r.done);
    // The last one: the focus goes to the greeting.
    await press(button('Upplýsingar'));
    expect(container.querySelectorAll('li')).toHaveLength(0);
    expect(document.activeElement?.className).toBe('home-greet');
  });

  it.each([
    ['refused', () => Promise.resolve({ ok: false, code: 'error' })],
    ['lost', () => Promise.reject(new Error('offline'))],
  ])('says beside the button that it was %s, and keeps the line', async (_name, answer) => {
    actions.confirmTypeAction.mockImplementation(answer);
    await start();
    await press(button('Starfsfólk'));
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(button('Starfsfólk').parentElement!.querySelector('[role="alert"]')!.textContent).toBe(r.failed);
    expect(announced()).toBe('');
  });
});

it('says under a list, where the button was, that it is recorded', async () => {
  await render(<TypeReviewLine tenantSlug="acme" userId="u1" type="staff" label="Starfsfólk" text="Síðast yfirfarið fyrir 6 mánuðum" />);
  // On a single page it stands with a form, whose save line is the page's one status.
  expect(document.querySelector('[role="status"]')).toBeNull();
  expect(document.querySelector('.type-review [aria-live="polite"]')!.textContent).toBe('Síðast yfirfarið fyrir 6 mánuðum');
  expect(container.textContent).toContain('Síðast yfirfarið fyrir 6 mánuðum');
  await press(button('Starfsfólk'));
  expect(actions.confirmTypeAction.mock.calls).toEqual([[{ tenant: 'acme', userId: 'u1', type: 'staff' }]]);
  expect(container.querySelector('button')).toBeNull();
  expect(document.activeElement?.textContent).toBe(r.done);
});

describe('more stale types than are shown', () => {
  const types = ['a', 'b', 'c', 'd'].map((type) => ({ type, label: type, text: 'x', href: `/t/acme/${type}` }));
  const card = () =>
    render(
      <Confirmations>
        <ul>
          <StaleLines tenantSlug="acme" userId="u1" types={types} limit={3} />
        </ul>
        <HeldBack other={false} types={types.map((item) => item.type)} limit={3}>
          <a href="/all">allar</a>
        </HeldBack>
      </Confirmations>,
    );
  const shown = () => [...container.querySelectorAll('.home-line-title')].map((el) => el.textContent);
  const more = () => container.querySelector('a[href="/all"]');

  it('one held back moves up as a shown one is confirmed, and „Sýna allar“ goes when nothing is held back', async () => {
    await card();
    expect([shown(), more() !== null]).toEqual([['a', 'b', 'c'], true]);
    await press(button('a'));
    expect([shown(), more() !== null]).toEqual([['b', 'c', 'd'], false]);
    for (const type of ['b', 'c', 'd']) await press(button(type));
    expect([shown(), more()]).toEqual([[], null]);
  });
});

describe('an editor who has moved on while the answer was coming', () => {
  const elsewhere = () => container.querySelector<HTMLInputElement>('input')!;
  it.each([
    ['on the start page', <Confirmations key="s"><input /><ul>{line('staff', 'Starfsfólk')}{line('info', 'Upplýsingar')}</ul></Confirmations>],
    ['under a heading', <div key="h"><input /><TypeReviewLine tenantSlug="acme" userId="u1" type="staff" label="Starfsfólk" text="x" /></div>],
  ])('keeps the focus where they are, %s', async (_name, node) => {
    let answer: (said: unknown) => void = () => undefined;
    actions.confirmTypeAction.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await render(node);
    button('Starfsfólk').focus();
    await press(button('Starfsfólk'));
    elsewhere().focus();
    await act(async () => answer({ ok: true }));
    expect(button('Starfsfólk')).toBeNull();
    expect(document.activeElement).toBe(elsewhere());
  });
});

describe('a single page’s line', () => {
  const page = (saved: boolean) => (
    <main>
      <h1>Stjórn</h1>
      <UntilSaved saved={saved}>
        <TypeReviewLine tenantSlug="acme" userId="u1" type="staff" label="Stjórn" text="Síðast breytt fyrir 9 mánuðum" />
      </UntilSaved>
      <input />
    </main>
  );

  it('stands until a save, then goes with its button and is not back', async () => {
    await render(page(false));
    expect(button('Stjórn')).not.toBeNull();
    container.querySelector('input')!.focus();
    await render(page(true));
    expect(container.textContent).not.toContain('Síðast breytt');
    expect(button('Stjórn')).toBeNull();
    expect(document.activeElement?.tagName).toBe('INPUT');
    await render(page(false));
    expect(button('Stjórn')).toBeNull();
  });

  it('gives a focus on its button to the page’s heading', async () => {
    await render(page(false));
    button('Stjórn').focus();
    await render(page(true));
    expect(document.activeElement?.tagName).toBe('H1');
  });
});
