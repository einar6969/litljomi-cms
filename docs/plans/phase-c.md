# Phase C: interface refinement, the master plan

**Status: approved by Einar on 2026-12-14, with every decision (below). Workstream 1 released on 2026-12-14; workstream 2 is next.** The pull requests in each plan are a guide, not a contract. Split, merge or reorder them where the code shows a better cut, as long as the safeguards for each kind of change still apply.

Phase C brings the screens Phase B didn't reach up to the A2 standard. A2 is the Geist look of the content list, approved on 2026-12-13 ([editor-craft.md](../editor-craft.md)). Phase C keeps every functional and security guarantee, and it reopens no design decision.

| Workstream | Plan | What ships |
|---|---|---|
| 1. The entry editor, fields and publishing | **Released 2026-12-14** ([history.md](../history.md)) | The editor bar, the centred form with sections, the history panel, Meira, field-level refusals (R16), the field refinements |
| 2. The media library and picker | [phase-c-media.md](phase-c-media.md) | One library toolbar with counted tabs, selection by checkbox, the detail panel, the picker's preview pane |
| 3. The dashboard, account and the rest | [phase-c-secondary.md](phase-c-secondary.md) | D1, account rows, the sign-in pages refined, trash, help, the tenant chooser and error pages |

## The design reference

**The canvas „Phase C — interface refinement“** is the source: a claude.ai artifact, Einar's, private to him; slug `70b410e9-a872-4190-bbac-99b38c25f121`.
- **To read an artboard,** call the claude-artifacts connector's `read_file` with that slug and the path `project/<name>.dc.html`. A session signed in to Einar's account can do so; the artifact's page itself needs a browser signed in to claude.ai.
- **Fallback:** screenshots of every approved artboard in [phase-c/](phase-c/), exported on 2026-12-14 from canvas version `1797273932-9758`:
  - `01`–`04`: the editor at rest, refused, publishing and with history open;
  - `05`: the toolbar's moments;
  - `06`: the phone;
  - `07`: the form;
  - `08`: the fields;
  - `09`: the publish states;
  - `10`–`12`: the library and the picker, in single and multi mode;
  - `13`: the dialogs;
  - `14`: D1;
  - `15`: sign-in;
  - `16`: account.

  If the canvas and a screenshot differ, the canvas wins.

| Approved | Artboards |
|---|---|
| The editor (final) | page 9: `Ritill-Final`, `Ritill-Final-States`, `Ritill-Final-Mobile`; the form in `Ritill-Form` (page 8) |
| Publish states | page 2, `Birting`: its states as they appear inside the bar. Its panel layout is superseded by page 9 |
| Fields | page 3, `Reitir` |
| Library and picker | page 4: `Myndasafn` (M1), `Myndaval` (M2) |
| Dialogs and confirmations | page 5, `Gluggar`: dialogs 1–5 and 7; the toasts (6) are not adopted |
| Dashboard | page 6, `Yfirlit-A` (D1) |
| Sign-in and account | page 7: `Innskraning` with the split layout („Tvískipt“), `Adgangur` |

Superseded and not to be built: E1 and E2 (page 1), T1 and T3 (page 8), D2, the centred sign-in.

**How to read an artboard.** It is inline-styled HTML. Read it for proportions, hierarchy and spacing, never as code to copy. Its hexes are base.css tokens:

| Hex | Token |
|---|---|
| `#0a0a0a` | `--ink` |
| `#666` | `--ink-muted` |
| `#737373` | `--ink-subtle` |
| `#ebebeb` | `--border` |
| `#d4d4d4` | `--border-strong` |
| `#8f8f8f` | `--control` |
| `#fafafa` | `--subtle` |
| `#f2f2f2` | `--muted` |
| `#29773a` | `--accent` |
| `#3e9d4f` | `--accent-dot` |
| `#f5a524` | `--warn-dot` |
| `#b4232a` | `--danger-text` |
| `#fff5f5`, `#fbd5d2` | `--danger-bg`, `--danger-line` |

The mock tenant „Teiknistofan“ and its entries never enter code. Real words come from `i18n/is.ts` and the copy batches.

## Settled, and binding on all three

- **A2 foundations as in Phase B:**
  - **Type:** six sizes, plus 32 px for the greeting and the sign-in heading.
  - **Shape and colour:** radii of 6, 8 and 12; green only for Birta and for „live“; one primary action per view.
  - **Feedback:** the status pill; motion only to report a change.
- **Sidebar:** no counts. It stays as it is.
- **No toasts.** Feedback stays beside its control or in the bar. Where a menu item acts, the item says so before the menu closes (Afrita slóð → „Slóð afrituð“).
- **Feedback reports real states only.** Nothing claims success before `displayState` does.
- **Dialogs are native `<dialog>`,** through `ui/dialog-exit.ts` as today.
- **One third-party primitive:** Radix `DropdownMenu`, for menus. Adding another needs Einar's word.
- **No migrations planned in Phase C.** New reads go through the views the editor already reads, with its own session (RLS). Counts use `count: 'exact', head: true`. If a change turns out to need a migration, a grant or a new view, stop: it needs its own plan and a security review.
- **Core stays generic.** Section headings live in `modules/<client>`. No client name enters `apps/cms/src` or `packages/`.

## Shared pieces: built once, where first needed

| Piece | Built in | Used again in |
|---|---|---|
| `ui/Dialog.tsx`: a native dialog in three shapes (centred, side panel, bottom sheet), over `dialog-exit.ts` | WS1 PR 2 (history, Taka af vef, Eyða) | WS2 (picker, delete, the detail panel below 1024 px); WS3 (help, trash, purge) |
| `ui/Menu.tsx`: a thin Radix `DropdownMenu` wrapper in A2's look | WS1 PR 2 (Meira) | WS2 (a file's actions), only if the card needs one |
| Field layout (`ui/Field.tsx`, `controls.css`): label, control, one line of help or error | WS1 PR 4 | WS2 (detail panel, picker alt text), WS3 (account) |
| The alt-text warning (a badge on a card, a line under a field) | WS1 PR 4 (image field) | WS2 (library cards, picker), WS3 (dashboard nudge) |
| Counted tabs: `StatusTabs` takes any list of `{ label, count, href }` | WS2 PR 1 | WS2 picker |
| Counting files without alt text (`editor/server/library.ts`) | WS2 PR 1 | WS3 PR 1 (the dashboard nudge) |
| Entry thumbnails (`EntryThumb`, `api.draft_asset_refs`) | exists | WS3 PR 1 (the waiting list) |

## Sequence

1. **WS1, five pull requests:** sections, the publication hook, the editor frame, R16, the fields. Then one release after Einar's look, already authorized.
2. **WS2, three pull requests:** library toolbar, selection and detail, the picker. Then a release after his look.
3. **WS3, four pull requests:** dashboard, account, sign-in, the remaining pages. Then a release after his look.

The workstreams run one after another, not side by side. That way each one builds on the shared pieces as they landed, and no integration branch is needed (CLAUDE.md). Inside a workstream, pull requests land in order, each on its own branch off `main`.

## For every pull request

- **The lane decides the safeguards** ([working.md](../working.md)):
  - styles and markup alone take the presentation lane;
  - anything that loads data or changes handlers, state or how a control is reached gets one independent review and the browser specs;
  - publishing display gets an independent review;
  - sign-in and sessions get the security reviewer.
- **Each plan names its specs.**
- **Copy:** one batch per workstream.
  - It is prepared when the workstream starts, and approved by Einar before the first pull request that shows any of its strings merges.
  - A string found later goes to him as a small addition, approved before its pull request merges.
  - The batch goes in that first pull request's description.
- **Einar's look:** screenshots at 1440 and 375 px for each workstream. Add a recording at normal speed where motion changes.
- **Documents updated in the same change:** `editor-craft.md` where the look's rules change, and the editor changelog line in `history.md` with each release.
- **At the end of each workstream,** its plan's outcome goes into `history.md` (and `status.md` where an issue closes), and the plan is deleted. This master plan goes when WS3 does.

## Starting a workstream in a fresh session

1. **Read:**
   - `CLAUDE.md`;
   - this file;
   - the workstream's plan;
   - `docs/editor-craft.md`;
   - `docs/working.md` ("The presentation lane", "Review", "Testing");
   - the files the plan names.
2. **Read the workstream's artboards** from the canvas, as listed above. Where the canvas can't be reached, use the screenshots in `phase-c/`.
3. **Run the stack** (`pnpm db:start`, slot 1, unless another session holds it) and look at the screen as it is now on `demo` or locally before changing it.
4. **Work the pull requests in order.**
   - Each description says its lane, what was checked, and what wasn't.
   - Stop and ask Einar only for what CLAUDE.md reserves to him, or for a change to anything listed under "Settled".

## Decided (Einar, 2026-12-14)

1. **One coordinated release per workstream.** It follows Einar's approval of the workstream's look, under operations.md §8. That approval authorizes the deploy; nobody asks again for each pull request.
2. **The console** (the dark platform-admin pages) stays outside Phase C. It changes only where a shared piece changes by itself.
3. **The workstreams run in order:** 1, then 2, then 3.
4. **Workstream 1's decisions:** schema-driven section headings, Radix `DropdownMenu` as the one new primitive, one copy batch per workstream (its plan is done and deleted; what shipped is in [history.md](../history.md) and [editor-craft.md](../editor-craft.md)).
