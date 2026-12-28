import type { HistoryItem, HistoryPage } from '../history';
import type { PublicationStatusRow } from '../publish/status';

/** A publication of the history that changed the title; `id` names its version too. */
export const version = (id: string, at: string, patch: Partial<HistoryItem> = {}): HistoryItem => ({
  id, action: 'publish', revision_id: `rev-${id}`, at, actor: 'me', published: false, first: false, schema_changed: false, after_withdrawal: false, fields: ['title'], restored_from: null, confirmed_at: null, ...patch,
});

/** The same content published again. */
export const repeat = (id: string, at: string, patch: Partial<HistoryItem> = {}): HistoryItem => version(id, at, { fields: [], ...patch });

export const withdrawal = (id: string, at: string, patch: Partial<HistoryItem> = {}): HistoryItem => version(id, at, { action: 'unpublish', revision_id: null, fields: null, ...patch });

export const historyPage = (items: HistoryItem[], patch: Partial<HistoryPage> = {}): HistoryPage => ({ items, next: null, site: null, draft: null, ...patch });

/** A committed request that every site has confirmed. */
export const requestRow = (id: string, patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({
  request_id: id, latest_request_id: id, action: 'publish', latest_action: 'publish', status: 'committed', tenant_id: 't', entry_id: 'e', error: null, requested_at: '2026-12-28T10:41:00Z',
  release_number: 1, release_status: 'delivered', omitted: false, missing_assets: null, site_count: 1, sites_notified: 1, sites_live_ok: 1, sites_not_confirmed: 0,
  retries_exhausted: false, live_retrying: false, nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0, ...patch,
});
export const NOT_CONFIRMED = { sites_live_ok: 0, sites_not_confirmed: 1 };
