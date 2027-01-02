// Worker step 1: claim a publish request, validate and project the draft, and commit it through
// the database (spec §6.1–6.3, §5.3; plan Task 19, decisions 10, 34 and 35). The worker trusts
// nothing but the database: it reads the request, the draft and the references' targets in one
// statement (api.worker_read_request), and the commit copies the data from cms.drafts itself,
// re-checking the version, schema version, tenant, membership and references (§6.2).
//
// Before committing a publish, the private original of every asset the draft references that is not
// public yet must exist in media-private (plan Task 30, decision 36.4): the release build copies it
// then, and a missing one would fail every build of the tenant. If one is missing the request fails
// validation (`asset_missing`) with an alert and is never committed, so an entry already live stays
// at its published revision.
//
// Each of those originals is then read and its metadata derived again from its bytes (M3-07,
// decision 50.5): api.register_asset records what the caller declares, so a direct call can store
// false dimensions, type, size or hash. An asset whose stored metadata differs from what its
// original's bytes say, or whose original is not a JPEG, PNG or WebP of at most 20 MB, fails the
// request (`asset_mismatch`) with an alert, and the entry is not committed. Originals are
// immutable for editors (media-private has no update or delete policy), and the metadata columns
// for every writer but the owner, so what is checked here is what the release build copies.
import { SCHEDULE_LATE } from '@/editor/publish/schedule';
import { DRAFT_OUTDATED, DRAFT_SCHEMA_AHEAD, ProjectionError, projectEntry, misplacedSvgs, supportsDocuments, supportsSvg, type ContentType, type ProjectionContext } from '@litljomi/cms-schema';
import { inspectImage, inspectSvg } from '@/editor/server/image-metadata';
import { getModule, getType } from '@/modules/registry';
import { supabaseUrl } from '../../lib/supabase/env';
import type { SupabaseClient } from '../../lib/supabase/types';
import { createAdminClient } from '../admin-client';
import { alert } from './alerts';
import type { RequestAction } from './build-release';
import { contextFromRead, localStackOrigin, publicMediaUrl, type ReadRef } from './projection-context';
import { hasPublicCopy, hasPublicPdfCopy, hasPublicSvgCopy } from './public-copy';
import { inspectPdf, looksLikePdf, PDF_MIME } from '../../lib/public-pdf';
import { SVG_MIME, type SvgReason } from '../../lib/svg';
import { callRpc, isApiError } from './rpc';
import { depthGuarded, issuesOf, validate, type Failure } from './validate';
import { MEDIA_PRIVATE, privateMediaPath } from './storage-paths';

export type RequestStatus = 'committed' | 'failed_validation' | 'superseded' | 'rejected' | 'failed' | 'skipped';

/**
 * What became of one request. `status` is the request's final status as the database recorded it,
 * or `skipped` when this run did not process it (not claimable, or finished meanwhile by another
 * run). `errors` is the error object recorded on the request when it did not commit. `type` and
 * `tenantSlug` are null only when a request failed before it could be read.
 */
export type RequestOutcome = {
  requestId: string;
  tenantId: string;
  tenantSlug: string | null;
  entryId: string;
  action: RequestAction;
  type: string | null;
  status: RequestStatus;
  errors?: unknown;
};

/**
 * An unexpected error leaves a request validating; the claim after 5 minutes retries it, up to this
 * many attempts (§6.3). The claim functions hold the same number: a request that has used them (a
 * worker killed mid-request leaves no failure behind) is failed at the claim, not claimed again
 * (20261104150000_publish_state.sql), as is one requested more than an hour ago (its deadline).
 */
export const MAX_ATTEMPTS = 5;

export type ProcessOptions = {
  /**
   * Whether an object exists in media-private (a path `{tenant_id}/{asset_id}/{filename}`); throws
   * when it cannot tell. Defaults to the admin client's Storage API.
   */
  originalExists?: (path: string) => Promise<boolean>;
  /**
   * The bytes of an object in media-private that exists; throws when it cannot be read. Defaults
   * to a download through the admin client's Storage API.
   */
  readOriginal?: (path: string) => Promise<Uint8Array>;
};

type ClaimedRow = {
  id: string | null;
  tenant_id: string;
  entry_id: string;
  action: RequestAction;
  /** 'validating' when claimed; 'failed' when the claim failed it instead (attempts or deadline). */
  status: string;
  error: unknown;
  draft_version: number | null;
  attempts: number;
  /** When the sweep made the request for an editor who had set the time (decision 113.1); null when one asked. */
  scheduled_for?: string | null;
};

/** A row the claim returned: its id is set. */
type ClaimedRequest = ClaimedRow & { id: string };

/** A publication asked for this long after the time that was set for it is refused: the sweep was away, or the tenant suspended. */
const PUBLICATION_LATE_MS = 24 * 60 * 60_000;

type WorkerRead = {
  request: ClaimedRequest & { error: unknown; /** The time an editor had set, of a request the sweep made of it. */ scheduled_for?: string | null; requested_at?: string };
  entry: { id: string; tenant_id: string; type: string; slug: string | null };
  tenant: { id: string; slug: string; status: string };
  draft: { data: unknown; version: number; schema_version: number };
  refs: ReadRef[];
};

/** The status a commit function returns (and records on the request). */
type CommitStatus = Exclude<RequestStatus, 'skipped'>;

type Result = { status: CommitStatus; errors?: unknown };

/**
 * Claims one request (api.worker_claim_request) and processes it. A request that is not claimable
 * (already being processed, or finished) is `skipped`. An unexpected error below the attempt limit
 * is thrown, leaving the request validating for the re-claim; at the limit the request is failed
 * and an alert raised.
 */
export async function processRequestById(requestId: string, options: ProcessOptions = {}): Promise<RequestOutcome> {
  const db = createAdminClient();
  const row = await callRpc<ClaimedRow | null>(db, 'worker_claim_request', { p_request_id: requestId });
  if (row?.id == null) {
    const read = await callRpc<WorkerRead>(db, 'worker_read_request', { p_request_id: requestId });
    return { ...outcomeOf(read), status: 'skipped' };
  }
  if (row.status !== 'validating') return failedAtClaim(row as ClaimedRequest);
  return processClaimed(db, row as ClaimedRequest, originalsOf(db, options));
}

/**
 * Claims up to `limit` pending (or stale) requests, oldest first (api.worker_claim_requests), and
 * processes them one after another. A request that hits an unexpected error is logged and left
 * validating for the re-claim; it has no outcome here, and the others still run.
 */
export async function processPendingRequests(limit = 10, options: ProcessOptions = {}): Promise<RequestOutcome[]> {
  const db = createAdminClient();
  const rows = (await callRpc<ClaimedRequest[] | null>(db, 'worker_claim_requests', { p_limit: limit })) ?? [];
  const outcomes: RequestOutcome[] = [];
  const originals = originalsOf(db, options);
  for (const row of rows) {
    if (row.status !== 'validating') {
      outcomes.push(await failedAtClaim(row));
      continue;
    }
    try {
      outcomes.push(await processClaimed(db, row, originals));
    } catch (error) {
      // failUnexpected logged the cause; this line records that the sweep moved on without it.
      console.error(`[cms-worker] request ${row.id} has no outcome in this sweep; it stays validating for the re-claim`, error);
    }
  }
  return outcomes;
}

/** Concurrent Storage `exists` requests while checking a request's private originals. */
const ORIGINAL_CHECKS_AT_A_TIME = 8;
/**
 * Concurrent downloads while re-deriving originals' metadata: each up to 20 MB in memory, a PDF up to
 * 50 MB with its bounded reading beside it (LB-32), so two at a time.
 */
const ORIGINAL_READS_AT_A_TIME = 2;

/** Access to the private originals: whether one exists, and its bytes. */
type Originals = { exists: (path: string) => Promise<boolean>; read: (path: string) => Promise<Uint8Array> };

/** The given lookups, or media-private through the admin client for those not given. */
function originalsOf(db: SupabaseClient, options: ProcessOptions): Originals {
  const exists =
    options.originalExists ??
    (async (path: string) => {
      // storage-js answers `data: false` with an error for 400 and 404 and throws on anything else.
      // An answer that is neither (no `true`, no `false`) is not read as "missing": it fails.
      const { data, error } = await db.storage.from(MEDIA_PRIVATE).exists(path);
      if (typeof data !== 'boolean') throw new Error(`media-private exists(${path}): ${error?.message ?? 'no answer'}`);
      return data;
    });
  const read =
    options.readOriginal ??
    (async (path: string) => {
      // The original was just found; failing to read it now is unexpected (retried), never "missing".
      const { data, error } = await db.storage.from(MEDIA_PRIVATE).download(path);
      if (error || !data) throw new Error(`media-private download(${path}): ${error?.message ?? 'no data'}`);
      return new Uint8Array(await data.arrayBuffer());
    });
  return { exists, read };
}

function outcomeOf(read: WorkerRead): Omit<RequestOutcome, 'status'> {
  return {
    requestId: read.request.id,
    tenantId: read.request.tenant_id,
    tenantSlug: read.tenant.slug,
    entryId: read.request.entry_id,
    action: read.request.action,
    type: read.entry.type,
  };
}

async function processClaimed(db: SupabaseClient, row: ClaimedRequest, originals: Originals): Promise<RequestOutcome> {
  let read: WorkerRead | null = null;
  try {
    read = await callRpc<WorkerRead>(db, 'worker_read_request', { p_request_id: row.id });
    const result = await commitAs(db, row, read, originals);
    if (result.status !== 'committed' && result.errors === undefined) await addRecordedErrors(db, row.id, result);
    // Nobody is there to see a refusal of what the clock asked for: the editor who set the time has lost
    // access, or the tenant was suspended just then. The site is as it was, so the operator is told.
    if (result.status === 'rejected' && row.scheduled_for) {
      await alert('publish_request.schedule_rejected', { tenantId: row.tenant_id, requestId: row.id, entryId: row.entry_id, action: row.action, scheduledFor: row.scheduled_for, errors: result.errors });
    }
    return { ...outcomeOf(read), ...result };
  } catch (error) {
    // forbidden or not_found from a commit or a rejection: another run re-claimed the request and
    // finished it first (decision 35).
    if (read !== null && isApiError(error, 'forbidden', 'not_found')) return { ...outcomeOf(read), status: 'skipped' };
    return failUnexpected(db, row, read, error);
  }
}

/** Commits a request as what it asks. An action this worker does not know is an unexpected error, never a publish. */
async function commitAs(db: SupabaseClient, row: ClaimedRequest, read: WorkerRead, originals: Originals): Promise<Result> {
  switch (row.action) {
    case 'publish':
      return publish(db, read, originals);
    case 'unpublish':
      return { status: await callRpc<CommitStatus>(db, 'worker_commit_unpublish', { p_request_id: row.id }) };
    case 'redeliver':
      // Decision 107: what is published goes out again. There is no draft to validate; the build
      // projects the published revision, as it does for every entry.
      return { status: await callRpc<CommitStatus>(db, 'worker_commit_redeliver', { p_request_id: row.id }) };
    default:
      throw new Error(`unknown request action: ${String(row.action satisfies never)}`);
  }
}

/**
 * The commit recorded why the request did not commit (superseded, rejected, invalid references):
 * reads it back into `result.errors`. The request is already finished, so a failed re-read is
 * logged and the status returned without `errors`, not retried.
 */
async function addRecordedErrors(db: SupabaseClient, requestId: string, result: Result): Promise<void> {
  try {
    const after = await callRpc<WorkerRead>(db, 'worker_read_request', { p_request_id: requestId });
    result.errors = after.request.error;
  } catch (error) {
    console.error(`[cms-worker] request ${requestId} finished as ${result.status}, but its recorded error could not be read`, error);
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * §6.3: retry through the re-claim below MAX_ATTEMPTS; at the limit, fail the request and alert.
 * The stored error is a stable code (editors can read publish_requests.error); the database
 * message goes only to the log and the alert (service_role and platform admins).
 */
async function failUnexpected(db: SupabaseClient, row: ClaimedRequest, read: WorkerRead | null, error: unknown): Promise<RequestOutcome> {
  if (row.attempts < MAX_ATTEMPTS) {
    console.error(`[cms-worker] request ${row.id} failed (attempt ${row.attempts} of ${MAX_ATTEMPTS}); left for retry`, error);
    throw error;
  }
  const failure = { code: 'unexpected', attempts: row.attempts };
  const details = { tenantId: row.tenant_id, requestId: row.id, entryId: row.entry_id, action: row.action, ...failure, message: messageOf(error) };
  const base = read
    ? outcomeOf(read)
    : { requestId: row.id, tenantId: row.tenant_id, tenantSlug: null, entryId: row.entry_id, action: row.action, type: null };
  try {
    await callRpc(db, 'worker_reject_request', { p_request_id: row.id, p_status: 'failed', p_error: failure });
  } catch (rejectError) {
    if (isApiError(rejectError, 'forbidden', 'not_found')) return { ...base, status: 'skipped' };
    // The request stays validating and is re-claimed; alert now, as the limit is already reached.
    console.error(`[cms-worker] request ${row.id} reached ${row.attempts} attempts, but failed could not be stored`, rejectError);
    await alert('publish_request.failed', { ...details, stored: false, storeError: messageOf(rejectError) });
    throw rejectError;
  }
  await alert('publish_request.failed', details);
  return { ...base, status: 'failed', errors: failure };
}

/**
 * A request the claim failed instead of claiming it (§6.3): it had used its MAX_ATTEMPTS, or was past
 * its deadline. The database recorded `failed` and the code; the worker raises the alert and never
 * processes it. Fails closed: any status other than 'validating' is not processed.
 */
async function failedAtClaim(row: ClaimedRequest): Promise<RequestOutcome> {
  const errors = row.error ?? { code: 'unexpected' };
  const code = typeof errors === 'object' && errors !== null && 'code' in errors ? (errors as { code: unknown }).code : 'unexpected';
  await alert('publish_request.failed', {
    tenantId: row.tenant_id,
    requestId: row.id,
    entryId: row.entry_id,
    action: row.action,
    code,
    attempts: row.attempts,
    atClaim: true,
  });
  return {
    requestId: row.id,
    tenantId: row.tenant_id,
    tenantSlug: null,
    entryId: row.entry_id,
    action: row.action,
    type: null,
    status: 'failed',
    errors,
  };
}

/** Validates and projects a publish request's draft, checks its private originals, then commits it (§6.1, §6.2). */
async function publish(db: SupabaseClient, read: WorkerRead, originals: Originals): Promise<Result> {
  const { request, entry, tenant, draft } = read;
  const commit = (validatedVersion: number | null, title: string | null, sortAt: string | null) =>
    callRpc<CommitStatus>(db, 'worker_commit_publish', {
      p_request_id: request.id,
      p_validated_draft_version: validatedVersion,
      p_validated_schema_version: draft.schema_version,
      p_title: title,
      p_sort_at: sortAt,
    });
  const reject = async (errors: Record<string, unknown>): Promise<Result> => {
    await callRpc(db, 'worker_reject_request', { p_request_id: request.id, p_status: 'failed_validation', p_error: errors });
    return { status: 'failed_validation', errors };
  };

  // What was set for a day is not published long after it (§6.1).
  if (request.scheduled_for && Date.parse(request.requested_at ?? '') - Date.parse(request.scheduled_for) > PUBLICATION_LATE_MS) return reject({ code: SCHEDULE_LATE });

  // The draft moved on after the request: no validation; the commit records superseded itself.
  if (draft.version !== request.draft_version) return { status: await commit(request.draft_version, null, null) };

  const module = getModule(tenant.slug);
  const type = getType(tenant.slug, entry.type);
  if (!module || !type) return reject({ code: 'unknown_type', type: entry.type });
  // §5.3: only a draft at the type's current schema version can be published. The worker never
  // upcasts a draft (the editor or the draft migration saves it at the current version first); the
  // code tells an outdated draft (DRAFT_OUTDATED, which can be updated) from one written by a newer
  // deploy than this one (DRAFT_SCHEMA_AHEAD).
  if (draft.schema_version !== type.version) {
    const code = draft.schema_version < type.version ? DRAFT_OUTDATED : DRAFT_SCHEMA_AHEAD;
    return reject({ code, draftSchemaVersion: draft.schema_version, currentSchemaVersion: type.version });
  }
  // projectEntry validates again, but validating first gives the editor's own errors their own
  // code (invalid_data); projection_failed is left for what only the projection can find.
  const invalid = validate(type, draft.data);
  if (invalid) return reject(invalid);
  // Decision 34.5: an entry of a type with a page of its own needs a slug for its path; a type shown
  // only on shared pages (no `path`, A7) needs none. Checked on the read only, not again at commit:
  // the revision stores no path, and the release build projects with the slug the entry has then.
  const integration = Object.hasOwn(module.site, type.name) ? module.site[type.name] : undefined;
  if (integration?.path && entry.slug === null) return reject({ code: 'slug_required' });

  // Project exactly as the release build would (§6.2), so committed content is deliverable.
  const base = supabaseUrl();
  const ctx = contextFromRead(read.refs, module, (path) => publicMediaUrl(base, path), localStackOrigin(base));
  const unprojectable = project(type, draft.data, ctx);
  if (unprojectable) return reject(unprojectable);
  // LB-32: a link's file must be a PDF, and every other use of a file an image. Checked here, on the
  // stored type, because before the commit a new file has no public address to project.
  // An SVG stands only in an image field that takes one (decision 122.7), judged by the data's own places.
  const svgs = new Set(read.refs.flatMap((r) => (r.kind === 'asset' && r.mime === SVG_MIME ? [r.id] : [])));
  const misused = [...new Set([...misusedAssets(read.refs), ...misplacedSvgs(type, draft.data, (id) => svgs.has(id))])];
  if (misused.length > 0) return reject({ code: 'asset_kind', assetIds: misused });

  // Decision 36.4: the originals the release build will copy must exist, or the request fails here.
  const pending = pendingOriginals(read);
  const missing = await missingOriginals(pending, originals.exists);
  if (missing.length > 0) {
    const result = await reject({ code: 'asset_missing', assetIds: missing });
    await alert('publish_request.asset_missing', { tenantId: tenant.id, requestId: request.id, entryId: entry.id, assetIds: missing });
    return result;
  }

  // M3-07: the stored metadata must be what the originals' bytes say.
  const mismatched = await mismatchedOriginals(db, tenant.id, pending, originals.read, { documents: supportsDocuments(module), svg: supportsSvg(module) });
  if (mismatched.length > 0) {
    const assetIds = mismatched.map((m) => m.id);
    const result = await reject({ code: 'asset_mismatch', assetIds });
    await alert('publish_request.asset_mismatch', { tenantId: tenant.id, requestId: request.id, entryId: entry.id, assets: mismatched });
    return result;
  }

  const { title, sortAt } = type.queryColumns(draft.data);
  return { status: await commit(draft.version, title, sortAt) };
}

/** A reference at this path is a rich-text link's target (`…"marks"[n]."attrs"."asset"`), not an image. */
const FILE_LINK_PATH = /\."marks"\[\d+\]\."attrs"\."asset"$/;
const IMAGE_MIMES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp', SVG_MIME]);

/** The assets referenced as what they are not: a link to anything but a PDF, an image use of anything but an image. Which image uses take an SVG is `misplacedSvgs`'s to say. */
export function misusedAssets(refs: readonly ReadRef[]): string[] {
  const out = new Set<string>();
  for (const r of refs) {
    // An asset the read gives no type for (another tenant's, an unknown id) is refused by the
    // commit as an invalid reference, or here as a missing original; nothing to judge.
    if (r.kind !== 'asset' || r.archived || r.mime === null) continue;
    const ok = FILE_LINK_PATH.test(r.path) ? r.mime === PDF_MIME : IMAGE_MIMES.has(r.mime);
    if (!ok) out.add(r.id);
  }
  return [...out];
}

/** A referenced asset whose original the release build will copy; `path` is null when it cannot be built. */
type PendingOriginal = { id: string; path: string | null };

/**
 * The referenced assets that are not public yet, not archived and in the request's tenant (the
 * read gives a filename only then; the commit refuses the others as invalid references), once
 * each, in reference order. The path is the one api.register_asset requires.
 */
function pendingOriginals(read: WorkerRead): PendingOriginal[] {
  const assets: PendingOriginal[] = [];
  const seen = new Set<string>();
  for (const r of read.refs) {
    if (r.kind !== 'asset' || r.archived || r.public_path !== null || r.filename === null || seen.has(r.id)) continue;
    seen.add(r.id);
    let path: string | null;
    try {
      path = privateMediaPath(read.tenant.id, r.id, r.filename);
    } catch {
      path = null;
    }
    assets.push({ id: r.id, path });
  }
  return assets;
}

/**
 * The ids of the pending assets whose private original is not in media-private, in reference
 * order. An asset whose path cannot be built cannot have an original there, so it counts as
 * missing.
 */
async function missingOriginals(assets: PendingOriginal[], originalExists: Originals['exists']): Promise<string[]> {
  // At most ORIGINAL_CHECKS_AT_A_TIME Storage requests in flight (up to 1,000 references, decision 28).
  const present: boolean[] = [];
  for (let i = 0; i < assets.length; i += ORIGINAL_CHECKS_AT_A_TIME) {
    const batch = assets.slice(i, i + ORIGINAL_CHECKS_AT_A_TIME);
    present.push(...(await Promise.all(batch.map((a) => (a.path === null ? false : originalExists(a.path))))));
  }
  return assets.filter((_, i) => !present[i]).map((a) => a.id);
}

/** The metadata api.worker_asset_metadata returns for an asset. */
type StoredMetadata = { id: string; original_path: string; mime: string; bytes: number; width: number | null; height: number | null; sha256: string };

/** The metadata fields compared with the original's bytes. */
const METADATA_FIELDS = ['mime', 'bytes', 'width', 'height', 'sha256'] as const;

/** An asset whose stored metadata is not what its original says: the differing fields, or why the original was refused. */
export type MetadataMismatch = { id: string; fields: string[] } | { id: string; original: 'type' | 'size' | 'locked' | 'public_copy' | SvgReason };

/**
 * The pending assets (every one has an original in media-private, checked just before) whose
 * stored metadata differs from what their original's bytes say (`inspectImage`, the same
 * derivation the upload's server action uses), in reference order. An original that is not an
 * accepted image of at most 20 MB, or a PDF of at most 50 MB both readers open, is a mismatch too,
 * and so is one with no public copy (S35, LB-32) and an SVG outside the reader's subset (decision 122.7). The stored row is read through
 * api.worker_asset_metadata; an asset without one, or whose stored path is not the one checked,
 * counts as a mismatch of the path.
 */
async function mismatchedOriginals(
  db: SupabaseClient,
  tenantId: string,
  assets: PendingOriginal[],
  readOriginal: Originals['read'],
  takes: { documents: boolean; svg: boolean },
): Promise<MetadataMismatch[]> {
  if (assets.length === 0) return [];
  const rows = (await callRpc<StoredMetadata[] | null>(db, 'worker_asset_metadata', { p_tenant_id: tenantId, p_asset_ids: assets.map((a) => a.id) })) ?? [];
  const stored = new Map(rows.map((r) => [r.id, r]));
  const check = async (asset: PendingOriginal): Promise<MetadataMismatch | null> => {
    const row = stored.get(asset.id);
    // missingOriginals counted a null path as missing, so every path here is set.
    if (!row || asset.path === null || row.original_path !== asset.path) return { id: asset.id, fields: ['original_path'] };
    const bytes = await readOriginal(asset.path);
    // An SVG (decision 122.7) is read anew by the CMS's own reader, and by nothing else: what was registered is not trusted.
    const svg = row.mime === SVG_MIME;
    if (svg && !takes.svg) return { id: asset.id, original: 'type' };
    // A PDF (LB-32) is parsed only when it was registered as one, in a module that takes documents.
    // PDF bytes registered as anything else, or a PDF where documents aren't taken, are refused
    // without parsing: the parse of a hostile file is bounded, but nobody else gets to start one.
    const pdf = row.mime === PDF_MIME;
    if (pdf !== looksLikePdf(bytes) || (pdf && !takes.documents)) return { id: asset.id, original: 'type' };
    const derived = svg ? inspectSvg(bytes) : pdf ? await inspectPdf(bytes) : await inspectImage(bytes);
    if (!derived.ok) return { id: asset.id, original: derived.reason };
    // bigint columns may arrive as numbers or strings; compare their text (a PDF's sizes are null).
    const fields = METADATA_FIELDS.filter((f) => String(row[f]) !== String(derived[f]));
    if (fields.length > 0) return { id: asset.id, fields };
    // S35: the build publishes the original without its metadata; a file that can't be is refused now.
    return (svg ? hasPublicSvgCopy(bytes) : await (pdf ? hasPublicPdfCopy(bytes) : hasPublicCopy(bytes))) ? null : { id: asset.id, original: 'public_copy' };
  };
  const results: Array<MetadataMismatch | null> = [];
  for (let i = 0; i < assets.length; i += ORIGINAL_READS_AT_A_TIME) {
    results.push(...(await Promise.all(assets.slice(i, i + ORIGINAL_READS_AT_A_TIME).map(check))));
  }
  return results.filter((m): m is MetadataMismatch => m !== null);
}

/** The pre-commit projection; its result is discarded, only its failure matters. */
function project(type: ContentType, data: unknown, ctx: ProjectionContext): Failure {
  return depthGuarded(() => {
    try {
      projectEntry(type, data, ctx);
      return null;
    } catch (error) {
      if (error instanceof ProjectionError) return { code: 'projection_failed', issues: issuesOf(error.issues) };
      throw error;
    }
  });
}
