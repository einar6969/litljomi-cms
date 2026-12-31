import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';

/**
 * The switches the editor asks about: names in `cms.feature_switches`
 * (supabase/migrations/20261220100000_feature_switches.sql; decision 107, point 10), and
 * `help_request`, the form in the „Hjálp“ dialog (20261229120000_editor_mail.sql; decision 113, point 3), and `scheduled_withdrawal`,
 * a set time to leave the site (20270102100000_timed_withdrawal.sql; decision 113, point 1), and
 * `scheduled_publishing`, one to be published at (20270103100000_timed_publication.sql; the same point), and `link_check`,
 * the weekly link check (20270103110000_link_check.sql; ST-03), `shared_preview`, „Deila forskoðun“
 * (20270104100000_shared_preview.sql; PP-01), `share_card`, „Svona birtist færslan“
 * (20270104110000_share_card.sql; ST-01), and `photo_request`, the photo request link
 * (20270105100000_photo_request.sql; MD-10).
 */
export type Feature = 'shared_releases' | 'send_again' | 'asset_undo' | 'help_request' | 'scheduled_withdrawal' | 'scheduled_publishing' | 'link_check' | 'shared_preview' | 'share_card' | 'photo_request';

/**
 * Whether a feature is on for the tenant, asked with the editor's own session through
 * `api.feature_enabled`: a row for all tenants, or for this one. Only an answer of exactly `true`
 * is on. Anything else, an error, a missing function or a failed request included, is off, so that
 * what the editor is told holds without the feature. Ask once per page.
 */
export async function featureEnabled(client: SupabaseClient, feature: Feature, tenantId: string): Promise<boolean> {
  try {
    const { data, error } = await client.rpc('feature_enabled', { p_feature: feature, p_tenant_id: tenantId });
    return error === null && data === true;
  } catch {
    return false;
  }
}
