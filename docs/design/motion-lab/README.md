# Motion Lab

> **Experimental design reference, not part of the application.** Nothing here is built, tested,
> linted or deployed with the CMS: `docs/` is outside the pnpm workspace, TypeScript, Vitest,
> ESLint (`docs/**` is ignored), the tenant-slug check (it scans `apps/cms/src` and `packages`)
> and every Vercel project. Do not import from it.

A self-contained prototype of motion and surfaces for Litljómi vefstjórn, made on 2026-11-16 to
explore the direction before anything was built. Static files, no build, no dependencies, no
network. The mock CMS is in Icelandic with a fictional tenant ("Demo", on the reserved
`.example` domain); these notes and the Lab panel are in English.

## Status: what became of it

The lab was built to `DIRECTION.md` (the first direction, *Ljómi*). After exploring it, Einar
recalibrated on 2026-11-16: *expensive, not animated*. Sophistication comes through precision and
timing on the existing flat identity, not through light or decoration. What shipped (PR #98) is
specified in **[`docs/design/editor-craft.md`](../editor-craft.md)**, which wins wherever it and
this folder disagree. The lab is kept as the record of the exploration and as a reference for
Skýið and the spring solver.

| Concept in the lab | Outcome |
|---|---|
| **Skýið**, the save status drawn as the brand's cloud | **Shipped** in PR #98 smaller and quieter than here; **rebuilt as drawn here** after Einar found it too subtle (2026-11-16): 30 px, the faint outline, the draw-round while saving, the close-then-check, "Vistað" visible. Kept from production: saving shown only after 300 ms and for at least 500 ms, an open gap while unsaved, the status text for screen readers. Dropped: the glow, "Reyna aftur". Einar: "I absolutely love Skýið". |
| Springs as CSS `linear()` easings, computed from physics (`springs.js`) | **Shipped**, retuned shorter and critically damped (`--spring-snap`, `--spring-glide`) |
| Press on `pointerdown`, the focus ring, the status pill's colour and width | **Shipped**; the press at this lab's values (`translateY(.5px) scale(.975)`, icon buttons 92 %) since PR #98's 1 px could not be seen |
| The glider | **Shipped, revised**: neutral, not green; in the sidebar it moves on the click, and segmented controls have it too |
| Dialogs opening from their invoker, leaving quickly | **Shipped** as here (from the control, 94 %, back in 140 ms, focus returned); no backdrop blur. PR #98 had opened them centred |
| The publish sequence | **Shipped, revised**: line-based (the track fills; the dot draws into a check, only on an in-session confirmation) |
| Images flying into the field | **Revised**: the picker closes and new thumbnails settle in place |
| The travelling title (shared-element view transition) | **Rejected**: too dramatic. Navigation is quiet (a 100 ms opacity arrival) plus a return mark on the list. No View Transitions API. |
| **Ljómi** (the light sweep) and every glow | **Rejected**: lighting effects |
| Lit buttons, gradients, tinted surfaces, haloed dots ("Nýtt, at rest") | **Rejected**: production stays flat |
| Live search, animated filtering, highlights, status counts | **Rejected**: new functionality for animation's sake; search is unchanged |
| The status filter as a segmented control with the glider | **Shipped** without counts: one click applies the server's filter (Einar, 2026-11-16) |
| Quiet row actions | **Shipped**: "Forskoða" and "Afrita slóð" on hover or focus (Einar, 2026-11-16, with the two strings) |
| The picker's grid stagger and numbered badges | **Shipped**: the first files stagger in; badges arrive on a spring and count down. The drop zone's glow stays rejected |
| The ⌘K palette, the pointer light, paper grain, the dashboard entrance | **Rejected** |
| The validation nudge | **Revised**: focus, the error border and the message, without movement |
| The draft Icelandic copy listed below | **Not used**: production added no new copy |

## Open it

ES modules need a server (they do not load from `file://`). From the repository root:

```sh
python3 -m http.server 8770 --directory docs/design/motion-lab --bind 127.0.0.1
```

Then open <http://127.0.0.1:8770/>. Chrome or Edge 125+ shows everything; see browser support below.
Edits in the mock reset on reload; nothing is stored or sent anywhere.

## The Lab panel

The "Lab" pill, bottom right (top right under 1024 px). It starts collapsed and remembers whether
it was open. From 1180 px the open panel docks and the app makes room for it; between 1024 and
1179 px it opens over the sidebar column, so it never covers the publish card. It holds:

- **Speed** 1×, 0.5×, 0.2×: scales every duration, springs, view transitions and CSS included.
- **Minni hreyfing**: reduced motion. Starts on when the OS asks for it.
- **Bera saman: Núverandi / Nýtt**: today's production behaviour (flat buttons, colour-only press,
  instant state swaps, native select, no view transitions) against the proposal.
- **Pointer light**: the experimental light on the dashboard cards.
- **Scenarios** for the current page (slow network, save fails, publish fails, hold for the site,
  site confirms, and so on) and a **What to try** note.

## What to try

| Route | Try |
|---|---|
| `#/verk/1` (editor) | "Replay publish" (any speed) runs the whole publication again. Type in Titill. Press Birta and watch the pill, the track, Ljómi and the history. "Hold for the site", then "Site confirms". "Empty the title", then Birta. Taka af vef. Bæta við úr safni. Narrow the window below 1024 px for the pinned bar. |
| `#/verk` (list) | The status filter, the search (`/` focuses it; "gardur" finds Garður), row hover, opening a row (its title travels into the heading). Hover the list and press "Another editor saves". |
| `#/myndasafn` | Drag an image file over the page; "Simulate upload". The picker is in the editor. |
| `#/efnividur` | Today beside the proposal: buttons, toggle, segmented control, checkbox, focus ring, select menu, tooltip warm-up, toasts, the pill morph, Skýið, the springs measured, the elevations. |
| `#/` (Yfirlit) | The first visit's one orchestrated entrance; the pointer light; "Skoða breytingar". |
| anywhere | ⌘K or Ctrl+K: the palette. |

## Files

| File | What |
|---|---|
| `index.html` | The shell and the overlay elements. |
| `lab.css` | Tokens, components, the current-mode and reduced-motion overrides. |
| `springs.js` | The damped-spring solver (CSS `linear()` easings and durations), the motion state, WAAPI helpers: FLIP, the glider, the height spring. |
| `ui.js` | Press feedback, the morphing pill, Skýið, Ljómi, segmented control, toggle, select menu, tooltips, toasts, dialogs. |
| `lab.js` | Routes, view transitions, sidebar and drawer, the Lab panel. |
| `editor.js`, `list.js`, `media.js`, `dash.js`, `mat.js`, `palette.js` | The scenes. |
| `data.js` | Mock content, the drawn illustrations, icon paths and the cloud. |
| `state.js` | Scenario switches shared by the panel and the scenes. |
| `fonts/` | Albert Sans, Bricolage Grotesque, JetBrains Mono (SIL OFL 1.1). |

## Decisions and notes from the exploration

*Notes from when the lab was built; the status table above says what was kept.*

- **`--spring-arrive` is 520 / 33, not 520 / 26.** Solved exactly, the table's 520 / 26 overshoots
  by about 11 %, against principle 2's 4 % cap. 33 keeps the stiffness and lands at 3.7 %.
  Efniviður draws both curves. The table's settle times read as "within 2 %"; the CSS durations
  run to within 0.1 % so curves end without a snap.
- **The glider is green-tinted**, as `DIRECTION.md` asks. Production's accent rule reserves green
  for "going out / is out"; a tinted glider softens that rule. Worth a decision.
- Motion animates transform, opacity, clip-path and filter. Height changes (the validation
  message, the unpublish question, the history row, list filtering) are done with FLIP on what
  follows, a clip on the block, and a clip plus a stand-in edge on the card, so layout changes once.
- The speed control scales the pretend network too (save, publish steps, uploads, slow-network
  waits), so 0.2× slows the whole sequence. Only the tooltip intent delay is left unscaled.
- "Nýtt" is a visible step at rest, not only in motion: lit buttons (the primary has a highlight,
  a darker lip and a green-tinted shadow; it presses in), inset fields with an accent ring and
  glow on focus, cards lit from above, the publish card one step up as the control surface,
  crisper pills with haloed dots, and Bricolage at a display optical size on a clearer scale.
  It is one scoped block in `lab.css` ("Nýtt, at rest"); "Núverandi" stays production's look.
- New Icelandic copy, all **DRAFT**: "Fylltu út þennan reit til að geta birt.", "Leita að færslu
  eða síðu…", "Síður", "Nýlegar færslur", "velja / opna / loka" (palette footer), "Tilraun",
  "Slóð afrituð", "Afrita slóð", "Annar ritstjóri vistaði", "Allt birt", "Efnisflokkar" as a card
  heading, "Óvirkt í tilrauninni.", "Sýna tilkynningu", "Næsta staða", "Gott kvöld.". Everything
  else is the interface's own wording from `apps/cms/src/i18n/is.ts`.

## Browser support

- **View Transitions** (same-document): Chrome/Edge 111+, Safari 18+, Firefox 144+. Elsewhere the
  page fades in with WAAPI instead, and there is no shared title.
- **`@starting-style` and `transition-behavior: allow-discrete`** (menus, dialogs, tooltips):
  Chrome 117+, Safari 17.5+, Firefox 129+ (no `overlay` in Firefox, so exits there are instant).
- **CSS `linear()`**: Chrome 113+, Safari 17.2+, Firefox 112+. Where missing, springs fall back to
  cubic-bezier approximations (detected at load).
- **Popover API**: Chrome 114+, Safari 17+, Firefox 125+.
