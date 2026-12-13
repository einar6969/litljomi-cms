'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { loadDraftAction, saveDraftAction } from '@/app/(editor)/t/[tenant]/actions';
// A sign-out posted after the session lapsed is sent on to /login by the proxy and runs there
// (app/login/page.tsx registers it).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button, buttonClasses, linkButtonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { SignOutForm } from '@/ui/SignOutForm';
import { SAVE_SLOT_ID } from '@/ui/TopBar';
import { CLOUD_PATH, CLOUD_TRANSFORM, CLOUD_VIEWBOX } from '@/ui/Wordmark';
import { useAutosave, type AutosaveState, type SaveDraft, type TheirVersion } from '../autosave';
import { PreviewButton } from '../publish/PreviewButton';
import { PANEL_SAVE_SLOT_ID, PublishPanel } from '../publish/PublishPanel';
import type { PublicationStatusRow } from '../publish/status';
import type { RevisionSummary } from '../revisions';
import { onSignOut, unsavedStore } from '../unsaved';
import { changedFields } from './conflict';
import type { FieldDescriptor } from './descriptors';
import { FieldInput } from './FieldInput';
import { RevisionHistory } from './RevisionHistory';
import { TrashEntry } from './TrashEntry';
import { useSky, type SkySnapshot, type SkyState } from './sky';
import { EditorTenantProvider, type EditorTenant } from './tenant-context';

type Props = {
  /** The entry's tenant, as the page resolved it through `api.my_tenants`. */
  tenant: EditorTenant;
  /** The signed-in user the page was rendered for, as Supabase Auth verified it. */
  userId: string;
  entryId: string;
  fields: FieldDescriptor[];
  /** The field the list title comes from: it is set larger than the rest. */
  titleKey: string;
  initialData: Record<string, unknown>;
  initialVersion: number;
  /** The entry has a published revision (Task 25: the publish panel offers to take it down). */
  published?: boolean;
  /** The draft version that is published now (`published_draft_version`), or null. */
  publishedVersion?: number | null;
  /** The draft's content is the published revision's though its version is newer (PublishPanel). */
  sameAsPublished?: boolean;
  /** The entry can be deleted (H2: „Eyða", into the trash), published or not. False for a singleton. */
  trashable?: boolean;
  /** The entry's published revisions, newest first (M2-16). */
  revisions?: readonly RevisionSummary[];
  /** The page was opened right after a restore: it says so once. */
  restored?: boolean;
  /** The entry's publication status as the page read it (PublishPanel's `initialStatus`). */
  initialStatus?: PublicationStatusRow | null;
  /**
   * The page's heading (Einar, 2026-11-16): `back` is the way back to the list, `kicker` the type's
   * name above the heading. The heading is the entry's title as it is typed, or `fixed` (a
   * singleton's name).
   */
  heading?: { back: ReactNode; kicker?: string; fixed?: string };
};

/**
 * False when Supabase Auth says the browser has no valid session, or a session of another user than
 * `userId` (not on a network failure: the save itself is then refused by the server if the user differs).
 */
async function sessionIsUser(userId: string): Promise<boolean> {
  const { data, error } = await createBrowserEditorClient().auth.getUser();
  if (data.user) return data.user.id === userId;
  return !(error && (error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403));
}

/**
 * The generated form of one entry. Its state is the whole draft data: a field this form cannot
 * edit yet is never touched, so it is sent back exactly as it was loaded. Every edit schedules an
 * autosave; local values stay on the screen whatever the save answers. A stale save shows the
 * conflict view (M2-11): only "reload theirs" replaces the form's values. Unsaved changes are also
 * kept in the tab (M2-17), under the user's own key: after the session expires, the save goes
 * through by itself once the same editor has signed in again, and a reload of the tab brings them
 * back with a notice, saved only when the editor chooses to. Every save names the user, so another
 * account's session never saves them. Signing out, in this tab or another, drops them.
 */
export function EntryForm({
  tenant,
  userId,
  entryId,
  fields,
  titleKey,
  initialData,
  initialVersion,
  published = false,
  publishedVersion = null,
  sameAsPublished = false,
  trashable = false,
  revisions = [],
  restored = false,
  initialStatus,
  heading,
}: Props) {
  const [data, setData] = useState<Record<string, unknown>>(initialData);
  const latest = useRef(data);
  // Bumped when "reload theirs" replaces the values, so every field remounts with them (a field may
  // hold its own editing state, such as the rich-text editor's document).
  const [generation, setGeneration] = useState(0);
  // The tab's copy is read after mounting, never while rendering, so the server's HTML and the
  // first client render agree; a restored copy then replaces the values like "reload theirs".
  const replaceValues = useCallback((values: Record<string, unknown>) => {
    latest.current = values;
    setData(values);
    setGeneration((g) => g + 1);
  }, []);
  const [store] = useState(() => unsavedStore(userId));
  const [save] = useState<SaveDraft>(() => (id: string, version: number, values: unknown) => saveDraftAction(id, version, values, userId));
  const [sessionIsValid] = useState(() => () => sessionIsUser(userId));
  const autosave = useAutosave({ entryId, initialVersion, save, sessionIsValid, loadLatest: loadDraftAction, store, onRestore: replaceValues });
  const { schedule, takeTheirs, pendingData, close, discardRestored } = autosave;
  // The form renders again on every edit, so whether one waits to be saved is read here.
  const sky = useSky(autosave.state, pendingData() !== null);
  useEffect(() => onSignOut(close), [close]);
  const discardCopy = useCallback(() => {
    discardRestored();
    replaceValues(initialData);
  }, [discardRestored, replaceValues, initialData]);
  const blocked = autosave.state === 'conflict' || autosave.state === 'signed_out' || autosave.state === 'restored';
  const hasUnsaved = useCallback(() => pendingData() !== null, [pendingData]);
  const reloadTheirs = useCallback(() => {
    const theirs = takeTheirs();
    if (theirs !== null) replaceValues(theirs);
  }, [takeTheirs, replaceValues]);
  const change = useCallback(
    (key: string, value: unknown) => {
      const next = { ...latest.current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      latest.current = next;
      setData(next);
      schedule(next);
    },
    [schedule],
  );
  const fieldLabels = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f.label])), [fields]);
  // Whether the publish panel says the entry is on the site or on its way there (H2).
  const [onSite, setOnSite] = useState(published);

  const typedTitle = data[titleKey];
  const title = typeof typedTitle === 'string' && typedTitle.trim() !== '' ? typedTitle : t.entries.untitled;

  return (
    <EditorTenantProvider value={tenant}>
      {heading ? (
        <div className="ed-head">
          {heading.back}
          {heading.kicker ? <p className="ed-kicker">{heading.kicker}</p> : null}
          <h1>{heading.fixed ?? title}</h1>
        </div>
      ) : null}
      {restored ? (
        <Notice tone="success" role="status">
          {t.editor.history.restored}
        </Notice>
      ) : null}
      {autosave.state === 'conflict' ? (
        <ConflictNotice theirs={autosave.theirs} fields={fields} mine={data} retry={autosave.retry} keepMine={autosave.keepMine} reloadTheirs={reloadTheirs} />
      ) : autosave.state === 'restored' ? (
        <RestoredNotice save={autosave.saveRestored} discard={discardCopy} />
      ) : (
        <SaveProblem state={autosave.state} retry={autosave.retry} />
      )}
      {/* The save status is shown in the top bar, and below 1024 px in the publish panel's pinned bar,
          where it stays in view; CSS shows one of the two. */}
      <SaveSlot target={SAVE_SLOT_ID}>
        <SaveLine state={autosave.state} sky={sky} />
      </SaveSlot>
      <SaveSlot target={PANEL_SAVE_SLOT_ID}>
        <SaveLine state={autosave.state} sky={sky} />
      </SaveSlot>
      <div className="ed">
        <form onSubmit={(e) => e.preventDefault()} className="card sheet">
          {fields.map((field) => (
            <div key={`${field.key}:${generation}`} data-title-field={field.key === titleKey ? '' : undefined}>
              <FieldInput field={field} id={`field-${field.key}`} value={data[field.key]} onChange={(value) => change(field.key, value)} />
            </div>
          ))}
        </form>
        <div className="rail">
          {/* The request carries the version the autosave acknowledged once it has saved what the
              editor saw when they pressed Publish (review focus 3; 2026-12-11). */}
          <PublishPanel
            entryId={entryId}
            tenantId={tenant.id}
            version={autosave.version}
            prepare={autosave.prepareToPublish}
            disabled={blocked}
            initiallyPublished={published}
            publishedVersion={publishedVersion}
            initiallySameAsPublished={sameAsPublished}
            fieldLabels={fieldLabels}
            onSiteChange={trashable ? setOnSite : undefined}
            initialStatus={initialStatus}
          >
            {/* Preview shows the saved draft (spec §7.5, M3-12). */}
            <PreviewButton entryId={entryId} disabled={blocked} fieldLabels={fieldLabels} version={autosave.version} unsaved={() => autosave.state === 'saving' || autosave.pendingData() !== null} />
          </PublishPanel>
          <div className="slot-hist">
            <RevisionHistory entryId={entryId} revisions={revisions} version={autosave.version} disabled={blocked} hasUnsaved={hasUnsaved} />
            {/* Once in the trash, the entry's unsaved copy in this tab is dropped (not `close()`, which would show "signed out"). */}
            {trashable ? <TrashEntry entryId={entryId} disabled={blocked} onSite={onSite} beforeLeave={() => store.clear(entryId)} /> : null}
          </div>
        </div>
      </div>
    </EditorTenantProvider>
  );
}

/**
 * Puts the save status in its slot (the top bar's, or the publish panel's), where it stays in view.
 * Without the slot it renders nothing: the other slot shows the status.
 */
function SaveSlot({ target, children }: { target: string; children: ReactNode }) {
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => setSlot(document.getElementById(target)), [target]);
  return slot ? createPortal(children, slot) : null;
}

/** The words for what the cloud shows, as its title where the line itself says nothing. */
const SKY_WORDS: Record<SkyState, string> = {
  rest: t.editor.saved,
  pending: t.editor.saving,
  saving: t.editor.saving,
  saved: t.editor.saved,
  problem: t.editor.notSaved,
  restored: t.editor.restoredCopy,
};

const CHECK_PATH = 'M192 266 L236 306 L322 222';

/**
 * Skýið, the save status (docs/editor-craft.md, "Motion"), drawn as the Motion Lab drew it.
 * The line's text is exactly the autosave state's, one text node, as before: "Vistar…", "Vistað",
 * "Ekki vistað" or nothing; it is `role="status"` except when a save did not land, where the notice
 * above is the alert. That text is also the visible label, visually hidden (clipped) while the
 * cloud alone says enough (`sky`, sky.ts). At rest the line also shows "Vistað", from `data-rest`
 * as CSS generated content with empty alternative text: seen, never announced, not in the status
 * text. The cloud is decoration (`aria-hidden`): a faint outline under the drawn one, which opens
 * for an edit not yet saved, draws round while a save lasts, closes, and takes a check inside.
 */
function SaveLine({ state, sky }: { state: AutosaveState; sky: SkySnapshot }) {
  const bad = state === 'error' || state === 'signed_out' || state === 'conflict';
  const text = state === 'saving' ? t.editor.saving : state === 'saved' ? t.editor.saved : bad ? t.editor.notSaved : '';
  const line = useRef<SVGPathElement>(null);
  const lap = useRef<Animation | null>(null);
  // Saving draws the outline round, a lap in 1.5 s (Web Animations, so the lap's place can be read
  // when the save lands); saved closes it from there in 300 ms. Reduced motion: the CSS state alone.
  useLayoutEffect(() => {
    const path = line.current;
    if (!path || typeof path.animate !== 'function') return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (sky.sky === 'saving') {
      if (!still && lap.current === null) {
        lap.current = path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: -1 }], { duration: 1500, iterations: Infinity, easing: 'cubic-bezier(0.45, 0.05, 0.55, 0.95)' });
      }
      return;
    }
    const running = lap.current;
    if (running === null) return;
    lap.current = null;
    const from = Number.parseFloat(getComputedStyle(path).strokeDashoffset) || 0;
    running.cancel();
    if (sky.sky === 'saved') path.animate([{ strokeDashoffset: from }, { strokeDashoffset: 0 }], { duration: 300, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
  }, [sky.sky]);
  useEffect(() => () => lap.current?.cancel(), []);
  return (
    <p
      role={bad ? undefined : 'status'}
      className={bad ? 'save sky save-bad' : 'save sky'}
      data-sky={sky.sky}
      data-label={sky.label ? '' : undefined}
      data-rest={t.editor.saved}
    >
      <span className="sky-mark" aria-hidden="true" title={text === '' && sky.sky !== 'rest' ? SKY_WORDS[sky.sky] : undefined}>
        <svg viewBox={CLOUD_VIEWBOX} className="sky-svg">
          <g transform={CLOUD_TRANSFORM}>
            <path className="sky-base" d={CLOUD_PATH} />
            <path ref={line} className="sky-line" pathLength={1} d={CLOUD_PATH} />
          </g>
          <path className="sky-check" pathLength={1} d={CHECK_PATH} />
        </svg>
      </span>
      <span className="sky-label">{text}</span>
    </p>
  );
}

type ConflictProps = {
  theirs: TheirVersion | undefined;
  fields: FieldDescriptor[];
  mine: Record<string, unknown>;
  retry: () => void;
  keepMine: () => void;
  reloadTheirs: () => void;
};

const CONFLICT_NOTICE_ID = 'conflict-notice';

/**
 * A stale save (spec §5.5, M2-11): the editor's values stay in the form; every field that differs
 * from the newer version is listed with both values, and the editor picks one version. If the newer
 * version cannot be read, the editor can try again or reload the page (M1's way out).
 */
function ConflictNotice({ theirs, fields, mine, retry, keepMine, reloadTheirs }: ConflictProps) {
  const r = t.editor.resolve;
  const ready = theirs?.status === 'ready' ? theirs : null;
  const changed = useMemo(() => (ready ? changedFields(fields, mine, ready.data) : []), [ready, fields, mine]);
  // A10 (probe §14, 7): the notice is at the top of the form, often far above the field being
  // edited. When it appears it is brought into view and takes the focus, once.
  useEffect(() => {
    const notice = document.getElementById(CONFLICT_NOTICE_ID);
    if (!notice) return;
    notice.focus({ preventScroll: true });
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    notice.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  }, []);
  return (
    <Notice as="div" tone="error" role="alert" id={CONFLICT_NOTICE_ID} tabIndex={-1} className="conflict-note">
      <strong>{t.editor.conflict}</strong>
      <p>{t.editor.conflictBody}</p>
      {theirs?.status === 'failed' || theirs === undefined ? (
        <>
          {theirs && <p>{r.loadError}</p>}
          <div className="note-acts">
            {theirs && (
              <Button size="sm" onClick={retry}>
                {t.editor.retry}
              </Button>
            )}
            <Button size="sm" onClick={() => window.location.reload()}>
              {t.editor.reload}
            </Button>
          </div>
        </>
      ) : ready === null ? (
        <p className="inline-flex items-center gap-2 text-sm">
          <span className="spin" />
          {r.loading}
        </p>
      ) : (
        <>
          {changed.length === 0 ? (
            <p>{r.same}</p>
          ) : (
            <section aria-label={r.changed} className="compare">
              <h2 className="lab">{r.changed}</h2>
              {changed.map((f) => (
                <div key={f.key} data-testid="conflict-field">
                  <h3>{f.label}</h3>
                  <dl className="cmp">
                    <div data-side="theirs">
                      <dt>{r.theirs}</dt>
                      <dd className="whitespace-pre-wrap break-words">{f.theirs}</dd>
                    </div>
                    <div data-side="mine">
                      <dt>{r.mine}</dt>
                      <dd className="whitespace-pre-wrap break-words">{f.mine}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </section>
          )}
          <div className="way">
            <div>
              <Button variant="ink" onClick={keepMine}>
                {r.keepMine}
              </Button>
              <p className="text-sm">{r.keepMineHint}</p>
            </div>
            <div>
              <Button onClick={reloadTheirs}>{r.reloadTheirs}</Button>
              <p className="text-sm">{r.reloadTheirsHint}</p>
            </div>
          </div>
        </>
      )}
    </Notice>
  );
}

/**
 * Unsaved changes this tab kept from before a reload (M2-17): they are in the form but not saved
 * until the editor chooses to save them, or to drop them and go back to the saved draft.
 */
function RestoredNotice({ save, discard }: { save: () => void; discard: () => void }) {
  return (
    <Notice as="div" tone="info" role="alert">
      <strong>{t.editor.restoredCopy}</strong>
      <p>{t.editor.restoredCopyBody}</p>
      <div className="note-acts">
        <Button variant="ink" size="sm" onClick={save}>
          {t.editor.restoredCopySave}
        </Button>
        <Button size="sm" onClick={discard}>
          {t.editor.restoredCopyDiscard}
        </Button>
      </div>
    </Notice>
  );
}

function SaveProblem({ state, retry }: { state: ReturnType<typeof useAutosave>['state']; retry: () => void }) {
  switch (state) {
    case 'signed_out':
      return (
        <Notice as="div" tone="error" role="alert">
          <strong>{t.editor.signedOut}</strong>
          <p>{t.editor.signedOutBody}</p>
          <div className="note-acts">
            <a href="/login" target="_blank" rel="noreferrer" className={linkButtonClasses('ink', 'sm')}>
              {t.editor.signIn}
              <Icon name="arrowUpRight" />
            </a>
            <Button size="sm" onClick={retry}>
              {t.editor.retry}
            </Button>
            {/* "Skrá út" is on the account page, which needs the session that has just lapsed: here
                the editor can still sign out, which removes the tab's copy of the changes (M2-17). */}
            <SignOutForm signOut={signOut} className={buttonClasses('secondary', 'sm')} />
          </div>
        </Notice>
      );
    case 'error':
      return (
        <Notice as="div" tone="error" role="alert">
          <p>{t.editor.error}</p>
          <div className="note-acts">
            <Button size="sm" onClick={retry}>
              {t.editor.retry}
            </Button>
          </div>
        </Notice>
      );
    default:
      return null;
  }
}
