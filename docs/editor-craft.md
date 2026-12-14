# Editor craft

How the editor should look and move. The values are in `apps/cms/src/app/styles/base.css`.

**The direction** (Einar, 2026-12-13): the Geist look of the approved A2 design, *Ritstjórn — Geist*. Neutral, precise and quiet: Geist type, white and grey surfaces, hairlines, small radii, dense but never cramped. The benchmark is A2's proportions and restraint as much as its colours. The artifact is the reference when in doubt.

## Guidance

- **Neutral first.** Text is `--ink`, `--ink-muted` or `--ink-subtle`; surfaces are `--canvas`, `--subtle`, `--muted`; lines are `--border`, and `--control` where a control's edge must reach 3:1.
- **Green means the site.** The publish action is the one green button (`btn-go`); a green dot means live. Everyday primary actions are black (`btn-ink`). One primary action per view.
- **Six type sizes:** 12, 13, 14 (body), 16, 20 and 28 px, in Geist, and 32 px for the greeting on the start page and the sign-in page. Headings are 600 with tight tracking; everything else 400 or 500. Geist Mono only for slugs, IDs and codes; times use Geist with tabular figures (`.num`). Bricolage Grotesque is kept for the „Litljómi“ wordmark alone.
- **Shape:** radii 6 px (controls), 8 px (panels, notices), 12 px (cards, dialogs). Separate with hairlines or fill; a shadow only where layers overlap.
- **Density:** controls are 40 px with a pointer and 44 px on a touch screen or at phone width (`--control-h`); the order buttons of a manually ordered list stay 44 px at every width.
- **Status** is a small outlined pill: a coloured dot and a word. Only an error is tinted. The word carries the meaning, never the colour alone.
- **Copy** is Einar's (one batch per piece of work), in the words of `i18n/is.ts`.

## The entry editor

The editor of Phase C, workstream 1 (approved by Einar on 2026-12-14; the canvas „Phase C — interface refinement“, page 9).

- **One bar,** sticky, on the form's 760 px column: „‹ {list}“, the title once the heading has scrolled away, the status pill and Skýið, then the history (a clock), Meira, Forskoða and Birta. The title gives way first; nothing else shrinks. Below 1024 px: one 60 px bar at the top (back, name, state, Skýið, history, Meira), and Forskoða and Birta pinned at the bottom.
- **The form** has no card and no side panel: centred at 760 px, the type's sections (`sections` on `defineType`, the module's words) under headings between hairlines. **The title is the heading,** typed in place: 32 px, borderless, a hairline on hover (always on touch), „Án titils“ in grey when empty. A single page keeps its name as its heading.
- **Publishing** shows three steps in the pill's place only on the way to the site; the live check's retry names itself as the third step. „Birt á vef“ shows its steps done for 2 s only when the page saw it happen, then the pill. Skýið steps aside meanwhile from 1024 px (still the page's status for a screen reader).
- **A refusal** is a red strip under the bar: how many fields need fixing and a link to each; each field named is marked and says in one line what to fix, from the problem's code, never the validator's message (S25). On a phone the bar says just „Ekki hægt að birta“.
- **Dialogs** are `ui/Dialog` (native: centred, or a side panel that is a bottom sheet below 768 px); a question's „Hætta við“ takes the focus, and a dialog stays open while its request is answered. **Menus** are `ui/Menu` (Radix `DropdownMenu`, the one third-party primitive); an item that acts says so before the menu closes. No toasts.
- **Fields:** an optional yes/no is a switch (a required one keeps Já and Nei); an image without alt text gets `ui/AltMissing`, a nudge, never a block; a recognised video address is a card; a list of groups closes its items to their first text, with „Opna alla“.

## The media library and the picker

Phase C, workstream 2 (the canvas, page 4: `Myndasafn` and `Myndaval`).

- **One toolbar,** the content list's: counted tabs on the left (`StatusTabs`; each count is a head count through the filter its tab applies), the search, the sort and the view on the right. Enter searches; the sort applies itself. No „Sía“ button.
- **A card** is its 4:3 thumbnail, the name and the size in mono, no box around it; the thumbnail carries the ring when the file is open or ticked. An image without alt text says „Alt vantar“ on its corner (`ui/AltMissing`, `short`).
- **Selection is by checkbox,** top left: with a pointer on hover and focus and on every card once one is ticked; on a touch screen always, 44 px. The bar (count, „Hætta við“, „Eyða“) lies over the toolbar's tabs, so ticking moves nothing. „Eyða“ asks in `ui/Dialog`.
- **A file's details** sit beside the files from 1024 px, and open as a sheet over them below (`AssetPanel`): headed by the file's name, then the preview with its focal point, the texts, „Notkun“, the facts in mono, and „Opna frumrit“ and „Eyða“ at the foot.
- **The picker** is a wide `ui/Dialog` (the whole screen below 768 px) with the library's tabs and a pane for the image in focus. Its „Alt-texti hér“ is this use's alt text: it starts from the field's own, else the file's default, goes to the form with the file, and never changes the default. Below 768 px the pane folds under the files and opens on a tap.

## The start page, account and the rest

Phase C, workstream 3 (the canvas: page 6 `Yfirlit-A`, page 7 `Innskraning` split and `Adgangur`, page 5 `Gluggar`).

- **The start page (D1):** the tenant's name as a mono kicker (still the page's h1) over „Góðan daginn.“ at 32 px, and the site's address as a quiet link whose dot is green only with the band's proof. The band's sentence heads what waits: up to eight entries, each with its list picture (when its type has one), title, type and time, and its pill (a refusal says just „Ekki hægt að birta“; the entry says what to fix); „Sýna allar“ opens every one. „Nýlegar breytingar“ is a compact table, one line a row from 768 px. Beside them, from 1024 px: the content types with their counts and a quiet „+“, the pages with their pills, and a nudge to the library's „Alt vantar“ filter only when images lack alt text.
- **Account** is settings rows: a label with its line of help on the left, the value or control on the right, hairlines between. „Breyta lykilorði“ opens the form in place; a change closes it and says so in the row.
- **Sign-in** is the split layout: the form centred at 380 px with a 32 px heading and 44 px controls, „Gleymt lykilorð?“ on the password label's line; the ink panel, Skýið and the line kept as they were before Phase C (Einar, 2026-12-14). Every password, code and link page uses the same frame.
- **Trash, the tenant chooser, error and not-found** use the content list's hairline rows and A2's headings. „Eyða endanlega“ asks in `ui/Dialog`, and a refusal is said in that dialog with where the item is used. Restoring acts at once. Help is a centred `ui/Dialog`.

## Motion

Motion says what changed; it never decorates.

- Hover and focus change colour or opacity only (`--t-0`, out in `--t-0-out`). Nothing scales, presses or bounces.
- What opens, closes or changes state uses a short ease-out (`--t-1`, `--t-2`): dialogs fade, the drawer slides, the publish state recolours.
- Kept because they report something real: Skýið's save states (`editor/form/EntryForm.tsx`), the publish steps and their check when the page sees the entry go live (`editor/form/EditorBar.tsx`), the link-pending spinner, upload progress, and the return mark on the row you came back to.
- Reduced motion keeps the meaning: states swap at once (`base.css` zeroes the durations), and nothing waits on an animation.
- An animation shows the real state only and never runs ahead of it. Autosave, conflicts, announcements and the publication proof are untouched by any of this.

## Judged by eye

Matching this page and passing tests don't show that a screen looks right. Einar sees a visual change before it merges ([working.md](working.md), "The presentation lane").
