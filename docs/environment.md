# The hosted environment

How production is configured where no file in this repository holds it: Supabase's dashboard, Vercel, DNS and mail. Also the secrets inventory, the environment variables, and how to verify the configuration. Day-to-day procedures are in [operations.md](operations.md). The dashboards are the evidence of what is set; this is what should be set, and why.

**Sections:** 1 What exists · 2 Auth settings · 3 Email templates · 4 Verifying sign-in · 5 Data API and role limits · 6 Mail · 7 Vercel and DNS · 8 Secrets · 9 Environment variables · 10 Scripts that read the production env file · 11 `boundary-check` · 12 A new hosted project

## 1. What exists

| What | Where |
|---|---|
| Supabase, **production** (decision 74) | Project "vefstjorn", `rwpgpfsmhhtimauvpoyt`, organisation "Litljómi", `eu-west-1`. **Pro plan, Micro compute** since 2026-12-11. Daily backups of the database, not of the files in Storage; no staging |
| The CMS | Vercel project `vefstjorn` → `https://vefstjorn.is` (`www` redirects to it) |
| The demo site | Vercel project `vefstjorn-demo` → `https://demo.vefstjorn.is` |
| Client sites | Their own Vercel projects; each is named in `modules/<client>/README.md` |
| Mail | SendGrid, Einar's account; `vefstjorn.is` and `litljomi.is` are authenticated there. `vefstjorn.is` receives through iCloud (section 6) |
| The sweep's heartbeat (decision 88) | Healthchecks.io, Einar's account, free plan. It receives the time of each call and the address of Vercel's server, nothing else. Setting it up: [operations.md](operations.md), section 4 |
| DNS | `vefstjorn.is` and `litljomi.is`. Einar makes every change |
| Umami, the sites' web analytics (decision 100; architecture §2.3) | `https://e.litljomi.is`, Umami v3.5.1: the Vercel project `litljomi-umami` (`dub1`, Fluid compute) over the Supabase project Litljómi Analytics (`rtzefxbekbuhqjlveeyk`), which is separate from the CMS's. **Owned and run by the Litljómi Analytics workspace** (`~/litljomi-analytics`; its `CLAUDE.md`, and in its `DECISIONS.md` UPGRADE-v3.5.1, MIGRATE-vercel and CMS-vefstjorn-reader). It deploys from GitHub `einar6969/umami` (production branch `main`, preview deployments off; the `*.vercel.app` addresses behind Vercel Authentication). Upgrades and its database's migrations are done from that workspace, and a migration is an explicit step, never part of a build (`SKIP_DB_MIGRATION`, and `SKIP_DB_CHECK`: a build doesn't touch the database). **What the CMS uses:** the Umami user `vefstjorn`, view-only, a View-only member of the team „Vefstjórn“. The CMS can read only that team's websites, and today the team holds DLD's alone. Its API key is `UMAMI_API_KEY` (section 8). Einar administers Umami as its admin. ⚠ **Deleting the team „Vefstjórn“ in Umami deletes its websites and their data:** transfer them out first. The workspace's internal dashboard, `analytics.litljomi.is` (Vercel `litljomi-analytics`), isn't part of the CMS |

**The Supabase plan** (raised by Einar on 2026-12-11; changing it is his).

| | |
|---|---|
| Cost | $25 a month for the organisation, with $10 of compute credit in it, which covers Micro for one project |
| Files (Storage) | 100 GB included. In use on 2026-12-11: 1.69 GB |
| Traffic, **two separate allowances a month** | **Uncached, 250 GB** ("Egress"): everything that leaves Supabase without coming from the CDN's cache: the database, the API, Auth, and files the CDN didn't hold. **Cached, 250 GB** ("Cached Egress"): what the CDN serves from its cache. One can't be used for the other |
| Database disk | 8 GB included; 2 GB provisioned, and the database is 23 MB |
| Compute | Micro: 2 shared ARM cores, 1 GB of memory, 60 direct connections. It bursts, as Nano did; dedicated cores begin at Large. A change restarts the database |
| Backups | **The database only,** daily at about 02:11 UTC, kept 7 days. Read in the dashboard on 2026-12-11: one from just after the upgrade (07:04 UTC), and daily ones back to 4 December. **The files in Storage are in none of them;** the database holds only their names and sizes. A restore into production isn't allowed yet: [operations.md](operations.md), section 7 |
| Spend cap | **On** (read 2026-12-11), and to stay on. Nothing is billed past what is included. The other side of it: a project that goes over can become unresponsive or read-only, so the usage page is worth a look now and then |
| Image transformations (Storage, Settings) | **Off** since 2026-12-11, and to stay off: the public address answers 403. On, anyone can have any public image resized through a public address, billed past 100 source images a month. Nothing here uses it |
| The CDN | Smart CDN: a replaced or deleted file leaves it within about a minute. Browsers still keep a file for up to an hour |

**Rules for working here.**

- **Einar does every login and enters every key and password.** An agent works in a dashboard, and in the CMS, only in a browser session he signed in to. No secret goes into chat, a file, a commit, a log or a command line.
- **The dashboard can show secrets:** don't open or copy a key on a settings page.
- **SQL on production:** a query that only reads may be written as needed. SQL that changes anything (rows, roles, grants, Auth, Vault) needs Einar's authorization (`CLAUDE.md`), and is run only as written in these documents, or after he has seen the exact statement and the number of rows it touches. One statement at a time, reading each result before the next. Never select `vault.decrypted_secrets`, or a token, password-hash or secret column. The editor may show only the last result of several.
- **Never run `supabase config push`:** `supabase/config.toml` describes the local stack and would send its values to production.
- **A change to an Auth setting, template or hook is followed by section 4,** and a change to a setting also by a look at the security advisor (section 5).
- `<project-ref>` is the Supabase project's reference, from Einar's dashboard. Menu paths aren't given where the dashboard may have moved them.

**The browser pane's sign-ins** (Einar, 2026-12-11). The Claude app's Browser pane keeps its cookies („Keep cookies: Shared“), so a sign-in there lasts across restarts, sessions and worktrees. **Every Code session and Cowork on the machine shares them.** A session started outside this repository has the same sign-ins but not these rules, and no setting guards what is done in a dashboard. Einar's personal instructions to Claude keep other work away from them.

- The CMS is signed in as the agents' account, below. Einar uses the CMS in his own browser. Supabase's dashboard is signed in as Einar, the organisation's owner: the widest access there is here.
- **An agent doesn't sign in or out, import or clear cookies, or change „Keep cookies“.** When a sign-in has ended, it asks Einar once and goes on with other work. The browser drops the CMS's after 7 days without use.

**The agents' CMS account** (decision 83).

| | |
|---|---|
| Address | `claude@litljomi.is`, an alias Einar reads. He holds the password |
| User id, the actor in the audit log | `d6c60903-9411-4ca0-8d45-333cb84a4b48` |
| Access | Editor on `demo`, `dld`, `labak` and `tort`. Never a platform admin. For a new client it is decided at onboarding ([onboarding.md](onboarding.md), step 1) |
| Shared by | Every session and worktree. Which session did something isn't recorded: the pull request or the session's report says that |
| What the audit log shows | What it creates, publishes, unpublishes, trashes and deletes. **Edits to a draft aren't audited;** only the draft's last editor is kept, so a session that changes a client's content names the entries in its report. An import Einar runs with this account appears as it; SQL run through the connector doesn't |
| In a client's list of editors | Not shown: Einar marked it as Litljómi's on 2026-12-15, with his own ([operations.md](operations.md), section 5). **It never invites or cancels an invitation in a client's tenant** unless Einar asks for exactly that; on `demo` it may, to addresses Einar controls |
| Removing it | Einar runs `provision remove-editor` with every tenant's id ([operations.md](operations.md), section 5): access ends at the next request. The sign-in itself ends when he changes the password or deletes the account. Supabase's dashboard is separate: he signs out there |

**`demo` is the agents' playground** (decision 84). There an agent creates, changes, publishes, unpublishes and deletes content as it likes, for good included, without asking. Nobody relies on what is in it: the checks that publish there make their own entries. The freedom ends where something else is touched:

- **It is content, through the CMS.** The tenant's set-up (its status, memberships, site addresses and secrets), SQL that writes and the demo site's deploys follow the ordinary rules.
- **The database, the worker, the mail and the plan's storage and traffic are every client's.** No load tests or bulk uploads there: use a local stack.
- **The site is public.** Made-up content only, nothing of a client's and no personal data.

**What `demo` holds between tests,** so that the next session knows what it's looking at: three published events („test“, a plain one; „Vorhátíð í garðinum“, with formatted text and the library's one image; „Smiðja fyrir börn“, which links to it), the published events page, the site info page as a draft, and the boundary check's draft (section 11, never published). Set up on 2026-12-11; what was there before is in the trash until it is deleted 30 days later. A test makes its own entries and puts them in the trash afterwards. „test“ is the one to publish again unchanged.

**In a client's tenant:**

- An agent may open and read it when its task concerns that client.
- It changes content only when the task asks for it, and publishes, unpublishes or deletes only on Einar's word.
- Tests run on `demo` or a local stack. If only the client's own tenant will do, Einar approves it first; the test is a new entry of its own, never an existing entry or a single page, stays unpublished, and goes to the trash afterwards. (Trashing a published entry takes it off the site, and a draft has no history to go back to.)

## 2. Auth settings

Set by hand. The local equivalents are in `supabase/config.toml` and pinned by `tools/checks/__tests__/supabase-config.test.ts`.

| Setting | Hosted value | Local equivalent | Why |
|---|---|---|---|
| Self sign-up | **Off** | `[auth] enable_signup = false` | Invitation only (§4.4) |
| Email provider | **On** | `[auth.email] enable_signup = true` | Turning it off disables email and password sign-in altogether (decision 17). It also keeps magic links and codes available, which the templates and the code length stop (decisions 72.1, 72.3) |
| Other providers | All off: phone, anonymous, OAuth, SAML, WebAuthn, passkeys | defaults | Enabling any needs the hook's allow-list revisited |
| Confirm email; secure email change | **On**, both | `enable_confirmations`, `double_confirm_changes` | An email change needs both addresses (decision 19). Without the first, the second has no effect |
| Minimum password length | **10** | `minimum_password_length = 10` | A longer minimum for new passwords (decision 113.8). The CMS tells the editor this number; below |
| Password requirements; leaked password protection | None; **on** | `password_requirements = ""`; the local Auth has no leaked-password check | No rule about which characters; a new password found among known leaked ones is refused (decision 113.8) |
| Secure password change | **On** | `secure_password_change = true` | Decision 21; the behaviour is below |
| Email OTP length | **10** | `otp_length = 10` | The longest Auth allows (decision 72.3) |
| Email OTP expiration | **86400** s, 24 hours | `otp_expiry = 86400` | An invitation survives until it is read (Einar, 2026-11-17). It applies to every link and code, for every tenant. The dashboard's warning about it is expected: don't lower the value to clear it |
| Token verifications | **30 per 5 minutes per address** | `token_verifications = 30` | The bound on guessing an emailed code or link |
| TOTP | Enrolment and verification on | `[auth.mfa.totp]` | The console needs `aal2` |
| JWT expiry | **3600** s | `jwt_expiry = 3600` | Bounds how long a token outlives a revocation |
| Custom Access Token hook | **Enabled**, Postgres, `private.sign_in_access_token` | `[auth.hook.custom_access_token]` | §4.4. Section 4 |
| SMTP | SendGrid (section 6) | a local mail catcher | Supabase's own sender delivers only to the team |
| Emails per hour | 100 | `email_sent = 60` | Auth's default after enabling SMTP is 30 |
| Site URL; redirect URLs | `https://vefstjorn.is`; exactly `https://vefstjorn.is/auth/confirm` | `http://localhost:3100` | No wildcard, no localhost |
| Email templates | Section 3 | `supabase/templates/` | |

`GET $NEXT_PUBLIC_SUPABASE_URL/auth/v1/settings` with the publishable key returns the public ones: `disable_signup` true, `mailer_autoconfirm` false, `external.email` true and every other provider false.

**The two password settings** (decision 113.8) are on the email provider's settings in the dashboard, where the code length is (`/dashboard/project/<project-ref>/auth/providers?provider=Email`, „Minimum password length“ and „Prevent use of leaked passwords“; set there on 2026-12-29): the minimum password length, and the switch that prevents the use of leaked passwords, which Supabase offers from the Pro plan up. The required characters stay at none.

- **They bind a password when it is set:** at an invitation, a reset, a change on the account page, and through the admin API. A password chosen before them still signs in, however short and whether or not it has leaked: Auth then says so beside the session (`weak_password`), which the CMS doesn't read (Auth v2.197.0, read in its source on 2026-12-29; the short one is tested locally in `tests/integration/src/auth-sign-in.test.ts`).
- **The minimum is also in the CMS's text:** `PASSWORD_MIN_LENGTH` in `apps/cms/src/i18n/is.ts`, which the hint under the field and the refusal state. A repository check holds `config.toml` to it; nothing holds the dashboard to it. To change the number, deploy the code first and then change the setting. Auth counts bytes, so „þ“ or „ö“ counts as two: a password is never refused for being shorter than the hint allows. (One over 72 bytes is refused by Auth as invalid, as before, and the page then only says that it could not be saved.)
- **The leaked-password check can't be tried locally.** Auth asks haveibeenpwned.org's list of leaked passwords; when that can't be reached within 5 seconds, Auth's default is to accept the password (v2.197.0), and whether the hosted project keeps that default isn't known. **With the check on, Auth also asks that list at every password sign-in,** to say `weak_password` beside the session; a failure there is only logged and never refuses the sign-in, at the cost of up to those 5 seconds (the same source). What the CMS says of such a refusal is tested against the installed auth-js with Auth's answer as its source writes it (`apps/cms/src/lib/supabase/__tests__/weak-password.test.ts`).

**URL check.** Before any request to the hosted project, check that `$NEXT_PUBLIC_SUPABASE_URL` is a hosted project URL and is the hosted project's, and prints the target host (a local address is refused; `<project-ref>` comes from Einar's Supabase dashboard, never from a repository file). It exits 1 on a mismatch, so it runs at the start of the same shell command as the requests it guards, and nothing after it runs:

```sh
if [ "$NEXT_PUBLIC_SUPABASE_URL" = 'https://<project-ref>.supabase.co' ] \
  && printf '%s\n' "$NEXT_PUBLIC_SUPABASE_URL" | grep -Eqx 'https://[a-z0-9]{20}\.supabase\.co'
then printf 'target: %s (ok)\n' "${NEXT_PUBLIC_SUPABASE_URL#https://}"
else echo 'NEXT_PUBLIC_SUPABASE_URL is not the hosted project: stop'; exit 1; fi
```

**Sign-up check, safely.** In the same shell command as the URL check above, after it prints `(ok)`. It uses `<signup-test-address>`, a throwaway address Einar controls, never a real editor's, and a random password that is piped, never on a command line, and never used again:

```sh
openssl rand -hex 16 | jq -Rc '{email: "<signup-test-address>", password: .}' \
  | curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/signup" \
      -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" -H 'Content-Type: application/json' --data @- \
  | jq -r '.error_code // "no error_code: sign-up may be on"'
```

Expected: `signup_disabled` (HTTP 422), and `select count(*) from auth.users where email = '<signup-test-address>';` returns `0`. If the call instead succeeds, sign-up is on: an account now exists and a confirmation email may have been sent. Stop, turn sign-up off, have Einar delete that account in the dashboard (Authentication, Users, as in S10 of section 4, with its id from `select id from auth.users where email = '<signup-test-address>';`), record it, and tell Einar.

**How secure password change behaves** (Auth v2.197.0, verified locally on 2026-11-02): a session under 24 hours old changes the password without more; an older one gets `reauthentication_needed` and needs the emailed code; an account with an authenticator needs `aal2`; and every change ends the account's other sessions. The hosted version is Supabase's to update, so check this again if sign-in behaves otherwise. If the dashboard ever stops offering the setting, it can be set through the Management API, which needs a personal access token: Einar's, made for that one step and revoked after it.

## 3. Email templates

**HOSTED.** The **six** files in `supabase/templates/` are pasted unchanged into the hosted project's Auth templates, each with its subject from `supabase/config.toml`. A hosted project doesn't read the local files: without this it sends Supabase's English defaults, whose links sign in on GET. **After a change to a template, paste it again:** first check that the hosted body still equals the file's previous version (a difference means someone edited it there: stop and find out), then paste, save, and compare the saved body with the file after reloading the page: a scripted click on "Save changes" has been seen not to save. The dashboard's editor is Monaco: a script reads and sets its model, not the visible text.

| File | Template | Subject (`config.toml`) | What it carries |
|---|---|---|---|
| `magic_link.html` | Magic link (also sent for a sign-in code) | Innskráning í Litljómi vefstjórn | **No link, no token hash, no code**: only `{{ .SiteURL }}`, telling the editor to sign in with email and password there (decisions 72.1 and 72.2) |
| `confirmation.html` | Confirm sign-up (Auth sends it to a pending invitee on request) | Innskráning í Litljómi vefstjórn | **No link, no token hash, no code**: the same text as `magic_link.html` (decision 72.3) |
| `invite.html` | Invite | Þér er boðið í Litljómi vefstjórn | A link to `{{ .SiteURL }}/auth/confirm?token_hash=…&type=invite`; the editor then chooses a password |
| `recovery.html` | Reset password | Nýtt lykilorð í Litljómi vefstjórn | A link to `{{ .SiteURL }}/auth/confirm?token_hash=…&type=recovery` |
| `email_change.html` | Change email address | Staðfestu breytingu á netfangi | A link, to both addresses, to `{{ .SiteURL }}/auth/confirm?token_hash=…&type=email_change` |
| `reauthentication.html` | Reauthentication | Staðfestingarkóði | The reauthentication code (`{{ .Token }}`), for a password change from a session over 24 hours old |

`{{ .SiteURL }}` is the Site URL above. The confirm page verifies nothing until the editor presses its "Halda áfram" button (a POST), so a link works in any browser and a mail scanner opening it does not use it up (decision 41.1); it accepts `invite`, `recovery` and `email_change` links and refuses `email` (a magic link). **No hosted template may link to `{{ .ConfirmationURL }}`:** that link is used up on GET. The magic-link and confirmation templates are what stop magic-link and code sign-in (section 4): a copy that regains a link, a token hash or a code brings them back.

Links carry `clicktracking="off"`, enforced by a test, so SendGrid doesn't route them through its tracker.

## 4. Verifying sign-in

**HOSTED.** What keeps sign-in right on the hosted project is three things together, and all three live in the dashboard, where a change can undo them silently: the hook, the six templates and the code length. Auth reports every emailed link as `otp`, so the hook can't refuse a magic link without also refusing invitations.

**When to run it** (decision 20): after any change to hosted Auth settings, templates or hooks, whether in the dashboard, through the Management API or by a configuration push; after enabling the hook on a new project; after a restore; and before a client's launch or any other acceptance.

**Who:** an agent runs the dashboard and SQL checks and the public `curl` requests, in a browser session Einar signed in to; Einar invites and deletes the test account, reads its mailbox and does every sign-in. Record the date, the trigger and each result in [history.md](history.md), without secrets.

**The test account** is `<hook-test-address>`, a throwaway address Einar controls, invited fresh each time (S5) and deleted at the end (S10). It has no membership.

**Checks, in this order, and expected results:**

| # | Check | Owner | Expected |
|---|---|---|---|
| S1 | Authentication hooks page | Agent | Custom Access Token hook **enabled**, Postgres, `private.sign_in_access_token` |
| S2 | Function and grants: section 12, "The hook", step 2, statements 2a–2f, each on its own | Agent | As there: execute only for the owner and `supabase_auth_admin`, which has nothing else in `api`, `cms` or `private`; not `SECURITY DEFINER`; `search_path` empty; the old `private.passwordless_access_token` gone |
| S3 | Hosted templates and code length: the Auth email templates page and the email provider's settings | Agent | Each of the six hosted templates has the subject and the body of its repository file (section 3), so `magic_link` and `confirmation` hold no `{{ .ConfirmationURL }}`, `{{ .TokenHash }}` or `{{ .Token }}` and no placeholder but `{{ .SiteURL }}`; Email OTP Length **10**; Email OTP Expiration **86400**; Token verifications **30 per 5 minutes** per address |
| S4 | Sign-up and anonymous sign-in, with the publishable key (commands below), then S4c in the SQL editor | Agent | Both refused with HTTP **422**, no token: sign-up `signup_disabled`; anonymous `signup_disabled` or `anonymous_provider_disabled` (record which); S4c `0` |
| S5 | Invite: Einar invites the test account from the dashboard (Authentication, Users, "Invite user"), opens the mail in a private browser window and presses "Halda áfram" | Einar | The mail ("Þér er boðið í Litljómi vefstjórn") links to `https://vefstjorn.is/auth/confirm?token_hash=…&type=invite`; opening it shows only the confirm page and its button; the button's POST signs in and opens the set-password page; Einar sets a throwaway password and reaches the CMS |
| S6 | Password sign-in: Einar signs out, then signs in at `/login` with a wrong password, then with the right one | Einar | Wrong password: "Innskráning tókst ekki. Athugaðu netfang og lykilorð og reyndu aftur." (decision 72.5); right password: signed in |
| S7 | Reset: Einar signs out, uses "Gleymt lykilorð?" for the test account, opens the mail and presses "Halda áfram", sets a new password; signs out; signs in with the old password, then with the new one, and stays signed in | Einar | The mail ("Nýtt lykilorð í Litljómi vefstjórn") links to the confirm page with `type=recovery`; the button's POST opens the set-password page; the old password gets S6's message; the new one signs in |
| S8 | Magic-link and code request, with the publishable key (command below), for the test account; Einar reads the mail that arrives | Agent (request), Einar (mailbox) | HTTP **200**; the mail ("Innskráning í Litljómi vefstjórn") says that sign-in is with email and password at `https://vefstjorn.is`, and holds **no link to `/auth/confirm`, no token hash and no code**: no run of digits, and no `token_hash` anywhere in the message source ("show original" or equivalent) |
| S9 | SQL editor (S9a–S9c), while the test account still exists and Einar is still signed in from S7 | Agent | S9a: one id (`<test-account-id>`); S9b: every method on the project is `password`, `otp` or `totp`; S9c: `password_rows` at least `1` |
| S10 | Einar deletes the test account in the dashboard (Authentication, Users); then S10a and S10b | Einar (deletion), agent (SQL) | The account is gone: S10a and S10b each **0** |

**S4 and S8 requests.** Each in one shell command that starts with section 2's URL check, so a wrong URL stops it before anything is sent. They print only error codes and HTTP codes.

- **S4a, sign-up:** section 2's sign-up check, as written. Expected `signup_disabled`.
- **S4b, anonymous sign-in** (a sign-up with no address and no password):
  ```sh
  printf '{}' | curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/signup" \
      -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" -H 'Content-Type: application/json' --data @- \
    | jq -r '.error_code // "no error_code: anonymous sign-in may be on"'
  ```
  Expected `signup_disabled` or `anonymous_provider_disabled`.
- **S4c** (SQL editor). Expected `0`:
  ```sql
  select count(*) from auth.users where is_anonymous;
  ```
- **S8, magic-link and code request,** for the test account only (`create_user: false`, so no account is made):
  ```sh
  jq -nc '{email: "<hook-test-address>", create_user: false}' \
    | curl -s -o /dev/null -w 'otp request: HTTP %{http_code}\n' -X POST "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/otp" \
        -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" -H 'Content-Type: application/json' --data @-
  ```
  Auth spaces the emails it sends to one address, so S8 runs at least a minute after S7's reset mail. A `429` there means: wait a minute and repeat once.

**S9 (SQL editor).** Three statements, each run on its own with its result recorded (section 1).

- **S9a.** The test account's id. Expected one row; record it as `<test-account-id>` (not secret).
  ```sql
  select id from auth.users where email = '<hook-test-address>';
  ```
- **S9b.** Every sign-in method on the project. Expected only `password`, `otp` and `totp` rows; any other method is a token the hook should have refused.
  ```sql
  select authentication_method, count(*) from auth.mfa_amr_claims group by authentication_method order by authentication_method;
  ```
- **S9c.** The test account's password sign-in from S7. Expected `password_rows` at least `1`.
  ```sql
  select count(*) filter (where c.authentication_method = 'password') as password_rows,
         count(*) as all_rows
  from auth.mfa_amr_claims c join auth.sessions s on s.id = c.session_id
  where s.user_id = '<test-account-id>';
  ```

**S10 (SQL editor), after Einar's deletion.** Two statements, each run on its own.

- **S10a.** Expected `0`.
  ```sql
  select count(*) from auth.users where id = '<test-account-id>';
  ```
- **S10b.** Expected `0`.
  ```sql
  select count(*) from auth.users where email = '<hook-test-address>';
  ```

**Success:** S1 to S10 each as expected. The S6 and S7 messages are the CMS's own; a sign-in that fails with "Of margar tilraunir í bili." is the rate limit, not a pass or a fail: wait five minutes and repeat the step.

**If any check fails:** stop; do not provision or invite anyone. **Keep the test account**: it is evidence until step 4 below.
1. **Record the evidence** (no secrets): which checks failed and what was seen, the time, the test account's id, and S9's results. If the run stopped before S9, run S9 now.
2. **Assess the window** in which the configuration may have been wrong: from the last passing run of this procedure (or the last recorded Auth configuration change, whichever is earlier) until now. With Einar for the dashboard's Auth logs. Each query is run on its own; `<window-start>` is the start of the window.
   - **S1 or S2 failed** (the hook off or wrong): tokens may have been issued for any method. The sessions started in the window, by method:
     ```sql
     select c.authentication_method, count(*) from auth.mfa_amr_claims c join auth.sessions s on s.id = c.session_id where s.created_at >= '<window-start>' group by c.authentication_method;
     ```
   - **S3 or S8 failed** (a template with a link or code, or a shorter code): a magic-link or code sign-in looks like an `otp` session. The `otp` sessions started in the window, with their accounts, are compared with the invites, resets and email changes the Auth logs show as sent; any other is listed for Einar:
     ```sql
     select s.user_id, s.created_at from auth.mfa_amr_claims c join auth.sessions s on s.id = c.session_id where c.authentication_method = 'otp' and s.created_at >= '<window-start>' order by s.created_at;
     ```
   - **S4 failed** (sign-up or anonymous sign-in on): the accounts created in the window:
     ```sql
     select id, email, created_at from auth.users where created_at >= '<window-start>' order by created_at;
     ```
   - **S5, S6 or S7 failed** (a link or a password doesn't sign in): editors can't sign in, but nothing was let in. There is no window to assess; go to step 3.
   - Every access token issued in the window is distrusted until `jwt_expiry` (3600 seconds) has passed after the revocation in step 3, and the actions of any account found above are listed for Einar to review.
3. **Fix:** restore what failed (the hook: section 12, "The hook", step 3; the templates: section 3; the code length and the other settings: section 2), and re-run S1 to S3. After a failed S1, S2, S3, S4 or S8, revoke all sessions (section 12, "The hook", step 4) and record the time.
4. **Delete the test account** only now (S10).
5. **Run the procedure again from S1** with a fresh invite; record the failure, the window assessment and the fix, and tell Einar. He decides what happens to any account found in step 2.

## 5. Data API and role limits

- **Exposed schemas: `api` only** (§4.2). With the publishable key, `GET /rest/v1/` with `Accept-Profile: <schema>` answers `406` for `public`, `cms`, `private` and `graphql_public`. `public` stays unexposed; if it ever must be exposed, turn off "Automatically expose new tables" first (decision 44).
- **Statement timeouts** come from the migrations: `service_role` 10 s, `authenticated` 3 s. Check them with:
  ```sql
  select rolname, rolconfig from pg_roles where rolname in ('service_role', 'authenticated', 'authenticator');
  ```
  That the 10 s applies to requests over REST is tested locally (`tests/integration/src/service-role-timeout.test.ts`).

**The security advisor** (§8.5). `pnpm db:test` runs it on the local database and fails on a warning or an error. The production project's own sees more: the exposed schemas and Auth's settings. A session reads it with the Supabase connector (`get_advisors`, type `security`), which only reads, **after a deploy that brought a migration and after a change to an Auth setting.** Not with `supabase db advisors --linked`: that leaves out the `info` notices unless told otherwise, and sets up a login role on the project first. These are the accepted notices. On 2026-12-28 there was one more, `auth_leaked_password_protection`, which is no longer accepted: the leaked-password check is on (decision 113.8; section 2), so that notice now means it has been turned off.

| Notice | Why it is accepted |
|---|---|
| `rls_enabled_no_policy` (info), `cms.invitations`, `cms.invitation_sends` and `cms.revoked_editors` | Meant so: only `service_role` reaches them, and with no policy nobody else could, even if granted (decision 94) |
| `rls_enabled_no_policy` (info), `cms.release_expiries` | Meant so, in the same way: the worker's own record of when each release fell due for deletion, which only `service_role` reaches (decision 107; accepted by Einar, 2026-12-28) |
| `rls_enabled_no_policy` (info), `cms.editor_mails` | Meant so, in the same way: the record of mail to editors, which only `service_role` reaches, through its functions (decision 113.3; migration `20261229120000_editor_mail`; accepted by Einar, 2026-12-29, with its release) |
| `rls_enabled_no_policy` (info), `cms.link_reads` | Meant so, in the same way: which release each tenant's links were last read from, which only `service_role` reaches (migration `20270103110000_link_check`; accepted by Einar, 2027-01-02, once the grants on production were read: `anon` and `authenticated` have none, on the table or on a column) |
| `auth_otp_long_expiry` (warning) | An invitation lasts 24 hours (Einar, 2026-11-17; section 2) |

Any other is a finding: fix it, or put it to Einar. Accepting one is his, and adds a row here.

## 6. Mail

Auth's SMTP settings, entered by Einar: host `smtp.sendgrid.net`, port `587`, user `apikey`, password a SendGrid key restricted to **Mail Send**, and the sender below. The CMS's own mails use SendGrid too, through the `CMS_ALERT_*` and `CMS_NOTIFY_EMAIL_FROM` variables (section 9). Vercel doesn't show their values. Without the `CMS_ALERT_*` variables the CMS sends no mail: an invitation to an address that already has an account says that it couldn't be sent, the sweep sends no mail to editors and claims none, and a request for help says that it couldn't be sent. `CMS_NOTIFY_EMAIL_FROM` alone enables nothing. The mails to editors of decision 113.3 also need `CMS_PUBLIC_URL`, for the link to the entry; without it the sweep sends none.

**The addresses (decision 112).** iCloud receives mail for `vefstjorn.is`; SendGrid sends for it.

| Address | For | Set in |
|---|---|---|
| `notifications@vefstjorn.is`, name „Litljómi vefstjórn“ | Mail to clients' people: Auth's mail, the CMS's invitation of an editor whose address already has an account, and the mails to an editor of decision 113.3 (a publish still unconfirmed and its resolution; the receipt of a request for help) | Auth's SMTP sender; `CMS_NOTIFY_EMAIL_FROM` |
| `status@vefstjorn.is`, name "Litljómi CMS" | Internal mail the CMS sends: the alerts, the notice of each new editor (decision 94), and a request for help on its way to Litljómi, which carries the editor's own address as Reply-To | `CMS_ALERT_EMAIL_FROM` |
| `ops@vefstjorn.is` | Receives the alerts, the notice of each new editor, and Healthchecks.io's mail | `CMS_ALERT_EMAIL_TO`; the check's email at Healthchecks.io |
| `einsi@vefstjorn.is` | People writing to Litljómi: the Help dialog's address, which also receives the requests sent from the dialog's form (`privileged/mail/editor-mail.ts` reads it from the same place). Sent from iCloud. **A request for help goes here and not to `ops@`:** it is a person writing, not an alert (Einar, 2026-12-30) | `is.ts` |

**A help request can land in Junk.** The first one that arrived, on 2026-12-30, did, in the iCloud mailbox of `einsi@`; why isn't known. Nobody else would notice, since the editor has their receipt by then. So Einar has `status@vefstjorn.is` among his iCloud contacts, whose mail Apple says doesn't go to Junk ([Apple's page](https://support.apple.com/en-us/102376)). A second request, sent once it was there, came to the inbox. If the sender or the mailbox changes, add it again and send a request from `demo`. The alerts have the same sender.

**One quota for all of it.** Auth's mail (the invitations and password resets that let people in), the alerts and the CMS's own mail to editors go through the same SendGrid account and count against the same sending limit: if it ran out, nobody could be invited or reset a password until it was renewed. Requests for help are bounded by the database (20 a day per tenant, each with its receipt). **Mails about unconfirmed publishes, and about withdrawals by a set time that did not go through, have no limit per account or tenant,** only five in a sweep: a site that is down while many entries are published gives one mail for each entry, and a second when it is confirmed. **The plan's limit is 50,000 mails a month,** of which 716 were used in December 2026 when Einar looked, on 2026-12-30. It is looked up again when the plan changes ([operations.md](operations.md), section 12).

**Switched on 2026-12-28.** A changed Vercel variable takes effect only with a new production deployment or a redeploy; Auth's sender needs none. Without `CMS_NOTIFY_EMAIL_FROM`, editors' invitations go from the alerts' sender. **SendGrid's open and click tracking are off** for the whole account (Einar, 2026-12-28), so they are off for every application that sends through it and doesn't set its own. An Auth mail sent after the change held no tracking image; it has no link SendGrid could rewrite, so click tracking was not tested by mail.

SendGrid's Sender Authentication must show `vefstjorn.is` and `litljomi.is` verified, and `dig +short TXT _dmarc.<domain>` exactly one DMARC record for each. On `vefstjorn.is` iCloud's MX, SPF and `sig1` DKIM records stand beside SendGrid's. Changing an email record is Einar's decision.

## 7. Vercel and DNS

**Both Hub projects** build from this repository: `vefstjorn` from `apps/cms`, `vefstjorn-demo` from `apps/demo-site`. Regions, the `noindex` header and the cron are in each app's `vercel.json`. Node.js 22. The team is on Pro.

**The `production` branch is the deploy switch.** It is both projects' Production Branch, and their Ignored Build Step skips everything else:

```sh
if [ "$VERCEL_ENV" = "production" ]; then exit 1; else exit 0; fi
```

(Vercel builds when the command exits 1.) **So merging to `main` deploys nothing.** Each app's `vercel.json` also turns Git deployments off for every other branch (`git.deploymentEnabled`), so a push there builds and deploys nothing; the Ignored Build Step stays as the second lock. Vercel may still record a preview of `vefstjorn-demo` for such a push and cancel it at once ("the commit didn't affect this project"), and a pull request may show it as `Skipped - Not affected` (decision 87). A branch cut before 2026-12-11 still shows cancelled ones. Advancing `production` is [operations.md](operations.md), section 8. A redeploy of a production deployment still builds, which is how a changed variable takes effect.

**Deployment protection:** Vercel Authentication with Standard Protection. Production domains stay public, which the live check needs (§7.4); every `*.vercel.app` address is protected.

**The sweep** is the cron in `apps/cms/vercel.json`, every minute. Vercel sends `CRON_SECRET` and the route checks it. Delivery is best effort: a run can be missed or doubled, and the sweep tolerates both. `/api/cron/sweep` and `/api/internal/worker` answer `401` without the right secret.

**Setting a variable.** `vercel env` acts on the project its folder is linked to, so each project has an empty folder of its own outside the repository, `~/vercel-link/<project>`, linked by Einar. Check which project a folder is linked to before using it. On 2026-11-23 `~/vercel-link/vefstjorn` held no link; until it is linked again, name the project or its id instead.

**DNS.** `vefstjorn.is` points at Vercel. Nothing in a client's zone is ever changed for the Hub.

**`vefstjorn-demo`'s firewall** still lists some of Vercel's OWASP rule groups in log mode, left from a test in November. The ruleset itself is off, and nothing was charged for it between 2026-11-27 and 2026-12-10.

## 8. Secrets

Every hosted secret is made for this project alone. Rotating one is in [operations.md](operations.md), sections 3 and 4. Who may hold which is a guarantee (§8.2).

| Secret | Made by | Stored in | Read by |
|---|---|---|---|
| Supabase secret key | Supabase's API keys page | `vefstjorn` (`SUPABASE_SECRET_KEY`); Einar's `.env.production.local` | The privileged zone; `tools/cli` in Einar's terminal |
| Internal worker secret | 32 random bytes, piped in by Einar | `vefstjorn` (`CMS_INTERNAL_SECRET`) | The CMS, to call itself |
| Cron secret | The same | `vefstjorn` (`CRON_SECRET`) | Vercel Cron and the sweep's route |
| The heartbeat's address | Healthchecks.io, when Einar makes the check | `vefstjorn` (`CMS_HEARTBEAT_URL`) | The sweep. Whoever has it can send false signals both ways: a healthy sweep, which would hide an outage, or a failed one, which would raise a false alarm. It opens nothing in the CMS or its data. **Our code never logs it, but Vercel may show it:** its Runtime Logs list a function's outgoing requests with their URL, to members of the Vercel team only |
| Umami API key | Einar, in Umami, signed in as `vefstjorn` (Settings, API keys): a key of the CMS's view-only account (section 1; decision 100). Revoked there, it stops working at once | `vefstjorn` (`UMAMI_API_KEY`, production only, Sensitive) | The analytics page's loader (`apps/cms/src/lib/analytics/umami.ts`), which sends it only to `UMAMI_API_URL` as a bearer token and never logs it. Whoever has it can read the figures of the websites in the team „Vefstjórn“, and nothing in the CMS or its data, or in Umami beyond that. Rotating it: [operations.md](operations.md), section 4 |
| A site's webhook secret | Einar, one per site | Supabase Vault, by `provision site`; the site's `CMS_WEBHOOK_SECRETS` | The worker; the site |
| A site's preview secret | Einar, one per site | Vault, by `provision preview-secret`; the site's `CMS_PREVIEW_SECRETS` | The token route and the preview endpoint; the site |
| SendGrid keys (Mail Send only) | Einar | Auth's SMTP settings; `vefstjorn` (`CMS_ALERT_SMTP_PASSWORD`) | Auth; the worker |
| Database password | Einar | His password manager | Einar, at the CLI's prompt |
| CLI logins (Supabase, Vercel, GitHub) | Einar | Each CLI's own store on his machine | The CLIs |
| JWT signing keys | Supabase | Supabase | Nobody exports them: a holder could issue tokens without the hook |

A generated secret goes straight into the CLI that stores it and is never shown:

```sh
openssl rand -base64 32 | vercel env add CRON_SECRET production --sensitive --cwd ~/vercel-link/<project>
```

## 9. Environment variables

The same set as `.env.example` (`tools/checks/__tests__/env-example.test.ts` checks that the first column of this table and the `NAME=` lines of `.env.example` match both ways). Values are set per Vercel project (section 7) and, for local work, in `.env.local` (the local stack's values); the hosted values that `tools/cli` reads are in Einar's `.env.production.local` (section 10).

| Variable | Used by | Secret | Value and where it comes from | Set on |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | CMS app; `tools/cli` locally | No (public) | `https://<project-ref>.supabase.co`, the project URL on the API settings page | `vefstjorn`; `.env.production.local` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | CMS app (browser and server) | No (public by design; RLS and grants protect data) | The project's publishable key (API keys page) | `vefstjorn`; `.env.production.local` |
| `SUPABASE_SECRET_KEY` | `apps/cms/src/privileged/**`, `tools/cli` | **Yes** | The project's secret key (API keys page); entered by Einar (section 8) | `vefstjorn`; Einar's `.env.production.local` |
| `CMS_INTERNAL_SECRET` | CMS app (worker trigger, header `x-cms-internal-secret`) | **Yes** | 32 random bytes, generated and piped into the CLI by Einar (section 8) | `vefstjorn` |
| `CRON_SECRET` | CMS app (`/api/cron/sweep`), Vercel Cron | **Yes** | 32 random bytes, generated and piped into the CLI by Einar (section 8) | `vefstjorn` |
| `CMS_PUBLIC_URL` | CMS app (worker trigger URL; secure session cookies when the URL is not local; the links in the CMS's own mails. Unset: no invitation to an existing account, and no mail to an editor from the sweep) | No | `https://vefstjorn.is` | `vefstjorn` |
| `CMS_ALERT_SMTP_HOST` | CMS app (`privileged/worker/alert-email.ts`: alert emails, and every other mail the CMS sends itself, section 6) | No | `smtp.sendgrid.net` (SendGrid, decision 50.5). Unset: no alert email (alerts stay in the server log and the audit log), and no other mail of the CMS's own | `vefstjorn` |
| `CMS_ALERT_SMTP_PORT` | CMS app (alert emails) | No | `587` (STARTTLS, required for any non-loopback host); `465` for implicit TLS. Default `587` | `vefstjorn` |
| `CMS_ALERT_SMTP_USER` | CMS app (alert emails) | No | `apikey` (SendGrid's SMTP user name) | `vefstjorn` |
| `CMS_ALERT_SMTP_PASSWORD` | CMS app (alert emails) | **Yes** | A SendGrid API key with Mail Send only; entered by Einar (section 8) | `vefstjorn` |
| `CMS_ALERT_EMAIL_FROM` | CMS app (alert emails, the notice of a new editor, a request for help on its way to Litljómi) | No | The internal sender (section 6) | `vefstjorn` |
| `CMS_NOTIFY_EMAIL_FROM` | CMS app (`privileged/editors/mail.ts`, editors' invitations; `privileged/mail/editor-mail.ts`, the mails to an editor of decision 113.3) | No | Auth's sender (section 6). Unset: `CMS_ALERT_EMAIL_FROM` | `vefstjorn` |
| `CMS_ALERT_EMAIL_TO` | CMS app (alert emails, the notice of a new editor) | No | The platform admin's address(es), comma-separated | `vefstjorn` |
| `CMS_HEARTBEAT_URL` | CMS app (`privileged/worker/heartbeat.ts`, after a sweep in which no step failed) | **Yes** | The check's ping URL from Healthchecks.io, `https://hc-ping.com/<uuid>`; entered by Einar ([operations.md](operations.md), section 4). Read only in a production deployment. Unset: no heartbeat | `vefstjorn`, production only |
| `UMAMI_API_URL` | CMS app (`lib/analytics/umami.ts`, the „Tölfræði“ page) | No | Umami's address: `https://e.litljomi.is`. Must be `https` (plain `http` only on loopback, for a local mock). Unset, or without the key: the page says that the figures are not connected | `vefstjorn` |
| `UMAMI_API_KEY` | CMS app (`lib/analytics/umami.ts`) | **Yes** | An API key of the Umami user `vefstjorn` (section 8); entered by Einar | `vefstjorn`, production only |
| `CMS_DELIVERY_BASE_URL` | Sites (SDK release reading) | No | Public URL of the `delivery` bucket, as Storage shows it (expected `https://<project-ref>.supabase.co/storage/v1/object/public/delivery`) | Each site project |
| `CMS_TENANT` | Sites | No | The site's tenant slug: `demo`, `dld`, `labak` or `tort` | Each site project |
| `CMS_WEBHOOK_SECRETS` | Sites (revalidation route) | **Yes** | The site's webhook secret; two, comma-separated, during rotation; entered by Einar | Each site project, its own secret only |
| `CMS_PREVIEW_SECRETS` | Sites (preview route) | **Yes** | The site's preview secrets, comma-separated; the same value is stored in Vault with `provision preview-secret` (section 8); entered by Einar | Each site project, its own secret only |
| `CMS_PREVIEW_BASE_URL` | Sites (preview endpoint; read only in draft mode) | No | The CMS origin: `https://vefstjorn.is` | Each site project |
| `CMS_MEDIA_HOST` | Sites (`next/image` `remotePatterns`) | No | The host of `media-public` public URLs (expected `<project-ref>.supabase.co`) | Each site project |

Sites hold no Supabase credentials and no API URL (§8.1): they read only public Storage files (`delivery`, `media-public`) and receive signed webhooks.

## 10. Scripts that read the production env file

`tools/cli` (`provision`, `boundary-check`, `migrate-drafts`, `backfill-list-details`, `friction`) and the webhook-secret script of [operations.md](operations.md) section 3 need the hosted project's secret key, so they are Einar's to run, and they follow these rules.

**Keeping secrets off command lines.** A command line is visible to every user of the machine (`ps`) and to process auditing; a pipe is not. So in a script curl reads its headers, URL and body as a configuration on standard input (`curl -q --config -`; `-q` first, so `~/.curlrc` is not read), written by `printf`, a shell builtin, so its arguments never become a program's command line; request bodies are built by `jq` from values it reads on standard input; responses stay in shell variables. The values read from `.env.production.local` stay in the script's own shell variables and are never exported, so no process's environment holds them either. The secret key therefore never appears on any command line, and nothing is written to a file (pipes only: no temporary files and no here-documents). Never run a script with `bash -x` or `set -x`. It prints only the target host, HTTP codes (or a curl error number), error codes and results that hold no secret.

**Reading `.env.production.local` without executing it.** A script never sources `.env.production.local` (`. ./.env.production.local` runs every line as shell code in a shell that holds the secret key, and a later duplicate line silently wins, which could send the key to another host). It reads only the names it needs, line by line (the `env_value` function in that script), and refuses to send anything when:
- a name is assigned zero times or more than once, or not on a plain `NAME=value` line (an `export NAME=…` line or spaces around `=` count as assignments and are refused; comment lines are ignored);
- a value contains characters that cannot occur in it: `NEXT_PUBLIC_SUPABASE_URL` must be exactly `https://`, 20 lowercase letters or digits (the project reference) and `.supabase.co`, with nothing before or after; the keys may contain only letters, digits, `.`, `_` and `-` (this also keeps quotes, spaces, `$`, `%`, `\` and a stray carriage return out of the curl configuration);
- the URL is not the hosted project's: Einar passes the project reference as `EXPECT_REF`, taken from his Supabase dashboard (or his own records), never from a repository file, and the URL must be `https://$EXPECT_REF.supabase.co`.

A refusal prints a `FAILED:` line naming the variable, never its value. Before its first request, a script prints the target host (`target: <project-ref>.supabase.co`). A local-stack URL (for example `http://127.0.0.1:54321`, as `.env.local` holds for local work) is refused, so a script can never run against the local stack by mistake; the scripts read the separate file `.env.production.local`, which holds the hosted project's values, and `.env.local` is not swapped. If the hosted URL or a key has another shape, stop and report; do not loosen the check.

## 11. `boundary-check`: A1–A4 on the hosted project

**Einar runs it,** in his own terminal, from the repository root (it reads the secret key). One line:

```sh
pnpm --silent --filter @litljomi/cli cli boundary-check --labak-tenant-id '<labak-tenant-id>' --demo-tenant-id '<demo-tenant-id>' --expect-ref '<project-ref>'
```

It is `provision`'s sibling and has the same safety rules (section 10): `.env.production.local` read as text, never executed, with the `env_value` rules, now also for `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (used for the anon and editor requests); `--expect-ref` required; HTTP only, to `https://<project-ref>.supabase.co` only, keys and tokens in headers only, no redirect followed; no database connection and no SQL. It prints no key, token, link or response body, only statuses, error codes and messages, and ids.

**Setup, before any check.** If a setup step fails, the tool prints `FAILED: setup: …`, runs no checks and prints no `RESULT` line.
1. It confirms, read-only (`api.worker_previous_release` with the secret key), that each tenant id is the tenant its flag names, from the slug in its latest release's bundle path. Swapped ids, or a tenant with no delivered release, are refused before anything is created or changed.
2. It finds or creates the two test editors, `einsi+a-labak@litljomi.is` and `einsi+a-demo@litljomi.is`, through the Auth admin API: created confirmed (`email_confirm`), with no password and no invitation, so no email is sent. An existing user is reused.
3. It gives each a session through `generate_link` and the hashed token's verification, with no email: since decision 72 a recovery link, which Auth reports as `otp` and the sign-in hook allows (decision 72.1). The test editors have no password and get none.
4. It adds the one membership (`api.admin_add_membership`, idempotent). It refuses to go on if a test editor is a member of any other tenant (`api.my_tenants`).

**Checks, one line each:**
- **A1:** schemas `cms`, `private`, `public` and `graphql_public` refused (406 `PGRST106`) for anon, each editor and the secret key, both as a table read (`Accept-Profile`) and as an RPC (`Content-Profile`). GraphQL is refused for anon and each editor.
- **A2:** each editor creates, or reuses (found by the title "A1–A4 grensupróf (prófun)"), one draft in its own tenant (`news` in `labak`, `event` in `demo`) and saves it. Creating an entry in, or saving the draft of, the other tenant is refused (`P0001 not_found`). Its `api.entry_list` shows no row of another tenant.
- **A3:** `api.worker_previous_release` succeeds with the secret key and is refused (`42501`) for anon and each editor. It is read-only, and unlike `worker_sites` it returns no secret.
- **A4:** each editor uploads, or finds and downloads, its own 14-byte JPEG at `media-private/<tenant-id>/<fixed id>/a.jpg` and reads it back. "Already existed" counts only after a download with the same bytes, and the line says so. Refused: an upload into the other tenant's prefix; reading the other tenant's test object; an upsert or update of its own object (it is then downloaded again, unchanged); a delete of its own object (still there afterwards); any upload to `media-public` or `delivery`. The refused writes use fresh paths each run, so an earlier object can never make a refusal look like a pass. The secret key is never used for a storage write or delete.

**What it leaves on the hosted project:** two users with one membership each, two drafts titled "A1–A4 grensupróf (prófun)", and two 14-byte objects in `media-private`. These drafts show in the CMS lists ("Fréttir" for `labak`, "Events" for `demo`): never publish them. Each run saves the drafts once more, so their version goes up. Nothing is ever deleted; these leftovers cannot be removed without SQL.

**Reading the output:** `target: <project-ref>.supabase.co` first, then one line per check: `PASS <gate> <description> (<observed status and code>)` or `FAIL <gate> <description> (observed …, expected …)`. A transport error fails only its own check. After the checks come the test user ids and the entry and object ids, marked created or reused, and last `RESULT: <n> passed, <m> failed`. **A run passed only if it printed `RESULT: <n> passed, 0 failed`** (71 checks today). As for `provision`, never trust the exit code alone (`0` all passed, `1` refused or any check failed, `2` wrong arguments).

## 12. A new hosted project

**HOSTED.** For a separate staging project, or a move to another organisation. The order matters: sign-up is open on a new project until it is turned off.

1. Einar creates the project in an EU region and keeps the database password.
2. Auth settings (section 2), except the hook, SMTP and templates. Confirm with the sign-up check.
3. `alter role service_role set statement_timeout = '10s';` in the SQL editor. If it is refused, stop: the migrations contain the same statement.
4. Einar runs `supabase link` and `supabase db push`. `supabase migration list` shows nothing missing on either side.
5. Expose `api` only (section 5).
6. The hook, below, **before any account exists.**
7. SMTP and the email limit (section 6), then the Site URL, redirect URL and templates (section 3).
8. Section 4 in full, then `boundary-check` (section 11), once two tenants have a release.

### The hook

0. **No account exists yet.** Verify in the SQL editor: `select count(*) from auth.users;` returns `0`. If not, stop and report: an account was created before the hook, and Einar decides what happens to it before anything continues.
1. **Function present.** Applied by `supabase db push`. Verify: `select to_regprocedure('private.sign_in_access_token(jsonb)') is not null;` returns `true`.
2. **Function and grants (§4.5, "Auth hook grant").** Verify in the SQL editor with the six statements below, each run on its own with its result recorded (section 1). Any result other than the expected one: stop and report; do not change grants on the hosted project by hand.
   - **2a.** The function: owner, ACL, not `SECURITY DEFINER`, `search_path` pinned to `''`.
     ```sql
     select p.proowner::regrole as owner, p.proacl, p.prosecdef,
            'search_path=""' = any(p.proconfig) as search_path_empty
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname = 'sign_in_access_token';
     ```
     Expected: `proacl` grants `EXECUTE` only to the owner and `supabase_auth_admin`; `prosecdef` is `false`; `search_path_empty` is `true`.
   - **2b.** Who may execute it.
     ```sql
     select r as role, has_function_privilege(r, 'private.sign_in_access_token(jsonb)', 'execute') as can_execute
     from unnest(array['anon', 'authenticated', 'service_role', 'supabase_auth_admin']) r;
     ```
     Expected: `can_execute` is `true` for `supabase_auth_admin` only.
   - **2c.** `supabase_auth_admin` has nothing else in `api`, `cms` or `private`: schema privileges.
     ```sql
     select s as schema, has_schema_privilege('supabase_auth_admin', s, 'usage') as usage,
            has_schema_privilege('supabase_auth_admin', s, 'create') as can_create
     from unnest(array['api', 'cms', 'private']) s;
     ```
     Expected: `usage` is `true` for `private` only; `can_create` is `false` for all three schemas.
   - **2d.** Functions it may execute.
     ```sql
     select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('api', 'cms', 'private')
       and has_function_privilege('supabase_auth_admin', p.oid, 'execute');
     ```
     Expected: exactly one row, `private.sign_in_access_token(jsonb)`.
   - **2e.** Tables, views, their columns and sequences (one statement: three parts joined by `union all`).
     ```sql
     select c.oid::regclass, priv
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) priv
     where n.nspname in ('api', 'cms', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('supabase_auth_admin', c.oid, priv)
     union all
     -- Column-level grants, which has_table_privilege does not see.
     select c.oid::regclass, 'column ' || priv
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     cross join unnest(array['select', 'insert', 'update', 'references']) priv
     where n.nspname in ('api', 'cms', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_any_column_privilege('supabase_auth_admin', c.oid, priv)
     union all
     select c.oid::regclass, priv
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     cross join unnest(array['usage', 'select', 'update']) priv
     where n.nspname in ('api', 'cms', 'private') and c.relkind = 'S'
       and has_sequence_privilege('supabase_auth_admin', c.oid, priv);
     ```
     Expected: no rows.
   - **2f.** The hook it replaces is gone.
     ```sql
     select to_regprocedure('private.passwordless_access_token(jsonb)') is null as old_hook_gone;
     ```
     Expected: `true`.
3. **Enable the hook.** Settings: Authentication hooks page: Custom Access Token hook → enabled, type Postgres, schema `private`, function `sign_in_access_token`. If the page cannot select a function in `private`, **stop and report**; do not move the function or change its grants. Verify: the page shows the hook enabled with that schema and function.
4. **Revoke all sessions** (immediately after step 3, still before any editor exists; and in step 3 of section 4's failure handling). In the SQL editor, the statements below in order, each run on its own with its result recorded (section 1):
   - **4a.** The role used must be allowed to delete there. Run this on its own first; **4b runs only if it returns `true`**.
     ```sql
     select current_user, has_table_privilege(current_user, 'auth.sessions', 'delete') as can_delete;
     ```
     Expected: `can_delete` is `true` (record `current_user`). If it is `false`, stop and report; do not run 4b.
   - **4b.** Only after 4a returned `true`:
     ```sql
     delete from auth.sessions;
     ```
     Record the number of rows deleted and the time.
   - **4c.** Expected `0`:
     ```sql
     select count(*) from auth.sessions;
     ```
   - **4d.** Expected `0` (the delete cascades):
     ```sql
     select count(*) from auth.refresh_tokens;
     ```
   - **4e.** Expected `0` (the delete cascades):
     ```sql
     select count(*) from auth.mfa_amr_claims;
     ```

   Success: 4a is `true` and 4c, 4d and 4e are each `0`. If 4a is `false` or a count is not `0`, stop and report. Every session is gone, so nothing issued before the revocation can be refreshed. Access tokens already issued stay valid until they expire, at most `jwt_expiry` (3600 seconds). Record the time of the revocation; nothing issued before it is relied on for one hour.
5. **Verify** with section 4: S1 and S2 straight away, and the whole procedure once mail (section 6) and the templates (section 3) are in place.
