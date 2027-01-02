# Operations

The Hub's procedures: a new tenant, secrets, suspension and revocation, the platform admin, deploying, rehearsing, changing stored values, giving a tenant its site's figures, decision 107's switches and records, and the friction record. How the hosted environment is configured is in [environment.md](environment.md). "Section N" means this document; "§" means [architecture.md](architecture.md).

**Contents.**

1. Rules and limits
2. New tenant in under an hour
3. Webhook secret rotation
4. Other secrets
5. Suspend, reactivate, revoke
6. Platform admin
7. Recovering lost data
8. Advance `production`
9. Rehearsing a tenant locally
10. Changing stored values: a new schema version
11. Site analytics: giving a tenant „Tölfræði“
12. Decision 107's switches and records
13. The friction record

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
pnpm lint && pnpm typecheck && pnpm check:slugs && pnpm check:schema
```

**Verify:** the command exits 0. `check:slugs` counts one tenant slug more than before. The tests run in CI, on step 5's pull request.

### Step 5. Code PR under the merge rule

**HOSTED (GitHub).** One branch, one PR, as in [working.md](working.md): a separate review's PASS holds for the commit to be merged, the branch is up to date with `main`, CI is green on that commit, and only then is it merged.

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

**Verify:** it prints `invited <address>: user <user-id>` and `membership <tenant-id>: ok`. Keep the user id: section 5 needs it to revoke. A rerun prints `existing user <address>: user <user-id>` and finishes the memberships, whether or not the first run did. Its access holds from the command, not from the mail: unlike an editor's own invitation (section 5), nothing has to be accepted. If a membership fails, the tool prints the exact command that finishes the job.

**The client's first editor is invited this way. After that its editors can invite others themselves** (decision 94; section 5, "Editors' own invitations").

**If the address was wrong:** run `remove-editor` at once and check the audit event. (It also keeps that address from being invited again, until `provision editor` is run for it.) The link still works for 24 hours, giving a session and a password on an account with no tenant. Deleting the Auth user (dashboard, Einar) voids it at once.

### Step 9. Publish once

**HOSTED.** Owner: the editor, signed in to the CMS. A publish changes content on the production project.

Sign in through the invitation mail and open `/t/<tenant>`. For a copy of `demo`: open "Events", create an entry with "Ný færsla", fill Title and Start date, wait for "Vistað", and press "Birta". Nobody need set a slug: it follows the title each time the draft is saved, until the first publish locks it. If the type has site pages, a publish that finds no slug is rejected with `slug_required`; that happens when the title holds nothing a slug can be made of. For a real tenant, fill whatever its type requires.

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

It writes two tarballs and `litljomi-packages.json`, which names each package's version, tarball and SHA-256, and the commit they were packed from. **The SDK must be 0.3.0 or later** (decision 77), and 0.5.2 for the switch `shared_preview` (section 12); take the current one. Versions before 0.3.0 read the pointer through the CDN, and every publish to the site then waits for the CDN copy, measured at 1.5–53 s, typically about 52 s (spec §7.3, §7.4, §11 A6). They still work: the CMS detects such a site from its webhook answer (anything but `pointer: "origin"`) and waits for the CDN for it alone. So rolling a site back to an older SDK is safe, only slow. It refuses if `packages/sdk` or `packages/rich-text` has uncommitted changes, or if the folder is inside this repository. It leaves nothing behind here.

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

With optimisation on, three more things (the first two from the second client's review, 2026-11-23):

- **Fail the build without `CMS_MEDIA_HOST`.** A `next.config` that falls back to no pattern builds and then serves every CMS image broken. Throw when the variable is missing while the CMS variables are set.
- **Preview images are not public.** In draft mode a draft's media are signed private URLs, which the pattern rightly refuses, so the editor's preview shows broken images. Render `next/image` unoptimised in draft mode.
- **The optimiser keeps resized copies of its own,** which can outlive a withdrawn image's file. `images.minimumCacheTTL` (four hours unless set; DLD's site has 3600, as the files themselves) says when a copy is due to be checked again, not when it is gone: a stale one may still be served, and browsers keep theirs. A lower value shortens the exposure and guarantees no time.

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

**Site 5. The client.** Copy `apps/demo-site/src/lib/cms.ts`. `publishedCms()` is for code with no request, such as `generateStaticParams`. `cms()` is for everything else, and reads the editor's draft in preview. Import the SDK in server code only: a client component takes the rendered marker as a child. Never fetch with `no-store`, and never read cookies outside draft mode. Either makes the pages dynamic (§7.3). **Never catch what a read throws:** in a preview that has ended it is Next.js's `redirect` to the page that says so (§7.5).

**Site 6. The two routes.** Copy `apps/demo-site/src/app/api/cms/revalidate/route.ts` and `apps/demo-site/src/app/api/cms/preview/route.ts`, to the same paths. 11c and 11d register `/api/cms/revalidate` and `/api/cms/preview`. The preview route has to be at that path: the SDK sends an ended preview there (`PREVIEW_ENDED_PATH`).

**Site 7. Markers.** `CmsEntryMarker` goes inside every component that renders an entry, given the same entry object, as in `apps/demo-site/src/app/events/event.tsx`. Never in a layout, and with no raw author-written markup around it (§7.3). `CmsReleaseMarker` goes in the root layout, and `CmsPreview` last in its `<body>`, as in `apps/demo-site/src/app/layout.tsx`.

**Site 8. A removed entry answers 404.** An entry's own route calls `notFound()` when the release doesn't hold the entry, as in `apps/demo-site/src/app/events/[slug]/page.tsx`. No redirect, and no page that says "not found" with status 200: an unpublish is confirmed only when the entry's own address answers 404 with no marker for it (§7.4). The reference route leaves `dynamicParams` at its default. What that costs, and what the other setting costs, is the first open question below.

**Site 8b. Cropped images keep the focal point.** An editor can set a focal point on any image. Wherever the site crops one (`object-fit: cover`, a fixed aspect ratio, a background), position it with the SDK's `focalPosition(asset)` as the `object-position`; it returns the centre for an image without one. A site that ignores it offers editors a control that does nothing, and the handbook can't describe it (the second client's site added it before its handbook, 2026-11-23).

**Site 8c. The 404 page and the sitemap are rendered on request.** Prerendered, they never change on Vercel until the next deployment: Next.js's adapter, which Vercel builds with, hands them over as fixed files, so neither the webhook nor the hourly refresh reaches them. A withdrawn entry stays in the sitemap, and withdrawn contact details stay in the 404 page's footer. Found on the third client's site (2026-12-15, Next.js 16.4.6), whose commit `dd720a7` is the example:

- **`sitemap.ts`:** `await connection()` from `next/server`, and no `dynamic = 'force-static'`.
- **The 404 page:** `src/app/global-not-found.tsx` with `await connection()`, turned on by `experimental.globalNotFound` in `next.config`. It is rendered without the root layout, so it brings the document, the fonts and the release marker itself. `connection()` in `not-found.tsx` doesn't do: that file is part of every page, and all of them would be rendered on request. The setting is documented by Next.js but experimental, so pin the version of Next.js and read its notes before an upgrade.
- **The price:** while the release can't be read and no cached copy is left, the two answer 500, where a prerendered page keeps its last good version.
- **To see it before a deployment:** `next start` refreshes both and shows nothing. `vercel build` with `NEXT_ENABLE_ADAPTER=1`, in a scratch copy of the site, writes `404.html` and `sitemap.xml` under `.vercel/output/static/` when they are fixed files.

`apps/demo-site` has no sitemap and no 404 page of its own, so it isn't the example here.

**Site 8d. The build starts without old releases.** Next.js keeps what it fetched in `.next/cache/fetch-cache` between builds, the pointer for up to an hour, and Vercel restores the build cache. A build soon after a withdrawal can then render the older release. The site's build script clears the folder first: `"build": "rm -rf .next/cache/fetch-cache && next build"`, as the third client's does.

**Site 8e. Links open by one rule** (decision 99, architecture §5.2). The site names its own addresses in one place, as in `apps/demo-site/src/lib/site.ts`, whole and with the scheme. `www.` needs no line of its own; a trial address, and the address the site is moving to, do. Then:

- Every `<RichText>` gets them: `<RichText doc={…} siteUrls={SITE_URLS} />`. Without them, a link the editor pasted as the site's own full address opens in a new tab.
- Every link the site renders itself from a link field or a video takes its attributes from `linkAttributes(href, SITE_URLS)`, as in `apps/demo-site/src/app/events/event.tsx`. A site that turns some blocks of a text into markup of its own uses it there too; otherwise two paragraphs of one article can behave differently, as the first client's site showed in December 2026. A component that sends everything but a path to a new tab is wrong too: `mailto:` and the site's own full address come from the same field.
- A link written into the site's own code to another site has `target="_blank" rel="noopener noreferrer"`.

**Site 8f. A mark that may be an SVG** (decision 122.7). Only for a site whose module has an image field with `svg: true`; no other site ever receives one. The value is any image's (`url`, `width`, `height`, `alt`), and its `mime` says `image/svg+xml`.

- **Draw it with a plain `<img>`,** with the `width` and `height` given and the alt text, and its size set by CSS. There a browser runs nothing in an SVG and loads nothing for it. Next.js's image optimiser refuses an SVG by default and **must not be told to allow it** (`dangerouslyAllowSVG`).
- **Never put its markup into the page** (a fetch and an inline `<svg>`, `dangerouslySetInnerHTML`). The copy is clean, but the page's safety would then rest on that for ever.
- The field takes a JPEG, PNG or WebP as well, so the page must look right with either. A mark is shown whole (`object-fit: contain`); the focal point (Site 8b) doesn't apply to an SVG.
- **A site that reads a mark into a canvas can:** the storage host answers public files with `access-control-allow-origin: *` (read 2027-01-02), so an image loaded with `crossorigin="anonymous"` leaves the canvas readable. An SVG need not have a width and a height of its own: draw it at the `width` and `height` the value gives.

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
   - **Only one of the two is wanted:** pack into a scratch folder instead, and copy that package's tarball. In the site's `litljomi-packages.json` change that package's entry alone and give it a `sourceCommit` of its own, since the one at the top still describes the other package.
3. Generate the types again (Site 4) if the module changed. Then, in the site, run the checks under **Verify** and commit everything together.

**From 0.3.0 to 0.4.0** a site adds two lines, as in `apps/demo-site`, and its build fails without them: `ended: () => redirect(PREVIEW_ENDED_PATH)` in the client's `preview` (`redirect` from `next/navigation`), and `disableDraftMode: async () => (await draftMode()).disable()` in the preview route.

**From 0.4.0 to 0.5.0** a site builds as it is. A site on 0.3.0 makes the two changes above first. Then:

- **`<CmsPreview preview={preview} />` last in `<body>` of the root layout,** with `preview` from the same `getBundle()` as the release marker's `release` (`apps/demo-site/src/app/layout.tsx`). It gives a preview its bar, the way from a text to its field in the CMS and the way from gap to gap, and it alone notices that the site was deployed under an open preview (architecture §7.5). A visitor's page gets a small script from it that looks at one cookie. A site with a content security policy needs nothing new for it: no inline script, no inline style.
- **Look for text of the CMS that the site computes with.** In a preview the entry's texts end with invisible characters. They show nowhere and survive `trim()`, a split into words and a change of case, but they don't belong in an address or a comparison. Where a text goes into one (a street address in a map's `src`), pass it through `withoutPreviewMarks`, in server code. Fields with a `format`, links, choices, dates and numbers are never marked, nor a text that is only an address or a number.
- **A link to a PDF** says „(PDF, 2,4 MB, 18 síður)“ after its words with the renderer 0.2.8, in `<span class="cms-file-facts">`. Turn it off with `<RichText fileFacts={false}>`. A site that draws such links itself reads `attrs.file` on the link's mark and says it with `fileFacts`.

**From 0.5.0 to 0.5.1** nothing is changed in the site. With `CmsPreview` in the root layout, a tab whose preview has given way to another one, opened in another tab of the same browser, says that the preview has ended as soon as it is loaded again, a link in it is followed or the site draws another page in it (`next/link`), where it showed that entry's published page under the preview's bar (architecture §7.5). The cookie `cms-preview-open` now holds the id of what was opened, where it held `1`. „Forskoða“ now leads to an address that ends with `#cms-preview=<id>`, which `CmsPreview` takes off as the page starts; **a site without `CmsPreview` keeps it in the address,** where it does nothing. A site that compares the preview route's `Location` in a test of its own changes that. **Taken back to 0.5.0,** the site doesn't know the cookie's new value: a preview open over that deploy can show the published page in its place until a new one is opened.

**From 0.5.1 to 0.5.2** nothing is changed in the site. The preview's bar names the entry it is of, and on a page that shows nothing of it says „Hér sést aðeins birt efni“ (architecture §7.5). It goes by the entry's marker (Site 7) and by its marked texts: **open a preview of one entry of each type and see that the bar doesn't say it where the entry is shown.** Where it does, the component that shows the entry has no marker. A site with Next.js's `cacheComponents` hasn't been tried: it keeps the page that was left in the document, hidden, and the bar would take that for the draft. **`shared_preview` needs this version** ("Shared previews").

**The renderer 0.2.5** needs nothing changed to be taken: links to other sites in rich text open in a new tab at once. The site then passes `siteUrls` and looks at the links it renders itself (Site 8e).

**From 0.5.2 to 0.5.3, and the renderer from 0.2.8 to 0.2.9,** nothing is changed in the site, and nothing looks different: the new parts of the format reach a site only when its module turns them on (architecture §5.4). A text with a mark that the renderer doesn't know now keeps its words. **A site with code of its own that goes through a text's blocks may fail its typecheck:** `ProjectedRichTextDoc['content']` can now also be a table or a component, so code that takes every block to be one of the older kinds (a `switch` with no default, a function typed for them) has to say what it does with the two. Until its module turns an option on, passing them over is right. **For inline code, tables and „Innskot“, in this order:**

1. **The site takes both packages** and is deployed.
2. **It is made ready for what it will be given.** Inline code is a bare `<code>`. A table is `<div class="cms-table"><table>` with `<caption>`, `<thead>` and `<th scope>`: the site gives the frame `overflow-x: auto`, so that a wide table scrolls on a phone, and the cells their lines and room. For „Innskot“ the site passes its own components by the names its module will declare, each given the editor's `choice`: `<RichText doc={…} components={{ 'price-chart': PriceChart }} />`. A name it passes none for draws nothing. Both are in `apps/demo-site/src/app/events/` (`rich-text.css`, `inserts.tsx`). A site that draws the blocks itself, or walks a text for a summary, looks at what it does with the three. Deploy it.
3. **Only then the module turns the option on** (`code`, `tables`, `components` on the field), and the CMS is deployed. An option turned on over an older renderer makes words in code disappear from the page, and tables with them, without an error.

Taken back to 0.2.8 after something has been published with them, the site loses those words and tables in the same way. **An option that published texts use isn't turned off** without a transform: `pnpm check:schema` refuses it.

**The version rule.** A package's version names one set of shipped files.

- A PR that changes a file `npm pack` ships raises that package's version in the same PR. The shipped files are the package's `package.json` and everything under its `src/` outside `__tests__`.
- While the first number is 0: raise the middle number when a site must change its own code, configuration or types to take the package, and the last number otherwise.
- The two packages have separate versions. A change to tests or docs alone raises neither.
- Run `pnpm install` after the edit. pnpm refuses to run scripts until it has seen the new version (`ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`). The lockfile doesn't change.

Nothing checks this rule. The reviewer of such a PR does.

**Open questions.** The probe found two things that are not settled. They are recorded so that an integration meets them knowingly. Neither is advice.

1. **A new entry's page, or the site's own 404 page.** With the default `dynamicParams`, as in the reference route, an entry published after the build gets its page on the first request after the webhook. On Next.js 16.2.4 the price is that every 404 on such a route, for an unknown address or a removed entry, is a document with an empty `<body>` until JavaScript runs, and it is marked cacheable. With `export const dynamicParams = false` those addresses get the site's prerendered 404 page, and a new entry has no page until a new build, while §7.4 confirms a publish only when the pages the module declares for the entry answer 200 with its marker. One switch decides both, and which way a site should set it is not settled. The empty-body 404 meets the live check's rule for a removed entry: the status is 404, and the SDK's scanner reads the page to its end and finds no marker. The worker's own live check wasn't run against it. Not checked: Next.js 16.4, Vercel, a browser. The first and the third client's sites keep the default and send an unknown address under the route to the site's own 404 page in `src/proxy.ts`, which lets a preview through. How that 404 page must be built is Site 8c.
2. **500 while the delivery host is unreachable after a webhook.** On a local `next start`, after a signed webhook, every page that reads the CMS answers 500 until the delivery host comes back. With the release marker in the root layout (Site 7), that is every page, the 404 included: the webhook expires the `cms` tag at once, so there's no older page to fall back on. On Vercel (plan A8, 2026-11-16) a page rendered before keeps its last good version, and only a page with no rendered copy answers 500. §7.3 records what holds; since SDK 0.2.3 a hanging host costs a request about 10 s, not the function limit. The hourly revalidation with the host down wasn't tried. Whether a site adds an error page of its own for this case is undecided.

**11a. Create the project.** A DNS change is Einar's. In Vercel:

- Root directory: the site's folder. Node.js 22.
- **Functions in `fra1`** (decision 77), and `X-Robots-Tag: noindex`, as in `apps/demo-site/vercel.json`. A site in its own repository commits a `vercel.json` at its root with at least:

  ```json
  { "regions": ["fra1"] }
  ```

  The file wins over the project's setting, and travels with the code, so a rollback or a new project keeps it. Frankfurt is the sites' standard (decision 77.5). The CMS's own functions moved to Dublin (`dub1`), beside the database's `eu-west-1` (Ireland), on 2026-12-11 (decision 85); the sites did not move, and a site's region changes only by Einar's decision. After the first production deployment, read the region back: the deployment's `regions` (`vercel api /v13/deployments/<url>`) holds `fra1`, and a page's `x-vercel-id` header starts `fra1::`.
- Deployment Protection: Vercel Authentication, Standard Protection, so the custom domain stays public and every `*.vercel.app` URL doesn't.
- **Whether a push deploys:** read it in the project's Git settings, and again right before a merge that isn't meant to deploy. Connected to GitHub, a push to its production branch goes live and a push to any other branch makes a preview; not connected, a deployment is a command. Write it in `modules/<client>/README.md`.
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

**Verify:** `vercel env ls production --cwd ~/vercel-link/<site-project>` lists `CMS_TENANT`, `CMS_DELIVERY_BASE_URL`, `CMS_MEDIA_HOST`, `CMS_WEBHOOK_SECRETS`, `CMS_PREVIEW_BASE_URL` and `CMS_PREVIEW_SECRETS`. The deployment is Ready. `curl -s -o /dev/null -w '%{http_code}\n' 'https://<site-host>/'` prints `200`. Then run the smoke test of §9.2, step 5: publish and reach "Birt á vef" (section 1, "The check after a publish"), edit and reach it again, preview a draft, and unpublish to "Tekið af vef". **After the unpublish, and after publishing the entry again, read two pages no live check covers** (Site 8c): the sitemap drops the entry and regains it, and an unknown address shows the new release each time:

```sh
curl -s 'https://<site-host>/no-such-page' | grep -o 'name="cms-release" content="[0-9]*"'
curl -s 'https://<site-host>/sitemap.xml' | grep -c '<loc>'
```

If either keeps the old state while the entry's own page follows, the site lacks Site 8c. Publishing again doesn't help; only a deployment does.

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

**Verify:** it prints `site <site-id>: preview secret set`. "Forskoða" on a draft opens the site's preview. The demo site and the clients' sites read `CMS_PREVIEW_SECRETS`. A first setup is in section 2, step 11d.

### Internal and cron secrets

**HOSTED.** Owner: Einar. Both live on the CMS only, and nobody needs to know their values (environment.md, section 8). Do them one at a time.

```sh
openssl rand -base64 32 | vercel env add CRON_SECRET production --sensitive --force --cwd ~/vercel-link/vefstjorn
openssl rand -base64 32 | vercel env add CMS_INTERNAL_SECRET production --sensitive --force --cwd ~/vercel-link/vefstjorn
vercel ls --environment production --limit 1 --cwd ~/vercel-link/vefstjorn
vercel redeploy '<deployment-url>' --cwd ~/vercel-link/vefstjorn
```

While the deployment changes, a sweep or a worker trigger may get `401`. That's harmless: the sweep is idempotent and runs again the next minute.

**Verify:** a new Ready deployment. The project's request log shows `/api/cron/sweep` answering `200` each minute, from the new deployment (the command, and what to read when it returns nothing: section 8). A publish reaches the check in section 1. These use deliberately wrong values, and all four print `401`:

```sh
H='https://vefstjorn.is'
curl -s -o /dev/null -w 'cron, no header: %{http_code}\n' "$H/api/cron/sweep"
curl -s -o /dev/null -w 'cron, wrong bearer: %{http_code}\n' -H 'Authorization: Bearer not-the-cron-secret' "$H/api/cron/sweep"
curl -s -o /dev/null -w 'worker, no header: %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"requestId":"00000000-0000-0000-0000-000000000000"}' "$H/api/internal/worker"
curl -s -o /dev/null -w 'worker, wrong header: %{http_code}\n' -X POST -H 'Content-Type: application/json' -H 'x-cms-internal-secret: not-the-internal-secret' -d '{"requestId":"00000000-0000-0000-0000-000000000000"}' "$H/api/internal/worker"
```

### The sweep's heartbeat

**HOSTED.** Owner: Einar. A call to a secret address at Healthchecks.io after every sweep in which no step failed (§8.4, decision 88). The address is shown by the service, so it is copied from there straight into Vercel, and nowhere else. Members of the Vercel team may see it in the logs' list of outgoing requests; that is an accepted risk (decision 88). Whoever has it can send false signals: a healthy sweep, hiding an outage, or a failed one, raising a false alarm. If either is suspected, replace the address.

**Set up, or replace the address:**

1. At Healthchecks.io, a check named `vefstjorn sweep`: schedule **Simple**, period **1 minute**, grace time **10 minutes**, with an email to `ops@vefstjorn.is` on (decision 112). To replace a leaked address, make a new check.
2. In Vercel, the project `vefstjorn`, Settings, Environment Variables: `CMS_HEARTBEAT_URL`, the check's ping URL, **Production** only, **Sensitive**.
3. It takes effect with the next production deployment (section 8), or a redeploy (`vercel redeploy`, as under "Internal and cron secrets"). Delete the old check, if there was one, after step 4.
4. **Verify:** the check turns **up** within two minutes and its log gains a call a minute. **Look there, not in Vercel:** the service answers `200` to an address it doesn't know. The CMS project's logs hold no `heartbeat not sent`.

**Prove the email once:** a second check, period 1 minute and grace 1 minute, pinged once from its own page (a check that was never pinged raises nothing). The email comes about two minutes later. Delete that check.

**When the email comes,** no sweep has succeeded for about ten minutes, so publishing may stand still. Sites go on serving what they have. Look in this order:

1. The CMS project's request log for `/api/cron/sweep` (the command in section 8). No records: the cron isn't running, or the project is paused; Supabase's logs (section 8) tell whether it is only the log that is missing. `500`: the lines `[cms-alert] worker.step_failed` name the step and the code. Those lines, and `heartbeat not sent` below, are in what `vercel logs` shows without `requests` and its filter.
2. `http_5xx`, `cloudflare_…` or `network` on every step: Supabase can't be reached. Its dashboard and status page say more. `57014`: a statement's time limit.
3. Only `heartbeat not sent`, while the sweeps answer `200`: the fault is between Vercel and Healthchecks.io, and the CMS is well.
4. The sweeps answer `200` and nothing says `heartbeat not sent`: someone else may have reported a failure. The check's log shows each call and where it came from. A call that isn't the sweep's means the address has leaked: replace it.

When the sweep recovers, the service says so by itself. **If the CMS is paused on purpose** (section 7), the email is expected: pause the check too.

### The Umami API key

**HOSTED.** Owner: Einar. The key with which „Tölfræði“ reads Umami: a key of the view-only Umami user `vefstjorn` ([environment.md](environment.md), sections 1 and 8; §2.3). Nothing but „Tölfræði“ depends on it. Without a working key the page says that the figures can't be read, and the rest of the editor is unaffected.

1. **Einar,** in Umami signed in as `vefstjorn` (Settings, API keys), creates a new key. He sets it as `UMAMI_API_KEY` on the Vercel project `vefstjorn`, **Production** only, **Sensitive** (Settings, Environment Variables), in place of the old one. It never passes through a session, a file or chat.
2. Einar redeploys the CMS, or an agent does on his authorization (as under "Internal and cron secrets"). A changed variable takes effect only in a new deployment.
3. **Verify:** on the new deployment, DLD's „Tölfræði“ opened afresh shows figures for each period.
4. **Einar** deletes the old key on the same page in Umami. Open the page again: the figures still show.

**If the key may have leaked,** Einar deletes it in Umami first, which cuts the CMS off at once, and then does steps 1 to 3. Whoever held it could read the figures of the websites in the team „Vefstjórn“ and nothing else.

### The Supabase secret key

**HOSTED.** Owner: Einar creates the key and enters it; a session does the rest. Last rotated on 2026-11-12. The CMS's key is the secret key named `cms_prod_2026_11`. It lives only in `SUPABASE_SECRET_KEY` on the Vercel project `vefstjorn` (production) and in Einar's `.env.production.local` for `tools/cli`. The legacy JWT keys (`anon`, `service_role`) are disabled in the `apikey` header; nothing in the Hub uses them.

1. **Einar** creates a new secret key in the Supabase dashboard (Project Settings, API Keys, Secret keys), named `cms_prod_<yyyy>_<mm>`, and sets it as `SUPABASE_SECRET_KEY` on `vefstjorn` (production) and in `.env.production.local`. Nobody else sees it.
2. Einar redeploys the CMS, or an agent does on his authorization (as above).
3. **Verify the new key is in use:** the project's API logs (Logs, or the connector's `query_logs` over `edge_logs`) show the sweep's requests every minute with the new key's prefix (`request.sb.apikey.apikey.prefix`), answering `200`, and none with the old prefix after the deployment. Publish a change on `demo`; it reaches Live.
4. **Delete the old key** in the dashboard. Both keys may be named alike (a publishable key and a secret key were both called `default`), so pick it by its prefix, in the Secret keys list. Publish once more; it reaches Live.

## 5. Suspend, reactivate, revoke

### Suspend a tenant

**HOSTED.** Owner: Einar.

Suspending stops publishing, and nothing else (§8.4). A pending request is rejected with `tenant_inactive`. **The site keeps serving its last release,** so suspending alone removes nothing.

**A compromised editor: revoke first** (below), before anything else. Then withdraw and suspend if you need to.

**To remove content too, withdraw first, wait for cleanup, then suspend.** The order matters: a suspended tenant builds no release, so a withdrawal never delivered would stay public until reactivation. (Once the withdrawing release is delivered, retention by expiry deletes what it replaced whether or not the tenant is suspended, §7.2.)

**Who presses "Taka af vef".** It needs a membership of the tenant, and a platform admin has no content access (§4.5). If Einar has no membership there, add one for this job, using `provision editor`. It's audited as `system.membership.added`. Step 5 takes it off.

```sh
pnpm --silent --filter ./tools/cli cli provision editor --email '<address>' --tenant-id '<tenant-id>' --expect-ref '<project-ref>'
```

1. In the CMS, press "Taka af vef" on each entry. Each one reaches "Tekið af vef".
2. Find the last release that still holds the content. **Several withdrawals may have gone into several releases, so use the last one.** In the console's **Requests**, find the last `unpublish`. In **Releases**, the first release created after it is the last withdrawing release. The release just before that is `<N>`. If anything else is withdrawn later, this step starts again.
3. Wait for cleanup: release `<N>` is deleted an hour after the last withdrawing release was delivered, once every active site has confirmed it, and two hours after it at most (§5.6, §7.2, retention by expiry). No housekeeping release follows since 2026-12-27. Only the current release stays public after that, so everything older has gone by then too.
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

**Verify:** it prints `tenant <tenant-id>: status active`. Publishing resumes with the next request, and the sweep builds anything that was waiting: a withdrawal, or shared state pending (automatic releases). A request rejected during the suspension stays rejected, so the editor presses "Birta" again. Publish and run the check.

### Revoke an editor

**HOSTED.** Owner: Einar.

Only Einar ends an editor's access: an editor can cancel an invitation, never a membership.

```sh
pnpm --silent --filter ./tools/cli cli provision remove-editor --email '<address>' --tenant-id '<tenant-id>' --expect-ref '<project-ref>'
```

It prints `user <address>: <user-id>`, then `membership <tenant-id>: removed; the revocation is recorded`, or `there was none` in place of `removed`. `--user-id` works in place of `--email`, and refuses an id that names nobody.

**It also keeps the person from being invited back** (decision 94): the revocation is recorded by account and by address, and no editor's invitation reaches either. Only `provision editor` (section 2, step 8) gives the access again, and clears it. An address that no account has is recorded all the same, and the command says so: `no account has the address …`. So **a mistyped address exits 0 and removes nothing:** read the `user` line.

**Use nothing else for this.** SQL as the owner records the address too. A command from before 2026-12-15 fails with `use_admin_revoke_editor` and changes nothing: bring the checkout up to date.

**Six accounts, revoked and deleted before this,** are recorded by their ids alone, because nobody knows their addresses any more. An editor could invite those addresses, which Einar has accepted (decision 94). This lists them, and should never list anyone else (an ordinary revocation has two rows, one of them with the address):

```sql
select t.slug, r.user_id, r.revoked_at from cms.revoked_editors r join cms.tenants t on t.id = r.tenant_id
where r.email is null and not exists (select 1 from cms.revoked_editors a where a.tenant_id = r.tenant_id and a.user_id = r.user_id and a.email is not null)
order by t.slug, r.revoked_at;
```

**Verify in the console, every time.** `/console/t/<tenant>`, **Audit events**, shows a new `system.membership.removed` with target `membership <user-id>`. No row means nothing was removed: check the address and run it again.

Revoking holds from the editor's next request, because RLS reads memberships each time (§8.4). An open tab's next save is refused, and the editor's unsaved text stays in the tab. The invitations that person had sent and nobody had accepted are cancelled with it. The people who accepted one stay: look at who they are (below). The Auth account stays, and so does the invitation link if it is unread (see the note under Step 8). For a person in several tenants, repeat `--tenant-id` once per tenant, and check each tenant's audit events.

### Editors' own invitations

Every editor can invite others to their own tenant, on its account page („Ritstjórar“), and cancel an invitation nobody has accepted (decision 94; architecture §4.4). Nothing here needs Einar. What he sees of it:

- **An email for each new editor,** to the alerts' address (`CMS_ALERT_EMAIL_TO`): the tenant, the new editor's name and address, who invited them and when. It is sent once. If the mail server refuses it, it isn't sent again: the server log has a line starting `[editors]`, and the console has the events.
- **The console's Audit events:** `invitation.created`, `.renewed`, `.sent`, `.send_failed`, `.cancelled` and `.accepted`, each by the person behind it and without the address, and `membership.added`, whose actor is the inviter. One added with the command is `system.membership.added`.

**Who edits a tenant now.** Owner SQL, reads only:

```sql
select t.slug, u.email, u.raw_user_meta_data ->> 'full_name' as name, (u.raw_app_meta_data ->> 'litljomi_account')::boolean as litljomi, i.email as invited_by, m.created_at
from cms.memberships m join cms.tenants t on t.id = m.tenant_id join auth.users u on u.id = m.user_id left join auth.users i on i.id = m.created_by
order by t.slug, m.created_at;
```

**„Of mörg boð hafa verið send“:** ten invitation emails in 24 hours for the tenant, resends and cancelled ones included. It passes by itself; `provision editor` isn't limited. The same words come when the last mail to that address is under a minute old.

**„Ekki er hægt að bjóða þessu netfangi“:** the person's access to that tenant was ended. If they are to have it again, Einar runs `provision editor`.

### Mark an account as Litljómi's

**HOSTED.** Owner: Einar. It changes one key of a production account's Auth metadata.

An account Litljómi controls (Einar's own, the agents') is left out of the list of editors that clients see, and an entry's history says „Litljómi“ of what it published, for as long as it edits the tenant (decision 95). This is display only: its access, its invitations and its place in the audit log are as any editor's, and an editor who tries to invite its address is told that it is an editor already.

```sh
pnpm --silent --filter ./tools/cli cli provision litljomi-account --email '<address>' --mark on --expect-ref '<project-ref>'
```

**Verify:** it prints `user <user-id>: marked as Litljómi's, and not shown to clients' editors`. `--mark off` takes the mark away. The mark is the account's, for every tenant, and an account can't set it on itself.

### Name an editor's account

**HOSTED.** Owner: Einar. It changes one key of a production account's Auth metadata.

The name an account shows in the editor: the sidebar's account entry, the start page's greeting (its first word), the account page, and the list of editors that the tenant's other editors see. An editor gives it when accepting the invitation and can change it on the account page. This sets it for an account that has none, or corrects one. It is presentation only: memberships, access and sign-in are untouched. Take the name from the person or the client, never from the address.

```sh
pnpm --silent --filter ./tools/cli cli provision editor-name --email '<address>' --name '<Full name>' --expect-ref '<project-ref>'
```

`--user-id '<user-id>'` works in place of `--email`. The name is normalised as the editor normalises it (whitespace, Unicode form; at most 80 characters, with a letter), and refused before anything is sent if it can't be one.

**Verify:** it prints `user <user-id>: name set to "<name>"`. It reads the account's metadata first and checks afterwards that every other key is as it was; if not, it fails naming the keys (the name is then written). The editor sees the name on their next page.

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

## 7. Recovering lost data

**HOSTED.** Owner: Einar, for every step that changes or reads production, unless it says otherwise. A session prepares the files, writes out each command and reads the results with him. **Nothing here is authorized by being written down:** a restore, and each statement that changes production, needs his approval at the time (`CLAUDE.md`).

**No whole-project restore into production.** That is Einar's rule of 2026-12-11, and it stands until he ends it (decision 86). If the database is lost, he decides then, with this text and its limits before him. Way 1 below, recovering from a copy, isn't under that rule.

**What is proven.** The statements and scripts below were run from this text on a local stack on 2026-12-11, for both ways of recovering, with the demo site connected, and both paths of the whole-project restore again on 2026-12-21 with decision 107's switches and records in play: retention on, a send again in the ledger, two hours past the withhold, and a restore stopped after the hold ([history.md](history.md), "What was verified"). **No part of it has been run on the hosted project.** "Measured" below means on that local stack; what the hosted project may do differently is at the end.

### What a restore does

- **Supabase backs the database up daily and keeps 7 days.** What was written since is lost: up to a day. A restore takes **every tenant** back; one tenant alone can't be restored (decision 55).
- **The files in Storage are not in it.** They stay as they are. The database holds a row for each file, and Storage finds the bytes by the row's *version*. So after a restore:
  - a file added since the backup can't be reached by anyone, though its bytes are still there (measured: 400). **Live pages lose the photos added since;**
  - a file deleted since is listed, and answers 500;
  - **a file written over since is lost under its old row.** `current.json` is written over by every release, so after a restore it can't be read, and no release can be built.
- **It undoes protections.** Removed editors, platform admins, tenant statuses, passwords, second factors, sessions and secrets in Vault go back. Measured: a removed editor was in again with an old browser session, and a password replaced for safety stopped working while the old one worked.
- **It publishes again what was taken off.** An entry withdrawn, edited or deleted for good since the backup counts as published as it was, and a request that was waiting at the backup goes out again.
- **Each site goes back to the old release by itself within about an hour, with the CMS stopped.** It asks Storage's row for `current.json`, which has rolled back. Measured: once its last answer was an hour old, the withdrawn entry, the removed name and the deleted entry were all on the site. **Deleting the old release's file doesn't prevent it:** the site keeps its own copy of every bundle it has read.
- **A release number must never be used twice.** For the same reason, a site that has read `releases/6.json` shows *that* content when a new release gets number 6. Measured: everything was withdrawn correctly in the database, release 6 was built without it, and the site showed the old release 6 with all of it.

### Which way

**A whole-project restore is the last resort.** If the database can be read, recover from a copy.

| | **1. From a copy** | **2. Whole-project restore** |
|---|---|---|
| What it is | The backup is restored into a new project, and what was lost is brought back from there | The production database is replaced, and what happened since is put right |
| Use it when | Entries, drafts or rows were lost or spoiled, by a person, a script or a migration, for one tenant or all, **and the database still answers** | The database is gone, can't be opened, or is damaged in a way that statements can't repair (Supabase's own schemas, the roles, the catalog) |
| Other tenants | Not touched | All closed until it is done, and all taken back |
| Access, secrets, withdrawals | Not touched | All undone, and made good by the steps below |
| Sites | Not touched | Held as they are; photos added since the backup are missing until path A puts them back, and for good in path B |
| Data lost | What was already lost, and what was written in those items since the backup | Every draft since the backup. Path A keeps what was published since; path B doesn't |
| Time | The copy takes Supabase some minutes or more; each batch of entries is then one statement | Half a day at least: an hour's wait for old tokens, a new password for everyone, new secrets on every site, and in path B a person comparing pages |
| Cost | The new project, while it exists | — |
| Demonstrated | Locally: an entry deleted for good, and a draft, brought back; nothing else changed | Locally, both paths |

- **An older version of an entry** needs neither: „Endurheimta“ in its history, then publish. Nor does anything in the trash.
- **A lost file can't be recovered by either.** No backup holds it.
- **Damage found late** (the database answers, but a day's work is wrong everywhere): still the first way. The copy can give back any number of entries, and what is right stays.
- **Can't tell whether the database can be repaired:** stop and ask Supabase's support before replacing it. The restore ends every chance of reading what was in it.

### The files for both ways

On Einar's Mac, in his own terminal tab, kept open to the end. The folder will hold clients' data (editors' addresses, published text, and in path A the files added since the backup), **no secret.** He has allowed that for the time of a recovery (decision 86), **on these terms:** it is an encrypted image with a password of its own, open only while it is used; no backup or cloud service copies it; and it is deleted at the end.

```sh
cd ~/litljomi-cms && git pull && umask 077 && ! ls -d ~/hub-recovery.sparsebundle ~/hub-recovery 2> /dev/null && diskutil image create blank --encrypt --size 20g --format UDSB --fs APFS --volumeName hub-recovery ~/hub-recovery.sparsebundle && tmutil addexclusion ~/hub-recovery.sparsebundle && diskutil image attach --nobrowse --mountPoint ~/hub-recovery ~/hub-recovery.sparsebundle && cd ~/hub-recovery && tmutil isexcluded ~/hub-recovery.sparsebundle && mount | grep hub-recovery && pwd
```

It asks for a new password, twice, and once more to open it. Einar keeps the password in his password manager, not in the Keychain: **without it the recovery can't go on, and with it gone nobody can read what is left.**

**Verify:** it prints `[Excluded]`, a line that says `hub-recovery` is mounted, and the folder. **If it doesn't, stop.** Nothing of a recovery is written anywhere else. Then:

```sh
cd ~/hub-recovery && mount | grep -q " on $PWD (" && export HUB=~/litljomi-cms EXPECT_URL='https://<project-ref>.supabase.co' TARGET='--project-ref <project-ref>' &&
awk '/^```/ { if (f) close(f); f = ""; s = ($0 != "```"); next } s && match($0, /^(--|#) [a-z-]+\.(sql|sh|jq): /) { split($2, n, ":"); f = n[1]; printf "" > f } { s = 0 } f { print > f }' "$HUB/docs/operations.md" && ls
```

**Verify:** `ls` shows 17 `.sql`, 10 `.sh` and 1 `.jq` file (`can.sql`, `capture.sql` and `access.sql` need the migration `20261215120000` in production, `put-back.sql` and `take-back.sql` need `20270106100000`, and `revoked.sql` has its two values typed in by hand): every block below that begins with its own name. **Until the migration `20270106100000` is applied to production, run the whole procedure from the text at `origin/production`:** `git -C "$HUB" show origin/production:docs/operations.md > operations.md`, and give `awk` that file instead of `"$HUB/docs/operations.md"`. Each `.sql` file is one statement: it does all of it or nothing. This one fills in a statement's values and runs it:

```sh
# run.sh: run.sh <file.sql> fills in a statement's values and runs it. Data goes in as base64, never as SQL.
set -euo pipefail
time='^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:]{8}(\.[0-9]+)?Z$'; id='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
check() { if grep -q "$1" "$file" && ! [[ "$2" =~ $3 ]]; then echo "FAILED: $1 has no proper value; nothing was run" >&2; exit 1; fi; }
file="$1"; out="filled-$(basename "$1")"
check '<backup-time>' "${BACKUP:-}" "$time"; check '<restore-time>' "${START:-}" "$time"; check '<operator-id>' "${OPERATOR:-}" "$id"; SERVER="${SERVER:-${START:-}}"; check '<server-time>' "$SERVER" "$time"
sed -e "s/<backup-time>/${BACKUP:-}/g" -e "s/<restore-time>/${START:-}/g" -e "s/<operator-id>/${OPERATOR:-}/g" -e "s/<server-time>/$SERVER/g" "$file" > "$out"
for name in $(grep -oE '<json:[a-z]+>' "$file" | sed -E 's/<json:(.*)>/\1/' | sort -u); do
  jq -es 'length == 1' "$name.json" > /dev/null || { echo "FAILED: $name.json is missing, empty or not JSON; nothing was run" >&2; exit 1; }
  base64 < "$name.json" | tr -d '\n' > "$name.b64"
  awk -v mark="<json:$name>" -v data="$name.b64" '{ while (i = index($0, mark)) { getline value < data; close(data)
    $0 = substr($0, 1, i - 1) value substr($0, i + length(mark)) } print }' "$out" > "$out.next" && mv "$out.next" "$out"; rm "$name.b64"
done
# $TARGET is two words on purpose. --agent no makes the CLI answer the plain array the scripts read (2.121.0;
# without it the rows come wrapped, and jq finds nothing). It isn't in --help: check the CLI's version first.
supabase db query $TARGET --agent no -o json -f "$out"
```

Set the two values that don't change. `BACKUP` is the backup's time in UTC, as the dashboard shows it; `OPERATOR` is Einar's own user id in the CMS, the name these changes get in the audit log:

```sh
export BACKUP='<yyyy-mm-ddThh:mm:ssZ>' OPERATOR='<user-id>'
```

The scripts that use Storage's API read this one. They take the secret key from `.env.production.local` by the rules of [environment.md](environment.md), section 10, and print none of it:

```sh
# storage.sh: read by the scripts that use Storage's API. The key goes to curl on standard input, never on a command line.
set -euo pipefail
ENV_FILE="${ENV_FILE:-$HOME/litljomi-cms/.env.production.local}"
eval "$(sed -n '/^env_value() {/,/^}/p' "$HUB/docs/operations.md")"
URL="$(env_value NEXT_PUBLIC_SUPABASE_URL '^https?://[a-z0-9.:]+$')"; SK="$(env_value SUPABASE_SECRET_KEY '^[A-Za-z0-9._-]+$')"
[ "$URL" = "$EXPECT_URL" ] || { echo "FAILED: the env file points at $URL, not $EXPECT_URL; nothing was sent" >&2; exit 1; }
api() { # api <method> <path> <output file> < more lines of curl's configuration
  { printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SK" "$SK"; cat
    printf 'request = "%s"\nurl = "%s/storage/v1/%s"\noutput = "%s"\npath-as-is\nsilent\nshow-error\nfail\nmax-time = 120\n' "$1" "$URL" "$2" "$3"; } | curl -q --config -
}
upload() { # upload <file> <bucket and path, encoded> <type> <cache control> <metadata as base64>
  printf 'header = "Content-Type: %s"\nheader = "Cache-Control: %s"\nheader = "x-metadata: %s"\nheader = "x-upsert: true"\ndata-binary = "@%s"\n' \
    "$3" "$4" "$5" "$1" | api POST "object/$2" /dev/null
}
hold_pointer() { # hold_pointer <tenant> <number>: a pointer that names no release, so a site refuses it and keeps its pages
  [[ $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && $2 =~ ^[1-9][0-9]{0,8}$ ]] || { echo 'FAILED: not a tenant and a number' >&2; return 1; }
  printf '{"format":1,"tenant":"%s","release":%s,"bundle":"recovery","generatedAt":"%s"}' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "pointer-$1"
  upload "pointer-$1" "delivery/$1/current.json" application/json max-age=30 "$(printf '{"recovery":"hold"}' | base64)"
}
```

**Verify:** `bash -c '. ./storage.sh && echo ready'` prints `ready`. That shows that the file holds a key, not that Storage accepts it: path A finds out in step 3, path B only when it holds the sites, in `sites.out`.

When there is a pause in the work: `cd ~ && diskutil eject ~/hub-recovery`. To go on, the `diskutil image attach` command above, `cd ~/hub-recovery`, `umask 077` and the `export` lines again. (Never an image called `recovery`: macOS has a volume of its own by that name.)

**Delete it when the recovery is accepted,** and see that it is gone:

```sh
cd ~ && diskutil eject ~/hub-recovery && rm -rf ~/hub-recovery.sparsebundle; ls -d ~/hub-recovery ~/hub-recovery.sparsebundle
```

**Verify:** both are answered with `No such file or directory`.

### Way 1. From a copy

1. **The copy.** In the Supabase dashboard: Database, Backups, "Restore to a new project" (beta in December 2026), the last backup from before the loss. It is billed as another project while it exists. **It is a second copy of production,** accounts, password hashes and Vault secrets included, without its sign-in rules. Einar turns sign-up off in it first, connects nothing to it, exposes no schema and puts none of its keys in a file. Section 1 applies to it.
2. **Find what was lost.** Reading SQL on the copy and on production, by id, type, slug and title. Write the entries' ids to `entries.json`, as `["<id>","<id>"]`.
3. **Take them from the copy:**

```sh
TARGET='--project-ref <the copy>' bash run.sh copy-out.sql | jq -r '.[0].taken' > taken.json
jq -c '.[] | [.type, .slug, .title]' taken.json
```

```sql
-- copy-out.sql: on the copy; reads only. The named entries, each with its draft as it was.
select jsonb_agg(jsonb_build_object('id', e.id, 'tenant_id', e.tenant_id, 'type', e.type, 'slug', e.slug, 'singleton', e.singleton,
         'slug_chosen', to_jsonb(e) -> 'slug_chosen', 'schema_version', d.schema_version, 'data', d.data, 'title', d.title, 'sort_at', d.sort_at))::text as taken
from cms.entries e join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
where e.id in (select x::uuid from jsonb_array_elements_text(convert_from(decode('<json:entries>', 'base64'), 'UTF8')::jsonb) x);
```

**Verify:** the list is the entries wanted, and no others.

4. **Bring them back** on production: `bash run.sh take-back.sql`. They come back with their ids, **as unpublished drafts.** An entry that still exists gets only its draft back, over the one it has.

```sql
-- take-back.sql: on production. Brings the taken entries back as unpublished drafts; an entry that is
-- still there gets only its draft back. Nothing is published, and nobody else's work is touched.
do $take$
declare
  v_operator constant uuid := '<operator-id>';
  l constant jsonb := convert_from(decode('<json:taken>', 'base64'), 'UTF8')::jsonb;
  n bigint;
begin
  create temp table t on commit drop as
    select * from jsonb_to_recordset(l) x (id uuid, tenant_id uuid, type text, slug text, slug_chosen boolean, singleton boolean, schema_version int, data jsonb, title text, sort_at timestamptz);
  select count(*) into n from t join cms.entries e on e.id = t.id where (e.tenant_id, e.type) is distinct from (t.tenant_id, t.type) or e.archived_at is not null;
  if n <> 0 then raise exception 'REFUSED: % of them are in the trash (restore them there first) or are another entry', n; end if;
  insert into cms.entries (id, tenant_id, type, slug, slug_chosen, created_by, singleton)
  select t.id, t.tenant_id, t.type, t.slug, coalesce(t.slug_chosen, false), v_operator, t.singleton from t where not exists (select 1 from cms.entries e where e.id = t.id);
  update cms.drafts d set data = t.data, schema_version = t.schema_version, title = t.title, sort_at = t.sort_at, updated_by = v_operator
  from t where d.entry_id = t.id;
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, sort_at, updated_by)
  select t.id, t.tenant_id, t.schema_version, t.data, t.title, t.sort_at, v_operator from t
  where not exists (select 1 from cms.drafts d where d.entry_id = t.id);
  insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
  select t.tenant_id, v_operator, 'system.recovery.taken_back', 'entry', t.id, '{"from": "a copy of a backup"}' from t;
end
$take$;
```

5. **The client, or Einar, reads each one in the CMS and publishes it.** One that had been deleted for good no longer has its history or its first publication date. A photo that was deleted for good is shown as missing.
6. **Delete the copy the same day,** and record both times.

For anything but entries (an editor's membership, a site's address), read the value on the copy and set it with the ordinary commands. **Stop if it would take a statement that isn't here:** Einar sees that statement first.

### Way 2. Whole-project restore

**Not before Einar has ended his rule** (the top of this section).

**The order is the protection.** The statements that matter most, the hold, have to be waiting when the restored database first answers.

- **Path A:** the old database can still be read. A *ledger* of what is published and who has access is taken first, and put back.
- **Path B:** it can't. Nothing is known but what the sites show and what people remember, so **everything stays off that isn't shown to be right.**

**Step 1. Stop the CMS, and ask every client.**

```sh
vercel project pause vefstjorn
```

The sweep's heartbeat stops with it, so its email is expected (section 4).

**Verify:** `https://vefstjorn.is` no longer shows the sign-in page, and no preview deployment of `vefstjorn` is Ready. The clients' sites are other projects and go on. **Wait 5 minutes:** a worker that was running may take that long.

Tell each client, and ask, in both paths: **what did you take off the site, change on it or delete since the backup, and whose access did you ask us to remove?** Read the alert mails since then too: a `delivery.withdrawal_unconfirmed` names something withdrawn that a site may still show.

**Step 2. Save what each site shows.** For each site, its pages' addresses, one to a line, in `<tenant>.txt`: from its sitemap, or the list in its README. A page that isn't on the list proves nothing.

```sh
bash sites.sh <tenant>-before < <tenant>.txt
```

```sh
# sites.sh: sites.sh <folder> < addresses. Saves each page into a new folder, with the release and the entries it shows.
set -euo pipefail
mkdir "$1" || { echo 'FAILED: a new folder each time' >&2; exit 1; }; n=0
while IFS= read -r url || [ -n "$url" ]; do
  n=$((n + 1)); page="$1/$n.html"; code="$(curl -sL --max-time 30 -o "$page" -w '%{http_code}' "$url" || true)"; touch "$page"
  release="$(grep -oE 'name="cms-release" content="[0-9]+"' "$page" | grep -oE '[0-9]+' | head -1 || true)"
  printf '%s\t%s\t%s\n' "${release:--}" "$code" "$url" >> "$1/pages.tsv"
  grep -oE 'data-cms-entry="[0-9a-f-]{36}" data-cms-hash="[0-9a-f]{64}"' "$page" | sed -E 's/data-cms-(entry|hash)="([^"]*)"/\2/g' | sed "s/^/${release:-0} /" >> "$1/all.txt" || true
done
newest="$(cut -f1 "$1/pages.tsv" | grep -E '^[0-9]+$' | sort -n | tail -1 || true)"; echo "${newest:-0}" > "$1/release.txt"; touch "$1/all.txt"
# Shown: on a page of the newest release. Doubtful: seen in two versions, or on a page that names no release.
awk -v n="${newest:-none}" '$1 == n { print $2, $3 }' "$1/all.txt" | sort -u > "$1/new.txt"
awk '{ if (!(($2, $3) in seen)) { seen[$2, $3] = 1; count[$2]++ } } $1 == 0 { count[$2] = 2 } END { for (e in count) if (count[e] > 1) print e }' "$1/all.txt" | sort > "$1/doubtful.txt"
grep -vFf "$1/doubtful.txt" "$1/new.txt" > "$1/shown.txt" || true; [ -s "$1/doubtful.txt" ] || cp "$1/new.txt" "$1/shown.txt"
echo "$1: $n pages; $(cut -f1 "$1/pages.tsv" | sort -n | uniq -c | awk '{ printf "%s%s on release %s", s, $1, $2; s = ", " }'); $(wc -l < "$1/doubtful.txt" | tr -d ' ') doubtful entries"
```

**Verify:** it prints how many pages are on which release. The pages needn't agree: one is made again only when somebody visits it after a publish. `pages.tsv` in the folder lists each page.

**Then the numbers,** which the hold needs: every tenant in `numbers.json`, as `{"<tenant>": <number>}`, with the highest release in its `<tenant>-before/release.txt` plus 1,000. A tenant with no site gets 100,000. A tenant that is left out isn't held. **Before Restore is pressed, see that nobody is missing:** in path A `jq -e --slurpfile l ledger.json 'keys == ([$l[0].tenants[].slug] | sort)' numbers.json` prints `true`; in path B Einar goes through the list.

**Step 3. The ledger, and the files added since the backup (path A).**

```sh
bash run.sh can.sql; bash run.sh capture.sql | jq -r '.[0].ledger' > ledger.json
jq -c '{role, running, migration, tenants: [.tenants[] | [.slug, .status]], entries: (.entries | length), files: (.assets | length)}' ledger.json
```

```sql
-- can.sql: reads only. What this role may not do, of what the statements below need. `missing` must be
-- empty and `sees_all_rows` true.
select current_user as role, (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as sees_all_rows,
  coalesce(string_agg(x.what || ' on ' || x.tbl, ', ') filter (where not has_table_privilege(x.tbl, x.what)), '') as missing
from (values ('storage.objects', 'select'), ('auth.sessions', 'delete'), ('auth.mfa_factors', 'delete'),
  ('auth.one_time_tokens', 'delete'), ('auth.users', 'update'), ('cms.memberships', 'delete'), ('cms.platform_admins', 'delete'),
  ('cms.tenants', 'update'), ('cms.publish_requests', 'update'), ('cms.releases', 'update'), ('cms.audit_log', 'insert'),
  ('cms.revoked_editors', 'insert')) x (tbl, what);
```

```sql
-- capture.sql: reads only. One JSON text: who has access, what is published, the files' rows.
-- No secret, no password, no draft's text. The published text in it is what the sites show already.
select jsonb_build_object(
  'taken_at', now(), 'role', current_user, 'since', c.since,
  'migration', (select max(version) from supabase_migrations.schema_migrations),
  'running', (select count(*) from cms.releases where status = 'building')
           + (select count(*) from cms.publish_requests where status in ('pending', 'validating')),
  'tenants', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from cms.tenants t),
  'memberships', (select coalesce(jsonb_agg(to_jsonb(m) order by m.tenant_id, m.user_id), '[]') from cms.memberships m),
  'revoked_editors', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') from cms.revoked_editors r),
  'platform_admins', (select coalesce(jsonb_agg(p.user_id order by p.user_id), '[]') from cms.platform_admins p),
  'users', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email) order by u.id), '[]') from auth.users u),
  'sites', (select coalesce(jsonb_agg(to_jsonb(s) - 'webhook_secret_ref' - 'preview_secret_ref' order by s.id), '[]') from cms.sites s),
  'entries', (select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('order_key', e.order_key::text) order by e.id), '[]') from cms.entries e),
  'drafts', (select coalesce(jsonb_agg(jsonb_build_object('entry_id', d.entry_id, 'schema_version', d.schema_version) order by d.entry_id), '[]') from cms.drafts d),
  'revisions', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') from cms.revisions r
                join cms.entries e on e.tenant_id = r.tenant_id and e.published_rev_id = r.id
                where r.committed_at > c.since),
  'requests', (select coalesce(jsonb_agg(to_jsonb(q) - 'error' order by q.requested_at, q.id), '[]') from cms.publish_requests q
               where q.status = 'committed' and q.requested_at > c.since),
  'assets', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]') from cms.assets a),
  'purged', (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from cms.purged_items p),
  'releases', (select coalesce(jsonb_agg(to_jsonb(r) order by r.tenant_id, r.number), '[]') from cms.releases r
               where r.created_at > c.since or r.cleaned_at > c.since or r.cleaned_at is null),
  'deliveries', (select coalesce(jsonb_agg(to_jsonb(d) order by d.release_id, d.site_id), '[]') from cms.site_deliveries d
                 join cms.releases r on r.id = d.release_id
                 where r.created_at > c.since or (d.live_status <> 'ok' and d.last_error ? 'withdrawals')),
  'objects', (select coalesce(jsonb_agg(to_jsonb(o) - 'path_tokens' order by o.bucket_id, o.name), '[]') from storage.objects o
              where greatest(o.created_at, o.updated_at) > c.since or (o.bucket_id = 'delivery' and o.name like '%/current.json'))
)::text as ledger
from (select timestamptz '<backup-time>' - interval '1 hour' as since) c;
```

A file added since the backup can't be reached after the restore, so it is fetched now:

```sh
bash fetch-files.sh
```

```sh
# fetch-files.sh: path A, before the restore. Every file the ledger names as new since the backup, and every pointer.
. ./storage.sh; mkdir files || { echo 'FAILED: files is there already' >&2; exit 1; }; n=0
# A name that could lead out of its folder is left out: no file of the library has one. A pointer is a tenant's own only.
good='def good: (.name | split("/") | all(. != "" and . != "." and . != "..")) and (.name | test("[[:cntrl:]]") | not)
  and (.bucket_id | IN("delivery", "media-public", "media-private"));
  def plain: if test("^[A-Za-z0-9 .,;=/+_-]+$") then . else "" end; [.tenants[].slug + "/current.json"] as $pointers |'
jq -r "$good"' .objects[] | select(good | not) | "LEFT OUT: \(.bucket_id) \(.name | @json)"' ledger.json
jq -r "$good"' .objects[] | select(good) | . as $o | [(if .bucket_id == "delivery" and ($pointers | index($o.name)) != null then "pointer" else "file" end),
  ([.bucket_id] + (.name | split("/")) | map(@uri) | join("/")), (.metadata.mimetype // "" | plain), (.metadata.cacheControl // "" | plain),
  (.user_metadata // {} | tojson | @base64), (.metadata.size | tostring)] | join("|")' ledger.json > files/list
while IFS='|' read -r kind path type cache meta size <&3; do n=$((n + 1))
  api GET "object/authenticated/$path" "files/$n" < /dev/null || { echo "FAILED: can't read $path" >&2; exit 1; }
  [ "$(wc -c < "files/$n" | tr -d ' ')" = "$size" ] || { echo "FAILED: $path is not $size bytes" >&2; exit 1; }
done 3< files/list
echo "PASSED: $n files, $(du -sh files | cut -f1)"
```

**Verify:** it ends with `PASSED`. (`LEFT OUT` names a file with a name that no file of the library can have. It is not fetched or put back, counts as one in `compare.sql`'s `file_rows`, and should be looked into. A file in `media-inbox` is listed so because the scripts take three buckets alone (`delivery`, `media-public` and `media-private`), whatever its name: it is a photo somebody sent on a request's link that no editor had taken. That is expected, and it is lost.) `missing` is empty, `sees_all_rows` is true, `role` is `postgres`, `running` is 0, and the counts are what the console last showed.

- **`missing` names something, or `sees_all_rows` is false:** a statement will fail after the restore, when it matters. Stop and ask.
- **`running` above 0:** a request was waiting, perhaps a withdrawal, or a worker was cut off. `vercel project resume vefstjorn`, wait 10 minutes for the sweep to settle it, and go back to step 1.
- **The ledger or the files can't be read, or the content itself can't be trusted:** path B. `can.sql` can't be run then, so know the way out in step 4.

**Step 4. Restore, with the hold waiting.** Note the time, and press Restore in the dashboard (Database, Backups, the chosen backup):

```sh
export START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; echo "$START"
```

Straight after, in the same tab:

```sh
bash hold.sh
```

```sh
# hold.sh: waits for the restored database, holds everything, and goes on until it is stopped with Ctrl+C.
while :; do
  if bash run.sh hold.sql > hold.out 2>&1; then echo "HELD $(date -u +%T) access and publishing"; on=1
  elif grep -q 'the hold is already on' hold.out; then on=1; else on=0; grep -hoE '(^| )REFUSED: .*' hold.out | cut -c1-120; fi
  if [ $on = 1 ]; then
    bash hold-sites.sh 2> sites.out || tail -1 sites.out
    bash run.sh hold-auth.sql > auth.out 2>&1 && echo "HELD $(date -u +%T) sessions, passwords and factors"
  fi
  sleep "${PAUSE:-1}"
done
```

```sql
-- hold.sql: the first statement after a restore. Nobody has access, and nothing is published.
do $hold$
begin
  if exists (select 1 from cms.audit_log a where a.at > timestamptz '<backup-time>' + interval '10 minutes' and a.at < timestamptz '<restore-time>') then
    raise exception 'REFUSED: this database holds events from between the backup and the restore: it is not the restored one';
  end if;
  if pg_postmaster_start_time() < timestamptz '<server-time>' then
    raise exception 'REFUSED: this server has run since %, before the restore began', to_char(pg_postmaster_start_time() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end if;
  if exists (select 1 from cms.audit_log where action = 'system.recovery.hold' and at >= timestamptz '<restore-time>') then
    raise exception 'REFUSED: the hold is already on';
  end if;
  delete from cms.memberships;
  delete from cms.platform_admins;
  update cms.tenants set status = 'suspended' where status <> 'suspended';
  -- What waited or was running at the backup doesn't go out.
  update cms.publish_requests set status = 'superseded', error = '{"code": "superseded", "reason": "restore"}'
  where status in ('pending', 'validating');
  update cms.releases set status = 'failed', error = '{"code": "stale_building", "reason": "restore"}' where status = 'building';
  -- Retention by expiry is off until the restore is done and verified (step 9.7): its claim also covers
  -- suspended tenants, and would delete what a tenant still held needs. Its rows are written down here.
  insert into cms.audit_log (actor_id, action, target_type, details)
  values ('<operator-id>', 'system.recovery.hold', 'platform',
          jsonb_build_object('retention_expiry', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', f.tenant_id) order by f.tenant_id)
                                                           from cms.feature_switches f where f.feature = 'retention_expiry'), '[]')));
  delete from cms.feature_switches where feature = 'retention_expiry';
end
$hold$;
```

```sh
# hold-sites.sh: holds the site of every tenant in numbers.json that isn't held yet, through Storage's API.
. ./storage.sh; left=0; tenants="$(jq -er 'keys[]' numbers.json)" || { echo 'FAILED: numbers.json is missing or empty' >&2; exit 1; }
for tenant in $tenants; do
  info="$URL/storage/v1/object/info/public/delivery/$tenant/current.json"
  for try in 1 2; do
    code="$(curl -s --max-time 10 -o "info-$tenant" -w '%{http_code}' "$info" || true)"
    case "$code" in 200) ;; 400|404) grep -qi 'not.found' "info-$tenant" && continue 2; left=1; continue 2 ;; *) left=1; continue 2 ;; esac
    if jq -e '.metadata == {"recovery":"hold"}' "info-$tenant" > /dev/null; then [ $try = 1 ] || echo "HELD $(date -u +%T) the site of $tenant"; continue 2; fi
    [ $try = 2 ] || hold_pointer "$tenant" "$(jq -r --arg t "$tenant" '.[$t]' numbers.json)" || true
  done; left=1
done
[ $left = 0 ]
```

```sql
-- hold-auth.sql: old sessions, links, passwords and second factors end.
do $hold$
begin
  if exists (select 1 from cms.audit_log a where a.at > timestamptz '<backup-time>' + interval '10 minutes' and a.at < timestamptz '<restore-time>') then
    raise exception 'REFUSED: this database holds events from between the backup and the restore: it is not the restored one';
  end if;
  if pg_postmaster_start_time() < timestamptz '<server-time>' then
    raise exception 'REFUSED: this server has run since %, before the restore began', to_char(pg_postmaster_start_time() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end if;
  if exists (select 1 from cms.audit_log where action = 'system.recovery.hold_auth' and at >= timestamptz '<restore-time>') then
    raise exception 'REFUSED: the hold is already on';
  end if;
  delete from auth.sessions;
  delete from auth.mfa_factors;
  delete from auth.one_time_tokens;
  update auth.users set encrypted_password = '', confirmation_token = '', recovery_token = '', email_change = '',
    email_change_token_new = '', email_change_token_current = '', reauthentication_token = '', email_change_confirm_status = 0;
  insert into cms.audit_log (actor_id, action, target_type) values ('<operator-id>', 'system.recovery.hold_auth', 'platform');
end
$hold$;
```

Access and publishing are closed first, and that statement recognises the restored database: it refuses the old one, and refuses again once it has run. Only then are the sites held, through Storage's own API, and the sessions, passwords and factors ended. If the first doesn't succeed, see below: the sites are then held by hand.

**When the dashboard says the restore is finished and `HELD` has been printed since for access, for each site and for the sessions,** stop it with Ctrl+C. (On a quiet night the old database can look like its own backup. If its server is started again before the restore, the hold closes that one first, and `HELD` is printed twice. **If the restore is then given up, production is closed:** path A's steps 6, 8 and 9 open it again: `put-files.sh` for the sites, `access.sql` and the tenants' status.)

**Verify:** `bash run.sh held.sql`. `held_at` is a time after the restore, `pointers_held` is the number of tenants that have ever published, and every other number is 0.

```sql
-- held.sql: reads only. held_at must be after the restore, pointers_held the number of tenants that have
-- published, and every other number 0.
select (select min(at) from (select max(at) as at from cms.audit_log where action in ('system.recovery.hold', 'system.recovery.hold_auth')
          and at >= timestamptz '<restore-time>' group by action having count(*) > 0) x having count(*) = 2) as held_at,
       (select count(*) from cms.audit_log where at > timestamptz '<backup-time>' + interval '10 minutes' and at < timestamptz '<restore-time>') as not_restored,
       (select count(*) from storage.objects where bucket_id = 'delivery' and name like '%/current.json'
          and user_metadata is distinct from '{"recovery": "hold"}') as pointers_not_held,
       (select count(*) from storage.objects where bucket_id = 'delivery' and name like '%/current.json'
          and user_metadata = '{"recovery": "hold"}') as pointers_held,
       (select count(*) from cms.tenants where status <> 'suspended') as tenants_active,
       (select count(*) from cms.feature_switches where feature = 'retention_expiry') as retention_on,
       (select count(*) from cms.publish_requests where status in ('pending', 'validating')) as requests_waiting,
       (select count(*) from cms.releases where status = 'building') as releases_building,
       (select count(*) from cms.memberships) as memberships,
       (select count(*) from cms.platform_admins) as platform_admins,
       (select count(*) from auth.sessions) as sessions,
       (select count(*) from auth.mfa_factors) as factors,
       (select count(*) from auth.one_time_tokens) as links,
       (select count(*) from auth.users where encrypted_password <> '') as passwords;
```

**If it isn't so, the hold isn't on. Don't go on, and don't leave it:**

- „this server has run since …“ although the dashboard says the restore is finished: the restore didn't restart the server. `export SERVER=` with the time it names, leave `START` as it is, and start the loop again.
- **The sites aren't held** (`cat sites.out`; `pointers_not_held` above 0): a tenant is missing from `numbers.json`, Storage doesn't answer yet, or the key isn't the project's any more (step 5). Put it right and start `hold.sh` again. **As long as a site isn't held, it goes back to the old release within the hour.**
- `hold-auth` fails: nobody has access as long as `hold` is on. Go on, but **not past step 8:** Einar asks Supabase how to end the sessions and passwords.
- **`hold` fails, or no statement is taken yet, although the dashboard says the restore is finished:** `hold.sh` then doesn't come to the sites, and they mustn't wait. In a second tab (the `cd`, `umask` and `export` lines again, `START` included), at once: `bash hold-sites.sh`, then `bash run.sh hold-auth.sql`. Then stop, read `hold.out`, and ask.

Run the sites again, `bash sites.sh <tenant>-held < <tenant>.txt`, now **and once more 65 minutes after the hold** (`<tenant>-hour`). Compare with step 2, page by page: `diff <tenant>-before/pages.tsv <tenant>-hour/pages.tsv`. **A page on a lower release than before** means that the site asked before the hold was on, and it shows withdrawn content. It remembers that answer for up to an hour, and other pages follow it, the hold notwithstanding (measured). **That tenant goes first,** because the first call from the CMS makes a site forget what it was told: step 5, then for this tenant alone steps 6 and 7 and its part of step 9, without waiting for step 8. (Path A's step 6 is for all tenants at once. In path B `numbers.json` names only this one; the others follow later in the same way.) A build of the site within that hour may repeat the old answer, and the call after it puts that right. Tell Einar at once. If it can't wait for that, `vercel cache dangerously-delete --tag cms` on that site's project should make its pages fail rather than show it: not tried.

**Until the second look shows nothing of the kind, there is a hurry. After it there isn't:** the sites stay as they are.

**Step 5. What the statements don't reach.** Einar, in the dashboards, before anybody gets access:

- **The API keys** (Project Settings, API Keys): the secret keys by name and prefix are only those that should exist (section 4), and the legacy keys are still disabled. **A deleted key that is back opens every tenant: delete it.** In doubt, make a new one by section 4.
- **The Auth settings and the hook,** against [environment.md](environment.md), section 2.
- **The role limits:** the query on `rolconfig` in section 8.
- **Migrations:** `supabase migration list`. One that the backup is older than is missing from the remote column: apply it with `supabase db push`, by section 8, before step 6. In path A the last one must equal the ledger's `migration`.

**Step 6. What is published. Path A:**

```sh
bash run.sh put-back.sql && bash put-files.sh && bash run.sh compare.sql
```

```sql
-- put-back.sql: path A. Puts the ledger's publication state into the restored database. All or
-- nothing. Access, tenants and sites stay closed.
do $put$
declare
  v_operator constant uuid := '<operator-id>';
  n bigint;
  l constant jsonb := convert_from(decode('<json:ledger>', 'base64'), 'UTF8')::jsonb;
begin
  if exists (select 1 from cms.tenants where status <> 'suspended') or exists (select 1 from cms.memberships) then
    raise exception 'REFUSED: the hold is not on';
  end if;
  if not exists (select 1 from auth.users where id = v_operator) then raise exception 'REFUSED: no such operator'; end if;
  if (l ->> 'running')::int is distinct from 0 or coalesce(jsonb_array_length(l -> 'entries'), 0) = 0 then
    raise exception 'REFUSED: the ledger is empty, or something was waiting or running when it was taken';
  end if;
  if exists (select 1 from cms.releases r where r.number > (select max((x ->> 'number')::int)
               from jsonb_array_elements(l -> 'releases') x where x ->> 'tenant_id' = r.tenant_id::text)) then
    raise exception 'REFUSED: the ledger is older than this database';
  end if;

  insert into cms.tenants (id, slug, name, status)
  select x.id, x.slug, x.name, 'suspended' from jsonb_populate_recordset(null::cms.tenants, l -> 'tenants') x
  on conflict (id) do nothing;
  update cms.sites s set base_url = x.base_url, revalidate_url = x.revalidate_url, preview_url = x.preview_url, active = x.active
  from jsonb_populate_recordset(null::cms.sites, l -> 'sites') x where s.id = x.id;

  -- Deleted for good since the backup: deleted again, with its tombstone.
  create temp table gone on commit drop as
    select x.* from jsonb_populate_recordset(null::cms.purged_items, l -> 'purged') x
    where not exists (select 1 from cms.purged_items p where p.tenant_id = x.tenant_id and p.id = x.id);
  insert into cms.purged_items (tenant_id, id, kind, purged_at, purged_by) select tenant_id, id, kind, purged_at, v_operator from gone;
  delete from cms.entries e using gone g where g.kind = 'entry' and e.tenant_id = g.tenant_id and e.id = g.id;
  delete from cms.assets a using gone g where g.kind = 'asset' and a.tenant_id = g.tenant_id and a.id = g.id;

  -- The library: texts, trash and public copies as they were, and files uploaded since.
  update cms.assets a set focal_x = x.focal_x, focal_y = x.focal_y, default_alt = x.default_alt, caption = x.caption,
    credit = x.credit, thumb_path = x.thumb_path, archived_at = x.archived_at, public_path = x.public_path
  from jsonb_populate_recordset(null::cms.assets, l -> 'assets') x where a.tenant_id = x.tenant_id and a.id = x.id;
  insert into cms.assets select x.* from jsonb_populate_recordset(null::cms.assets, l -> 'assets') x
  where not exists (select 1 from cms.assets a where a.id = x.id);

  -- The releases since the backup, so the next one gets a number no site has seen.
  update cms.releases r set status = x.status, bundle_path = x.bundle_path, delivered_at = x.delivered_at, next_attempt_at = x.next_attempt_at,
    public_assets = x.public_assets, cleanup_assets = x.cleanup_assets, cleaned_at = x.cleaned_at, error = x.error,
    kept_entries = x.kept_entries, expiry_alerted_sites = x.expiry_alerted_sites
  from jsonb_populate_recordset(null::cms.releases, l -> 'releases') x where r.id = x.id;
  insert into cms.releases select x.* from jsonb_populate_recordset(null::cms.releases, l -> 'releases') x
  where not exists (select 1 from cms.releases r where r.id = x.id);
  -- What a release read counts by version, and the restored versions can be lower than the newer releases
  -- recorded: a later change would read as delivered. Without the record it reads as unknown, so as pending.
  update cms.releases set inputs = null where inputs is not null;
  -- What each site was shown to hold is the backup's: emptied, so nothing reads as proven that no look has
  -- confirmed since. What the next releases prove again is said below ("The records of decision 107").
  delete from cms.site_entry_proofs;
  delete from cms.site_order_proofs;

  -- What each site was told, with the withdrawals it had not confirmed: the sweep goes on checking them.
  delete from cms.site_deliveries d using jsonb_populate_recordset(null::cms.site_deliveries, l -> 'deliveries') x
  where d.release_id = x.release_id and d.site_id = x.site_id;
  insert into cms.site_deliveries select x.* from jsonb_populate_recordset(null::cms.site_deliveries, l -> 'deliveries') x
  where exists (select 1 from cms.sites s where s.tenant_id = x.tenant_id and s.id = x.site_id);

  -- The entries: trash, order and slugs as they were, then the ones created since.
  create temp table was on commit drop as
    select x.* from jsonb_populate_recordset(null::cms.entries, l -> 'entries') x;
  -- An address stands still while a publication waits, and the backup may hold one that waited.
  alter table cms.entries disable trigger entries_check_address;
  update cms.entries e set archived_at = w.archived_at, order_key = w.order_key,
    slug = case when e.first_published_at is null then w.slug else e.slug end,
    slug_chosen = case when e.first_published_at is null then coalesce(w.slug_chosen, false) else e.slug_chosen end,
    first_published_at = coalesce(e.first_published_at, w.first_published_at), last_published_at = w.last_published_at
  from was w where e.tenant_id = w.tenant_id and e.id = w.id;
  alter table cms.entries enable trigger entries_check_address;
  create temp table published on commit drop as
    select x.* from jsonb_populate_recordset(null::cms.revisions, l -> 'revisions') x;
  insert into cms.entries (id, tenant_id, type, slug, slug_chosen, first_published_at, last_published_at, created_at, created_by, archived_at, singleton, order_key)
  select w.id, w.tenant_id, w.type, w.slug, coalesce(w.slug_chosen, false), w.first_published_at, w.last_published_at, w.created_at, w.created_by, w.archived_at, w.singleton, w.order_key
  from was w where w.first_published_at is not null and not exists (select 1 from cms.entries e where e.id = w.id);

  -- What is published: exactly what was. An entry the ledger doesn't have as published is not.
  insert into cms.revisions select p.* from published p where not exists (select 1 from cms.revisions r where r.id = p.id);
  update cms.entries e set published_rev_id = null, published_draft_version = null
  where e.published_rev_id is not null
    and not exists (select 1 from was w where w.id = e.id and w.published_rev_id = e.published_rev_id);
  update cms.entries e set published_rev_id = p.id, published_draft_version = p.draft_version
  from published p where e.tenant_id = p.tenant_id and e.id = p.entry_id and e.published_rev_id is distinct from p.id;
  -- The draft of an entry published since becomes the published text: an older one could hold what was taken out.
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, sort_at, version, updated_by)
  select p.entry_id, p.tenant_id, p.schema_version, p.data, p.title, p.sort_at, p.draft_version, p.requested_by
  from published p where not exists (select 1 from cms.drafts d where d.entry_id = p.entry_id);
  update cms.drafts d set data = p.data, schema_version = p.schema_version, title = p.title, sort_at = p.sort_at
  from published p where d.entry_id = p.entry_id and d.data is distinct from p.data;
  -- What that replaced is not kept either: the database has just copied it, as it copies every replaced draft for
  -- seven days (architecture.md, §5.5), and the backup may bring older copies of the same entries.
  delete from cms.replaced_drafts c using published p where c.entry_id = p.entry_id;
  -- One published and taken off again since: there, but empty. Its text was never in the ledger.
  insert into cms.drafts (entry_id, tenant_id, schema_version, updated_by)
  select e.id, e.tenant_id, x.schema_version, v_operator
  from jsonb_to_recordset(l -> 'drafts') x (entry_id uuid, schema_version int) join cms.entries e on e.id = x.entry_id
  where not exists (select 1 from cms.drafts d where d.entry_id = e.id);
  update cms.entries e set published_draft_version = d.version
  from published p join cms.drafts d on d.entry_id = p.entry_id where e.id = p.entry_id;

  -- The requests behind it, in the operator's name: the audit log says who did this, not who did that.
  -- A send again's trigger would refuse it while its switch is off, or date it now: the ledger's are put
  -- back as they were. Off for this statement only, inside this transaction, during the hold.
  alter table cms.publish_requests disable trigger publish_requests_redeliver;
  insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id)
  select x.id, x.tenant_id, x.entry_id, x.action, x.draft_version, v_operator, x.requested_at, 'committed',
         (select r.id from cms.revisions r where r.id = x.revision_id), x.release_id
  from jsonb_populate_recordset(null::cms.publish_requests, l -> 'requests') x
  where exists (select 1 from cms.entries e where e.tenant_id = x.tenant_id and e.id = x.entry_id)
    and not exists (select 1 from cms.publish_requests q where q.id = x.id);
  alter table cms.publish_requests enable trigger publish_requests_redeliver;
  -- One that was open at the backup was committed, or went out in a release, since.
  update cms.publish_requests q set status = 'committed', error = null, release_id = x.release_id,
    revision_id = (select r.id from cms.revisions r where r.id = x.revision_id)
  from jsonb_populate_recordset(null::cms.publish_requests, l -> 'requests') x
  where q.id = x.id and (q.status <> 'committed' or q.release_id is null);

  -- Without its last release's delivery, the sweep calls a site again and checks it, once the tenant is open. One that
  -- withdrew something keeps it, with the checks in it: the housekeeping release that follows calls the site.
  delete from cms.site_deliveries d using (select distinct on (r.tenant_id) r.id, r.tenant_id, r.number, r.public_assets
    from cms.releases r where r.status = 'delivered' order by r.tenant_id, r.number desc) last
  where d.release_id = last.id
    and not exists (select 1 from cms.publish_requests q where q.release_id = last.id and q.action = 'unpublish')
    and coalesce((select p.public_assets from cms.releases p where p.tenant_id = last.tenant_id and p.status = 'delivered'
      and p.number < last.number order by p.number desc limit 1), '{}') <@ coalesce(last.public_assets, '{}');

  -- The proof: nothing is published that was not, and nothing that was is missing.
  select count(*) into n from cms.entries e full join was w on w.id = e.id
  where e.published_rev_id is distinct from w.published_rev_id;
  if n <> 0 then raise exception 'REFUSED: % entries would not be published as they were', n; end if;
  insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
  select t.id, v_operator, 'system.recovery.put_back', 'tenant', t.id, jsonb_build_object('ledger', l ->> 'taken_at') from cms.tenants t;
end
$put$;
```

```sh
# put-files.sh: path A, after put-back.sql. Puts those files back and reads each one again. The pointers go last: they end the hold.
. ./storage.sh
for round in file pointer; do n=0; done_=0
  while IFS='|' read -r kind path type cache meta size <&3; do n=$((n + 1)); [ "$kind" = "$round" ] || continue
    if [ $kind = pointer ]; then # only where there is none, or over the hold's or the same one: never over a newer release
      code="$(curl -s --max-time 20 -o files/info -w '%{http_code}' "$URL/storage/v1/object/info/public/$path" || true)"
      case "$code" in
        200) jq -e --arg m "$meta" '.metadata == {"recovery":"hold"} or .metadata == ($m | @base64d | fromjson)' files/info > /dev/null ;;
        400|404) grep -qi 'not.found' files/info ;;
        *) false ;;
      esac || { echo "FAILED: $path ($code) is neither held nor the ledger's; left as it is" >&2; exit 1; }
    fi
    upload "files/$n" "$path" "${type:-application/octet-stream}" "${cache:-max-age=3600}" "$meta" && api GET "object/authenticated/$path" files/check < /dev/null && cmp -s files/check "files/$n" \
      || { echo "FAILED: $path. Run it again; if it fails again, stop" >&2; exit 1; }
    done_=$((done_ + 1))
  done 3< files/list; echo "put back and read again: $done_ ${round}s"
done; echo PASSED
```

```sql
-- compare.sql: reads only. The database against the ledger. Every number must be 0; new_sites is a list.
with l as (select convert_from(decode('<json:ledger>', 'base64'), 'UTF8')::jsonb as j),
e as (select x.* from l, jsonb_populate_recordset(null::cms.entries, l.j -> 'entries') x),
a as (select x.* from l, jsonb_populate_recordset(null::cms.assets, l.j -> 'assets') x),
r as (select x.* from l, jsonb_populate_recordset(null::cms.releases, l.j -> 'releases') x),
o as (select x.* from l, jsonb_populate_recordset(null::storage.objects, l.j -> 'objects') x),
g as (select x.* from l, jsonb_populate_recordset(null::cms.purged_items, l.j -> 'purged') x),
s as (select x.* from l, jsonb_populate_recordset(null::cms.sites, l.j -> 'sites') x)
select (select count(*) from cms.entries d full join e on e.id = d.id where d.published_rev_id is distinct from e.published_rev_id) as published_differently,
       (select count(*) from cms.entries d join e on e.id = d.id where (d.archived_at, d.order_key) is distinct from (e.archived_at, e.order_key)) as trash_or_order,
       (select count(*) from cms.assets d full join a on a.id = d.id
        where (d.archived_at, d.public_path, d.default_alt, d.caption, d.credit) is distinct from (a.archived_at, a.public_path, a.default_alt, a.caption, a.credit)) as files,
       (select count(*) from g where exists (select 1 from cms.entries d where d.id = g.id) or exists (select 1 from cms.assets d where d.id = g.id)) as deleted_but_back,
       (select count(*) from r left join cms.releases d on d.id = r.id and d.status = r.status and (d.cleaned_at is null) = (r.cleaned_at is null) and d.error is not distinct from r.error
          and d.kept_entries is not distinct from r.kept_entries and d.expiry_alerted_sites is not distinct from r.expiry_alerted_sites where d.id is null) as releases,
       (select count(*) from l, jsonb_populate_recordset(null::cms.publish_requests, l.j -> 'requests') x
          left join cms.publish_requests d on d.id = x.id and d.action = x.action and d.requested_at = x.requested_at
            and d.status = 'committed' and d.release_id is not distinct from x.release_id
        where d.id is null and exists (select 1 from cms.entries e where e.id = x.entry_id)) as requests,
       (select count(*) from cms.releases where inputs is not null) as release_inputs,
       (select count(*) from cms.site_entry_proofs) + (select count(*) from cms.site_order_proofs) as proofs,
       (select count(*) from o left join storage.objects d on d.bucket_id = o.bucket_id and d.name = o.name
          and d.metadata ->> 'size' = o.metadata ->> 'size' and coalesce(d.user_metadata, '{}') = coalesce(o.user_metadata, '{}') where d.id is null) as file_rows,
       (select count(*) from storage.objects d where d.bucket_id = 'delivery' and d.name like '%/current.json' and d.user_metadata ? 'recovery') as still_held,
       (select count(*) from s join cms.sites d on d.id = s.id where (d.base_url, d.revalidate_url, d.preview_url, d.active) is distinct from (s.base_url, s.revalidate_url, s.preview_url, s.active)) as sites,
       (select count(*) from l, jsonb_populate_recordset(null::cms.site_deliveries, l.j -> 'deliveries') x join cms.sites k on k.id = x.site_id
        left join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id and d.last_error is not distinct from x.last_error
        where d.release_id is null and x.release_id not in (select distinct on (tenant_id) id from cms.releases where status = 'delivered' order by tenant_id, number desc)) as deliveries,
       (select coalesce(jsonb_agg(s.base_url), '[]') from s where not exists (select 1 from cms.sites d where d.id = s.id)) as new_sites;
```

**Verify:** `put-files.sh` ends with `PASSED`, and every number of `compare.sql` is 0. `new_sites` lists sites connected since the backup: they are provisioned again in step 7. The sites are now where they were in step 2, with their photos, and each tenant's next release gets the number after its last. **A refusal changed nothing:** stop, and read the message. **A number other than 0: stop.** Don't open any tenant. Then `bash run.sh published.sql` (below) and look for what the clients named in step 1: if something they took off is still there, the withdrawal never reached the database. Write it down, and press „Taka af vef“ as soon as the tenant is open.

**The records of decision 107** ([architecture.md](architecture.md), §7.1). **Not rehearsed as a whole restore.** `put-back.sql` and `compare.sql` were tried on a local stack on 2026-12-20, on a dump restored beside the database it came from: a file came back at version 9 where the newest release had recorded 13, and afterwards no release had a record and every number was 0.

- `releases.inputs`: `put-back.sql` takes it from every release, so no version reads as delivered until each tenant's next release records it again. Where automatic releases are on, a tenant gets one release when it is opened if a file or an order is **marked as waiting**: one the put-back itself changed, or one that was marked in the backup. **What can be missed:** a change that was undone, or a move made, after the last release before the restore leaves no mark, and the site keeps the older value until the tenant's next release. Publish something in each tenant once it is open. Path B needs none of this: it puts back one backup whole, whose versions and records agree.
- `type_orders` isn't in the ledger. Its rows are the backup's, raised wherever the put-back changes an order. A number lower than before does no harm once no release's record is left to compare it with.
- `release_changes` isn't either: the rows since the backup are lost, and with no `inputs` those releases read as ones from before the record.
- `release_expiries` isn't in the ledger either: it is the evidence of a dry run, and decides nothing. Its rows since the backup are lost, so the evidence for activation 3b starts over after a restore, as 2b's does.
- **Retention by expiry is off from the hold** (`hold.sql` writes down which tenants had it and takes it out; `held.sql` counts `retention_on`, which must be 0). Its claim covers suspended tenants too, and in path B it would delete the files of a tenant still held two hours after its `withhold.sql`. **It stays off whatever happens to the restore,** and comes back only in step 9.7. While it is off, `housekeeping_off` has no effect either, so housekeeping releases come back for that time.
- `replaced_drafts` isn't in the ledger either: the copies made since the backup are lost, and the backup's come back, except those of the entries published since, which `put-back.sql` deletes. The sweep deletes each once its seven days are over, counted from when it was made.
- `entry_notes`, `type_confirmations`, `editor_visits` and `editor_seen` aren't in the ledger: notes and confirmations made since the backup are lost, a note removed since comes back, and an editor's „Breytingar frá síðustu heimsókn“ counts from the visit the backup holds. `entry_presence` and `presence_windows` are minutes old at most and correct themselves: the sweep deletes what the backup held.
- `activity` isn't in the ledger: the rows since the backup are lost, and the put-back's own changes to files and entries write rows with no person named.
- **The expiry alert after path A:** `put-back.sql` takes away the delivery of each tenant's last release, so a site whose only confirmation since an earlier outage was that one counts as still in that outage: if it goes down again before it confirms a newer release, with retention on, its first expiry email isn't sent. Retention is off until step 9.7, and each tenant's own release in step 9 gives its sites a new confirmation, so it can only happen to a site that never confirmed that release. The alert is in the log and on the release's mark either way.
- `invitation_sends` (the hardening of 2026-12-21) isn't either: the emails sent since the backup aren't counted, so for up to a day a tenant may send up to 10 more invitation emails than the limit allows. Accepted.
- **The proofs** (`site_entry_proofs`, `site_order_proofs`) are the backup's, and say what a site showed then. `put-back.sql` empties them, and `withhold.sql` does on path B, for its tenants. What isn't proven reads as unproven, never as confirmed. An order is proven again by the tenant's next release, and an entry by the next one that changes it. **On path A that next release also opens what the backup's `release_changes` name:** an entry edited or withdrawn since the backup is then looked for as it was, misses, and ends as `unconfirmed` although the site is right, until a release changes it. One first published since has no proof until then. So the record that says whether the proofs can be trusted, the second looks (section 12), starts over after a restore. Where 2b (`status_by_content`) is already on, the entries edited or first published since, and still published, are published again: in a client's tenant by the client or Einar. **Never one that was withdrawn:** its proof stays `unconfirmed`, and that is no fault of the site. Nothing is deleted from a site for want of them: a release's expiry goes by the deliveries' own checks (§7.4). `releases.proofs_opened_at` stays as it is.
- `feature_switches` is the backup's too: step 9 begins with it.

Unpublished drafts written since the backup are gone. The draft of an entry published since is now the published text. **An entry edited and then withdrawn since has its older draft back,** with whatever was taken out of it, and one first published and then withdrawn since is there but empty: tell the client before they publish either.

**Step 6. What is published. Path B:**

*a. What can be shown to be right.* List what the database counts as published, and for each site fetch the bundle of the tenant's last release (`last_delivered`), if it is still there:

```sh
bash run.sh published.sql > published.json; jq -r '.[] | [.tenant, .type, .slug, .title, .last_delivered] | @tsv' published.json
curl -sf -o bundle-<tenant>.json "$EXPECT_URL/storage/v1/object/public/delivery/<tenant>/releases/<last_delivered>.json" && jq -c --rawfile shown <tenant>-before/shown.txt -f keep.jq bundle-<tenant>.json > keep-<tenant>.json; cat keep-<tenant>.json
```

```sql
-- published.sql: reads only. What the restored database counts as published, and each tenant's last release.
select t.slug as tenant, e.type, e.slug, r.title, e.id, e.published_rev_id as revision, r.committed_at,
       (select max(x.number) from cms.releases x where x.tenant_id = t.id and x.status = 'delivered') as last_delivered,
       (select max(x.number) from cms.releases x where x.tenant_id = t.id) as last_number
from cms.entries e join cms.tenants t on t.id = e.tenant_id
join cms.revisions r on r.tenant_id = e.tenant_id and r.id = e.published_rev_id
where e.archived_at is null order by 1, 2, 3;
```

```sh
# keep.jq: the entries of a bundle that the site showed in that very version, with their revisions.
($shown | split("\n")) as $s | [.entries[][] | . as $e | select($s | index($e.id + " " + $e.contentHash)) | {($e.id): $e.revisionId}] | add // {}
```

The last command lists the entries that the site's newest pages showed in step 2 in exactly the version the database has. **They may stay, unless the client or an alert mail in step 1 named them:** take those out by hand.

*b. The rest is decided by a person.* Every other entry was withdrawn or changed since the backup, or was seen in two versions (`doubtful.txt`), or is on no page, or its bundle is gone (a tenant that has published twice since the backup). For each one, Einar or the client compares the saved page with the text in the database, and adds it only if it is the same: `{"<id>": "<revision>"}`, from `published.json`. **In doubt, leave it out.** It goes into the tenant's own `keep-<tenant>.json`. Then the lists of the tenants handled now, and no others, become one:

```sh
jq -sc add keep-<tenant>.json keep-<tenant>.json > keep.json; cat keep.json
```

*c. A number no site has seen.* **For every tenant that is handled now, also one that has never had a release here:** it may have had its first since the backup. It is the number from step 2, if that is above its `last_number` too. A tenant created since the backup is made again first (section 2, step 7) and suspended at once (section 5), and gets a number like the others. `numbers.json` now names only the tenants that are handled now. Then, for each:

```sh
bash hold-files.sh <tenant> <number>
```

```sh
# hold-files.sh: hold-files.sh <tenant> <number>. Path B. An empty bundle under a number above every one the tenant's
# sites have seen, which the next build reads first, and the hold's pointer with that number. No site follows either.
. ./storage.sh; hold_pointer "$1" "$2"
printf '{"format":1,"tenant":"%s","release":%s,"generatedAt":"%s","entries":{}}' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "bundle-$1-$2"
upload "bundle-$1-$2" "delivery/$1/releases/$2.json" application/json max-age=30 "$(printf '{}' | base64)"; echo "written: $1 $2"
```

**Verify:** a `written:` line for each tenant, and `held.sql` as before. (Once another tenant is open, its members, sessions and passwords are counted, and its pointer is no longer held. `requests_waiting` may be its own too.)

*d. Withhold everything else,* for the tenants in `numbers.json`, in one transaction. No other tenant is touched:

```sh
bash run.sh withhold.sql && bash run.sh published.sql | jq -r '.[] | [.tenant, .slug, .title] | @tsv'
```

```sql
-- withhold.sql: path B, for the tenants in numbers.json and no other. One transaction: only the entries on
-- the list stay published, every other is withdrawn, and each tenant gets a number its sites can't have seen.
do $withhold$
declare
  v_operator constant uuid := '<operator-id>';
  v_keep constant jsonb := convert_from(decode('<json:keep>', 'base64'), 'UTF8')::jsonb;
  v_numbers constant jsonb := convert_from(decode('<json:numbers>', 'base64'), 'UTF8')::jsonb;
  n bigint;
begin
  create temp table these on commit drop as select t.id, t.slug, n.value::int as number from jsonb_each_text(v_numbers) n join cms.tenants t on t.slug = n.key;
  if (select count(*) from these) <> (select count(*) from jsonb_each_text(v_numbers)) or not exists (select 1 from these) then
    raise exception 'REFUSED: numbers.json names no tenant, or one that is not here';
  end if;
  if exists (select 1 from these join cms.tenants t on t.id = these.id where t.status <> 'suspended')
     or exists (select 1 from these join cms.memberships m on m.tenant_id = these.id)
     or exists (select 1 from these join cms.publish_requests q on q.tenant_id = these.id where q.status in ('pending', 'validating'))
     or not exists (select 1 from cms.audit_log where action = 'system.recovery.hold' and at >= timestamptz '<restore-time>') then
    raise exception 'REFUSED: the hold is not on for these tenants';
  end if;
  if not exists (select 1 from auth.users where id = v_operator) then raise exception 'REFUSED: no such operator'; end if;
  select count(*) into n from jsonb_each_text(v_keep) k
  where not exists (select 1 from cms.entries e join these on these.id = e.tenant_id where e.id = k.key::uuid and e.published_rev_id = k.value::uuid);
  if n <> 0 then raise exception 'REFUSED: % of the entries to keep are not published in these tenants at that revision', n; end if;
  select count(*) into n from these where these.number <= coalesce((select max(r.number) from cms.releases r where r.tenant_id = these.id), 0);
  if n <> 0 then raise exception 'REFUSED: % tenants have a number that is not above their last', n; end if;

  -- The backup's word on what each site was shown to hold: emptied, as in path A.
  delete from cms.site_entry_proofs p using these where p.tenant_id = these.id;
  delete from cms.site_order_proofs p using these where p.tenant_id = these.id;

  insert into cms.releases (tenant_id, number, status, bundle_path, delivered_at, public_assets)
  select these.id, these.number, 'delivered', these.slug || '/releases/' || these.number || '.json', now(), '{}' from these;
  with off as (
    update cms.entries e set published_rev_id = null, published_draft_version = null
    where e.tenant_id in (select id from these) and e.published_rev_id is not null and not v_keep ? e.id::text returning e.tenant_id, e.id)
  insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, status)
  select off.tenant_id, off.id, 'unpublish', v_operator, 'committed' from off;
  -- One kept entry of each tenant goes out again, so that every tenant gets a release, and a proof.
  insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status, revision_id)
  select distinct on (e.tenant_id) e.tenant_id, e.id, 'publish', e.published_draft_version, v_operator, 'committed', e.published_rev_id
  from cms.entries e where e.tenant_id in (select id from these) and e.published_rev_id is not null order by e.tenant_id, e.last_published_at desc;
  -- What is in the trash gets its 30 days again: it may have been restored from there since.
  update cms.entries set archived_at = now() where archived_at is not null and tenant_id in (select id from these);
  update cms.assets set archived_at = now() where archived_at is not null and tenant_id in (select id from these);
end
$withhold$;
```

**Verify:** for these tenants, the list is exactly the entries that may be shown.

*e. The public photos that are gone.*

```sh
bash run.sh media.sql | bash media.sh > missing.json; cat missing.json
bash run.sh media-gone.sql
```

```sql
-- media.sql: reads only. The public address of every file the database believes is public, of tenants not open yet.
select a.id, t.slug || '/' || a.id || '/' || a.filename as path from cms.assets a join cms.tenants t on t.id = a.tenant_id
where a.public_path is not null and t.status = 'suspended' order by 2;
```

```sh
# media.sh: reads the list of media.sql, writes the ids of the files whose public copy does not answer.
set -euo pipefail
list="$(jq -er '.[] | [.id, (.path | split("/") | map(@uri) | join("/"))] | @tsv')" || { echo 'FAILED: no list' >&2; exit 1; }
printf '%s\n' "$list" | while IFS="$(printf '\t')" read -r id path; do
  code="$(curl -s -o /dev/null --max-time 20 -w '%{http_code}' -r 0-0 "$EXPECT_URL/storage/v1/object/public/media-public/$path?check=$id" || true)"
  case "$code" in 200|206) ;; 400|404|500) echo "$code $path" >&2; echo "$id" ;; *) echo "$code $path" >&2; echo STOP ;; esac
done | jq -Rnc '[inputs] | if index("STOP") then error("STOP: an answer that says nothing; try again later") else . end'
```

```sql
-- media-gone.sql: a public copy that is gone is made again by the next release that needs it.
update cms.assets a set public_path = null
where a.public_path is not null and a.id in (select x::uuid from jsonb_array_elements_text(convert_from(decode('<json:missing>', 'base64'), 'UTF8')::jsonb) x)
  and a.tenant_id in (select t.id from cms.tenants t where t.status = 'suspended')
returning a.id, a.filename;
```

**Verify:** the second command names the same files as the first. They are made again from the originals when a release needs them.

**Step 7. Secrets: new ones for every site, whether or not they were rotated.** Vault may hold a value that was replaced because it had leaked. **Not by section 3:** that reads the value in Vault and lets the site accept it again. The CMS is stopped, so nothing is lost by changing both at once. For each site, as in section 3 but with one value:

```sh
SECRET="$(openssl rand -base64 32)"
printf '%s' "$SECRET" | vercel env add CMS_WEBHOOK_SECRETS production --sensitive --force --cwd ~/vercel-link/<site-project>
(cd "$HUB" && printf '%s' "$SECRET" | pnpm --silent --filter ./tools/cli cli provision webhook-secret --site-id '<site-id>' --expect-ref '<project-ref>'); unset SECRET
```

A site with a preview secret gets a new one in the same way (section 4). A site connected since the backup is provisioned again (section 2, step 11).

- **Path A:** redeploy each site now (section 3, step 2) and see that it is Ready.
- **Path B:** redeploy it in step 9, because a build may fail while the site is held. **And the sites' addresses went back too:** `select t.slug, s.base_url, s.revalidate_url, s.preview_url, s.active from cms.sites s join cms.tenants t on t.id = s.tenant_id;` must name the address each site has today. One that doesn't is changed by SQL that Einar approves, as DLD's was on 2026-12-16 (`git show 647cb3cf:docs/plans/dld-address.md`).

**Step 8. Access, an hour after the hold at the earliest.** Until then a token from before may still be valid. Everybody's password is gone, so each person sets a new one through „Gleymt lykilorð?“, once the CMS is open.

- **Path A:** first write the people who are **not** to get access again, whom a client named in step 1, to `out.json`, as `["<tenant>: <address>"]`; `[]` if there is nobody. Then `bash run.sh access.sql && bash run.sh people.sql`, and `revoked.sql` (below) for each person in `out.json`, so that no editor can invite them back. It gives back the ledger's other memberships. `left_out` repeats the list; `invite_or_ask` lists people it left out: an account made since the backup is invited again; **one whose address has changed is Einar's to settle.** `accounts_deleted_since` are accounts that should not exist: they have no access, and Einar decides whether to delete them.
- **Path B:** Einar names each editor from memory and the clients' word, never from the database, and adds them with `provision editor --email` (section 5), **to a tenant that has been through step 6 only:** `withhold.sql` refuses one with members. **Then whoever lost their access since the backup** (step 1's question), one at a time with `bash run.sh revoked.sql`, the tenant and the address filled in: the database doesn't know of them, and an editor could invite them back.

**Invitations.** The hold cancels every open invitation, by ending its inviter's membership, and records everyone as revoked until `access.sql` or `provision editor` gives them access again. An editor sends the invitations that are still wanted.

```sql
-- revoked.sql: once for each person whose access is to stay ended: path A, those in out.json; path B, those who lost
-- it since the backup. Records the revocation, by address and, if the account is here, by account.
select api.admin_revoke_editor((select t.id from cms.tenants t where t.slug = '<tenant>'),
  (select u.id from auth.users u where u.email = lower('<address>')), '<address>') as membership_removed;
```

**Verify:** the answer is `false`, or `true` if they still had a membership. Nothing checks the address, so read it back, character by character: `select t.slug, r.email, r.user_id is not null as has_account from cms.revoked_editors r join cms.tenants t on t.id = r.tenant_id where t.slug = '<tenant>' order by r.email;`

```sql
-- access.sql: path A, an hour after the hold. The ledger's memberships, for accounts that still have the same
-- address, without those in out.json; and its revocations, so that nobody revoked since the backup can be invited.
do $access$
declare
  l constant jsonb := convert_from(decode('<json:ledger>', 'base64'), 'UTF8')::jsonb;
  v_out constant jsonb := convert_from(decode('<json:out>', 'base64'), 'UTF8')::jsonb;
  v_held timestamptz := (select max(at) from cms.audit_log where action in ('system.recovery.hold', 'system.recovery.hold_auth')
    and at >= timestamptz '<restore-time>' having count(distinct action) = 2);
  v_wrong text;
begin
  if v_held is null or v_held > now() - interval '1 hour' then raise exception 'REFUSED: it is not an hour since hold and hold-auth (%)', v_held; end if;
  if (l ->> 'taken_at')::timestamptz not between timestamptz '<backup-time>' and v_held then raise exception 'REFUSED: the ledger is not of this recovery'; end if;
  select string_agg(o, ', ') into v_wrong from jsonb_array_elements_text(v_out) o where not exists (select 1
    from jsonb_populate_recordset(null::cms.memberships, l -> 'memberships') m join cms.tenants t on t.id = m.tenant_id
    join jsonb_to_recordset(l -> 'users') x (id uuid, email text) on x.id = m.user_id where t.slug || ': ' || x.email = o);
  if v_wrong is not null then raise exception 'REFUSED: to be left out, but not in the ledger: %', v_wrong; end if;
  insert into cms.memberships select m.* from jsonb_populate_recordset(null::cms.memberships, l -> 'memberships') m
  join jsonb_to_recordset(l -> 'users') x (id uuid, email text) on x.id = m.user_id
  join auth.users u on u.id = x.id and u.email = x.email join cms.tenants t on t.id = m.tenant_id
  where not v_out ? (t.slug || ': ' || x.email)
  on conflict do nothing;
  insert into cms.revoked_editors select r.* from jsonb_populate_recordset(null::cms.revoked_editors, coalesce(l -> 'revoked_editors', '[]')) r
  join cms.tenants t on t.id = r.tenant_id
  on conflict do nothing;
end
$access$;
```

```sql
-- people.sql: reads only. Path A: who has access now, and who is not settled.
with l as (select convert_from(decode('<json:ledger>', 'base64'), 'UTF8')::jsonb as j, convert_from(decode('<json:out>', 'base64'), 'UTF8')::jsonb as out),
x as (select x.* from l, jsonb_to_recordset(l.j -> 'users') x (id uuid, email text)),
m as (select m.* from l, jsonb_populate_recordset(null::cms.memberships, l.j -> 'memberships') m)
select (select jsonb_agg(t.slug || ': ' || u.email order by t.slug, u.email) from cms.memberships c join cms.tenants t on t.id = c.tenant_id join auth.users u on u.id = c.user_id) as editors,
       (select l.out from l) as left_out,
       (select jsonb_agg(t.slug || ': ' || x.email) from l cross join m join x on x.id = m.user_id join cms.tenants t on t.id = m.tenant_id where not exists
          (select 1 from cms.memberships c where c.tenant_id = m.tenant_id and c.user_id = m.user_id) and not l.out ? (t.slug || ': ' || x.email)) as invite_or_ask,
       (select jsonb_agg(u.email) from auth.users u where not exists (select 1 from x where x.id = u.id)) as accounts_deleted_since,
       (select jsonb_agg(x.email) from l, jsonb_array_elements_text(l.j -> 'platform_admins') a join x on x.id = a::uuid) as admins_before;
```

**Verify:** `editors` (in path B: `select t.slug, u.email from cms.memberships m join cms.tenants t on t.id = m.tenant_id join auth.users u on u.id = m.user_id order by 1, 2;`) lists exactly the people who should have access. If Auth answers with a database error the first time, run the command once more: it had a connection from before.

**Step 9. Open again, one tenant at a time.**

1. **The switches of decision 107, in both paths, before the project is resumed:** the sweep's clearing away of files covers suspended tenants too. The restored database has the backup's: one turned on since is off, and **one taken back since is on again.** `retention_expiry` was taken out by the hold and stays out until 7. Read the rest, and Einar compares them with what he has activated and puts them right before any tenant is opened:

   ```sql
   select f.feature, coalesce(t.slug, 'all tenants') as tenant, f.created_at from cms.feature_switches f left join cms.tenants t on t.id = f.tenant_id order by 1, 2;
   ```
2. `vercel project resume vefstjorn`. Every tenant is still suspended, so nothing is published; the sweep only clears away files that were due. **Verify:** it answers 200 each minute, and sign-in works ([environment.md](environment.md), section 4).
3. **Einar's platform-admin row and second factor,** by section 6, "Add a platform admin". All factors were removed. Enrol straight after signing in.
4. **`demo` first.** `provision tenant-status --status active` (section 5). Path A: the sweep calls the site with the last release again and checks it, or, if that release withdrew something, builds the next one, which does the same; where automatic releases are on and the put-back marked something as waiting (a move or a file's details since the backup), it builds a new release at once instead. Path B: a release is built within a minute, with the number after the one in step 6c. Then publish an entry and run the check in section 1.
5. **Only then each client that was active before** (the ledger's `tenants`; in path B, Einar's word). **In path B a tenant isn't opened until its list in step 6 is done,** and `bash run.sh tenants.sql` shows its number from `numbers.json` as `last_number`: at that moment its site loses everything that isn't on the list. Redeploy its site as soon as its release is delivered. Until then the CMS's call to it is refused, and it is tried again by itself. A tenant with nothing published stays held until its next publish.
6. **What each site shows, against its release.** `<N>` is the tenant's `last_number` in `tenants.sql`:

```sh
bash run.sh tenants.sql | jq -c '.[]'
bash sites.sh <tenant>-open < <tenant>.txt && bash check-site.sh <tenant> <tenant>-open <N>
```

```sql
-- tenants.sql: reads only. Each tenant, whether it is open, and its last release number.
select t.slug as tenant, t.status, (select max(r.number) from cms.releases r where r.tenant_id = t.id) as last_number,
  (select count(*) from cms.entries e where e.tenant_id = t.id and e.published_rev_id is not null) as published
from cms.tenants t order by 1;
```

```sh
# check-site.sh: check-site.sh <tenant> <folder of sites.sh> <release>. Whether a site shows that release and nothing else.
set -euo pipefail
bundle="$2/bundle.json"; curl -sf --max-time 30 -o "$bundle" "$EXPECT_URL/storage/v1/object/public/delivery/$1/releases/$3.json" || { echo "FAILED: release $3 of $1 can't be read; nothing was compared" >&2; exit 1; }
jq -e --arg t "$1" --argjson n "$3" '.tenant == $t and .release == $n' "$bundle" > /dev/null || { echo 'FAILED: that is another release' >&2; exit 1; }
older="$(awk -F '\t' -v n="$3" '$1 != "-" && $1 != n' "$2/pages.tsv")"; down="$(awk -F '\t' '($2 != 200 && $2 != 404) || ($2 == 200 && $1 == "-")' "$2/pages.tsv")"
strays="$(jq -r --rawfile all "$2/all.txt" '[.entries[][] | .id + " " + .contentHash] as $ok | $all | split("\n")[] | select(. != "") | split(" ") as [$release, $id, $hash]
  | select(($ok | index($id + " " + $hash)) == null) | "a page on release \($release) shows \($id), which release \('"$3"') does not hold so"' "$bundle")"
seen="$(awk -F '\t' -v n="$3" '$1 == n' "$2/pages.tsv" | wc -l | tr -d ' ')"; printf '%s\n' "$older" "$down" "$strays" | grep . || true
if [ ! -s "$2/all.txt" ] && jq -e '[.entries[][]] | length > 0' "$bundle" > /dev/null; then echo 'FAILED: no page shows any entry' >&2; exit 1; fi
if [ -z "$older$down$strays" ] && [ "$seen" -gt 0 ]; then echo "PASSED: $seen pages on release $3, $(wc -l < "$2/all.txt" | tr -d ' ') markers compared"; else echo "FAILED: $seen pages on release $3" >&2; exit 1; fi
```

**Verify:** the last line begins with `PASSED`. **Anything else names a page that shows what it shouldn't, or couldn't be compared.** Run both again into a new folder, `<tenant>-open2`; if it still doesn't pass, stop. In path B also open each withdrawn entry's own page: it answers 404. Look at them yourself, because the CMS can't prove these withdrawals: it has no record of where the pages were. **Expect** „not confirmed“ for them, retries for a day, and one alert email for each site (`delivery.withdrawal_unconfirmed`).

7. **Retention by expiry, last.** Only when every tenant that is to be open is open, each has delivered a release of its own since (`tenants.sql`), `check-site.sh` has passed for each, and in path A `compare.sql` gave 0 everywhere. **If the restore isn't finished, it stays off,** and so it does if the restore is given up after the hold reached the database that stays (step 4), until that database is opened again through steps 6, 8 and 9: then this step puts it back. Einar compares what `hold.sql` wrote down with what he has activated since; the database's owner puts back what it wrote down, and then, by hand, any row he has activated since the backup:

   ```sh
   bash run.sh retention-back.sql
   ```

   ```sql
   -- retention-back.sql: the rows of retention_expiry that the hold took out, back as they were.
   insert into cms.feature_switches (feature, tenant_id)
   select 'retention_expiry', (x ->> 'tenant_id')::uuid
   from cms.audit_log a, jsonb_array_elements(a.details -> 'retention_expiry') x
   where a.action = 'system.recovery.hold' and a.at >= timestamptz '<restore-time>'
   on conflict do nothing
   returning feature, tenant_id;
   ```

   **Expect,** in path B: the backup's last release of each tenant is deleted at once by its deadline, with one `release.expired_unsettled` for each site, because its successor's withdrawals can't be confirmed (step 6), so no site settles it. In path A, replaced releases go by the rule as usual.

**Step 10. Afterwards.**

- **Path B:** what was deleted for good since the backup is back as drafts and files. Einar and the clients delete it again from the trash, which works once the old releases have been cleaned, after one to two hours. **A withdrawn or edited entry's draft is the old text,** with whatever was taken out of it: tell the client before they publish it.
- Tell each client what was lost. Record in [history.md](history.md) the time of the backup, of the hold, and of each tenant's opening.
- **Delete the image** (above), and record that it is gone.

### When to stop

Stop, leave the hold on and ask Einar, when:

- a statement says `REFUSED`, a number that should be 0 isn't, or a command ends in a way this text doesn't describe;
- `held.sql` can't be made to say that the hold is on;
- a site shows something that was withdrawn, at any time after the hold;
- the list of people with access can't be confirmed.

**The hold is safe to leave on,** once `held.sql` says it is on and the second look in step 4 found nothing. Measured over two simulated hours and a restart: every page a site had rendered stayed as it was. A page never rendered before fails, a new build of the site may fail, and editors can't work.

### What isn't known

**Hosted behaviour that a local stack can't show:**

- **How long the sites are exposed.** Locally they were held within about a second of the database answering. On the hosted project it depends on when Supabase's management API takes statements again, compared with Storage. A site asks only when its last answer is an hour old, so most would miss a gap of minutes. Not all: step 4 looks for one that didn't, and the way out was measured in both paths. (A server that has already read a newer release refuses an older one, but each server knows only what it has read itself.)
- How long a restore takes, whether it restarts the server, and whether it changes the project's API keys, Auth settings or roles. Steps 4 and 5 check each.
- Whether the hosted `postgres` role may write Auth's tables as the local one may (`can.sql` asks, while the database can be read), and how large a statement the management API takes. A ledger of a few hundred entries is about 1 MB.
- **The statements were run through the CLI's connection to a local database,** not through the management API that `--project-ref` uses, and which Supabase calls experimental. Storage was the local stack's (1.82.1), without the CDN.
- **Nothing here writes Storage's tables:** Supabase asks that they be treated as read-only, and `held.sql` and `compare.sql` only read them.
- Vercel's cache and several servers at once. Locally it was one server with its cache on disk.

**Limits that stay** (decision 86: they are accepted, not work to do):

- **No copy of the ledger or of clients' data is kept outside Supabase.** If the database is lost and can't be read, up to a day is lost, and what was withdrawn or who was removed in that day is known only from people and from what the sites still show.
- **Nothing on a site refuses a release that has rolled back,** except a server that has read a newer one. The hold is what protects it.
- Supabase's own restore has never been tried.
- A file that can't be fetched before the restore, or is added after that, is lost.
- In path B, **a withdrawal nobody remembers is caught only by the comparison with the site.** A page that wasn't on the list, or a type with no page, rests on a person.
- The audit log since the backup is lost. Path A records the requests in the operator's name.
- Files deleted since the backup keep a row that answers 500. It is harmless. A file put back has a new creation date in Storage, and nobody as its owner. Only the sweep that removes unregistered originals goes by the date, and then a day later.
- Nothing here recovers a lost file.

## 8. Advance `production`

**HOSTED.** A deploy needs Einar's authorization: for itself, or as part of a scope he has approved (`CLAUDE.md`). Then Einar, or the session that does the authorized work, runs `supabase db push` and the push to `production`, in this order, with nothing in between.

**The rule.** Migrations and `production` advance together. `supabase db push` first, the push to `production` straight after. Merging to `main` deploys nothing. Only the `production` branch does ([environment.md](environment.md), section 7).

**The release commit** is the newest merge of a pull request on `main`, which is what this prints:

```sh
git fetch origin
git log -1 --merges --first-parent --format='%H %s' origin/main
```

`<release>` below is that commit, in full. Check that it is the merge you mean to release, and that what `main` has after it is only documentation (`git diff --name-only '<release>' origin/main`). That isn't part of the release and waits for the next one. Anything else after it: stop, and find out how it got there.

**Before you start, read what's going out: everything since `production`, not only the last pull request.** Each pull request in the list has its review where one was called for, its browser checks and its approved look, and the authorization covers them all. If it doesn't cover one of them, ask. A migration that drops a function the old worker calls breaks the sweep until the new worker is live. Migrations are additive and forward-only (§8.4).

```sh
git log --first-parent --oneline 'origin/production..<release>'
git diff --name-only origin/production '<release>' -- supabase/migrations
git diff --name-only origin/production '<release>' -- supabase/migrations | xargs grep -inE '^[[:space:]]*drop[[:space:]]+(function|view|table)'
```

The second line lists the migrations, and the third what they drop. Each drop in the list needs a look. If no migration is listed, the third prints nothing and `db push` has nothing to do.

**What to look for in a migration:**

- **A drop of something deployed code uses, a view that loses a column, or a changed signature: stop.** It breaks the additive rule. Add the new object, deploy the code that uses it, and drop the old one in a later deploy.
- **A new limit on existing columns:** rows already over it block the migration or stay unvalidated. Count them first, read-only, in the SQL editor: names and counts, no content.

**Rehearsing a migration as an upgrade** (run in full from this text on 2026-12-11, for #157). CI only ever applies migrations to an empty database, so this is the only test of what production will go through. **Once for a release, on the branch that will be released,** with every migration in it (decision 115). A migration that changes afterwards, or one that comes in with `main`, is rehearsed again. On a slot you hold:

1. Check out `origin/production`, `pnpm install`, `pnpm db:reset`. The database now has exactly production's migrations.
2. Put rows in it with that code: the seeds (`pnpm seed:local`) and, through the integration or browser tests, a file, a published entry and a delivered release. Note the counts.
3. Check out the branch and apply only its new migrations, **without a reset**: `node tools/stack/supabase.ts migration up`. It should list exactly the new files. Note the time and any lock wait.
4. **The old code on the new database,** as between `db push` and the deploy: check out `origin/production` again, leave the database alone, and have it save a draft, publish, and build a release.
5. **The new code on the upgraded database:** check out the branch, and run the integration tests that publish and deliver. Before the tests run, check that every row of step 2 is still there and the old release still reads.
6. Then `pnpm db:reset` and the full suites on the branch (§8.4). The browser suite's one full run is GitHub's, on the same commit ([working.md](working.md), "Testing"); only its fallback, the local run, needs the slots. The suites can follow one another on the stack without another reset.

Restart the stack between checkouts if `supabase/templates/` or `config.toml` differ.

**Confirm the link.** Einar's `supabase login` and `supabase link --project-ref <project-ref>` are already done; he types the database password only at the CLI's prompt. The next command must print the production project's reference:

```sh
cat supabase/.temp/project-ref
```

**CI on what you will push** (decision 98). The pull request's own run is enough when the release commit holds exactly the files that run tested. Three things show it:

1. **A run that passed.** A `pull_request` run of the branch's last commit, with `conclusion` `success`:

   ```sh
   gh run list --workflow ci --commit "$(git rev-parse '<release>^2')" --event pull_request --json databaseId,status,conclusion
   gh run view <run> --json jobs --jq '.jobs[] | .name + " " + .conclusion'
   ```

2. **It tested the files you release.** GitHub doesn't test the branch itself but a trial merge of it into its base, and the run's `changes` job prints which commit that base was. When the branch already held that commit, the trial merge and the branch are the same files; and when the real merge changed nothing either, so is the release. Read the base from that very run, then both commands must succeed, and it prints `same files`:

   ```sh
   gh run view <run> --log | grep -oE 'base=[0-9a-f]{40} '
   git merge-base --is-ancestor '<base>' '<release>^2' && git diff --quiet '<release>^2' '<release>' && echo 'same files'
   ```

3. **The database suite, for everything since `production`.** That run's `database` job is `success`: it tested all the files, so also what was merged earlier and not deployed. A job that was `skipped` is enough only when this lists nothing but `.md`, `.css` and `apps/cms/public/fonts/` files. Then `production`'s own files were checked with the database, and nothing since can reach it:

   ```sh
   git diff --name-only --no-renames origin/production '<release>'
   ```

**If any of the three fails or is in doubt, `main`'s own run decides instead:** when `main` had moved and the branch didn't hold it, say, when the log names no base, or when the pull request wasn't merged with a merge commit. Then wait for the run of the release commit itself, whose `event` is `push` or `workflow_dispatch`:

```sh
gh run list --workflow ci --commit '<release>' --json databaseId,event,status,conclusion
```

It must end in `success`, and point 3 holds for its `database` job too. Where that job was skipped and may not be, or the commit has no run, start a full one, `gh workflow run ci --ref main`. That run tests `main` as it is then, so the commit it ran on (`headSha`) becomes `<release>` from here on, documentation included. If that brings anything but documentation, start this section again.

**`main`'s run goes on as a second safeguard,** and a deploy that has the evidence above doesn't wait for it. But nothing is deployed while a failed run on `main` is unexplained: `gh run list --workflow ci --branch main --limit 5`. Who watches it, and what a failure asks for, is in [working.md](working.md), "Merging".

**The two pushes.**

```sh
supabase db push --dry-run
supabase db push            # a session without a terminal: supabase db push --yes
supabase migration list
git push origin '<release>:refs/heads/production'
```

`supabase db push` lists what it will apply and asks to confirm; a session that runs it without a terminal passes `--yes`, after `supabase db push --dry-run` listed exactly the files read above. **Run each command on its own and read its result before the next:** never pipe `db push` through `tail`, `head` or `grep`, and never chain the `production` push after it with `;`. A pipe reports the last command's exit status, so a failed push looks like success ([history.md](history.md), 2026-12-04). Push `production` only when `db push` exited 0 and printed `Finished supabase db push.`, and `supabase migration list` shows the new version in both columns. A prompt for consent, or any other stop, is a failure. If `db push` fails, stop: don't push `production`, and report. One failure is the exception: a migration that fails on a lock timeout (`canceling statement due to lock timeout`) changed nothing, so run `supabase db push` again. Never `supabase config push` ([environment.md](environment.md), section 1).

Never force the push to `production`. It must be a fast-forward. **Write the commit out in the refspec, as above.** From a variable in zsh it must be `"${SHA}:refs/heads/production"`: in `"$SHA:refs/…"` zsh reads `:r` as a modifier, and the push fails.

**A deploy in the presentation lane** ([working.md](working.md)): when every commit between `origin/production` and the release commit is in the lane (a merged lane pull request whose look Einar approved, or documentation only), and so no migration goes out, the check is only this: the wait below says `LIVE` for `vefstjorn`, and the changed screens open and look right on `demo`. Every other deploy has the checks below.

**Verify. Wait for the deployments, by commit.** Run this whole, straight after the push, with ten minutes as the tool's own limit. A call to Vercel can stall for minutes without a word (seen on 2026-12-16), so each has a short limit and is made again. It finds each project's deployment of the commit, waits until it has finished, and checks that the public address serves it. It ends as soon as they have, normally within a minute of the push:

```sh
SHA='<release>'; SCOPE=einsi69420-1159s-projects
for pair in vefstjorn:vefstjorn.is vefstjorn-demo:demo.vefstjorn.is; do
  project="${pair%%:*}"; host="${pair#*:}"; url=''; state='NOT READY'
  for try in $(seq 8); do
    url="$(timeout 10 vercel api "/v6/deployments?projectId=${project}&sha=${SHA}&target=production&limit=1" --scope "$SCOPE" 2>/dev/null | jq -r '.deployments[0].url // empty')"
    [ -n "$url" ] && break
    sleep 2
  done
  if [ -z "$url" ]; then echo "$project: NO DEPLOYMENT of $SHA"; continue; fi
  for try in $(seq 6); do
    timeout 25 vercel inspect "https://$url" --wait --timeout 20s --scope "$SCOPE" >/dev/null 2>&1 && state='READY' && break
  done
  if [ "$state" != 'READY' ]; then echo "$project: NOT READY $url"; continue; fi
  for try in $(seq 3); do
    live="$(timeout 15 vercel inspect "https://$host" --json --scope "$SCOPE" 2>/dev/null | jq -r '.url // empty')"
    [ "$live" = "$url" ] && break
  done
  if [ "$live" = "$url" ]; then echo "$project: LIVE $url"; else echo "$project: READY, NOT LIVE $url ($host serves ${live:-unknown})"; fi
done
```

**Only `LIVE` is success,** and `vefstjorn` must say it.

- **`NO DEPLOYMENT`:** Vercel showed none of this commit in some 20 s or more; they normally appear within five. Look in Vercel. It can leave a project out when nothing it is built from changed, and the last deployment then stays in place. It can also record one and cancel it, which reads `NOT READY`. Either is right for `vefstjorn-demo` when the release didn't touch what it is built from, and for `vefstjorn` only when the release changed nothing but documentation, tests or tools.
- **`NOT READY`:** the build failed, was cancelled, or took over two minutes (the longest until now took one). If it is still building, run it again. `vercel inspect '<deployment-url>' --logs` shows the build. The old deployment goes on serving.
- **`READY, NOT LIVE`:** run it once more. If it stays, the project was rolled back and new deployments don't go live by themselves ("Rolling back", below).

Don't write another wait in its place. `vercel ls` has made several run on for minutes after the release was live: in a pipe it gives only addresses on standard output, without a status, and its `--meta` filter lists every deployment while none matches, so the old release passes for the new one. `vercel inspect` piped into `head` goes on running for some 20 s. And a fixed `sleep` is either too long or too short.

The editor timeout took effect. In the SQL editor, `rolconfig` must contain `statement_timeout=3s`:

```sql
select rolconfig from pg_roles where rolname = 'authenticated';
```

If it doesn't, set it by hand with these two statements, each on its own, and check again. If the `alter role` is refused, stop and report.

```sql
alter role authenticated set statement_timeout = '3s';
notify pgrst, 'reload config';
```

If the deploy brought a migration, read the project's security advisor ([environment.md](environment.md), section 5). Only the accepted notices listed there are expected; report any other.

The sweep runs each minute. **First evidence, Vercel:** the CMS project's request log shows `/api/cron/sweep` answering `200` each minute, from the new deployment. That shows the cron reached the deployment you pushed and it answered. Do the other checks first: the first minutes after the push reach the log meanwhile.

```sh
vercel logs requests --scope einsi69420-1159s-projects --project vefstjorn --since 10m --query 'requestPath:"/api/cron/sweep"'
```

Expect about one record a minute, newest first, each with status 200 (`httpStatus`). A single missing minute is no fault. `requestHostname` names the deployment that answered: the old one before the new one went live, and often for one more record just after. From the next minute on, every record must name the address the wait above printed after `LIVE`. **Wait until there are such records:** without them this shows nothing about the new deployment. They normally start within a minute and a half of its going live. If there are none after three minutes, read Supabase's logs as below, and report. `--json` shows every field; without a terminal the output is JSON anyway. Its `edgeNetworkRegion` is `iad1` because Vercel's cron calls enter in Washington; the sweep itself runs in Dublin (`functionRegion`, in `vercel logs function-invocations` with the same filter).

**Don't leave out `requests`.** `vercel logs` alone reads another source, which holds only the lines our code prints, so empty is normal there. It is still the place to look for `[cms-alert]` errors.

**When the `requests` source itself returns nothing** (on 2026-12-15 Vercel's logs held no records at all for an hour, before the deploy and after it; which source that was isn't recorded), **Supabase's API logs are the other evidence.** Read them with the Supabase connector's log query, from shortly before the push:

```sql
select toStartOfMinute(timestamp) as minute,
       countIf(event_message like '%rpc/worker_%' and event_message like '%| 2__ |%') as ok,
       countIf(event_message like '%rpc/worker_%' and event_message not like '%| 2__ |%') as not_ok
from logs where source = 'edge_logs' group by minute order by minute
```

Each minute should show the sweep's `worker_*` calls (about eight) with `not_ok` at 0, after the push as before it. Every `2xx` counts as ok: a function that returns nothing answers `204`, as `worker_finish_release` does when a release is finished. A publish and a preview call `worker_*` functions too, so read the path of anything in `not_ok` before blaming the sweep. A clean count shows that a sweep ran its steps against the database each minute and they succeeded. It doesn't show which deployment ran them, nor that the heartbeat was sent (Healthchecks.io, Einar's; "The sweep's heartbeat" below).

If the sweep fails for more than a minute or two, or at all after both are Ready, stop and report.

`https://vefstjorn.is/login`, `https://demo.vefstjorn.is/events` and the clients' sites answer `200`.

**Then check what the deploy changed.** More than one row can apply. When in doubt, publish:

| What changed | Check, signed in as the agents' account |
|---|---|
| Migrations, the worker or anything else on the way from "Birta" to the site, the schema or rich-text packages, regions, Next.js, secrets | Publish **and** unpublish an entry on `demo`, and run the check in section 1 for both |
| The SDK or the demo site | The same, and "Forskoða" on a `demo` draft |
| The editor's interface, sign-in or sessions | Open the changed screens on `demo` |
| A client's module | Open the pages of that client it touches. Never publish there as a test ([environment.md](environment.md), section 1) |
| „Tölfræði“ (its page, route, loader or view), or `UMAMI_*` | Open DLD's „Tölfræði“ and choose each period: it only reads. `/t/demo/analytics` answers 404 |
| Only documentation, tests or tools | Nothing more |

When deploys follow each other within minutes, one check after the last covers them all. Name what was checked in the report or the pull request; there is no log to fill in.

A client site in its own repository (DLD's, LABAK's, TORT's) isn't affected: it deploys from its own repository's main branch.

### Rolling back

**HOSTED.** A rollback, and the promotion that ends it, need Einar's authorization, as every change of what production serves (`CLAUDE.md`). The session puts the target, the checks below and its recommendation to him in one message, then runs it on his word. The commands are Vercel's documented ones (read 2026-12-16). They haven't been run on the Hub yet.

**What it is.** Vercel's Instant Rollback points the project's address at an earlier production deployment, within seconds and without a build. **The database stays as it is, and the `production` branch doesn't move:** it is never forced back. After a rollback to code from before migration `20261230111000_replaced_drafts`, nothing deletes expired replaced drafts: they are hidden at seven days, but stay stored until the newer code's sweep runs again. After one to code from before migration `20270106100000_chosen_address`, an address an editor chose stays as it is and there is no control for it: no save moves it, and each save whose title no longer fits it writes `auto slug failed: P0001` to the log, which is harmless. Nobody is told, and „Birta“ publishes at the chosen address; the control is back with the newer code. After one to code from before migration `20270102100000_timed_withdrawal`, **no time set for an entry to leave the site fires** until the newer code is back, and then the late ones do: list what waits before the rollback (section 12, "Withdrawal at a chosen time"). After one to code from before migration `20270101100000_people`, the same goes for who had an entry open and what an editor had just asked of it at that moment (`entry_presence`, `presence_windows`): nothing shows them, and nothing deletes them until the newer code is back. When the fault can be corrected about as fast, or the target fails a check below, correct it forward with an ordinary release instead.

**1. Choose the target.** Each line is an address, its commit and when it was made, newest first. The faulty one is normally the first, and the target the one after it:

```sh
vercel api '/v6/deployments?projectId=vefstjorn&target=production&rollbackCandidate=true&limit=10' --scope einsi69420-1159s-projects 2>/dev/null | jq -r '.deployments[] | [.url, .meta.githubCommitSha, (.createdAt / 1000 | todate)] | @tsv'
```

Vercel keeps a production deployment for 30 days, and the latest ones longer.

**2. Check that it can run today.** `<target>` is its commit:

```sh
git log --first-parent --oneline '<target>..origin/production'
git diff --name-only '<target>' origin/production -- supabase/migrations
git diff --stat '<target>' origin/production -- modules packages/schema packages/rich-text
```

- **Never further back than the cleanup's first release** (`46b40e12`; decisions 107 and 109; #255, migration `20261227110000_selection_without_audit`) once its second migration, `20261227120000_audit_log_grant`, is in production. Code from before #255 asks the sweep's selection `worker_tenants_to_release_v2`, or before stage 4a `worker_tenants_to_release`, and that migration dropped both, with the grant on the audit log that they read. On that database such code's sweep fails `tenants_to_release` every minute and builds nothing: no request the fast path missed, no housekeeping release, no retry of a failed build. The repair release for code from before stage 3a (below) was in `worker_tenants_to_release` and went with it. There is no way around this floor: correct forward instead.
- **The database.** Without migrations in between it is the one the target knew. With one, only the release just before it has been rehearsed on the newer database (step 4 of the rehearsal above). Further back, read each migration against the target's code, and tell Einar that it is untested. Never undo a migration to fit a rollback.
- **What is stored.** The target refuses to publish a draft written at a newer version of its type (`draft_schema_ahead`), and may not know a new field, kind of content or client's module. If anything of the kind came in between, name what its editors would meet.
- **Retention by expiry** (decision 107), once the switch `retention_expiry` is on for any tenant. The release before the latest may then be deleted.
  - **Never further back than stage 3a's code** (`93b63d02`, migration `20261220150000_retention_expiry`) while the switch is on or has been: that code asks what was kept of a deleted release.
  - **If it has to be,** and only until migration `20261227120000_audit_log_grant` is in production (the floor above), code from before stage 3a's (stage 1 `56fa264b`, 2a `5ed721d7`) recovers by itself: the database lists each tenant whose latest release's predecessor was deleted, and that code's sweep builds one release for it within a minute (migration `20261221104000_rollback_release`). The new release changes no content; its predecessor is the latest, whose bundle exists, so the retries and checks that needed the deleted one go on against it. **No publication is needed.** What can't be undone: a publish that was never confirmed on a site before reads „Ekki staðfest á vef“ until it is published again. Tried locally on 2026-12-21 with both targets, after real deletions in four cases (a site unsettled at the deadline, a check of an entry from before its site, a site connected later, a proof waiting): the first sweep failed no step and built one release per tenant, the checks and proofs were confirmed against it, nothing was newly confirmed for the latest release, and the next sweep built nothing. Without the migration every sweep failed `delivery_retry` and `entry_checks` (`storage_400`), as before.
  - Before the rollback, list whom it concerns. It only reads; each row is one release the sweep will build. It names active tenants only, as the sweep builds only for them: during a restore it says nothing until tenants are open.

  ```sql
  select t.slug, r.number as latest, p.number as deleted
  from cms.tenants t
  cross join lateral (select * from cms.releases x where x.tenant_id = t.id and x.status = 'delivered' order by x.number desc limit 1) r
  cross join lateral (select * from cms.releases x where x.tenant_id = t.id and x.status = 'delivered' and x.number < r.number order by x.number desc limit 1) p
  where t.status = 'active' and (p.cleaned_at is not null or p.cleanup_claimed_at is not null or p.kept_entries is not null);
  ```

- **„Send again“** (decision 107; migration `20261220170200_send_again`). Code from before it doesn't know the action `redeliver`. Since migration `20261227120000_audit_log_grant` is in production, all such code is older than the floor above, so this applies only to a rollback made before it. No such request can exist before the switch `send_again` is on for a tenant. Once it has been, look before the rollback:

  ```sql
  select q.status, q.release_id is null as unreleased, count(*)
  from cms.publish_requests q
  where q.action = 'redeliver'
    and (q.status in ('pending', 'validating')
         or (q.status = 'committed' and not exists (select 1 from cms.publish_requests n
                                                    where n.tenant_id = q.tenant_id and n.entry_id = q.entry_id and n.requested_at > q.requested_at)))
  group by 1, 2;
  ```

  - **`pending` or `validating`:** wait a minute for the sweep. Left waiting, it commits nothing: the database refuses the old worker's commit, and after its five attempts, about 25 minutes, it ends `failed` with one alert. The entry stays published as it was, and publishing works meanwhile. Tried locally on 2026-12-20 with stage 1's code (`56fa264b`).
  - **`committed`, and the entry's newest request:** the old editor takes any request that isn't a publish for an unpublish, so it **shows such an entry as „Tekið af vef“ though it is on the site.** Nothing is wrong on the site. It ends with the entry's next publish, or when the code is forward again. Name the entries to Einar, or correct forward instead.
- **The secrets.** A deployment keeps the values it was built with. If a secret was rotated after the target was built (sections 3 and 4) and the old one no longer works, the target can't do what needs it: **stop** when that is the database's key. `CRON_SECRET` and `CMS_INTERNAL_SECRET` come back with the deployment that checks them, so they go on working, and one that was rotated because it leaked is accepted again: say so.
- **What was fixed since comes back,** security faults included. **Never to a commit before `a43abef`** (2026-12-11) without Einar's word (since the cleanup the floor above, `46b40e12`, is later and binds first). Before `a43abef`, the older worker publishes images with their metadata, GPS positions included (decision 82). If it has to be done, go forward again soon. What was published meanwhile is then cleaned with the command and the procedure that commit holds (`git show a43abef:docs/operations.md`, section 11), run from a worktree of it. **That run needs Einar's approval of its own,** because decision 82's exception is over. Never copy originals into `media-public`.

**3. Roll back.** The same for `vefstjorn-demo`, only if the fault is there too:

```sh
vercel rollback 'https://<deployment-url>' --scope einsi69420-1159s-projects
vercel rollback status vefstjorn --scope einsi69420-1159s-projects
vercel inspect 'https://vefstjorn.is' --json --scope einsi69420-1159s-projects | jq -r '.url, .readyState'
```

**Verify:** the last command prints the target's address and `READY`. The fault is gone, the sweep answers as after a deploy (the cron is the target's too), and the sign-in page, the demo site and the clients' sites answer `200`.

**4. Write it in [status.md](status.md) at once:** what is live, since when and why. **From now on `origin/production` names the faulty commit, not what is live, and a push to it builds but doesn't go live.** Neither does a redeploy, so rotate no secret of the CMS until step 5 is done.

**5. Go forward again.** The correction is an ordinary release, by this section, and the authorization asked for it names the promotion too. After the push, the wait above says `READY, NOT LIVE` with the new deployment's address. Promote that one, which also lets later deployments go live by themselves again:

```sh
vercel promote 'https://<deployment-url>' --scope einsi69420-1159s-projects
```

**Verify:** the wait says `LIVE`, then the checks of an ordinary deploy. Take the line out of `status.md`.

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

**L1. The module.** Section 2, steps 1 to 4, on a branch, without the PR: the CMS started in L4 runs from this checkout, so the module only has to be registered here. Any registered module can be rehearsed.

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

**If the transform was wrong** and dropped something from drafts: the database kept each draft as it was before its schema version changed, for seven days (architecture §5.5), unless its content was already published. Editors aren't shown these copies. First correct it forward: another version of the type, whose transforms from the old version keep what was dropped, by the steps above up to the deploy. Then see what there is, reading only, in the SQL editor:

```sql
select t.slug as tenant, e.type, d.title, r.id as copy, r.schema_version as was, d.schema_version as now, r.replaced_at, r.expires_at,
       d.version = r.draft_version + 1 as untouched_since
from cms.replaced_drafts r
join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
join cms.drafts d on d.tenant_id = r.tenant_id and d.entry_id = r.entry_id
join cms.tenants t on t.id = r.tenant_id
where r.reason = 'schema' order by r.expires_at;
```

Putting copies back is a change to production's content: **HOSTED, and only on Einar's word for the exact statement and the exact copies.** It touches only drafts nobody has saved since, and what it replaces is copied in its turn:

```sql
update cms.drafts d set data = r.data, schema_version = r.schema_version
from cms.replaced_drafts r
where r.id in ('<copy>') and r.reason = 'schema'
  and d.tenant_id = r.tenant_id and d.entry_id = r.entry_id and d.version = r.draft_version + 1;
```

The draft is then an outdated one: step 4 above brings it to the current version, through the corrected transforms. A draft that was saved since (`untouched_since` is false) is left alone: read the copy and tell the client what it held.

## 11. Site analytics: giving a tenant „Tölfræði“

**Purpose.** A tenant's editors see their site's figures from Umami (§2.3). It is an opt-in per tenant, and **whether a tenant gets it is Einar's decision**: DLD has it (decision 100.5), and Litljómi's own tenant gets it when it is created (decision 122.16). Before many tenants get it, look at the load: each period an editor reads is five requests to Umami, and each view of the tenant's start page three more (architecture §2.4), with nothing cached on the server. Einar will reconsider scaling only when actual usage justifies it (§2.3, "Load"). Owners: the Litljómi Analytics workspace for Umami, Einar for Umami's administration and the deploy, a session for the rest.

1. **The site is tracked by Umami.** This is the Analytics workspace's onboarding of a site, not this repository's: the website is registered, the site sends page views, and its contact actions send the events `form-submit`, `tel-click` and `mailto-click`. Without those events the page counts no contact actions. A site that has other actions worth counting, or lacks one of the three (no telephone link), has its module name the events instead (step 3): note each event's name exactly as the site sends it. Note the website's id, a UUID. It isn't secret: the site's pages carry it.
2. **HOSTED. Einar,** in Umami as its admin, transfers the website to the team „Vefstjórn“. The CMS can read a website only in that team ([environment.md](environment.md), section 1). Nothing in the Analytics workspace's views or dashboard depends on which team owns a website. **Never delete the team** (deleting it deletes its websites), and leave the role of `vefstjorn` as it is. **Verify:** the team's list of websites holds the new one.
3. **The module.** Add `analytics: { umamiWebsiteId: '<website-id>' }` to `modules/<tenant>/src/index.ts`, with a row in the module's `README.md` like DLD's. `defineModule` refuses anything but a canonical lowercase UUID. **To count other events than the three contact actions** (decision 122.8; architecture §2.3), add `events: [{ event: '<name>', label: '<whole phrase>' }, …]`, and `eventsHeading` if „Aðgerðir á vefnum“ is not the heading wanted: the page then shows exactly those, so list a contact action too if it is to stay. The labels and the heading are copy, approved with the module's other labels. Run the module's checks (section 2, step 4), and add a line to the editor changelog: the tenant's sidebar gains „Tölfræði“. A code PR under the merge rule.
4. **Deploy** by section 8, on Einar's authorization.
5. **Verify,** signed in as the agents' account if it is an editor on the tenant (otherwise Einar does it):
   - the tenant's sidebar shows „Tölfræði“, under the trash;
   - `/t/<tenant>/analytics` shows figures for 7, 30 and 90 days;
   - for 7 days, Gestir, Heimsóknir and Síðuflettingar equal Umami's own "Last 7 days" for the website (visitors, visits, views);
   - the tenant's start page shows „Umferð á vefnum“ with the 30 days' figures and „Mest skoðað“;
   - `/t/demo/analytics` answers 404.

   If the page says the figures can't be read, the CMS's runtime log on Vercel names which request failed and how (`analytics: umami …`). A refusal from Umami usually means that the website isn't in the team. **Stop and report** if the figures differ from Umami's own, or if a tenant without `analytics` shows the page.

**Taking it away.** Remove `analytics` from the module by a PR and deploy it: the page and its route then answer 404, and the link leaves the sidebar. Then Einar may transfer the website out of the team. Revoking the key (section 4, "The Umami API key") cuts off every tenant at once.

## 12. Decision 107's switches and records

**Purpose.** The publishing architecture of decision 107 is on for every tenant through `cms.feature_switches` (§4.3, §4.6), and its proofs and its retention keep records that say whether they can be trusted (§7.2, §7.4). This section says what each switch does and how one is taken back, and holds the read-only queries that check those records. The queries were the evidence of decision 109's activations (`docs/plans/publishing-architecture.md`, section 8, deleted at the initiative's close: [history.md](history.md), "Shipped initiatives").

### The switches

A row with a tenant turns a feature on for that tenant; a row with no tenant turns it on for all; no row means off. No API role can write the table, so a row is one statement by the database's owner in the SQL editor, with no migration and no deployment. **On production, writing or deleting one changes production's data: Einar's word first** (`CLAUDE.md`). Every switch of decision 107 below has a row for all tenants since 2026-12-28, and `demo` keeps rows of its own from its trials. **The last eight, the six of Phase V and the two of decision 113.3, are on for `demo`, and since 2027-01-02 six of them for `tort`, all but `share_card` and `photo_request`, and seven for `labak` and `dld`, all but `photo_request`.** What is on now: the query below, and [status.md](status.md). Turning on one of the two of decision 113.3 is below ("Editor mail"); `scheduled_withdrawal`, `scheduled_publishing`, `link_check`, `shared_preview` and `photo_request` have a heading each, below. `share_card` needs nothing set beforehand: `insert into cms.feature_switches (feature, tenant_id) select 'share_card', id from cms.tenants where slug = '<slug>';`, `demo` first. After turning it on for a tenant, open „Svona birtist færslan“ on one entry of each type and see that the page is read.

| Switch | On | Taken back |
|---|---|---|
| `status_by_content` | „Birt á vef“ also needs the proof of the content a later release gave the entry (§7.4) | The status comes from the request and its delivery alone, as before |
| `retention_expiry` | A replaced release, and the files only it used, leave public storage by expiry (§7.2) | The earlier rule (§7.2). Bundles and files already deleted don't come back. Code is never rolled back past stage 3a's while it is on or has been (section 8, "Rolling back") |
| `housekeeping_off` | No housekeeping release. Honoured only where `retention_expiry` is on too | The housekeeping release again |
| `shared_releases` | The sweep releases a file's details and a move by themselves (§7.1), and the library and an image's panel say so | Those changes, moves included, wait for the tenant's next publish, and the earlier sentences show again |
| `send_again` | The outlined „Reyna aftur“ after a delivery the system gave up on, and `request_redeliver` (§6.2) | Not shown, and refused (`feature_off`) |
| `asset_undo` | „Afturkalla“ beside a changed field of a file's details, and `restore_asset_details` (§4.6) | Not shown, and refused (`feature_off`) |
| `publish_mail` | The sweep mails an editor whose publish a site has still not confirmed an hour after its commit, and once more when the site confirms it (§7.4) | Nothing is listed or claimed (`feature_off`), so nothing is sent. Mails already sent stay sent; a first mail whose second was still to come gets none |
| `help_request` | The form in „Hjálp“: a request to Litljómi's help address with its context, and a receipt to the editor (§4.4) | The form is not offered and the dialog is the address alone; a request from a page still open is refused (`feature_off`), and the form says that it could not be sent |
| `scheduled_withdrawal` | „Síðar“ in „Taka af vef“: an editor sets when an entry leaves the site (architecture §6.1) | „Síðar“ is not offered, and `schedule_unpublish` refuses (`feature_off`). **Times already set still fire**, and can be cancelled: see "Withdrawal at a chosen time" |
| `scheduled_publishing` | „Birta síðar…“ in an entry's „Meira“: an editor sets when a draft is published, and it is locked until then (architecture §6.1) | „Birta síðar…“ is not offered, and `schedule_publish` refuses (`feature_off`). **Times already set still fire,** and can be cancelled: see "Publication at a chosen time" |
| `link_check` | The sweep reads the links in what is published and asks each once a week; „2 tenglar virka ekki“ on the start page opens „Tenglar“ (architecture §8.1, §8.4) | Nothing is asked, listed or shown, at once. **The next sweep deletes what was found:** turned on again, it starts from nothing. See "The weekly link check" |
| `shared_preview` | „Deila forskoðun…“ in an entry's „Meira“: a link to one version of a draft, for somebody without an account, and their answers on the entry (architecture §7.5). **Only for a tenant whose site runs SDK 0.5.2** | Every link stops working at once, and the entry shows neither link nor answers. Nothing is deleted: turned on again, the answers show, and a link still within its seven days works. See "Shared previews" |
| `share_card` | „Svona birtist færslan“ in an entry's „Meira“, where the site shows the type: the server reads the site's preview page and shows the shared link and the search result (architecture §7.5) | Not offered, and the route refuses (`feature_off`) |
| `photo_request` | The photo request link: an editor asks for photos, somebody without an account sends them, and they wait in a tray until an editor takes or declines them (architecture §8.1). **For no client before decision 120.9 is answered and Einar has ruled on the tray's address for reading (120.12)** | Every link stops working at once, and requests and photos are shown to nobody, taken by nobody and declined by nobody. **Nothing is deleted by it, and what waits still goes when its time comes.** Turned on again before that, what is left shows and a link within its days works. See "Photo requests" |

What is on, read-only:

```sql
select f.feature, coalesce(t.slug, 'all tenants') as tenant, f.created_at from cms.feature_switches f left join cms.tenants t on t.id = f.tenant_id order by 1, 2;
```

Taking one back deletes its row for all and any row for a tenant: `delete from cms.feature_switches where feature = '<feature>';`. **Verify:** the query above no longer lists it.

### Editor mail: its two switches and its record

**HOSTED: Einar's word first, for each switch and each tenant.** Both are on for `demo` since 2026-12-30 and for `tort`, `labak` and `dld` since 2027-01-02, on his word, and no session turns one on by its own judgement (decision 107.10; `CLAUDE.md`). The mail principle and what each mail says are in §4.4 and §7.4.

**Before either is turned on, check that the CMS can send:** the `vefstjorn` project has `CMS_ALERT_SMTP_HOST`, `CMS_ALERT_SMTP_USER`, `CMS_ALERT_SMTP_PASSWORD`, `CMS_ALERT_EMAIL_FROM`, `CMS_ALERT_EMAIL_TO`, `CMS_NOTIFY_EMAIL_FROM` and `CMS_PUBLIC_URL` ([environment.md](environment.md), sections 6 and 9; names only, Vercel doesn't show the values). Without the SMTP settings or the CMS's own address nothing is claimed and nothing sent, the sweep says so in the log, and the form says that the request could not be sent. The switch then does no harm, and no good.

**And Einar has checked SendGrid's sending limit,** which these mails share with password resets, invitations and alerts. He did on 2026-12-30: the figure is in [environment.md](environment.md), section 6. Check it again when the plan changes.

**For `help_request`, Einar has also confirmed where a request's words are held:** they go through the mail service and stay in the studio's mailbox, outside the places and agreements that [architecture.md](architecture.md), §8.3, names for the Hub's data. He approved that arrangement on 2026-12-30.

One statement in the SQL editor turns on one switch, so each stands in a block of its own. `demo` first, `publish_mail`:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'publish_mail', id from cms.tenants where slug = 'demo';
```

`demo`, `help_request`:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'help_request', id from cms.tenants where slug = 'demo';
```

For every tenant, `publish_mail`:

```sql
insert into cms.feature_switches (feature) values ('publish_mail');
```

For every tenant, `help_request`:

```sql
insert into cms.feature_switches (feature) values ('help_request');
```

**Verify:** the query under the table above lists the row. For `help_request`, „Hjálp“ in that tenant then shows the form after a reload; one request from `demo` arrives at the help address, `einsi@vefstjorn.is`, with the editor's address as Reply-To, and its receipt at the editor's. Look in Junk too: the first one landed there ([environment.md](environment.md), section 6). For `publish_mail` nothing shows until a publish stays unconfirmed for an hour: do not bring that about on a client's site. On `demo`, the trial is a test entry whose text makes its own page larger than the 5 MB the live check reads (§7.4): it is published, and stays unconfirmed with `too_large`. An event with 400,000 „&“ in its program does it: a draft holds at most 1 MB, and each „&“ is written as five characters in the page. Make no other release there for the hour (a publish, a withdrawal, a set time, a file's details, a new order), since a newer one ends the older one's checks, and take the entry off the site afterwards.

**`publish_mail` looks back three hours when it is turned on:** a publish committed between one and three hours earlier, still its entry's newest request and still unconfirmed, is mailed at the next sweep. This lists the publishes it will ask about at once, read-only (ids and times, no content). Of those, only the ones the site has not confirmed are mailed, which the editor's page for each entry shows; an empty answer means nothing goes out at once:

```sql
select t.slug, r.id as request_id, r.entry_id, v.committed_at from cms.publish_requests r join cms.revisions v on v.tenant_id = r.tenant_id and v.entry_id = r.entry_id and v.id = r.revision_id join cms.tenants t on t.id = r.tenant_id where r.action = 'publish' and r.status = 'committed' and v.committed_at <= now() - interval '60 minutes' and v.committed_at > now() - interval '3 hours' and not exists (select 1 from cms.publish_requests x where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id and (x.requested_at, x.id) > (r.requested_at, r.id)) order by v.committed_at;
```

**The record, read-only.** What was sent, by tenant, kind and state, over the last 30 days. It holds no address, subject or text (§4.3):

```sql
select coalesce(t.slug, m.tenant_id::text) as tenant, m.kind, m.state, count(*), max(m.created_at) as latest from cms.editor_mails m left join cms.tenants t on t.id = m.tenant_id where m.created_at > now() - interval '30 days' group by 1, 2, 3 order by 1, 2, 3;
```

- `sent`: it went out.
- `failed` with fewer than 3 attempts: the sweep tries it again, ten and then twenty minutes later. With 3, or for a `help_request` (never sent again: its text is stored nowhere), it was given up on and the alert `editor_mail.failed` was raised, with the row's id as `mailId`.
- `sending` for more than a few minutes: the process ended between the claim and its record. Whether that mail went out is not known, and it is never sent again. One such row is no fault; several at once are worth a look at the server log (`[editor-mail]`).

**Taken back** as any other switch: `delete from cms.feature_switches where feature = 'publish_mail';` (or `'help_request'`). The record stays.

### The proofs: whether they can be trusted

A requested entry's proof is written from the delivery's own look at the page, so that it agrees with the live status shows only that it was recorded right. Whether the proofs are true is shown by two looks the delivery has no part in (§7.4):

1. **The second look.** At least five minutes after a delivery proved a published entry, the sweep fetches its pages once, by itself, with the checks of the release the pointer names then, and records what it saw beside the proof (`second_status`, `second_checked_at`), with one retry after a miss and never in its status. `retried` marks one that missed first: a pass on the retry is a page that was wrong for a while, so it is looked into as well.
2. **The entries nobody requested,** whose proofs are the sweep's alone.

A row is cleared when a later release changes its entry, so the tables show the newest per entry and the log every one (`[cms-worker] second look`). The statements only read.

```sql
-- 1. Second looks: what an independent look said of what the delivery confirmed.
select t.slug, coalesce(x.second_status, case when x.second_due_at is null then 'not made' else 'due' end) as second_look,
       x.second_error is not null and x.second_status = 'confirmed' as retried, count(*)
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id and d.live_status = 'ok'
where x.proven_by = 'delivery' and x.status = 'confirmed' and x.expect = 'present'
group by 1, 2, 3 order by 1, 2, 3;

-- 2. What releases changed and nobody requested, and why it missed.
select t.slug, x.expect, x.status, x.last_error ->> 'code' as code, x.last_error -> 'failures' -> 0 ->> 'reason' as reason, count(*)
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
where not exists (select 1 from cms.publish_requests q where q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id)
group by 1, 2, 3, 4, 5 order by 1, 2, 3;

-- 3. Requested entries: that the delivery's outcome is on the proof, and every miss with its reason.
-- `other_missed`: the delivery has one status for all its entries, and it was another that missed.
select t.slug, d.live_status as live, x.status as proof, x.proven_by,
       d.live_status = 'not_confirmed' and x.proven_by is not null
         and not (coalesce(d.last_error -> 'failures', '[]') @> jsonb_build_array(jsonb_build_object('entryId', x.entry_id::text))) as other_missed,
       x.last_error -> 'failures' -> 0 ->> 'reason' as reason, count(distinct (x.site_id, x.entry_id))
from cms.site_entry_proofs x
join cms.tenants t on t.id = x.tenant_id
join cms.publish_requests q on q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id
join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id
group by 1, 2, 3, 4, 5, 6 order by 1, 2, 3;

-- 4. Releases whose proofs are not opened yet, or could not be: none but the newest few minutes'.
select t.slug, r.number, r.delivered_at
from cms.tenants t
cross join lateral (select * from cms.releases r where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1) r
where r.proofs_opened_at is null and exists (select 1 from cms.sites s where s.tenant_id = t.id and s.active);
```

**Reading them.** In the first, every second look should agree; one that doesn't, or `retried`, is looked into. In the third, `ok` beside a proof that isn't proven is a fault in the recording (also logged as an error); `not_confirmed` beside `confirmed` by the sweep is a delivery that a newer release superseded before it was confirmed, whose entry the sweep then proved. What a proof can't tell, without a fault on the site, is in §7.4.

### Retention: what the rule named, and its invariants

`release_expiries` has one row per release, written when the rule first names it, with its successor, the reason, the sites not confirmed and the files it deletes. How many there are:

```sql
select t.slug, e.reason, count(*), sum(cardinality(e.asset_ids)) as files, min(e.named_at) as first, max(e.named_at) as last
from cms.release_expiries e join cms.tenants t on t.id = e.tenant_id group by 1, 2 order by 1, 2;
```

Whether the rule's three invariants hold, judged against the other tables and not by the rule's own functions. **No row means that they do.** It only reads:

```sql
with named as (
  select e.*, t.slug, r.status, s.number as next_number, s.delivered_at as next_at
  from cms.release_expiries e
  join cms.tenants t on t.id = e.tenant_id
  join cms.releases r on r.id = e.release_id
  left join lateral (select n.number, n.delivered_at from cms.releases n
                     where n.tenant_id = e.tenant_id and n.status = 'delivered' and n.number > e.release_number
                     order by n.number limit 1) s on true
), started as (
  select min(created_at) as at from cms.release_expiries
)
-- 1. Never the latest or a building release, and never under an hour after its successor.
select slug, release_number, '1: latest or building, another successor, or under an hour' as broken,
       format('%s, next %s at %s, named %s', status, next_number, next_at, named_at) as seen
from named
where status = 'building' or next_number is null or (next_number, next_at) is distinct from (successor_number, successor_delivered_at)
   or named_at < next_at + interval '1 hour'
union all
-- 2. No file that a release still public at that moment refers to: made by then, its files not deleted, and not named itself.
select e.slug, e.release_number, '2: a file of a release still public', format('file %s, release %s (%s)', a.id, k.number, k.status)
from named e
cross join lateral unnest(e.asset_ids) as a (id)
join cms.releases k on k.tenant_id = e.tenant_id and k.id <> e.release_id and a.id = any (k.public_assets)
where k.created_at <= e.created_at and coalesce(k.cleaned_at > e.created_at, true)
  and not exists (select 1 from cms.release_expiries x where x.release_id = k.id and x.created_at <= e.created_at)
union all
-- 3. At two hours, and not before, for the deadline, with exactly the sites that had confirmed nothing newer.
select slug, release_number, '3: the deadline named early, late or without its sites', format('next at %s, named %s, sites %s', next_at, named_at, unsettled_site_ids)
from named, started
where reason = 'deadline' and (named_at < next_at + interval '2 hours' or unsettled_site_ids = '{}'
                               or created_at > greatest(next_at + interval '2 hours', started.at) + interval '5 minutes')
union all
select e.slug, e.release_number, '3: settled, or a site named, against what the site had confirmed', format('%s, site %s, confirmed %s', e.reason, s.id, c.at)
from named e
join cms.sites s on s.tenant_id = e.tenant_id and (s.active or s.id = any (e.unsettled_site_ids))
left join lateral (select min(d.live_confirmed_at) as at from cms.site_deliveries d join cms.releases n on n.id = d.release_id
                   where d.site_id = s.id and d.live_status = 'ok' and n.status = 'delivered' and n.number > e.release_number) c on true
where (s.id = any (e.unsettled_site_ids)) = coalesce(c.at <= e.named_at, false)
union all
select t.slug, r.number, '3: due for over two hours and never named', format('next at %s', s.delivered_at)
from started, cms.releases r
join cms.tenants t on t.id = r.tenant_id
cross join lateral (select n.delivered_at from cms.releases n
                    where n.tenant_id = r.tenant_id and n.status = 'delivered' and n.number > r.number order by n.number limit 1) s
where r.status <> 'building' and not exists (select 1 from cms.release_expiries e where e.release_id = r.id)
  and greatest(s.delivered_at + interval '2 hours', started.at) + interval '5 minutes' < least(coalesce(r.cleaned_at, now()), now())
order by 1, 2, 3;
```

**What can show without a fault,** and is then looked into: a site connected, or switched off, after a release was named (the third); a build that was running and recorded the file only after the release was named (the second; the claim itself waits for such a build); sweeps that didn't run for a while (named late). The query was last read on production on 2026-12-27, after the first real deletions, with no row.

### A site's media: `site-media.sh`

Whether every public media file a site's pages name still answers: after anything that deletes public files, or when an image is said to be missing. It reads only. Give it the site's address and a file of the paths to read, one a line (the pages the site lists). It finds Storage addresses as written or encoded in the site's image route, and asks Storage itself for each.

```sh
# site-media.sh <site URL> <pages file, one path a line>: every public media file those pages name that doesn't answer.
# Reads only. Finds Storage addresses as written or encoded in the site's image route, asks Storage itself for each.
# Prints a line per page that failed to load or file that didn't answer, then a count; nothing else on success.
set -fuo pipefail; site="${1%/}"; files=0; bad=0
while read -r path; do
  page="$(curl -sf --max-time 20 "$site$path")" || { echo "PAGE $path did not answer"; bad=$((bad+1)); continue; }
  for url in $(printf '%s' "$page" | python3 -I -c 'import re,sys,html,urllib.parse
t=html.unescape(sys.stdin.read()); s=r"(?:/|%2F)"
for m in sorted({urllib.parse.unquote(m) for m in re.findall(r"https?(?::|%3A)"+s+s+r"[a-z0-9]+\.supabase\.co"+s+"storage"+s+"v1"+s+"object"+s+"public"+s+r"media-public[^\"&\s,)\\]+", t)}): print(m)'); do
    files=$((files+1)); code="$(curl -s -o /dev/null --max-time 20 -r 0-0 -w '%{http_code}' "$url")"
    case "$code" in 200|206) ;; *) echo "$code $path $url"; bad=$((bad+1)) ;; esac
  done
done < "$2"
echo "checked $files files, $bad failed"; [ "$bad" = 0 ]
```

**Verify:** it ends `checked <n> files, 0 failed`. On 2026-12-27 that was DLD 837 files, TORT 23, LABAK 171. The demo site renders no images, so there it names none: ask Storage for the file itself instead.

### Withdrawal at a chosen time: its switch, and stopping what waits

**HOSTED: Einar's word first, for each tenant.** On for `demo` since 2026-12-30 and for `tort`, `labak` and `dld` since 2027-01-02, off elsewhere. It needs nothing set beforehand. `demo` first:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'scheduled_withdrawal', id from cms.tenants where slug = 'demo';
```

For every tenant:

```sql
insert into cms.feature_switches (feature) values ('scheduled_withdrawal');
```

**Verify:** the query under the table lists the row. After a reload „Taka af vef“ on a published entry asks „Hvenær?“. On `demo`, set a time ten minutes ahead on a published event: „Fer af vef“ stands on the entry and „Á dagskrá“ on the start page, and within a few minutes of the time the entry reads „Tekið af vef“.

What waits, and what is late, read-only (ids and times, no content):

```sql
select t.slug, t.status, s.entry_id, s.due_at, s.due_at < now() - interval '10 minutes' as late from cms.entry_schedules s join cms.tenants t on t.id = s.tenant_id order by s.due_at;
```

A late one in an active tenant means that the sweep's step fails (`schedules`, in the alerts and the server log). In a suspended tenant it waits, and fires at the first sweep after the tenant is active again: **read this list before reactivating one.**

**To stop what waits,** taking the switch back is not enough: it only stops new times. An editor cancels a time with „Hætta við“. All of a tenant's at once is a deletion of production data, so Einar's word on the exact statement: `delete from cms.entry_schedules where tenant_id = (select id from cms.tenants where slug = '<slug>');`. The entries stay on the site, and nothing tells the editors.

### Publication at a chosen time: its switch, and stopping what waits

**HOSTED: Einar's word first, for each tenant.** On for `demo` since 2026-12-30 and for `tort`, `labak` and `dld` since 2027-01-02, off elsewhere. `demo` first:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'scheduled_publishing', id from cms.tenants where slug = 'demo';
```

For every tenant:

```sql
insert into cms.feature_switches (feature) values ('scheduled_publishing');
```

**Verify:** after a reload „Meira“ on an unpublished event has „Birta síðar…“. On `demo`, set a time ten minutes ahead: the entry can't be changed and says „Birtist í dag kl. …“, and within a few minutes of the time it reads „Birt á vef“ and can be changed again.

What waits, read-only: the query under "Withdrawal at a chosen time" lists both kinds (add `s.action` to tell them apart), and reactivating a tenant is the same: read it before. A publication more than 24 hours late is refused, not published.

**To stop what waits:** as for a withdrawal, an editor cancels it („Hætta við birtingu“); all of a tenant's at once is Einar's word on the exact statement, `delete from cms.entry_schedules s using cms.entries e where e.tenant_id = s.tenant_id and e.id = s.entry_id and (s.action = 'publish' or e.published_rev_id is null) and s.tenant_id = (select id from cms.tenants where slug = '<slug>');`. It takes along the withdrawals that were to follow, of entries that aren't on the site. The drafts can be changed again at once.

**Rolling the code back past this release while a publication waits:** the time still fires and the draft stays locked, but the older editor shows neither, and says only that it can't save. Read the list first, and have what waits cancelled.

### The weekly link check: its switch, and stopping it

**HOSTED: Einar's word first, for each tenant.** On for `demo` since 2026-12-30 and for `tort`, `labak` and `dld` since 2027-01-02, off elsewhere. It needs nothing set beforehand. From then on the server asks the addresses in the tenant's published content, from the hosting service's own addresses. `demo` first:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'link_check', id from cms.tenants where slug = 'demo';
```

For every tenant:

```sql
insert into cms.feature_switches (feature) values ('link_check');
```

**Verify:** the query under the table in section 12 lists the row. Within a few minutes the query below has a row for the tenant, `unchecked` falls to 0 at up to five addresses a minute, and the server log has `[link-check]` lines with counts. **Nothing is called broken before the next day,** since that takes two answers 20 hours apart. `/t/<slug>/links` opens.

How far it is, read-only (counts, no address):

```sql
select t.slug, c.state, count(*), min(c.last_checked_at) as asked_longest_ago, max(c.last_checked_at) as asked_last from cms.link_checks c join cms.tenants t on t.id = c.tenant_id group by 1, 2 order by 1, 2;
```

`uncertain` for nearly every address means that the server's requests don't get through, not that the links fail: many sites refuse a hosting service's addresses, and those stay uncertain.

**To stop it,** delete the switch's row (section 12, "The switches"): `delete from cms.feature_switches where feature = 'link_check';` for all, or with `and tenant_id = (select id from cms.tenants where slug = '<slug>')` for one tenant that has a row of its own. A row for all covers every tenant: to stop one of them, delete it and add a row for each of the others. No address is given out after that; one that is being asked already is finished within 10 s, and its result changes nothing an editor sees. The next sweep deletes the tenant's rows. No deployment is needed.

### Shared previews: the switch, and ending what is open

**HOSTED: Einar's word first, for each tenant.** On for `demo` since 2026-12-30 and for `tort`, `labak` and `dld` since 2027-01-02, off elsewhere. **There is no statement for every tenant: it goes on for one at a time, and only when that tenant's own site runs SDK 0.5.2 with `CmsPreview` in its root layout.** On an older one, a preview left open over a deploy, or while another one was opened, can show the published page in its place, and the reader can't tell. On this one it doesn't, or the bar says that only published content is there, except in the cases architecture §7.5 lists ("One preview to a browser"). Check it in the site's repository, at the commit that is deployed: its vendored SDK is 0.5.2 or later, no link has `prefetch={true}`, which can draw a page that another preview read, and `cacheComponents` is not turned on in its `next.config`, which keeps the page that was left in the document. The tenant also needs one active site with a preview address and a preview secret, as „Forskoða“ does.

`demo` first:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'shared_preview', id from cms.tenants where slug = 'demo';
```

**Verify:** the query under the table in section 12 lists the row. On `demo`, after a reload, „Meira“ on an event has „Deila forskoðun…“. Make a link and open it in a private window: the question shows, and the preview opens on the site without „Breyta“. Answer it: the answer is on the entry after a reload. Then „Loka hlekknum“: the page says that the link is no longer open, and a reload of the preview that it has ended.

The mail about an answer needs `publish_mail` too ("Editor mail").

What is open, read-only (ids and times, no content):

```sql
select t.slug, l.entry_id, l.copy, l.ends_at, (select count(*) from cms.shared_preview_answers a where a.tenant_id = l.tenant_id and a.preview_id = l.id) as answers from cms.shared_previews l join cms.tenants t on t.id = l.tenant_id where l.closed_at is null order by l.ends_at;
```

One long past `ends_at` means that the sweep's step fails (`shared_previews`, in the alerts and the server log). No such link opens meanwhile.

**To end links:** an editor closes one („Loka hlekknum“). All of a tenant's at once: take its switch back, `delete from cms.feature_switches where feature = 'shared_preview' and tenant_id = (select id from cms.tenants where slug = '<slug>');`, which stops them at the next request and is undone by the statement above. To end them for good is Einar's word on the exact statement: `update cms.shared_previews set closed_at = now() where closed_at is null and tenant_id = (select id from cms.tenants where slug = '<slug>');`. It deletes the frozen copies, and links without an answer with them.

**Rolling the code back past this release while a link is open:** its page is gone and a preview made from it is refused. Nothing needs to be done first.

### Photo requests: the switch, and ending what is open

**HOSTED: Einar's word first, for each tenant. For no client before decision 120.9 is answered:** what unfinished uploads can do to the project's storage and availability on the hosted service is to be known and written down first, and `demo` is where that is found out. **And for no client before Einar has ruled on the tray's address for reading** (decision 120.12; [status.md](status.md), "Acknowledged limitations"). Neither holds back another switch. Each client is told when its switch goes on (decision 120.8).

`demo` first:

```sql
insert into cms.feature_switches (feature, tenant_id) select 'photo_request', id from cms.tenants where slug = 'demo';
```

**Verify:** the query under the table in section 12 lists the row.

What there is, read-only (counts and times, no name and no text):

```sql
select t.slug, r.id, r.made_at, r.ends_at, r.closed_at, count(p.id) as places, count(*) filter (where p.state = 'reserved') as reserved, count(*) filter (where p.state = 'waiting') as waiting from cms.photo_requests r join cms.tenants t on t.id = r.tenant_id left join cms.photo_request_places p on p.tenant_id = r.tenant_id and p.request_id = r.id group by 1, 2, 3, 4, 5 order by r.ends_at;
```

What is in the bucket, and what of it no place names, which is 0 but for the minute until the next sweep:

```sql
select count(*) as files, pg_size_pretty(sum((o.metadata ->> 'size')::bigint)) as size, count(*) filter (where not exists (select 1 from cms.photo_request_places p where p.path = o.name and p.state <> 'settled')) as unnamed from storage.objects o where o.bucket_id = 'media-inbox';
```

A request long past `ends_at` and not closed, or `unnamed` that stays above 0, means that the sweep's step fails (`photo_requests`, in the alerts and the server log). No such link opens meanwhile, and no such file is shown.

**To end links:** an editor closes one. All of a tenant's at once: take its switch back, `delete from cms.feature_switches where feature = 'photo_request' and tenant_id = (select id from cms.tenants where slug = '<slug>');`, which stops them at the next request and is undone by the statement above. An address for one file that was given before that can still be used for two hours; what comes on it is shown to nobody and, once its place is settled, is deleted by the sweep. To end them for good is Einar's word on the exact statement: `update cms.photo_requests set closed_at = now() where closed_at is null and tenant_id = (select id from cms.tenants where slug = '<slug>');`. What waits then goes after 30 days.

**Rolling the code back past this release** leaves the requests, the photos and the bucket as they are: the earlier code's sweep doesn't tend them, so nothing is deleted until the code is back. If it won't be within days, ask Einar: the sender has been told when a photo is deleted (architecture §8.3).

## 13. The friction record

**HOSTED, read-only.** Owner: Einar, since the command reads the secret key ([environment.md](environment.md), section 10). It prints how often editors were refused since a day, by reason: publishes, uploads, searches that found nothing, and pages that failed. What each reason means, and what isn't counted, is in [architecture.md](architecture.md), §4.6. The record is anonymous, so there is no way to ask whose refusals they were.

```sh
cd ~/litljomi-cms && pnpm --silent --filter ./tools/cli cli friction --since '<YYYY-MM-DD>' --expect-ref '<project-ref>'
```

It prints a line per day, kind and reason, then the totals, the greatest first. **It succeeded only if it printed `RESULT: <n> counted since <day>`.** The numbers rank work and prove nothing by themselves: a search is counted at each pause in the typing, and a count that failed is missing.
