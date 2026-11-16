# Editor craft: the refined visual and motion direction

| | |
|---|---|
| Approved | Einar, 2026-11-16: "Go ahead and implement the refined visual and motion direction in the real CMS" |
| Direction | *Expensive, not animated.* Sophistication through precision, timing and proportion on the existing flat Litljómi identity |
| Reference | The Motion Lab (`docs/design/motion-lab/`, an experimental reference outside the application; its README says what became of each concept): a reference for Skýið, springs and timing only. Its gradients, tints, glows, Ljómi light sweep, travelling title, palette, pointer light and search behaviour are **dropped** |

## Rules

- **The motion hierarchy.** How much moves depends on what the action means.

  | Tier | For | Budget | Motion |
  |---|---|---|---|
  | 0, immediate | hover, press, focus, selection, routine navigation | 0–100 ms | colour and opacity; press on `pointerdown`; no travel |
  | 1, settle | local state changes: menus, dialogs, the status pill, the glider, inline questions, the upload rows | 120–200 ms | short critically damped springs, at most a few px |
  | 2, moment | outcomes: saved (Skýið), published and confirmed, upload done, images added | 200–500 ms | expressed through form (line, shape, the cloud), never light |

- **Surfaces stay flat:** no gradients, tints, glows, sheen or bounce. Depth only where layers overlap (menus, dialogs).
- **No input latency, no layout shift.** Nothing moves under the pointer or caret, and no animation delays an action.
- **Reduced motion** keeps the meaning: states swap without drawing or moving. The global rule in `globals.css` already zeroes durations, so make sure nothing depends on an animation finishing.
- **No View Transitions API, no new dependency, no new copy.** Every visible word is an existing string in `i18n/is.ts`.
- **Guarantees unchanged:** autosave, the tab's copy of unsaved changes, conflict handling, screen-reader announcements, and the publication proof (nothing is shown as live before the site confirms it). Animations show the real state only and never simulate success.

## Tokens (`globals.css`, `:root`)

- `--ease-out: cubic-bezier(.2, .7, .2, 1)`; `--ease-in: cubic-bezier(.4, 0, 1, 1)`.
- Springs as precomputed `linear()` easings, generated once from physics (mass 1) and pasted as constants. The lab's `springs.js` has a solver.
  - `--spring-snap` (stiffness 700, damping 52, critically damped, ~160 ms) for small state changes.
  - `--spring-glide` (stiffness 380, damping 39, ~260 ms) for the glider and panels.
  - Each with an `@supports not (transition-timing-function: linear(0, 1))` fallback to `--ease-out`.
- Durations: `--t-0: 90ms` (hover in), `--t-0-out: 160ms`, `--t-1: 180ms`, `--t-2: 250ms`.

## 1. Controls and overlays (shared)

- **Buttons (`.btn` variants):** hover in `--t-0`, out `--t-0-out`. Press on `:active` at once (0 ms): the existing colour step plus `translateY(1px)`; release on `--spring-snap`. Never on disabled. The focus ring (keyboard only, `:focus-visible`) grows its offset 0→2 px in 140 ms.
- **The segmented control (`.seg`) and checkboxes:** the same press and focus behaviour.
- **Dialogs (help dialog, media picker):**
  - open: opacity 0→1 and scale .985→1 on `--spring-snap` (`@starting-style`);
  - close: 120 ms `--ease-in` to opacity 0 and scale .985, with `transition-behavior: allow-discrete` on `display` and `overlay`;
  - backdrop: dim fades with it, no blur.
  This replaces the fade-in shipped in PR #97.
- **The status pill (publish panel's `.state`):** background, border and colour transition in `--t-1`. The width animates between labels where `interpolate-size: allow-keywords` is supported, and is instant elsewhere. The text itself swaps at once (one live text node, unchanged for screen readers).
- **Craft details (bounded, no redesign):**
  - tabular figures on counts and times;
  - one radius scale (6 / 8 / 12 px) applied where components disagree today;
  - hairline borders consistently `var(--border)`;
  - page headings slightly tighter tracking.
  List each change in the PR.

## 2. Skýið: the save status (signature)

**Where:** `SaveLine` in `editor/form/EntryForm.tsx`, rendered in both save slots (the top bar and the panel's pinned bar).

The cloud is the brand mark's outline (`ui/Wordmark.tsx`), as an inline SVG about 18 px wide. Its stroke matches the label's weight, with round caps, aligned to the label's baseline.

| Visual state | When (from `useAutosave`) | Cloud | Visible label |
|---|---|---|---|
| rest | `idle` with nothing pending | closed outline, `--ink-muted` | hidden (see discoverability) |
| pending | `idle` with `pendingData() !== null` (typed, the debounce has not fired) | outline with a small gap at the stroke's end; appears once, no motion while typing | hidden |
| saving | `saving` that has lasted **300 ms** | a short segment travels along the outline, linear, about 1.2 s per lap | "Vistar…" |
| saved | `saved` | the gap closes and a check draws inside (180 ms) | "Vistað", visually hidden again after **2.5 s** |
| problem | `error`, `signed_out`, `conflict` | open outline in `--danger-text`, a small "!" inside, no motion | "Ekki vistað", persistent |
| restored | `restored` | open outline in the info tone | hidden |

**Timing rules:**
- A save that finishes within 300 ms goes straight from pending to saved; the saving state is never shown.
- Once shown, saving stays visible at least **500 ms**. Saved is then shown only after that, and only because the real state is `saved`.
- The visual state never runs ahead of the real one.

**Screen readers and tests:** the `role="status"` element keeps exactly today's text for every state (`t.editor.saving`, `t.editor.saved`, `t.editor.notSaved`, empty otherwise), in one text node, so `getByRole('status')` assertions hold. The visible label *is* that text node, visually hidden (clip, not `display:none`) when the table says hidden. The SVG is `aria-hidden`.

**Discoverability:**
- hovering the status reveals the label;
- when the text is empty (rest before any save, pending, restored), the SVG's wrapper carries `title` with the existing word for the visual state: rest "Vistað", pending "Vistar…", restored `t.editor.restoredCopy`;
- the wrapper is `aria-hidden`, so the title is not announced.

**Implementation:**
- a small hook mapping the real autosave state to the visual state with the two timers;
- CSS stroke-dash animation;
- unit tests with fake timers for each timing rule, including "never saved before the real saved";
- reduced motion: no draw and no travelling segment; shapes swap at once.

## 3. Publishing, navigation, sidebar

- **The publish confirmation, line-based:**
  - The track's segments fill in turn (each `--t-1`, 60 ms apart).
  - When the panel itself sees the state change to live during this visit, the badge's dot is replaced by a check that draws (250 ms). This happens only on that in-session change, never on page load; a page opened on a live entry shows the check still.
  - This replaces the separate check icon after the label from PR #97, with one check in the dot's place.
  - No light, no glow.
- **The sidebar glider:**
  - one neutral indicator (today's active-item background, no green) behind the current nav item;
  - it travels to the new item on navigation (`transform` and `height`, `--spring-glide`) and appears without motion on first render;
  - in `ui/Sidebar.tsx` (client), measured from the `aria-current` link;
  - in the drawer as well; reduced motion makes it jump.
- **Navigation, quiet precision:**
  - press feedback at once (rows and links get the Tier 0 press);
  - the existing `LinkPending` spinner after 150 ms;
  - on arrival, the content area (`main`) fades opacity .94→1 in 100 ms. No transform.
- **Return mark** (only if it stays this simple; otherwise leave it out):
  - The editor's back link and the list crumb link to the list with `#e-<entry key>`. Rows carry that id (`scroll-margin-top` clears the sticky bar), so Next scrolls to the row.
  - A tiny client component on the list page reads `location.hash` once on mount and marks that row, a neutral background fading out over 800 ms.
  - No storage and no other state. If it needs more than that, drop it and say so.

## 4. Media

- **Picker close:** the dialog's exit (section 1). Thumbnails newly added to an image field settle in place: opacity 0→1 and scale .98→1 on `--spring-snap`, 30 ms apart. Only items added after hydration animate; scope `@starting-style` behind a class set after mount, so page loads stay still.
- **Upload queue (`LibraryUpload`):** rows arrive on `--t-1`. Progress moves with `transform: scaleX` on `--spring-glide`, never width. A finished row's check draws in 180 ms. The drop zone's drag-over state is a border and background colour change in `--t-0`, no glow.

## Verification

- Unit tests for the Skýið timing hook, and the publish check (animates only on the in-session change).
- The CMS unit suite, lint, typecheck.
- Browser specs touching these surfaces: `editing`, `editor-probe-fixes`, `publish`, `design`, `media-library`, `library-picker`, `titles-and-urls`.
- A visual check at 1440, 768, 375 and 320 px, plus reduced motion.
