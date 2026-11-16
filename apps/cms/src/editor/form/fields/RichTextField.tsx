'use client';

import { richTextDocSchema } from '@litljomi/rich-text';
import { richTextExtensions } from '@litljomi/rich-text/editor';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { RequiredMarker } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import type { FieldProps } from '../field-registry';
import { droppedNotice, normalizePastedHtml, type Dropped } from '../paste';

/**
 * A rich-text field (§5.4): Tiptap with the v1 configuration from `@litljomi/rich-text/editor`,
 * which only the CMS app loads (decision 23). Its parser drops anything outside the v1 node set,
 * so pasted Word or web content is cleaned on the way in (review focus 2); before that, pasted HTML
 * is tidied (`normalizePastedHtml`: Word lists become lists, a level-1 heading level 2, table cells
 * paragraphs) and a paste that left images or tables out says so in one line (A10). The value is saved only
 * while it validates against `richTextDocSchema`; an empty editor clears the field. Inserting an
 * image inside rich text is M2 (decision 37.7); images already in the document are kept.
 */
export function RichTextField({ id, label, required, value, onChange }: FieldProps) {
  const initial = value == null ? { success: true as const, data: undefined } : richTextDocSchema.safeParse(value);
  if (!initial.success) {
    // A stored document this editor cannot load is shown as a notice and saved back unchanged.
    return (
      <div className="fld">
        <span className="lab">
          {label}
          {required ? <RequiredMarker /> : null}
        </span>
        <Notice role="note">{t.editor.richText.unreadable}</Notice>
      </div>
    );
  }
  return <RichTextEditor id={id} label={label} required={required} initial={initial.data} onChange={onChange} />;
}

type EditorProps = { id: string; label: string; required: boolean; initial: unknown; onChange: (value: unknown) => void };

function RichTextEditor({ id, label, required, initial, onChange }: EditorProps) {
  const [invalid, setInvalid] = useState(false);
  // What the last paste left out, said in one line until the next paste (A10).
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const dropped = useRef<Dropped>({ images: false, tables: false });
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  const labelId = `${id}-label`;
  const editor = useEditor({
    extensions: richTextExtensions(),
    content: (initial ?? undefined) as Record<string, unknown> | undefined,
    // Rendered on the server too; the editor mounts in the browser.
    immediatelyRender: false,
    // The field label is the accessible name (decision 39.3): aria-labelledby for browsers, and the
    // same text as aria-label for tools that read only the element's own attributes.
    editorProps: {
      attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, 'aria-label': label, ...(required ? { 'aria-required': 'true' } : {}) },
      // ProseMirror calls this while it parses a paste, before `handlePaste`.
      transformPastedHTML: (html) => {
        const result = normalizePastedHtml(html);
        dropped.current = result.dropped;
        return result.html;
      },
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        // An image alone on the clipboard (a screenshot) is left out too. Word and Excel put a
        // picture of the copied text beside the text, so a file next to text does not count.
        const types = data ? [...data.types] : [];
        const imageOnly = !types.includes('text/html') && !types.includes('text/plain') && [...(data?.files ?? [])].some((file) => file.type.startsWith('image/'));
        const lost = dropped.current;
        dropped.current = { images: false, tables: false };
        setPasteNote(droppedNotice({ images: lost.images || imageOnly, tables: lost.tables }));
        return false;
      },
    },
    onUpdate: ({ editor: current }) => {
      if (current.isEmpty) {
        setInvalid(false);
        latest.current(undefined);
        return;
      }
      const parsed = richTextDocSchema.safeParse(current.getJSON());
      setInvalid(!parsed.success);
      if (parsed.success) latest.current(parsed.data);
    },
  });

  return (
    <div className="fld">
      <span id={labelId} className="lab">
        {label}
        {required ? <RequiredMarker /> : null}
      </span>
      <div className="rt-box">
        {editor ? <Toolbar editor={editor} id={id} /> : null}
        <EditorContent editor={editor} className="rt-content" />
      </div>
      {/* Not role="status": the form's save status is the page's one status region. */}
      <div aria-live="polite">
        {pasteNote ? (
          <Notice tone="warning" role="note" data-testid={`${id}-paste-note`}>
            {pasteNote}
          </Notice>
        ) : null}
      </div>
      {invalid ? (
        <Notice tone="error" role="alert">
          {t.editor.richText.invalid}
        </Notice>
      ) : null}
    </div>
  );
}

function Toolbar({ editor, id }: { editor: Editor; id: string }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      heading2: e.isActive('heading', { level: 2 }),
      heading3: e.isActive('heading', { level: 3 }),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      blockquote: e.isActive('blockquote'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as unknown) ?? '',
    }),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const [linkInvalid, setLinkInvalid] = useState(false);

  const chain = () => editor.chain().focus();
  const toggle = (name: keyof typeof active, text: string, run: () => boolean, glyph: ReactNode) => (
    <Button aria-label={text} title={text} aria-pressed={active[name] === true} onMouseDown={(e) => e.preventDefault()} onClick={() => run()}>
      {glyph}
    </Button>
  );
  const openLink = () => {
    setHref(typeof active.href === 'string' ? active.href : '');
    setLinkInvalid(false);
    setLinkOpen((open) => !open);
  };
  const applyLink = () => {
    // setLink refuses an unsafe or empty href (the same rule as the schema).
    const ok = chain().extendMarkRange('link').setLink({ href: href.trim() }).run();
    setLinkInvalid(!ok);
    if (ok) setLinkOpen(false);
  };

  return (
    <div role="toolbar" aria-label={t.editor.richText.toolbar}>
      <div className="rt-group">
        {toggle('bold', t.editor.richText.bold, () => chain().toggleBold().run(), <Icon name="bold" />)}
        {toggle('italic', t.editor.richText.italic, () => chain().toggleItalic().run(), <Icon name="italic" />)}
      </div>
      <div className="rt-group">
        {toggle('heading2', t.editor.richText.heading2, () => chain().toggleHeading({ level: 2 }).run(), 'H2')}
        {toggle('heading3', t.editor.richText.heading3, () => chain().toggleHeading({ level: 3 }).run(), 'H3')}
      </div>
      <div className="rt-group">
        {toggle('bulletList', t.editor.richText.bulletList, () => chain().toggleBulletList().run(), <Icon name="bulletList" />)}
        {toggle('orderedList', t.editor.richText.orderedList, () => chain().toggleOrderedList().run(), <Icon name="orderedList" />)}
        {toggle('blockquote', t.editor.richText.blockquote, () => chain().toggleBlockquote().run(), <Icon name="quote" />)}
      </div>
      <div className="rt-group">
        <Button aria-label={t.editor.richText.hardBreak} title={t.editor.richText.hardBreak} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().setHardBreak().run()}>
          <Icon name="hardBreak" />
        </Button>
        <Button aria-label={t.editor.richText.link} title={t.editor.richText.link} aria-pressed={active.link} aria-expanded={linkOpen} onMouseDown={(e) => e.preventDefault()} onClick={openLink}>
          <Icon name="link" />
        </Button>
      </div>
      {linkOpen ? (
        <span className="rt-link">
          <label>
            {t.editor.richText.linkUrl}
            <input
              type="text"
              inputMode="url"
              id={`${id}-link-url`}
              value={href}
              aria-invalid={linkInvalid}
              aria-describedby={linkInvalid ? `${id}-link-help ${id}-link-error` : `${id}-link-help`}
              onChange={(e) => setHref(e.target.value)}
            />
          </label>
          <Button size="sm" onClick={applyLink}>
            {t.editor.richText.setLink}
          </Button>
          {active.link ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                chain().extendMarkRange('link').unsetLink().run();
                setLinkOpen(false);
              }}
            >
              {t.editor.richText.removeLink}
            </Button>
          ) : null}
          <span id={`${id}-link-help`} className="help w-full">
            {t.editor.linkHelp}
          </span>
          {linkInvalid ? (
            <span id={`${id}-link-error`} role="alert" className="err w-full">
              {t.editor.invalidUrl}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
