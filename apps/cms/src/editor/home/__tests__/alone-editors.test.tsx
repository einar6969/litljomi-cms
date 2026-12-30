// @vitest-environment jsdom
// The word to an editor who is alone (editor/home/AloneEditors.tsx; decision 117.6): the way to invite, and a
// close that is remembered on this device.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
const { AloneEditors } = await import('../AloneEditors');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLElement;
const open = (slug = 'acme') =>
  act(async () => {
    root = createRoot((container = document.body.appendChild(document.createElement('div'))));
    root.render(<AloneEditors tenantSlug={slug} name="Anna Jónsdóttir" />);
  });
const close = () => act(() => (root.unmount(), container.remove()));

beforeEach(() => window.localStorage.clear());
afterEach(close);

it('says that nobody else has access, with the way to invite one', async () => {
  await open();
  expect(container.textContent).toContain(t.people.alone.text);
  expect([...container.querySelectorAll('a')].find((a) => a.textContent === t.people.alone.invite)!.getAttribute('href')).toBe('/t/acme/account');
});

it('stays closed on this device once closed, for that site alone', async () => {
  await open();
  await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label="${t.people.alone.close}"]`)!.click());
  expect(container.textContent).toBe('');
  close();
  await open();
  expect(container.textContent).toBe('');
  close();
  await open('other');
  expect(container.textContent).toContain(t.people.alone.text);
});

it('calls a reader without a name „Þú“ alone', async () => {
  await act(async () => {
    root = createRoot((container = document.body.appendChild(document.createElement('div'))));
    root.render(<AloneEditors tenantSlug="acme" name={null} />);
  });
  const who = container.querySelector('.home-person')!;
  expect(who.textContent).toBe(t.home.you);
});
