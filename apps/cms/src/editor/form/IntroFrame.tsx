'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import type { Controls } from '../publish/controls';
import { PreviewOpen, PreviewPages, usePreview, type PreviewOptions } from '../publish/PreviewButton';
import type { Publication } from '../publish/use-publication';
import type { Scheduling } from '../publish/use-schedule';
import { PublicationState } from './EditorBar';
import type { HistoryFrame } from './RevisionHistory';
import { ScheduleLine } from './Unpublish';

type Props = {
  /** The heading's id, which names the section. */
  id: string;
  /** The introduction's name, and its publish button's words („Birta inngang“). */
  name: string;
  publish: string;
  publication: Publication;
  /**
   * The short state to show in place of the last request's, once all a refusal named is put right
   * (`refusalSettled`): the entry's bar says nothing of that refusal by then, and nor does this.
   */
  settled?: Controls['pill'];
  save: ReactNode;
  blocked: boolean;
  /**
   * Whether there is something to publish: a change, a draft never published, a failure, or a request
   * not yet committed. Only then are there actions to show; a delivery committed and being proven or
   * retried is a state, not something to publish again (stage 6).
   */
  toPublish: boolean;
  preview: PreviewOptions;
  history: (frame: HistoryFrame) => ReactNode;
  scheduling: Scheduling;
  unpublishQuestion: (close: () => void, lock: (locked: boolean) => void) => ReactNode;
  notes: ReactNode;
  entryId: string;
  /** The form, and what it has to say. */
  children: ReactNode;
};

/**
 * The frame of an introduction edited above its list: the editor bar's actions (EditorBar) for this one
 * entry, in a line over its form. At rest it is the name and the state; „Forskoða“ and „Birta …“ come when there is
 * something to publish (`toPublish`), in room that is already there, and the rest is behind „Meira“.
 * „Birta …“ and „Taka af vef…“ wait only while a request is being sent or not yet committed.
 */
export function IntroFrame({ id, name, publish, publication, settled, save, blocked, toPublish, preview, history, scheduling, unpublishQuestion, notes, entryId, children }: Props) {
  const [open, setOpen] = useState<'history' | 'unpublish' | null>(null);
  const menuWrap = useRef<HTMLSpanElement>(null);
  const menuTrigger = { get current() { return menuWrap.current?.querySelector('button') ?? null; } };
  // „Breyta tíma“ takes the focus back; opened from „Meira“, that does.
  const askedFrom = useRef<HTMLElement | null>(null);
  const ask = (from: HTMLElement | null) => {
    askedFrom.current = from;
    setOpen('unpublish');
  };
  const preview_ = usePreview(preview);
  // The actions go once nothing is left to publish (the request committed, nothing changed since):
  // focus that was on them goes to the menu beside them.
  const held = useRef(false);
  useEffect(() => {
    if (toPublish || !held.current) return;
    held.current = false;
    menuWrap.current?.querySelector('button')?.focus();
  }, [toPublish]);
  return (
    <section className="intro" aria-labelledby={id} data-entry={entryId}>
      <h2 id={id} className="intro-name">
        {name}
      </h2>
      <span className="bar-status">
        <PublicationState publication={publication} instead={settled} />
        {save}
      </span>
      {preview_.notice || notes ? (
        <div className="intro-notes">
          {preview_.notice ? (
            <Notice tone="error" role="alert">
              {preview_.notice}
            </Notice>
          ) : null}
          {notes}
        </div>
      ) : null}
      <ScheduleLine scheduling={scheduling} blocked={blocked || publication.publishing} onChange={(from) => ask(from)} />
      {children}
      {/* After the text, so Tab goes from what was written to what sends it, and to „Meira“ last, as they stand. */}
      {toPublish ? (
        <span className="intro-acts" onFocus={() => (held.current = true)} onBlur={() => (held.current = false)}>
          <PreviewOpen preview={preview_} disabled={blocked} name={name} size="sm" buttonRef={preview_.first} />
          <PreviewPages preview={preview_} disabled={blocked} name={name} size="sm" />
          <Button variant="primary" size="sm" aria-disabled={publication.publishing || undefined} disabled={blocked} onClick={(e) => (publication.publishing ? undefined : void publication.publishNow(e.currentTarget))}>
            {publication.publishing ? t.publish.publishing : publish}
          </Button>
        </span>
      ) : null}
      <span ref={menuWrap} className="intro-menu">
        <Menu label={`${t.entries.bar.more}: ${name}`} triggerClassName="icbtn bar-icon">
          <MenuItem icon="clock" onSelect={() => setOpen('history')}>{t.entries.bar.history}</MenuItem>
          {publication.published ? (
            <>
              <MenuSeparator />
              <MenuItem icon="eyeOff" danger disabled={blocked || publication.publishing} onSelect={() => ask(null)}>
                {t.publish.unpublishMenu}
              </MenuItem>
            </>
          ) : null}
        </Menu>
      </span>
      {open === 'history' ? history({ sub: name, onClosed: () => setOpen(null), returnFocus: menuTrigger }) : null}
      {open === 'unpublish' ? (
        <Dialog title={`${t.publish.unpublish}: ${name}`} icon={{ name: 'eyeOff' }} onClosed={() => setOpen(null)} returnFocus={askedFrom.current ? askedFrom : menuTrigger} testId="unpublish-dialog">
          {unpublishQuestion}
        </Dialog>
      ) : null}
    </section>
  );
}
