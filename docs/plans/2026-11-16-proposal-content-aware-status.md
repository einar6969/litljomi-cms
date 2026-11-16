# Content-aware change detection

**Proposal — not approved, not scheduled.** For every tenant; in no launch scope. Aim: no „Breytt eftir birtingu" when the draft equals the published content. `mig/` is `supabase/migrations/`.

## What the code does today

- An entry is "changed" when `drafts.version > entries.published_draft_version`. That rule is in `api.entry_list` (`mig/20261112230000_manual_order.sql:230-238`), `api.entry_detail` (`mig/20261105140100_view_data_removal.sql:14-22`) and the panel (`PublishPanel.tsx:236-238`). The dashboard counts it (`tenant-overview.ts:145`).
- Every draft UPDATE adds exactly 1 to `version`, even when `data` is unchanged (`mig/20261102000300_content.sql:75-114`). `save_draft`'s concurrency check uses it.
- Publishing copies the draft's `data` verbatim into `revisions.data` (`mig/20261104150000_publish_state.sql:299-300`). It is not a projection.
- `contentHash` (`content-hash.ts:66-79`) covers the delivered projection, `revisionId` included. It cannot compare drafts.
- Restoring the published revision (`restore-revision.ts:59`), or typing and deleting a character, leaves equal data at a higher version: "changed".

## Options

- **(a)** Add `md5(data::text)` as stored generated columns on drafts and on revisions.
  Cheap reads, but both tables are rewritten under an exclusive lock with no backups. A trigger-kept hash would need a backfill UPDATE, bumping every draft's version.
- **(b)** In the views, an entry is changed only when the versions differ and either `schema_version` or `data` differs from the published revision's.
  No column, no backfill; two documents read only where versions differ; no view gains `data` (decision 65).
- **(c)** Skip the bump when a save changes nothing. This breaks the "exactly 1" invariant and misses both cases above. Rejected.
- **(d)** Discard changes, by restoring the published revision.
  Resetting the marker would make `published_draft_version` disagree with the revision; with (b) none is needed.

**Edge cases for (a) and (b):**
- jsonb ignores key order.
- List `_key`s are random. Adding then removing an item leaves the data equal; removing an item and re-adding it differs, which is the safe direction.
- References compare by id.
- A file's focal point or caption is not draft data, so a change to it rightly doesn't count.
- A rich-text normalisation when an entry opens would keep a false "changed". The tests must open an entry without editing it.

Every failure errs towards "changed".

## Recommendation

**Option (b):** one migration that replaces both views, plus a panel that reads the server's status after each save. The dashboard follows from the view. Publish stays enabled; publishing an unchanged draft is harmless.

- **Strings:** none new. If (d) follows, DRAFT „Henda breytingum" and „Drögin verða eins og birta útgáfan."
- **Risk:** a misleading status; no data is written.
- **Tests:** pgTAP truth table (equal data at a higher version, edit, schema bump, archived, never published); timing at 1,000 entries under the 3 s limit; browser type-and-delete.
- **Tier, size:** boundary, S–M.

## What the owner must decide

1. Option (b) as recommended, or (a)'s stored hashes.
2. Whether Publish is disabled when nothing has changed.
3. Whether "discard changes" follows as app logic.
