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
const { Confirmations, StaleLine, TypeReviewLine } = await import('../ConfirmType');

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
