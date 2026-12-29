'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { usePublication, type PublicationOptions } from './use-publication';

/** The panel's usual interval between status reads; the schedule is `nextPollDelay` (Phase 5, P1). */
export { POLL_MS } from './poll-schedule';
export type { DraftStatus } from './use-publication';

/** Where the form puts its save status below 1024 px, beside the publication state in the pinned bar. */
export const PANEL_SAVE_SLOT_ID = 'pub-save-slot';

type Props = PublicationOptions & {
  /** Shown at the panel's foot: the preview button. */
  children?: ReactNode;
};

/**
 * The state's width follows its label (docs/design-system.md, "Motion"): below 1024 px the
 * state is as wide as its label, and a new label's width is reached by a transition from the width
 * it had, where `interpolate-size: allow-keywords` lets a length run to `auto` (app/styles,
 * `.state`). Elsewhere, on the first render and from 1024 px up (full width), it changes at once.
 * The width it has is followed with a ResizeObserver, so a resize in between is no jump.
 */
function useStateWidth(head: RefObject<HTMLElement | null>, label: string) {
  const width = useRef<number | null>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const element = head.current?.querySelector<HTMLElement>('.state');
    if (!element || typeof ResizeObserver === 'undefined') return;
    width.current = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      width.current = element.getBoundingClientRect().width;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [head]);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const element = head.current?.querySelector<HTMLElement>('.state');
    const from = width.current;
    if (!element || from === null || typeof CSS === 'undefined' || !CSS.supports?.('interpolate-size', 'allow-keywords')) return;
    const to = element.getBoundingClientRect().width;
    if (Math.abs(to - from) < 1) return;
    // Back to the width it had without a transition of its own (app/styles's list without width,
    // so the new state's colours still settle), then on to the new label's.
    element.dataset.morph = '';
    element.style.transitionProperty = 'background-color, border-color, color, box-shadow';
    element.style.width = `${from}px`;
    void element.offsetWidth;
    element.style.transitionProperty = '';
    element.style.width = '';
    const done = window.setTimeout(() => delete element.dataset.morph, 400);
    return () => {
      window.clearTimeout(done);
      delete element.dataset.morph;
    };
  }, [head, label]);
}

/** The publish panel: the entry's publication state (`usePublication`), its actions and the preview. */
export function PublishPanel({ children, ...options }: Props) {
  // Held back only until a request is committed (`publishing`): a delivery being proven or retried
  // blocks neither a publish nor a withdrawal, which the database takes then (stage 6).
  const { state, label, track, check, loadFailed, notice, published, publishing, publishNow, unpublishNow } = usePublication(options);
  const disabled = options.disabled ?? false;
  // "Taka af vef" asks first (Einar, 2026-11-16).
  const [asking, setAsking] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  useStateWidth(head, label);
  // A question left open closes when a request starts or the entry is no longer published.
  useEffect(() => {
    if (publishing || !published) setAsking(false);
  }, [publishing, published]);
  const unpublishControl = (placement: string) =>
    published ? (
      <Unpublish
        className={placement}
        asking={asking}
        disabled={publishing}
        ask={() => setAsking(true)}
        cancel={() => setAsking(false)}
        confirm={() => void unpublishNow()}
      />
    ) : null;

  return (
    <>
      <section aria-labelledby="publish-heading" className="card pub" data-tone={state?.tone ?? 'none'}>
        <h2 id="publish-heading">{t.publish.heading}</h2>
        <div ref={head} className="pub-head">
          {/* Not role="status": the form's save status is the page's one status region. */}
          <StatusBadge as="p" look="state" tone={state?.tone ?? 'neutral'} check={check} data-testid="publish-state" data-tone={state?.tone ?? 'none'} aria-live="polite">
            {label}
          </StatusBadge>
          {/* Below 1024 px the form's save status is shown here, in the pinned bar (EntryForm). */}
          <div id={PANEL_SAVE_SLOT_ID} className="pub-save" />
        </div>
        {track ? (
          <div className="track" aria-hidden="true">
            {track.map((step, index) => (
              <i key={index} className={step} />
            ))}
          </div>
        ) : null}
        {state?.lines ? (
          <ul data-testid="publish-lines" className="text-sm">
            {state.lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        ) : null}
        {state?.detail ? (
          <p data-testid="publish-detail" className="pub-detail text-sm text-muted">
            {state.detail}
          </p>
        ) : null}
        {loadFailed ? <Notice role="note">{t.publish.statusUnavailable}</Notice> : null}
        {notice ? (
          <Notice tone="error" role="alert">
            {notice}
          </Notice>
        ) : null}
        <div className="pub-acts">
          <div className={published ? 'btns' : 'btns one'}>
            <Button variant="primary" disabled={disabled || publishing} onClick={(e) => void publishNow(e.currentTarget)}>
              {t.publish.publish}
            </Button>
            {unpublishControl('unpub-in')}
          </div>
          {children}
        </div>
      </section>
      {/* Below 1024 px "Taka af vef" is not in the pinned bar but after the form (Einar, 2026-11-16). */}
      {published ? <div className="card unpub-out">{unpublishControl('')}</div> : null}
    </>
  );
}

type UnpublishProps = { className: string; asking: boolean; disabled: boolean; ask: () => void; cancel: () => void; confirm: () => void };

/**
 * "Taka af vef", and the question it asks first. The panel renders it twice, in the card and after
 * the form, and CSS shows one per width; both read the panel's one `asking`. The question takes the
 * focus on "Hætta við"; cancelling gives it back to "Taka af vef". A hidden copy cannot take focus.
 */
function Unpublish({ className, asking, disabled, ask, cancel, confirm }: UnpublishProps) {
  const box = useRef<HTMLDivElement>(null);
  const questionId = useId();
  const was = useRef(asking);
  useEffect(() => {
    const buttons = box.current?.querySelectorAll('button');
    if (asking && !was.current) buttons?.[1]?.focus();
    if (!asking && was.current && (document.activeElement === null || document.activeElement === document.body)) buttons?.[0]?.focus();
    was.current = asking;
  }, [asking]);
  if (!asking) {
    return (
      <div ref={box} className={`unpub ${className}`.trim()}>
        <Button variant="danger" disabled={disabled} onClick={ask}>
          {t.publish.unpublish}
        </Button>
      </div>
    );
  }
  return (
    <div ref={box} className={`unpub unpub-ask ${className}`.trim()} role="group" aria-labelledby={questionId}>
      <p id={questionId} className="text-sm">
        {t.publish.unpublishConfirm}
      </p>
      <div className="btns">
        <Button variant="danger" disabled={disabled} onClick={confirm}>
          {t.publish.unpublishConfirmButton}
        </Button>
        <Button onClick={cancel}>{t.publish.cancel}</Button>
      </div>
    </div>
  );
}
