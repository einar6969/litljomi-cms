'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import type { PickedFile } from '@/editor/media/picker-selection';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { EntryPicker } from '../lists/EntryPicker';
import { useReferenceOptionsIn } from '../lists/use-reference-options';
import { linkTarget, typedHref } from '../rich-text-links';
import { useOptionalEditorTenant } from '../tenant-context';

const r = t.editor.richText;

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

type Props = {
  editor: Editor;
  /** The field's id: the control's own ids start with it. */
  id: string;
  /** The field's label, which the pickers are named by. */
  label: string;
  /** The field's text may link to PDFs of the library (LB-32). */
  documents: boolean;
  /** The content types a link may lead to an entry of: those with a page of their own. None, and no entry is offered. */
  links: readonly string[];
  /** Closes the control; the text takes the focus back. */
  onClose: () => void;
};

/**
 * „Tengill“, a rich text's link control (WR-01, WR-02): one panel with three targets, of which a link
 * has one (`setLink`'s rule): an address typed here, an entry chosen in the entries' picker, or, in a
 * field with `documents`, a PDF of the library. It is mounted as it opens, by its button or by ⌘K, and
 * reads the link at the caret then: the address input holds that link's address and takes the focus,
 * Enter sets the link, and Escape closes the control. A link to an entry or a file says which, by its
 * title or its file name. An entry is offered only of the types in `links`, and the entries are read as
 * the control opens (the reference fields' route), never with the form.
 */
export function RichTextLink({ editor, id, label, documents, links, onClose }: Props) {
  const active = useEditorState({ editor, selector: ({ editor: e }) => linkTarget(e) });
  const tenant = useOptionalEditorTenant();
  const offersEntries = tenant !== null && links.length > 0;
  const entries = useReferenceOptionsIn(tenant?.slug ?? null, links);
  const [href, setHref] = useState(active.href);
  const [invalid, setInvalid] = useState(false);
  const [picking, setPicking] = useState<'entry' | 'file' | null>(null);
  // A picker set the link: the control closes once the picker has.
  const linked = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const entryButton = useRef<HTMLButtonElement>(null);

  // As it opens, the address takes the focus, selected, so that typing or pasting replaces it.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // The caret came to another link while the control is open: its address is the one shown.
  useEffect(() => {
    setHref(active.href);
    setInvalid(false);
  }, [active.href]);

  // The selected file link's file name (LB-32), read once per file.
  const [linkedFile, setLinkedFile] = useState<{ id: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!documents || active.file === null) return;
    const ref = active.file;
    let live = true;
    void fileName(ref).then((name) => live && setLinkedFile({ id: ref, name }));
    return () => {
      live = false;
    };
  }, [documents, active.file]);

  // Every way of setting a link goes through `setLink`, on the whole link when the caret is in one.
  const onLink = () => editor.chain().focus().extendMarkRange('link');
  const applyAddress = () => {
    // setLink refuses an unsafe or empty href (the same rule as the schema).
    const target = typedHref(href);
    const ok = target !== null && onLink().setLink({ href: target }).run();
    setInvalid(!ok);
    if (ok) onClose();
  };
  const linkEntry = (entry: string) => {
    linked.current = onLink().setLink({ entry: { _ref: entry, _kind: 'entry' } } as unknown as { href: string }).run();
  };
  const linkFile = (file: PickedFile) => {
    if (file.filename) fileNames.set(file.id, Promise.resolve(file.filename));
    linked.current = onLink().setLink({ asset: { _ref: file.id, _kind: 'asset' } } as unknown as { href: string }).run();
  };
  const pickerClosed = () => {
    setPicking(null);
    if (linked.current) onClose();
    // Nothing chosen: the focus is back on the button that opened the picker, or, when that is nowhere, on the address.
    else if (document.activeElement === null || document.activeElement === document.body) input.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    // A picker is this control's child to React, though it stands beside it in the page: its Escape is its own.
    if (event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const entry = active.entry === null ? undefined : entries.loaded?.byId.get(active.entry);
  return (
    <span className="rt-link" data-testid={`${id}-link`} onKeyDown={onKeyDown}>
      <label>
        {r.linkUrl}
        <input
          ref={input}
          type="text"
          inputMode="url"
          id={`${id}-link-url`}
          value={href}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-link-help ${id}-link-error` : `${id}-link-help`}
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            applyAddress();
          }}
        />
      </label>
      <Button size="sm" onClick={applyAddress}>
        {r.setLink}
      </Button>
      {offersEntries ? (
        <Button ref={entryButton} size="sm" aria-haspopup="dialog" disabled={entries.loaded === null} onClick={() => setPicking('entry')}>
          <Icon name="newspaper" />
          {r.linkEntry}
        </Button>
      ) : null}
      {documents ? (
        <Button size="sm" aria-haspopup="dialog" onClick={() => setPicking('file')}>
          <Icon name="file" />
          {r.linkFile}
        </Button>
      ) : null}
      {active.linked ? (
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            onLink().unsetLink().run();
            onClose();
          }}
        >
          {r.removeLink}
        </Button>
      ) : null}
      {active.entry !== null ? (
        <span className="help w-full" data-testid={`${id}-entry-link`}>
          {entry?.title ? r.entryLinked.replace('{heiti}', () => `„${entry.title}“`) : r.entryLinkedOther}
        </span>
      ) : null}
      {entry?.status === 'draft' ? <span className="help w-full">{t.editor.reference.unpublished}</span> : null}
      {documents && active.file !== null ? (
        <span className="help w-full" data-testid={`${id}-file-link`}>
          {r.fileLinked.replace('{heiti}', () => (linkedFile?.id === active.file && linkedFile.name ? `„${linkedFile.name}“` : ''))}
        </span>
      ) : null}
      <span id={`${id}-link-help`} className="help w-full">
        {t.editor.linkHelp}
      </span>
      {invalid ? (
        <span id={`${id}-link-error`} role="alert" className="err w-full">
          {t.editor.invalidUrl}
        </span>
      ) : null}
      {offersEntries && entries.failure !== null ? (
        <>
          <span role="alert" className="err w-full" data-testid={`${id}-link-entries-error`}>
            {entries.failure === 'auth' ? t.editor.signedOut : t.editor.reference.loadError}
          </span>
          <Button size="sm" onClick={entries.retry}>
            {t.editor.retry}
          </Button>
        </>
      ) : null}
      {picking === 'entry' && entries.loaded ? (
        <EntryPicker
          title={r.linkEntry}
          sub={label}
          words={t.editor.cards.words}
          options={entries.loaded.options}
          facets={entries.loaded.facets}
          truncated={entries.loaded.truncated}
          taken={active.entry === null ? [] : [active.entry]}
          room={1}
          returnFocus={entryButton}
          onPick={([chosen]) => {
            if (chosen) linkEntry(chosen);
          }}
          onClosed={pickerClosed}
        />
      ) : null}
      {documents && picking === 'file' ? (
        <LibraryPicker
          mode="one"
          kind="document"
          fieldLabel={label}
          onPick={([file]) => {
            if (file) linkFile(file);
          }}
          onClose={pickerClosed}
        />
      ) : null}
    </span>
  );
}
