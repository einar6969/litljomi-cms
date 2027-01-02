'use client';

import { RICH_TEXT_TABLE_MAX_CAPTION, RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS } from '@litljomi/rich-text';
import type { Editor } from '@tiptap/react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { LostText, useLostPaste } from '@/ui/LostText';
import { focusText } from '../rich-text-links';
import { addColumn, addRow, removeColumn, removeRow, setTable, type CurrentTable } from '../rich-text-tables';

const r = t.editor.richText;

/**
 * The controls of the table the caret is in, under the toolbar as a selected image's are: its caption,
 * its headings, rows and columns, and its removal. A row or a column goes in after the one the caret is
 * in. The buttons leave the focus in the text, so that writing goes on where it was.
 */
export function RichTextTable({ editor, id, table, onRemove }: { editor: Editor; id: string; table: CurrentTable; onRemove: () => void }) {
  const caption = useLostPaste(RICH_TEXT_TABLE_MAX_CAPTION, true, String(table.pos));
  const missing = table.caption.trim() === '';
  const button = (label: string, run: () => unknown, { disabled = false, pressed }: { disabled?: boolean; pressed?: boolean } = {}) => (
    <Button
      size="sm"
      disabled={disabled}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        run();
        focusText(editor);
      }}
    >
      {label}
    </Button>
  );
  return (
    <span className="rt-image rt-table-tools" role="group" aria-label={r.table} data-testid={`${id}-table`}>
      <label>
        {r.tableCaption}
        <input
          type="text"
          id={`${id}-table-caption`}
          maxLength={RICH_TEXT_TABLE_MAX_CAPTION}
          value={table.caption}
          aria-describedby={missing ? `${id}-table-help` : undefined}
          onPaste={caption.taking((next) => setTable(editor, table.pos, { caption: next }))}
          onChange={(e) => setTable(editor, table.pos, { caption: e.target.value })}
        />
      </label>
      {missing ? (
        <span id={`${id}-table-help`} className="help w-full">
          {r.tableCaptionHelp}
        </span>
      ) : null}
      <span className="rt-buttons">
        {button(r.headingRow, () => setTable(editor, table.pos, { headingRow: !table.headingRow }), { pressed: table.headingRow })}
        {button(r.headingColumn, () => setTable(editor, table.pos, { headingColumn: !table.headingColumn }), { pressed: table.headingColumn })}
      </span>
      <span className="rt-buttons">
        {button(r.addRow, () => addRow(editor), { disabled: !table.canAddRow })}
        {button(r.removeRow, () => removeRow(editor), { disabled: !table.canRemoveRow })}
        {button(r.addColumn, () => addColumn(editor), { disabled: !table.canAddColumn })}
        {button(r.removeColumn, () => removeColumn(editor), { disabled: !table.canRemoveColumn })}
      </span>
      <Button variant="danger" size="sm" onClick={onRemove}>
        {r.removeTable}
      </Button>
      {table.canAddRow && table.canAddColumn ? null : (
        <span className="help w-full">{r.tableFull.replace('{columns}', String(RICH_TEXT_TABLE_MAX_COLUMNS)).replace('{rows}', String(RICH_TEXT_TABLE_MAX_ROWS))}</span>
      )}
      <LostText text={caption.lost} onDismiss={caption.forget} testId={`${id}-table-caption-lost`} />
    </span>
  );
}
