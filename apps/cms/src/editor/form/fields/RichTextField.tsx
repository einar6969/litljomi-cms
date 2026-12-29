'use client';

import { richTextDocSchema } from '@litljomi/rich-text';
import { richTextExtensions } from '@litljomi/rich-text/editor';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_ALT_LENGTH, MAX_CAPTION_LENGTH } from '@/editor/media/asset-metadata';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import { startingAlt, type PickedFile } from '@/editor/media/picker-selection';
import { loadAssetPreview } from '@/editor/media/preview-loader';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { RequiredMarker } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import type { FieldProps } from '../field-registry';
import { droppedNotice, normalizePastedHtml, type Dropped } from '../paste';
import { useOptionalEditorTenant } from '../tenant-context';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { altOnReplace, imageAt, insertImage, removeImage, replaceImage, selectedImage, setImageAlt, setImageCaption, type SelectedImage } from '../rich-text-images';
import { imagePreviews, withImageView, type ImagePreviews } from './RichTextImage';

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
 * in the toolbar, and Backspace or Delete removes it too.
 * Without the option the field is exactly what it was before the option existed.
 *
 * A field whose `documents` option is on (LB-32) also links to a PDF of the library: „Tengja við
 * skjal“ in the link controls opens the picker for documents, and a selected file link names its
 * file („Tengill á skjalið …“). The publish refuses a file link in a field without the option.
 */
export function RichTextField({ id, label, required, value, onChange, images = false, documents = false }: FieldProps) {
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
  return <RichTextEditor id={id} label={label} required={required} initial={initial.data} onChange={onChange} images={images} documents={documents} />;
}

type EditorProps = { id: string; label: string; required: boolean; initial: unknown; onChange: (value: unknown) => void; images: boolean; documents: boolean };

function RichTextEditor({ id, label, required, initial, onChange, images, documents }: EditorProps) {
  const [invalid, setInvalid] = useState(false);
  // What the last paste left out, said in one line until the next paste (A10).
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const dropped = useRef<Dropped>({ images: false, tables: false });
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  const labelId = `${id}-label`;
  // One field's image previews, shared by its text and its toolbar (only with the images option).
  // They are read from the previews route of the form's tenant, with the form's other images.
  const tenant = useOptionalEditorTenant();
  const [previews] = useState<ImagePreviews | null>(() => {
    if (!images) return null;
    if (!tenant) throw new Error('RichTextField: images need an EditorTenantProvider');
    const { slug } = tenant;
    return imagePreviews((ref) => loadAssetPreview(slug, ref));
  });
  const editor = useEditor({
    extensions: previews ? withImageView(richTextExtensions(), previews) : richTextExtensions(),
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
        {editor ? <Toolbar editor={editor} id={id} label={label} previews={previews} documents={documents} /> : null}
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

type ToolbarProps = { editor: Editor; id: string; label: string; previews: ImagePreviews | null; documents: boolean };

/** Linked files' names, by id, as the editor's session can read them (RLS): one read per file per page. */
const fileNames = new Map<string, Promise<string | null>>();
function fileName(id: string): Promise<string | null> {
  let name = fileNames.get(id);
  if (!name) {
    name = Promise.resolve(createBrowserEditorClient().from('asset_list').select('filename').eq('id', id).maybeSingle())
      .then(({ data }) => (data as { filename?: string } | null)?.filename ?? null)
      .catch(() => null);
    fileNames.set(id, name);
  }
  return name;
}

function Toolbar({ editor, id, label, previews, documents }: ToolbarProps) {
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
      file: ((e.getAttributes('link').asset as { _ref?: unknown } | undefined)?._ref as string | undefined) ?? null,
    }),
  });
  // The selected file link's file name (LB-32), read once per file.
  const [linkedName, setLinkedName] = useState<{ id: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!documents || active.file === null) return;
    const ref = active.file;
    let live = true;
    void fileName(ref).then((name) => live && setLinkedName({ id: ref, name }));
    return () => {
      live = false;
    };
  }, [documents, active.file]);
  const [pickingFile, setPickingFile] = useState(false);
  // The selected image, for a field with the images option.
  const image = useEditorState({ editor, selector: ({ editor: e }) => (previews ? selectedImage(e) : null), equalityFn: sameImage });
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const [linkInvalid, setLinkInvalid] = useState(false);
  // The library's picker, open to insert an image at the cursor or to replace the selected one.
  const [picking, setPicking] = useState<'insert' | SelectedImage | null>(null);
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
  const toggle = (name: keyof typeof active, text: string, run: () => boolean, glyph: ReactNode) => (
    <Button aria-label={text} title={text} aria-pressed={active[name] === true} onMouseDown={(e) => e.preventDefault()} onClick={() => run()}>
      {glyph}
    </Button>
  );
  const linkFile = (file: PickedFile) => {
    if (file.filename) fileNames.set(file.id, Promise.resolve(file.filename));
    const ok = chain().extendMarkRange('link').setLink({ asset: { _ref: file.id, _kind: 'asset' } } as unknown as { href: string }).run();
    if (ok) setLinkOpen(false);
  };
  const openLink = () => {
    setHref(typeof active.href === 'string' ? active.href : '');
    setLinkInvalid(false);
    setLinkOpen((open) => !open);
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
      replaceImage(editor, target.pos, file, chosen ?? altOnReplace(now.alt, previous === null ? undefined : previous.defaultAlt, file));
    });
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
      {previews ? (
        <div className="rt-group">
          <Button
            aria-label={t.editor.richText.image}
            title={t.editor.richText.image}
            aria-haspopup="dialog"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPicking('insert')}
          >
            <Icon name="image" />
          </Button>
        </div>
      ) : null}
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
          {documents ? (
            <Button size="sm" aria-haspopup="dialog" onClick={() => setPickingFile(true)}>
              <Icon name="file" />
              {t.editor.richText.linkFile}
            </Button>
          ) : null}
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
          {documents && active.file !== null ? (
            <span className="help w-full" data-testid={`${id}-file-link`}>
              {t.editor.richText.fileLinked.replace('{heiti}', linkedName?.id === active.file && linkedName.name ? `„${linkedName.name}“` : '')}
            </span>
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
      {previews && image ? (
        <span className="rt-image" data-testid={`${id}-image`}>
          <label>
            {t.editor.image.alt}
            <input type="text" id={`${id}-image-alt`} maxLength={MAX_ALT_LENGTH} value={image.alt} onChange={(e) => setImageAlt(editor, image.pos, e.target.value)} />
          </label>
          <label>
            {t.editor.image.caption}
            <input type="text" id={`${id}-image-caption`} maxLength={MAX_CAPTION_LENGTH} value={image.caption} onChange={(e) => setImageCaption(editor, image.pos, e.target.value)} />
          </label>
          <Button size="sm" aria-haspopup="dialog" onClick={() => replace(image)}>
            {t.editor.image.replace}
          </Button>
          <Button variant="danger" size="sm" onClick={() => removeImage(editor, image.pos)}>
            {t.editor.image.remove}
          </Button>
        </span>
      ) : null}
      {documents && pickingFile ? (
        <LibraryPicker
          mode="one"
          kind="document"
          fieldLabel={label}
          onPick={([file]) => {
            if (file) linkFile(file);
          }}
          onClose={() => {
            setPickingFile(false);
            if (!editor.isDestroyed && (document.activeElement === null || document.activeElement === document.body)) editor.commands.focus();
          }}
        />
      ) : null}
      {previews && picking ? (
        <LibraryPicker
          mode="one"
          fieldLabel={label}
          currentAlt={picking === 'insert' ? '' : keptAlt}
          onPick={([file]) => {
            if (file) pick(file, picking);
          }}
          onClose={() => {
            setPicking(null);
            // Focus goes back to the control that opened the picker; when that was nowhere, to the text.
            if (!editor.isDestroyed && (document.activeElement === null || document.activeElement === document.body)) editor.commands.focus();
          }}
        />
      ) : null}
    </div>
  );
}

const sameImage = (a: SelectedImage | null, b: SelectedImage | null): boolean =>
  a === b || (a !== null && b !== null && a.pos === b.pos && a.ref === b.ref && a.alt === b.alt && a.caption === b.caption);
