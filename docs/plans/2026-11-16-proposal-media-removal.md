# B1: Safe, supported removal of media files

**Superseded on 2026-12-03** by H2, the platform trash (`2026-12-03-trash.md`, PR #113). Einar ruled that permanent deletion is wanted, in the editor, with a 30-day trash; the refusal below („Not proposed“, stage (b) CLI-only) was a remnant of earlier decisions. Kept as history.

**Proposal — not approved, not scheduled.** For every tenant; in no launch scope. Stage (a) is L7 of `docs/plans/media-library.md`; `mig/` is `supabase/migrations/`.

## What the code does today

- No role may DELETE an `assets` row (`mig/20261102000500_assets_storage.sql:19-42`). The `draft_refs` foreign key (`:47`) blocks a delete while any draft refers to the file, an archived entry's included. `revision_refs` is RESTRICT (`:50`) and revisions are append-only, so **a file that was ever published can never be deleted**.
- The library, the picker and the detail page list only rows where `archived_at is null` (`library-filter.ts:76`, `editor/server/library.ts:142`).
- Editors hold `UPDATE (archived_at)` (`assets_storage.sql:104`) but reach it only through `api.archive_asset` (`mig/20261102000800_api_editor.sql:220-249`): it refuses only a published use, ignores drafts, has no reverse, and no screen calls it.
- The audit log records `asset.archived`, but no restore and no delete (`mig/20261112200000_media_library.sql:388-391`).
- Storage deletes: the orphan sweep removes unnamed `media-private` objects older than a day (`media_library.sql:336-360`); retention finds a public copy's filename by joining `assets` (`mig/20261103200000_retention.sql:224`), so deleting a row whose copy is still public would strand it.

## Stage (a): take out, and put back

`archive_asset` is replaced with the same signature. It gains two refusals, `draft_reference` (a live entry's draft uses the file) and an inactive tenant. New: `restore_asset`, a bulk call (≤200 ids, result per id), `asset.restored`.

- **Allowed:** files used only by an archived entry's draft or by older releases.
- **Screens:** the picker hides it; the "taken out" filter and detail page show it.
- **Strings:** already drafted in L7.
- **No backups:** low risk; reversible.
- **Tests:** pgTAP truth table, the commit's lock race, browser.
- **Tier, size:** boundary, M.

## Stage (b): delete permanently

Platform admin only, by CLI: `api.admin_delete_asset(tenant_id, asset_id)`, service_role only, with a DELETE grant to it.

**Preconditions:**
- taken out at least N days ago;
- no revision reference ever;
- no reference from a live entry's draft;
- not public and not in any uncleaned release.

An unpublished file was never copied, so CDN and cached pages are untouched.

**References from archived drafts:** block them, or null each one at its path, audited. Archived entries can't be unarchived today.

**Order:**
1. One transaction: check, clean, audit `asset.deleted`, delete the row.
2. The existing orphan sweep deletes original and thumbnail, retrying each minute.

No new storage code; idempotent. Storage first would risk a row without its file.

**No backups:** a wrong delete is final; one file per call, a dry run, the CLI saves the original first.

- **Strings:** none. **Tests:** pgTAP per precondition; integration: delete, sweep, object gone. **Tier, size:** boundary, M.

**Motivating case:** a verification test file referenced only by two archived, never-published drafts: (a) hides it; (b), with cleaning, deletes it.

**Recommended order:** (a), then (b).

## What the owner must decide

1. Whether stage (b) exists at all.
2. Whether references from archived drafts block the delete or are cleaned.
3. N, the waiting period.
4. Whether deletion stays CLI-only.
