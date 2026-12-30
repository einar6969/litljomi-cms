// Decision 117.14: the line of a type's own page, for a type the module says goes stale and no other.
import { isValidElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('server-only', () => ({}));
vi.mock('@/app/(editor)/t/[tenant]/people-actions', () => ({ confirmTypeAction: vi.fn() }));
vi.mock('@/modules/registry', () => ({ getModule: (slug: string) => (slug === 'acme' ? { review: { staff: 6 } } : {}) }));
const readReviews = vi.hoisted(() => vi.fn());
vi.mock('../people', () => ({ readReviews }));
const { reviewLine } = await import('../review-line');
const { TypeReviewLine } = await import('@/editor/ConfirmType');

const TENANT = { id: 'f1', slug: 'acme' };
const line = (type: string, tenant = TENANT) => reviewLine({} as never, tenant, 'u1', type, 'Starfsfólk', '/t/acme/staff');

describe('reviewLine', () => {
  it('nothing, and nothing read, for a type or a site without an interval', async () => {
    expect([await line('news'), await line('staff', { id: 'f2', slug: 'other' })]).toEqual([null, null]);
    expect(readReviews).not.toHaveBeenCalled();
  });

  it.each([
    ['confirmation', t.people.review.confirmed],
    ['change', t.people.review.changed],
  ])('says when it was last known right, by a %s, whether it is stale or not', async (by, words) => {
    const on = new Date().toISOString().slice(0, 10);
    readReviews.mockResolvedValue({ ok: true, value: [{ type: 'staff', reviewed: { on, by }, stale: false }] });
    const shown = (await line('staff')) as ReactElement<{ text: string; label: string }>;
    expect(shown.type).toBe(TypeReviewLine);
    expect(shown.props).toMatchObject({ type: 'staff', label: 'Starfsfólk', tenantSlug: 'acme' });
    expect(shown.props.text.startsWith(words.replace('{when}', ''))).toBe(true);
  });

  it('a failed read is said, with a way to read again; a type with nothing in it has no line', async () => {
    readReviews.mockResolvedValue({ ok: false, code: 'x' });
    const failed = (await line('staff'))!;
    expect(isValidElement(failed)).toBe(true);
    expect(JSON.stringify(failed.props)).toContain(t.people.review.notRead);
    expect(JSON.stringify(failed.props)).toContain('/t/acme/staff');
    readReviews.mockResolvedValue({ ok: true, value: [] });
    expect(await line('staff')).toBeNull();
  });
});
