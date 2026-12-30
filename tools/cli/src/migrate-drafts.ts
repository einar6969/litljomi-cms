// `migrate-drafts`: brings every draft of a tenant's type to the type's current schema version
// (spec §5.3, "On deploy, a migration script applies transforms to all drafts of that type, each as
// a normal versioned draft update"; plan M2-13). Run by Einar only, against production with his
// approval (plan M2 "Local acceptance" step 6); the tests run it against the local stack.
//
// For each draft written below the current version, in entry id order:
// - upcast in memory through the type's transforms (`ContentType.upcast`), then checked and stripped
//   of unknown keys by the type's draft validator, and `title`/`sort_at` taken from the type, as the
//   editor's autosave does (apps/cms saveDraftAction);
// - saved with api.admin_migrate_draft, which changes the draft only if it is still at the version
//   and schema version that were read. A draft changed meanwhile is re-read and tried once more
//   (skipped if it is now current); a second conflict is reported, and nothing of it is changed.
// A second run finds nothing to do (idempotent). Revisions are never read or written: the release
// build upcasts them when reading (M2-05).
//
// It reads its key as `provision` and `boundary-check` do (./hosted.ts): the env file is read as
// text with the `env_value` rules of docs/environment.md section 10, the URL must be https://<--expect-ref>.supabase.co,
// requests go only to that origin with the key in headers, and server errors are reduced to status,
// code and message with the key redacted. Output is entry ids, versions and counts, never draft data.
import type { ContentType, ModuleManifest } from '@litljomi/cms-schema';
import { UpcastError } from '@litljomi/cms-schema';
import {
  Failure,
  UUID_RE,
  UsageError,
  guardedFetch,
  parseArgs,
  readTarget,
  redactAll,
  requiredFlag as required,
  type ArgSpec,
  type FetchFn,
  type Target,
} from './hosted.ts';

export interface MigrateDraftsDeps {
  fetch: FetchFn;
  /** The env file's text. */
  readTextFile: (path: string) => Promise<string>;
  /** The tenant's module manifest (cli.ts imports `@litljomi/module-<slug>`). */
  loadModule: (slug: string) => Promise<ModuleManifest>;
}

export interface MigrateDraftsIo {
  log: (line: string) => void;
  error: (line: string) => void;
}

export const MIGRATE_DRAFTS_USAGE =
  'usage: migrate-drafts --tenant <slug> --type <name> --expect-ref <ref> [--env-file=<absolute path>]';
export const BACKFILL_LIST_DETAILS_USAGE =
  'usage: backfill-list-details --tenant <slug> --type <name> --expect-ref <ref> [--env-file=<absolute path>]';

// `--local` (a local stack only, ./local.ts) for rehearsals, as `provision --local`.
const SPEC: ArgSpec = { positionals: 0, flags: ['--tenant', '--type'], local: true };
// cms.tenants' slug constraint, which is also the module package's name.
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TYPE_RE = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;
/** Drafts read per request; well under PostgREST's max_rows (1000). */
export const PAGE_SIZE = 100;

interface OutdatedDraft {
  entry_id: string;
  version: number;
  schema_version: number;
  data: unknown;
}

type ApiResult = { ok: true; body: unknown } | { ok: false; detail: string; message: string | undefined };

class Api {
  constructor(
    private readonly target: Target,
    private readonly fetchFn: FetchFn,
    private readonly secrets: readonly string[],
  ) {}

  async rpc(name: string, args: Record<string, unknown>): Promise<ApiResult> {
    const result = await guardedFetch(this.fetchFn, this.target.origin, this.secrets, {
      method: 'POST',
      path: `/rest/v1/rpc/${name}`,
      headers: {
        apikey: this.target.key,
        Authorization: `Bearer ${this.target.key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Content-Profile': 'api',
      },
      body: JSON.stringify(args),
    });
    if (result.kind === 'network') return { ok: false, detail: result.detail, message: undefined };
    if (result.ok) return { ok: true, body: result.body };
    return { ok: false, detail: result.detail, message: result.message };
  }
}

const isDraftRow = (x: unknown): x is OutdatedDraft => {
  const r = x as Partial<OutdatedDraft> | null;
  return (
    r !== null &&
    typeof r === 'object' &&
    typeof r.entry_id === 'string' &&
    UUID_RE.test(r.entry_id) &&
    Number.isSafeInteger(r.version) &&
    Number.isSafeInteger(r.schema_version) &&
    typeof r.data === 'object' &&
    r.data !== null
  );
};

interface Context {
  api: Api;
  tenant: string;
  type: ContentType;
  log: (line: string) => void;
  error: (line: string) => void;
}

async function outdated(ctx: Context, after: string | null, entryId: string | null = null, below = ctx.type.version): Promise<OutdatedDraft[]> {
  const result = await ctx.api.rpc('admin_outdated_drafts', {
    p_tenant_slug: ctx.tenant,
    p_type: ctx.type.name,
    p_current_version: below,
    p_after: after,
    p_limit: PAGE_SIZE,
    p_entry_id: entryId,
  });
  if (!result.ok) {
    if (result.message === 'not_found') throw new Failure(`FAILED: tenant ${ctx.tenant} does not exist on the target (not_found); nothing was changed`);
    throw new Failure(`FAILED: reading outdated drafts: ${result.detail}`);
  }
  if (!Array.isArray(result.body) || !result.body.every(isDraftRow)) throw new Failure('FAILED: unexpected response from admin_outdated_drafts');
  return result.body;
}

type Outcome = 'migrated' | 'current' | 'reported';

/** The draft at the current version, as autosave would save it, or the reason it cannot be. */
function prepare(type: ContentType, draft: OutdatedDraft): { ok: true; data: unknown } | { ok: false; reason: string } {
  let upcast: unknown;
  try {
    upcast = type.upcast(draft.data, draft.schema_version);
  } catch (e) {
    if (e instanceof UpcastError) return { ok: false, reason: `cannot upcast (${e.code}${e.atVersion === undefined ? '' : ` at ${e.atVersion}`})` };
    throw e;
  }
  const parsed = type.draftValidator().safeParse(upcast);
  if (!parsed.success) {
    // Field paths only: a message could repeat draft content.
    const paths = [...new Set(parsed.error.issues.map((i) => i.path.join('.') || '(root)'))].join(', ');
    return { ok: false, reason: `invalid after upcast (${paths})` };
  }
  return { ok: true, data: parsed.data };
}

async function migrateOne(ctx: Context, first: OutdatedDraft): Promise<Outcome> {
  let draft = first;
  for (let attempt = 1; ; attempt++) {
    const prepared = prepare(ctx.type, draft);
    if (!prepared.ok) {
      ctx.error(`REPORTED ${draft.entry_id}: ${prepared.reason}; draft left at schema version ${draft.schema_version}`);
      return 'reported';
    }
    const { title, sortAt, detail } = ctx.type.queryColumns(prepared.data);
    const saved = await ctx.api.rpc('admin_migrate_draft', {
      p_entry_id: draft.entry_id,
      p_expected_version: draft.version,
      p_from_schema_version: draft.schema_version,
      p_data: prepared.data,
      p_schema_version: ctx.type.version,
      p_title: title,
      p_sort_at: sortAt,
      p_preview_detail: detail,
    });
    if (saved.ok) {
      if (!Number.isSafeInteger(saved.body)) throw new Failure('FAILED: unexpected response from admin_migrate_draft');
      ctx.log(
        `migrated ${draft.entry_id}: schema version ${draft.schema_version} -> ${ctx.type.version}, draft version ${draft.version} -> ${String(saved.body)}`,
      );
      return 'migrated';
    }
    if (saved.message === 'not_found') {
      ctx.error(`REPORTED ${draft.entry_id}: the draft no longer exists (not_found)`);
      return 'reported';
    }
    if (saved.message === 'draft_locked') {
      ctx.error(`REPORTED ${draft.entry_id}: a time is set for it to be published (draft_locked); draft left at schema version ${draft.schema_version}, and its publication will be refused unless it is cancelled and the draft updated`);
      return 'reported';
    }
    if (saved.message !== 'version_conflict') throw new Failure(`FAILED: saving draft ${draft.entry_id}: ${saved.detail}`);
    if (attempt === 2) {
      ctx.error(`REPORTED ${draft.entry_id}: changed during the migration twice (version_conflict); draft left as it is`);
      return 'reported';
    }
    // Changed since it was read: read it again and try once more, unless it is now current.
    const [again] = await outdated(ctx, null, draft.entry_id);
    if (again === undefined) {
      ctx.log(`current ${draft.entry_id}: saved at the current schema version meanwhile`);
      return 'current';
    }
    ctx.log(`retrying ${draft.entry_id}: changed since it was read (draft version ${draft.version} -> ${again.version})`);
    draft = again;
  }
}

async function migrate(ctx: Context): Promise<number> {
  const counts: Record<Outcome, number> = { migrated: 0, current: 0, reported: 0 };
  let after: string | null = null;
  for (;;) {
    const page = await outdated(ctx, after);
    for (const draft of page) counts[await migrateOne(ctx, draft)] += 1;
    if (page.length < PAGE_SIZE) break;
    after = page[page.length - 1]!.entry_id;
  }
  ctx.log(
    `${ctx.tenant}/${ctx.type.name} at schema version ${ctx.type.version}: ${counts.migrated} migrated, ` +
      `${counts.current} already current, ${counts.reported} reported`,
  );
  return counts.reported === 0 ? 0 : 1;
}

// ---------------------------------------------------------------------------
// `backfill-list-details` (decision 92): writes each current draft's list detail
// (cms.drafts.preview_detail) from its own data, as a save would (`queryColumns`), through
// api.admin_set_preview_detail at the version that was read. Only a detail that differs is
// written, and each such write raises the draft's version by one, as any draft update does
// (§4.3); a second run writes nothing. A draft below the current schema version is reported and
// left for `migrate-drafts`, which writes the detail as it migrates. Data is never written.
// Output is entry ids, versions and counts, never draft data or the detail.

type BackfillOutcome = 'written' | 'unchanged' | 'reported';

/** Every draft of the type at or below the current schema version, a page at a time. */
const allDrafts = (ctx: Context, after: string | null, entryId: string | null = null) => outdated(ctx, after, entryId, ctx.type.version + 1);

async function backfillOne(ctx: Context, first: OutdatedDraft): Promise<BackfillOutcome> {
  let draft = first;
  for (let attempt = 1; ; attempt++) {
    if (draft.schema_version !== ctx.type.version) {
      ctx.error(`REPORTED ${draft.entry_id}: written at schema version ${draft.schema_version}, below ${ctx.type.version}; run migrate-drafts first`);
      return 'reported';
    }
    const { detail } = ctx.type.queryColumns(draft.data);
    const saved = await ctx.api.rpc('admin_set_preview_detail', { p_entry_id: draft.entry_id, p_expected_version: draft.version, p_preview_detail: detail });
    if (saved.ok) {
      if (!Number.isSafeInteger(saved.body)) throw new Failure('FAILED: unexpected response from admin_set_preview_detail');
      if (saved.body === draft.version) return 'unchanged';
      ctx.log(`written ${draft.entry_id}: draft version ${draft.version} -> ${String(saved.body)}`);
      return 'written';
    }
    if (saved.message === 'not_found') {
      ctx.error(`REPORTED ${draft.entry_id}: the draft no longer exists (not_found)`);
      return 'reported';
    }
    if (saved.message === 'draft_locked') {
      ctx.error(`REPORTED ${draft.entry_id}: a time is set for it to be published (draft_locked); left as it is`);
      return 'reported';
    }
    if (saved.message !== 'version_conflict') throw new Failure(`FAILED: writing the detail of ${draft.entry_id}: ${saved.detail}`);
    if (attempt === 2) {
      ctx.error(`REPORTED ${draft.entry_id}: changed during the backfill twice (version_conflict); left as it is`);
      return 'reported';
    }
    // Saved meanwhile: that save wrote its own detail, but read it again and make sure.
    const [again] = await allDrafts(ctx, null, draft.entry_id);
    if (again === undefined) {
      ctx.error(`REPORTED ${draft.entry_id}: no longer found`);
      return 'reported';
    }
    draft = again;
  }
}

async function backfill(ctx: Context): Promise<number> {
  if (ctx.type.preview.detail === undefined) {
    throw new Failure(`FAILED: type ${ctx.type.name} has no preview detail; nothing was sent`);
  }
  const counts: Record<BackfillOutcome, number> = { written: 0, unchanged: 0, reported: 0 };
  let after: string | null = null;
  for (;;) {
    const page = await allDrafts(ctx, after);
    for (const draft of page) counts[await backfillOne(ctx, draft)] += 1;
    if (page.length < PAGE_SIZE) break;
    after = page[page.length - 1]!.entry_id;
  }
  ctx.log(`${ctx.tenant}/${ctx.type.name}: ${counts.written} written, ${counts.unchanged} already right, ${counts.reported} reported`);
  return counts.reported === 0 ? 0 : 1;
}

/** Runs `backfill-list-details ...`: as `migrate-drafts`, with the backfill in place of the migration. */
export function runBackfillListDetails(args: string[], io: MigrateDraftsIo, deps: MigrateDraftsDeps): Promise<number> {
  return runMigrateDrafts(args, io, deps, 'backfill-list-details');
}

/** Runs `migrate-drafts ...`; returns the exit code (0 ok, 1 refused, failed or a draft reported, 2 usage). */
export async function runMigrateDrafts(
  args: string[],
  io: MigrateDraftsIo,
  deps: MigrateDraftsDeps,
  command: 'migrate-drafts' | 'backfill-list-details' = 'migrate-drafts',
): Promise<number> {
  const secrets: string[] = [];
  const log = (line: string) => io.log(redactAll(line, secrets));
  const error = (line: string) => io.error(redactAll(line, secrets));

  let tenant: string;
  let typeName: string;
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(args, SPEC);
    tenant = required(parsed, '--tenant', SLUG_RE);
    typeName = required(parsed, '--type', TYPE_RE);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    error(`${command}: ${e.message}`);
    error(command === 'migrate-drafts' ? MIGRATE_DRAFTS_USAGE : BACKFILL_LIST_DETAILS_USAGE);
    return 2;
  }

  try {
    let manifest: ModuleManifest;
    try {
      manifest = await deps.loadModule(tenant);
    } catch {
      throw new Failure(`FAILED: no module for tenant ${tenant}; nothing was sent`);
    }
    if (manifest.tenant !== tenant) throw new Failure(`FAILED: the module loaded for ${tenant} is not that tenant's; nothing was sent`);
    const type = manifest.types.find((t) => t.name === typeName);
    if (type === undefined) throw new Failure(`FAILED: tenant ${tenant} has no type ${typeName}; nothing was sent`);

    const target = await readTarget(parsed, deps.readTextFile);
    secrets.push(target.key);
    log(`target: ${target.origin.replace(/^https?:\/\//, '')}`);
    const ctx = { api: new Api(target, deps.fetch, secrets), tenant, type, log, error };
    return await (command === 'migrate-drafts' ? migrate(ctx) : backfill(ctx));
  } catch (e) {
    // Our own refusals are printed; anything else only by its kind, never its text.
    error(e instanceof Failure ? e.message : `FAILED: unexpected error (${e instanceof Error ? e.name : 'unknown'})`);
    return 1;
  }
}
