# Phase C, workstream 1: the entry editor, fields and publishing

**Status: approved by Einar on 2026-12-14, with its four decisions (below). Ready to start.** It follows the master plan ([phase-c.md](phase-c.md)), including its copy and lane rules. The pull requests are a guide. The visual reference is the canvas, page 9: `Ritill-Final`, `Ritill-Final-States` and `Ritill-Final-Mobile`, with the shared form `Ritill-Form` (page 8) and the fields on page 3 (`Reitir`). As screenshots: `phase-c/01`–`08`. The pieces shared with workstreams 2 and 3 are built here: `ui/Dialog`, `ui/Menu`, the field layout and the alt-text warning (the master's table).

## What doesn't change

- Autosave and Skýið.
- Conflict, restored-copy and signed-out recovery.
- The publish request and its polling (`PublishPanel`'s schedule, `nextPollDelay`).
- Every state `displayState` can return, and its rule that success is never shown before its proof.
- Restore and its question; trash and its 30 days; preview.
- The save line stays the page's one `role="status"`.
- Approved strings are reused as they are.

## Pull requests, in order

They land on `main` one by one. Nothing is deployed until all five are in and Einar has seen the whole editor.

**0. Section headings from the schema.** *Not in the lane:* `packages/schema` and the modules. One independent review.
- **An optional `sections` on `defineType`:** `[{ label, fields: [key, …] }]`. It is checked when the type is defined: every key exists, and none appears twice.
- **It is for the editor only.** It is not in the content, the snapshot's content shape or the delivery. If `pnpm check:schema` sees it, it is recorded as non-breaking, with no version bump.
- **Fields no section lists** come after the last section, without a heading. A type without `sections` renders as one untitled section.
- **DLD, LABAK and demo opt in.** Their labels go in the copy batch.

**1. The publication state, extracted (no visible change).** *Publishing:* an independent review.
- Move `PublishPanel`'s state, polling, `send`, `publishNow` and unpublish into a `usePublication` hook.
- Today's unit tests and the `publish` specs pass unchanged.
- The bar, the history panel and the phone's bottom bar then read one source.

**2. The editor frame.** *Not in the lane:* it moves controls and adds dialogs. One independent review, the browser specs, and Einar's look.
- **New shared pieces:**
  - **`ui/Dialog.tsx`:** native `<dialog>`, through `dialog-exit.ts`, in three shapes: centred, side panel, bottom sheet.
  - **`ui/Menu.tsx`:** Radix `DropdownMenu` in A2's look (the one new dependency).
- **`entry-page.tsx` renders an `EditorBar`** in place of `TopBar` for an editable entry or single page. The outdated and trashed views keep `TopBar`.
- **The bar is sticky and sits on the form's 760 px column.** From left to right:
  - „‹ {type}“ (a single page goes back to the tenant home);
  - the title, once the heading has scrolled out of view (an `IntersectionObserver`);
  - the status pill and Skýið;
  - history, Meira, Forskoða and Birta.
- **The title gives way first.** It truncates (`min-width: 0`, ellipsis) before anything else; the pill, Skýið and the two buttons never shrink.
- **While publishing,** the three steps show only while the state is one of `TRACKS`' three labels. Every other state shows its own label in the pill, as `displayState` gives it. The check draws only when this panel saw the entry go live, as today.
- **The form:** no card and no rail, centred at a maximum of 760 px, with section headings (0) and hairlines between sections.
- **The title is the heading:** the title field, 32 px and borderless.
  - It is found by a hairline under it on hover, the focus ring, and the grey placeholder „Án titils“ when empty. On a touch screen (`(hover: none)`) the hairline is always there.
  - Its own label stays for screen readers.
  - A single page keeps its fixed heading.
- **History:** `RevisionHistory` in `ui/Dialog` as a side panel, and a bottom sheet below 768 px.
  - Its top holds the pill and the state's detail line.
  - Restore keeps its inline question.
- **Meira** (`ui/Menu`) holds existing actions only:
  - **Afrita slóð:** the list's helper and site address. The item reads „Slóð afrituð“ for a moment before the menu closes: no toast.
  - **Taka af vef… and Eyða færslu…:** each opens `ui/Dialog`, centred, with today's approved question. Cancel takes the focus.
- **Below 1024 px:**
  - one 60 px bar at the top: back, name, state, Skýið, history, Meira;
  - the pinned bottom bar with Forskoða and Birta, both labelled.
- **Styles:** `entry.css` and `responsive.css`. The `.pub`, `.rail` and `.unpub-out` rules go.

**3. A refusal that says what to fix (R16).** *Publishing display:* an independent review, which looks for a status that reassures falsely.
- **The data is there already:** `publish_requests.error.issues` gives each problem's full path and Zod code, and `error.refs` gives each refused reference.
- **A strip under the bar:** „Ekki hægt að birta: {n} reitir þarfnast lagfæringar“, with one link per field.
  - A link scrolls to `#field-<key>` and focuses it.
  - A list item is named „Fleiri myndir 3“, and its link opens that item.
  - The strip stays until a new request answers.
- **Each field named gets the error look** and one line, written from the Zod code in our own words. It never shows the issue's message or a value (S25).
- **What can't be named** (an outdated draft, a missing file, a generic case) keeps today's sentence.
- **Tests:** unit tests for the mapping from codes and paths to fields. Before and after, the four R16 cases are reproduced on `demo`.

**4. The field refinements.** They also land the shared field layout and the alt-text warning.
- **Presentation lane, with step 2's browser check:**
  - `ui/Field` and `controls.css` give every field one layout: label, control, one line of help or error. Labels move, so check the field's keyboard order and its accessible name.
  - The image field gets its empty state (library and upload, as today) and the alt-text warning (the badge and the line, reused in workstreams 2 and 3).
  - A video address shows a card from what the field already parses: provider, id, and the still image if one is chosen.
- **Not in the lane** (one independent look and the browser specs):
  - **Yes/no becomes a switch** (`role="switch"`) with its description. This changes the control and its handler.
  - **List items collapse** to their first text field, with „Opna alla“. This is local state only.
  - **The reference picker shows each entry's status** (`listReferenceOptions` adds `status` from the same view, with no grant and no migration). It warns before publishing when a chosen entry isn't published.

## Checks

- **Every pull request:** lint, typecheck and unit tests.
- **From 2 on,** the browser specs that touch the editor:
  - `publish`, `publish-while-saving`, `unchanged-status`, `restore`, `trash`, `editing`, `session-expiry`, `outdated-draft`;
  - `titles-and-urls`, `reference`, `list-group`, `scalar-fields`, `focal-alt`, `design`, `probe`.

  They follow the controls to their new places, with the same assertions about what is published.
- **By hand:** keyboard and pointer at 1440 and 375 px, Safari and Firefox included. This also closes `status.md`'s open item about the editor's motion.
- **Einar's look:** screenshots at the same widths, and one recording, at normal speed, of a publish and a refusal.

## Done means

All five merged and deployed by operations.md §8, checked on `demo` in production, a line in the editor changelog, `editor-craft.md` updated, R16 closed in `status.md`, and this plan deleted.

## Decided (Einar, 2026-12-14)

1. **Section headings:** the optional, editor-only `sections` (pull request 0).
2. **Radix `DropdownMenu` for Meira.** No other third-party primitive in this workstream.
3. **One copy batch,** prepared at the start and approved before pull request 0 merges, whose section labels are the first new words:
   - the section labels;
   - the strip's lines;
   - the field lines per code;
   - „Birtir…“;
   - „Uppkastið er óbreytt.“;
   - „Opna alla“;
   - the reference warning.
4. **Deploying:** one coordinated release after Einar's look, under the deployment safeguards.
