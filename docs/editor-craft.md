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

## Motion

Motion says what changed; it never decorates.

- Hover and focus change colour or opacity only (`--t-0`, out in `--t-0-out`). Nothing scales, presses or bounces.
- What opens, closes or changes state uses a short ease-out (`--t-1`, `--t-2`): dialogs fade, the drawer slides, the publish state recolours.
- Kept because they report something real: Skýið's save states (`editor/form/EntryForm.tsx`), the publish track and its check when the panel sees the entry go live, the link-pending spinner, upload progress, and the return mark on the row you came back to.
- Reduced motion keeps the meaning: states swap at once (`base.css` zeroes the durations), and nothing waits on an animation.
- An animation shows the real state only and never runs ahead of it. Autosave, conflicts, announcements and the publication proof are untouched by any of this.

## Judged by eye

Matching this page and passing tests don't show that a screen looks right. Einar sees a visual change before it merges ([working.md](working.md), "The presentation lane").
