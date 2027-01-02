// Tables and components inside a rich-text field whose `tables` or `components` option is on
// (decision 122.4): the document changes the toolbar's controls make, with no I/O. Each keeps a table
// within its bounds and rectangular; the editor's own plugin stands behind them
// (`@litljomi/rich-text/editor`).
import { RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS } from '@litljomi/rich-text';
import { insertBlocks } from '@litljomi/rich-text/editor';
import { Fragment } from '@tiptap/pm/model';
import { NodeSelection, Selection, type Command } from '@tiptap/pm/state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, isInTable, selectedRect } from '@tiptap/pm/tables';
import type { Editor } from '@tiptap/react';
import { focusText } from './rich-text-links';

/** The table the caret, or the selected cells, are in, and what can be done to it from there. */
export type CurrentTable = {
  pos: number;
  caption: string;
  headingRow: boolean;
  headingColumn: boolean;
  canAddRow: boolean;
  canAddColumn: boolean;
  /** Not when every row, or column, would go: then it is the table that is removed. */
  canRemoveRow: boolean;
  canRemoveColumn: boolean;
};

export function currentTable(editor: Editor): CurrentTable | null {
  const { state } = editor;
  if (!state.schema.nodes.table || !isInTable(state)) return null;
  const { table, tableStart, map, top, bottom, left, right } = selectedRect(state);
  const { caption, headingRow, headingColumn } = table.attrs as Pick<CurrentTable, 'caption' | 'headingRow' | 'headingColumn'>;
  return {
    pos: tableStart - 1,
    caption,
    headingRow,
    headingColumn,
    canAddRow: map.height < RICH_TEXT_TABLE_MAX_ROWS,
    canAddColumn: map.width < RICH_TEXT_TABLE_MAX_COLUMNS,
    canRemoveRow: bottom - top < map.height,
    canRemoveColumn: right - left < map.width,
  };
}

export const sameTable = (a: CurrentTable | null, b: CurrentTable | null): boolean => a === b || (a !== null && b !== null && (Object.keys(a) as (keyof CurrentTable)[]).every((key) => a[key] === b[key]));

const NEW_ROWS = 3;
const NEW_COLUMNS = 3;

/** A new table at the caret, three by three with headings in its first row, and the caret in its first cell. */
export function insertTable(editor: Editor): boolean {
  const { state, view } = editor;
  const { table, tableRow, tableCell } = state.schema.nodes;
  if (!table || !tableRow || !tableCell || isInTable(state)) return false;
  const row = tableRow.create(null, Array.from({ length: NEW_COLUMNS }, () => tableCell.create()));
  const { tr } = state;
  const at = insertBlocks(tr, Fragment.from(table.create({ headingRow: true }, Array.from({ length: NEW_ROWS }, () => row))));
  if (at === null) return false;
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 3))).scrollIntoView());
  return true;
}

const run = (editor: Editor, command: Command): boolean => command(editor.state, editor.view.dispatch.bind(editor.view));

export const addRow = (editor: Editor): boolean => currentTable(editor)?.canAddRow === true && run(editor, addRowAfter);
export const addColumn = (editor: Editor): boolean => currentTable(editor)?.canAddColumn === true && run(editor, addColumnAfter);
export const removeRow = (editor: Editor): boolean => currentTable(editor)?.canRemoveRow === true && run(editor, deleteRow);
export const removeColumn = (editor: Editor): boolean => currentTable(editor)?.canRemoveColumn === true && run(editor, deleteColumn);

/** Sets the caption or a heading of the table at `pos`; the caret stays where it is. */
export function setTable(editor: Editor, pos: number, attrs: Partial<Pick<CurrentTable, 'caption' | 'headingRow' | 'headingColumn'>>): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (node?.type.name !== 'table') return false;
  // One line, as the format has it: an input strips line breaks itself, a paste that was cut may not.
  const caption = attrs.caption === undefined ? {} : { caption: attrs.caption.replace(/[\r\n\u2028\u2029]+/g, ' ') };
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs, ...caption }));
  return true;
}

/** The component the selection is on. */
export type SelectedComponent = { pos: number; name: string };

export function selectedComponent(editor: Editor): SelectedComponent | null {
  const { selection } = editor.state;
  return selection instanceof NodeSelection && selection.node.type.name === 'component' ? { pos: selection.from, name: String(selection.node.attrs.name) } : null;
}

export const sameComponent = (a: SelectedComponent | null, b: SelectedComponent | null): boolean => a === b || (a !== null && b !== null && a.pos === b.pos && a.name === b.name);

/** Puts a component in at the caret and selects it. One with choices starts on its first. */
export function insertComponent(editor: Editor, component: { name: string; choices?: readonly { value: string }[] | undefined }): boolean {
  const { state, view } = editor;
  const type = state.schema.nodes.component;
  if (!type) return false;
  const choice = component.choices?.[0]?.value;
  const { tr } = state;
  const at = insertBlocks(tr, Fragment.from(type.create({ name: component.name, ...(choice === undefined ? {} : { choice }) })));
  if (at === null) return false;
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).scrollIntoView());
  return true;
}

/** Removes the table or the component at `pos`, and gives the text the focus where it was. */
export function removeTopBlock(editor: Editor, pos: number): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (node?.type.name !== 'table' && node?.type.name !== 'component') return false;
  editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize).scrollIntoView());
  focusText(editor);
  return true;
}
