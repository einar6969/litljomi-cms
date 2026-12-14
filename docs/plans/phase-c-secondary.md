# Phase C, workstream 3: the dashboard, account and the remaining pages

**Status: approved by Einar on 2026-12-14. Starts after workstream 2's release.** It follows the master plan ([phase-c.md](phase-c.md)), including its copy and lane rules. The pull requests are a guide. The visual reference is the canvas: page 6 `Yfirlit-A` (D1), page 7 `Innskraning` with the split layout and `Adgangur`, and page 5 `Gluggar` for dialogs. As screenshots: `phase-c/13`–`16`.

## What doesn't change

- **The overview's reads and rules** (`editor/server/tenant-overview.ts`, `editor/overview.ts`): what counts as waiting, „Í loftinu“, and the up-to-date and nothing-published sentences.
- **Every sign-in, password, code and link flow,** and what they say on failure (one neutral message; nothing reveals whether an account exists).
- **Account:** the password change and its sign-out elsewhere.
- **Trash:** its 30 days and its refusals.
- **The help dialog's content.**

## Pull requests, in order

**1. The dashboard, D1.** *Not in the lane* (one more read): one independent review.
- **The head:** the tenant's name as the kicker, „Góðan daginn.“ at 32 px, and the site's address with a green dot, linking to the site (`band.siteUrl`).
- **What's waiting, shown right there,** in place of the grey band with its „Skoða breytingar“.
  - The band's sentence becomes the section's heading, with „Síðast birt …“ beside it.
  - Up to eight waiting entries follow, each with a thumbnail (`EntryThumb`, `api.draft_asset_refs`), its title, type and time, and its pill.
  - If more are waiting, „Sýna allar“ leads to today's `?breytingar=1`.
  - This needs the waiting entries and the recent ones on the same page: one more read, through the views the overview already reads.
- **„Nýlegar breytingar“** stays as a compact table.
- **A side column replaces the type cards:**
  - „Efni“, each type with its count and `NewEntryButton` as a quiet +;
  - „Síður“, each with its pill;
  - when files lack alt text, „{n} myndir vantar alt-texta.“ with a link to the library's filter (WS2's `countLibraryFiles`).
- **Not built:** the design's „af þér / af öðrum ritstjóra“ on waiting rows. `api.entry_list` doesn't expose `updated_by`, and adding it is a migration that the row isn't worth.
- **Checks:** unit tests in `editor/__tests__` for the overview; specs `design`, `unchanged-status`, `titles-and-urls`.

**2. Account as settings rows.** *Touches sign-in and sessions* (the password form): the security reviewer, scoped to "markup only, no change to what is sent or when".
- Rows of a label (with its line of help) and a value:
  - „Netfang“;
  - „Vefur“ or „Vefir“;
  - „Lykilorð“: dots and „Breyta lykilorði“, which opens today's form in place, keeps its message after a change and closes on „Hætta við“;
  - „Skrá út“.
- The same view for `/account` and `/t/[tenant]/account`.
- **Specs:** `account`, `password`, `sign-in-sessions`.

**3. The sign-in pages, split layout refined.** *Sign-in and sessions:* the security reviewer, with the same scope.
- **`AuthFrame` in A2:**
  - **The form column:** centred at most 380 px, the heading at 32 px, 44 px controls.
  - **The ink panel:** the line „Þitt efni, á þínum vef.“ at 40 px with its green second half, and the cloud as a large, faint outline.
- **„Gleymt lykilorð?“ moves beside the password label** in `SignInForm`.
- **Every page in the same frame:** forgot password, set password, the six-digit code and `auth/confirm`.
- **Not touched:** logic, fields, names, autocomplete. `share-image.png` is a static file and isn't redrawn here.
- **Specs:** `auth`, `password`, `sign-in-sessions`, `session-expiry`.

**4. The remaining pages.** The presentation lane, except the dialogs: they change how controls are reached, so one independent look and the browser specs.
- **Trash** (`TrashList`): the content list's A2 table. Restore and „Eyða endanlega“ ask in `ui/Dialog`. A refusal while something uses the item lists where, as links (`UsesList`), in the same dialog (Gluggar 3).
- **Help** (`HelpDialog`): `ui/Dialog`, centred. Same content.
- **The tenant chooser** („Vefirnir þínir“), `error.tsx` and `not-found.tsx`: A2 type and spacing.
- **Specs:** `trash`, `help-dialog`.

## Copy batch

One approval, given before pull request 1 merges. It is small: „Sýna allar“, the alt-text nudge („{n} myndir vantar alt-texta.“, „Skoða myndirnar“), and a help line for each account row where the design gives one. Everything else on these pages already has approved words.

## Done means

All four merged, the look approved, deployed as one release by operations.md §8 and checked in production, the changelog line, Phase C's outcome in `history.md`, `editor-craft.md` current, and this plan and the master deleted.
