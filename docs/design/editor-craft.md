# Editor craft: the refined visual and motion direction

| | |
|---|---|
| Approved | Einar, 2026-11-16: "Go ahead and implement the refined visual and motion direction in the real CMS" |
| Direction | *Expensive, not animated.* Sophistication through precision, timing and proportion on the existing flat Litljómi identity |
| Refined | Einar, 2026-11-16, after PR #98 shipped too subtle to notice, and rebuilt from the Motion Lab: Skýið as the lab drew it (30 px, "Vistað" visible at rest and until the next edit, the outline drawing round while saving); the lab's press; dialogs grow out of the control that opened them; the glider answers the click; a one-click status filter; quiet row actions; the picker's stagger and badges; the page arrival is removed. See "Judged at normal speed" |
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
- **Perceptible, judged by eye.** Matching this spec and passing tests does not show that an effect can be noticed. Each effect is judged in the real CMS at normal speed and normal viewing size before it ships ("Judged at normal speed" below), and an effect that adds nothing visible is removed, not kept as a token.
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

- **Buttons (`.btn` variants):** hover in `--t-0`, out `--t-0-out`. Press on `:active` at once (0 ms): the existing colour step plus `translateY(.5px) scale(.975)` (the Motion Lab's); release on `--spring-snap`, which is what reads as the press (1 px of travel, PR #98, could not be seen). Icon buttons (`.icbtn`) press to 92 %. Never on disabled. The focus ring (keyboard only, `:focus-visible`) grows its offset 0→2 px in 140 ms.
- **The segmented control (`.seg`) and checkboxes:** the same press and focus behaviour. A segmented control has a glider (`ui/seg-glider.ts`): the checked choice's surface, behind it, travelling on `--spring-snap` to a new choice, placed without motion on mount and on resize.
- **Dialogs (help dialog, media picker):**
  - open: from the control that opened it (`showModalFrom` in `ui/dialog-exit.ts`: `--ox`/`--oy`, 40 % of the way from the centre to the control), `translate(--ox, --oy) scale(.94)` → none on `--spring-glide`, opacity in 150 ms (`@starting-style`); the Motion Lab's;
  - close: 140 ms `--ease-in` back towards the control, opacity 0, with `transition-behavior: allow-discrete` on `display` and `overlay`;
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

The cloud is the brand mark's outline (`ui/Wordmark.tsx`), drawn as the Motion Lab drew it: an inline SVG 30 × 18.5 px (18 px in PR #98 was too small to read), a faint outline (`#e1ded4`) under the drawn one, both about 2.2 px, round caps, the check 2.5 px and centred in the body, 8 px from the label.

| Visual state | When (from `useAutosave`) | Cloud | Visible label |
|---|---|---|---|
| rest | `idle` with nothing pending | closed outline, `--ink-muted`, the check | "Vistað", shown as generated content (`data-rest`, empty alternative text): seen, never announced |
| pending | `idle` with `pendingData() !== null` (typed, the debounce has not fired) | the outline opens at the right shoulder (14 % of its length) in 180 ms, once; no motion while typing | hidden |
| saving | `saving` that has lasted **300 ms** | the outline draws round over the faint one and back, a lap in 1.5 s (Web Animations, ease-in-out); with reduced motion half of it stands drawn | "Vistar…" |
| saved | `saved` | the outline closes (from the gap in 180 ms, from the lap in 300 ms) and the check draws inside (260 ms, from 160 ms) | "Vistað", **until the next edit** |
| problem | `error`, `signed_out`, `conflict` | the outline broken (dashes) in `--danger-text` over a danger-tinted faint one, no motion | "Ekki vistað", persistent |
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
  - it travels (`transform` and `height`, `--spring-glide`) **when the click starts the navigation** (Link's `onNavigate`, client-side navigations only, never a new tab), not when the page has loaded, and the label's weight moves with it; `aria-current` stays on the page that is shown;
  - when the path changes, or on back and forward, it follows the `aria-current` link again, so a navigation that is abandoned or ends elsewhere takes it there; a failed one falls back to the browser's own navigation;
  - it appears without motion on first render and on resize;
  - in `ui/Sidebar.tsx` (client); in the drawer as well; reduced motion makes it jump.
- **Navigation, quiet precision:**
  - press feedback at once (rows and links get the Tier 0 press);
  - the existing `LinkPending` spinner after 150 ms;
  - the new page replaces the old at once. The arrival fade of PR #98 (.94→1 in 100 ms) is removed: it could not be seen, and a fade strong enough to see makes every page change slower.
- **Return mark** (only if it stays this simple; otherwise leave it out):
  - The editor's back link and the list crumb link to the list with `#e-<entry key>`. Rows carry that id (`scroll-margin-top` clears the sticky bar), so Next scrolls to the row.
  - A tiny client component on the list page reads `location.hash` once on mount and marks that row: `--border`, a step past hover, held for 0.4 s and then fading out, 1.4 s in all (PR #98's `--muted` fading over 800 ms could not be seen).
  - No storage and no other state. If it needs more than that, drop it and say so.

- **The list's status filter** (`editor/StatusFilterControl.tsx`, the Motion Lab's): a segmented control with the glider in place of the select. One click on a status applies it, by submitting the list's own GET form, so the filter is the server's as before; the arrow keys only move the choice, and "Sía" or Enter applies it. Without JavaScript it is a radio group in the form. No counts and no filtering as you type (search unchanged, Einar).
- **Quiet row actions** (`editor/RowActions.tsx`, the Motion Lab's): "Forskoða" (the entry page's preview, `usePreview`) and "Afrita slóð" (the entry's address on the site, `entrySiteUrl`, for an entry that is on it) appear at the end of the title cell when the row is hovered or holds the focus, in `--t-0`, moving nothing. A copied address shows a drawn check and says "Slóð afrituð" to a screen reader; a preview that cannot open says why under the title. Touch screens keep them on the entry's page. The two strings are Einar's (2026-11-16).

## 4. Media

- **Picker open:** from its button (section 1). Its first files arrive in a stagger, 18 ms apart for at most eight steps, opacity and a 4 px rise on `--spring-snap`; later pages and searches appear at once. A choice's numbered badge arrives from 60 % on `--spring-snap`; when an earlier choice is let go, the later numbers count down and the new digit slides in from above.
- **Picker close:** the dialog's exit (section 1). Thumbnails newly added to an image field settle in place: opacity 0→1 and scale .98→1 on `--spring-snap`, 30 ms apart. Only items added after hydration animate; scope `@starting-style` behind a class set after mount, so page loads stay still.
- **Upload queue (`LibraryUpload`):** rows arrive on `--t-1`. Progress moves with `transform: scaleX` on `--spring-glide`, never width. A finished row's check draws in 180 ms. The drop zone's drag-over state is a border and background colour change in `--t-0`, no glow.

## Verification

- Unit tests for the Skýið timing hook, and the publish check (animates only on the in-session change).
- The CMS unit suite, lint, typecheck.
- Browser specs touching these surfaces: `editing`, `editor-probe-fixes`, `publish`, `design`, `media-library`, `library-picker`, `titles-and-urls`.
- A visual check at 1440, 768, 375 and 320 px, plus reduced motion.

## Judged at normal speed

The acceptance for every effect here is that a person sees it, at normal speed and normal viewing size, in the real CMS, and that it feels calm. Before a change to this document ships, run the interactions below on the local stack and have Einar look at them:

- **Skýið:** open an entry, type, pause: the outline opens, then closes with the check and "Vistað", which stays until the next edit. Stop the network for "Ekki vistað".
- **The sidebar:** click another type; the glider moves at once and the page follows. Try it on a slow page, and press back while one loads.
- **The return mark:** open an entry from a long list, then "Til baka í lista".
- **Dialogs:** "Hjálp", and the media picker in an image field.
- **Buttons:** press and release a primary and a secondary button, and an icon button.
- **The status filter:** click a status; Tab into it and use the arrow keys.
- **Row actions:** hover a row of a list with published entries; copy an address; preview a draft.
- **The picker:** open it from an image field; choose three images, then let the first go.
