'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Button, buttonClasses } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { useHelpHref } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { Menu, MenuItem, MenuLink, MenuSeparator } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { COLUMN, useMedia } from '@/ui/use-media';
import { useEntryActions } from '../entry-actions';
import type { Controls, Mark } from '../publish/controls';
import { PreviewOpen, PreviewPages, usePreview, type PreviewOptions } from '../publish/PreviewButton';
import { aheadLine } from '../publish/schedule';
import type { Publication } from '../publish/use-publication';
import type { Scheduling } from '../publish/use-schedule';
import { AddressLine, AddressQuestion } from './ChooseAddress';
import type { HistoryFrame } from './RevisionHistory';
import { SharePreviewQuestion } from './share/SharePreview';
import type { SharedPreview } from './share/use-shared-preview';
import { ShareCardDialog } from './ShareCardDialog';
import { SiteShare } from './SiteShare';
import { ScheduleLine } from './Unpublish';
import type { Addressing } from './use-address';

/** How long „Birt á vef“'s three steps stay, all done, once this page saw the entry go live. */
const DONE_MS = 2000;

/** How long „Slóð afrituð“ shows in its menu item before the menu closes. */
const COPIED_MS = 900;

/** How long a copy asked for in ⌘K is said under the bar. */
const COPY_SAID_MS = 4000;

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
export function PublicationState({ publication, pill, instead }: { publication: Publication; pill?: PillButton; instead?: Controls['pill'] }) {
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
  const stepsView = steps ? (
    <>
      <ol className="steps" aria-hidden="true" data-at={steps.at}>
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
    </>
  ) : null;
  const progress = steps ? <span className="bar-progress" aria-hidden="true" style={{ width: `${(Math.min(steps.at, 3) / 3) * 100}%` }} /> : null;
  if (pill) {
    // The publishing controls' pill (EditorBar): always there, a button that opens „Birting“, the way
    // to the two lines wherever the column is not. The steps stand beside it only in the column (the
    // stylesheet's). The state's whole label is said politely by one element that stays as the pill
    // and the steps change, so a screen reader hears each state once.
    return (
      <span className="bar-state" data-tone={tone}>
        <span className="sr-only" data-testid="publish-state" data-tone={tone} aria-live="polite">
          {label}
        </span>
        <button ref={pill.ref} type="button" className="bar-pill" aria-haspopup="dialog" aria-expanded={pill.expanded} aria-label={`${t.publish.heading}: ${pill.label}`} onClick={pill.onOpen}>
          <StatusBadge tone={pill.tone}>{pill.label}</StatusBadge>
        </button>
        {stepsView}
        {progress}
      </span>
    );
  }
  return (
    <span className="bar-state" data-tone={tone} aria-live="polite">
      {steps ? (
        <>
          {stepsView}
          <span className="sr-only" data-testid="publish-state" data-tone={tone}>
            {label}
          </span>
        </>
      ) : instead ? (
        // In place of the last request's state, where that is no longer true of the form (IntroFrame).
        <StatusBadge tone={instead.tone} data-testid="publish-state" data-tone={instead.tone}>
          {instead.label}
        </StatusBadge>
      ) : (
        <StatusBadge tone={state?.tone ?? 'neutral'} check={check === 'draw' && shownDone ? 'still' : check} data-testid="publish-state" data-tone={tone} data-short={short} title={label}>
          {label}
        </StatusBadge>
      )}
      {progress}
    </span>
  );
}

/** The bar's pill below 1280 px and on a single page: the publishing controls' short state, opening „Birting“. */
type PillButton = Controls['pill'] & { onOpen: () => void; expanded: boolean; ref: RefObject<HTMLButtonElement | null> };

const c = t.publish.controls;

/** A line's mark: a check, a turning ring while it is on its way, or the warning's sign, and its word. */
function LineMark({ mark, flag = false }: { mark: Mark; flag?: boolean }) {
  return (
    <span className={flag ? 'pub-mark pub-flag' : 'pub-mark'} data-tone={mark.tone}>
      {mark.tone === 'pending' ? <span className="spin" aria-hidden="true" /> : mark.tone === 'neutral' ? null : <Icon name={mark.tone === 'ok' ? 'check' : 'warning'} />}
      {mark.label}
    </span>
  );
}

/**
 * The two lines of the publishing controls (B.2): „Vefurinn“, what visitors see and its proof, and
 * „Uppkast“, what is saved here; under the site line „Reyna aftur“ where a send again can help, or,
 * once the site has confirmed, the entry's address to copy and share (`share`, ST-02), and the time set for it
 * to leave (`leaves`, decision 113.1). Until the first publication, where the module lets it be chosen, `address` is the one
 * the entry will have (decision 122.6); under the draft's, the time set for it to appear (`appears`). In the column
 * from 1280 px and in the „Birting“ panel.
 */
export function PublishLines({ controls, saveWord, retry, share = null, address = null, leaves = null, appears = null, lastSaved = null }: { controls: Controls; saveWord: ReactNode; retry: ReactNode; share?: ReactNode; address?: ReactNode; leaves?: ReactNode; appears?: ReactNode; /** Who saved the draft last, when it was not the reader. */ lastSaved?: string | null }) {
  const { site, draft } = controls;
  return (
    <div className="pub-lines">
      <div className="pub-line" data-testid="pub-site">
        <span className="pub-lab">
          <Icon name="globe" />
          {c.site}
        </span>
        {site.mark ? <LineMark mark={site.mark} /> : null}
        <span className="pub-val" data-muted={site.muted ? '' : undefined} suppressHydrationWarning>
          {site.value}
        </span>
        {site.detail ? (
          <p className="pub-x" data-tone={site.detail.tone}>
            {site.detail.text}
          </p>
        ) : null}
        {site.retry ? <div className="pub-act">{retry}</div> : null}
        {share ? <div className="pub-act">{share}</div> : null}
        {address}
        {leaves}
      </div>
      <div className="pub-line" data-testid="pub-draft">
        <span className="pub-lab">
          <Icon name="pencil" />
          {c.draft}
        </span>
        {saveWord}
        <span className="pub-val">
          {draft.dot ? <span className="pub-dot" aria-hidden="true" /> : null}
          {draft.value}
        </span>
        {lastSaved ? (
          <p className="pub-last" data-testid="last-saved" suppressHydrationWarning>
            {lastSaved}
          </p>
        ) : null}
        {/* A failed publish, a refusal: beside the value, so the save word stays in view. */}
        {draft.mark ? <LineMark mark={draft.mark} flag /> : null}
        {draft.detail ? (
          <p className="pub-x" data-tone={draft.detail.tone}>
            {draft.detail.text}
          </p>
        ) : null}
        {appears}
      </div>
    </div>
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
  /** The history panel (RevisionHistory), given what frames it here. */
  history: (frame: HistoryFrame) => ReactNode;
  /** „Afrita færslu“ (WR-10), and how the last one goes; null for a single page and an entry not made yet. */
  copy?: { run: () => void; state: 'busy' | 'failed' | null } | null;
  /** The entry's address on the site, for „Afrita slóð“ while it is published; null when it has none. */
  siteUrl: string | null;
  /** The address is known to be the one the site serves now (not a slug from before a first publish). */
  addressSure?: boolean;
  /** The address the entry will have, until it is first published, where an editor may choose it (decision 122.6); null elsewhere. */
  addressing?: Addressing | null;
  /** The title as it stands in the form, which says why an entry has no address yet. */
  titleField?: unknown;
  /** „Svona birtist færslan“ (ST-01), where the switch is on and the site shows the type: what is on the screen is saved first. */
  shareCard?: { save: () => Promise<boolean>; ownPage: boolean } | null;
  /** The time set for the entry to leave the site, and what sets and cancels it. */
  scheduling: Scheduling;
  /** The time set for the draft to be published, and the question „Birta síðar…“ asks, given its close. */
  appearing: Scheduling;
  publishLaterQuestion: (close: () => void, lock: (locked: boolean) => void) => ReactNode;
  /** „Deila forskoðun…“ (§7.5): the link and its answers; null where nothing can be shared. `ref`: opens its dialog from elsewhere on the page. */
  sharing?: { preview: SharedPreview; open: RefObject<((from: HTMLElement) => void) | null> } | null;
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
  /** Who else has the entry open (`present`): the sentence for the way back's row, and the face for the bar. */
  here?: { line: ReactNode; face: ReactNode };
  /** „Birkir breytti síðast …“, for the draft's line. */
  lastSaved?: string | null;
  /** The card of the entry's notes, in the column. */
  memos?: ReactNode;
  /** „Nýr minnispunktur“ in Meira: `offered` where no card with that button is in view. Its form takes the focus as Meira closes (`returnFocus`), by when it may no longer be offered. */
  note?: { offered: boolean; write: () => void; made: boolean; returnFocus: () => HTMLElement | null };
  /** The two lines, the one action and the pill (`publishControls`). */
  controls: Controls;
  /** The save line's word, seen a second time in the draft line (SaveWord); the page's status stays `save`. */
  saveWord: ReactNode;
  /** Where „Opna á vef“ goes: the entry's address on the site, else the site; null without a site. */
  siteLink: string | null;
  /** An entry of a list: from 1280 px the controls have a column of their own, with the two lines in view (entry.css). */
  column?: boolean;
  /**
   * The readiness line (WR-05) for the „Birting“ panel, given what closes the panel before a link goes to
   * its field; and its sentence for the phone's foot, which opens the panel. Absent when there is none.
   */
  readiness?: { line: (leave: () => void) => ReactNode; words: string } | null;
  /** A new entry with nothing written in it (WR-12): there is nothing to publish yet. */
  untouched?: boolean;
};

type Open = 'history' | 'unpublish' | 'later' | 'address' | 'share' | 'card' | 'trash' | 'publication' | null;

/**
 * The entry's publishing controls, one set of them, placed by the stylesheet (entry.css): beside the
 * form in a column of their own for an entry of a list, where the window is wide enough; else a bar
 * over the form. In both they stay in view. The column has the two lines (`PublishLines`), the one
 * action, the history and Meira; the bar has the way back, the title once the heading is out of view,
 * the pill (which opens „Birting“ with the two lines) and the save line, the history, Meira and the
 * action. Below 1024 px the bar is at the top (the way back, the name, the pill, the save line, the
 * history and Meira), and pinned at the bottom are one line about the site, which opens „Birting“ as a
 * sheet, and the action under it (stage 6, B.2; `publishControls` says what each shows).
 */
export function EditorBar({ back, title, heading, publication, save, blocked, preview, history, copy = null, siteUrl, addressSure = true, addressing = null, titleField, shareCard = null, scheduling, appearing, publishLaterQuestion, sharing = null, unpublishQuestion, trashQuestion, notes, scope, sections, controls, saveWord, siteLink, column = false, readiness = null, untouched = false, here, lastSaved = null, memos = null, note: writing }: BarProps) {
  // „Taka af vef…“ and the action wait only until a request is committed (`publishing`): the database takes
  // a withdrawal or a publish while a delivery is retried (api.request_unpublish, api.request_publish),
  // and retries are a state, not a block (stage 6).
  const { published, publishNow, redeliverNow } = publication;
  const [open, setOpen] = useState<Open>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  // „Birting“ opens from the pill or from the phone's summary line; the focus goes back to the one used,
  // also after „Fyrri útgáfur“ in it opened the history.
  const pillButton = useRef<HTMLButtonElement>(null);
  const summaryButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const historyReturn = useRef<HTMLElement | null>(null);
  const openPublication = (from: RefObject<HTMLButtonElement | null>) => () => {
    returnTo.current = from.current;
    setOpen('publication');
  };
  const menuWrap = useRef<HTMLSpanElement>(null);
  const preview_ = usePreview(preview);
  // WR-17: a publish pressed in „Birting“ that asks first. The question takes the panel's place, so its
  // other choice can lead into the form, which the panel would keep inert; and since the button that
  // was pressed goes with the panel, the question gives the focus back to what opened the panel.
  const { question } = publication;
  useEffect(() => {
    if (question === null || open !== 'publication') return;
    if (returnTo.current) question.returnFocus.current = returnTo.current;
    setOpen(null);
  }, [question, open]);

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
  const copyAddress = async (): Promise<boolean> => {
    try {
      if (!siteUrl || !navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(siteUrl);
      return true;
    } catch {
      return false;
    }
  };
  const copyLink = async (event: Event) => {
    event.preventDefault();
    // When nothing was copied, nothing claims it was.
    if (await copyAddress()) setCopied(true);
    else setMenuOpen(false);
  };
  // Asked for in ⌘K, which has closed by then: what came of it is said under the bar for a moment.
  const [copySaid, setCopySaid] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (copySaid === null) return;
    const done = setTimeout(() => setCopySaid(null), COPY_SAID_MS);
    return () => clearTimeout(done);
  }, [copySaid]);
  // ST-02: once the site has confirmed the publication, an entry with a page of its own offers its
  // address at the site line, to copy and to share. Meira's own „Afrita slóð“ then steps aside where
  // that line is in view beside it (the column), so the same action is never offered twice in one
  // place; where the lines are behind the pill, and until the site confirms, Meira keeps it.
  const share = controls.site.share && siteUrl !== null && addressSure ? <SiteShare url={siteUrl} title={title} /> : null;
  const linesInView = useMedia(COLUMN) && column;
  const canCopy = published && siteUrl !== null && !(share !== null && linesInView);
  // The way from the publishing controls to their task on the help page (SV-02), last in Meira: null
  // where the tenant has no help page to lead to.
  const helpHref = useHelpHref('publishing');
  // A time to publish at: where there is something to publish, and none is set. One to leave at: of what is on the site, or is to be.
  const canPublishLater = appearing.offered && appearing.waiting === null && !appearing.fired && controls.action !== 'open' && !untouched;
  const canLeave = published || (!!appearing.waiting && scheduling.offered);
  const canShowCard = shareCard !== null && preview.entryId !== null && siteLink !== null;
  const acts = canShowCard || copy !== null || canCopy || sharing !== null || canPublishLater || canLeave || trashQuestion !== null;
  const noteItem = writing?.offered ? writing : null;
  const hasMenu = acts || helpHref !== null || noteItem !== null;
  // A menu item that opens a dialog: the menu gives focus back to its trigger as it closes, and the
  // dialog then takes it; closing the dialog gives it back to the trigger.
  const menuTrigger = { get current() { return menuWrap.current?.querySelector('button') ?? null; } };
  // „Breyta tíma“ opens the same question from its line, in the column or in „Birting“, whose place it takes.
  const timeReturn = useRef<HTMLElement | null>(null);
  const ask = (which: Open) => () => {
    timeReturn.current = null;
    setOpen(which);
  };
  const changeTime = (which: Open) => (from: HTMLElement) => {
    timeReturn.current = open === 'publication' ? returnTo.current : from;
    setOpen(which);
  };
  const openSharing = (from: HTMLElement | null) => {
    sharing?.preview.opened();
    timeReturn.current = from;
    setOpen('share');
  };
  useEffect(() => {
    if (!sharing) return;
    const { open: opener } = sharing;
    opener.current = openSharing;
    return () => {
      opener.current = null;
    };
  });
  const leavesAt = (under: boolean) => <ScheduleLine scheduling={scheduling} blocked={blocked || publication.publishing} onChange={changeTime('unpublish')} under={under} />;
  const leaves = leavesAt(false);
  // Locked while a publication is set or on its way, as the database holds it (api.choose_slug).
  const addressLocked = blocked || publication.publishing || !!appearing.waiting || appearing.fired;
  const address = addressing ? <AddressLine addressing={addressing} title={titleField} blocked={addressLocked} onChange={changeTime('address')} /> : null;
  // Published meanwhile: its question goes with it, and nothing of the bar's is open.
  const addressGone = addressing === null;
  useEffect(() => {
    if (addressGone) setOpen((now) => (now === 'address' ? null : now));
  }, [addressGone]);
  const appears = <ScheduleLine scheduling={appearing} blocked={blocked || publication.publishing} onChange={changeTime('later')} />;

  // ⌘K finds these here (editor/entry-actions.ts), each as available as its button and doing what it
  // does; „Birta“ only opens „Birting“, where it is pressed. None that opens a dialog while another of
  // the bar's is open: it would put that one away, its answer perhaps unsaid.
  const free = open === null || open === 'publication';
  const openBirting = () => {
    const seen = [pillButton, summaryButton, historyButton].find((button) => (button.current?.getClientRects().length ?? 0) > 0);
    openPublication(seen ?? pillButton)();
  };
  const openHistory = () => {
    historyReturn.current = null;
    setOpen('history');
  };
  const onSite = published && siteUrl !== null;
  useEntryActions(
    preview.entryId
      ? {
          publish: { available: free && !blocked && controls.action !== 'open', run: openBirting },
          preview: { available: free && !blocked && !preview_.busy, run: () => void preview_.open() },
          // Where the bar offers it; and while changes wait too, if the address is the one the site serves.
          openSite: { available: siteLink !== null && (controls.action === 'open' || (onSite && addressSure)), run: () => void window.open(siteLink!, '_blank', 'noopener,noreferrer') },
          copyLink: { available: onSite, run: () => void copyAddress().then((ok) => setCopySaid(ok ? 'copied' : 'failed')) },
          copyEntry: { available: free && copy !== null && !blocked && copy.state !== 'busy', run: () => copy?.run() },
          history: { available: free, run: openHistory },
          unpublish: { available: free && published && !blocked && !publication.publishing, run: ask('unpublish') },
          trash: { available: free && trashQuestion !== null && !blocked, run: ask('trash') },
        }
      : null,
  );

  // A new entry until its first save: no preview and no history, which are of an entry.
  const unmade = preview.entryId === null;
  const openSite = (className: string) =>
    siteLink ? (
      <a href={siteLink} target="_blank" rel="noopener noreferrer" className={`${buttonClasses('secondary')} ${className}`.trim()}>
        {c.open}
        <Icon name="arrowUpRight" />
      </a>
    ) : null;
  /** The one action: „Birta“, „Birtir…“ until its commit, a green „Reyna aftur“ after a publish that failed before its commit, or „Opna á vef“. */
  const action = (className = '', docked = false) => {
    const previewButton = <PreviewOpen preview={preview_} disabled={blocked || unmade} tight={docked && controls.site.retry} buttonRef={docked ? preview_.first : undefined} />;
    // Only in the bar: „Birting“ is a modal dialog, which a menu would open behind.
    const previewPages = docked ? <PreviewPages preview={preview_} disabled={blocked || unmade} /> : null;
    // Nothing to open without a site: the preview stays the way to see it.
    if (controls.action === 'open')
      return (
        openSite(className) ?? (
          <>
            {previewButton}
            {previewPages}
          </>
        )
      );
    const words = controls.action === 'retry' ? c.retry : controls.action === 'publishing' ? t.publish.publishing : (scope?.publish ?? t.publish.publish);
    return (
      <>
        {previewButton}
        {previewPages}
        <Button variant="primary" disabled={blocked || untouched || publication.publishing} onClick={(e) => void publishNow(e.currentTarget)}>
          {words}
        </Button>
      </>
    );
  };
  // „Reyna aftur“ at the site line: what is published, sent again. While a request is being sent or is
  // not yet committed it stays where it is but does nothing (aria-disabled, so the focus stays on it).
  const retryInert = blocked || publication.publishing || publication.publishedVersion === null;
  const retryButton = (
    <Button
      variant="secondary"
      size="sm"
      aria-disabled={retryInert || undefined}
      aria-busy={publication.redelivering || undefined}
      onClick={() => (retryInert ? undefined : void redeliverNow())}
    >
      <Icon name="restore" />
      {c.retry}
    </Button>
  );
  // When the action changes under the focus („Birta“ becomes „Opna á vef“, „Reyna aftur“ goes once its
  // request is on its way), the focus moves to the action there is now, not to the page.
  const held = useRef(false);
  const dock = useRef<HTMLDivElement>(null);
  const sheetActs = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  // Where the focus last went, by the document's focusin: an element removed under the focus moves it
  // nowhere and says nothing, so "it was in the actions" is what is still known then.
  useEffect(() => {
    const note = (e: Event) => {
      const target = e.target as Node;
      held.current = (dock.current?.contains(target) ?? false) || (sheet.current?.contains(target) ?? false) || (target instanceof Element && target.closest('.pub-retry') !== null);
    };
    // A press elsewhere is the editor's own move: no later change of state pulls the focus back.
    const away = (e: Event) => {
      const target = e.target as Node;
      if (!(dock.current?.contains(target) || sheet.current?.contains(target) || (target instanceof Element && target.closest('.pub-retry')))) held.current = false;
    };
    document.addEventListener('focusin', note);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('focusin', note);
      document.removeEventListener('pointerdown', away);
    };
  }, []);
  const retry = (
    <span className="pub-retry">
      {retryButton}
    </span>
  );
  const actionKey = `${controls.action}:${controls.site.retry}`;
  useEffect(() => {
    // Another dialog (the history, a question) takes the focus itself.
    if (!held.current || (open !== null && open !== 'publication')) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost) return;
    // The new primary action, the last in its row (after „Forskoða“); on a phone with nothing to do, the
    // row's „Opna á vef“ icon. Never the menu of other pages, nor the line that opens „Birting“.
    const within = open === 'publication' ? sheetActs.current : dock.current;
    const candidates = [...(within?.querySelectorAll<HTMLElement>('a[href], button:not(.bar-sum, .btn-pages)') ?? [])];
    const seen = candidates.filter((el) => el.getClientRects().length > 0);
    (seen.at(-1) ?? candidates.at(-1))?.focus();
  }, [actionKey, open]);
  const { site, note } = controls;
  // Below 1024 px: nothing to do is one row, the summary line and „Opna á vef“ as an icon.
  const single = controls.action === 'open' && !site.retry && siteLink !== null;

  /** A dialog's title, naming the page it is about where several are side by side. */
  const about = (title: string) => (scope ? `${title}: ${scope.name}` : title);

  return (
    <>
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
          {/* Not between the way back and the name: the styles go by the two being side by side. */}
          {here?.line}
          <div className="bar-side">
            <div className="bar-pub">
              <span className="bar-status">
                <PublicationState publication={publication} pill={{ ...controls.pill, onOpen: openPublication(pillButton), expanded: open === 'publication', ref: pillButton }} />
                {save}
              </span>
              <PublishLines controls={controls} saveWord={saveWord} retry={retry} share={share} address={address} leaves={leaves} appears={appears} lastSaved={lastSaved} />
              {here?.face}
              <button
                ref={historyButton}
                type="button"
                className="icbtn bar-icon"
                aria-label={t.entries.bar.history}
                title={t.entries.bar.history}
                aria-haspopup="dialog"
                aria-expanded={open === 'history'}
                disabled={unmade}
                onClick={openHistory}
              >
                <Icon name="clock" size={20} />
                <span className="bar-word">{t.editor.history.title}</span>
              </button>
              {hasMenu ? (
                <span ref={menuWrap} className="bar-menu">
                  <Menu label={t.entries.bar.more} open={menuOpen} onOpenChange={(next) => (copied ? undefined : setMenuOpen(next))} triggerClassName="icbtn bar-icon" returnFocus={writing?.returnFocus} trigger={
                    <>
                      <Icon name="more" size={20} />
                      <span className="bar-word">{t.entries.bar.more}</span>
                    </>
                  }>
                    {noteItem ? (
                      <MenuItem icon="noteAdd" disabled={!noteItem.made} onSelect={noteItem.write}>
                        {t.people.notes.addNamed}
                      </MenuItem>
                    ) : null}
                    {canShowCard ? (
                      <MenuItem icon="globe" disabled={blocked} onSelect={ask('card')}>
                        {t.shareCard.title}
                      </MenuItem>
                    ) : null}
                    {copy ? (
                      <MenuItem icon="layers" disabled={blocked || copy.state === 'busy'} onSelect={copy.run}>
                        {t.entries.copy}
                      </MenuItem>
                    ) : null}
                    {sharing ? (
                      <MenuItem icon="link" disabled={blocked || unmade} onSelect={() => openSharing(null)}>
                        {t.sharedPreview.menu}
                      </MenuItem>
                    ) : null}
                    {canCopy ? (
                      <MenuItem icon={copied ? 'check' : 'copy'} onSelect={(e) => void copyLink(e)}>
                        <span aria-live="polite">{copied ? t.entries.linkCopied : t.entries.copyLink}</span>
                      </MenuItem>
                    ) : null}
                    {canPublishLater ? (
                      <MenuItem icon="calendar" disabled={blocked || unmade || publication.publishing} onSelect={ask('later')}>
                        {t.publish.schedule.publish.menu}
                      </MenuItem>
                    ) : null}
                    {(noteItem || canShowCard || copy || sharing || canCopy || canPublishLater) && (canLeave || trashQuestion) ? <MenuSeparator /> : null}
                    {canLeave ? (
                      <MenuItem icon="eyeOff" danger disabled={blocked || publication.publishing} onSelect={ask('unpublish')}>
                        {t.publish.unpublishMenu}
                      </MenuItem>
                    ) : null}
                    {trashQuestion ? (
                      <MenuItem icon="trash" danger disabled={blocked} onSelect={ask('trash')}>
                        {t.trash.entry.menu}
                      </MenuItem>
                    ) : null}
                    {(noteItem || acts) && helpHref ? <MenuSeparator /> : null}
                    {helpHref ? (
                      <MenuLink href={helpHref} icon="help" label={t.help.linkNewTab}>
                        {t.help.link}
                      </MenuLink>
                    ) : null}
                  </Menu>
                </span>
              ) : null}
              {/* Below 1024 px pinned at the bottom: one line about the site, which opens „Birting“, and the action under it. */}
              <div ref={dock} className="bar-dock" data-single={single ? '' : undefined}>
                <div className="bar-sum-row">
                  <button ref={summaryButton} type="button" className="bar-sum" aria-haspopup="dialog" aria-expanded={open === 'publication'} onClick={openPublication(summaryButton)}>
                    <Icon name="globe" />
                    <span className="bar-sum-text" suppressHydrationWarning>
                      {c.site}: {site.summary}
                    </span>
                    {site.mark ? <LineMark mark={site.mark} /> : null}
                    <Icon name="chevronUp" />
                  </button>
                  {single ? (
                    <a href={siteLink} target="_blank" rel="noopener noreferrer" className="icbtn bar-open" aria-label={c.open}>
                      <Icon name="arrowUpRight" />
                    </a>
                  ) : null}
                </div>
                {note ? (
                  <p className="bar-note" data-tone={note.tone}>
                    {note.text}
                  </p>
                ) : null}
                {/* A time that waits is said beside what went wrong, not instead of it: it comes all the same. */}
                {[appearing, scheduling].map(({ action: what, waiting }) =>
                  waiting ? (
                    <p key={what} className="bar-note" suppressHydrationWarning>
                      {aheadLine(what, waiting.at, new Date())}
                    </p>
                  ) : null,
                )}
                {/* What the draft still lacks, in words; the panel it opens has the way to each (WR-05). */}
                {readiness ? (
                  <p className="bar-note bar-ready">
                    <button type="button" className="lnk" aria-haspopup="dialog" onClick={openPublication(summaryButton)}>
                      {readiness.words}
                    </button>
                  </p>
                ) : null}
                <span className="bar-acts">
                  {site.retry ? <span className="bar-retry">{retry}</span> : null}
                  {action('bar-open-btn', true)}
                </span>
              </div>
            </div>
            {preview_.notice || notes || copySaid || copy?.state ? (
              <div className="bar-notes">
                {copy?.state === 'busy' ? (
                  <p className="copying" aria-live="polite">
                    <span className="spin" />
                    {t.entries.copying}
                  </p>
                ) : copy?.state === 'failed' ? (
                  <Notice tone="error" role="alert">
                    {t.entries.copyFailed}
                  </Notice>
                ) : null}
                {copySaid ? (
                  <Notice tone={copySaid === 'copied' ? 'success' : 'error'} role="alert">
                    {copySaid === 'copied' ? t.entries.linkCopied : t.search.linkNotCopied}
                  </Notice>
                ) : null}
                {preview_.notice ? (
                  <Notice tone="error" role="alert">
                    {preview_.notice}
                  </Notice>
                ) : null}
                {notes}
              </div>
            ) : null}
            {memos}
            {sections}
          </div>
        </div>
        {scope?.others}
        {open === 'card' && shareCard && preview.entryId !== null ? (
          <ShareCardDialog entryId={preview.entryId} save={shareCard.save} ownPage={shareCard.ownPage} fieldLabels={preview.fieldLabels} onClosed={() => setOpen(null)} returnFocus={menuTrigger} />
        ) : null}
        {open === 'publication' ? (
          <Dialog title={t.publish.heading} sub={scope?.name} shape="panel" onClosed={() => setOpen(null)} returnFocus={returnTo} className="dlg-pub" testId="publication-panel">
            {(close) => (
              <div className="pub-sheet" ref={sheet}>
                <PublishLines controls={controls} saveWord={saveWord} retry={retry} share={share} address={address} leaves={leaves} appears={appears} lastSaved={lastSaved} />
                {readiness?.line(close)}
                <div ref={sheetActs} className="pub-sheet-acts">
                  {action()}
                </div>
                {/* The page behind is inert while the panel is open: what a request or the preview answers is said here too. */}
                {preview_.notice ? (
                  <Notice tone="error" role="alert">
                    {preview_.notice}
                  </Notice>
                ) : null}
                {publication.notice ? (
                  <Notice tone="error" role="alert">
                    {publication.notice}
                  </Notice>
                ) : null}
                <button
                  type="button"
                  className="btn btn-quiet pub-sheet-hist"
                  disabled={unmade}
                  onClick={() => {
                    historyReturn.current = returnTo.current;
                    setOpen('history');
                  }}
                >
                  <Icon name="clock" />
                  {t.editor.history.title}
                </button>
              </div>
            )}
          </Dialog>
        ) : null}
        {open === 'history'
          ? history({
              sub: scope?.name ?? title,
              onClosed: () => {
                historyReturn.current = null;
                setOpen(null);
              },
              returnFocus: historyReturn.current ? historyReturn : historyButton,
            })
          : null}
        {open === 'unpublish' ? (
          <Dialog title={about(t.publish.unpublish)} icon={{ name: 'eyeOff' }} onClosed={() => setOpen(null)} returnFocus={timeReturn.current ? timeReturn : menuTrigger} testId="unpublish-dialog">
            {unpublishQuestion}
          </Dialog>
        ) : null}
        {open === 'later' ? (
          <Dialog title={about(t.publish.schedule.publish.title)} icon={{ name: 'calendar' }} onClosed={() => setOpen(null)} returnFocus={timeReturn.current ? timeReturn : menuTrigger} testId="publish-later-dialog">
            {publishLaterQuestion}
          </Dialog>
        ) : null}
        {open === 'address' && addressing ? (
          <Dialog title={about(t.address.title)} icon={{ name: 'globe' }} onClosed={() => setOpen(null)} returnFocus={timeReturn} testId="address-dialog">
            {(close, lock) => <AddressQuestion addressing={addressing} title={titleField} blocked={addressLocked} close={close} lock={lock} />}
          </Dialog>
        ) : null}
        {open === 'share' && sharing ? (
          <Dialog
            title={about(t.sharedPreview.title)}
            icon={{ name: 'link' }}
            onClosed={() => {
              sharing.preview.forget();
              setOpen(null);
            }}
            returnFocus={timeReturn.current ? timeReturn : menuTrigger}
            testId="share-dialog"
          >
            {(close, lock) => <SharePreviewQuestion sharing={sharing.preview} blocked={blocked} close={close} lock={lock} />}
          </Dialog>
        ) : null}
        {open === 'trash' && trashQuestion ? (
          <Dialog title={t.trash.entry.title} icon={{ name: 'trash', danger: true }} onClosed={() => setOpen(null)} returnFocus={menuTrigger} testId="trash-dialog">
            {trashQuestion}
          </Dialog>
        ) : null}
      </header>
      {/* Under the bar, not in it, as the readiness line: a bar over the form has no site line in view. A publication's
          time needs none here, for the notice over the locked form says it (LockedNotice). */}
      {leavesAt(true)}
    </>
  );
}
