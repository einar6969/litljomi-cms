# Phase C, workstream 2: the media library and the picker

**Status: approved by Einar on 2026-12-14. Starts after workstream 1's release.** It follows the master plan ([phase-c.md](phase-c.md)), including its copy and lane rules. The pull requests are a guide. The visual reference is the canvas, page 4: `Myndasafn` (M1) and `Myndaval` (M2). As screenshots: `phase-c/10`–`12`.

## What is there, and what doesn't change

- **The library** (`app/(editor)/t/[tenant]/assets/page.tsx`) is rendered on the server, with its state in the URL: search, filter, sort, view, page, `?file=`.
- **A file's details** already open in a panel beside the grid (`AssetDetail`, the `has-file` class). `/assets/[assetId]` stays for direct links.
- **The pieces:** selection is `LibrarySelect`; upload is `LibraryUpload`, with dropping files anywhere on the page; the picker is `LibraryPicker` (a native dialog, modes `one` and `many`, upload inside it).
- **Unchanged:**
  - uploads, thumbnails, and saving the focal point, caption, photographer and default alt text;
  - trash and permanent deletion, and their refusal while a file is in use, with links to where;
  - PDFs for modules with `supportsDocuments` (DLD) and their filters;
  - every read through `asset_list` and `asset_usage` with the editor's session;
  - the URL state;
  - page size 60.

## Pull requests, in order

**1. One toolbar, counted tabs, the grid.** *Not in the lane* (the page loads counts): one independent review.
- **The three rows of controls become one,** in the content list's pattern.
  - **Tabs on the left:** „Allar“, then „Myndir“ and „PDF-skjöl“ where the module takes documents, then „Vantar alt-texta“ and „Ónotaðar“.
  - **On the right:** search, sort and the view toggle.
- **Enter searches.** The „Sía“ button goes, as it did in the list (#169).
- **Counts:** „Allar“ and „Ónotaðar“ come from `asset_summary`, as today. The others are head counts on `asset_list` through `applyLibraryFilter`, so they mean exactly what the filter shows. Add `countLibraryFiles` in `editor/server/library.ts`; WS3 reuses it for the dashboard's alt-text nudge.
- **`StatusTabs` becomes generic:** a list of `{ label, count, href, current }`. The content list's tabs render as before. Keep it to one component, not two.
- **Cards:** a 4:3 thumbnail, the name, the size and dimensions in mono, and WS1's alt-text badge („Alt vantar“) on images without alt text. The list view keeps its columns in A2's table style.
- **The summary line under the heading stays.** The drop hint moves into it („… · dragðu skrár hingað“).
- **Specs:** `media-library`, `thumbnails`, `design`.

**2. Selection by checkbox, and the detail panel.** *Not in the lane* (it changes how controls are reached): one independent review and the browser specs.
- **Each card gets a checkbox,** top left. It replaces „Velja skrár“'s mode.
  - **With a mouse,** it appears on hover and focus, and on every card once one is ticked.
  - **On a touch screen** (`(hover: none)`; base.css's `(pointer: coarse)` rule already makes controls 44 px), it is always shown. Its target is 44 px, the image stays tappable to open the details, and nothing depends on hover or a long press.
  - Checked in the browser at 375 px with touch emulation.
- **Ticking shows a bar** with the count, „Hætta við“ and „Eyða“. It is today's bulk delete, with its refusal for files in use, its question now in WS1's `ui/Dialog`.
- **Keyboard:** Tab reaches the checkbox, Space ticks it, and Enter on the card opens its details, as now.
- **The detail panel in A2:**
  - the preview with its focal point;
  - the alt text, with its note that it is the default wherever the file is used;
  - the caption and the photographer;
  - „Notkun“ as links;
  - the mono facts;
  - at the foot, „Opna frumrit“ and „Eyða“.

  It uses WS1's field layout. Below 1024 px it opens as a bottom sheet (`ui/Dialog`) rather than replacing the grid.
- **`/assets/[assetId]`** renders the same component in a page.
- **Specs:** `media-library`, `focal-alt`, `trash`, `thumbnails`.

**3. The picker with a preview pane (M2).** *Not in the lane:* it changes the picker's contract with the fields. One independent review.
- **The dialog becomes `ui/Dialog`** (centred and wide; full screen below 768 px). Focus, Esc, exit and upload inside behave as today.
- **The toolbar:** the library's counted tabs (`Allar`, `Ónotaðar`, `Vantar alt-texta`, and the type filter where documents apply), and search. The design's „Nýlegar“ tab is dropped, because newest-first is already the order.
- **The pane** shows the file in focus: preview, name, dimensions, and „Alt-texti hér“.
  - The alt text field is filled from the field's current alt text, else the file's default. If both are empty, a warning appears.
  - In `many`, the alt text is kept per file and the numbered order stays.
  - Below 768 px the pane folds under the grid and opens on a tap.
- **The contract change:** `PickedFile` gains `alt`. `imageValueOf` uses it before the current or default alt text. The image field, the list of images and rich text's image all pass it on.
- **Unchanged:** the field still lets the alt text be changed after the choice, and nothing writes the default alt text from the picker.
- **Specs:** `library-picker`, `media-richtext`, `rich-text-images`, `list-group`, `focal-alt`.

## Copy batch

One approval, given before pull request 1 merges. The tab labels exist. New:
- „Alt vantar“ (the badge);
- „{n} valdar“;
- the selection bar's question when deleting several files, which reuses trash's;
- „Alt-texti hér“;
- the picker's two help lines (with alt text, and without).

## Done means

All three merged, the look approved, deployed as one release by operations.md §8, checked on `demo` in production, the changelog line, and this plan deleted.
