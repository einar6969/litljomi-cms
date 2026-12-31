// „Tenglar“ (links/page.tsx): there only where the weekly link check is on, and never saying „none“ of what it could not read.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const state = vi.hoisted(() => ({ tenant: null as object | null, on: true, links: { ok: true, value: [] } as object, reads: [] as unknown[][] }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => ({}) }));
vi.mock('@/lib/tenant', () => ({ currentTenant: async () => state.tenant, isActive: (x: { status: string }) => x.status === 'active' }));
vi.mock('@/modules/registry', () => ({ getModule: () => undefined }));
vi.mock('@/ui/TopBar', () => ({ TopBar: () => null }));
vi.mock('@/editor/server/feature-switch', () => ({ featureEnabled: async (_c: unknown, feature: string) => feature === 'link_check' && state.on }));
vi.mock('@/editor/server/links', () => ({ readLinks: async (...args: unknown[]) => (state.reads.push(args), state.links) }));
const { default: LinksPage } = await import('../links/page');
const render = async () => {
  const page = await LinksPage({ params: Promise.resolve({ tenant: 'acme' }) });
  return page && renderToStaticMarkup(page);
};

beforeEach(() => {
  Object.assign(state, { tenant: { id: 't1', slug: 'acme', name: 'Acme', status: 'active' }, on: true, links: { ok: true, value: [] }, reads: [] });
});

it('is no page without the switch, for a tenant that is not the reader\'s, or suspended, and reads nothing', async () => {
  state.on = false;
  await expect(render()).rejects.toThrow('NOT_FOUND');
  state.on = true;
  state.tenant = null;
  await expect(render()).rejects.toThrow('NOT_FOUND');
  state.tenant = { id: 't1', slug: 'acme', name: 'Acme', status: 'suspended' };
  expect(await render()).toBeNull();
  expect(state.reads).toEqual([]);
});

it('says that none is broken when none is, and fails when it could not read them', async () => {
  expect(await render()).toContain(t.links.empty);
  expect(state.reads[0]!.slice(1)).toEqual(['t1', ['broken', 'repaired', 'uncertain']]);
  state.links = { ok: false, code: 'x' };
  await expect(render()).rejects.toThrow('link_list');
});
