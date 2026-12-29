import 'server-only';
import { contentHash, type ContentType } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getType } from '@/modules/registry';
import { fits, MAX_CHECKS, placesToCheck, valueAt, type OpenCheck } from '../form/copy-checks';
import { describeFields, type FieldDescriptor } from '../form/descriptors';
import { stepsId, type Step } from '../publish/places';

type Data = Record<string, unknown>;

/** The type's fields as its form has them: which lists are a gallery or cards decides what is one place. */
const formFields = (tenantSlug: string, type: ContentType): FieldDescriptor[] => describeFields(type, (name) => getType(tenantSlug, name)?.preview.media !== undefined);

/** The hash of a value as it is stored: a key without a value is none in JSON. */
const hashOf = (value: unknown): string => contentHash(JSON.parse(JSON.stringify(value)));

/** What a copy with this document has to have looked over, each with the hash of the value that came with it. Over the bound, or where an item's key makes a place too long, the fields they are in stand for them. */
export function checksOf(tenantSlug: string, type: ContentType, data: Data): { place: string; value_hash: string }[] {
  let places = placesToCheck(formFields(tenantSlug, type), type.preview.title, data);
  const whole = (list: Step[][]) => [...new Set(list.map(([key]) => key as string))].map((key): Step[] => [key]);
  if (places.length > MAX_CHECKS || !places.every((steps) => fits(stepsId(steps)))) places = whole(places).slice(0, MAX_CHECKS);
  return places.map((steps) => ({ place: stepsId(steps), value_hash: hashOf(valueAt(steps, data)) }));
}

/**
 * The checks of an entry that are still open in this document of it (`data`, at the type's version): those that
 * nobody has settled and whose value is the one that was copied. Read with the editor's session (RLS); an error
 * is thrown with its code only.
 */
export async function readOpenChecks(client: SupabaseClient, { tenantId, tenantSlug, entryId, type }: { tenantId: string; tenantSlug: string; entryId: string; type: ContentType }, data: Data): Promise<OpenCheck[]> {
  const { data: rows, error } = await client.from('copy_check_list').select('place, value_hash').eq('tenant_id', tenantId).eq('entry_id', entryId).limit(MAX_CHECKS);
  if (error) throw new Error(`copy_check_list: ${error.code}`);
  const hashes = new Map(((rows ?? []) as { place: string; value_hash: string }[]).map((row) => [row.place, row.value_hash]));
  if (hashes.size === 0) return [];
  const fields = formFields(tenantSlug, type);
  // The places there are now, and each field whole: what stands for them where they were too many.
  const now = new Map([...placesToCheck(fields, type.preview.title, data), ...fields.map((field): Step[] => [field.key])].map((steps) => [stepsId(steps), steps]));
  return [...now].flatMap(([place, steps]) => {
    const value = hashes.has(place) ? valueAt(steps, data) : undefined;
    return value !== undefined && hashOf(value) === hashes.get(place) ? [{ place, steps }] : [];
  });
}
