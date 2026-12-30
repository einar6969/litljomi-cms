import 'server-only';
import type { ReactElement } from 'react';
import { TypeReviewLine } from '@/editor/ConfirmType';
import { dayDistance } from '@/editor/people';
import { t } from '@/i18n/is';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';
import { readReviews } from './people';

/**
 * „Síðast yfirfarið“ with „Allt er rétt“ (TM-04; decision 117), under the heading of a type's own page: its list, or
 * its one entry. Null for a type the module doesn't say goes stale, of which nothing is read. `here`: the page's own
 * address, which „Reyna aftur“ reads again when the read failed.
 */
export async function reviewLine(client: SupabaseClient, tenant: { id: string; slug: string }, userId: string, type: string, label: string, here: string): Promise<ReactElement | null> {
  const months = getModule(tenant.slug)?.review?.[type];
  if (months === undefined) return null;
  const now = new Date();
  const read = await readReviews(client, tenant.id, { [type]: months }, now);
  if (!read.ok) {
    return (
      <p className="type-review">
        {t.people.review.notRead}{' '}
        <a href={here} className="btn btn-line btn-sm">
          {t.people.retry}
        </a>
      </p>
    );
  }
  const reviewed = read.value[0]?.reviewed;
  if (!reviewed) return null;
  const words = reviewed.by === 'confirmation' ? t.people.review.confirmed : t.people.review.changed;
  return <TypeReviewLine key={type} tenantSlug={tenant.slug} userId={userId} type={type} label={label} text={words.replace('{when}', dayDistance(reviewed.on, now))} />;
}
