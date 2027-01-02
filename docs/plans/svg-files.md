# SVG files, as a strict subset

**Status: being built** on `claude/122-svg` for the release of decision 122 (point 7; Einar, 2027-01-02). When it is released, what lasts goes to [architecture.md](../architecture.md) §5.6 and this file is deleted.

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
| `svg`, `g`, `defs`, `clipPath` and the shapes | `fill`, `stroke`, `color` (paint or colour); `fill-opacity`, `stroke-opacity`, `opacity`; `fill-rule`, `clip-rule`; `stroke-width`, `stroke-dashoffset`, `stroke-miterlimit`, `stroke-dasharray`, `stroke-linecap`, `stroke-linejoin`; `vector-effect`, `paint-order`, `shape-rendering`, `display`, `visibility`; `transform`; `clip-path` |
| `svg` | `viewBox`, `preserveAspectRatio`, `x`, `y`, `width`, `height` |
| The shapes | Their own geometry: `d`, `points`, `x`, `y`, `width`, `height`, `rx`, `ry`, `cx`, `cy`, `r`, `x1`, `y1`, `x2`, `y2`, and `pathLength` |
| `clipPath` | `clipPathUnits` |
| The gradients | `x1`, `y1`, `x2`, `y2`, or `cx`, `cy`, `r`, `fx`, `fy`, `fr`; `gradientUnits`, `gradientTransform`, `spreadMethod`; `href` or `xlink:href`, written `href` in the copy |
| `stop` | `offset`, `stop-color`, `stop-opacity` |
| Any | `id`. Kept in the copy only where something refers to it |

## Attributes that carry nothing, left out of the copy

`xmlns` and the declarations below, `version`, `baseProfile`, `class`, `xml:space`, `enable-background`, `role`, `aria-label`, `aria-labelledby`, `aria-hidden`, `focusable`, `data-*`, and any attribute with the prefix of a drawing program.

A prefix is declared on the root alone, and only one of these, each with its own address and no other: `xlink`, `svg`, `rdf`, `cc`, `dc` (the last four may be declared and never used), and the drawing programs' `inkscape`, `sodipodi`, `sketch`, `serif`, `figma`, `bx`, `vectornator`, `i`, `x`, `graph`.

**Any other attribute refuses the file:** every `on…`, `style`, `filter`, `mask`, `href` anywhere but on a gradient, and everything unknown.

## Values

Read after character references are resolved and whitespace is brought to single spaces.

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

**A reference** names one element of the same file, of the right kind: a paint and a gradient's reference a gradient, a clip a `clipPath`. A missing or doubled target refuses the file. A `clipPath` and what is in it have no clip of their own, since clips within clips multiply the work of drawing; a gradient refers on at most eight times, so never in a circle.

## Bounds

| Bound | Limit |
|---|---|
| `MAX_SVG_BYTES` | 1,048,576 bytes, looked at before anything is read |
| `MAX_ELEMENTS` | 5,000 |
| `MAX_DEPTH` | 32 |
| `MAX_ATTRIBUTES` | 64 on one element |
| `MAX_VALUE_LENGTH` | 4,096 characters in an attribute, or in a title |
| `MAX_PATH_LENGTH` | 524,288 characters in `d` or `points` |
| `MAX_SIDE` | 100,000, either side of the `viewBox` |

Time and memory are linear in the file's size: one pass, no pattern that backtracks over what it has read.

## The copy

Written from what was read, never from the file's text: the elements and their drawing attributes in the order of the lists, values as above, nothing between them. No declaration, comment, title, prefix or unused `id`. Width and height are the `viewBox`'s, to the nearest whole number and at least 1.

## A refused file

Registration reads the stored bytes. What it refuses, and what is by its first bytes none of the library's other kinds, is removed from `media-private` at once by the privileged zone (`privileged/refused/`), which reads the object again and removes it only while no file of the library has its id and only if it refuses it too. Editors have no right to delete, before or after: with one, a member could change a file between its reading and its registration. If the removal fails, the editor is told the same, the failure is logged, and the sweep removes the object after a day as any that no file names. Meanwhile nothing in the CMS lists it or makes an address for it.
