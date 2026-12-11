# History

What happened, kept short: changes an editor can see, shipped initiatives, incidents, and what was verified where. Entries are added, newest first, and not rewritten. What is true now is in [status.md](status.md); Einar's rulings are in [decisions.md](decisions.md).

**The documentation before December 2026** is at the tag `docs-1.0` (commit `a92d287`): every plan, review, checkpoint, verification record and status log. Read a file there with `git show docs-1.0:docs/<path>`, or on GitHub at [tree/docs-1.0/docs](https://github.com/einar6969/litljomi-cms/tree/docs-1.0/docs). In this document and in code comments, `docs-1.0:docs/…` names such a file. Applied migrations and the published SDK cite the same files without the prefix. They describe their time and instruct nobody.

**Sections:** Editor changelog · Shipped initiatives · Incidents and lessons · What was verified, and where

## Editor changelog

One line per change an editor can see, newest first, written in the change that makes it. A handbook is checked against this list before a walkthrough. Routine deploys aren't listed anywhere: `git log --first-parent origin/production` shows them, Vercel shows whether each one succeeded, and the pull request shows how it was checked.

| Date | PR | What an editor sees |
|---|---|---|
| 2026-12-08 | #139 (R13: the bounded follow-on build) | **Every tenant:** a publish or unpublish made while another one of the same site is being built now goes live a few seconds after that one, instead of waiting up to a minute for the next scheduled check. No text or control changes. |
| 2026-12-04 | #134 (Phase 5, P1: adaptive panel polling) | **Every tenant:** after „Birta“ or „Taka af vef“, the panel shows „Birt á vef“ / „Tekið af vef“ about a second sooner on average, up to two. It checks every half second while the result is due, and less often after. A panel in a background tab stops checking and checks again as soon as the tab is shown. After a failed check it waits longer before the next one. No text or control changes. |
| 2026-12-04 | DLD site `e5f0c8d`, LABAK site `e9b2ef1` (functions in Frankfurt) | **DLD and LABAK:** „Birt á vef“ / „Tekið af vef“ arrives a second or two sooner again, about 3–4 s after „Birta“. No text or control changes. |
| 2026-12-04 | #128 (deployed 2026-12-04) | **LABAK only, a fix:** publishing or taking off a news item older than the newest twelve now reaches „Birt á vef“ / „Tekið af vef“. Before, it stayed „Ekki staðfest á vef“ since the site lists /frettir in pages (the CMS looked only at the first page). No text or control changes. |
| 2026-12-04 | LABAK site `996e41a` (SDK 0.3.0) | **LABAK only:** after „Birta“ or „Taka af vef“, „Birt á vef“ / „Tekið af vef“ arrives in about 6 s instead of over a minute. No text or control changes. |
| 2026-12-04 | DLD site `82094a7` (SDK 0.3.0) | **DLD only:** after „Birta“ or „Taka af vef“, „Birt á vef“ / „Tekið af vef“ arrives in about 5 s instead of about a minute. No text or control changes. LABAK follows (tag: `docs/plans/2026-12-04-phase3-rollout.md`). |
| 2026-12-03 | #123 | **Demo only** (the demo site runs SDK 0.3.0; DLD and LABAK unchanged until their sites upgrade): after „Birta“ or „Taka af vef“, „Birt á vef“ / „Tekið af vef“ arrives in seconds rather than about a minute, since the site reads the new release from Storage's origin and the CMS no longer waits for the CDN (tag: `docs/plans/2026-12-03-publish-latency.md`). No text or control changes. |
| 2026-12-03 | #116 | **DLD only; copy approved by Einar on 2026-12-03.** In „Myndir á vefnum", „Um okkur – mynd efst" has a help line under its label: „Ef mynd er valin hér kemur hún í stað myndbandsins efst á Um okkur. Annars birtist myndbandið.“ (A module can now give a field help text; only image fields show it so far.) Nothing else changes. |
| 2026-12-03 | #115 | **A fix, every tenant:** an entry or single page whose saved content is again what the site has (a character typed and deleted, an optional field cleared back to empty, an edit undone) reads „Birt á vef“ again, in the editor and in lists and their „Óbirtar breytingar“ filter, instead of „Óbirtar breytingar“; no „Birta“ needed. An entry already showing „Óbirtar breytingar“ for this reason when the fix is deployed goes back at its next save. No new text. |
| 2026-12-03 | #113, via #114 (deployed 2026-12-03) | **Every tenant: „Eyða“ and the trash („Ruslakarfa“) replace the archive.** Every entry except a single page (published or not) and every library file has „Eyða“, which asks first; a published entry is also taken off the site, as with „Taka af vef“. Deleted items go to „Ruslakarfa“ (in the sidebar under Myndasafn), with when and by whom they were deleted and the days left; from there „Endurheimta“ brings an entry back as an unpublished draft, and „Eyða endanlega“ (asks first) deletes for good, refused while something uses it (with links to where) or while an older version is still on the site. Anything left is deleted automatically after 30 days. In the library, „Velja skrár“ picks several files to delete at once; a file in use is refused with where it is used. „Setja í skjalasafn“ and the list's „Í skjalasafni“ filter are gone; the filter reads „Allar“ (was „Allar nema í skjalasafni“). Entries and files that were in the archive are in the trash, with 30 days from the deploy. Strings approved by Einar on 2026-12-03 („Approve, merge, deploy“). |
| 2026-12-03 | #112, via #114 (deployed 2026-12-03, production `628c9c6`) | **DLD only; labels approved by Einar on 2026-12-03** ([#112 comment](https://github.com/einar6969/litljomi-cms/pull/112#issuecomment-7368684696)). A project and a news item gain „Inngangur“ (an optional intro line, up to 300 characters) and „Myndband efst“ (an optional video whose still image is optional too). Two new single pages open in the left menu: „Þjónusta – tengd verk“ (eight lists, one per service, each up to three projects) and „Myndir á vefnum“ (three optional images: „Forsíða – mynd við kynningu“, „Um okkur – mynd efst“, „Deilimynd (helst 1200 × 630)“). Nothing else changes; existing entries need no migration. Not live until the module is deployed and DLD's site reads the new fields. |
| 2026-11-23 | #110 | **A fix, every tenant:** clicking into a rich-text field whose text ends with an image, a heading, a list or a quote no longer saves a draft by itself, so such an entry no longer reads „Óbirtar breytingar“ when nothing was changed. Nothing on screen changes. |
| 2026-11-23 | #109 | **LABAK only:** a news item's main image field reads „Aðalmynd“ (was „Mynd“); the board's current-chairman field reads „Núverandi formaður“ (was „Formaður“); the member's manager-title choice is spelled „Framkvæmdastjóri“ (was „Framkvæmdarstjóri“), and the five members that had it are updated: on the site from the first LABAK publish after the deploy. Between the deploy and `migrate-drafts`, opening a member shows the outdated-draft notice and „Birta" is off. After the deploy and `migrate-drafts`, the twelve members read „Óbirtar breytingar“ until published. Nothing changes for DLD or demo. |
| 2026-11-23 | #107 | **Images in rich text, opt-in per field; for LABAK's news body („Meginmál“) and the demo event's description only.** Such a field's toolbar ends with „Mynd“, which opens the library and puts the chosen image at the cursor; clicking an image in the text shows its alt text for this use (from the file's own alt text), „Skipta um mynd“ and „Fjarlægja mynd“, and Backspace or Delete removes it. Every other rich-text field, DLD's included, is unchanged. |
| 2026-11-23 | #106 | **LABAK only:** the left menu reads Fréttir, Félagsmenn, Kaka ársins, Stjórn, Tengiliðaupplýsingar (Stjórn and Tengiliðaupplýsingar open as single pages; Félagsmenn and Kaka ársins are ordered by hand), and a news item has „Fleiri myndir“, a gallery of up to 20 images. Labels DRAFT until LABAK's copy batch. Nothing changes for DLD or demo. |
| 2026-11-17 | #105 | The new-password email says its link works once and for a day („í sólarhring“), was one hour; invitation, new-password and email-change links and the confirmation code now last 24 hours. |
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

## Shipped initiatives

| When | What | Pull requests | Decisions | Detail at `docs-1.0` |
|---|---|---|---|---|
| Dec 2026 | **Documentation Architecture 2.0:** the decision register, the architecture as built, this structure | #143, #144 | 80, 81 | The state before it: the whole tag. The clients' records went to their workspaces |
| Dec 2026 | **Publishing in seconds:** from about a minute to about 4 s, by reading the release from Storage's origin, side-by-side build steps and follow-on builds | #118–#140 | 77, 78, 79 | `docs/plans/2026-12-08-publish-latency-closure.md`, which indexes the rest |
| Dec 2026 | **The trash,** replacing the archive: 30 days to restore, then permanent deletion | #113, #114 | — (Einar, 2026-12-03) | `docs/plans/2026-12-03-trash.md` |
| Dec 2026 | **Status by content:** an undone edit reads „Birt á vef“ again | #115 | — | `docs/plans/2026-11-16-proposal-content-aware-status.md` |
| Nov 2026 | **LABAK, the second client:** five content areas, 64 articles, live from the CMS on 23 November | #106–#110, #128 | — | `docs/clients/labak/`; the LABAK workspace |
| Nov 2026 | **DLD, the first client:** the platform features its content needed, an import of 62 entries and 227 files, live on 16 November | #69–#93, #112 | — | `docs/clients/dld/`; the DLD workspace |
| Nov 2026 | **Editor craft:** Skýið, motion, the account page, the emails | #95–#105 | — | `docs/design/`, the Motion Lab among it |
| Nov 2026 | **The media library,** slices L1 to L6 | #74, #76, #78, #81, #82, #84 | — | `docs/plans/media-library.md` |
| Nov 2026 | **The import command** | #75, #85 | 45 | `docs/plans/import.md` |
| Nov 2026 | **Production on `vefstjorn.is`** | #67, #68 | 74, 76 | `docs/plans/production.md`, `docs/verification/production.md` |
| Nov 2026 | **Password sign-in,** replacing the magic link | #63–#66 | 72 | `docs/plans/passwords.md`, `docs/verification/pw-production.md` |
| Nov 2026 | **The editor's look** (UI level-up) and the tenant overview | #61, #62 | 71 | `docs/design/ui-level-up/` |
| Nov 2026 | **M5:** an independent security review, and its fixes | #57–#60 | 65–69 | `docs/verification/m5-review.md`, `docs/execution/checkpoints/C7.md` |
| Nov 2026 | **M4:** the console, provisioning, rotation, suspension | #51–#56 | 53–64 | `docs/plans/m4.md`, `docs/execution/checkpoints/C6.md` |
| Nov 2026 | **M2 and M3:** the editor's breadth; retries, retention, preview, alerts | #1–#47 | 50–52 | `docs/plans/m2.md`, `m3.md`, `docs/execution/checkpoints/C5.md` |
| Nov 2026 | **M0 and M1:** the specification and the first vertical slice, built in three days | before pull requests | 1–49 | `docs/plans/2026-11-01-m0-m1.md`, `docs/execution/` |

## Incidents and lessons

| When | What happened | What it taught |
|---|---|---|
| 2026-12-04 | **A deploy ran out of order.** `supabase db push` stopped to ask for consent, but its output was piped through `tail`, whose success was taken for its own, and `production` advanced 18 seconds before the migration. Harmless: that change held no app code (#136) | Run each step on its own and read its result; never pipe `db push` ([operations.md](operations.md), section 8) |
| 2026-11-23 | **Release 52 failed.** Twelve publishes in four minutes, with many entries open, left production's small database short of CPU for three minutes; a build hit its 10 s limit and editors' status reads failed. The next release carried everything, and nothing wrong reached a site | The status panels made the load, not the builds. They now poll adaptively (#134). The rest is R11 |
| 2026-11-23 | **An SDK change without a version bump** (#99) gave one version two contents; fixed in #108 | A change to a shipped file of the SDK or the renderer raises its version |
| 2026-11-17 | **Saving hosted email templates by script** saved only one of six; a check after reloading caught it | Compare a hosted template with its file after reloading the page |
| 2026-11-16 | **Motion shipped that nobody could see** (#98). It matched its specification and passed every test | Einar: "passing tests and matching a motion specification doesn't establish that an interaction feels good or is even noticeable." Visual work is seen running before its pull request |
| 2026-11-12 | **Auth links went through SendGrid's click tracker,** token hashes included (S32). Fixed the same day in #67 | Links carry `clicktracking="off"`, pinned by a test; a real mail was checked |
| 2026-11-12 | **A secret key pasted in a chat** in November was rotated, the legacy keys disabled, and the old signing key revoked (S17, S33) | Einar creates and enters keys; agents never see one |
| 2026-11-03 | **35 pull requests merged in a day with no review,** and every merge deployed while the database stayed behind, so the sweep failed for hours. The review that followed found two critical faults: a failed check shown as success, and an older publish undoing a withdrawal (S1, S3). Fixed in #36–#41 | An independent review of what matters, and `main` apart from `production` |
| 2026-11-03 | **The live check failed on the hosted project** though every local test passed: Supabase's CDN served the old pointer for up to 54 s | Some faults exist only on the real services. Prove publishing there |

## What was verified, and where

**Hosted** means it ran on the hosted Supabase project, which was called staging until 2026-11-12 and is production since. **Local** means tests on a local stack, in CI or by hand. Detail is in the files named, at `docs-1.0`.

| What | Evidence | Where |
|---|---|---|
| Tenant isolation, the exposed schema, storage rules (A1–A4) | **Hosted:** `boundary-check`, 71 of 71, 3 and 5 November. **Local:** the catalog and persona suites, always | `docs/verification/m1-report.md`, `C6.md` |
| Withdrawn content leaves public storage (S8) | **Hosted:** 1 h 2 min, 1 h 3 min, and 2 h 2 min when the site's check kept failing | `docs/execution/checkpoints/C5.md` |
| A failed check never shown as success (S1) | **Hosted:** a forced miss and hold | `C5.md` |
| An older publish never undoes a withdrawal (S3) | **Local:** a concurrency test | `docs/king/OPEN-ISSUES.md` |
| An unconfirmed withdrawal checked until confirmed (S2, W1); repeat unpublish (S22) | **Local** for the first. **Hosted:** the refusal of a repeat unpublish | `OPEN-ISSUES.md`, `C7.md` |
| Redirects kept on the site (S4); unsaved work kept per user (S6); bounded attempts (S7); orphaned files, file metadata, locks (S12–S14) | **Local** | `OPEN-ISSUES.md` |
| Alerts by email (S9) | **Hosted** for the mail itself; the sweep's own step alert **local** | `OPEN-ISSUES.md` |
| Four fallback cases of the Delivery suite | **Local only,** accepted (decision 52) | `C5.md` |
| Sites serving with the CMS down (B4) | **Hosted,** once: paused 38 s on 3 November | `m1-report.md` |
| Sites with Storage down or hanging | **Hosted** on Vercel and **local,** 16 November | `docs/clients/dld/STATUS.md`; architecture §7.3 |
| Password sign-in: hook, templates, code length, invitations, resets | **Hosted:** the full procedure S1–S10, 12 November; again in part on the move to `vefstjorn.is` | `docs/verification/pw-production.md`, `production.md` |
| The sign-in limit counts the editor's own address (decision 72.4) | **Hosted:** refused from one address while another signed in | `pw-production.md` |
| The server never refreshes a session (R7) | **Local:** a forged expired cookie makes no refresh | `OPEN-ISSUES.md` |
| A webhook secret rotated with no failed delivery | **Hosted:** four releases, 5 November | `C6.md` |
| A new tenant from the runbook in under an hour | **Hosted:** 26 min 36 s | `C6.md` |
| Secure password change (decision 21) | **Local:** Auth v2.197.0 | `docs/verification/decision-21-secure-password-change.md` |
| No secret in the repository's history (S18) | 587 commits scanned by pattern and entropy, 5 November | `docs/verification/m5-review.md`; the commands in `docs/runbooks/production.md`, G2.0 |
| Publishing in seconds (R12) | **Hosted:** DLD's editors' first ten publishes, median 4.8 s; for LABAK controlled publishes only, all from Einar's account | `docs/plans/2026-12-08-publish-latency-closure.md` |
| A publish during a build doesn't wait for the sweep (R13) | **Hosted:** 15 of 15 in five bursts, 2.5–8.3 s | The same |
| Two imports compared word for word with their sources | **Hosted:** DLD 16 November, LABAK 23 November | The clients' records |
| **Never run on the hosted project:** an email change confirmed by both addresses; the hosted TOTP limit | — | `C7.md` |

**Closed issue IDs** that code or commits still cite, not named above: S5 (grants beyond the specification, which was amended), S10 and S11 (the confirm page asks before replacing a session, and drops the token from the address), S15 (webhook replay within 5 minutes, accepted: decision 50.5), S16, S20 and S27 (settled by M5), S29 (sign-out on the set-password page, #66), B1, B2, B3, B7, B8 and B9 of the old verification list (run, or overtaken), R1 and R3 (the SDK's versions; CI billing). Their rows are in `docs-1.0:docs/king/OPEN-ISSUES.md`. Letters A, B, H and L with a number are enhancements, listed in `docs-1.0:docs/clients/dld/ENHANCEMENTS.md`; A1 to A15 in the architecture (§11.1) are its assumptions.
