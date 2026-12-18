import { describe, expect, it } from 'vitest';
import { chosenView, rememberedView, viewCookie } from '../entry-view';

describe('the remembered view of a list', () => {
  it('is the remembered one while the module offers it, else the module’s first', () => {
    expect(chosenView(['table', 'grid'], 'grid')).toBe('grid');
    expect(chosenView(['table', 'grid'], undefined)).toBe('table');
    expect(chosenView(['table', 'grid'], 'cards')).toBe('table');
    expect(chosenView(['cards'], 'table')).toBe('cards');
    expect(chosenView(['table'], 'javascript:')).toBe('table');
  });

  it('is kept on the list’s own address, and sent back to this site alone', () => {
    expect(viewCookie('/t/acme/news', 'grid', true)).toBe('entry_view=grid; Path=/t/acme/news; Max-Age=31536000; SameSite=Lax; Secure');
    expect(viewCookie('/t/acme/news', 'table', false)).not.toContain('Secure');
  });

  it('is read from among the page’s cookies', () => {
    expect(rememberedView('a=1; entry_view=grid; b=2')).toBe('grid');
    expect(rememberedView('my_entry_view=grid')).toBeUndefined();
    expect(rememberedView('')).toBeUndefined();
  });
});
