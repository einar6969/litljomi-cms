'use server';

import { after } from 'next/server';
import { z } from 'zod';
import { isSingleton } from '@litljomi/cms-schema';
import { describeFields, formSections } from '@/editor/form/descriptors';
import { titleInHeading } from '@/editor/form/title-in-heading';
import { findingsOf } from '@/editor/publish/checks';
import { gapsOf } from '@/editor/publish/gaps';
import { MAX_AT_ONCE } from '@/editor/publish/several';
import { anchor, byReadingOrder, locate, type Step } from '@/editor/publish/places';
import { readOpenChecks } from '@/editor/server/copy-checks';
import type { ShownAddress } from '@/editor/address';
import { addressMoved } from '@/editor/server/chosen-address';
import { eachOf } from '@/editor/server/draft-edits';
import { authOrError, failureAmong, hasSession, loadEntryContext, type ApiError, type EntryContext } from '@/editor/server/entry-context';
import { readEntryDetail } from '@/editor/server/entry-detail';
import { recordFriction } from '@/editor/server/friction';
import { entrySiteLink, readSiteBase } from '@/editor/server/site-link';
import { createEditorClient } from '@/lib/supabase/server';
import { getModule } from '@/modules/registry';
import { triggerWorker } from '@/lib/worker-trigger';

// Publish and unpublish (spec §6.1; plan Task 25, decisions 9 and 37.8). Every export here is an
// endpoint any signed-in user can call with any arguments. Each validates its arguments, uses only
// the editor's own session (`createEditorClient`; never privileged/ or the secret key), resolves the
// entry's tenant only through `api.entry_list` and `api.my_tenants` (active tenant, type in its
// module: `loadEntryContext`), and lets RLS and the `api` functions decide. The worker is then
// triggered with the request ID only, after the response; it trusts nothing but the database.

const entryId = z.uuid();
const draftVersion = z.number().int().min(1).max(2_147_483_647);
const requestId = z.uuid();
/** What the page showed of an address that can be chosen; absent wherever none can. */
const shownAddress = z.strictObject({ slug: z.string().max(200).nullable(), chosen: z.boolean() }).optional();

/** `address_changed`: the entry's address is another than the page showed (decision 122.6), and nothing was requested. */
export type PublishError = 'invalid' | 'auth' | 'version_conflict' | 'address_changed' | 'tenant_inactive' | 'not_published' | 'error';
/** One place the editor is asked about: its top-level field, its name („Dagskrá 2: Titill“), and the way to it in the form. */
export type AskedPlace = { key: string; name: string; itemKeys: string[]; controlId: string; count: number };
/** The first places in the form's order of reading (`MAX_ASKED_PLACES` at most); `more` counts the rest. */
export type AskedPlaces = { places: AskedPlace[]; more: number };
/**
 * „Ask first“: nothing was requested. The saved draft at `version` holds a placeholder (WR-17), or is a copy
 * with values from its source that nobody has looked over (WR-10), or both; a request that names this version
 * as confirmed publishes it, and settles what the copy still had open.
 */
export type PublishAsk = { ask: true; version: number; placeholder: AskedPlaces | null; copied: AskedPlaces | null };
/** What a withdrawal and a send again answer: a request made, or why none was. */
export type RequestResult = { requestId: string } | { error: PublishError };
/** What a publish answers: the same, or the question that was asked first. `copiedConfirmed`: what a copy had open was settled with the request. */
export type PublishActionResult = RequestResult | { requestId: string; copiedConfirmed: true } | PublishAsk;

/** The most places a question names: enough to see what it is about, and an answer that stays small. */
const MAX_ASKED_PLACES = 20;

/** The longest item key the app writes (the list field's draft validator). A place names its items' keys, so a longer one, saved past the app, is not repeated in the answer. */
const MAX_ITEM_KEY_LENGTH = 64;

type RpcAnswer = { data: unknown; error: ApiError | null; status?: number };
type Client = Awaited<ReturnType<typeof createEditorClient>>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A failed request call: the codes the panel has its own text for, else the generic error. */
function errorOf(error: ApiError, status: number | undefined): PublishError {
  if (error.code === 'P0001' && error.message === 'tenant_inactive') return 'tenant_inactive';
  if (error.code === 'P0001' && error.message === 'not_published') return 'not_published';
  return failureAmong({ error, status }, ['version_conflict']);
}

/**
 * The shared path of both actions: session, entry context, the request RPC, then the fast-path
 * trigger with `after()` (decision 9). A trigger that fails is logged; the per-minute sweep picks
 * the request up (§6.1).
 */
async function request<Stopped = never>(
  id: string,
  call: (client: Client, entry: string) => PromiseLike<RpcAnswer>,
  failure: (error: ApiError, status: number | undefined) => PublishError = errorOf,
  first?: (client: Client, context: EntryContext) => Promise<Stopped | { error: PublishError } | null>,
  made?: (client: Client, entry: string) => Promise<void>,
): Promise<RequestResult | Stopped> {
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { error: 'auth' };
    const context = await loadEntryContext(client, id);
    if (!context) return { error: 'error' };
    // What is asked or refused before anything is requested: then no request is made at all.
    const stopped = await first?.(client, context);
    if (stopped) return stopped;
    const result = await call(client, context.entryId);
    if (result.error) return { error: failure(result.error, result.status) };
    const created = requestId.safeParse(result.data);
    if (!created.success) return { error: 'error' };
    const newId = created.data;
    after(async () => {
      try {
        await triggerWorker(newId);
      } catch (error) {
        console.error('[cms-worker] the worker trigger failed; the sweep picks the request up', { requestId: newId }, error instanceof Error ? error.message : String(error));
      }
    });
    await made?.(client, context.entryId);
    return { requestId: newId };
  } catch {
    return { error: 'error' };
  }
}

/**
 * The one ask-first step: the saved draft at the version to be published, read with the editor's own session,
 * is looked over for a placeholder (WR-17; `editor/publish/checks.ts`) and, in a copied entry, for values from
 * its source that are as they were and unconfirmed (WR-10; `editor/form/copy-checks.ts`). With either, the
 * editor is asked instead of a request being made. Null: nothing to ask, go on.
 *
 * - **It is advisory.** It refuses nothing and the database knows nothing of it: a caller that names the
 *   version as confirmed, or calls `api.request_publish` itself, publishes as before.
 * - **What is checked is what would be published.** A draft's data never changes within a version, the
 *   request is bound to this version, and the worker commits only a draft still at it (§6.2). A draft at
 *   another version is not looked at: the request answers that itself, as it always has.
 * - **A draft that cannot be read is not published unasked,** nor one whose open places can't: the request is
 *   answered as not sent.
 * - A draft of an older schema is left to the worker, which refuses it as outdated.
 */
async function askFirst(client: Client, context: EntryContext, version: number): Promise<PublishAsk | { error: PublishError } | null> {
  const read = await readEntryDetail(client, context.entryId, context.tenantId);
  if (read.error) return { error: authOrError({ error: read.error, status: read.status }) };
  const draft = read.data;
  if (!draft || draft.draft_version !== version || draft.schema_version !== context.type.version) return null;
  const data = isObject(draft.data) ? draft.data : {};
  const fields = describeFields(context.type);
  // The form's order of reading, as the entry's page draws it: the title first where it is the heading,
  // then the sections' fields. Within a field the findings are in that order already, and the sort keeps
  // it. Only the places that are named are then located.
  const titleKey = context.type.preview.title;
  const module_ = getModule(context.tenantSlug);
  const inHeading = titleInHeading(fields, titleKey, module_ !== undefined && isSingleton(module_, context.type.name));
  const order = [...(inHeading ? [titleKey] : []), ...formSections(context.type, inHeading ? titleKey : '').flatMap((part) => part.keys)];
  const compare = byReadingOrder((key) => order.indexOf(key));
  const asked = (found: { key: string; steps: () => Step[] | null; count: number }[]): AskedPlaces | null => {
    if (found.length === 0) return null;
    found.sort((a, b) => compare({ key: a.key, order: [] }, { key: b.key, order: [] }));
    const places: AskedPlace[] = [];
    for (const { key, steps, count } of found.slice(0, MAX_ASKED_PLACES)) {
      const at = steps();
      const place = at === null ? null : locate(fields, at, data);
      // Every finding is in a field the descriptors gave it; one that cannot be placed, or whose item's key is too long to repeat, is still asked about, by its field.
      if (place === null || place === 'gone' || place.itemKeys.some((item) => item.length > MAX_ITEM_KEY_LENGTH)) {
        const field = fields.find((f) => f.key === key);
        if (field) places.push({ key: field.key, name: field.label, itemKeys: [], controlId: `field-${field.key}`, count });
      } else places.push({ key: place.key, name: place.name, itemKeys: place.itemKeys, controlId: place.controlId, count });
    }
    return places.length > 0 ? { places, more: Math.max(0, found.length - MAX_ASKED_PLACES) } : null;
  };
  const placeholder = asked(findingsOf(data, fields).map(({ path, count }) => ({ key: String(path[0]), steps: () => anchor(path, data), count })));
  const open = await readOpenChecks(client, context, data);
  const copied = asked(open.map(({ steps }) => ({ key: String(steps[0]), steps: () => steps, count: 1 })));
  return placeholder || copied ? { ask: true, version, placeholder, copied } : null;
}

/**
 * Requests publication of the draft version the editor last saw (`expectedDraftVersion`, the
 * autosave's version). A draft that moved on is `version_conflict` here or `superseded` at the
 * worker (review focus 3).
 *
 * Before the request, the saved draft is looked over for what an editor is asked about first
 * (`askFirst`); with findings the answer is `ask`, and nothing is requested. `confirmedVersion` is the
 * draft version the editor was asked about and chose to publish: only when it is this very version is
 * the question skipped, so a draft saved since is asked about afresh. What a copied entry still had open is
 * settled with it, once the request is made; should that fail, the editor is asked again another time.
 *
 * `shown`: the address the page showed, of an entry never published whose type lets one be chosen (decision 122.6). It is held
 * against the entry's own right before the request: with another, nothing is requested (`address_changed`).
 */
export async function requestPublishAction(entryIdArg: string, expectedDraftVersion: number, confirmedVersion?: number, shown?: ShownAddress): Promise<PublishActionResult> {
  const args = z
    .object({ id: entryId, version: draftVersion, confirmed: draftVersion.optional(), shown: shownAddress })
    .safeParse({ id: entryIdArg, version: expectedDraftVersion, confirmed: confirmedVersion, shown });
  if (!args.success) return { error: 'invalid' };
  const { version, confirmed } = args.data;
  const asked = confirmed === version;
  let copiedConfirmed = false;
  const result = await request(
    args.data.id,
    (client, entry) => client.rpc('request_publish', { p_entry_id: entry, p_expected_draft_version: version }),
    errorOf,
    async (client, context) => {
      const question = asked ? null : await askFirst(client, context, version);
      if (question) return question;
      return args.data.shown && (await addressMoved(client, context, args.data.shown)) ? { error: 'address_changed' } : null;
    },
    asked
      ? async (client, entry) => {
          const settled = await client.rpc('confirm_copied', { p_entry_id: entry }).then(({ data, error }) => (error ? 0 : Number(data)), () => 0);
          copiedConfirmed = settled > 0;
        }
      : undefined,
  );
  return countRefusal('requestId' in result && copiedConfirmed ? { ...result, copiedConfirmed: true } : result);
}

/** What asking for one of several entries answered. `asks`: it holds something the editor is asked about first (`askFirst`), so it is opened. */
export type SeveralAnswer = { id: string; answer: RequestResult | { asks: true } };

const severalArgs = z
  .array(z.strictObject({ id: entryId, version: draftVersion }))
  .min(1)
  .max(MAX_AT_ONCE)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length);

/**
 * Asks to publish several entries (decision 116.5), each on its own terms and at the version it was looked
 * at: every one goes through `requestPublishAction`, the single publish, with its question, its refusals
 * and its request of its own. One that is refused holds back none of the others, and is named in the
 * answer. That an entry was asked for says nothing of the site: the page reads each one's own proof.
 */
export async function requestPublishSeveralAction(items: { id: string; version: number }[]): Promise<SeveralAnswer[] | { error: PublishError }> {
  const args = severalArgs.safeParse(items);
  if (!args.success) return { error: 'invalid' };
  return eachOf(args.data, async ({ id, version }): Promise<SeveralAnswer> => {
    const answer = await requestPublishAction(id, version);
    return { id, answer: 'ask' in answer ? { asks: true } : 'requestId' in answer ? { requestId: answer.requestId } : answer };
  });
}

/**
 * Counts a publish that was not requested in the friction record (SV-10), by its code alone; the answer is
 * passed on as it is. A lost session is not counted, since only a signed-in editor can add to the record, nor
 * is the generic error: a service that failed refused nothing. What the worker refuses later is told by the page that asked (`editor/friction.ts`).
 */
async function countRefusal(answer: PublishActionResult): Promise<PublishActionResult> {
  if (!('error' in answer) || answer.error === 'auth' || answer.error === 'error') return answer;
  try {
    recordFriction(await createEditorClient(), 'publish_refused', answer.error === 'version_conflict' ? 'version_conflict' : 'other');
  } catch {
    // Not counted.
  }
  return answer;
}

/**
 * Requests withdrawal of the entry from the tenant's sites (§6.2: never refused because of
 * references). An entry that is not published, with no publish in flight, is `not_published` (M5-01).
 */
export async function requestUnpublishAction(entryIdArg: string): Promise<RequestResult> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return { error: 'invalid' };
  return request(args.data, (client, entry) => client.rpc('request_unpublish', { p_entry_id: entry }));
}

/** Why a time could not be set or cancelled, for the words beside it. */
export type ScheduleError = 'invalid' | 'past' | 'far' | 'order' | 'off' | 'auth' | 'tenant_inactive' | 'not_published' | 'in_flight' | 'conflict' | 'no_changes' | 'gaps' | 'reference' | 'outdated' | 'address_changed' | 'error';

const SCHEDULE_ERRORS: Readonly<Record<string, ScheduleError>> = { due_past: 'past', due_far: 'far', feature_off: 'off', tenant_inactive: 'tenant_inactive', not_published: 'not_published', due_order: 'order', in_flight: 'in_flight', version_conflict: 'conflict', no_changes: 'no_changes', reference_waits: 'reference' };

/** The entry as the editor's own session has it, then the call: what both schedule actions share. Nothing is requested, so no worker is triggered. */
async function schedule<Stopped = never>(id: string, call: (client: Client, entry: string) => PromiseLike<RpcAnswer>, first?: (client: Client, context: EntryContext) => Promise<Stopped | { error: ScheduleError } | null>): Promise<{ data: unknown } | { error: ScheduleError } | Stopped> {
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { error: 'auth' };
    const context = await loadEntryContext(client, id);
    if (!context) return { error: 'error' };
    const stopped = await first?.(client, context);
    if (stopped) return stopped;
    const { data, error, status } = await call(client, context.entryId);
    if (!error) return { data };
    return { error: (error.code === 'P0001' && error.message ? SCHEDULE_ERRORS[error.message] : undefined) ?? authOrError({ error, status }) };
  } catch {
    return { error: 'error' };
  }
}

/**
 * Sets when the entry leaves the tenant's sites (decision 113.1; `api.schedule_unpublish` in
 * 20270102100000_timed_withdrawal.sql), or replaces the time there is. The database holds it, in the editor's
 * name, and the sweep makes the ordinary request once it has come; nothing is requested here. The answer is
 * the time as it was stored, to the minute. Refused while the switch `scheduled_withdrawal` is off.
 */
export async function scheduleUnpublishAction(entryIdArg: string, at: string): Promise<{ at: string } | { error: ScheduleError }> {
  const args = z.object({ id: entryId, at: z.iso.datetime({ offset: true, precision: -1 }) }).safeParse({ id: entryIdArg, at });
  if (!args.success) return { error: 'invalid' };
  const result = await schedule(args.data.id, (client, entry) => client.rpc('schedule_unpublish', { p_entry_id: entry, p_due_at: args.data.at }));
  if ('error' in result) return result;
  return typeof result.data === 'string' ? { at: result.data } : { error: 'error' };
}

/** Cancels it. `cancelled` false: nothing waited, so its time had come, or somebody else had cancelled it. Works with the switch off too. */
export async function unscheduleUnpublishAction(entryIdArg: string): Promise<{ cancelled: boolean } | { error: ScheduleError }> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return { error: 'invalid' };
  const result = await schedule(args.data, (client, entry) => client.rpc('unschedule_unpublish', { p_entry_id: entry }));
  return 'error' in result ? result : { cancelled: result.data === true };
}

/**
 * Sets when the draft at `version` is published (decision 113.1; `api.schedule_publish` in
 * 20270103100000_timed_publication.sql), or replaces the time there is. From then on nothing changes the draft until
 * it is published or this is cancelled. The answer is the time as it was stored, to the minute, or the question a
 * publish asks first (`askFirst`), which a second call answers by naming the version as confirmed.
 *
 * Nobody may be looking when the time comes, so what the worker would refuse a publish for is asked now: what the
 * draft lacks (`gapsOf`), and an entry it refers to that will not be on the site. The worker asks all of it again.
 * `shown`: as for a publish, held against the entry's address last.
 */
export async function schedulePublishAction(entryIdArg: string, version: number, at: string, confirmedVersion?: number, shown?: ShownAddress): Promise<{ at: string } | { error: ScheduleError } | PublishAsk> {
  const args = z
    .object({ id: entryId, version: draftVersion, at: z.iso.datetime({ offset: true, precision: -1 }), confirmed: draftVersion.optional(), shown: shownAddress })
    .safeParse({ id: entryIdArg, version, at, confirmed: confirmedVersion, shown });
  if (!args.success) return { error: 'invalid' };
  const asked = args.data.confirmed === args.data.version;
  const result = await schedule<PublishAsk>(
    args.data.id,
    async (client, entry) => {
      const answer = await client.rpc('schedule_publish', { p_entry_id: entry, p_expected_version: args.data.version, p_due_at: args.data.at });
      // As a publish does: what a copied entry still had open is settled with it. Should that fail, it is asked again another time.
      if (!answer.error && asked) await client.rpc('confirm_copied', { p_entry_id: entry }).then(() => undefined, () => undefined);
      return answer;
    },
    async (client, context) => {
      const read = await readEntryDetail(client, context.entryId, context.tenantId);
      if (read.error) return { error: authOrError({ error: read.error, status: read.status }) };
      if (!read.data || read.data.draft_version !== args.data.version) return { error: 'conflict' };
      if (read.data.schema_version !== context.type.version) return { error: 'outdated' };
      const gaps = gapsOf(context.type, read.data.data);
      if (gaps === null || gaps.length > 0) return { error: gaps === null ? 'error' : 'gaps' };
      const question = asked ? null : await askFirst(client, context, args.data.version);
      if (question) return 'error' in question ? { error: question.error === 'auth' ? 'auth' : 'error' } : question;
      return args.data.shown && (await addressMoved(client, context, args.data.shown)) ? { error: 'address_changed' } : null;
    },
  );
  if ('error' in result || 'ask' in result) return result;
  return typeof result.data === 'string' ? { at: result.data } : { error: 'error' };
}

/** Cancels it, and with it the withdrawal that was to follow, of an entry that is not on the site. As `unscheduleUnpublishAction`. */
export async function unschedulePublishAction(entryIdArg: string): Promise<{ cancelled: boolean } | { error: ScheduleError }> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return { error: 'invalid' };
  const result = await schedule(args.data, (client, entry) => client.rpc('unschedule_publish', { p_entry_id: entry }));
  return 'error' in result ? result : { cancelled: result.data === true };
}

/**
 * Asks for what is published of the entry to be delivered again and proven („Reyna aftur“ at the site
 * line; decision 107.4, `api.request_redeliver` in 20261220170200_send_again.sql): no revision, no new
 * publication time. `publishedVersion` is the draft version that is published as the editor last read
 * it; another is `version_conflict`. The database refuses it while the switch `send_again` is off for
 * the tenant, while any request of the entry is undecided (or was decided within five seconds), and for
 * an entry that is not published. Every refusal but a lost session and an inactive tenant reads as the
 * request not sent ('error'): the controls say „Ekki tókst að senda beiðnina“ and change nothing.
 */
export async function requestRedeliverAction(entryIdArg: string, publishedVersion: number): Promise<RequestResult> {
  const args = z.object({ id: entryId, version: draftVersion }).safeParse({ id: entryIdArg, version: publishedVersion });
  if (!args.success) return { error: 'invalid' };
  return request(
    args.data.id,
    (client, entry) => client.rpc('request_redeliver', { p_entry_id: entry, p_expected_draft_version: args.data.version }),
    (error, status) => (error.code === 'P0001' && error.message === 'tenant_inactive' ? 'tenant_inactive' : authOrError({ error, status })),
  );
}

/**
 * The entry's address on its site, read again („Opna á vef“, „Afrita slóð“) once the page has seen its
 * first publish, which locks the slug: by the type's path and the slug as it is now, with the editor's
 * own session (the entry through `api.entry_list` and an active tenant of theirs, `loadEntryContext`;
 * the site through `api.tenant_sites`). Null for anything else, a failure included: the page keeps the
 * address it has, or the site.
 */
export async function entrySiteLinkAction(entryIdArg: string): Promise<string | null> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return null;
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return null;
    const context = await loadEntryContext(client, args.data);
    if (!context) return null;
    return entrySiteLink(await readSiteBase(client, context.tenantId), context.tenantSlug, context.type.name, { id: context.entryId, slug: context.slug });
  } catch {
    return null;
  }
}
