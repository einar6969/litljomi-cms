# Three options on a rich text: inline code, a table and „Innskot“

**Status:** built on `claude/122-rich-text`, not merged or deployed. CI runs its unit, database and integration suites; the browser specs and the pictures are still to be run. It carries out decision [122](../decisions.md#122), points 2, 4 and 5. When it is released, what it says is in [architecture.md](../architecture.md) §5.4 and [operations.md](../operations.md) section 2, and this file is deleted.

## The fact that shapes it

A site carries the renderer as files and updates when it chooses. The renderer 0.2.8, which the client sites run, drops the words under a mark it doesn't know and passes over a block it doesn't know, without a sign. So nothing of this may be delivered to a field whose module hasn't asked for it, and a module asks only once its site carries the renderer 0.2.9.

## The nodes

```json
{ "type": "text", "text": "www", "marks": [{ "type": "code" }] }

{ "type": "table",
  "attrs": { "caption": "Verðskrá", "headingRow": true, "headingColumn": false },
  "content": [
    { "type": "tableRow", "content": [
      { "type": "tableCell", "content": [{ "type": "text", "text": "Nafn" }] },
      { "type": "tableCell" }
    ] }
  ] }

{ "type": "component", "attrs": { "name": "price-chart", "choice": "wide" } }
```

- **Code** stands alone or with a link, in either order, and never with bold or italic.
- **A table** is rectangular: 1 to 100 rows, each of the same 1 to 12 cells (`RICH_TEXT_TABLE_MAX_ROWS`, `RICH_TEXT_TABLE_MAX_COLUMNS`). Its three attributes are all there, always. `caption` is one line of at most 300 characters (`RICH_TEXT_TABLE_MAX_CAPTION`), empty in a draft if need be. The headings are the table's, never a cell's. A cell holds text nodes alone, with no line break in them (U+2028 and U+2029 included); an empty one has no `content`, or an empty list. A cell has no attributes.
- **A component** has a `name` (`[a-z][a-z0-9-]*`, at most 64) and, where its declaration has choices, a `choice` (`[a-z0-9][a-z0-9-]*`, at most 64), which is otherwise absent, not null or empty. Nothing else.
- A table and a component stand directly in the document, never in a list, a quote or a cell.
- **A node is read by its `type`** (`nodeOf` in `doc-schema.ts`), and not by trying each kind in turn, which read a large table once for every older kind. What is accepted, given back and refused, with its codes and places, is as it was.

## The options

`richText({ code: true, tables: true, components: [{ name, label, choices?: [{ value, label }] }] })`. Each is off by default. Publishing refuses what the field has no option for, a component or a choice it doesn't declare, a component with choices that lacks one, and a table without its caption, which names it for a screen reader. A draft takes all the format takes. The renderer's prop is `components`, a map from a name to the site's React component, which is given `choice`.

## What the schema snapshot records

Only while on: `code: true`, `tables: true`, and `components`, each name with its choices' values. **Breaking:** an option turned off, a component or a choice removed, and choices given to a component that had none, since what is published has none. **Free:** an option, a component, or a choice beside others. Labels aren't recorded.

## What always holds

- **(a)** A document that could be published before this can be still, and a field without the options delivers it byte for byte as before.
- **(b)** No code, table or component is in a release for a field without its option.
- **(c)** Every table that the format accepts or the editor can produce is rectangular and within its bounds.
- **(d)** A component never carries content.
- **(e)** The editor never drops silently what was typed or pasted: it keeps it, or says what it left out.

(e) is tested by `paste-keeps-words.test.tsx` in `apps/cms`: random pastes, drops and moves, from outside and from another text, into a caret, a selection, a cell and selected cells, with each set of options. Every word that went in or stood outside the selection is there once afterwards, or a notice stands. **A field without tables leaves a table's caption out,** and says so for a paste but not for a drop: so it has been since before this, for every field, and the test doesn't ask it of them.

(a) to (d) are tested over documents made at random: `options-format.test.ts` and `tiptap-options.test.ts` in `packages/rich-text`, `rich-text-options.test.ts` in `packages/schema`. The second works on them in a real editor: typing, deleting, pasting, rows and columns.

**A fault that test leaves out,** which every field has today and is not this part's: ProseMirror fails on a paste of some copies that are cut inside nested lists (`Called contentMatchAt on a node with invalid content`, from its own clipboard reading or its fitting of the slice). The paste does nothing, and the text stays as it was. The test passes over that error only when the copy holds no table and no component.

## Who reads a text, and what each does

| Reader | Code | A table | A component |
|---|---|---|---|
| The projection | As it is | Links in cells resolved; the rest as it is | As it is |
| Plain text | Its words | The caption, then a line for each row, cells apart by „ \| “ | Nothing, unless the caller says what |
| The search's text (`private.extract_text`) | Ends no line (migration `20270106120000`) | The caption and each cell, a line each | Its name and choice as stored, as a select's value |
| References (`private.extract_refs`), file links, the link check, the import | As any text | Found in cells | None to find |
| A preview's marks | **Never marked** | Cells are | None |
| A preview's gaps | | A missing caption is one | |
| The conflict view, the comparison of versions | A change of formatting | In words; its headings are formatting | „[Innskot: label, choice]“ |
| A copy's checks | | Says something if its caption or a cell does | Says something |
| „XX“ | Found | Found in cells and the caption | |

A text's `target` length counts plain text fields alone, never a rich text, and nothing counts images in a table, which holds none.

## The help page

„Hjálp“ has a part, `text-more`, with lines for each of the three, each said only where a text of the module has that option (`textOptions` in `packages/schema`; `textCode`, `textTables` and `textComponents` in `helpFacts`). A tenant with none of them reads the page it read before.

## Choices made in building

- **ProseMirror's table editing** (`@tiptap/pm/tables`, already installed) over nodes of our own, not Tiptap's table extension: its cells hold any blocks and its headings are cells of another kind. The editing keeps `colspan`, `rowspan` and `colwidth` on a cell, always the same here; `richTextJSON` takes them off before anything is saved, and the format refuses them.
- **Merged cells are split** when pasted: the first keeps the words and the others are empty, so nothing is lost. One cell alone from a spreadsheet comes in as words.
- **A table over the bounds is left out whole,** with a sentence; the words around it come in.
- **Cells pasted into a table** go into the cells from the caret, or from the selection's top left, on, and the table grows for them, as in a spreadsheet. Words that stood in cells that weren't selected are said to have given way. One cell at a caret is its words.
- **Anything else pasted into a cell** becomes one line, but for what a line can't hold (an image, a component, a table among other blocks or with a caption), which goes in whole after the table.
- **A table pasted with the caret in a list or a quote** goes after it.
- **A drop goes by the paste's rules,** at the place it is dropped on. A move that would divide a table (a selection that begins in a table and ends outside it) does nothing. A whole table that is moved leaves nothing behind.
- **Several lines of code** pasted from a block of code (`<pre>`) are lines of inline code with line breaks between them, since there is no block of code.
- **Enter in a cell** goes down a row, and from the last row out of the table. Tab in the last cell makes a new row.
- **A component copied in the editor** carries a key made anew with each page, so HTML from elsewhere never makes one. One copied in another window is left out, with a sentence.
- **A stored text with something its field has no option for** isn't opened by the editor, which would drop it: it is shown as unreadable and kept, as any text the editor can't load.
