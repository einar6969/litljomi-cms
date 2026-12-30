'use client';

import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { Button, buttonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import { previewRefusal } from './status';

export type PreviewTokenAnswer = { status: number; body: unknown };

/** POST /api/preview-token from the editor's own origin, with the session cookies (spec §7.5). */
async function requestPreviewToken(entryId: string, path?: string): Promise<PreviewTokenAnswer> {
  const res = await fetch('/api/preview-token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entryId, path }),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

type Props = {
  /** Null: a new entry that isn't made yet, which has nothing to preview. */
  entryId: string | null;
  /** True while the form cannot preview what is on the screen (a save conflict, a lost session). */
  disabled?: boolean;
  /** True while an edit is not saved yet: the preview shows the saved draft, so it waits. */
  unsaved: () => boolean;
  /** The type's field labels by key, to name the fields of a draft that cannot be previewed (as the publish panel does). */
  fieldLabels?: Readonly<Record<string, string>>;
  /** The draft version the editor sees: a message about the draft is cleared when it changes. */
  version?: number;
  /** The other pages of the site the entry's module shows it on, after the one „Forskoða“ opens (`previewPages`), for `PreviewPages`. */
  pages?: readonly string[];
  /** Asks for a token; `path` is one of `pages`, or absent for the first page. */
  request?: (entryId: string, path?: string) => Promise<PreviewTokenAnswer>;
  /** Opens the new tab; called synchronously in the click. Null when the browser blocked it. */
  openTab?: () => PreviewTab | null;
  /** Used only when the browser blocked the new tab: the old same-tab behaviour. */
  navigateHere?: (url: string) => void;
};

export type PreviewTab = { navigate: (url: string) => void; close: () => void };

/**
 * A blank tab opened inside the click (so no popup blocker objects), cut loose from this page the
 * moment it exists: `opener = null` means the site that loads into it cannot script the editor.
 * (`noopener` in the features string would return no handle to navigate it later.)
 */
function openBlankTab(): PreviewTab | null {
  const w = window.open('about:blank', '_blank');
  if (!w) return null;
  try {
    w.opener = null;
  } catch {
    // Read-only in no browser we support; if it ever is, close rather than keep a reference.
    w.close();
    return null;
  }
  return { navigate: (url) => w.location.replace(url), close: () => w.close() };
}

const failureNotice = (a: PreviewTokenAnswer, labels: Readonly<Record<string, string>>): string => {
  if (a.status === 401) return t.editor.signedOut;
  if (a.status === 422 && (a.body as { error?: unknown } | null)?.error === 'draft_invalid') {
    const fields = (a.body as { fields?: unknown }).fields;
    return previewRefusal(Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string') : [], labels);
  }
  const code = (a.body as { error?: unknown } | null)?.error;
  if (a.status === 409 && (code === 'preview_unavailable' || code === 'site_required')) return t.preview.unavailable;
  return t.preview.failed;
};

/** What opening a preview needs: Props without the button's own `disabled`. */
export type PreviewOptions = Omit<Props, 'disabled'>;

const NO_PAGES: readonly string[] = [];

/**
 * Opening a preview (spec §7.5, plan M3-12): asks the privileged token route for a preview token
 * of the saved draft and opens the site's preview route with it in a new tab. The site verifies the
 * token, turns on draft mode and shows the entry's page with the draft, a missing text or picture marked
 * where it belongs. The editor's own page never sees a preview secret; the route answers only the token and
 * the site's URL. A draft with something wrong that no mark can stand for (a missing date, a value that
 * won't do) gets no token (422 `draft_invalid` with the fields at fault): the new tab is closed and `notice`
 * names the fields, as a refused publish does. Shared by
 * the entry's "Forskoða" button and the list's row action (RowActions).
 */
export function usePreview({ entryId, unsaved, fieldLabels = {}, version, pages = NO_PAGES, request = requestPreviewToken, openTab = openBlankTab, navigateHere = (url) => window.location.assign(url) }: PreviewOptions) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // What the notice says is about the draft as it was: a changed draft clears it.
  useEffect(() => setNotice(null), [version]);

  const open = async (path?: string) => {
    setNotice(null);
    if (entryId === null) return;
    if (unsaved()) {
      setNotice(t.preview.unsaved);
      return;
    }
    // Opened here, before any await, so it counts as the user's own click. The editor tab stays put.
    const tab = openTab();
    setBusy(true);
    let answer: PreviewTokenAnswer;
    try {
      answer = await (path === undefined ? request(entryId) : request(entryId, path));
    } catch {
      answer = { status: 0, body: null };
    }
    const url = (answer.body as { url?: unknown } | null)?.url;
    if (answer.status === 200 && typeof url === 'string' && /^https?:\/\//.test(url)) {
      if (tab) tab.navigate(url);
      else navigateHere(url);
      if (tab) setBusy(false);
      return;
    }
    tab?.close();
    setBusy(false);
    setNotice(failureNotice(answer, fieldLabels));
  };

  return { busy, notice, open, pages };
}

/**
 * The other pages the entry is shown on, in a menu beside „Forskoða“, which opens the first with one click
 * (decision 117.8). Nothing where there is no other page. A page is named by its address on the site; the
 * home page by its name. Not for a modal dialog's inside, which a menu would open behind.
 */
export function PreviewPages({ preview, disabled, name, size = 'default' }: { preview: ReturnType<typeof usePreview>; disabled: boolean; /** What is previewed, where the page has several previews. */ name?: string; size?: 'default' | 'sm' }) {
  if (preview.pages.length === 0) return null;
  return (
    <Menu
      label={t.preview.otherPages}
      disabled={disabled || preview.busy}
      triggerClassName={`${buttonClasses('secondary', size)} btn-pages`}
      trigger={
        <>
          <span className="sr-only">{name === undefined ? t.preview.otherPages : `${t.preview.otherPages}: ${name}`}</span>
          <Icon name="chevronDown" />
        </>
      }
    >
      {preview.pages.map((path) => (
        <MenuItem key={path} icon="arrowUpRight" onSelect={() => void preview.open(path)}>
          {path === '/' ? t.home.frontPage : path}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** "Forskoða" on the entry's page: `usePreview` as a button, its failure as a notice under it. */
export function PreviewButton({ disabled = false, ...options }: Props) {
  const { busy, notice, open } = usePreview(options);

  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" disabled={disabled || busy} aria-label={busy ? t.preview.openingLabel : t.preview.openLabel} onClick={() => void open()}>
        {busy ? t.preview.opening : t.preview.open}
        <Icon name="arrowUpRight" />
      </Button>
      {notice ? (
        <Notice tone="error" role="alert">
          {notice}
        </Notice>
      ) : null}
    </div>
  );
}
