'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { usePreview, type PreviewOptions } from '../publish/PreviewButton';
import type { Publication } from '../publish/use-publication';

/** How long „Birt á vef“'s three steps stay, all done, once this page saw the entry go live. */
const DONE_MS = 2000;

/** How long „Slóð afrituð“ shows in its menu item before the menu closes. */
const COPIED_MS = 900;

/** The way to the site, as the bar shows it: three steps, the last named by the state it is in. */
const STEPS = [t.publish.inProgress, t.publish.revalidated, t.publish.live] as const;

type Steps = { at: number; labels: readonly [string, string, string] };

/**
 * The steps for the state shown, or null when the pill shows it instead. Only the states on the way
 * to the site have them (PublishPanel's TRACKS): „Í birtingu…“ and „Bíður eftir vefnum“; the
 * live check's retry names itself as the third step, never „Birt á vef“; and „Birt á vef“ itself only
 * for a moment after this page saw it happen (`done`). Every other state is the pill's.
 */
export function stepsOf(label: string | null, done: boolean): Steps | null {
  if (label === t.publish.inProgress) return { at: 0, labels: STEPS };
  if (label === t.publish.revalidated) return { at: 1, labels: STEPS };
  if (label === t.publish.notConfirmedRetrying) return { at: 2, labels: [STEPS[0], STEPS[1], label] };
  if (label === t.publish.live && done) return { at: 3, labels: STEPS };
  return null;
}

/**
 * The publication's state in the bar: the status pill, or the steps while a request is on its way.
 * Its text is the state's label, as `displayState` gives it (data-testid "publish-state"); it is
 * announced politely, never as the page's status (the save line is that).
 */
export function PublicationState({ publication }: { publication: Publication }) {
  const { state, label, check } = publication;
  // "Birt á vef" seen to happen on this page: the steps stay, all done, for a moment.
  const [done, setDone] = useState(false);
  // Once the steps have shown it done, the pill's check is still: it is not drawn a second time.
  const [shownDone, setShownDone] = useState(false);
  useEffect(() => {
    if (check !== 'draw') {
      setShownDone(false);
      return;
    }
    setDone(true);
    const rest = setTimeout(() => {
      setDone(false);
      setShownDone(true);
    }, DONE_MS);
    return () => clearTimeout(rest);
  }, [check]);
  const steps = stepsOf(state?.label ?? null, done);
  const tone = state?.tone ?? 'none';
  // Below 1024 px a refusal reads just „Ekki hægt að birta“ in the bar (Einar, 2026-12-14): the
  // strip under it names the fields. The full label stays the element's text.
  const short = label.startsWith(t.publish.invalid) ? t.publish.invalid.replace(/:\s*$/, '') : undefined;
  return (
    <span className="bar-state" data-tone={tone} aria-live="polite">
      {steps ? (
        <>
          <ol className="steps" aria-hidden="true">
            {steps.labels.map((step, i) => (
              <li key={i} data-step={i < steps.at ? 'done' : i === steps.at ? 'now' : 'next'}>
                <span className="step-dot">
                  <svg viewBox="0 0 10 10">
                    <path d="M2 5.2l2 1.8 4-4" />
                  </svg>
                </span>
                {step}
              </li>
            ))}
          </ol>
          <span className="steps-short" aria-hidden="true">
            {/* The count while the request is on its way; the retry names itself without one. */}
            {steps.at < 2 ? <span className="num">{steps.at + 1}/3</span> : null}
            {steps.labels[Math.min(steps.at, 2)]}
          </span>
          <span className="sr-only" data-testid="publish-state" data-tone={tone}>
            {label}
          </span>
        </>
      ) : (
        <StatusBadge tone={state?.tone ?? 'neutral'} check={check === 'draw' && shownDone ? 'still' : check} data-testid="publish-state" data-tone={tone} data-short={short} title={label}>
          {label}
        </StatusBadge>
      )}
      {steps ? <span className="bar-progress" aria-hidden="true" style={{ width: `${(Math.min(steps.at, 3) / 3) * 100}%` }} /> : null}
    </span>
  );
}

type BarProps = {
  /** The way back: the list at this entry's row, or for a single page the tenant's home. */
  back: { href: string; label: string; name: string; home?: boolean };
  /** The entry's title, shown in the bar once the heading has scrolled out of view. */
  title: string;
  /** The element whose leaving the screen shows the title in the bar (the heading). */
  heading: RefObject<HTMLElement | null>;
  publication: Publication;
  /** The save line, the page's one status. */
  save: ReactNode;
  /** True while the form cannot publish or preview what is on the screen. */
  blocked: boolean;
  preview: PreviewOptions;
  /** The history panel's content (the state's detail and the revisions), given its `lock`. */
  history: (lock: (locked: boolean) => void) => ReactNode;
  /** The entry's address on the site, for „Afrita slóð“ while it is published; null when it has none. */
  siteUrl: string | null;
  /** The question „Taka af vef…“ asks, given its close. */
  unpublishQuestion: (close: () => void, lock: (locked: boolean) => void) => ReactNode;
  /** The question „Eyða færslu…“ asks, given its close; null for a single page. */
  trashQuestion: ((close: () => void, lock: (locked: boolean) => void) => ReactNode) | null;
  /** What the bar's actions have to say (a refusal, a notice), under it. */
  notes: ReactNode;
  /**
   * For a page of a workspace: the page's name, always in view, since the bar's actions are that
   * page's alone, after the workspace's once its heading is out of view; the publish button's words
   * („Birta forsíðu“); and what is said of the other pages.
   */
  scope?: { workspace: string; name: string; publish: string; others: ReactNode };
  /** The way around the form's sections, under the publishing controls where they have a column. */
  sections?: ReactNode;
};

type Open = 'history' | 'unpublish' | 'trash' | null;

/**
 * The entry's publishing controls, one set of them, placed by the stylesheet (entry.css): beside the
 * form in a column of their own for an entry of a list, where the window is wide enough; else a bar
 * over the form. In both they stay in view. The way back, the title once the heading is out of view,
 * the publication's state and the save line; then Forskoða, Birta, the history and Meira. Below 1024 px the
 * bar is at the top (the way back, the name, the state, the save line, the history and Meira), and Forskoða
 * and Birta are pinned at the bottom.
 */
export function EditorBar({ back, title, heading, publication, save, blocked, preview, history, siteUrl, unpublishQuestion, trashQuestion, notes, scope, sections }: BarProps) {
  const { published, inFlight, publishNow } = publication;
  const [open, setOpen] = useState<Open>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const menuWrap = useRef<HTMLSpanElement>(null);
  const preview_ = usePreview(preview);

  // The title joins the bar once the heading has left the screen.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const element = heading.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(entry ? !entry.isIntersecting : false), { rootMargin: '-60px 0px 0px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [heading]);

  // Meira, and „Afrita slóð“ saying what it did before the menu closes.
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const done = setTimeout(() => {
      setMenuOpen(false);
      setCopied(false);
    }, COPIED_MS);
    return () => clearTimeout(done);
  }, [copied]);
  const copyLink = async (event: Event) => {
    event.preventDefault();
    try {
      if (!siteUrl || !navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(siteUrl);
      setCopied(true);
    } catch {
      // Nothing was copied, and nothing claims it was.
      setMenuOpen(false);
    }
  };
  const canCopy = published && siteUrl !== null;
  const hasMenu = canCopy || published || trashQuestion !== null;
  // A menu item that opens a dialog: the menu gives focus back to its trigger as it closes, and the
  // dialog then takes it; closing the dialog gives it back to the trigger.
  const menuTrigger = { get current() { return menuWrap.current?.querySelector('button') ?? null; } };
  const ask = (which: Open) => () => setOpen(which);

  const previewName = preview_.busy ? t.preview.openingLabel : t.preview.openLabel;
  /** A dialog's title, naming the page it is about where several are side by side. */
  const about = (title: string) => (scope ? `${title}: ${scope.name}` : title);

  return (
    <header className={scope ? 'bar bar-scoped' : 'bar'} data-scrolled={scrolled || scope ? '' : undefined}>
      <div className="bar-row">
        <Link href={back.href} className="bar-back" data-home={back.home ? '' : undefined} aria-label={back.name} title={back.name}>
          <Icon name="chevronLeft" />
          <span className="bar-back-label">{back.label}</span>
          <LinkPending />
        </Link>
        <span className="bar-name" aria-hidden={scrolled || scope ? undefined : true}>
          {scope && scrolled ? <span className="bar-of">{scope.workspace}</span> : null}
          <span className="bar-title">{scope ? scope.name : scrolled || back.home ? title : back.label}</span>
        </span>
        <div className="bar-side">
          <div className="bar-pub">
            <span className="bar-status">
              <PublicationState publication={publication} />
              {save}
            </span>
            {publication.published && publication.changed ? <p className="bar-say">{t.home.waitingNote}</p> : null}
            <button
              ref={historyButton}
              type="button"
              className="icbtn bar-icon"
              aria-label={t.entries.bar.history}
              title={t.entries.bar.history}
              aria-haspopup="dialog"
              aria-expanded={open === 'history'}
              onClick={() => setOpen('history')}
            >
              <Icon name="clock" size={20} />
              <span className="bar-word">{t.editor.history.title}</span>
            </button>
            {hasMenu ? (
              <span ref={menuWrap} className="bar-menu">
                <Menu label={t.entries.bar.more} open={menuOpen} onOpenChange={(next) => (copied ? undefined : setMenuOpen(next))} triggerClassName="icbtn bar-icon" trigger={
                  <>
                    <Icon name="more" size={20} />
                    <span className="bar-word">{t.entries.bar.more}</span>
                  </>
                }>
                  {canCopy ? (
                    <MenuItem icon={copied ? 'check' : 'copy'} onSelect={(e) => void copyLink(e)}>
                      <span aria-live="polite">{copied ? t.entries.linkCopied : t.entries.copyLink}</span>
                    </MenuItem>
                  ) : null}
                  {canCopy && (published || trashQuestion) ? <MenuSeparator /> : null}
                  {published ? (
                    <MenuItem icon="eyeOff" danger disabled={blocked || inFlight} onSelect={ask('unpublish')}>
                      {t.publish.unpublishMenu}
                    </MenuItem>
                  ) : null}
                  {trashQuestion ? (
                    <MenuItem icon="trash" danger disabled={blocked} onSelect={ask('trash')}>
                      {t.trash.entry.menu}
                    </MenuItem>
                  ) : null}
                </Menu>
              </span>
            ) : null}
            <span className="bar-acts">
              <Button variant="secondary" disabled={blocked || preview_.busy} aria-label={previewName} onClick={() => void preview_.open()}>
                {preview_.busy ? t.preview.opening : t.preview.open}
                <Icon name="arrowUpRight" />
              </Button>
              <Button variant="primary" disabled={blocked || inFlight} onClick={() => void publishNow()}>
                {inFlight ? t.publish.publishing : (scope?.publish ?? t.publish.publish)}
              </Button>
            </span>
          </div>
          {preview_.notice || notes ? (
            <div className="bar-notes">
              {preview_.notice ? (
                <Notice tone="error" role="alert">
                  {preview_.notice}
                </Notice>
              ) : null}
              {notes}
            </div>
          ) : null}
          {sections}
        </div>
      </div>
      {scope?.others}
      {open === 'history' ? (
        <Dialog title={t.editor.history.title} sub={scope?.name} shape="panel" onClosed={() => setOpen(null)} returnFocus={historyButton} testId="history-panel">
          {(_close, lock) => history(lock)}
        </Dialog>
      ) : null}
      {open === 'unpublish' ? (
        <Dialog title={about(t.publish.unpublish)} icon={{ name: 'eyeOff' }} onClosed={() => setOpen(null)} returnFocus={menuTrigger} testId="unpublish-dialog">
          {unpublishQuestion}
        </Dialog>
      ) : null}
      {open === 'trash' && trashQuestion ? (
        <Dialog title={t.trash.entry.title} icon={{ name: 'trash', danger: true }} onClosed={() => setOpen(null)} returnFocus={menuTrigger} testId="trash-dialog">
          {trashQuestion}
        </Dialog>
      ) : null}
    </header>
  );
}
