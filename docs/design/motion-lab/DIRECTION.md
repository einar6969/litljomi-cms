# Litljómi vefstjórn: visual and motion direction

> **Superseded.** This is the first direction, as explored in the Motion Lab. On 2026-11-16 Einar
> recalibrated it ("expensive, not animated": no gradients, glows or light effects). What shipped is
> specified in [`docs/design/editor-craft.md`](../editor-craft.md); see the status table in
> [`README.md`](README.md). Kept as the record of the exploration.

*Ljómi: calm precision, warm light.* Exploration, 2026-11-16. Nothing here is in production.

## The idea

*Litljómi* is colour and radiance (*litur*, *ljómi*). The editor should feel like a quiet,
exact instrument that answers the moment you touch it, and that marks success with light, not
bounce. Editors are not designers; they update a website a few times a month. What they need to
feel is that the tool is sure of itself: nothing wobbles, nothing waits, and when something they
did reaches the website, the interface glows for a moment.

The identity stays as it is. Warm canvas, ink, one green, Bricolage Grotesque for headings,
Albert Sans for text and the cloud mark. This pass refines it: light from above, a glider that
travels, springs instead of fades, and a few signature moments.

## Principles

1. **Answer within a frame.** Press feedback starts on `pointerdown`, not on click, and never
   waits for an animation. A slow network shows that it is slow, at the place that was touched.
2. **Physics, not choreography.** Parts move on springs. Structure (panels, lists, the glider) is
   critically damped and never overshoots. Only things that *arrive* (a toast, a check mark, a
   selected badge, a dialog) may overshoot, and by 4 % at most.
3. **Things come from somewhere.** A menu grows out of its button. A dialog opens from the control
   that opened it. Chosen images fly into the field they were chosen for. An opened entry's
   title becomes the page heading. Nothing appears from nowhere if it had a place before.
4. **One glider.** A single material (a soft green-tinted surface with a 1 px light edge) means
   *you are here*: the sidebar, tabs, segmented controls, the list filter. It always travels
   between positions and never jumps.
5. **Light is the reward.** Completion is light. **Ljómi** is a band of soft green light that
   sweeps once across the publish card when the website confirms the change, and a short glow on
   the cloud mark. No confetti, no bounce.
6. **Depth through light, not shadow weight.** Surfaces are lit from above: a hairline border, a
   1 px inner top highlight and a warm, low shadow. There are four elevations and nothing between them.
7. **Editing is sacred.** Nothing moves under the pointer or the caret. Text being typed is never
   animated. Motion never delays input, and a list never reorders while it is being read.
8. **Reduced motion keeps the meaning.** Movement becomes a cross-fade or happens at once. The
   Ljómi becomes a static glow that fades. The glider still marks where you are.

## Tokens

### Springs (as CSS `linear()` easings, computed from physics, so no library at run time)

| Name | Stiffness / damping (mass 1) | Settles | Overshoot | For |
|---|---|---|---|---|
| `--spring-snap` | 700 / 46 | ~170 ms | none | press release, toggles, small glider hops |
| `--spring-glide` | 380 / 36 | ~300 ms | none | panels, drawer, the glider across a list, page content |
| `--spring-arrive` | 520 / 33 | ~360 ms | ≤ 4 % | dialogs, menus, toasts, check marks, badges (520 / 26 measured 11 % overshoot) |

Exit: `cubic-bezier(.4, 0, 1, 1)`, 120 to 160 ms. Exits are always faster than entrances.

### Time

| | |
|---|---|
| Hover in / out | 90 ms / 160 ms |
| Press | 0 ms in (on `pointerdown`), released on `--spring-snap` |
| Focus ring | 140 ms, the offset grows 0 to 3 px |
| Stagger | 18 ms per item, capped at 8 items |
| Ljómi | 760 ms, once, ease-out; the cloud glow 1.2 s |

### Light and depth

| Level | Use | Recipe |
|---|---|---|
| e0 | canvas | `--canvas #fbfaf7` |
| e1 | cards, the form sheet, table | border `#e7e5de`, `inset 0 1px 0 #fff`, `0 1px 2px rgba(64,54,30,.05)` |
| e2 | menus, popovers, tooltips | e1 + `0 10px 28px -10px rgba(64,54,30,.20)` |
| e3 | dialogs, the picker, the palette | e1 + `0 28px 72px -20px rgba(64,54,30,.32)`, backdrop `rgba(32,28,20,.32)` + `blur(6px)` |

The primary button is lit from above: the accent, a 4 % darker base, an inner top highlight and a
1 px darker bottom edge. When pressed it is pressed in, not just darker.

### Type

Bricolage Grotesque for page headings and the large numbers on the dashboard, with optical size
on. Albert Sans for everything else. JetBrains Mono only for slugs and times. Counts and times use
tabular figures. Large headings have slightly tighter tracking, and a heading never lines up with a
field label at the same size.

## Signature interactions

1. **Ljómi.** When a publish is confirmed live, light sweeps the publish card and the status pill
   once, and the cloud mark glows. It is tied to proof: shown only when the site confirms.
2. **Skýið (the cloud as heartbeat).** The save status is the brand mark. Saving: the cloud's
   outline draws round. Saved: the stroke closes into a check. Not saved: the cloud stays open,
   in amber.
3. **The glider.** One travelling *you are here* across sidebar, tabs, segmented controls and filters.
4. **Continuity of the entry.** Opening an entry from a list carries its title into the page
   heading (View Transitions).
5. **Into the field.** Images chosen in the media picker fly from the grid into the image field.

## Foundations (the whole app)

- Springs as tokens, used through CSS custom properties.
- Tactile buttons: press on `pointerdown`, a spring back, an inner highlight, light hover lift.
- Overlay grammar: open from the invoker (`transform-origin`), arrive on a spring, leave quickly
  (`@starting-style` and `allow-discrete` for entry and exit).
- List grammar: FLIP for filtering and reordering, staggered entry capped at 8, no movement while
  hovered or focused.
- An animated focus ring for keyboard focus only.
- Status pills that morph: the width animates between labels, and the dot changes colour.
- Animated icons: a check that draws, an arrow that nudges 2 px, an upload arrow that lifts.

## Experiments (to judge before production)

- Page changes through the View Transitions API (same-document in the lab; in Next.js through
  React's `<ViewTransition>`, still experimental).
- A command palette (⌘K) to jump to any entry or page.
- A pointer-tracked light on dashboard cards: a faint highlight that follows the pointer.
- Paper grain on the canvas.

## Scope of the lab

Isolated in `docs/design/motion-lab/`. Static files, no build, no dependencies, no production code
or data. Mock content in Icelandic with the interface's own words. Images are drawn (SVG
and CSS); none are downloaded.
