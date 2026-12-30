'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  closeSharedPreviewAction,
  removePreviewAnswerAction,
  sharePreviewAction,
  updateSharedPreviewAction,
  type ShareFailure,
  type ShareResult,
} from '@/app/(editor)/t/[tenant]/share-actions';
import { t } from '@/i18n/is';
import { sharedPreviewAddress } from '@/lib/shared-preview';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { previewRefusal } from '../../publish/status';
import { loadShared, type PreviewAnswer, type Shared } from '../../shared-preview';

const s = t.sharedPreview;

/** What stood in the way, in words. */
export function shareProblem(failure: ShareFailure, labels: Readonly<Record<string, string>>): string {
  if (failure.code === 'draft_invalid') return previewRefusal(failure.fields, labels);
  return failure.code === 'invalid' ? s.errors.error : s.errors[failure.code];
}

const NOTHING: Shared = { link: null, answers: [] };

export type SharedPreview = {
  /** „Deila forskoðun…“ is in the menu. */
  offered: boolean;
  shared: Shared;
  /** False while it could not be read. */
  read: boolean;
  /** The draft's version on the screen: what is of another has been changed since. */
  version: number;
  busy: boolean;
  problem: string | null;
  /** What was just done, for a screen reader. */
  said: string;
  /** The address of the link just made, until `forget`: it is nowhere to be read again. */
  made: string | null;
  /** True once it is made. */
  make: (question: string) => Promise<boolean>;
  update: () => Promise<boolean>;
  close: () => Promise<boolean>;
  remove: (answer: PreviewAnswer) => Promise<boolean>;
  /** The dialog opens or closes: the key and what was said are gone, and what is shared is read again as it opens. */
  opened: () => void;
  forget: () => void;
};

/**
 * „Deila forskoðun“ for the entry's page (architecture §7.5): the open link, its answers, and what is done to
 * them. What is on the screen is saved first, and a link is made of that very version, which the database holds
 * it to and copies itself.
 */
export function useSharedPreview({
  tenant,
  userId,
  entryId,
  offered,
  initial,
  version,
  settle,
  savedVersion,
  labels,
  load = loadShared,
}: {
  tenant: { id: string; slug: string };
  userId: string;
  entryId: string | null;
  offered: boolean;
  initial: Shared | 'unread' | undefined;
  version: number;
  settle: () => Promise<boolean>;
  savedVersion: () => number;
  labels: Readonly<Record<string, string>>;
  load?: typeof loadShared;
}): SharedPreview {
  const [shared, setShared] = useState<Shared>(initial === undefined || initial === 'unread' ? NOTHING : initial);
  const [read, setRead] = useState(initial !== 'unread');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const sending = useRef(false);
  // An answer to a read that began before something was changed says what was, not what is.
  const changes = useRef(0);

  const take = (found: Shared | null, known: (before: Shared) => Shared) => {
    changes.current += 1;
    setRead(found !== null);
    setShared((before) => found ?? known(before));
  };
  const readAgain = useCallback(async () => {
    if (entryId === null) return;
    const before = changes.current;
    const found = await load(createBrowserEditorClient(), tenant.id, entryId).catch(() => null);
    if (before !== changes.current) return;
    setRead(found !== null);
    if (found !== null) setShared(found);
  }, [entryId, tenant.id, load]);

  // `known`: what the change itself says of the link and the answers, for when they could not be read after it.
  const act = async <R extends ShareResult>(call: (entry: { tenant: string; userId: string; entryId: string }) => Promise<R>, words: string, known: (before: Shared) => Shared, saveFirst = false): Promise<Extract<R, { ok: true }> | null> => {
    if (sending.current || entryId === null) return null;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setSaid('');
    try {
      if (saveFirst && !(await settle().catch(() => false))) {
        setProblem(s.errors.unsaved);
        return null;
      }
      const result = await call({ tenant: tenant.slug, userId, entryId });
      if (!result.ok) {
        setProblem(shareProblem(result, labels));
        if (result.code === 'not_open') void readAgain();
        return null;
      }
      take(result.shared, known);
      setSaid(words);
      return result as Extract<R, { ok: true }>;
    } catch {
      setProblem(s.errors.error);
      return null;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  // The link they came by is closed, or shows another copy than theirs.
  const answersOf = (before: Shared, now: Partial<PreviewAnswer>) => before.answers.map((answer) => (answer.link_open ? { ...answer, ...now } : answer));

  const make = async (question: string) => {
    const result = await act((entry) => sharePreviewAction({ ...entry, version: savedVersion(), question }), '', (before) => ({ link: null, answers: answersOf(before, { link_open: false }) }), true);
    if (result === null) return false;
    setMade(sharedPreviewAddress(window.location.origin, result.key));
    return true;
  };
  const forget = useCallback(() => {
    setMade(null);
    setProblem(null);
    setSaid('');
  }, []);
  const opened = useCallback(() => {
    forget();
    void readAgain();
  }, [forget, readAgain]);

  // On a page left open the link ends when its days are over. (Seven days are within what a timer takes.)
  const endsAt = shared.link?.ends_at;
  useEffect(() => {
    if (endsAt === undefined) return;
    const over = setTimeout(() => setShared((before) => (before.link?.ends_at === endsAt ? { ...before, link: null } : before)), Math.max(0, Date.parse(endsAt) - Date.now()));
    return () => clearTimeout(over);
  }, [endsAt]);

  // An entry made on this page has nothing shared: what was read for no entry stands.
  useEffect(() => setProblem(null), [version]);

  return {
    offered: offered && entryId !== null,
    shared,
    read,
    version,
    busy,
    problem,
    said,
    made,
    make,
    update: async () => (await act((entry) => updateSharedPreviewAction({ ...entry, version: savedVersion() }), s.updated, (before) => ({ link: before.link && { ...before.link, draft_version: savedVersion(), files_changed: false }, answers: answersOf(before, { copy_replaced: true }) }), true)) !== null,
    close: async () => (await act(closeSharedPreviewAction, s.closed, (before) => ({ link: null, answers: answersOf(before, { link_open: false }) }))) !== null,
    remove: async (answer) => (await act((entry) => removePreviewAnswerAction({ ...entry, answerId: answer.id }), s.removed, (before) => ({ ...before, answers: before.answers.filter((a) => a.id !== answer.id) }))) !== null,
    opened,
    forget,
  };
}
