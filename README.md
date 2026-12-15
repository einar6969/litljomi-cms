# Litljómi CMS Hub

Litljómi's multi-tenant content management platform. One Next.js application over one Supabase project gives each client website its own isolated editing environment, in Icelandic. Client sites are deployed separately and read published content from release bundles in Storage, so they don't depend on the CMS application to serve pages.

It is an internal platform for Litljómi's client sites, not a product sold to others.

## Capabilities

- **Editing:** forms generated from content-type schemas, with autosave, handling of conflicting saves and session recovery. Also rich text, singletons, optional manual ordering, revision history with restore, and a trash with a 30-day restore.
- **Media:** a library for each tenant with alt text, captions, credits and usage. Originals stay private. A file becomes public only when a release uses it, as a copy without its metadata.
- **Publishing:** the worker validates each request strictly and commits it in one database transaction, so what is published is the draft version that was validated. A sweep runs every minute and picks up requests the immediate path missed, retrying them within set limits.
- **Delivery:** a tenant's published content is one immutable bundle, which a small pointer file switches to atomically. Sites are notified by signed webhook, and the CMS reports content as live only after it finds the content on the site.
- **Preview:** short-lived tokens for one draft at a time, issued after the editor's own access check.
- **Isolation:** Postgres enforces the boundary between tenants through row-level security, narrow grants and composite tenant keys.
- **Operations:** a read-only console for platform admins behind MFA, email alerts, an external heartbeat, and a command-line tool for provisioning, import and incident work.

## Architecture

```mermaid
flowchart LR
  Editors(["Editors"]) --> CMS
  CMS["CMS app<br/>Next.js on Vercel<br/>editor, console, worker, preview"]
  CMS -->|"editor sessions, under RLS"| DB[("Supabase<br/>Postgres and Auth")]
  CMS -->|"worker: commit"| DB
  CMS -->|"worker: releases and public media"| Storage[("Supabase Storage")]
  CMS -->|"signed webhook"| Sites["Client sites<br/>own repositories and Vercel projects"]
  Sites -->|"read releases and media"| Storage
```

- **Core and modules.** Core is generic. Each client is a module compiled into the app: a typed manifest of its content types, its editor navigation and the checks for its site. Client needs are met through module configuration, not code written for one client inside core.
- **Data.** The database holds tenants, entries, drafts, revisions, references, assets and publishing state. Field data is JSONB, and its structure is defined in TypeScript.
- **Trust boundaries.** Editors reach the database only through functions and views in the `api` schema, under row-level security. Only the privileged zone (`apps/cms/src/privileged/`) and the operator's CLI hold the Supabase secret key. Sites hold no Supabase credentials.
- **Publishing.** Request → strict validation → transactional commit → release build → bundle written and verified → pointer moved → sites notified → content confirmed on the site.
- **Availability.** A site keeps serving its last published content while the CMS or the database is down. Preview is the only feature that needs the CMS. Sites read releases from Supabase Storage, which they therefore depend on.

[docs/architecture.md](docs/architecture.md) is the full design. The guarantees it marks there are binding.

## Technology

| Layer | Technology |
|---|---|
| Application | Next.js 16, React 19, TypeScript, Tailwind CSS |
| Content model | TypeScript content types validated with Zod; rich text as ProseMirror JSON, edited with Tiptap 3 |
| Data and authentication | Supabase: Postgres with row-level security, Auth, Storage |
| Images | sharp, for thumbnails and verifying public copies |
| Hosting | Vercel for the CMS app and for each client site; Supabase in an EU region |
| Tooling | pnpm workspaces, Turborepo, ESLint, Vitest, pgTAP, Playwright, GitHub Actions |

## Repository

```
apps/
  cms/          The CMS app: editor, console, worker, preview
  demo-site/    The reference site integration, also a test fixture
packages/
  schema/       Content types, field kinds, validation, projection, type generation
  rich-text/    The rich-text format, link rules and React renderer
  sdk/          What a site uses: release reading, webhooks, markers, preview
modules/
  demo/         The fixture tenant, and the template for a new client
  <client>/     One module per client, each with a README
supabase/       Migrations, database tests, Auth email templates, local stack configuration
tests/          Integration tests across the stack
tools/          Operator CLI, local stack scripts, database test runner, repository checks, SDK packing
docs/           Architecture, decisions, operations, environment and status
```

Each client site has a repository of its own and vendors the SDK and the renderer, packed with `pnpm pack:sdk`.

## Development

**Prerequisites:** Node 22, pnpm 11, the Supabase CLI, and Docker (OrbStack) for the local Supabase stack.

```bash
pnpm install
pnpm db:start     # start the local Supabase stack and apply the migrations
pnpm seed:local   # create the local test tenants and users
```

To run the CMS against the local stack, use the wrapper script. It reads the stack's URL and keys from `supabase status` and refuses any stack that isn't local. Don't create an `apps/cms/.env*` file: the wrapper refuses to run while one exists.

```bash
export CMS_PUBLIC_URL=http://localhost:3100 CMS_INTERNAL_SECRET="$(openssl rand -hex 24)" CRON_SECRET="$(openssl rand -hex 24)"
sh tests/integration/scripts/cms-next.sh dev -p 3100 -H 127.0.0.1
```

The CMS is then at `http://localhost:3100`. The local users and their password are defined in `tests/integration/src/fixtures.ts`, and the emails Auth sends locally arrive in Mailpit. `pnpm db:slot` prints both of these addresses.

| Command | Does |
|---|---|
| `pnpm lint`, `pnpm typecheck` | ESLint, including the import boundaries; TypeScript |
| `pnpm test` | Unit tests and repository checks |
| `pnpm check:slugs`, `pnpm check:schema` | Fail on a client's slug in core code, or on a breaking content-type change without a version bump |
| `pnpm db:test` | The pgTAP database suite, then Supabase's security advisor |
| `pnpm test:integration` | Integration tests against the local stack |
| `pnpm db:start`, `db:stop`, `db:reset` | Manage the local stack (`CMS_STACK_SLOT` picks one of two) |

For testing, the browser suite and known traps, see [docs/working.md](docs/working.md). For rehearsing a whole tenant locally, see [docs/operations.md](docs/operations.md), section 9.

## Documentation

| Document | Covers |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Binding rules and safeguards; read before changing anything |
| [docs/architecture.md](docs/architecture.md) | How the platform works and what it guarantees |
| [docs/decisions.md](docs/decisions.md) | Decisions on record |
| [docs/status.md](docs/status.md) | Production, clients and open issues |
| [docs/working.md](docs/working.md) | Review, merging, testing and known traps |
| [docs/operations.md](docs/operations.md) | Deploying, provisioning, secret rotation and incidents |
| [docs/environment.md](docs/environment.md) | Supabase, Vercel, mail, secrets and environment variables |
| [docs/onboarding.md](docs/onboarding.md) | Bringing in a new client |
| [docs/design-system.md](docs/design-system.md) | The design system: how the editor should look, read and move |
| [tools/cli/README.md](tools/cli/README.md) | Operator commands and import |
| [docs/history.md](docs/history.md) | What happened, what was verified, and the editor changelog |
