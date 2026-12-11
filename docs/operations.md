# Operations

The Hub's procedures: a new tenant, secrets, suspension and revocation, the platform admin, deploying, rehearsing, and changing stored values. How the hosted environment is configured is in [environment.md](environment.md). "Section N" means this document; "§" means [architecture.md](architecture.md).

**Contents.**

1. Rules and limits
2. New tenant in under an hour
3. Webhook secret rotation
4. Other secrets
5. Suspend, reactivate, revoke
6. Platform admin
7. Whole-project restore
8. Advance `production`
9. Rehearsing a tenant locally
10. Changing stored values: a new schema version

## 1. Rules and limits

**What binds.** This section's rules, and in a procedure marked **HOSTED** who runs it, its order, its **Verify** steps and its stop conditions. If one doesn't fit the case, stop and ask Einar. How you prepare, and how you go about a local procedure, is yours to judge.

**HOSTED** marks a step that changes or reads something outside this repository. This document authorizes nothing: `CLAUDE.md` says what needs Einar's authorization and how far one reaches. A deploy to production always needs one.

**Who runs what.** Einar runs every HOSTED step that needs a key, in his own terminal, from `~/litljomi-cms`. He does every login and enters every key. A session writes out the exact command and reads back the output, which holds no secrets. A session never receives a secret.

**Commands a session hands to Einar** (learned on the first client's onboarding, 2026-11-13 to 2026-11-16):

- Each starts in the repository: `cd ~/litljomi-cms && pnpm --silent --filter ./tools/cli cli …`. A Run button in the desktop app starts in the folder of the session that wrote the command, where pnpm finds no packages. The filter is the package's path because `--filter @litljomi/cli` arrived in his shell with a full-width `＠` and matched nothing.
- A Run button's shell keeps no variables from one command to the next. A command that generates a secret and uses it is one line. A block that keeps a secret in a variable across commands (step 11c, step 11d, section 3) runs in his own terminal tab.
- A command that asks for a password (`import`) needs his own terminal tab. A tab left at a prompt is a second process waiting to run: he ends it with Ctrl+C.
- A session fills in every value that is not a secret, and checks an email address character by character before the command goes to him.

**Secrets.**

- A secret reaches a tool only through a pipe, from a variable generated or read in the same terminal. It is never an argument, never in a file, the clipboard, shell history or chat, and never printed.
- `.env.production.local` is never sourced.
- **SQL on production:** a query that only reads may be written as needed. SQL that changes anything (rows, roles, grants, Auth, Vault) needs Einar's authorization (`CLAUDE.md`), and is run only as written in these documents, or after he has seen the exact statement and the number of rows it touches. One statement at a time, reading each result before the next. Never select `vault.decrypted_secrets`, or a token, password-hash or secret column.

**`provision` is hosted, unless given `--local`.** With `--expect-ref` it accepts only `https://<project-ref>.supabase.co` and refuses loopback. With `--local` it accepts only a local stack's own address and never a hosted one (section 9). Exit codes: `0` done, `1` refused or failed, `2` wrong arguments. A run succeeded only if it printed its result line. Never trust the exit code alone.

**Plain limits.**

- Pushes to `production` need Einar's authorization (`CLAUDE.md`). That's a rule; nothing technical stops a session.
- The console is read-only. It shows requests, releases, deliveries, sites and audit events. Every change is made with `provision`, owner SQL or the editor.
- One operator runs this, so a mistake has no second reader. Check each result before the next step.
- Test content on production is moved to the trash, and deleted from there once its withdrawal has been cleaned up (§4.3).

**Placeholders.**

| Placeholder | What it is | Where it comes from |
|---|---|---|
| `<project-ref>` | The Supabase project's reference | Einar's Supabase dashboard |
| `<tenant>` | The tenant's slug, also its folder under `modules/` | Chosen once, in section 2. It can't be changed after provisioning (§4.1) |
| `<tenant-id>`, `<site-id>`, `<user-id>` | Ids. Not secret | `provision`'s output |
| `<address>` | A person's email address: the editor's or the admin's. For a test tenant, an address Einar controls | Einar |
| `<team>` | Einar's Vercel team, the scope for `vercel link` | Einar's Vercel dashboard |
| `<site-project>` | The site's Vercel project, linked in its own empty folder `~/vercel-link/<site-project>`, so a `vercel env` command can't reach the wrong project | Einar's Vercel team |
| `<site-host>` | The site's public hostname | That project's Settings, Domains |
| `<site>` | The absolute path of the checkout of a site that lives in its own repository | Einar's Mac |
| `<deployment-url>` | A deployment's URL | The `vercel ls` line just before it |

**The check after a publish.** Sections 2 to 5 use this one check. It needs a platform admin at `aal2` (section 6). In the console, open `/console/t/<tenant>`. In **Deliveries**, the new release's row for the site shows Notified `ok` and Live `ok`, with `1 attempt` and `–` under Last error. On production, for a site on SDK 0.3.0 or later, a publish reaches the site and this state in about 2.5–8 s (typically 3–5 s, measured 2026-12-04 to 2026-12-08, decisions 77 and 78); a site on an older SDK, or one rolled back to it, takes about a minute (it waits for the CDN copy). The editor shows "Birt á vef" with a check icon.

## 2. New tenant in under an hour

**Order (§9.2, decision 45.1):** module PR merged, advance `production` (migrations first, branch straight after), provision the tenant and invite the editor, publish once, then the optional site. The CMS has the module before anyone can sign in to the tenant. A site's build fails while its tenant has no release, on purpose.

**Content first, then the site.** A tenant that brings existing content is imported in place of step 9's one publish (step 9b), with no site connected, and the site is connected after the import's report is clean. That is the order the first client was onboarded in, rehearsed locally first (section 9). Entries published before the site exists are confirmed on it afterwards without anyone publishing again (step 11, the end).

**For a real client this section is the mechanics, not the plan.** The work around it (the content model, the site's integration, the rehearsal, copy, the handbook, inviting the client's editors) is in [onboarding.md](onboarding.md), which points back here step by step.

**The module has to be on `production` before provisioning.** Don't run step 7 until step 6 has a Ready CMS deployment of the merged commit.

**The times are estimates.** The whole section has been done in under half an hour, with no site. They count a tenant made as a copy of `demo`, and a site that already has its code. Designing a real client's content types is separate work (§9.2, step 1). So is the code of a site in its own repository (step 11).

| Step | What | Where | Time |
|---|---|---|---|
| 1 | Copy and rename the module | Local | 3 min |
| 2 | Register the module | Local | 3 min |
| 3 | `pnpm install` and the snapshot | Local | 1 min |
| 4 | Run the checks | Local | 1 min |
| 5 | Code PR under the merge rule | HOSTED (GitHub) | 15 min, mostly waiting for CI and review |
| 6 | Advance `production` | HOSTED | 6 min, mostly waiting for the deploy |
| 7 | Provision the tenant | HOSTED | 1 min |
| 8 | Invite the editor | HOSTED | 1 min |
| 9 | Publish once | HOSTED (the editor, in the CMS) | 5 min |
| 9b | Or: import existing content | HOSTED | About a minute per three entries, plus the files |
| 10 | Check the release | HOSTED (read only) | 2 min |
| | **Without a site** | | **38 min** |
| 11 | The site | HOSTED | 12 min, mostly waiting for the deploy |
| | **With a site** | | **50 min** |

The waits dominate: CI and review in step 5, and the deploys in steps 6 and 11. The commands take minutes.

**Stopping a local dry run.** Steps 1 to 4 are the local part. To undo them:

```sh
(
  T='<tenant>'
  case "$T" in
    ''|*[^a-z0-9-]*)
      echo 'FAILED: set T to the slug of the copy to remove; nothing was changed' >&2
      exit 1 ;;
  esac
  git fetch origin main || exit 1
  if git cat-file -e "origin/main:modules/$T" 2>/dev/null; then
    echo "FAILED: modules/$T is on main, so it is no trial copy; nothing was changed" >&2
    exit 1
  fi
  git switch --discard-changes main || exit 1
  git branch -D "module/$T"
  rm -rf -- "modules/$T"
  pnpm install
)
```

Paste the whole block at once, and set `T` in it even if step 1 set it: a new terminal has lost it. The parentheses make it one unit, so a failed guard stops everything after it. The guard stops on an empty value, on the placeholder, and on any module that is already on `main`, every client's among them.

### Step 1. Copy and rename the module

**Owner:** Einar or a session. Local.

**Choose the slug.** Lowercase letters, digits and single hyphens, starting with a letter. It must not be a word that appears as a literal in core code, such as `news`, or `pnpm check:slugs` fails in step 4. It can't be changed later.

`T` is the slug. `N` is the name shown in the CMS. Start from an up-to-date `main`.

```sh
cd ~/litljomi-cms
T='<tenant>'
N='<Tenant name>'
git switch -c "module/$T" main
mkdir "modules/$T"
rsync -a --exclude node_modules --exclude schema.snapshot.json modules/demo/ "modules/$T/"
mv "modules/$T/src/__tests__/demo.test.ts" "modules/$T/src/__tests__/$T.test.ts"
sed -i '' "s/module-demo/module-$T/" "modules/$T/package.json"
sed -i '' "s/tenant: 'demo'/tenant: '$T'/; s/branding: { name: 'Demo' }/branding: { name: '$N' }/" "modules/$T/src/index.ts"
sed -i '' "s/'demo'/'$T'/g" "modules/$T/src/__tests__/$T.test.ts"
```

The `rsync` leaves out `node_modules`, which holds links into `modules/demo`, and the old snapshot, which step 3 writes fresh.

**Verify:** `grep -n "tenant:\|branding" "modules/$T/src/index.ts"` shows the new slug and name.

A real tenant now gets its own types, overrides, site paths and fixtures (§9.2, step 1), and its test changes to match.

### Step 2. Register the module

**Owner:** Einar or a session. Local.

Edit these six files by hand, each with the real slug. `<V>` is the name the module has in code: the slug, or in camelCase if the slug has a hyphen (`acme-co` becomes `acmeCo`).

`tools/cli` needs the dependency as well as the CMS, because `pnpm check:schema` loads each module through it. Without it, step 3 fails with `Cannot find package`.

| File | Change |
|---|---|
| `apps/cms/package.json` | In `dependencies`, add `"@litljomi/module-<tenant>": "workspace:*",` |
| `tools/cli/package.json` | In `dependencies`, add `"@litljomi/module-<tenant>": "workspace:*",` |
| `apps/cms/src/modules/registry.ts` | Add `import <V> from '@litljomi/module-<tenant>';` and add `<V>` to the `modules` array |
| `apps/cms/next.config.ts` | Add `'@litljomi/module-<tenant>'` to `transpilePackages` |
| `apps/cms/src/modules/__tests__/registry.test.ts` | In the test that lists the registered modules, add `'<tenant>'` to the list after `toEqual(`, in alphabetical order, since the test sorts first |
| `vitest.workspace.ts` | Copy the `demo` project block and paste it straight after, before the `rich-text` block, with `name: '<tenant>'` and `include: ['modules/<tenant>/src/__tests__/**/*.test.ts']`. Without it, the module's tests never run |

`registry.ts` is the only file in the CMS app that may import a module, and lint enforces that.

### Step 3. Install and write the snapshot

**Owner:** Einar or a session. Local.

The install comes first: pnpm refuses to run any script until it has seen the new workspace package (`ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`).

```sh
pnpm install
pnpm check:schema --update
```

**Verify:** the second command prints `<tenant>: new snapshot` and `check:schema ok`, with the new slug in its list. `modules/<tenant>/schema.snapshot.json` exists and starts with the new tenant. `pnpm-lock.yaml` changed.

In a sandboxed session, `pnpm` and `vercel` may print `ERROR: failed to copy trust settings of system certificate-…`, many times over. It's harmless.

### Step 4. Run the checks

**Owner:** Einar or a session. Local.

```sh
pnpm lint && pnpm typecheck && pnpm check:slugs && pnpm check:schema && pnpm test
```

**Verify:** the command exits 0. `check:slugs` counts one tenant slug more than before.

### Step 5. Code PR under the merge rule

**HOSTED (GitHub).** One branch, one PR, as in [working.md](working.md): a separate review posts PASS on the exact head, the branch is up to date with `main`, CI is green on that commit, and only then is it merged.

```sh
git add "modules/$T" apps/cms/package.json apps/cms/next.config.ts apps/cms/src/modules tools/cli/package.json vitest.workspace.ts pnpm-lock.yaml
git commit -m "feat: module for tenant $T"
git push -u origin "module/$T"
gh pr create --fill
```

After the merge, Einar updates his checkout, because `provision` runs through pnpm:

```sh
git switch main
git pull --ff-only origin main
pnpm install
```

### Step 6. Advance `production`

**HOSTED.** Owner: as in section 8. Follow it with the merged commit of step 5. This deploys the CMS with the new module.

**Verify:** section 8's checks pass, and `vefstjorn` shows a Ready production deployment of a commit that holds the module. Only then go on.

### Step 7. Provision the tenant

**HOSTED.** Owner: Einar.

```sh
pnpm --silent --filter ./tools/cli cli provision tenant '<tenant>' --name '<Tenant name>' --expect-ref '<project-ref>'
```

**Verify:** it prints `tenant <tenant>: <tenant-id>`. Keep the id. A rerun with the same name prints the same line. Another name fails with `slug_taken` and changes nothing.

### Step 8. Invite the editor

**HOSTED.** Owner: Einar. For a test tenant, the editor is an address Einar controls.

Before the command runs, check the address character by character. The first client's first invitation went to a mistyped domain.

**The import's editor (step 9b)** is a second address Einar controls, with no authenticator set up. The agents' account fits (decision 83; [environment.md](environment.md), section 1); Einar types its password. The import signs in with a password only and refuses an account with a verified second factor, having written nothing. A platform admin's own account has one, so it won't do.

The invitation is the hosted project's `invite` template. If `supabase/templates/` changed since the hosted templates were last pasted, paste them first ([environment.md](environment.md), section 3).

```sh
pnpm --silent --filter ./tools/cli cli provision editor --email '<address>' --tenant-id '<tenant-id>' --expect-ref '<project-ref>'
```

**Verify:** it prints `invited <address>: user <user-id>` and `membership <tenant-id>: ok`. Keep the user id: section 5 needs it to revoke. A rerun prints `existing user <address>: user <user-id>` and finishes the memberships, whether or not the first run did. If a membership fails, the tool prints the exact command that finishes the job.

**If the address was wrong:** run `remove-editor` at once and check the audit event. The link still works for 24 hours, giving a session and a password on an account with no tenant. Deleting the Auth user (dashboard, Einar) voids it at once.

### Step 9. Publish once

**HOSTED.** Owner: the editor, signed in to the CMS. A publish changes content on the production project.

Sign in through the invitation mail and open `/t/<tenant>`. For a copy of `demo`: open "Events", create an entry with "Ný færsla", fill Title and Start date, wait for "Vistað", and press "Birta". Nobody sets a slug: it follows the title each time the draft is saved, until the first publish locks it. If the type has site pages, a publish that finds no slug is rejected with `slug_required`; that happens when the title holds nothing a slug can be made of. For a real tenant, fill whatever its type requires.

With no site, the editor ends at "Enginn vefur tengdur". That's the right result, and not an error.

### Step 9b. Import existing content

**HOSTED.** Owner: Einar, signed in as the import's editor (step 8), who has chosen a password through the invitation mail. Only for a tenant that brings content; it takes step 9's place. The command and its manifest are described in [tools/cli/README.md](../tools/cli/README.md). Rehearse it on a local stack first, with the same manifest (section 9, L5b), and run it on production only after a rehearsal that ended with `differences: 0`.

The dry run is offline and needs no password:

```sh
pnpm --silent --filter ./tools/cli cli import --tenant '<tenant>' --manifest '<manifest>' --media '<media-folder>' --dry-run
```

Then the first batch only, in Einar's own terminal tab. The password is typed at the prompt; it is never an argument:

```sh
pnpm --silent --filter ./tools/cli cli import --tenant '<tenant>' --manifest '<manifest>' --media '<media-folder>' --email '<address>' --expect-ref '<project-ref>' --first-batch-only
```

Read the result before going on: the batch's requests are committed and delivered, and the times it prints are production's first measurement of this tenant's files. Then the rest, the same command without `--first-batch-only`. A second run is the resume: it asks the server what exists and writes nothing twice.

**Verify:** the run ends with `differences: 0` and nothing unchecked, exit code 0. Each type ordered by hand printed its `order <type>: …` line, and `thumbnails: <n> made` counts the files. The public pointer (step 10) names the import's last release. With no site, every entry ends at "Enginn vefur tengdur", which is right at this point.

**What it took the first client** (2026-11-16): 62 entries and 227 files (107 MB) in about 25 minutes over the two commands; hosted storage took about 3 minutes for the files; the first batch's three releases went out at +63 s, +114 s and +185 s. **The second** (2026-11-23): 97 entries and 124 files; the first batch's releases at +23 s, +85 s and +136 s, the other 88 entries in about 30 minutes. The sweep takes three publish requests a minute, so the entries set the time.

**`--report`** must name a file in a folder that exists. A missing folder fails the run at its very end with only `FAILED: unexpected error (Error)`, after everything else has completed ([status.md](status.md)). Create the folder and run the same command again: that is the resume, it writes nothing twice, and it writes the report.

**The manifest is read at the module's current schema versions.** The import runs no transform. After a type's version changes (section 10), an export written before the change is carried through the transform, or written again, before it is imported anywhere, a local rehearsal included.

The ledger and the report are written beside the manifest. Keep them with the client's own records, outside this repository.

**Afterwards** the import's editor can be taken off the tenant with `remove-editor` (section 5). The account and what it wrote stay; a later import needs the membership again.

### Step 10. Check the release

**HOSTED (read only).** Owner: Einar. A session may run it: it only reads.

In the console, `/console/t/<tenant>` shows the request as `committed` and release 1 as delivered. The public pointer exists:

```sh
curl -s -w '\n%{http_code}\n' 'https://<project-ref>.supabase.co/storage/v1/object/public/delivery/<tenant>/current.json'
```

**Verify:** it prints a pointer naming the tenant and `releases/1.json`, then `200`.

### Step 11. The site

**HOSTED** from 11a on. Owner: Einar for every secret, `provision` and `vercel` command.

The site's code comes first (§9.2, step 3). `apps/demo-site` is the reference and has all of it. A site in its own repository gets it by the procedure below. Two things hold for every site:

- It runs on a server. A static export (`output: 'export'`) has nowhere to run the revalidation and preview routes, and no cache to expire.
- It answers without deployment protection, or the live check can't read it (§7.4).

#### The site's code, for a site in its own repository

**Owner:** Einar or a session. Local, in two checkouts: steps marked *Hub* run in `~/litljomi-cms`, the rest in `<site>`. They are numbered Site 1 to Site 9, so that "step 9" still means this section's. The site's branch is pushed under that repository's own rules.

A site gets the SDK and the renderer as vendored `npm pack` tarballs with a real version. There's no package registry, by Einar's ruling (§9.1). The steps come from the reference site and from one probe of a site outside this repository, on Next.js 16.2.4 with npm and a local server (`docs-1.0:docs/clients/dld/probes/site-without-export.md`). The probe ran nothing on Vercel. The two Hub commands were run on 2026-11-12, into a scratch folder.

**Site 1. Vendor the packages (Hub).** From an up-to-date `main`:

```sh
pnpm pack:sdk <site>/vendor
```

It writes two tarballs and `litljomi-packages.json`, which names each package's version, tarball and SHA-256, and the commit they were packed from. **The SDK must be 0.3.0 or later** (decision 77): earlier versions read the pointer through the CDN, and every publish to the site then waits for the CDN copy, measured at 1.5–53 s, typically about 52 s (spec §7.3, §7.4, §11 A6). They still work: the CMS detects such a site from its webhook answer (anything but `pointer: "origin"`) and waits for the CDN for it alone. So rolling a site back to an older SDK is safe, only slow. It refuses if `packages/sdk` or `packages/rich-text` has uncommitted changes, or if the folder is inside this repository. It leaves nothing behind here.

In the site's `package.json`, with the file names the command printed:

```json
"@litljomi/cms-sdk": "file:vendor/litljomi-cms-sdk-<version>.tgz",
"@litljomi/rich-text": "file:vendor/litljomi-rich-text-<version>.tgz",
```

Then run `npm install`, and commit `vendor/`, `package.json` and the lockfile together. The site needs Next.js 15 or 16 and React 19. The renderer's package declares more than a site uses (the CMS editor's libraries), so the install added 46 packages in the probe. None of them reached the browser.

**Site 2. `next.config`.** The packages ship TypeScript source, so Next.js must compile them, as in `apps/demo-site/next.config.ts`:

```ts
transpilePackages: ['@litljomi/cms-sdk', '@litljomi/rich-text'],
```

Without it the build stops at `Unknown module type`.

Allow the public media bucket and nothing else. The demo site's file checks the host. Add `pathname` and `search`, which it doesn't have:

```ts
images: {
  remotePatterns: [
    {
      protocol: 'https',
      hostname: mediaHost, // CMS_MEDIA_HOST
      pathname: '/storage/v1/object/public/media-public/**',
      search: '',
    },
  ],
},
```

With `images.unoptimized: true` nothing enforces the pattern. Images inside rich text are plain `<img>` tags and never go through the optimiser.

With optimisation on, two more things (the second client's review, 2026-11-23):

- **Fail the build without `CMS_MEDIA_HOST`.** A `next.config` that falls back to no pattern builds and then serves every CMS image broken. Throw when the variable is missing while the CMS variables are set.
- **Preview images are not public.** In draft mode a draft's media are signed private URLs, which the pattern rightly refuses, so the editor's preview shows broken images. Render `next/image` unoptimised in draft mode.

**Site 3. `tsconfig.json`.** In `compilerOptions`:

```json
"allowImportingTsExtensions": true
```

The SDK's files import each other by their `.ts` names, and the site's build type-checks them. Without the setting it stops at `An import path can only end with a '.ts' extension`. The setting needs `noEmit`, which a Next.js site has. `skipLibCheck` doesn't cover it.

**Site 4. Types (Hub).**

```sh
pnpm --silent --filter ./tools/cli cli gen-types --module <tenant> --out <site>/src/types/cms.ts
```

**`--out` is resolved from `tools/cli`,** not from where the command was typed, so give an absolute path. A relative one lands inside this repository. The file's place in the site is the site's choice. The site commits it and never edits it. Run the command again when the module's types change.

**Site 5. The client.** Copy `apps/demo-site/src/lib/cms.ts`. `publishedCms()` is for code with no request, such as `generateStaticParams`. `cms()` is for everything else, and reads the editor's draft in preview. Import the SDK in server code only: a client component takes the rendered marker as a child. Never fetch with `no-store`, and never read cookies outside draft mode. Either makes the pages dynamic (§7.3).

**Site 6. The two routes.** Copy `apps/demo-site/src/app/api/cms/revalidate/route.ts` and `apps/demo-site/src/app/api/cms/preview/route.ts`, to the same paths. 11c and 11d register `/api/cms/revalidate` and `/api/cms/preview`.

**Site 7. Markers.** `CmsEntryMarker` goes inside every component that renders an entry, given the same entry object, as in `apps/demo-site/src/app/events/event.tsx`. Never in a layout, and with no raw author-written markup around it (§7.3). `CmsReleaseMarker` goes in the root layout, as in `apps/demo-site/src/app/layout.tsx`.

**Site 8. A removed entry answers 404.** An entry's own route calls `notFound()` when the release doesn't hold the entry, as in `apps/demo-site/src/app/events/[slug]/page.tsx`. No redirect, and no page that says "not found" with status 200: an unpublish is confirmed only when the entry's own address answers 404 with no marker for it (§7.4). The reference route leaves `dynamicParams` at its default. What that costs, and what the other setting costs, is the first open question below.

**Site 8b. Cropped images keep the focal point.** An editor can set a focal point on any image. Wherever the site crops one (`object-fit: cover`, a fixed aspect ratio, a background), position it with the SDK's `focalPosition(asset)` as the `object-position`; it returns the centre for an image without one. A site that ignores it offers editors a control that does nothing, and the handbook can't describe it (the second client's site added it before its handbook, 2026-11-23).

**Site 9. Environment.**

| Variable | Value | Read | Set in |
|---|---|---|---|
| `CMS_DELIVERY_BASE_URL` | `https://<project-ref>.supabase.co/storage/v1/object/public/delivery` | At build, and when a page regenerates | 11b |
| `CMS_TENANT` | `<tenant>` | At build, and when a page regenerates | 11b |
| `CMS_MEDIA_HOST` | `<project-ref>.supabase.co` | At build, by `next.config` | 11b |
| `CMS_WEBHOOK_SECRETS` | A secret. Two, comma-separated, during a rotation (section 3) | By the revalidation route, on each request | 11c |
| `CMS_PREVIEW_SECRETS` | A secret | By the preview route | 11d |
| `CMS_PREVIEW_BASE_URL` | The CMS's origin | In draft mode | 11d |

The first three are public. A build without the first two fails with `CMS_DELIVERY_BASE_URL is not set`. **`CMS_DELIVERY_BASE_URL` keeps exactly the Supabase form above:** the SDK derives the uncached origin route from `…/storage/v1/object/public/`, and a URL of any other form (a proxy, a custom domain) makes it read the CDN copy, as before 0.3.0, while its webhook still answers `origin`: the CMS then does not wait for the CDN, so publishes show **live not confirmed** until a sweep retry passes (spec §7.3). After the first production publish, confirm the site answered `pointer: "origin"` (the worker's `live check` log line) and went live in seconds. A build also fails while the tenant has no release, on purpose.

**Verify,** locally, after the first publish (step 9) and with the three public variables set:

- `npm run build` passes. So does a fresh clone with no `node_modules`: `npm ci`, then `npm run build`.
- `shasum -a 256 vendor/*.tgz` prints the two values in `vendor/litljomi-packages.json`.
- Under `npm start`, a page that renders an entry holds `data-cms-entry`, and every page holds `<meta name="cms-release"`.
- An address under the entry route that no entry has answers 404.
- `curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/cms/revalidate` prints `401`, on the port the site starts on.

**Refreshing the vendored packages.** A site keeps its packages until it needs a change made in `packages/sdk` or `packages/rich-text`. Then:

1. In the Hub: `pnpm pack:sdk <site>/vendor`, from an up-to-date `main`.
2. In the site: read `git diff vendor/litljomi-packages.json`.
   - A new version: point `package.json` at the new file names, `git rm` the older tarballs the command named, and run `npm install`.
   - The same versions and the same SHA-256 values: nothing changed. Discard the diff.
   - The same version with another SHA-256: stop. Either the version rule below was skipped, or npm packs differently than it did. In the Hub, compare the two commits before going on: `git diff <old sourceCommit> <new sourceCommit> -- packages/sdk packages/rich-text`.
3. Generate the types again (Site 4) if the module changed. Then, in the site, run the checks under **Verify** and commit everything together.

**The version rule.** A package's version names one set of shipped files.

- A PR that changes a file `npm pack` ships raises that package's version in the same PR. The shipped files are the package's `package.json` and everything under its `src/` outside `__tests__`.
- While the first number is 0: raise the middle number when a site must change its own code, configuration or types to take the package, and the last number otherwise.
- The two packages have separate versions. A change to tests or docs alone raises neither.
- Run `pnpm install` after the edit. pnpm refuses to run scripts until it has seen the new version (`ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`). The lockfile doesn't change.

Nothing checks this rule. The reviewer of such a PR does.

**Open questions.** The probe found two things that are not settled. They are recorded so that an integration meets them knowingly. Neither is advice.

1. **A new entry's page, or the site's own 404 page.** With the default `dynamicParams`, as in the reference route, an entry published after the build gets its page on the first request after the webhook. On Next.js 16.2.4 the price is that every 404 on such a route, for an unknown address or a removed entry, is a document with an empty `<body>` until JavaScript runs, and it is marked cacheable. With `export const dynamicParams = false` those addresses get the site's prerendered 404 page, and a new entry has no page until a new build, while §7.4 confirms a publish only when the pages the module declares for the entry answer 200 with its marker. One switch decides both, and which way a site should set it is not settled. The empty-body 404 meets the live check's rule for a removed entry: the status is 404, and the SDK's scanner reads the page to its end and finds no marker. The worker's own live check wasn't run against it. Not checked: Next.js 16.4, Vercel, a browser.
2. **500 while the delivery host is unreachable after a webhook.** On a local `next start`, after a signed webhook, every page that reads the CMS answers 500 until the delivery host comes back. With the release marker in the root layout (Site 7), that is every page, the 404 included: the webhook expires the `cms` tag at once, so there's no older page to fall back on. On Vercel (plan A8, 2026-11-16) a page rendered before keeps its last good version, and only a page with no rendered copy answers 500. §7.3 records what holds; since SDK 0.2.3 a hanging host costs a request about 10 s, not the function limit. The hourly revalidation with the host down wasn't tried. Whether a site adds an error page of its own for this case is undecided.

**11a. Create the project.** A DNS change is Einar's. In Vercel:

- Root directory: the site's folder. Node.js 22.
- **Functions in `fra1`** (decision 77), and `X-Robots-Tag: noindex`, as in `apps/demo-site/vercel.json`. A site in its own repository commits a `vercel.json` at its root with at least:

  ```json
  { "regions": ["fra1"] }
  ```

  The file wins over the project's setting, and travels with the code, so a rollback or a new project keeps it. Frankfurt is the sites' standard (decision 77.5). The CMS's own functions moved to Dublin (`dub1`), beside the database's `eu-west-1` (Ireland), on 2026-12-11 (decision 85); the sites did not move, and a site's region changes only by Einar's decision. After the first production deployment, read the region back: the deployment's `regions` (`vercel api /v13/deployments/<url>`) holds `fra1`, and a page's `x-vercel-id` header starts `fra1::`.
- Deployment Protection: Vercel Authentication, Standard Protection, so the custom domain stays public and every `*.vercel.app` URL doesn't.
- For a site in this repository: Production Branch `production`, and this Ignored Build Step. A site in its own repository uses that repository's production branch, and builds previews or not as it chooses.

  ```sh
  if [ "$VERCEL_ENV" = "production" ]; then exit 1; else exit 0; fi
  ```

- Domain: add `<site-host>` to the project, then add a CNAME in the DNS zone with the target Vercel's Domains screen shows. Never guess the target.

Link the project:

```sh
mkdir -p ~/vercel-link/<site-project>
vercel link --cwd ~/vercel-link/<site-project> --project <site-project> --scope <team>
```

`vercel link` writes a `.env.local` with a token into that folder. Never read it. `vercel curl` against a protected deployment silently creates a "Protection Bypass for Automation" secret on the project: avoid it, and if a protected preview had to be read, revoke the secret afterwards (it happened three times on the first client's onboarding; all three were revoked).

**11b. Set the plain variables.**

```sh
printf '%s' '<tenant>' | vercel env add CMS_TENANT production --cwd ~/vercel-link/<site-project>
printf '%s' 'https://<project-ref>.supabase.co/storage/v1/object/public/delivery' | vercel env add CMS_DELIVERY_BASE_URL production --cwd ~/vercel-link/<site-project>
printf '%s' '<project-ref>.supabase.co' | vercel env add CMS_MEDIA_HOST production --cwd ~/vercel-link/<site-project>
```

A site in its own repository that also builds Preview deployments needs the same three in the Preview environment, or those builds fail on the missing variable. The first client's site has them for Production and Preview (2026-11-16). `vercel env add <NAME> preview <git-branch>` scopes one to a branch; `vercel env rm <NAME> preview <git-branch> --yes` removes it (the second client's, 2026-11-23). With them set, the site branch's preview deployment can be built against the production tenant as a trial before anything merges.

**When the project builds only its production branch from Git** (the second client's Ignored Build Step), Preview variables are never used. The trial is then a CLI deployment from a checkout of the site branch linked to the project, giving it the three public values directly: `vercel deploy --yes --build-env <NAME>=<value> --env <NAME>=<value>` for each. It makes a preview deployment, never a production one. Remove any branch-scoped Preview variables once the branch has merged ([onboarding.md](onboarding.md), step 16).

`vercel env add` stores a value as Secret by default. That is fine for these three too.

**11c. Create the site and its webhook secret.** One terminal, from the repository root.

```sh
WEBHOOK_SECRET="$(openssl rand -base64 32)"
printf '%s' "$WEBHOOK_SECRET" | pnpm --silent --filter ./tools/cli cli provision site --tenant-id '<tenant-id>' --base-url 'https://<site-host>' --revalidate-path '/api/cms/revalidate' --expect-ref '<project-ref>'
```

Read the output before doing anything else. **Never chain this command to `vercel env add`:** a rerun exits 0 too, and it keeps the stored secret, so a chained command would put a value on the site that the worker doesn't sign with.

If it printed `site: <site-id>`, the secret is new. Keep the id and give the site the same value:

```sh
printf '%s' "$WEBHOOK_SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --cwd ~/vercel-link/<site-project>
unset WEBHOOK_SECRET
```

If it printed `site <site-id>: already exists at https://<site-host>; ...`, the generated value was thrown away, so run `unset WEBHOOK_SECRET`. Vault keeps the stored secret. If the site's `CMS_WEBHOOK_SECRETS` is missing or wrong, never generate a new value: read the stored one with section 3's script and pipe it. That script is in section 3. The pipe needs `--force`, because without it `vercel env add` refuses a variable that exists.

First check that the host belongs to the project. The output must name `<site-project>`. If it doesn't, stop. Confirm the output at execution time.

```sh
vercel inspect 'https://<site-host>' --cwd ~/vercel-link/<site-project>
```

Then:

```sh
WEBHOOK_SECRET="$(EXPECT_REF='<project-ref>' TENANT_ID='<tenant-id>' SITE_ID='<site-id>' EXPECT_SITE_HOST='<site-host>' bash ~/site-webhook-secret.sh)"
[ -n "$WEBHOOK_SECRET" ] && printf '%s' "$WEBHOOK_SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --force --cwd ~/vercel-link/<site-project>
unset WEBHOOK_SECRET
```

If it printed anything else, run `unset WEBHOOK_SECRET` and start 11c again.

**11d. Set up preview.** Set the URL, then one secret in both places. The deployment in 11e picks up the variables.

```sh
pnpm --silent --filter ./tools/cli cli provision preview-url --site-id '<site-id>' --preview-url 'https://<site-host>/api/cms/preview' --expect-ref '<project-ref>'
printf '%s' 'https://vefstjorn.is' | vercel env add CMS_PREVIEW_BASE_URL production --cwd ~/vercel-link/<site-project>
PREVIEW_SECRET="$(openssl rand -base64 32)"
printf '%s' "$PREVIEW_SECRET" | pnpm --silent --filter ./tools/cli cli provision preview-secret --site-id '<site-id>' --expect-ref '<project-ref>'
printf '%s' "$PREVIEW_SECRET" | vercel env add CMS_PREVIEW_SECRETS production --sensitive --cwd ~/vercel-link/<site-project>
unset PREVIEW_SECRET
```

**11e. Deploy,** after the first publish of step 9. The build reads the tenant's release.

**Verify:** `vercel env ls production --cwd ~/vercel-link/<site-project>` lists `CMS_TENANT`, `CMS_DELIVERY_BASE_URL`, `CMS_MEDIA_HOST`, `CMS_WEBHOOK_SECRETS`, `CMS_PREVIEW_BASE_URL` and `CMS_PREVIEW_SECRETS`. The deployment is Ready. `curl -s -o /dev/null -w '%{http_code}\n' 'https://<site-host>/'` prints `200`. Then run the smoke test of §9.2, step 5: publish and reach "Birt á vef" (section 1, "The check after a publish"), edit and reach it again, preview a draft, and unpublish to "Tekið af vef".

**Entries published before the site existed are checked automatically.** Nothing to do, and nothing to publish again. Once the site has accepted a release (the smoke test's publish, or the sweep's delivery of the latest release to a new site within about 5 minutes), each entry published before the site was connected is checked there by the sweep, against the release the site serves, with the same proof as a publish: its own marker and content hash on its pages, and its media. The same happens when a second site is added to a live tenant. No request, revision or release is written, and no publication date changes.

- **What the editor sees:** "Bíður athugunar á vefnum" (pending, not counted in "n breytingar bíða birtingar") until the entry's check passes, then "Birt á vef" ("Birt, ekki staðfest á vef" for a type no page is checked for). If ten checks over about 8.5 hours, or 24 hours, never confirm it: "Birt, ekki athugað á vef", a final warning, also not counted as waiting.
- **Pace:** at most 10 entries a sweep, one sweep a minute, so 60 entries take about 6 minutes when the site answers. A miss is checked again 1, 2, 4 … minutes later. On the first client's tenant 60 entries were confirmed in about five minutes, each on its first attempt, and nothing was republished (2026-11-16).
- **Counting what is confirmed:** `cms.site_entry_checks` holds a row only for an entry whose release was delivered before the site was connected. An entry published since is confirmed by its own release's row in `cms.site_deliveries`. Count both before calling an entry unconfirmed. An entry published again before the sweep reached its row keeps that row `pending` for good, since it is no longer a candidate; its own release confirms it (the second client had one, [status.md](status.md)).
- **What the operator sees:** one alert per site, `delivery.entry_checks_unconfirmed` (tenant, site, the first entry), when the first entry's checks run out. Then check the site's pages for the entry's marker, as for "Ekki staðfest á vef". Read-only, per tenant: `select status, count(*), max(attempts), max(updated_at) from cms.site_entry_checks where tenant_id = '<tenant-id>' group by 1;` (`pending`, `confirmed`, `nothing_checked`, `unconfirmed`).
- **What it does not cover:** an entry whose own delivery to a site that already had deliveries went missing keeps "Ekki staðfest á vef", as before (publishing it again settles it). So does a withdrawal: an entry unpublished before the site was connected shows "Ekki staðfest á vef" for its unpublish, since only published entries are checked.

## 3. Webhook secret rotation

**HOSTED, every step.** Owner: Einar.

**How it works.** The worker signs each webhook with the secret in Vault. The site accepts every secret in `CMS_WEBHOOK_SECRETS`, comma-separated (§8.2). So the site must accept both before Vault changes. The order below is exact. Do one site at a time, and check after each step.

**If a delivery fails in the middle,** leave it. The worker reads Vault on each attempt and retries on its own, on the delivery's schedule (1, 2, 4, 8 and 16 minutes, then longer, for up to 24 hours). It succeeds once the site accepts the secret in Vault. Fix what's wrong, don't publish over it, and wait for the row to turn `ok`.

**The site's old secret isn't known to anyone.** It was generated and piped (section 1), and Vercel doesn't show a sensitive value. Step 1 reads it from Vault into a variable, through the secret key, with no output.

**Spec §8.2 allows this read (decision 63).**

**Before you start.** Copy this script to `~/site-webhook-secret.sh`, once. It reads `.env.production.local` as text, never executing it, under the rules of environment.md section 10. It prints `target:` to standard error, refuses to write the secret to a terminal, and stops unless the site's stored address is the host you give it. Einar only.

```bash
#!/usr/bin/env bash
# A site's current webhook secret, on standard output, for a variable only. Run by Einar only.
# Never with `bash -x` or `set -x`. Reads api.worker_sites, the service_role-only function the worker uses.
set -euo pipefail
ENV_FILE=~/litljomi-cms/.env.production.local
REF_RE='^[a-z0-9]{20}$'; URL_RE='^https://[a-z0-9]{20}\.supabase\.co$'; KEY_RE='^[A-Za-z0-9._-]+$'
ID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
HOST_RE='^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'

# env_value NAME ERE: the rules of docs/environment.md section 10 (reads ENV_FILE
# without executing it; never prints a refused value).
env_value() {
  local assigned="^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" allowed="$2" line value='' n=0 plain=0
  [ -f "$ENV_FILE" ] || { echo "FAILED: $ENV_FILE not found; nothing was sent" >&2; return 1; }
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ $line =~ $assigned ]]; then
      n=$((n + 1))
      case "$line" in "$1="*) plain=1; value="${line#*=}" ;; *) plain=0 ;; esac
    fi
  done < "$ENV_FILE"
  if [ "$n" -ne 1 ] || [ "$plain" -ne 1 ]; then
    echo "FAILED: $1 must be on exactly one plain $1=value line in .env.production.local (found $n); nothing was sent" >&2
    return 1
  fi
  if ! [[ $value =~ $allowed ]]; then
    echo "FAILED: $1 in .env.production.local has an unexpected form (value not shown); nothing was sent" >&2; return 1
  fi
  printf '%s' "$value"
}

if [ -t 1 ]; then echo 'FAILED: capture this in a variable; it does not print to a terminal' >&2; exit 1; fi
REF="${EXPECT_REF:-}"; TENANT="${TENANT_ID:-}"; SITE="${SITE_ID:-}"; HOST="${EXPECT_SITE_HOST:-}"
if ! [[ $REF =~ $REF_RE && $TENANT =~ $ID_RE && $SITE =~ $ID_RE && $HOST =~ $HOST_RE ]]; then
  echo 'FAILED: set EXPECT_REF, TENANT_ID, SITE_ID and EXPECT_SITE_HOST; nothing was sent' >&2; exit 1
fi
URL="$(env_value NEXT_PUBLIC_SUPABASE_URL "$URL_RE")"
SK="$(env_value SUPABASE_SECRET_KEY "$KEY_RE")"
if [ "$URL" != "https://$REF.supabase.co" ]; then
  echo "FAILED: .env.production.local points at ${URL#https://}, not $REF.supabase.co; nothing was sent" >&2; exit 1
fi
printf 'target: %s, site %s\n' "${URL#https://}" "$HOST" >&2
# curl reads headers, URL and body as a config on stdin (--config -), so the key is on no command line.
{
  printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SK" "$SK"
  printf 'header = "Content-Type: application/json"\nheader = "Content-Profile: api"\n'
  printf 'request = "POST"\nurl = "%s/rest/v1/rpc/worker_sites?select=id,base_url,webhook_secrets"\n' "$URL"
  printf 'data = "{\\"p_tenant_id\\":\\"%s\\"}"\n' "$TENANT"
  printf 'silent\nshow-error\nfail\nmax-time = 20\n'
} | curl -q --config - | jq -ej --arg site "$SITE" --arg base "https://$HOST" '
  [.[] | select(.id == $site)]
  | if length != 1 then error("no active site with this id in this tenant")
    elif .[0].base_url != $base then error("this site is not at the host given; no secret was printed")
    elif (.[0].webhook_secrets | length) != 1 then error("expected exactly one secret for this site")
    else .[0].webhook_secrets[0] end'
```

**Step 0. Baseline.** Publish on the site's tenant and run the check (section 1). A failure here has nothing to do with the rotation, so stop.

**Step 1. Read the old secret and generate the new one.** One terminal, from the repository root, kept open to the end. Every later step uses these variables.

First bind the host to the Vercel project. `<site-host>` comes from that project's Settings, Domains.

```sh
SITE_PROJECT='<site-project>'
SITE_HOST='<site-host>'
SITE_ID='<site-id>'
REF='<project-ref>'
vercel inspect "https://$SITE_HOST" --cwd ~/vercel-link/"$SITE_PROJECT"
```

The output must name `<site-project>` and list `<site-host>` under Aliases. If it doesn't, stop: the host and the project don't belong together.

Then read the old secret. The script stops unless `<site-id>` is the site stored at `https://<site-host>`, so all three name one site. Write down the time `date` prints: that's `<start-time>`.

```sh
date -u
OLD_SECRET="$(EXPECT_REF="$REF" TENANT_ID='<tenant-id>' SITE_ID="$SITE_ID" EXPECT_SITE_HOST="$SITE_HOST" bash ~/site-webhook-secret.sh)"
NEW_SECRET="$(openssl rand -base64 32)"
[ -n "$OLD_SECRET" ] && [ -n "$NEW_SECRET" ] && echo 'both set' || echo 'FAILED: stop'
```

**Verify:** it prints `target: <project-ref>.supabase.co, site <site-host>`, then `both set`.

**Step 2. The site accepts both, then redeploy.**

```sh
printf '%s,%s' "$OLD_SECRET" "$NEW_SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --force --cwd ~/vercel-link/"$SITE_PROJECT"
vercel ls --environment production --limit 1 --cwd ~/vercel-link/"$SITE_PROJECT"
vercel redeploy '<deployment-url>' --cwd ~/vercel-link/"$SITE_PROJECT"
```

`<deployment-url>` is the URL the `vercel ls` line prints. A variable reaches a site only through a new deployment. `vercel redeploy` passes the Ignored Build Step. The dashboard's Redeploy button does the same.

**Verify:** `vercel ls --environment production --limit 1 --cwd ~/vercel-link/"$SITE_PROJECT"` shows a new Ready deployment. Publish and run the check. The webhook is still signed with the old secret, so this proves the site still accepts it.

**Step 3. Rotate Vault.**

```sh
printf '%s' "$NEW_SECRET" | pnpm --silent --filter ./tools/cli cli provision webhook-secret --site-id "$SITE_ID" --expect-ref "$REF"
```

**Verify:** it prints `site <site-id>: webhook secret set`. Publish and run the check. This proves the site accepts the new secret.

**Step 4. The site accepts only the new one, then redeploy.**

```sh
printf '%s' "$NEW_SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --force --cwd ~/vercel-link/"$SITE_PROJECT"
vercel ls --environment production --limit 1 --cwd ~/vercel-link/"$SITE_PROJECT"
vercel redeploy '<deployment-url>' --cwd ~/vercel-link/"$SITE_PROJECT"
```

**Verify:** a new Ready deployment, as in step 2. Publish and run the check.

**Step 5. Finish.**

```sh
unset OLD_SECRET NEW_SECRET SITE_PROJECT SITE_HOST SITE_ID REF
```

**Pass, all of these:**

- In `/console/t/<tenant>`, every delivery since step 0 shows Notified `ok`, Live `ok`, with no Last error, and no alert arrived.
- This owner SQL shows `updated_at` later than `<start-time>`. Clean deliveries alone don't prove a rotation: they look the same if Vault never changed.

  ```sql
  select s.updated_at from vault.secrets s join cms.sites c on c.webhook_secret_ref = s.id where c.id = '<site-id>';
  ```

**Rollback.** Only before step 4, while the site accepts both secrets and `OLD_SECRET` is still set.

First strike out `<start-time>` where you wrote it, and write "rolled back" beside it. A rollback moves `updated_at` too, so with a lost terminal a live `<start-time>` would make Vault look rotated when it isn't.

Then run step 3 again with the old value:

```sh
printf '%s' "$OLD_SECRET" | pnpm --silent --filter ./tools/cli cli provision webhook-secret --site-id "$SITE_ID" --expect-ref "$REF"
```

It prints `site <site-id>: webhook secret set`. Publish and run the check. Then take the new secret off the site, with step 2's redeploy lines:

```sh
printf '%s' "$OLD_SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --force --cwd ~/vercel-link/"$SITE_PROJECT"
```

Publish, run the check, and run step 5's `unset`. The rotation didn't happen: record that, and start again from step 1 with a new `<start-time>`.

Once step 4's deployment is Ready, the site refuses the old secret, so don't roll Vault back. Fix forward.

**If the terminal closes partway,** don't go by memory. Look at your written `<start-time>`, then run the owner SQL from "Pass", because `updated_at` says whether Vault changed.

- **`<start-time>` is lost or struck out:** go to step 1, without running the SQL. Step 1 is safe from any state: it takes whatever Vault holds now as the old secret, and step 2 puts that and a fresh new secret on the site, so nothing depends on where the last attempt stopped.
- **`updated_at` isn't later than `<start-time>`:** Vault never changed, and still holds the old secret. Go back to step 1. Step 2's `--force` replaces what's on the site.
- **`updated_at` is later than `<start-time>`:** Vault holds the new secret. Run the variable lines of step 1, read it as below, and continue at step 4. `OLD_SECRET` is gone, so there's no rollback.

  ```sh
  NEW_SECRET="$(EXPECT_REF="$REF" TENANT_ID='<tenant-id>' SITE_ID="$SITE_ID" EXPECT_SITE_HOST="$SITE_HOST" bash ~/site-webhook-secret.sh)"
  [ -n "$NEW_SECRET" ] && echo 'set' || echo 'FAILED: stop'
  ```

## 4. Other secrets

### Preview secret

**HOSTED.** Owner: Einar. Only preview is affected, never publishing or a site's public pages (§7.5).

Vercel first. `provision` goes straight after the deployment is Ready, because the site then refuses the old secret until Vault changes. Preview may fail for those few seconds. A preview token lasts 10 minutes, so an editor with an older preview open presses "Forskoða" again.

```sh
PREVIEW_SECRET="$(openssl rand -base64 32)"
printf '%s' "$PREVIEW_SECRET" | vercel env add CMS_PREVIEW_SECRETS production --sensitive --force --cwd ~/vercel-link/<site-project>
vercel ls --environment production --limit 1 --cwd ~/vercel-link/<site-project>
vercel redeploy '<deployment-url>' --cwd ~/vercel-link/<site-project>
```

When that deployment is Ready, in the same terminal:

```sh
printf '%s' "$PREVIEW_SECRET" | pnpm --silent --filter ./tools/cli cli provision preview-secret --site-id '<site-id>' --expect-ref '<project-ref>'
unset PREVIEW_SECRET
```

**Verify:** it prints `site <site-id>: preview secret set`. "Forskoða" on a draft opens the site's preview. Only the demo site reads `CMS_PREVIEW_SECRETS` today. A first setup is in section 2, step 11d.

### Internal and cron secrets

**HOSTED.** Owner: Einar. Both live on the CMS only, and nobody needs to know their values (environment.md, section 8). Do them one at a time.

```sh
openssl rand -base64 32 | vercel env add CRON_SECRET production --sensitive --force --cwd ~/vercel-link/vefstjorn
openssl rand -base64 32 | vercel env add CMS_INTERNAL_SECRET production --sensitive --force --cwd ~/vercel-link/vefstjorn
vercel ls --environment production --limit 1 --cwd ~/vercel-link/vefstjorn
vercel redeploy '<deployment-url>' --cwd ~/vercel-link/vefstjorn
```

While the deployment changes, a sweep or a worker trigger may get `401`. That's harmless: the sweep is idempotent and runs again the next minute.

**Verify:** a new Ready deployment. The project's logs show `/api/cron/sweep` answering `200` each minute. A publish reaches the check in section 1. These use deliberately wrong values, and all four print `401`:

```sh
H='https://vefstjorn.is'
curl -s -o /dev/null -w 'cron, no header: %{http_code}\n' "$H/api/cron/sweep"
curl -s -o /dev/null -w 'cron, wrong bearer: %{http_code}\n' -H 'Authorization: Bearer not-the-cron-secret' "$H/api/cron/sweep"
curl -s -o /dev/null -w 'worker, no header: %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"requestId":"00000000-0000-0000-0000-000000000000"}' "$H/api/internal/worker"
curl -s -o /dev/null -w 'worker, wrong header: %{http_code}\n' -X POST -H 'Content-Type: application/json' -H 'x-cms-internal-secret: not-the-internal-secret' -d '{"requestId":"00000000-0000-0000-0000-000000000000"}' "$H/api/internal/worker"
```

### The Supabase secret key

**HOSTED.** Owner: Einar creates the key and enters it; a session does the rest. Last rotated on 2026-11-12. The CMS's key is the secret key named `cms_prod_2026_11`. It lives only in `SUPABASE_SECRET_KEY` on the Vercel project `vefstjorn` (production) and in Einar's `.env.production.local` for `tools/cli`. The legacy JWT keys (`anon`, `service_role`) are disabled in the `apikey` header; nothing in the Hub uses them.

1. **Einar** creates a new secret key in the Supabase dashboard (Project Settings, API Keys, Secret keys), named `cms_prod_<yyyy>_<mm>`, and sets it as `SUPABASE_SECRET_KEY` on `vefstjorn` (production) and in `.env.production.local`. Nobody else sees it.
2. Redeploy the CMS (as above).
3. **Verify the new key is in use:** the project's API logs (Logs, or the connector's `query_logs` over `edge_logs`) show the sweep's requests every minute with the new key's prefix (`request.sb.apikey.apikey.prefix`), answering `200`, and none with the old prefix after the deployment. Publish a change on `demo`; it reaches Live.
4. **Delete the old key** in the dashboard. Both keys may be named alike (a publishable key and a secret key were both called `default`), so pick it by its prefix, in the Secret keys list. Publish once more; it reaches Live.

## 5. Suspend, reactivate, revoke

### Suspend a tenant

**HOSTED.** Owner: Einar.

Suspending stops publishing, and nothing else (§8.4). A pending request is rejected with `tenant_inactive`. **The site keeps serving its last release,** so suspending alone removes nothing.

**A compromised editor: revoke first** (below), before anything else. Then withdraw and suspend if you need to.

**To remove content too, withdraw first, wait for cleanup, then suspend.** The order matters: the sweep skips a suspended tenant, so a withdrawal's housekeeping release would wait until reactivation.

**Who presses "Taka af vef".** It needs a membership of the tenant, and a platform admin has no content access (§4.5). If Einar has no membership there, add one for this job, using `provision editor`. It's audited as `system.membership.added`. Step 5 takes it off.

```sh
pnpm --silent --filter ./tools/cli cli provision editor --email '<address>' --tenant-id '<tenant-id>' --expect-ref '<project-ref>'
```

1. In the CMS, press "Taka af vef" on each entry. Each one reaches "Tekið af vef".
2. Find the last release that still holds the content. **Several withdrawals may have gone into several releases, so use the last one.** In the console's **Requests**, find the last `unpublish`. In **Releases**, the first release created after it is the last withdrawing release. The release just before that is `<N>`. If anything else is withdrawn later, this step starts again.
3. Wait for cleanup: about an hour, or about two hours if a site's live check keeps failing (§5.6, §7.2). In **Releases**, a housekeeping release follows the withdrawing one. An hour after it's delivered, release `<N>` is deleted. Only the current and previous releases stay public, so everything older has gone by then too.
4. Check that release `<N>` has gone. A removed public file answers `400` (decision 52):

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' 'https://<project-ref>.supabase.co/storage/v1/object/public/delivery/<tenant>/releases/<N>.json'
   ```

5. If you added a membership for this, take it off and confirm it, as in "Revoke an editor".
6. Suspend:

   ```sh
   pnpm --silent --filter ./tools/cli cli provision tenant-status --tenant-id '<tenant-id>' --status suspended --expect-ref '<project-ref>'
   ```

**Verify:** it prints `tenant <tenant-id>: status suspended`. In the console the tenant shows as suspended, and **Audit events** has `system.tenant.status_changed`. Setting the status it already has changes nothing and adds no audit row.

### Reactivate a tenant

**HOSTED.** Owner: Einar.

```sh
pnpm --silent --filter ./tools/cli cli provision tenant-status --tenant-id '<tenant-id>' --status active --expect-ref '<project-ref>'
```

**Verify:** it prints `tenant <tenant-id>: status active`. Publishing resumes with the next request, and the sweep picks up any housekeeping that was waiting. A request rejected during the suspension stays rejected, so the editor presses "Birta" again. Publish and run the check.

### Revoke an editor

**HOSTED.** Owner: Einar.

The user id is in the output of `provision editor`. If it's lost, run this owner SQL in the SQL editor:

```sql
select id from auth.users where email = '<address>';
```

Don't use a rerun of `provision editor` to find the id: it adds the membership back.

```sh
pnpm --silent --filter ./tools/cli cli provision remove-editor --user-id '<user-id>' --tenant-id '<tenant-id>' --expect-ref '<project-ref>'
```

It prints `membership <tenant-id>: removed or already absent`, and that line doesn't tell you which. **A mistyped user id exits 0 and removes nothing.**

**Verify in the console, every time.** `/console/t/<tenant>`, **Audit events**, shows a new `system.membership.removed` with target `membership <user-id>`. No row means nothing was removed: check the id and run it again.

Revoking holds from the editor's next request, because RLS reads memberships each time (§8.4). An open tab's next save is refused, and the editor's unsaved text stays in the tab. The Auth account stays, and so does the invitation link if it is unread (see the note under Step 8). For a person in several tenants, repeat `--tenant-id` once per tenant, and check each tenant's audit events.

## 6. Platform admin

### Add a platform admin

**HOSTED: owner SQL.** Owner: Einar, in the SQL editor, each statement on its own.

There's no CLI for this, on purpose. An admin sees every tenant's operations in the console and no content (§4.5).

1. Find the user, and count their factors. It must return one row, with `factors` at `0`.

   ```sql
   select u.id, (select count(*) from auth.mfa_factors f where f.user_id = u.id) as factors from auth.users u where u.email = '<address>';
   ```

   No row: invite the person first (Supabase dashboard, Authentication, Users; confirm at execution time). `factors` above `0`: stop. A factor on an account that was never an admin's is unexplained, so find out whose it is before going on.

2. Add the row, resolving the id from the address, so a mistyped id can't be pasted:

   ```sql
   insert into cms.platform_admins (user_id) select u.id from auth.users u where u.email = '<address>';
   ```

3. **Straight after, enrol TOTP.** Until a factor exists, anyone with that account's session can enrol one, so don't leave this for later. Sign in at `/login` with the account's email and password (decision 72). A new admin, invited in step 1, has no password yet: open the invitation mail's link, press **Halda áfram**, and choose a password on the page that follows, which signs you in. Then open `/console`, which goes to `/console/mfa`. Scan the QR code, enter the code, and reach `/console`. The factor's secret is shown this once.

**Verify:** `/console` lists the tenants. Then, each statement on its own:

```sql
select p.user_id, u.email from cms.platform_admins p join auth.users u on u.id = p.user_id order by u.email;
```

```sql
select count(*) from auth.mfa_factors f join auth.users u on u.id = f.user_id where u.email = '<address>' and f.status = 'verified';
```

The first lists the address. The second returns `1`.

### Recover a lost factor

**HOSTED: owner SQL.** Owner: Einar, and nobody else, in the SQL editor. Use the SQL, not the dashboard: these statements were tried on the local stack, and the dashboard's user page wasn't. There are no recovery codes.

Both deletes are needed, sessions first, each on its own. On the local stack, deleting only the factor left the old session at `aal2`, and it could still refresh. If the device was stolen, that's the session you want gone, and it mustn't be able to enrol a new factor.

Each statement finds the id from the address, and only among platform admins, so a mistyped address deletes nothing. To see the admins, with their ids:

```sql
select p.user_id, u.email from cms.platform_admins p join auth.users u on u.id = p.user_id order by u.email;
```

Sessions first:

```sql
delete from auth.sessions where user_id = (select u.id from auth.users u join cms.platform_admins p on p.user_id = u.id where u.email = '<address>');
```

Then factors:

```sql
delete from auth.mfa_factors where user_id = (select u.id from auth.users u join cms.platform_admins p on p.user_id = u.id where u.email = '<address>');
```

**Before the next sign-in,** this must return one row with both counts at `0`. No row means the address is wrong, and nothing was deleted.

```sql
select (select count(*) from auth.sessions s where s.user_id = p.user_id) as sessions, (select count(*) from auth.mfa_factors f where f.user_id = p.user_id) as factors from cms.platform_admins p join auth.users u on u.id = p.user_id where u.email = '<address>';
```

**Verify:** sign in again at `/login` with your email and password. The console asks you to enrol, so enrol straight away, as above. If you've forgotten the password too, delete the factor first, then use **Gleymt lykilorð?**: a reset link asks for the factor's code before the new password, and without a factor it asks for none. An access token issued before the delete keeps working until it expires, at most an hour later (the project's JWT expiry is 3600 seconds).

The SQL editor needs Einar's Supabase login, not the console's factor, so losing the factor doesn't lock him out of this.

### Check Auth's MFA rate limit

**HOSTED (read only).** Owner: Einar.

TOTP guesses have no account lockout. Only Auth's rate limit stops them, which was found to default to 15 attempts a minute. Einar accepted that for the console (decision 62), and hosted acceptance checks the real value.

Look in the Supabase dashboard, Authentication, Rate Limits. The menu path and whether it shows an MFA row weren't confirmed, since the local stack has no dashboard page for it. If there's no MFA row, record "not shown"; the limit is then Auth's default, and can't be read there. Change nothing, and record what you found in the acceptance report.

## 7. Whole-project restore

**HOSTED. Stop before using this:** it needs Einar's explicit approval, for this restore.

**The facts (§8.4, decision 55).**

- **Supabase backs the database up daily and keeps 7 days** (Pro, since 2026-12-11). A restore loses what was written since the backup: up to a day.
- **The files in Storage are not in it.** The backup holds only their names and sizes. A file deleted since the backup stays deleted, though the restored database lists it.
- A restore is of the whole project, so it **rolls back every tenant**. One tenant can't be restored alone, and no per-tenant export exists (decisions 55 and 56). To undo one tenant's mistake with an older entry version, restore that revision in the editor and publish it (§8.4). That's the only way that touches one tenant.
- **To look before rolling anyone back,** Pro can restore a backup into a new project instead (Database, Backups, "Restore to a new project"; beta in December 2026). It copies the database, accounts and Vault secrets included, not the files or the Auth settings, stays in the same region, and is billed as another project while it exists. It is a way to see or copy out what was lost. **It is a second copy of production,** without its sign-in rules: Einar creates it, turns sign-up off first, connects nothing to it, exposes no schema and puts none of its keys in a file. Section 1 and the SQL rules of [environment.md](environment.md) apply to it. He deletes it the same day, and both times are recorded.
- **It undoes protections as well as mistakes.** Memberships, platform admins, tenant statuses, passwords, second factors, the audit log and the secrets in Vault go back too. An editor removed since the backup has access again, and **what was taken off a site since the backup counts as published again: the next release would put it back.** That holds for an entry that was withdrawn, and for a text or a photo that was edited out and published.
- **A site can go back to an older release without any new one.** The release number a site reads is kept in the database, in Storage's row for `current.json` (§7.3), and it rolls back too. Sites ask again every hour, so withdrawn content can be on a site again within the hour after the restore, with the CMS paused, if the older release's file still exists.

**Not to be run yet.** Nobody has run or rehearsed a restore. What follows says what must be true, not how. **No restore into the production project until the whole procedure, the sites' side included, has been written out with its exact commands and statements, and rehearsed on a local stack** (R18 in [status.md](status.md)). If the database is lost before that, the CMS is paused (step 2), the sites go on serving, and the procedure is written and rehearsed **before step 4, not after it:** from step 4 on, time matters. To get lost content back without any of this, use a new project, above.

**Steps.** Owner: Einar.

1. **Tell every affected client.** Note the time of the backup. What was written after it is lost.
2. **Hold the CMS:** `vercel project pause vefstjorn`. Editors get an error page, and the worker and its sweep stop. The clients' sites are other projects and go on, until step 4. **Verify:** `https://vefstjorn.is` no longer answers with the sign-in page, the sweep has stopped in the logs, and no preview deployment of `vefstjorn` is Ready.
3. **List what must be done again,** and keep the list outside the database, because the audit log rolls back with the rest. Everything since the time of the backup:
   - memberships and platform admins removed, and tenants suspended;
   - accounts whose password or second factor was reset for safety;
   - webhook and preview secrets rotated;
   - entries taken off a site, put in the trash or deleted for good, and files deleted for good;
   - **every entry published again,** since its older version comes back.

   If the database can't be read, ask Einar and each client for the same. **Save the sites' state as well,** outside the project and for each tenant: `current.json` with its metadata, the bundle it names, and the public files that bundle uses.
4. **Restore:** in the Supabase dashboard, Database, Backups, the chosen backup. The project is down while it runs. Then `supabase migration list` shows no missing row; a migration newer than the backup is applied again with section 8.
5. **The sites, then access, before anything else.** Put the saved files back at the same addresses, the pointer last and with its metadata, and see on each site that nothing on the list is showing. A site that asked between the restore and this step may show the older release until it asks again: the rehearsal measures that and closes it. Then remove those memberships and admins, and suspend those tenants (section 5). Verify with read-only SQL on `cms.memberships`, `cms.platform_admins` and `cms.tenants`, because the console is paused too. An account that was reset for safety has its old password back, and Supabase accepts it although the CMS is paused: take its membership off and end its sessions, and give the membership back only when the person has set a new password (after step 8). Compare the Auth settings with the table in environment.md, section 2.
6. **What was withdrawn stays off the sites.** „Taka af vef“ isn't enough: each withdrawal builds a release, and the first would carry the others. It takes SQL, and none is written. Einar approves the exact statement after the rehearsal. In one transaction, for each listed entry, it clears the published revision, closes any waiting publish request, and records a committed `unpublish` that is in no release, so that the sweep withdraws them all in one release. **An entry published again since the backup is treated the same way,** unless the client confirms that its older version may be shown.
7. **The files.** They did not roll back: one uploaded since the backup is in Storage with no row for it, and one deleted since is listed but gone. Before the CMS is let go, check for each tenant that `current.json` can be read, that the bundle of the last delivered release the database knows is still there (a build reads it first, and fails without it), and that the public images its rows name exist.
8. **Let the CMS go:** `vercel project resume vefstjorn`. Verify sign-in ([environment.md](environment.md), section 4). Where `current.json` names a newer release than the database knows, builds are refused (`the current pointer already names release …`) until the numbers have passed it.
9. **Per tenant:** rotate again each secret on the list, because Vault holds the old value while the site holds the new one (sections 3 and 4). When a release has been delivered, run the check in section 1, and see that nothing on the list is on the site. Then the entries of step 6 that should be shown are corrected and published, and what had been deleted for good is deleted again.
10. Record what was lost, and what was done again, by tenant.

## 8. Advance `production`

**HOSTED.** A deploy needs Einar's authorization: for itself, or as part of a scope he has approved (`CLAUDE.md`). Then Einar, or the session that does the authorized work, runs `supabase db push` and the push to `production`, in this order, with nothing in between.

**The rule.** Migrations and `production` advance together. `supabase db push` first, the push to `production` straight after. Merging to `main` deploys nothing. Only the `production` branch does ([environment.md](environment.md), section 7).

**Before you start, read what's going out.** A migration that drops a function the old worker calls breaks the sweep until the new worker is live. Migrations are additive and forward-only (§8.4).

```sh
git fetch origin
git diff --name-only origin/production origin/main -- supabase/migrations
git diff --name-only origin/production origin/main -- supabase/migrations | xargs grep -inE '^[[:space:]]*drop[[:space:]]+(function|view|table)'
```

The first line after `git fetch` lists the migrations. The second lists what they drop. Each drop in the list needs a look. If no migration is listed, the second prints nothing and `db push` has nothing to do.

**What to look for in a migration:**

- **A drop of something deployed code uses, a view that loses a column, or a changed signature: stop.** It breaks the additive rule. Add the new object, deploy the code that uses it, and drop the old one in a later deploy.
- **A new limit on existing columns:** rows already over it block the migration or stay unvalidated. Count them first, read-only, in the SQL editor: names and counts, no content.

**Rehearsing a migration as an upgrade.** *Written down on 2026-12-11 from the rehearsals of November, and not yet run from this text. Whoever runs it first corrects it and takes this line out (R17 in [status.md](status.md)).* CI only ever applies migrations to an empty database, so this is the only test of what production will go through. On a slot you hold:

1. Check out `origin/production`, `pnpm install`, `pnpm db:reset`. The database now has exactly production's migrations.
2. Put rows in it with that code: the seeds (`pnpm seed:local`) and, through the integration or browser tests, a file, a published entry and a delivered release. Note the counts.
3. Check out the branch and apply only its new migrations, **without a reset**: `node tools/stack/supabase.ts migration up`. It should list exactly the new files. Note the time and any lock wait.
4. **The old code on the new database,** as between `db push` and the deploy: check out `origin/production` again, leave the database alone, and have it save a draft, publish, and build a release.
5. **The new code on the upgraded database:** check out the branch, and run the integration tests that publish and deliver. Before the tests run, check that every row of step 2 is still there and the old release still reads.
6. Then `pnpm db:reset` and the full suites on the branch.

Restart the stack between checkouts if `supabase/templates/` or `config.toml` differ.

**Confirm the link.** Einar's `supabase login` and `supabase link --project-ref <project-ref>` are already done; he types the database password only at the CLI's prompt. The next command must print the production project's reference:

```sh
cat supabase/.temp/project-ref
```

**The two pushes.**

```sh
supabase db push --dry-run
supabase db push            # a session without a terminal: supabase db push --yes
supabase migration list
git push origin origin/main:refs/heads/production
```

`supabase db push` lists what it will apply and asks to confirm; a session that runs it without a terminal passes `--yes`, after `supabase db push --dry-run` listed exactly the files read above. **Run each command on its own and read its result before the next:** never pipe `db push` through `tail`, `head` or `grep`, and never chain the `production` push after it with `;`. A pipe reports the last command's exit status, so a failed push looks like success ([history.md](history.md), 2026-12-04). Push `production` only when `db push` exited 0 and printed `Finished supabase db push.`, and `supabase migration list` shows the new version in both columns. A prompt for consent, or any other stop, is a failure. If `db push` fails, stop: don't push `production`, and report. One failure is the exception: a migration that fails on a lock timeout (`canceling statement due to lock timeout`) changed nothing, so run `supabase db push` again. Never `supabase config push` ([environment.md](environment.md), section 1).

Never force the push to `production`. It must be a fast-forward.

**Never roll the CMS back to a commit before `a43abef`** (2026-12-11) without Einar's word: the older worker publishes images with their metadata, GPS positions included (decision 82). If it has to be done, roll forward soon. What was published meanwhile is then cleaned with the command and the procedure that commit holds (`git show a43abef:docs/operations.md`, section 11), run from a worktree of it. **That run needs Einar's approval of its own,** because decision 82's exception is over. Never copy originals into `media-public`.

**Verify:**

```sh
vercel ls vefstjorn --prod
vercel ls vefstjorn-demo --prod
```

Both show a new Ready deployment, of the commit you pushed (the deployment's `meta.githubCommitSha`, or the Vercel connector's deployment list, names it). Name the project: `~/vercel-link/vefstjorn` was not linked when last checked, and a `--cwd` there then lists the team's latest deployment of any project.

The editor timeout took effect. In the SQL editor, `rolconfig` must contain `statement_timeout=3s`:

```sql
select rolconfig from pg_roles where rolname = 'authenticated';
```

If it doesn't, set it by hand with these two statements, each on its own, and check again. If the `alter role` is refused, stop and report.

```sql
alter role authenticated set statement_timeout = '3s';
notify pgrst, 'reload config';
```

The CMS project's logs show `/api/cron/sweep` answering `200` each minute. If it fails for more than a minute or two, or at all after both are Ready, stop and report.

Then publish on `demo` and run the check in section 1.

A client site in its own repository (DLD's, LABAK's) isn't affected: it deploys from its own repository's main branch.

## 9. Rehearsing a tenant locally

**Purpose.** Section 2's steps 7 to 11 for a new tenant, on a local stack, before anything reaches production: provision, the first publish with images, and a site reading the local bundle (enhancement A4). Nothing here is HOSTED. Owner: Einar or a session that holds the slot.

**Either stack slot.** Slot 1 is the stack with `CMS_STACK_SLOT` unset, at `http://127.0.0.1:54321`. Slot 2 is `CMS_STACK_SLOT=2`, at `http://127.0.0.1:54331`. Use only a slot nobody else is using. Every terminal below starts with the same `export`, and runs from the repository root:

```sh
export CMS_STACK_SLOT=2   # slot 2; for slot 1: unset CMS_STACK_SLOT
pnpm db:slot
```

`pnpm db:slot` prints the slot's `api_url`, `cms_port`, `cms_url` and `mailpit_url`. They stand for `<api-url>`, `<cms-port>`, `<cms-url>` and `<mailpit-url>` below. `<site-port>` is a free port of your choice for the site.

**What differs from production.** `provision --local` runs the same commands with the same checks, except that:

- the target is a local stack's own address and nothing else: slot 1's or slot 2's, never another port, `localhost` by name or a hosted project;
- the env file must be named, because the default is the production env file;
- a site's base URL may also be `http://localhost:<port>` or `http://127.0.0.1:<port>`.

A local bundle delivers images at the stack's own `http` address. A hosted project only ever delivers `https` addresses (§5.6).

**L1. The module.** Section 2, steps 1 to 4, on a branch, without the PR: the CMS started in L4 runs from this checkout, so the module only has to be registered here. Any registered module can be rehearsed. `m4-probe`, for one, has no local tenant.

**L2. The stack and its env file.**

```sh
pnpm db:start
LOCAL_ENV="$(mktemp -d)/local.env"
node tools/stack/supabase.ts status -o env | sed -n 's/^API_URL=/NEXT_PUBLIC_SUPABASE_URL=/p; s/^PUBLISHABLE_KEY=/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=/p; s/^SECRET_KEY=/SUPABASE_SECRET_KEY=/p' | tr -d '"' > "$LOCAL_ENV"
```

The file holds the local stack's URL, its publishable key and its local secret key, all three from the `API_URL`, `PUBLISHABLE_KEY` and `SECRET_KEY` lines of `supabase status -o env`; they reach nothing but this stack. `provision` reads the URL and the secret key. `import` (L5b) reads the URL and the publishable key only, and stops with `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` missing when the file has no such line. It is outside the repository, in a folder only you can read. `pnpm db:reset` instead of `db:start` gives an empty stack. It removes the tenants of earlier rehearsals on this slot.

**L3. Provision the tenant and invite the editor.**

```sh
pnpm --silent --filter ./tools/cli cli provision tenant '<tenant>' --name '<Tenant name>' --local --env-file="$LOCAL_ENV"
pnpm --silent --filter ./tools/cli cli provision editor --email '<address>' --tenant-id '<tenant-id>' --local --env-file="$LOCAL_ENV"
```

**Verify:** the first prints `target: 127.0.0.1:<port> (local stack)`, then `tenant <tenant>: <tenant-id>`. The second prints `invited <address>: user <user-id>` and `membership <tenant-id>: ok`. The invitation is in Mailpit, at `<mailpit-url>`.

**L4. The CMS.** In a second terminal, after the same `export`. The build takes a few minutes. The script refuses to run while an `apps/cms/.env*` file exists.

```sh
export CMS_PUBLIC_URL='<cms-url>' CMS_INTERNAL_SECRET="$(openssl rand -hex 24)" CRON_SECRET="$(openssl rand -hex 24)"
sh tests/integration/scripts/cms-next.sh build && sh tests/integration/scripts/cms-next.sh start -p '<cms-port>' -H 127.0.0.1
```

**Nothing calls the sweep locally.** On production, Vercel Cron calls `/api/cron/sweep` every minute (`apps/cms/vercel.json`). An editor's own publish starts the worker at once, but a request filed from the CLI (`import`, L5b) waits for the sweep. No script in the repository stands in for the cron: the browser suite doesn't run the sweep, and the import's integration test calls the worker's `sweep()` in its own process (`apps/cms/src/privileged/worker/__tests__/import-command.integration.test.ts`). So, for a rehearsal that publishes from the CLI, start this loop in the same terminal, before the command above, so that it uses the same `CRON_SECRET`:

```sh
(while sleep 60; do curl -s -o /dev/null -w 'sweep %{http_code}\n' -H "Authorization: Bearer $CRON_SECRET" '<cms-url>/api/cron/sweep'; done) &
```

**Verify:** once the CMS is up, a line `sweep 200` appears each minute (`sweep 000` while it is still building). A `401` means the loop has another `CRON_SECRET` than the CMS. Stop it with `kill %1` when the rehearsal ends.

**L5. Publish once.** Open the invitation in Mailpit, choose a password, and publish an entry as in section 2, step 9, with an image. With no site yet, the editor ends at "Enginn vefur tengdur", as on production. Then, in the first terminal:

```sh
curl -s '<api-url>/storage/v1/object/public/delivery/<tenant>/current.json'
curl -s '<api-url>/storage/v1/object/public/delivery/<tenant>/releases/1.json' | grep -oE '"(url|src)":"[^"]*"'
```

**Verify:** the pointer names `releases/1.json`. Each image address, `url` in an image field and `src` in rich text, starts with `<api-url>/storage/v1/object/public/media-public/<tenant>/`, and `curl -s -o /dev/null -w '%{http_code}\n' '<address>'` prints `200` for it. A `url` without `/media-public/` is a link or a video's address, not an image. An image delivered as `null` means the CMS is not running against this stack's own address: stop and report.

**L5b. Import (optional).** In the first terminal, the tenant's content from a manifest ([tools/cli/README.md](../tools/cli/README.md)), as the editor invited in L3, once that editor has chosen a password. It needs the sweep loop from L4. The dry run is offline; the real run reads the password from standard input and never the secret key. The editor must be an account with no authenticator: the import signs in with a password only and stops, having written nothing, on an account that has a verified second factor. A platform admin's own address won't do; invite a second address for the import.

```sh
pnpm --silent --filter ./tools/cli cli import --tenant '<tenant>' --manifest '<manifest>' --media '<media-folder>' --dry-run
pnpm --silent --filter ./tools/cli cli import --tenant '<tenant>' --manifest '<manifest>' --media '<media-folder>' --email '<address>' --local --env-file="$LOCAL_ENV"
```

Both paths are absolute. **Verify:** the run ends with `differences: 0`, exit code 0. Each type the module orders by hand prints `order <type>: … move(s), before anything of this run is published` on the first run, and `already in the manifest's order; nothing moved` on a second one. `thumbnails: <n> made` counts the files given a thumbnail. Requests go through the sweep at most three a minute, so expect about one minute per three entries.

**L6. The site.** In the first terminal, with both secrets kept in this terminal for the site:

```sh
WEBHOOK_SECRET="$(openssl rand -base64 32)"
printf '%s' "$WEBHOOK_SECRET" | pnpm --silent --filter ./tools/cli cli provision site --tenant-id '<tenant-id>' --base-url 'http://localhost:<site-port>' --revalidate-path '/api/cms/revalidate' --preview-url 'http://localhost:<site-port>/api/cms/preview' --local --env-file="$LOCAL_ENV"
PREVIEW_SECRET="$(openssl rand -base64 32)"
printf '%s' "$PREVIEW_SECRET" | pnpm --silent --filter ./tools/cli cli provision preview-secret --site-id '<site-id>' --local --env-file="$LOCAL_ENV"
```

Then build and start the site against the local bundle: `apps/demo-site` from `apps/demo-site`, or a site in its own repository from its folder, with `npm run build` and `npm start -- -p '<site-port>'` in place of the two `next` commands.

```sh
export CMS_TENANT='<tenant>' CMS_DELIVERY_BASE_URL='<api-url>/storage/v1/object/public/delivery' CMS_MEDIA_HOST='127.0.0.1'
export CMS_WEBHOOK_SECRETS="$WEBHOOK_SECRET" CMS_PREVIEW_SECRETS="$PREVIEW_SECRET" CMS_PREVIEW_BASE_URL='<cms-url>'
rm -rf .next && pnpm exec next build && pnpm exec next start -p '<site-port>' -H 127.0.0.1
```

`rm -rf .next` drops a pointer an earlier build cached. Images inside rich text are plain `<img>` tags and load from the stack as they are. A site that shows images through `next/image` needs, for the rehearsal only, a remote pattern for `protocol: 'http'`, `hostname: '127.0.0.1'` and the stack's port, and either `images.unoptimized: true` or `images.dangerouslyAllowLocalIP: true`: Next.js 16 refuses to optimise an image from a local address. Neither belongs in the configuration that goes to production.

**Verify:** a page that renders an entry holds `data-cms-entry` and its images load. Edit the entry and publish again: the editor reaches "Birt á vef", within seconds on a local stack. Preview a draft from the editor. Unpublish, and it reaches "Tekið af vef".

**Clean up.** `unset WEBHOOK_SECRET PREVIEW_SECRET`, `rm -r "$(dirname "$LOCAL_ENV")"`, stop the CMS and the site, and delete the `.next` folders the builds wrote. The tenant stays on the slot until its next `pnpm db:reset`. A rehearsal with a client's real export leaves the client's content and files in the slot: when the onboarding no longer needs it, delete the slot's data (`pnpm db:stop`, then remove that slot's `supabase_*_<project-id>` Docker volumes, or `pnpm db:reset`) as part of [onboarding.md](onboarding.md), step 16.

**Rehearsing a schema version change.** Import with the module as it was, build and start the CMS from the changed module, run the drafts' migration, publish, and check the site. `migrate-drafts` has no `--local` mode ([status.md](status.md)): drive it as `tests/integration/src/migrate-drafts.test.ts` does.

## 10. Changing stored values: a new schema version

**Purpose.** A change to what an entry stores, as opposed to a label: a select's option renamed, a field's meaning changed. Labels, a new optional field and a loosened limit need none of this (`pnpm check:schema` says which is which). The second client's manager title, „Framkvæmdarstjóri" corrected to „Framkvæmdastjóri" (2026-11-23), went this way. Owner: a session for the code; Einar for the deploy and the hosted command.

1. **The module.** Raise the type's `version` and add a transform from the old version, as `modules/labak/src/index.ts` does for `member`: a pure function over one entry's data that changes only what must change. The stored revisions are never rewritten. Run `pnpm check:schema --update` and the checks of section 2, step 4. A code PR under the merge rule.
2. **Rehearse it** on a local stack (section 9, "Rehearsing a schema version change").
3. **Deploy** by section 8. From then on every release projects each published revision at the current version, through the transform in memory (`build-release.ts`), so the site gets the new values at the tenant's next release whoever publishes it.
4. **The drafts** (HOSTED, Einar):

   ```sh
   pnpm --silent --filter ./tools/cli cli migrate-drafts --tenant '<tenant>' --type '<type>' --expect-ref '<project-ref>'
   ```

   **Verify:** it prints `target: <project-ref>.supabase.co` and ends with a line counting `migrated`, `already current` and `reported`; nothing reported. A rerun migrates nothing. Read-only, every draft of the type is now at the new version.
5. **Publish the migrated entries,** so their published revisions are stored at the new version and the editor's status settles. A few at a time: twelve within a few minutes failed one release on the snapshot's statement timeout ([history.md](history.md), 2026-11-23). The failed release's requests went out in the next one by themselves.
6. **Check the site** shows the new values and none of the old. A site whose own types name the old value (generated types, Site 4) needs them regenerated and deployed too.
7. **An export written before the change** can no longer be imported as it is (section 2, step 9b).
