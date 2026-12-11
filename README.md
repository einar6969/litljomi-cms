# Litljómi CMS Hub

One Litljómi-owned CMS platform (Next.js app over one Supabase project) giving each client site an isolated editing environment. Architecture: `docs/architecture.md`. Decisions: `docs/decisions.md`.

## Commands

Requires Node 22 and pnpm 11.

- `pnpm install`
- `pnpm lint`, `pnpm typecheck`, `pnpm test`
- `pnpm check:slugs`: no tenant slug literal in core code
- `pnpm harness:test`: execution-state tests
- `pnpm pack:sdk <folder>`: packs the SDK and the renderer for a site in its own repository, with a manifest of versions, checksums and the source commit (`docs/runbooks/operations.md`, section 2, step 11)
