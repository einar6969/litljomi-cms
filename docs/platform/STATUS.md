# The platform: production, deploys and the editor

The Hub's own record, kept apart from any client's. Production's state, the deploy log, and an **editor changelog**: one line for every change an editor can see. Client records link here; DLD's is [docs/clients/dld/STATUS.md](../clients/dld/STATUS.md). Rulings are Einar's words. Checked means checked at the source on the date given.

| | |
|---|---|
| Last updated | 2026-11-17, coordinator session #4 |
| Production | `production` = `70e7349` (PR #101); `main` = the same code plus docs. No open PR |
| The editor | Changed since the DLD handbook's screenshots (16 Nov, 10:16–10:50): see the changelog, from PR #95 |
| The freeze | Not called yet. Until Einar calls it, every editor-visible change gets its changelog line here (rule in [PLAN.md](../clients/dld/PLAN.md), "The freeze") |
| Created | 2026-11-17 on Einar's ruling: "Create a Hub record of its own (you choose the place under docs/) for production's state, the deploy log and an editor changelog: one line for every change an editor can see. Move this session's per-PR write-ups there." |

## Production today (checked 2026-11-17)

- Hub `production` = `70e7349` (merge of PR #101); `main` = `70e7349` plus docs commits. No open PR.
- Database: 51 migrations applied, the same 51 as in `supabase/migrations/` (last `20261116120000_site_entry_checks`). **No backups** (decision 74; Einar, 2026-11-12).
- Vercel: `vefstjorn` (vefstjorn.is) and `vefstjorn-demo` (demo.vefstjorn.is) built `70e7349` green; `dld` serves dld.litljomi.is from the site repository's `main` (`4b99e13`). vefstjorn.is/login, demo.vefstjorn.is/events and dld.litljomi.is answer 200.
- Next.js 16.4.6 in `apps/cms` and `apps/demo-site`. Packages: SDK 0.2.3, rich-text 0.2.2.
- Tenants: `demo`, `labak`, `dld` (DLD's state: its own STATUS.md).
- Nothing running locally: no containers, no servers, no agent, no session.

## How work runs on this track

Einar's rulings (verbatim under "Rulings" below), on top of the Hub `CLAUDE.md`:

- **Visual work is seen running before the PR opens:** a local build and short recordings at normal speed. The acceptance is Einar's look, not the spec or the tests.
- **Design iteration runs in a side session or an agent that reports back.** The coordinator keeps its own thread for decisions, merges and deploys.
- **Every editor-visible change gets a changelog line** below, in the same commit as its STATUS note.
- **The freeze** (when Einar calls it) is written in [PLAN.md](../clients/dld/PLAN.md).
- The spec for the editor's look and motion is [docs/design/editor-craft.md](../design/editor-craft.md); its reference is the Motion Lab, `docs/design/motion-lab/`.

## Editor changelog

One line per change an editor can see, newest first. The DLD handbook's screenshots and text show the editor as it was on production `67acb88` (16 Nov, before PR #94).

| Date | PR | What an editor sees |
|---|---|---|
| 2026-11-17 | #104 | **The sidebar's "Skrá út" is gone; an account entry takes its place**: "Aðgangur" over the signed-in address, on desktop and in the phone menu. It opens **the account page** (`/t/<tenant>/account`): the address and the site, view only; **"Breyta lykilorði"** (current password, new password, and the six-digit code for an account with an authenticator), with a refusal said under its field and "Lykilorðinu hefur verið breytt…" after a change, which signs the account out on every other device; and **"Skrá út"**, which is now there; the entry form's "Innskráningin er útrunnin" notice has a "Skrá út" button too, for an editor whose session lapsed mid-edit. **Password fields have an eye button** ("Sýna lykilorð") that shows and hides what is typed: on the account page, the sign-in page and the set-password page. |
| 2026-11-17 | #103 | The emails the CMS sends (invitation, new password, email change, confirmation code, the sign-in notices) have a new look in the editor's colours: a small label over the heading, a green button, and under it the link written out („Virkar hnappurinn ekki? Afritaðu þennan hlekk í vafrann þinn:“). Other wording is unchanged. Seen only once the hosted templates are applied, at Einar's word. |
| 2026-11-17 | #102 | A link to vefstjorn.is shared in a chat or a post shows a preview image: the sign-in page's ink panel with the cloud and „Þitt efni, á þínum vef.“ Nothing changes inside the editor. |
| 2026-11-17 | #101 | Dates in the revision history, the media library and the overview read in Icelandic in Chrome too (they were English there, after a page error). |
| 2026-11-16 | #100 | **Skýið** as the Motion Lab drew it: a 30 px cloud; "Vistað" with a check at rest and after each save; the cloud opens while typing; its outline draws round while a save lasts; "Ekki vistað" is a broken red outline. The sidebar highlight moves on the click. Buttons press to 97.5 %, icon buttons to 92 %. Dialogs (Hjálp, the picker) grow from the button that opened them. The list row you came back to is marked. **The list's status filter is a row of one-click buttons** (the dropdown is gone; "Sía" stays for the search). Hovering a list row shows "Forskoða" and "Afrita slóð" ("Slóð afrituð" once copied). The picker's images stagger in; its numbers count down when an earlier choice is let go. #98's page fade is gone. |
| 2026-11-16 | #98 | Motion, mostly superseded in look by #100: the publish track fills step by step and the status dot draws into a check on a publish made in the open page; the save status became a cloud; a sliding sidebar highlight; new thumbnails settle in an image field; upload progress slides and each finished upload draws a check. |
| 2026-11-16 | #97 | **"Taka af vef" asks first**: "Viltu taka færsluna af vef? Hún hverfur af vefnum en er áfram hér og þú getur birt hana aftur.", "Já, taka af vef", "Hætta við". **"Breytt eftir birtingu" is "Óbirtar breytingar"** everywhere. **"Birt á vef" shows a check icon** instead of "✓". "Tekið af vef, ekki staðfest á vef". Lists show the same proof-aware status and times as the start page. An entry's heading is its title, the type's name above it. Below 1024 px: a compact pinned bar (status, save status, Birta, Forskoða) and "Taka af vef" after the form. A spinner beside a clicked link after 150 ms. Pressed buttons; the phone menu slides shut. |
| 2026-11-16 | #96 | Browser tabs read `{page} \| DLD Vefstjórn` (`Litljómi vefstjórn` outside a tenant). A published entry opens at its slug (`/t/dld/project/<slug>`); drafts and archived entries keep their id; old id links still work. |
| 2026-11-16 | #95 | The browser tab's icon is Litljómi's cloud, white on green. |

PRs #94 and #99 changed nothing an editor sees.

## Deploy log

By PLAN.md WP2's steps each time. Earlier deploys (2026-11-13 to 2026-11-16) are in DLD's STATUS.md log.

| Date | `production` | Carries | Migrations | Checked |
|---|---|---|---|---|
| 2026-11-17 | `0512b54..70e7349` | #101 | none (dry run: up to date) | Vercel green; three sites 200; signed in, a Chromium without Icelandic `Intl` data shows `16. nóv. 2026, 04:30` and no React #418 |
| 2026-11-16 | `eead4af..0512b54` | #100 | none | Vercel green; three sites 200; vefstjorn.is serves the new stylesheet |
| 2026-11-16 | `19ed134..eead4af` | #99 | none | Vercel green; sites 200 |
| 2026-11-16 | `1544d07..19ed134` | #98 | none | Vercel green; sites 200 |
| 2026-11-16 | `7adf6a8..1544d07` | #97 | none | Vercel green; sites 200 |
| 2026-11-16 | `355455b..7adf6a8` | #96 | none | Vercel deployed; `/login` keeps `Litljómi vefstjórn`; sites 200; Einar: "its live" |
| 2026-11-16 | `67acb88..355455b` | #94, #95 | none | `icon.svg` served byte for byte; sites 200 |

## Open on this track (one line each)

- **Einar's editor changes, a closed list (2026-11-17), none started:** (1) an account page reached from the sidebar, showing the account's details and letting the editor change the password; (2) an Open Graph image for the CMS, chosen from mockups; (3) redesigned email templates (`supabase/templates/`), chosen from mockups. "This list is closed: when these are done I call the freeze, and anything I think of later waits until after the walkthrough unless I say otherwise." Each is shown to him running before its PR opens.

- Reviewer Minors left: #100 (no unit tests for the filter's pointer-only apply, `RowActions` or the glider's target; a possible double announcement after copying; the `tenant_sites` error dropped silently; Skýið's lap ref on a strict-mode remount; `#e1ded4` not a token; the filter's focus ring clipped at its scroll edges); #101 (non-null assertions in `reykjavikParts`; a broad hydration regex in its spec; the Chrome-like stub covers `Intl.DateTimeFormat` only); #98 (reopening a dialog during its exit does nothing; unused keys in `ListField`); #97 (two dead "✓" assertions, a doubled `entryPill` call, no unit test of the list's status column).
- The motion work is untested by hand in Safari and Firefox.

## Log, 2026-11-16 to 2026-11-17 (coordinator session #3)

The per-PR write-ups, moved verbatim from DLD's STATUS.md on 2026-11-17.

- **PR #101 merged and deployed (2026-11-17): Icelandic dates without the browser's locale data.** A shared formatter (`apps/cms/src/lib/icelandic-date.ts`: a fixed Icelandic month table, the Reykjavik calendar and clock read through `en-US`) replaces `is-IS` `Intl` in `RevisionHistory`, the media library (`library-format.ts`) and `overview.ts`, with the same output as Node's ICU (`16. nóv. 2026, 04:30`), so Chrome no longer throws React #418 on a full load or shows English dates. Built in its own session on Einar's word; a new browser spec (`date-hydration.spec.ts`) fails on the old code in Chromium and passes with the fix (the author's run). `Review: PASS 417aff4` (Minors: non-null assertions in `reykjavikParts`; the spec's hydration regex is broad; the Chrome-like stub covers `Intl.DateTimeFormat` only); CI green; unit suites 4328. Deployed by WP2's steps: no migration, `production` fast-forwarded `0512b54..70e7349`, both Vercel projects green, the three sites answer 200. Seen live (2026-11-17, signed in, in a Chromium without Icelandic `Intl` data): an entry's revision date reads `16. nóv. 2026, 04:30` and no React #418 or other console error on the entry page or the media library.
- **PR #100 merged and deployed (2026-11-16): the editor's motion made perceptible, rebuilt from the Motion Lab.** Einar did not see PR #98 on vefstjorn.is. Diagnosed live: deployed and working, but tuned below notice (an 18 px Skýið whose label hid after 2.5 s, a 6 % page fade, a 1 px press, a 1.14:1 return mark, the glider moving only once the page had loaded). On his word ("rebuild from the lab", "Yes, all three", "open pr and merge"):
  - Skýið as the lab drew it (30 px, "Vistað" at rest and until the next edit, the outline drawing round while a save lasts); the lab's press; dialogs that grow from the control that opened them; the sidebar glider on the click; the return mark held, then faded; the page fade removed.
  - The lab's one-click status filter (no counts, search unchanged), quiet row actions ("Forskoða", "Afrita slóð"; the new strings "Afrita slóð" and "Slóð afrituð" approved with them), the picker's stagger and badges.
  - Checked: `Review: PASS 5b21a21` (Minors, none blocking: no unit tests for the filter's pointer-only apply, `RowActions` or the glider's target; a possible double announcement after copying; the `tenant_sites` read's error dropped silently; Skýið's lap ref not reset on a strict-mode remount; `#e1ded4` not a token; the filter's focus ring clipped at its scroll edges); CI green; CMS unit suite 2195; 57 browser specs; looked at on a local build. Spec: `docs/design/editor-craft.md` (its acceptance is now "Judged at normal speed").
  - Found on the way: React #418 on entry pages in Google Chrome. Chrome has no Icelandic `Intl` data, and client components format dates with `is-IS` (`RevisionHistory`, since M2-16), so Chrome users get English dates and a client re-render. Not from #98. **Fixed by PR #101** (below).
  - Deployed on Einar's word ("Yes, deploy") by WP2's steps: no migration (dry run: up to date), `production` fast-forwarded `eead4af..0512b54`, both Vercel projects green, the three sites answer 200, and vefstjorn.is serves the new stylesheet (the new rules present, the page fade gone).
- **PR #98 merged and deployed (2026-11-16): editor craft.** After the Motion Lab (local exploration in `docs/design/motion-lab/`, untracked), Einar recalibrated: "expensive, not animated"; no gradients, tints, glows or light effects; "I absolutely love Skýið". Approved: "Go ahead and implement the refined visual and motion direction in the real CMS". Spec: `docs/design/editor-craft.md`.
  - Shipped: spring tokens as `linear()` easings and a three-tier motion hierarchy; press on touch, focus rings, dialogs that open on a short spring and close in 120 ms with focus returned; the publish state's colours and width ease; **Skýið**, the save status drawn as the brand's cloud (open gap while unsaved, saving only after 300 ms and for at least 500 ms, the check on save, the label hidden after 2.5 s, a persistent problem state; screen-reader text unchanged); the line-based publish confirmation (the dot draws into a check only on an in-session change to live); a neutral sidebar glider; a 100 ms arrival and the return mark on lists (`#e-<id>`, no storage); thumbnails that settle, upload progress by transform.
  - Checked: `Review: PASS ca6ce96` by the reviewer (Minors left: reopening a dialog during its exit does nothing; unused keys in `ListField`); CI green; unit suite 2192; 56 browser specs; the coordinator's live check on a local build (Skýið's sequence recorded, the return mark, the glider, the dialog). Deployed by WP2's steps: no migration, `production` fast-forwarded `1544d07..19ed134`.
  - **Next.js notice, investigated (2026-11-16):** the "SecurityFatalError" is Next.js 16's upgrade nudge (`next/dist/lib/upgrade/nudge.js`): under an AI agent it fails `next build` on purpose when the installed version has an npm advisory, so that a person decides; a retry is allowed for 5 minutes. CI and Vercel are not gated. The advisory behind it for **16.4.3** (CMS, demo site, LABAK site) is one **moderate** one, GHSA-mfr8-8qww-v76h (information across root params when a `'use cache'` function is called through `unstable_cache()`; fixed after 16.4.4). Our code uses neither `'use cache'`, `unstable_cache` nor root params, so it is not reachable. DLD's site (remote `main`, 16.4.6) and litljomi.is (15.5.28) have no advisory. The DLD workspace's local `dld-is` checkout is stale at 16.2.4 (33 advisories, 5 critical); it is not what Vercel builds. **Resolved (PR #99, 2026-11-16)** on Einar's approval ("I approve your recommendation to upgrade the affected Hub applications to 16.4.6"): `apps/cms` and `apps/demo-site` on Next.js 16.4.6, the SDK's `next16` test alias too; the lockfile changed only `next` and `@next/*`, and no 16.4.3 remains. `Review: PASS 8b003be`, CI green; unit suites (CMS 2192, SDK 419, demo site 10) and browser specs `auth`, `editing`, `publish`, `titles-and-urls` (27 passed, both apps on 16.4.6, the upgrade gate gone). Deployed: no migration, `production` fast-forwarded `19ed134..eead4af`. The LABAK site's `hub-integration` branch stays on 16.4.3 until LABAK work resumes (its own repository; the advisory's code path is unused). The DLD workspace's stale local checkout is not part of this (its remote `main` and live site are on 16.4.6).
- **PR #97 merged and deployed (2026-11-16): the editor UX plan.** Einar approved the audit's direction, then the plan: "Approved. Proceed with the implementation." Copy approved: the "Taka af vef" question ("Viltu taka færsluna af vef? Hún hverfur af vefnum en er áfram hér og þú getur birt hana aftur.", "Já, taka af vef", "Hætta við"), "Óbirtar breytingar" for "Breytt eftir birtingu", "Birt á vef" with the check as an icon, "Tekið af vef, ekki staðfest á vef". Dark mode out of scope (Einar).
  - Package 1: "Taka af vef" asks first; lists show the start page's proof-aware status (`entryPill` over `api.publication_status`) and its times; one name per state; the publish panel opens with the status the page read on the server (same read, still nothing claimed before a read); below 1024 px a compact pinned bar (state and save status, Birta and Forskoða; 117 px, was 217), "Taka af vef" after the form, so the save status no longer scrolls away on a phone.
  - Package 2: navigation feedback as a spinner beside the clicked link after 150 ms (`ui/LinkPending.tsx`, `useLinkStatus`); an entry's heading is its title as typed, the type's name above.
  - Package 3: pressed state on buttons, the phone menu slides shut (only on a real close), the help dialog and the media picker fade in (`@starting-style`). No library; under the reduced-motion rule.
  - Deviation from the plan: `loading.tsx` was built and then replaced by `LinkPending`, because a route-level loading boundary streams the page and `notFound()` then answers 200, not 404 (caught by `titles-and-urls.spec`, Next.js docs "Status codes").
  - Checked: `Review: PASS bb9f1a3` by the reviewer (Minors only: the spec's remaining "Tekið úr birtingu" fixed on `main`; two dead "✓" assertions, a doubled `entryPill` call, no unit test of the list's status column, left); CI green; CMS unit suite 127 files; browser specs `publish`, `editor-probe-fixes`, `shared-page`, `restore`, `design`, `titles-and-urls` (31/34 first run, the three fixed and re-run green); visual on a local build at 1280, 375 and 320 px. Deployed by WP2's steps: no migration (dry run: up to date), `production` fast-forwarded `7adf6a8..1544d07`.
- **PR #96 merged and deployed (2026-11-16), Einar's rulings of that day**, one commit each, no migration:
  - **Browser titles:** every page under `/t/<tenant>` is `{page} | {short name} Vefstjórn` (capital V, Einar). Page names are existing labels (an entry's title, a list's navigation label, Myndasafn, a file's name) plus the one new string `Yfirlit`; pages outside a tenant keep `Litljómi vefstjórn`. Short names come from a new optional module field, `branding.shortName` (`DLD`, `LABAK`), else the tenant's name; no tenant or displayed name changed. A title is the saved one at page load, like the breadcrumbs.
  - **Slug URLs:** an entry published at least once and not archived opens at `/t/<tenant>/<type>/<slug>` (the database locks the slug at first publish); drafts, archived entries and entries without a slug keep their id; every id URL still works, nothing redirects. `editor/entry-url.ts` builds every entry link, `editor/server/entry-ref.ts` reads a key back under the editor's session; past the URL only the id is used. Links from a file's uses stay id links (that data has no slug).
  - Checked: `Review: PASS 33aaaef` by the reviewer (PASS on `11a098f`, then on the CI fix: one integration test still pinned the old overview columns); CI green; local browser runs of the new `titles-and-urls.spec.ts` with `editing.spec.ts` and `restore.spec.ts`, 14 passed. Deployed by WP2's steps: no migration (dry run: up to date), `production` fast-forwarded `355455b..7adf6a8`; Vercel reports `vefstjorn` and `vefstjorn-demo` deployed; `/login` keeps `Litljómi vefstjórn`; demo, LABAK and `dld.litljomi.is` answer 200. Einar: "its live". Tenant pages not checked by the coordinator (the browser pane is not signed in).
- **PR #95 merged and deployed (2026-11-16), Einar's design:** the CMS favicon (`apps/cms/src/app/icon.svg`) is Litljómi's brand cloud (the master `litljomi-icon-currentcolor.svg`) in white on the accent `#8ed462`, matching the image Einar gave. `Review: PASS 63d5bba` posted by the reviewer after one FAIL (the test now pins the icon's structure), CI green, merge commit `355455b`. Deployed by WP2's steps: no migration (dry run: up to date), `production` fast-forwarded `67acb88..355455b` (it also carries #94). Checked: vefstjorn.is serves the new `icon.svg` byte for byte about 50 s after the push; `/login` 200 with the icon link; `demo.vefstjorn.is/events`, `labak-hub.litljomi.is` and `dld.litljomi.is` 200. No publish test: nothing on the publishing path changed.
- **PR #94 merged (2026-11-16), on Einar's word („id like to remove it for housekeeping purposes"):** `apps/demo-site-next15`, the Next.js 15 copy of the demo site, is removed. No Hub site runs Next.js 15 (`demo`, `dld` and `labak` are on 16). The demo site's browser tests and the local end to end run on Next.js 16 only; Next.js 15 support stays in the SDK, checked by its `sdk-next15` unit suite in CI; spec A12 says so. `Review: PASS de9c214` posted by the reviewer, CI green, merge commit `b127950`. Einar deleted the remote branch (the permission check refuses the coordinator's `git push --delete`); the Hub has only `main` and `production`.

## Rulings

Each with the date and Einar's own words. Rulings that concern DLD are in DLD's STATUS.md.

### 2026-11-16: the editor judged as a product

After PR #98 shipped too subtle to see: "**The key lesson is that passing tests and matching a motion specification doesn't establish that an interaction feels good or is even noticeable. We need to judge these changes as a product experience, not just as code.**" And: "**This time, visual and interaction quality must be an explicit acceptance criterion, not an assumption.**"

### 2026-11-17: the handoff to session #4

- "**Session #4 is one coordinator for both tracks, not DLD only: the editor and platform work, and DLD's onboarding. Build the handoff so the tracks stay apart inside it**"
- "**Create a Hub record of its own (you choose the place under docs/) for production's state, the deploy log and an editor changelog: one line for every change an editor can see. Move this session's per-PR write-ups there. DLD's STATUS.md stays about DLD and links to it.**"
- "**In START.md, tell Session #4 to run visual and design iteration in a side session or an agent that reports back, and to keep its own thread for decisions, merges and deploys. Default effort medium; high for the handbook rework and for anything touching invitations, auth or production data.**"
- "**Visual work: I see it running before the PR opens (a local build and short recordings at normal speed).**"
- "**At the start of each working day Session #4 gives me both tracks in two lines each, so neither disappears behind the other.**"
- The freeze: in DLD's STATUS.md, "Rulings, 2026-11-17", and PLAN.md.
- To session #4, on the release that follows an unpublish (DLD's 28 and 31): "**is not an open question. It is the housekeeping release in docs/architecture.md §7.2.**" Confirmed against §7.2 and taken off the open list.
- To session #4: "**Every change an editor can see gets a line in the editor changelog in docs/platform/STATUS.md. Visual work is seen running by me before its PR opens.**" Now in the Hub `CLAUDE.md`, "How work runs", for every Hub session.
- **"Afrita slóð" and "Slóð afrituð": approved.**

### 2026-11-17: session #4, the three editor changes

- The list: "**This list is closed: when these are done I call the freeze, and anything I think of later waits until after the walkthrough unless I say otherwise.**" And: "**Go**" on the plan (three PRs: the Open Graph image, the email templates, the account page; one deploy at the end).
- The account page, after looking at the local build (in its side session): "**everything looks good. except for one thing: could you add a show password button (eye icon etc.)?**", then "**add the eye button to the sign-in and set-password pages too**".
- The account page's nine strings: "**Approve all nine**". They are "Aðgangur", "Vefur", "Vefir", "Breyta lykilorði", "Núverandi lykilorð", "Núverandi lykilorð er ekki rétt.", "Aðgangurinn þinn er varinn með auðkenningarappi. Sláðu inn kóðann sem appið sýnir.", "Lykilorðinu hefur verið breytt. Þú hefur verið skráð/ur út á öðrum tækjum." and "Sýna lykilorð".
- The Open Graph image (in the mockups side session, per its hand-over note): OG-B.
- The emails (same session, per its note): Email-4B; "**Approve all**" for the labels "Boð í vefstjórn", "Nýtt lykilorð", "Breyting á netfangi", "Staðfesting", "Innskráning" and the line "Virkar hnappurinn ekki? Afritaðu þennan hlekk í vafrann þinn:"; and "**lets drop the hosted logo for now**".
- The coordinator's call: an editor whose session has lapsed keeps a way to sign out from the page they are on, as before the account page.
