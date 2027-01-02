# SVG files, as a strict subset

**Status: built, its stack tests still to run again (below),** on `claude/122-svg` for the release of decision 122 (point 7; Einar, 2027-01-02). When it is released, what lasts goes to [architecture.md](../architecture.md) §5.6 and this file is deleted.

An SVG opened at its own address is a document: it runs the script it holds and loads what it names. The storage host sends no header that would stop it. So the check is the whole protection, and it is one file of ours that loads no library: `apps/cms/src/lib/svg.ts`.

## What must always hold

1. **No original the CMS registers, and no public copy, holds an element, an attribute or a value outside the lists below.**
2. **A file is taken whole or refused whole.** Nothing unknown is skipped or repaired.
3. **The public copy of an accepted file, read again, is accepted and is the same picture.**
4. **Refusing is the default** for anything the reader does not positively recognise.

What 1 does not cover: a member of a tenant who leaves the CMS aside and calls the storage and the database functions with their own session can put any file in their own tenant's private folder and register it, as with every kind of file before. It reaches no site, since the worker reads the file itself before the commit and again when it writes the copy.

## The file

- UTF-8 without a byte order mark, and only characters XML allows.
- An XML declaration at the very start, if any: version 1.0, encoding UTF-8 or none named. No other processing instruction, no `DOCTYPE`, no `CDATA`.
- Comments may stand between elements, without `<`, `>` or `--` inside. They are left out of the copy.
- Character references: the five of XML and the numeric ones, to a character XML allows.
- One root, `<svg>`, with `xmlns="http://www.w3.org/2000/svg"` and a `viewBox`. Names are matched exactly, capitals too.
- Text only inside `title` and `desc`; between elements only whitespace.

## Elements

| Element | May hold |
|---|---|
| `svg` (the root alone), `g`, `defs` | `g`, `defs`, `clipPath`, the gradients, the shapes |
| `clipPath` | The shapes |
| `linearGradient`, `radialGradient` | `stop` |
| The shapes: `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`; and `stop` | — |
| `title`, `desc` (in any of the above) | Text. **Left out of the copy:** a site names a picture by its alt text |

**Any other element refuses the file,** wherever it stands and whatever its namespace; so does one with a prefix.

## Attributes that draw

| On | Attributes |
|---|---|
| `svg`, `g`, `defs`, `clipPath` and the shapes | `fill`, `stroke`, `color` (paint or colour); `fill-opacity`, `stroke-opacity`, `opacity`; `fill-rule`, `clip-rule`; `stroke-width`, `stroke-miterlimit`, `stroke-linecap`, `stroke-linejoin`; `vector-effect`, `paint-order`, `shape-rendering`, `display`, `visibility`; `transform`; `clip-path` |
| `svg` | `viewBox`, `preserveAspectRatio`, `x`, `y`, `width`, `height` |
| The shapes | Their own geometry: `d`, `points`, `x`, `y`, `width`, `height`, `rx`, `ry`, `cx`, `cy`, `r`, `x1`, `y1`, `x2`, `y2` |
| `clipPath` | `clipPathUnits` |
| The gradients | `x1`, `y1`, `x2`, `y2`, or `cx`, `cy`, `r`, `fx`, `fy`, `fr`; `gradientUnits`, `gradientTransform`, `spreadMethod`; `href` or `xlink:href`, written `href` in the copy |
| `stop` | `offset`, `stop-color`, `stop-opacity` |
| Any | `id`. Kept in the copy only where something refers to it |

## Attributes that carry nothing, left out of the copy

`xmlns` and the declarations below, `version`, `baseProfile`, `class`, `xml:space`, `enable-background`, `role`, `aria-label`, `aria-labelledby`, `aria-hidden`, `focusable`, `pathLength`, `data-*`, and any attribute with the prefix of a drawing program.

A prefix is declared on the root alone, and only one of these, each with its own address and no other: `xlink`, `svg`, `rdf`, `cc`, `dc` (the last four may be declared and never used), and the drawing programs' `inkscape`, `sodipodi`, `sketch`, `serif`, `figma`, `bx`, `vectornator`, `i`, `x`, `graph`.

**Any other attribute refuses the file:** every `on…`, `style`, `filter`, `mask`, `stroke-dasharray` and `stroke-dashoffset` (tiny dashes cost a browser seconds in a file of 6 KB), `href` anywhere but on a gradient, and everything unknown.

## Values

Read after character references are resolved and whitespace is brought to single spaces, with none around the value. Not so for `xmlns` and the prefixes' declarations, `id`, `href`, `gradientUnits`, `clipPathUnits` and `spreadMethod`: a browser compares those as they are written, so the reader does too. Only the letters a to z make a name; no other letter is folded to one.

| Kind | Grammar |
|---|---|
| Number | A sign, digits with a point, an exponent |
| Length | A number, and one of `px pt pc mm cm in em ex %` or nothing |
| Opacity, offset | A number, with or without `%` |
| Colour | One of CSS's named colours, `transparent`, `currentColor`, `inherit`, `#` with 3, 4, 6 or 8 hex digits, `rgb()` or `rgba()` of numbers |
| Paint | A colour, `none`, or `url(#id)` |
| Clip | `none` or `url(#id)` |
| Gradient's reference | `#id` |
| `id` that is referred to | A letter or `_`, then letters a to z, digits, `_ . : -` |
| Path | Path data to its end: `M` or `m` first, each letter with the numbers it takes, an arc's flags `0` or `1` |
| Points | Pairs of numbers |
| Transform | `matrix`, `translate`, `scale`, `rotate`, `skewX`, `skewY`, each with numbers in parentheses |
| The rest | One of a short list of words |

**A reference** names one element of the same file, of the right kind: a paint and a gradient's reference a gradient, a clip a `clipPath`. A missing or doubled target refuses the file. A `clipPath` and what is in it have no clip of their own; a gradient refers on at most eight times, so never in a circle.

## Bounds

| Bound | Limit |
|---|---|
| `MAX_SVG_BYTES` | 1,048,576 bytes, looked at before anything is read |
| `MAX_ELEMENTS` | 1,000 |
| `MAX_DEPTH` | 32 |
| `MAX_ATTRIBUTES` | 64 on one element |
| `MAX_VALUE_LENGTH` | 4,096 characters in an attribute, or in a title |
| `MAX_PATH_LENGTH` | 262,144 characters in `d` or `points` |
| `MAX_SIDE` | 100,000, either side of the `viewBox` |
| `MAX_GRADIENT_STEPS` | 8 references from one gradient to the next |
| `MAX_STOPS` | 64 in one gradient |
| `MAX_GRADIENT_PAINTS` | 128 shapes drawn with a gradient, a fill and a stroke apart; a group's counts for each shape in it |
| `MAX_LAYERS` | 32: the uses of clips, and the elements with an `opacity` of their own |
| `MAX_CROSSINGS` | 50,000 pairs of a path's lines and curves whose boxes overlap, the sum over the file, a clip's at each use. Counting them looks at 20,000,000 pairs at most |
| `MAX_CLIP_WORK` | 2,500: for each use of a clip, its shapes, and one more for every 32 characters of their paths (`CLIP_CHARACTERS`), times the shapes drawn under that use; the sum over the file |

Reading takes time and memory linear in the file's size: one pass, no pattern that backtracks over what it has read.

**What the bounds do for a browser.** They bound what multiplies, so that a small file can't cost what a large one does. A file's drawing cost is otherwise bounded by its size, and a file of 1 MB may still take a while. Where a product could hide:

| Where | How it could multiply | What holds it |
|---|---|---|
| A clip used many times, or over many shapes | Its contents are drawn again for each use | `MAX_CLIP_WORK` |
| A clip's use, and an `opacity`, on a shape too | Each is a layer as large as the picture, however little is in it | `MAX_LAYERS` |
| Clips within clips | Each level draws the one under it again | Not taken. Groups with clips inside one another are counted by `MAX_CLIP_WORK` |
| A path that crosses itself | WebKit's time grows with about the fourth power of the length: 0.4 s at 10 KB, 6 s at 20 KB, and then nothing is drawn at all | `MAX_CROSSINGS`. A bound on the length can't do it: a real mark has a path of 176,325 characters, drawn in 21 ms, since an outline hardly crosses itself |
| Dashes | A short pattern on a long line | Not taken |
| A gradient on many shapes | Each shape fills its area anew. Its stops and its chain of references make no difference that can be measured | `MAX_GRADIENT_PAINTS`, and `MAX_STOPS` and `MAX_GRADIENT_STEPS` all the same |
| A small pattern scaled up | `pattern` isn't taken, and nothing else repeats | Not taken |
| A half-transparent stroke, a very wide one, a large scale, coordinates far outside the picture | Each costs its own shape a constant, as the timings show | `MAX_ELEMENTS` |

## The copy

Written from what was read, never from the file's text: the elements and their drawing attributes in the order of the lists, values as above, nothing between them. No declaration, comment, title, prefix or unused `id`. Hidden shapes, and shapes that are defined and never used, stay as they are. Width and height are the `viewBox`'s, to the nearest whole number and at least 1.

## A refused file

Registration reads the stored bytes. What it refuses, and what is by its first bytes none of the library's other kinds, is removed from `media-private` at once by the privileged zone (`privileged/refused/`), which reads the object again and removes it only while no file of the library has its id and only if it refuses it too. Editors have no right to delete, before or after: with one, a member could change a file between its reading and its registration. If the removal fails, the editor is told the same, the failure is logged, and the sweep removes the object after a day as any that no file names. Meanwhile nothing in the CMS lists it or makes an address for it.

## The timings

Taken on 2027-01-02, on an Apple laptop with ten cores, headless: Playwright's Chromium and WebKit, a picture of 300 px on a screen of two to one. Milliseconds from the picture's address being set to the page having been painted with it, less the same for an empty picture. **The least of three runs,** since other work on the machine can only make a drawing slower; its load over the last minute is in brackets. In WebKit one run of the three, in a browser just opened, was mostly about 0.1 s slower than the others.

| File | Size | Chromium | WebKit | The reader |
|---|---|---|---|---|
| Layers: clip of 2, used 32 times | 2 KB | 2 (7.6) | 98 (8.1) | Taken |
| Layers: clip of 2, used 512 times | 27 KB | 52 (7.6) | 1,300 (8.0) | Refused |
| Layers: 32 faded groups side by side | 2 KB | 2 (7.6) | 62 (8.0) | Taken |
| Layers: 30 faded groups, 30 deep | 1 KB | 2 (7.6) | 56 (8.1) | Taken |
| Layers: 512 faded groups side by side | 28 KB | 19 (7.6) | 919 (8.1) | Refused |
| Layers: 32 shapes, stroked and faded | 3 KB | 3 (7.6) | 71 (8.1) | Taken |
| Layers: 512 shapes, stroked and faded | 39 KB | 53 (7.9) | 1,049 (7.9) | Refused |
| Clips: 78 circles x 32 uses | 4 KB | 52 (7.9) | 184 (7.9) | Taken |
| Clips: 312 circles x 32 uses | 12 KB | 185 (7.9) | 561 (7.9) | Refused |
| Clips: 990 circles x 2 uses | 34 KB | 36 (7.9) | 108 (7.8) | Taken |
| Clips: 2 circles around a group of 990 | 33 KB | 18 (7.9) | 126 (7.8) | Taken |
| Clips: 30 groups deep, 2 circles each, 40 shapes | 5 KB | 0 (7.9) | 89 (7.8) | Taken |
| Clips: 2,400 characters across, 2 uses | 3 KB | 8 (7.9) | 32 (8.7) | Taken |
| Clips: 2,400 characters across, 32 uses | 4 KB | 37 (7.9) | 486 (8.7) | Refused |
| Clips: 78,000 characters of outlines, 2 uses | 77 KB | 1 (7.9) | 31 (9.8) | Refused |
| Gradients: 2 stops, 128 shapes | 6 KB | 36 (7.7) | 182 (9.8) | Taken |
| Gradients: 64 stops through 8 others, 128 shapes | 9 KB | 41 (7.7) | 202 (9.8) | Taken |
| Gradients: 2 stops, 990 shapes | 49 KB | 338 (7.7) | 915 (9.6) | Refused |
| Crossings: 3,500 characters across | 3 KB | 7 (7.7) | 17 (9.3) | Taken |
| Crossings: 10,000 characters across | 10 KB | 8 (7.7) | 389 (9.3) | Refused |
| Crossings: 20,000 characters across | 20 KB | 8 (7.7) | 5,996 (7.8) | Refused |
| Crossings: 250 curves across | 6 KB | 5 (7.7) | 31 (7.8) | Taken |
| Crossings: 1,000 curves across | 23 KB | 8 (7.7) | 3,532 (7.2) | Refused |
| Size: 990 circles | 34 KB | 0 (7.7) | 92 (6.9) | Taken |
| Size: 990 circles, half-filled and stroked | 100 KB | 32 (7.7) | 426 (6.9) | Taken |
| Size: 990 circles, a stroke of 1e6 | 65 KB | 31 (7.5) | 125 (6.9) | Taken |
| Size: 990 circles, scaled up and down again | 68 KB | 15 (7.5) | 98 (6.9) | Taken |
| Size: 260,000 characters of outlines | 254 KB | 3 (7.5) | 22 (7.0) | Taken |
| Size: 260,000 characters of outlines, round stroke | 254 KB | 38 (7.5) | 243 (7.0) | Taken |
| All: every bound nearly reached at once | 91 KB | 131 (7.5) | 610 (7.0) | Taken |
| Size: 500 KB of outlines in five paths | 491 KB | 31 (7.5) | 35 (6.8) | Refused |

- **WebKit draws an SVG anew at every repaint,** so its time comes back each time the page is painted; Chromium keeps what it has drawn.
- **WebKit's 15 seconds are a time limit, not a cost.** A path of 50,000, 100,000 and 260,000 characters across took 15.00 s each, with 60 s allowed. The picture is then missing (392 dark pixels on the page, all of them the text beside it, where Chromium had 333,302), and the next repaint waits 15 s again. What such a path would really cost can't be measured this way; below the limit it grows from 0.4 s at 10,000 characters to 1.3 s at 14,000, 3.9 s at 18,000 and 6 s at 20,000.
- **Long lines that don't cross cost nothing much:** 2,600 of them side by side took 17 ms.
- **The 31 real marks,** read where they are: 30 are taken, and none is refused by a bound. The slowest is 345 KB with one path of 176,325 characters: 21 ms in WebKit and under 4 ms in Chromium. In Chromium the slowest took 6 ms. They have at most 39 elements and 3,004 crossings, and no clip, opacity or gradient.

**To take them again:** `e2e/svg-cost/measure.ts`, from `apps/cms`, says how: `ENGINE=webkit node e2e/svg-cost/measure.ts`, then `ENGINE=chromium`. It needs no stack, and runs one browser at a time. Under a minute each.

## Still to run, on a stack

1. `pnpm db:reset`; then in `apps/cms`, `npx vitest run --config vitest.integration.config.ts svg-files thumbnails preview-endpoint shared-preview`. It is the only proof that Storage answers a file's stored type to an editor's session and to the worker's key.
2. `npx playwright test e2e/svg-files.spec.ts`, and the picture of the one screen that changed, the file's panel with „Sækja frumrit“: `npx playwright test -c playwright.look.config.ts -g "content|svg-file"`.
