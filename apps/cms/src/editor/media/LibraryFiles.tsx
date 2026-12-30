'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ensureThumbnailAction } from '@/app/(editor)/t/[tenant]/asset-actions';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { fileMeta, formatBytes, kindLabel } from './library-format';
import type { LibraryView } from './library-filter';
import type { Badge } from './publication-state';

/** One file as the library lists it: read from `api.asset_list`, its thumbnail signed by the page. */
export type LibraryFile = {
  id: string;
  /** The library's URL with this file's details open. */
  href: string;
  filename: string;
  mime: string;
  kind: 'image' | 'document';
  /** The file's default alt text, or null. */
  alt: string | null;
  width: number | null;
  height: number | null;
  bytes: number;
  createdAt: string;
  /**
   * The upload date in Icelandic ("4. okt. 2026"), formatted on the server: a browser without
   * Icelandic locale data would write it in another language.
   */
  uploaded: string;
  /** A signed URL of the thumbnail, valid 600 seconds, or null when the file has none yet. */
  thumbUrl: string | null;
  /** How many entries use it; null where the view does not show it. */
  usage: number | null;
};

/** Files ticked for „Eyða" (LibrarySelect): each card and row has a checkbox. */
export type LibrarySelection = { selected: ReadonlySet<string>; toggle: (id: string) => void };

type Props = {
  view: LibraryView;
  files: LibraryFile[];
  activeId: string | null;
  selection?: LibrarySelection;
  /** Stage 6's badges by file id (use-library-badges.ts): a change on its way, or not seen on the site in time. */
  badges?: ReadonlyMap<string, Badge>;
  /** One of several lists on the page, in which a file may be more than once (LibraryByEntry): what tells its ids apart. */
  group?: string;
  /** Among several lists: this one takes the focus back from a file that was open when the page loaded. */
  reopened?: boolean;
};

/**
 * A card's badge (stage 6, variant 2), top right on its thumbnail: „Á leið“ with a spinner while a
 * change of the file's is on its way to the site, the warning's icon when it has not been seen there
 * in time, whose words („Hefur ekki enn sést á vefnum.“) are its tooltip and are read with the card.
 * Nothing otherwise: no lasting status. `id` is for the card's `aria-describedby`.
 */
export function FileBadge({ badge, id, inline = false }: { badge: Badge; id: string; inline?: boolean }) {
  if (badge === null) return null;
  const className = `lib-badge lib-badge-${badge}${inline ? ' lib-badge-inline' : ''}`;
  return badge === 'pending' ? (
    <span className={className} id={id} data-testid="file-badge" data-badge="pending">
      <span className="spin" aria-hidden="true" />
      {t.library.publication.badgePending}
    </span>
  ) : (
    <span className={className} id={id} data-testid="file-badge" data-badge="problem" data-tip={t.library.publication.badgeProblem}>
      <Icon name="warning" />
      <span className="sr-only">{t.library.publication.badgeProblem}</span>
    </span>
  );
}

/** A file's checkbox, named by the file; its target is 44 px, the box inside it 20. */
function Pick({ file, selection, tabIndex, onFocus }: { file: LibraryFile; selection: LibrarySelection; tabIndex?: number; onFocus?: () => void }) {
  return (
    <label className="lib-pick">
      <input
        type="checkbox"
        checked={selection.selected.has(file.id)}
        onChange={() => selection.toggle(file.id)}
        aria-label={t.trash.library.pick.replace('{name}', file.filename)}
        tabIndex={tabIndex}
        onFocus={onFocus}
        data-pick={file.id}
      />
    </label>
  );
}

/**
 * The library's files (docs-1.0:docs/plans/media-library.md section 6.1, 6.4; Phase C M1): a grid of
 * cards or a table, from the same rows. The grid is one stop for Tab, which then reaches the
 * current card's checkbox and the card: the arrow keys, Home and End move between the cards, Space
 * ticks the checkbox, Enter on a card opens its details. Each card is a link named by the file's
 * name and alt text, its thumbnail decorative; that an image has no alt text is read with its card,
 * not shown on it, and a change on its way to the site has a badge (stage 6). With
 * a pointer a checkbox shows on hover and focus, and on every card once one is ticked; on a touch
 * screen it always shows (app/styles). When a file's details close, focus goes back to its card.
 */
export function LibraryFiles({ view, files, activeId, selection, badges, group, reopened = false }: Props) {
  const idOf = (file: LibraryFile, part: string) => `file-${group ? `${group}-` : ''}${file.id}-${part}`;
  const list = useRef<HTMLElement>(null);
  const opened = useRef(activeId);
  // Among several lists, the one whose card was opened is the one that takes the focus back; for a file
  // that was open when the page loaded, the first list that has it.
  const visited = useRef(group === undefined || reopened);
  const activeIndex = Math.max(0, files.findIndex((f) => f.id === activeId));
  const [current, setCurrent] = useState(activeIndex);

  useEffect(() => setCurrent(activeIndex), [activeId]);

  const visit = (i: number) => {
    visited.current = true;
    setCurrent(i);
  };

  useEffect(() => {
    const closed = opened.current;
    opened.current = activeId;
    if (closed === null || activeId !== null || !visited.current) return;
    list.current?.querySelector<HTMLAnchorElement>(`a[data-file-id="${closed}"]`)?.focus();
  }, [activeId]);

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const cards = [...(list.current?.querySelectorAll<HTMLAnchorElement>('a[data-file-id]') ?? [])];
    const from = [...(list.current?.children ?? [])].indexOf((event.target as HTMLElement).closest('li') as HTMLElement);
    if (from === -1 || from >= cards.length) return;
    // The cards in the first row share its top: that many make a row.
    const columns = Math.max(1, cards.filter((c) => c.offsetTop === cards[0]!.offsetTop).length);
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowUp: from - columns, ArrowDown: from + columns, Home: 0, End: cards.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const target = Math.min(cards.length - 1, Math.max(0, to)) === to ? to : from;
    setCurrent(target);
    cards[target]?.focus();
  };

  const ticking = selection !== undefined && selection.selected.size > 0;

  if (view === 'list') {
    return (
      <div className="card tbl-w">
        {/* Below 768 px the table is restyled as stacked rows (app/styles), as the entry list is. */}
        <table role="table" className="tbl lib-table" ref={(el) => void (list.current = el)}>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{t.library.col.file}</th>
              <th role="columnheader">{t.library.col.type}</th>
              <th role="columnheader">{t.library.col.size}</th>
              <th role="columnheader">{t.library.col.dimensions}</th>
              <th role="columnheader">{t.library.col.uploaded}</th>
              <th role="columnheader">{t.library.col.usage}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {files.map((file) => (
              <tr key={file.id} role="row" aria-current={file.id === activeId ? 'true' : undefined}>
                <td role="cell">
                  <span className="lib-row">
                    {selection ? <Pick file={file} selection={selection} /> : null}
                    <FileThumb file={file} />
                    <Link href={file.href} scroll={false} className="t" data-file-id={file.id} aria-describedby={badges?.get(file.id) ? `file-${file.id}-badge` : undefined}>
                      {file.filename}
                    </Link>
                    <FileBadge badge={badges?.get(file.id) ?? null} id={`file-${file.id}-badge`} inline />
                  </span>
                </td>
                <td role="cell">{kindLabel(file.mime)}</td>
                <td role="cell" className="mono">
                  {formatBytes(file.bytes)}
                </td>
                <td role="cell" className="mono">
                  {file.width !== null && file.height !== null ? `${file.width}×${file.height}` : ''}
                </td>
                <td role="cell">
                  <time dateTime={file.createdAt}>{file.uploaded}</time>
                </td>
                <td role="cell" className="mono">
                  {file.usage ?? ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className={ticking ? 'lib-grid ticking' : 'lib-grid'} data-testid="library-grid" ref={(el) => void (list.current = el)} onKeyDown={move}>
      {files.map((file, i) => {
        const noAlt = file.kind === 'image' && file.alt === null;
        const badge = badges?.get(file.id) ?? null;
        const described = [idOf(file, 'meta'), noAlt ? idOf(file, 'alt') : null, badge ? idOf(file, 'badge') : null].filter(Boolean).join(' ');
        return (
          <li key={file.id} className={selection?.selected.has(file.id) ? 'picked' : undefined}>
            {selection ? <Pick file={file} selection={selection} tabIndex={i === current ? 0 : -1} onFocus={() => setCurrent(i)} /> : null}
            <Link
              href={file.href}
              scroll={false}
              className="lib-card"
              data-file-id={file.id}
              tabIndex={i === current ? 0 : -1}
              aria-current={file.id === activeId ? 'true' : undefined}
              aria-label={file.alt ? `${file.filename}, ${file.alt}` : file.filename}
              aria-describedby={described}
              onFocus={() => visit(i)}
              onBlur={(e) => {
                // Gone to another list's card: that one was opened, if any was.
                if (group !== undefined && e.relatedTarget instanceof HTMLElement && e.relatedTarget.hasAttribute('data-file-id')) visited.current = false;
              }}
            >
              <FileThumb file={file}>
                <FileBadge badge={badge} id={idOf(file, 'badge')} />
              </FileThumb>
              <span className="lib-name">{file.filename}</span>
              {/* That an image has no alt text is read with its card, not shown on it (Einar, 2026-12-28): the
                  „Vantar alt-texta“ tab lists and counts them. */}
              {noAlt ? (
                <span className="sr-only" id={idOf(file, 'alt')}>
                  {t.editor.image.altMissing}
                </span>
              ) : null}
              <span className="lib-meta mono" id={idOf(file, 'meta')}>
                {fileMeta(file)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The thumbnails a page asks to be made run one after another (plan section 5): each request has
 * the server decode one original, and a page of older files must not make sixty at once.
 */
let thumbnails: Promise<unknown> = Promise.resolve();
const oneAtATime = <T,>(task: () => Promise<T>): Promise<T> => {
  const run = thumbnails.then(task, task);
  thumbnails = run.catch(() => undefined);
  return run;
};

/**
 * A file's thumbnail, or its type's icon. A file without one asks for it (`ensureThumbnailAction`,
 * which makes, stores and signs it), once; a thumbnail that fails to load (an expired signature) is
 * signed once more. After that, the icon stays. The library picker shows the same.
 */
export function FileThumb({ file, children }: { file: Pick<LibraryFile, 'id' | 'kind' | 'thumbUrl'>; children?: ReactNode }) {
  const [src, setSrc] = useState(file.thumbUrl);
  const asked = useRef(false);
  const mounted = useRef(false);

  const ask = () => {
    asked.current = true;
    void oneAtATime(() => ensureThumbnailAction(file.id))
      .then((result) => mounted.current && setSrc(result.ok ? result.url : null))
      .catch(() => mounted.current && setSrc(null));
  };

  useEffect(() => {
    mounted.current = true;
    if (file.thumbUrl === null && file.kind === 'image' && !asked.current) ask();
    return () => {
      mounted.current = false;
    };
  }, []);

  return (
    <span className="lib-thumb">
      {file.kind === 'document' ? (
        // A PDF has no thumbnail (LB-32): its symbol, and what it is.
        <span className="lib-doc">
          <Icon name="file" size={20} />
          <span>{t.library.pdf}</span>
        </span>
      ) : src !== null ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => {
            setSrc(null);
            if (!asked.current) ask();
          }}
        />
      ) : (
        <Icon name="images" size={20} />
      )}
      {children}
    </span>
  );
}
