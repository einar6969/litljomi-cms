# SVG files, as a strict subset

**Status: built, its drawing bounds provisional until the timings below are taken,** on `claude/122-svg` for the release of decision 122 (point 7; Einar, 2027-01-02). When it is released, what lasts goes to [architecture.md](../architecture.md) §5.6 and this file is deleted.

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
| Path | Starts with `M` or `m`; then only path letters, digits, signs, points, commas and spaces |
| Points | Digits, signs, points, `e`, commas and spaces |
| Transform | `matrix`, `translate`, `scale`, `rotate`, `skewX`, `skewY`, each with numbers in parentheses |
| The rest | One of a short list of words |

**A reference** names one element of the same file, of the right kind: a paint and a gradient's reference a gradient, a clip a `clipPath`. A missing or doubled target refuses the file. A `clipPath` and what is in it have no clip of their own; a gradient refers on at most eight times, so never in a circle.

## Bounds

| Bound | Limit |
|---|---|
| `MAX_SVG_BYTES` | 1,048,576 bytes, looked at before anything is read |
| `MAX_ELEMENTS` | 5,000 |
| `MAX_DEPTH` | 32 |
| `MAX_ATTRIBUTES` | 64 on one element |
| `MAX_VALUE_LENGTH` | 4,096 characters in an attribute, or in a title |
| `MAX_PATH_LENGTH` | 262,144 characters in `d` or `points` (provisional) |
| `MAX_SIDE` | 100,000, either side of the `viewBox` |
| `MAX_GRADIENT_STEPS` | 8 references from one gradient to the next |
| `MAX_STOPS` | 64 in one gradient (provisional) |
| `MAX_LAYERS` | 64: the uses of clips, and the groups with an `opacity` of their own (provisional) |
| `MAX_CLIP_WORK` | 5,000 (provisional): for each use of a clip, its shapes, and one more for every 32 characters of their paths (`CLIP_CHARACTERS`), times the shapes drawn under that use; the sum over the file |

Reading takes time and memory linear in the file's size: one pass, no pattern that backtracks over what it has read.

**What the bounds do for a browser.** They bound what multiplies, so that a small file can't cost what a large one does. A file's drawing cost is otherwise bounded by its size, and a file of 1 MB may still take a while. Where a product could hide:

| Where | How it could multiply | What holds it |
|---|---|---|
| A clip used many times, or over many shapes | Its contents are drawn again for each use; in groups within groups, Chromium applies it to each shape under it | `MAX_CLIP_WORK` |
| A clip's use, a faded group | Each is a layer as large as the picture, however little is in it | `MAX_LAYERS` |
| Clips within clips | Each level draws the one under it again | Not taken. Groups with clips inside one another are counted by `MAX_CLIP_WORK` |
| Dashes | A short pattern on a long line | Not taken |
| A gradient on many shapes | Its stops, and its chain of references, for each shape | `MAX_STOPS`, `MAX_GRADIENT_STEPS`: a constant for each shape |
| A small pattern scaled up | `pattern` isn't taken, and nothing else repeats | Not taken |
| `opacity` on a shape, a very wide stroke, a large scale, coordinates far outside the picture | By reasoning, each costs its own shape a constant; **to be shown by the timings** | The number of elements |
| One long path whose lines all cross | An engine sorts the edges that cross each row: more than linear within one path | `MAX_PATH_LENGTH`; **to be measured** |

## The copy

Written from what was read, never from the file's text: the elements and their drawing attributes in the order of the lists, values as above, nothing between them. No declaration, comment, title, prefix or unused `id`. Hidden shapes, and shapes that are defined and never used, stay as they are. Width and height are the `viewBox`'s, to the nearest whole number and at least 1.

## A refused file

Registration reads the stored bytes. What it refuses, and what is by its first bytes none of the library's other kinds, is removed from `media-private` at once by the privileged zone (`privileged/refused/`), which reads the object again and removes it only while no file of the library has its id and only if it refuses it too. Editors have no right to delete, before or after: with one, a member could change a file between its reading and its registration. If the removal fails, the editor is told the same, the failure is logged, and the sweep removes the object after a day as any that no file names. Meanwhile nothing in the CMS lists it or makes an address for it.

## The timings, and what the heavy turn runs

The provisional bounds come from a first, partial run (2027-01-02, this Mac, headless, one run each, a picture of 300 px on a screen of two to one), cut short when the machine ran out of memory. Milliseconds, Chromium / WebKit:

| File | Chromium | WebKit |
|---|---|---|
| A clip of 500 circles, used 500 times (44 KB) | 17,771 | 24,340 |
| 200 by 200 | 2,935 | 4,279 |
| 100 by 100 | 619 | 1,295 |
| 50 by 50 | 65 | 433 |
| A clip of 2 circles, used 2,400 times | 769 | 13,002 |
| A clip of 2,400, used twice | 315 | 436 |
| A clip of 1, used 4,900 times | 1,625 | 1,615 |
| A clip of 100 around a group of 2,400 shapes | 132 | 369 |
| 30 groups in one another, each with a clip of 20, around 2,000 shapes | 5,882 | 525 |
| A clip of one path of 20,000 characters across, used 200 times | 8,672 | 15,074 |
| The same, used 20 times | 796 | 15,008 |
| The same, used twice | 113 | 14,992 |
| One of 2,000 characters, used 200 times | 922 | 2,608 |
| The same, used 20 times | 63 | 220 |
| One of 20,000 characters of outlines, used 200 times | 119 | 485 |

So: about 5 ms a layer in WebKit; about 65 µs for a shape in a clip and 2 µs for a character in Chromium; and **a WebKit time of almost exactly 15 s that doesn't change with the work,** which looks like a time limit of its own and not a cost. The timings have to say which.

**To run, in this order, alone on the machine, from `apps/cms`.** `e2e/svg-cost/measure.ts` uses one engine at a time and a new browser for each file, closed before the next, and gives a file up after 20 s. Nothing in it needs a stack.

1. `ENGINE=chromium RUNS=1 node e2e/svg-cost/measure.ts`, then the same with `ENGINE=webkit`: the 32 recipes once each, about two minutes an engine and at most eleven.
2. `ENGINE=webkit RUNS=3 ONLY='across' node e2e/svg-cost/measure.ts`, and with `ENGINE=chromium`: the paths whose lines cross, several times, for the 15 s.
3. `ENGINE=webkit RUNS=3 ONLY='layers' …` and `ONLY='clips' …`, and Chromium's: the medians the two bounds are set from.
4. The 31 real marks, read where they are and never copied here: `ENGINE=chromium ONLY=logo-white node e2e/svg-cost/measure.ts <the site's folder of clients' files>`, then WebKit.
5. Then, without a browser: the constants set from 1 to 4 and no longer called provisional, and the reader's unit tests.
6. On a stack: `pnpm db:reset`; in `apps/cms`, `npx vitest run --config vitest.integration.config.ts svg-files thumbnails preview-endpoint shared-preview`. It is the only proof that Storage answers a file's stored type to an editor's session and to the worker's key.
7. On the same stack: `npx playwright test e2e/svg-files.spec.ts`, and the picture of the one screen that changed, the file's panel with „Sækja frumrit“: `npx playwright test -c playwright.look.config.ts -g "content|svg-file"`.
