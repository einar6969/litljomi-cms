'use client';

import type { RichTextComponentOption } from '@litljomi/cms-schema';
import { optionalNodes, richTextDocSchema } from '@litljomi/rich-text';
import { richTextExtensions, richTextJSON } from '@litljomi/rich-text/editor';
import { EditorContent, useEditor, useEditorState, type Editor, type Extensions } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { MAX_ALT_LENGTH, MAX_CAPTION_LENGTH } from '@/editor/media/asset-metadata';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import { startingAlt, type PickedFile } from '@/editor/media/picker-selection';
import { loadAssetPreview } from '@/editor/media/preview-loader';
import { t } from '@/i18n/is';
import { Button, buttonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem } from '@/ui/Menu';
import { describedByOf, FieldUnder, RequiredMarker, type FieldNotice } from '@/ui/Field';
import { withoutPreviewMarks } from '@litljomi/cms-sdk/src/marks.ts';
import { LostText, useLostPaste } from '@/ui/LostText';
import { Notice } from '@/ui/Notice';
import { LabelEnd } from '@/ui/LabelEnd';
import type { FieldProps } from '../field-registry';
import { useLocked } from '../locked';
import { droppedNotice, normalizePastedHtml, type Dropped } from '../paste';
import { withPlaceholderMarks } from '../placeholder-marks';
import { useOptionalEditorTenant } from '../tenant-context';
import { altOnReplace, captionOnReplace, imageAt, insertImage, removeImage, replaceImage, selectedImage, setImageAlt, setImageCaption, type SelectedImage } from '../rich-text-images';
import { focusText, withLinkKey } from '../rich-text-links';
import { currentTable, insertComponent, insertTable, removeTopBlock, sameComponent, sameTable, selectedComponent } from '../rich-text-tables';
import { withComponentView } from './RichTextComponent';
import { imagePreviews, withImageView, type ImagePreviews } from './RichTextImage';
import { RichTextLink } from './RichTextLink';
import { RichTextRemoved, type RemovedBlock } from './RichTextRemoved';
import { RichTextTable } from './RichTextTable';

/**
 * A rich-text field (§5.4): Tiptap with the v1 configuration from `@litljomi/rich-text/editor`,
 * which only the CMS app loads (decision 23). Its parser drops anything outside the v1 node set,
 * so pasted Word or web content is cleaned on the way in (review focus 2); before that, pasted HTML
 * is tidied (`normalizePastedHtml`: Word lists become lists, a level-1 heading level 2, table cells
 * paragraphs) and a paste that left images or tables out says so in one line (A10). The value is saved only
 * while it validates against `richTextDocSchema`; an empty editor clears the field. Images already
 * in the document are kept.
 *
 * A field whose `images` option is on (LABAK stage 3) also inserts images from the library: the
 * toolbar's image button opens the library's picker and puts the chosen file at the cursor with its
 * default alt text and its own caption. The text shows each image's thumbnail, with its caption under
 * it; a selected image's alt text and caption for this use, replace (the same picker) and remove are
 * in the toolbar, and Backspace or Delete removes it too. On a replace, an alt text or a caption the
 * editor wrote stays, and one left as the previous file gave it becomes the new file's.
 * Without the option the field is exactly what it was before the option existed.
 *
 * Links (WR-01, WR-02): an address that is typed or pasted becomes a link of itself, and one pasted
 * over selected words links them (`@litljomi/rich-text/editor`). „Tengill“ (fields/RichTextLink) sets
 * a link to an address or to an entry of one of `links`, the types with a page of their own; it opens
 * by its button, and by ⌘K with words selected or the caret in a link (form/rich-text-links), which
 * is the search's key everywhere else.
 *
 * A field whose `documents` option is on (LB-32) also links to a PDF of the library: „Tengja við
 * skjal“ in the link controls opens the picker for documents, and a selected file link names its
 * file („Tengill á skjalið …“). The publish refuses a file link in a field without the option.
 *
 * A field with `code`, `tables` or `components` (decision 122.4) has a control for each: inline code;
 * a table, whose own controls stand under the toolbar while the caret is in it (fields/RichTextTable);
 * and „Innskot“, a menu of the components the site draws (fields/RichTextComponent). Without them the
 * field is exactly what it was. A document that holds one the field has no option for is not opened
 * here, since the editor would drop it: it is shown as unreadable and kept.
 */
export function RichTextField({ id, label, required, value, onChange, images = false, documents = false, code = false, tables = false, components = NO_COMPONENTS, links = NO_LINKS, help, notices }: FieldProps) {
  const initial = value == null ? { success: true as const, data: undefined } : richTextDocSchema.safeParse(value);
  const holds = initial.success && initial.data ? optionalNodes(initial.data) : null;
  if (!initial.success || (holds && ((holds.code && !code) || (holds.tables && !tables) || (holds.components && components.length === 0)))) {
    // A stored document this editor cannot load is shown as a notice and saved back unchanged.
    return (
      <div className="fld">
        <span className="lab">
          {label}
          {required ? <RequiredMarker /> : null}
        </span>
        <Notice role="note">{t.editor.richText.unreadable}</Notice>
        <LabelEnd id={id} />
      </div>
    );
  }
  return <RichTextEditor id={id} label={label} required={required} initial={initial.data} onChange={onChange} images={images} documents={documents} code={code} tables={tables} components={components} links={links} help={help} notices={notices} />;
}

const NO_LINKS: readonly string[] = [];
const NO_COMPONENTS: readonly RichTextComponentOption[] = [];

type Extras = { code: boolean; tables: boolean; components: readonly RichTextComponentOption[] };
type EditorProps = Extras & { id: string; label: string; required: boolean; initial: unknown; onChange: (value: unknown) => void; images: boolean; documents: boolean; links: readonly string[]; help?: ReactNode; notices?: readonly FieldNotice[] };

/** Opens the link control anew, also when it is open: it then reads the link at the caret again. */
const askAgain = (asked: number | null): number => (asked ?? 0) + 1;

function RichTextEditor({ id, label, required, initial, onChange, images, documents, code, tables, components, links, help, notices }: EditorProps) {
  const [invalid, setInvalid] = useState(false);
  // The link control: null while closed, and a new number each time it is asked for (its button, or ⌘K in the text).
  const [linkAsked, setLinkAsked] = useState<number | null>(null);
  // What the last paste left out, said in one line until the next paste (A10).
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  // WR-15: the image, table or component the toolbar's „Fjarlægja“ last took out, while the text is as that left it.
  const [removed, setRemoved] = useState<RemovedBlock | null>(null);
  const [forgetRemoved] = useState(() => () => setRemoved(null));
  const names = components.map((c) => c.name);
  const extras = code || tables || names.length > 0;
  const dropped = useRef<Dropped>({ images: false, tables: false });
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  const labelId = `${id}-label`;
  const describedBy = describedByOf(id, { help, notices });
  // One field's image previews, shared by its text and its toolbar (only with the images option).
  // They are read from the previews route of the form's tenant, with the form's other images.
  const tenant = useOptionalEditorTenant();
  const [previews] = useState<ImagePreviews | null>(() => {
    if (!images) return null;
    if (!tenant) throw new Error('RichTextField: images need an EditorTenantProvider');
    const { slug } = tenant;
    return imagePreviews((ref) => loadAssetPreview(slug, ref));
  });
  /** What was left out by the editor itself, after the tidying: said beside what that left out. */
  const lost = useRef<Dropped>({ images: false, tables: false });
  const editor = useEditor({
    // WR-17: a standalone „XX“ is marked where it stands (a decoration; the document is as it was).
    extensions: withPlaceholderMarks(
      withLinkKey(
        withViews(
          richTextExtensions({
            code,
            tables,
            components: names,
            onRefused: (why) => {
              lost.current = { ...lost.current, ...(why === 'tooLarge' ? { tooLarge: true } : { notInCell: true }) };
              setPasteNote(droppedNotice(lost.current));
            },
          }),
          previews,
          components,
        ),
        () => setLinkAsked(askAgain),
      ),
    ),
    content: (initial ?? undefined) as Record<string, unknown> | undefined,
    // Rendered on the server too; the editor mounts in the browser.
    immediatelyRender: false,
    // The field label is the accessible name (decision 39.3): aria-labelledby for browsers, and the
    // same text as aria-label for tools that read only the element's own attributes.
    editorProps: {
      attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, 'aria-label': label, ...(required ? { 'aria-required': 'true' } : {}), ...(describedBy ? { 'aria-describedby': describedBy } : {}) },
      // ProseMirror calls this while it parses a paste, before `handlePaste`.
      transformPastedHTML: (html) => {
        const result = normalizePastedHtml(withoutPreviewMarks(html), { tables, components: names });
        dropped.current = result.dropped;
        return result.html;
      },
      transformPastedText: (words) => withoutPreviewMarks(words),
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        // An image alone on the clipboard (a screenshot) is left out too. Word and Excel put a
        // picture of the copied text beside the text, so a file next to text does not count.
        const types = data ? [...data.types] : [];
        const imageOnly = !types.includes('text/html') && !types.includes('text/plain') && [...(data?.files ?? [])].some((file) => file.type.startsWith('image/'));
        lost.current = { ...dropped.current, images: dropped.current.images || imageOnly };
        dropped.current = { images: false, tables: false };
        setPasteNote(droppedNotice(lost.current));
        return false;
      },
      // A drop says it too where a table or a component can be among what is dropped.
      ...(extras
        ? {
            handleDrop: () => {
              lost.current = dropped.current;
              dropped.current = { images: false, tables: false };
              setPasteNote(droppedNotice(lost.current));
              return false;
            },
          }
        : {}),
    },
    onUpdate: ({ editor: current, transaction }) => {
      // StarterKit's trailing-node plugin puts an empty paragraph after a document's last block
      // when that block is not a paragraph (an image, a heading, a list, a quote), so the cursor can
      // go there. It does so on the first transaction after the document loads, which is often only
      // a focus or a click: then the editor's own transaction left the document as it was, and only
      // the plugin's appended one changed it. That is not an edit, and is not saved; the paragraph
      // is saved with the document's next real change, as before. The guard skips any change a
      // plugin appends to a transaction that changed nothing; today only the trailing node does that,
      // so check any new extension that answers a selection-only transaction against it.
      if (!transaction.docChanged) return;
      // A table with nothing written in it yet is there all the same.
      if (current.isEmpty && !(tables && holdsTable(current))) {
        setInvalid(false);
        latest.current(undefined);
        return;
      }
      const parsed = richTextDocSchema.safeParse(richTextJSON(current));
      setInvalid(!parsed.success);
      if (parsed.success) latest.current(parsed.data);
    },
  });

  const locked = useLocked();
  useEffect(() => {
    editor?.setEditable(!locked, false);
  }, [editor, locked]);

  return (
    <div className="fld">
      <span id={labelId} className="lab">
        {label}
        {required ? <RequiredMarker /> : null}
      </span>
      <div className="rt-box" data-locked={locked ? '' : undefined}>
        {editor ? <Toolbar editor={editor} id={id} label={label} previews={previews} documents={documents} code={code} tables={tables} components={components} links={links} linkAsked={linkAsked} setLinkAsked={setLinkAsked} onRemoved={setRemoved} /> : null}
        <EditorContent editor={editor} className="rt-content" />
      </div>
      <LabelEnd id={id} />
      <FieldUnder id={id} help={help} notices={notices} />
      {editor && (previews || tables || components.length > 0) ? <RichTextRemoved editor={editor} removed={removed} onGone={forgetRemoved} /> : null}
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

/** Images and components as they are shown in the text, in a field that has them. */
function withViews(extensions: Extensions, previews: ImagePreviews | null, components: readonly RichTextComponentOption[]): Extensions {
  const shown = previews ? withImageView(extensions, previews) : extensions;
  return components.length > 0 ? withComponentView(shown, components) : shown;
}

const holdsTable = (editor: Editor): boolean => {
  let found = false;
  editor.state.doc.forEach((node) => {
    found ||= node.type.name === 'table';
  });
  return found;
};

type ToolbarProps = Extras & {
  editor: Editor;
  id: string;
  label: string;
  previews: ImagePreviews | null;
  documents: boolean;
  links: readonly string[];
  linkAsked: number | null;
  setLinkAsked: Dispatch<SetStateAction<number | null>>;
  /** „Fjarlægja“ took an image, a table or a component out: the document before and after, for its way back under the text. */
  onRemoved: (removed: RemovedBlock) => void;
};

function Toolbar({ editor, id, label, previews, documents, code, tables, components, links, linkAsked, setLinkAsked, onRemoved }: ToolbarProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      code: code && e.isActive('code'),
      heading2: e.isActive('heading', { level: 2 }),
      heading3: e.isActive('heading', { level: 3 }),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      blockquote: e.isActive('blockquote'),
      link: e.isActive('link'),
    }),
  });
  // The selected image, for a field with the images option.
  const image = useEditorState({ editor, selector: ({ editor: e }) => (previews ? selectedImage(e) : null), equalityFn: sameImage });
  // The table the caret is in, and the selected component, for a field that has them.
  const table = useEditorState({ editor, selector: ({ editor: e }) => (tables ? currentTable(e) : null), equalityFn: sameTable });
  const component = useEditorState({ editor, selector: ({ editor: e }) => (components.length > 0 ? selectedComponent(e) : null), equalityFn: sameComponent });
  const inTable = table !== null;
  // Whether the menu of components just put one in: the text then takes the focus, and not the menu's button.
  const inserted = useRef(false);
  const linkOpen = linkAsked !== null;
  /** Closes the link control; the text takes the focus where it was. */
  const closeLink = () => {
    setLinkAsked(null);
    focusText(editor);
  };
  // The library's picker, open to insert an image at the cursor or to replace the selected one.
  const [picking, setPickingTarget] = useState<'insert' | SelectedImage | null>(null);
  // Whether the text had the focus as the picker opened (its buttons leave it there). The picker then
  // gives the focus back through the editor, which puts its own selection back with it (`view.focus`).
  // Given to the element itself, Safari puts the caret at the start of the text, the editor takes
  // that for a move of the caret, and the image just put in is no longer the one selected.
  const [fromText, setFromText] = useState(false);
  const backToText = useMemo<RefObject<HTMLElement | null>>(() => ({ current: { focus: () => focusText(editor, () => editor.view.focus()) } as HTMLElement }), [editor]);
  const setPicking = (target: 'insert' | SelectedImage | null) => {
    if (target !== null) setFromText(editor.view.hasFocus());
    setPickingTarget(target);
  };
  // An image's alt text and caption keep the library's limits: a paste that does not fit is cut with
  // what was left out shown (WR-03), never silently.
  // What did not fit is one image's: forgotten when another, or none, is selected.
  const pastedInto = image ? `${image.pos}:${image.ref}` : '';
  const altPaste = useLostPaste(MAX_ALT_LENGTH, true, pastedInto);
  const captionPaste = useLostPaste(MAX_CAPTION_LENGTH, true, pastedInto);
  // The alt text this use keeps when its image is replaced, for the picker's pane: the editor's own,
  // or '' when it is still the previous file's default (altOnReplace), once that default is known.
  const [keptAlt, setKeptAlt] = useState('');
  const replacing = useRef<SelectedImage | null>(null);
  const replace = (target: SelectedImage) => {
    replacing.current = target;
    setKeptAlt(target.alt.trim() === '' ? '' : target.alt);
    setPicking(target);
    void previews?.get(target.ref).then((previous) => {
      // Only for the image still being replaced: a late answer for another is dropped.
      if (replacing.current === target && previous !== null && target.alt === (previous.defaultAlt ?? '')) setKeptAlt('');
    });
  };

  const chain = () => editor.chain().focus();
  const toggle = (name: keyof typeof active, text: string, run: () => boolean, glyph: ReactNode, disabled = false) => (
    <Button disabled={disabled} aria-label={text} title={text} aria-pressed={active[name] === true} onMouseDown={(e) => e.preventDefault()} onClick={() => run()}>
      {glyph}
    </Button>
  );
  /** Takes out the block at `pos` with `take`, and offers the way back under the text. */
  const removeBlock = (pos: number, what: string, take: (editor: Editor, pos: number) => boolean) => {
    const before = editor.state.doc;
    if (take(editor, pos)) onRemoved({ before, after: editor.state.doc, pos, what });
  };
  const pick = (file: PickedFile, target: 'insert' | SelectedImage) => {
    if (target === 'insert') {
      insertImage(editor, file);
      return;
    }
    // An alt text the pane changed is this use's, taken as it is. One the pane left as it started (perhaps before the previous file's default was known) follows the usual rule: kept
    // only if the editor changed it from the previous file's default, which is awaited here, so a
    // confirm before the preview has loaded never carries the old default onto the new file.
    // The pane started from `startingAlt(file, keptAlt)`: anything else is the editor's, '' included
    // (an image kept as decoration).
    const chosen = file.alt !== undefined && file.alt !== startingAlt(file, keptAlt) ? file.alt : null;
    void previews?.get(target.ref).then((previous) => {
      // The position was read when the picker opened. If the text changed while the previous file's
      // preview was still loading (usually it is cached, and this runs at once) and that position no
      // longer holds the image the editor chose to replace, the replace is dropped: guessing which
      // image it became could change another use of the same file, and the image stays as it was.
      const now = editor.isDestroyed ? null : imageAt(editor, target.pos);
      if (now?.ref !== target.ref) return;
      // The caption follows the same rule as the alt text: the editor's own is kept, the previous file's own gives way to the new file's.
      const caption = captionOnReplace(now.caption, previous === null ? undefined : previous.caption, file);
      replaceImage(editor, target.pos, file, chosen ?? altOnReplace(now.alt, previous === null ? undefined : previous.defaultAlt, file), caption);
    });
  };

  return (
    <div role="toolbar" aria-label={t.editor.richText.toolbar}>
      <div className="rt-group">
        {toggle('bold', t.editor.richText.bold, () => chain().toggleBold().run(), <Icon name="bold" />)}
        {toggle('italic', t.editor.richText.italic, () => chain().toggleItalic().run(), <Icon name="italic" />)}
        {code ? toggle('code', t.editor.richText.code, () => chain().toggleMark('code').run(), <Icon name="code" />) : null}
      </div>
      <div className="rt-group">
        {toggle('heading2', t.editor.richText.heading2, () => chain().toggleHeading({ level: 2 }).run(), 'H2', inTable)}
        {toggle('heading3', t.editor.richText.heading3, () => chain().toggleHeading({ level: 3 }).run(), 'H3', inTable)}
      </div>
      <div className="rt-group">
        {toggle('bulletList', t.editor.richText.bulletList, () => chain().toggleBulletList().run(), <Icon name="bulletList" />, inTable)}
        {toggle('orderedList', t.editor.richText.orderedList, () => chain().toggleOrderedList().run(), <Icon name="orderedList" />, inTable)}
        {toggle('blockquote', t.editor.richText.blockquote, () => chain().toggleBlockquote().run(), <Icon name="quote" />, inTable)}
      </div>
      <div className="rt-group">
        <Button disabled={inTable} aria-label={t.editor.richText.hardBreak} title={t.editor.richText.hardBreak} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().setHardBreak().run()}>
          <Icon name="hardBreak" />
        </Button>
        <Button aria-label={t.editor.richText.link} title={t.editor.richText.link} aria-pressed={active.link} aria-expanded={linkOpen} onMouseDown={(e) => e.preventDefault()} onClick={() => (linkOpen ? closeLink() : setLinkAsked(askAgain))}>
          <Icon name="link" />
        </Button>
      </div>
      {previews || tables || components.length > 0 ? (
        <div className="rt-group">
          {previews ? (
            <Button
              aria-label={t.editor.richText.image}
              title={t.editor.richText.image}
              aria-haspopup="dialog"
              disabled={inTable}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setPicking('insert')}
            >
              <Icon name="image" />
            </Button>
          ) : null}
          {tables ? (
            <Button
              aria-label={t.editor.richText.table}
              title={t.editor.richText.table}
              disabled={inTable}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                insertTable(editor);
                focusText(editor);
              }}
            >
              <Icon name="table" />
            </Button>
          ) : null}
          {components.length > 0 ? (
            <Menu
              label={t.editor.richText.component}
              triggerClassName={buttonClasses()}
              align="start"
              trigger={
                <>
                  <Icon name="component" />
                  {t.editor.richText.component}
                </>
              }
              returnFocus={() => {
                if (!inserted.current) return null;
                inserted.current = false;
                return backToText.current;
              }}
            >
              {components.map((c) => (
                <MenuItem
                  key={c.name}
                  onSelect={() => {
                    inserted.current = insertComponent(editor, c);
                  }}
                >
                  {c.label}
                </MenuItem>
              ))}
            </Menu>
          ) : null}
        </div>
      ) : null}
      {/* Mounted anew each time it is asked for, so it reads the link at the caret then, and its address takes the focus. */}
      {linkOpen ? <RichTextLink key={linkAsked} editor={editor} id={id} label={label} documents={documents} links={links} onClose={closeLink} /> : null}
      {previews && image ? (
        <span className="rt-image" data-testid={`${id}-image`}>
          <label>
            {t.editor.image.alt}
            <input type="text" id={`${id}-image-alt`} maxLength={MAX_ALT_LENGTH} value={image.alt} placeholder={image.decorative ? t.editor.alt.decorative : undefined} onPaste={altPaste.taking((next) => setImageAlt(editor, image.pos, next))} onChange={(e) => setImageAlt(editor, image.pos, e.target.value)} />
          </label>
          <label>
            {t.editor.image.caption}
            <input type="text" id={`${id}-image-caption`} maxLength={MAX_CAPTION_LENGTH} value={image.caption} onPaste={captionPaste.taking((next) => setImageCaption(editor, image.pos, next))} onChange={(e) => setImageCaption(editor, image.pos, e.target.value)} />
          </label>
          <Button size="sm" aria-haspopup="dialog" onClick={() => replace(image)}>
            {t.editor.image.replace}
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => removeBlock(image.pos, t.editor.resolve.image, removeImage)}
          >
            {t.editor.image.remove}
          </Button>
          <LostText text={altPaste.lost} onDismiss={altPaste.forget} testId={`${id}-image-alt-lost`} />
          <LostText text={captionPaste.lost} onDismiss={captionPaste.forget} testId={`${id}-image-caption-lost`} />
        </span>
      ) : null}
      {table ? <RichTextTable editor={editor} id={id} table={table} onRemove={() => removeBlock(table.pos, t.editor.richText.table, removeTopBlock)} /> : null}
      {component ? (
        <span className="rt-image" data-testid={`${id}-component`}>
          <Button variant="danger" size="sm" onClick={() => removeBlock(component.pos, components.find((c) => c.name === component.name)?.label ?? t.editor.richText.component, removeTopBlock)}>
            {t.editor.richText.removeComponent}
          </Button>
        </span>
      ) : null}
      {previews && picking ? (
        <LibraryPicker
          mode="one"
          fieldLabel={label}
          currentAlt={picking === 'insert' ? '' : keptAlt}
          returnFocus={fromText ? backToText : undefined}
          onPick={([file]) => {
            if (file) pick(file, picking);
          }}
          onClose={() => {
            setPicking(null);
            // Focus goes back to the control that opened the picker; when that was nowhere, to the text.
            if (document.activeElement === null || document.activeElement === document.body) focusText(editor);
          }}
        />
      ) : null}
    </div>
  );
}

const sameImage = (a: SelectedImage | null, b: SelectedImage | null): boolean =>
  a === b || (a !== null && b !== null && a.pos === b.pos && a.ref === b.ref && a.alt === b.alt && a.caption === b.caption && a.decorative === b.decorative);
