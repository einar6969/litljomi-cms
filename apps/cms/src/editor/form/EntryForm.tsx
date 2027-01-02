'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { copyEntryAction, createDraftAction, loadDraftAction, saveDraftAction, type SaveDraftResult } from '@/app/(editor)/t/[tenant]/actions';
import { previewPagesAction } from '@/app/(editor)/t/[tenant]/preview-actions';
import { entrySiteLinkAction, requestPublishAction, schedulePublishAction } from '@/app/(editor)/t/[tenant]/publish-actions';
// A sign-out posted after the session lapsed is sent on to /login by the proxy and runs there
// (app/login/page.tsx registers it).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { entryName, pageTitle } from '@/lib/page-title';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button, buttonClasses, linkButtonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { SignOutForm } from '@/ui/SignOutForm';
import { COLUMN, useMedia } from '@/ui/use-media';
import { useHydrated } from '@/ui/useHydrated';
import { useAutosave, type AutosaveState, type CreateDraft, type SaveDraft, type TheirVersion } from '../autosave';
import { entryHref } from '../entry-url';
import { refusalCount, refusedFields, renumbered, type RefusedField } from '../publish/refusal';
import { isFinal, referenceLine, type PublicationStatusRow } from '../publish/status';
import { publishControls, restoredLine, siteTime, takenLine } from '../publish/controls';
import type { Gap } from '../publish/gaps';
import { readinessLine, readinessOf, useSavedGaps } from '../publish/readiness';
import { ReadinessLine } from '../publish/ReadinessLine';
import { AskFirst } from '../publish/AskFirst';
import { usePreviewPages } from '../publish/use-preview-pages';
import { NOTHING_WAITS, type Schedules } from '../publish/schedule';
import { usePublication, type Publication } from '../publish/use-publication';
import { useSchedule } from '../publish/use-schedule';
import { noteSave, noteSavedVersion, noteVersion } from '../seen-versions';
import { exitCreate, exitSave, type ExitCreate, type ExitSave } from '../exit-save';
import { historyPlace, moveAddress, noteMade } from '../new-entry';
import { UntilSaved } from '../ConfirmType';
import { leftStore, type LeftSaid } from '../left-unsaved';
import { onSignOut, unsavedStore } from '../unsaved';
import type { HistoryPage } from '../history';
import { keepsVersion, type ReplacedDraft } from '../replaced';
import type { Workspace } from '../workspace';
import type { EntryUse } from '../server/entry-uses';
import { changedFields } from './conflict';
import { CopiedList, CopiedNote, CopiedProvider, useCopied } from './Copied';
import type { OpenCheck } from './copy-checks';
import type { FieldDescriptor, FormSection } from './descriptors';
import { EditorBar } from './EditorBar';
import { IntroFrame } from './IntroFrame';
import { holdHistory, withFirst, withOlder } from './history-rows';
import { loadCommittedRequest, loadHistoryPage, loadReplacedDrafts } from './revision-loader';
import { FieldFromAddress } from './FieldFromAddress';
import { goToField } from './go-to-field';
import { NONE, RefusedItems } from './refused-items';
import { FieldInput } from './FieldInput';
import { Refused, type RefusedHere } from './FieldGuide';
import { FormKeys } from './FormKeys';
import { FormPart, isWide, SectionNav } from './FormParts';
import { ImageShortcut, type FormShortcut } from './ImageShortcut';
import { LeavingProvider } from './leaving';
import { NOBODY_YET, RevisionHistory, type HistoryFrame } from './RevisionHistory';
import { TrashEntry } from './TrashEntry';
import { EntryUses } from './EntryUses';
import { useFieldSets } from './undo';
import { UndoLine } from './UndoLine';
import { SaveLine, SaveWord } from './SaveLine';
import { TitleInput } from './TitleInput';
import { EntryNotes, NotedField, NotesProvider, NotesSaid } from './together/Notes';
import { dropOpenNotes } from './together/open-notes';
import { present } from './together/Present';
import { NEW_ON_ENTRY } from './together/use-notes';
import { useTogether, type TogetherRead } from './together/use-together';
import { SharedCard } from './share/SharePreview';
import { useSharedPreview } from './share/use-shared-preview';
import type { Shared } from '../shared-preview';
import type { Address, ShownAddress } from '../address';
import { EditorTenantProvider, type EditorTenant } from './tenant-context';
import { Locked } from './locked';
import { LockedNotice, PublishLaterQuestion } from './PublishLater';
import { ScheduleSaid, UnpublishQuestion } from './Unpublish';
import { useAddress, type Addressing } from './use-address';
import { OthersWait, useWorkspacePages, WorkspaceTabs } from './WorkspaceTabs';

const NO_CHECKS: readonly OpenCheck[] = [];
const NO_READ: TogetherRead = {};

/** A new entry's page (new-entry.ts): its own id, the type, where the tab keeps the copy, its address, and what is done when the entry is made after the form was left. */
type Fresh = { pageId: string; type: string; slot: string; href: string; madeAway: () => void };

type Props = {
  /** The entry's tenant, as the page resolved it through `api.my_tenants`. */
  tenant: EditorTenant;
  /** The signed-in user the page was rendered for, as Supabase Auth verified it. */
  userId: string;
  /** Null, with `fresh`: a new entry, made by the first save (NewEntryForm). */
  entryId: string | null;
  fresh?: Fresh;
  fields: FieldDescriptor[];
  /** The type's version the page was rendered with, which every save names (`saveDraft`: another is `outdated`). */
  schemaVersion: number;
  /** The field the list title comes from: it is set larger than the rest. */
  titleKey: string;
  initialData: Record<string, unknown>;
  initialVersion: number;
  /** What the publish validator has against the draft as the page read it (WR-05, `gapsOf`); null or absent: not known. */
  initialGaps?: Gap[] | null;
  /** The entry has a published revision (Task 25: the publish panel offers to take it down). */
  published?: boolean;
  /** The draft version that is published now (`published_draft_version`), or null. */
  publishedVersion?: number | null;
  /** The draft's content is the published revision's though its version is newer (PublishPanel). */
  sameAsPublished?: boolean;
  /** The entry can be deleted (H2: „Eyða", into the trash), published or not. False for a singleton. */
  trashable?: boolean;
  /** The first page of the entry's history, and with it the site's state from its last committed request (null: none). */
  history?: HistoryPage | null;
  /** The page was opened right after a restore: when the version restored was published, said once (null: nothing was). */
  restored?: string | null;
  /** The drafts of the entry that something else replaced and that are still kept (§5.5), the latest first. */
  replaced?: ReplacedDraft[];
  /** The page was opened right after one of them was taken back: when that draft was last saved, said once (null: none was). */
  taken?: string | null;
  /** The entry's publication status as the page read it (PublishPanel's `initialStatus`). */
  initialStatus?: PublicationStatusRow | null;
  /** The time that waits for the entry to leave the site (decision 113.1); null for none, 'unread' when it could not be read. */
  initialSchedules?: Schedules | 'unread';
  /** The shared preview's open link and its answers (§7.5); 'unread' when they could not be read. Absent: nothing can be shared. */
  initialShared?: Shared | 'unread';
  /** The way back (the bar's „‹ {list}“): the list at this entry's row, or a single page's home. */
  back?: { href: string; label: string; name: string; home?: boolean };
  /**
   * A single page's fixed heading (its name). Without it the heading is the title field itself,
   * edited in place (`titleKey`).
   */
  fixedHeading?: string;
  /** Under a single page's heading: when its content was last known right (`reviewLine`). */
  review?: ReactNode;
  /** The form's parts under their headings (`formSections`), the title field left out unless `fixedHeading`. */
  sections?: FormSection[];
  /** The entry's address on the site, for „Afrita slóð“ while it is published (null: none). */
  siteUrl?: string | null;
  /** The address it will have, where an editor may choose it until the first publication (decision 122.6): null for an entry not made yet. Absent: it can't be chosen. */
  address?: Address | null;
  /** The tenant's site, where „Opna á vef“ goes when the entry has no address of its own (null: none). */
  siteHome?: string | null;
  /** The site's pages the entry's preview shows it on, after the one „Forskoða“ opens (`pagesBeside`). */
  previewPages?: readonly string[];
  /** The field that places the entry among its type's; absent for a single page, whose pages never change. */
  placedBy?: string;
  /** Reads those pages again once the entry may have moved to others. */
  loadPreviewPages?: typeof previewPagesAction;
  /** The type's fields side by side in so many columns, where there is room (`TypeDefinition.columns`). */
  columns?: 2 | 3;
  /** The workspace this page is a tab of, and the type it shows; null for a page that stands alone. */
  workspace?: (Workspace & { current: string }) | null;
  /** An entry of a list, whose title is typed as its heading; or a single page, under its own name. */
  frame?: 'entry' | 'page';
  /** The form stands above a list, in a compact frame (`StructureIntro`), with these words on its publish button. */
  inline?: { publish: string };
  /** Ways to images that belong to another form (`TypeDefinition.shortcuts`). */
  shortcuts?: readonly FormShortcut[];
  /** A copied entry: what came with it and is still to be looked over, as the page read it (WR-10). */
  copyChecks?: readonly OpenCheck[];
  /** Goes to another page of the CMS: the copy just made. */
  openPage?: (href: string) => void;
  /** Whether this form's page is older than what the tab has saved, from whoever then puts it aside (CurrentEntryForm.tsx). */
  outOfDate?: () => boolean;
  /** The entries that refer to this one, as the page read them (ST-06). Null: the read failed. Absent: not asked. */
  uses?: readonly EntryUse[] | null;
  /** The entry's notes, and the names of the tenant's people (decision 117). Absent: an introduction, which shows neither. */
  together?: TogetherRead;
  /** Reads the history again after a request this page saw committed, and each „Sýna eldri“. */
  loadHistory?: typeof loadHistoryPage;
  /** Reads the last committed request again after one that ended before its commit. */
  loadSite?: typeof loadCommittedRequest;
  /** Reads the replaced drafts again: as the history opens, and after „Halda minni útgáfu“. */
  loadReplaced?: typeof loadReplacedDrafts;
  /** Reads the entry's address on the site again (its slug locked by the first publish). */
  readSiteLink?: typeof entrySiteLinkAction;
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
 *
 * A new entry (`fresh`, WR-12) has no id, and nothing of it is anywhere, until something is written in it:
 * the first save makes it, and from then on this is that entry's form, at its address. Until then nothing says
 * „Vistað“, and what needs an entry (the preview, the history, „Meira“'s actions) is not there to be used.
 * „Birta“ works from the first letter on: it makes the entry and publishes it.
 */
export function EntryForm({
  tenant,
  userId,
  entryId: givenId,
  fresh,
  fields,
  schemaVersion,
  titleKey,
  initialData,
  initialVersion,
  initialGaps,
  published = false,
  publishedVersion = null,
  sameAsPublished = false,
  trashable = false,
  history: initialHistory = null,
  loadHistory = loadHistoryPage,
  loadSite = loadCommittedRequest,
  loadReplaced = loadReplacedDrafts,
  replaced: initialReplaced = [],
  taken = null,
  readSiteLink = entrySiteLinkAction,
  restored = null,
  initialStatus,
  initialSchedules = NOTHING_WAITS,
  initialShared,
  back = { href: '.', label: t.entries.back, name: t.entries.back },
  fixedHeading,
  review,
  sections: givenSections,
  siteUrl = null,
  address,
  siteHome = null,
  previewPages,
  placedBy,
  loadPreviewPages = previewPagesAction,
  columns,
  workspace = null,
  frame = 'entry',
  inline,
  shortcuts = [],
  copyChecks = NO_CHECKS,
  openPage = (href) => window.location.assign(href),
  outOfDate,
  uses,
  together: togetherRead = NO_READ,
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
  // The entry's name as this form last saved it, or took it from a newer version: what the browser
  // title says from then on (`browserTitle`), what places it among the others (`placedBy`), and how many
  // times that has happened. Null until then: the page's own title is right.
  const [saved, setSaved] = useState<{ title: string; place: unknown; count: number } | null>(null);
  const nameSaved = useCallback((values: Record<string, unknown>) => setSaved((last) => ({ title: entryName(values[titleKey]), place: placedBy === undefined ? null : values[placedBy], count: (last?.count ?? 0) + 1 })), [titleKey, placedBy]);
  // WR-05: what the last save said the draft still lacks. It is of the saved draft, a beat behind what
  // is typed, and only ever replaced by the answer of a newer save (publish/readiness.ts).
  const savedGaps = useSavedGaps(fresh ? 0 : initialVersion, initialGaps, initialData);
  const { saved: gapsSaved, forget: forgetGaps } = savedGaps;
  // The drafts that something else replaced (§5.5). `keptOver`: „Halda minni útgáfu“ was saved, and the list
  // read after it has the very draft it went over. Said only then, never from the save alone.
  const [replaced, setReplaced] = useState(initialReplaced);
  const [keptOver, setKeptOver] = useState(false);
  const replacedRead = useRef(0);
  const readReplaced = useCallback(
    async (id: string, over?: number) => {
      const read = ++replacedRead.current;
      const list = await loadReplaced(tenant.id, id).catch(() => null);
      if (list === null) return;
      if (over !== undefined) setKeptOver(keepsVersion(list, over));
      if (read === replacedRead.current) setReplaced(list);
    },
    [loadReplaced, tenant.id],
  );
  // The draft a restore or a take-back replaced, when the page was opened right after it: the version just
  // before the one the page read, and nothing has been saved since.
  const keptBefore = (restored !== null || taken !== null) && keepsVersion(initialReplaced, initialVersion - 1);
  // Whether the form is still on the screen, for the answer of a save sent as it was left; and since when.
  const shown = useRef(true);
  const openedAt = useRef(0);
  const place = useRef<string | null>(null);
  useEffect(() => {
    shown.current = true;
    openedAt.current = Date.now();
    place.current = historyPlace();
    return () => {
      shown.current = false;
    };
  }, []);
  // Signed out: an answer that comes after it leaves nothing in the tab.
  const signedOut = useRef(false);
  // What every save of this form does with its answer, whichever way it was sent. `id`: the entry's, or a
  // new one's slot, whose answer says which entry it is now.
  const answered = useCallback(
    (id: string, sending: ReturnType<SaveDraft>, values: Record<string, unknown>, version: number, over?: true) =>
      noteSave(
        id,
        sending.then((result: SaveDraftResult) => {
          if (fresh && result.entryId !== undefined) {
            noteMade(fresh.pageId, result.entryId);
            if (place.current !== null) noteMade(place.current, result.entryId);
            if (!shown.current) fresh.madeAway();
          }
          // Here too, for the save a form sends as it is left: its answer comes when the form is gone.
          if (result.ok) {
            (signedOut.current ? noteVersion : noteSavedVersion)(result.entryId ?? id, result.version);
            nameSaved(values);
            gapsSaved(result.version, result.gaps, values);
            if (over) void readReplaced(id, version);
          }
          return result;
        }),
      ),
    [nameSaved, gapsSaved, readReplaced, fresh],
  );
  const [save] = useState<SaveDraft>(() => (id: string, version: number, values: unknown, over?: true) =>
    answered(id, saveDraftAction(id, version, values, userId, over ? { schemaVersion, over } : { schemaVersion }), values as Record<string, unknown>, version, over),
  );
  // WR-13: the save of a tab that is hidden or closed. What it holds is what the form holds then.
  const [exit] = useState(() => {
    const send = exitSave({ tenantSlug: tenant.slug, userId, schemaVersion });
    const saving: ExitSave = (id, version, change, over) => {
      const sending = send(id, version, change, over);
      return sending === null ? null : answered(id, sending, latest.current, version, over);
    };
    return saving;
  });
  // WR-12: the first save of a new entry, which makes it, and the same as the tab is hidden or closed.
  const [making] = useState(() => {
    if (!fresh) return undefined;
    const { pageId, type, slot, href } = fresh;
    const send = exitCreate({ tenantSlug: tenant.slug, userId, schemaVersion, type });
    const create: CreateDraft = (key, values) => answered(slot, createDraftAction(tenant.slug, type, key, values, userId, schemaVersion), values as Record<string, unknown>, 1);
    const exitMaking: ExitCreate = (key, values) => {
      const sending = send(key, values);
      return sending === null ? null : answered(slot, sending, values, 1);
    };
    const onMade = (id: string) => moveAddress(href, entryHref(tenant.slug, type, { id }), openedAt.current, () => shown.current);
    return { slot, key: pageId, create, exit: exitMaking, onMade };
  });
  const [left] = useState(() => leftStore(userId));
  const [leftUnsaved, setLeftUnsaved] = useState<LeftSaid[]>([]);
  const [sessionIsValid] = useState(() => () => sessionIsUser(userId));
  const autosave = useAutosave({ entryId: givenId, fresh: making, initialVersion, save, sessionIsValid, loadLatest: loadDraftAction, store, schemaVersion, onRestore: replaceValues, initialData, exit, left, onLeftUnsaved: setLeftUnsaved, outOfDate });
  const { schedule: autosaveLater, takeTheirs, pendingData, close, discardRestored, settle, saveNow, savedVersion, abandon } = autosave;
  const entryId = givenId ?? autosave.madeId ?? null;
  // The form renders again on every edit, so whether one waits to be saved is read here.
  const pending = pendingData() !== null;
  // The card under the form has references, so the questions that count them again keep the line's room.
  const usesKnown = (uses?.length ?? 0) > 0;
  // A new entry with nothing written in it: there is nothing to save, nothing saved and nothing to publish.
  const untouched = entryId === null && !pending;
  // Every version this form has come to hold, for the pages the browser may bring back (seen-versions.ts).
  useEffect(() => {
    if (entryId !== null) noteVersion(entryId, autosave.version);
  }, [entryId, autosave.version]);
  useEffect(
    () =>
      onSignOut(() => {
        signedOut.current = true;
        close();
      }),
    [close],
  );
  const discardCopy = useCallback(() => {
    discardRestored();
    replaceValues(initialData);
  }, [discardRestored, replaceValues, initialData]);
  // ⌘S (WR-14): what waits is sent now, and the save line answers each ask once what was typed is saved.
  const [saveAsked, setSaveAsked] = useState(0);
  const askSave = useCallback(() => {
    saveNow();
    setSaveAsked((n) => n + 1);
  }, [saveNow]);
  const blocked = autosave.state === 'conflict' || autosave.state === 'signed_out' || autosave.state === 'restored' || autosave.state === 'outdated' || autosave.state === 'locked';
  // A time is set for the draft to be published: nothing changes it until then. A change that is on its way as it is set is dropped with it.
  const locked = useRef(false);
  const reloadTheirs = useCallback(() => {
    const theirs = takeTheirs();
    if (theirs === null) return;
    replaceValues(theirs);
    nameSaved(theirs);
    // Their version's gaps were never read here: nothing is said of them until the next save answers.
    forgetGaps();
  }, [takeTheirs, replaceValues, nameSaved, forgetGaps]);
  const { keepMine: saveMine } = autosave;
  const keepMine = useCallback(() => {
    // What the last save here said is of a draft before theirs: gone until this one answers.
    forgetGaps();
    saveMine();
  }, [forgetGaps, saveMine]);
  const change = useCallback(
    (key: string, value: unknown) => {
      if (locked.current) return;
      const next = { ...latest.current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      latest.current = next;
      setData(next);
      autosaveLater(next);
    },
    [autosaveLater],
  );
  // F3: a field set from outside itself (TM-13: one field of an earlier version), through `change` like
  // any edit, mounted anew to show it, with its way back beside it (form/undo.ts).
  const [readValues] = useState(() => () => latest.current);
  const [focusField] = useState(() => (key: string) => goToField({ key }));
  const outside = useFieldSets({ read: readValues, data, change, generation, focus: focusField });
  const setBack = (key: string) => {
    const line = outside.line(key);
    return line === null || locked.current ? null : <UndoLine line={line} onUndo={() => outside.undo(key)} />;
  };
  const fieldLabels = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f.label])), [fields]);
  // Whether the publish panel says the entry is on the site or on its way there (H2).
  const [onSite, setOnSite] = useState(published);

  const { value: copied, confirmedAll } = useCopied({ entryId, checks: copyChecks, fields, data, initialData });
  // „Afrita færslu“ (WR-10): what waits is saved first, so the copy is of what is on the screen. The key is this
  // version's: pressed again after an answer that was lost, it leads to the same copy.
  const [copying, setCopying] = useState<'busy' | 'failed' | null>(null);
  const copyKey = useRef({ version: 0, key: '' });
  const copyEntry = async () => {
    if (entryId === null || copying === 'busy') return;
    setCopying('busy');
    // A save that fails says so itself, and nothing is copied.
    if (!(await settle().catch(() => false))) return setCopying(null);
    const version = savedVersion();
    if (copyKey.current.version !== version) copyKey.current = { version, key: crypto.randomUUID() };
    const made = await copyEntryAction(entryId, copyKey.current.key).catch(() => null);
    if (!made?.ok) return setCopying('failed');
    copyKey.current = { version: 0, key: '' };
    setCopying(null);
    // The editor has gone elsewhere since: the copy is in its list, and they stay where they are.
    if (shown.current) openPage(made.href);
  };

  const title = entryName(data[titleKey]);
  // The browser title follows the entry's title as it is saved, never as it is typed. A single page,
  // and an introduction above its list, are named by their place in the navigation, which no save
  // changes. The browser reads the first <title> in the head, where React puts one as it is mounted,
  // and takes it away with the form; the page's own is left alone, so the next page's title is never
  // this one. A new element for each save (`key`): the page's own may have been mounted again since,
  // ahead of this one, by a link to this same entry with another query (Next.js keys its head by it).
  const browserTitle = saved !== null && frame === 'entry' && !inline ? <title key={saved.count}>{pageTitle(saved.title)}</title> : null;
  const fieldsByKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);
  const titleField = fixedHeading === undefined ? fieldsByKey.get(titleKey) : undefined;
  // Without sections from the page: one part with every field but the title in the heading.
  const sections: FormSection[] = givenSections ?? [{ label: null, keys: fields.map((f) => f.key).filter((k) => k !== titleField?.key) }];

  // Until the first publication, where the address can be chosen (decision 122.6): a publication carries the one this page showed as it
  // was asked for, and the server requests nothing if it is another by then. An answer to what was asked first (AskFirst) carries the
  // one of that first press. Anywhere else the calls are as they have always been.
  const canChoose = address !== undefined && !inline;
  const addressNow = useRef<Addressing | null>(null);
  const pressed = useRef<ShownAddress | undefined>(undefined);
  const carried = useRef<ShownAddress | undefined>(undefined);
  const showing = () => {
    const now = addressNow.current?.address;
    return now ? { slug: now.slug, chosen: now.chosen } : undefined;
  };
  const { prepareToPublish } = autosave;
  const prepareShowing = useCallback(() => {
    pressed.current = showing();
    return prepareToPublish();
  }, [prepareToPublish]);
  /** Asks with what the page showed, and reads the address again where that was another. */
  const withAddress = async <T extends object>(first: boolean, ask: (shown: ShownAddress | undefined) => Promise<T>): Promise<T> => {
    if (first) carried.current = pressed.current;
    const answer = await ask(carried.current);
    if ('error' in answer && answer.error === 'address_changed') addressNow.current?.read();
    return answer;
  };
  const [publishShowing] = useState(() => (id: string, version: number, confirmed?: number) => withAddress(confirmed === undefined, (shown) => requestPublishAction(id, version, confirmed, shown)));
  // The request carries the version the autosave acknowledged once it has saved what the editor saw
  // when they pressed Publish (review focus 3; 2026-12-11). One instance: the bar, the history panel
  // and the pinned bar all read it.
  const publication = usePublication({
    entryId,
    tenantId: tenant.id,
    version: autosave.version,
    prepare: canChoose ? prepareShowing : prepareToPublish,
    publish: canChoose ? publishShowing : undefined,
    disabled: blocked,
    initiallyPublished: published,
    publishedVersion,
    initiallySameAsPublished: sameAsPublished,
    fieldLabels,
    onSiteChange: trashable ? setOnSite : undefined,
    onCopiedConfirmed: confirmedAll,
    initialStatus,
    initialSite: initialHistory?.site,
    loadSite,
  });
  const waits = initialSchedules === 'unread' ? undefined : initialSchedules;
  // What is on the screen is saved first, and the time is set for that very version.
  const publishLater = async (id: string, at: string, confirmed?: number) => {
    setBothSaid(false);
    pressed.current = showing();
    if (!(await settle().catch(() => false))) return { error: 'error' as const };
    return canChoose ? withAddress(confirmed === undefined, (shown) => schedulePublishAction(id, savedVersion(), at, confirmed, shown)) : schedulePublishAction(id, savedVersion(), at, confirmed);
  };
  const [bothSaid, setBothSaid] = useState(false);
  const publishAhead = useSchedule({ action: 'publish', entryId, tenantId: tenant.id, offered: tenant.publishLater === true && !inline, initial: waits && waits.publish, publication, schedule: publishLater });
  const withdrawing = useSchedule({ entryId, tenantId: tenant.id, offered: tenant.schedules === true, initial: waits && waits.unpublish, publication, follows: !!publishAhead.waiting || publishAhead.fired });
  // Of an entry that isn't on the site, cancelling the publication cancels the withdrawal that was to follow, in the database too.
  const goesWithIt = !publication.published && !!publishAhead.waiting ? (withdrawing.waiting ?? null) : null;
  const cancelAppearing = async () => {
    const cancelled = await publishAhead.cancel();
    if (cancelled && goesWithIt) {
      withdrawing.forget();
      setBothSaid(true);
    }
    return cancelled;
  };
  const appearing = { ...publishAhead, cancel: cancelAppearing, said: bothSaid && publishAhead.said ? t.publish.schedule.publish.cancelledBothSaid : publishAhead.said };
  const isLocked = !!appearing.waiting || appearing.fired;
  locked.current = isLocked;
  const sharing = useSharedPreview({ tenant, userId, entryId, offered: tenant.sharesPreview === true && !inline, initial: initialShared, version: autosave.version, settle, savedVersion, labels: fieldLabels });
  const openSharing = useRef<((from: HTMLElement) => void) | null>(null);
  // The pages „Forskoða“ offers beside the first: of the saved draft, whose date may have moved it.
  const beside = usePreviewPages({
    entryId,
    initial: previewPages,
    place: placedBy === undefined ? undefined : saved ? saved.place : initialData[placedBy],
    publishedVersion: publication.publishedVersion,
    load: placedBy === undefined ? undefined : loadPreviewPages,
  });
  const { pages, afterLive } = useWorkspacePages({ workspace, tenantId: tenant.id, live: publication.check === 'draw' });
  const here = workspace?.pages.find((page) => page.type === workspace.current);
  // Whether this form holds what the site does not: typed and not yet saved, changed since it was
  // published, refused, still on its way (nothing is claimed before its proof), or never published.
  const unpublished = !publication.published || publication.inFlight || publication.changed || publication.state?.tone === 'error' || pendingData() !== null;
  // What the introduction's frame offers to publish: the same, but a delivery committed and being proven
  // or retried is a state there, not something to publish again (stage 6).
  const toPublish = !publication.published || publication.publishing || publication.changed || publication.state?.tone === 'error' || pendingData() !== null;
  const stuck = blocked || autosave.state === 'error';
  const leaving = useMemo(() => ({ settle, stuck }), [settle, stuck]);
  // Which side the notes' card is on; null until the page knows its width, when the stylesheet decides.
  const wide = useMedia(COLUMN);
  const side = !useHydrated() ? null : wide && frame === 'entry' ? 'column' : 'under';
  const heading = useRef<HTMLDivElement>(null);
  // The history as the page read it, and again each time this page sees a publish or a withdrawal
  // committed (the new version is then in it, on its way) and settled: it shows without a reload. The
  // request the page loaded with, already settled, is in what the page read. A failed read keeps what is
  // shown. (The prop seeds it once: nothing refreshes this page in place; a restore reloads it.)
  const [history, setHistory] = useState(() => holdHistory(initialHistory));
  const [people, setPeople] = useState(NOBODY_YET);
  // Delivered and pending only on the sweep's own check (`reconciling`) is settled too: the version is
  // the published one already.
  const settled =
    publication.answering?.status === 'committed' && publication.state !== null
      ? `${publication.answering.request_id}:${isFinal(publication.state) || publication.state.reconciling === true ? 'settled' : 'committed'}`
      : null;
  const historyFor = useRef<string | null | undefined>(undefined);
  const historyRead = useRef(0);
  useEffect(() => {
    if (entryId === null || historyFor.current === undefined || settled === null || settled === historyFor.current) {
      historyFor.current = settled ?? historyFor.current ?? null;
      return;
    }
    historyFor.current = settled;
    // The newest read wins, whatever order the answers come in; a later request starting does not
    // cancel it (it may itself never settle).
    const read = ++historyRead.current;
    loadHistory(tenant.id, entryId)
      .then((page) => {
        if (read === historyRead.current) setHistory((held) => withFirst(held, page));
      })
      .catch(() => undefined);
  }, [settled, loadHistory, tenant.id, entryId]);
  // R16: the fields a refused publish names, in the form's order, until another request answers.
  const order = useMemo(() => [...(titleField ? [titleField.key] : []), ...sections.flatMap((p) => p.keys)], [titleField, sections]);
  // Decision 117: the notes, who else has the entry open, and who saved it last. The title typed as the heading
  // has no label for a note to stand at, so a note on it shows with the entry's own.
  const labelled = useMemo(() => new Set(order.filter((key) => key !== titleField?.key && fieldsByKey.has(key))), [order, titleField, fieldsByKey]);
  const together = useTogether({ tenantSlug: tenant.slug, userId, entryId: inline ? null : entryId, version: autosave.version, draft: history.draft, read: togetherRead, onForm: labelled });
  // The fields as the form has them, for the history and what a version is compared by.
  const inOrder = useMemo(() => [...order.flatMap((key) => fieldsByKey.get(key) ?? []), ...fields.filter((f) => !order.includes(f.key))], [order, fieldsByKey, fields]);
  const { answering, titles } = publication;
  // The form's values when it first showed the refusal: what its positions are read by.
  const refusedAt = useRef<{ request: string; data: Record<string, unknown> } | null>(null);
  if (answering && refusedAt.current?.request !== answering.request_id) refusedAt.current = { request: answering.request_id, data: latest.current };
  const named = useMemo(
    () => refusedFields(answering, fields, order, (ref) => referenceLine(ref, fieldLabels, titles), data, refusedAt.current?.data),
    [answering, fields, order, fieldLabels, titles, data],
  );
  // All it named was texts over their limit, and each is within it now (WR-03): the refusal has nothing
  // left to say here. The pill still says how the last request ended.
  const refusalSettled = named !== null && named.length === 0;
  // A list item is named by its position in the version refused. The first time the form shows a
  // refusal it takes the key (`_key`) of the item at that position, so the mark, the link and the
  // item's number follow the item when the editor moves or removes items; a removed item is no
  // longer named. (Later edits are held while a publish is decided, so the form then holds that version.)
  const refused = useMemo(() => {
    if (!named || !answering) return named;
    const placed: RefusedField[] = [];
    for (const f of named) {
      if (f.item === undefined) {
        placed.push(f);
        continue;
      }
      const then = refusedAt.current?.data[f.key];
      const item = Array.isArray(then) ? (then[f.item] as { _key?: unknown } | undefined) : undefined;
      const itemKey = typeof item?._key === 'string' ? item._key : null;
      const list = data[f.key];
      const position = itemKey !== null && Array.isArray(list) ? list.findIndex((item) => (item as { _key?: unknown } | null)?._key === itemKey) : -1;
      if (position !== -1) placed.push({ ...renumbered(f, fieldLabels[f.key] ?? f.key, position), itemKey: itemKey! });
    }
    return placed.length > 0 ? placed : null;
  }, [named, answering, data, fieldLabels]);
  const refusedByKey = useMemo(() => {
    const byKey = new Map<string, RefusedField[]>();
    for (const r of refused ?? []) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
    return byKey;
  }, [refused]);
  // WR-05: the readiness line. Not beside a refusal that names its fields, which says more and is the
  // worker's own word; and not while the form cannot save (a conflict, a lost session, a copy from the
  // tab not yet saved), when what was last saved is not what is on the screen.
  const ready = useMemo(() => (refused || blocked ? null : readinessOf(savedGaps.held, fields, order, data)), [refused, blocked, savedGaps.held, fields, order, data]);
  // One line in two places (with the bar's notes, and under the bar), so one answer to whether it is open.
  const [readyOpen, setReadyOpen] = useState(false);
  const readyLine = ready ? <ReadinessLine readiness={ready} open={readyOpen} onOpenChange={setReadyOpen} /> : null;
  const field = (key: string, part?: FormSection) => {
    const f = fieldsByKey.get(key);
    if (!f) return null;
    const problems = refusedByKey.get(f.key);
    return (
      <div
        key={`${f.key}:${generation}:${outside.mark(f.key)}`}
        // A card with a fixed place takes its share of the row by its picture's shape.
        style={f.slot ? ({ '--share': Math.sqrt(f.frames?.[0] ? f.frames[0].width / f.frames[0].height : 1200 / 630) } as CSSProperties) : undefined}
        onFocus={(e) => together.notes.focused(f.key, e)}
        data-field={f.key} data-kind={f.kind} data-refused={problems ? '' : undefined} data-wide={part?.columns && isWide(f) ? '' : undefined} data-named={part?.label === f.label ? '' : undefined}>
        <NotedField field={f.key} label={f.label} locked={isLocked}>
        <RefusedItems.Provider value={problems ? new Set(problems.flatMap((p) => [p.itemKey, p.at?.item].filter((key) => key !== undefined))) : NONE}>
          <Refused.Provider value={refusedAtControl(f.key, problems)}>
            <Locked locked={isLocked}>
              <FieldInput field={f} id={`field-${f.key}`} value={data[f.key]} siblings={data} onChange={(value) => change(f.key, value)} />
            </Locked>
          </Refused.Provider>
        </RefusedItems.Provider>
        {problems?.map((p, i) => (
          <p key={i} id={refusalId(f.key, i)} className="err refusal-line" data-testid={`refusal-${f.key}`}>
            <Icon name="alert" />
            {p.line}
          </p>
        ))}
        {setBack(f.key)}
        {shortcuts.filter((s) => s.after === f.key).map((s) => (
          <ImageShortcut key={s.href} shortcut={s} />
        ))}
        </NotedField>
      </div>
    );
  };

  // The entry's address on the site, as the page read it with its slug. A slug follows the title, or is chosen, until
  // the first publish locks it (decision 81), so once this page sees its first publish committed the
  // address is read again, and then stays.
  const [siteAddress, setSiteAddress] = useState(siteUrl);
  // The address is the one the site serves: read when the entry was already published, or read again
  // after its first publish. Until then it may still be the slug from before that publish, so it is
  // not offered to share (ST-02).
  const [addressSure, setAddressSure] = useState(published);
  // Read once it has answered; a read that fails (or answers nothing) is tried once more.
  const addressRead = useRef(published);
  const addressTries = useRef(0);
  const [addressRetry, setAddressRetry] = useState(0);
  useEffect(() => {
    if (entryId === null || !publication.published || addressRead.current || addressTries.current >= 2) return;
    addressTries.current += 1;
    let live = true;
    const again = () => live && addressTries.current < 2 && setAddressRetry((n) => n + 1);
    readSiteLink(entryId)
      .then((url) => {
        if (!live) return;
        if (url === null) return again();
        addressRead.current = true;
        setSiteAddress(url);
        setAddressSure(true);
      })
      .catch(again);
    return () => {
      live = false;
    };
  }, [publication.published, entryId, readSiteLink, addressRetry]);

  // Until the first publication, what the address will be (decision 122.6). One published before and taken off the site was never offered it.
  const addressing = useAddress({
    entryId,
    offered: canChoose,
    initial: address,
    published: publication.published,
    publishing: publication.publishing,
    savedTitle: saved?.title ?? null,
    settle,
  });
  addressNow.current = addressing;

  // The publishing controls of B.2 (stage 6): the two lines, the one action and the pill. The draft
  // differs from what is published once an edit is typed, not only once it is saved.
  const controls = publishControls({
    request: publication.request,
    row: publication.answering,
    siteRow: publication.siteRow,
    loaded: publication.loaded,
    published: publication.published,
    everPublished: publication.published || history.pages.some((page) => page.items.length > 0),
    changed: publication.changed || pending || autosave.state === 'saving',
    publishedAt: history.pages.flatMap((page) => page.items).find((item) => item.published)?.at ?? null,
    sendAgain: tenant.sendAgain === true,
    publishing: publication.publishing,
    redelivering: publication.redelivering,
    refusedFields: refused?.length ?? 0,
    refusalSettled,
    now: new Date(),
  });

  // Null: what the refusal could not tell as fields is said in words (PublicationNotes).
  const refusalStrip = refused ? <RefusalStrip fields={refused} /> : refusalSettled ? <></> : null;

  // What the entry's bar holds, whichever frame the form is in.
  const actions = {
    publication,
    save: <SaveLine state={autosave.state} pending={pending} asked={saveAsked} nothing={untouched} />,
    blocked,
    // Preview shows the saved draft (spec §7.5, M3-12).
    preview: { entryId, fieldLabels, version: autosave.version, pages: beside.pages, onPages: beside.set, unsaved: () => autosave.state === 'saving' || autosave.pendingData() !== null },
    history: (panel: HistoryFrame) => entryId === null ? null : (
      <RevisionHistory
        {...panel}
        tenantSlug={tenant.slug}
        entryId={entryId}
        userId={userId}
        fields={inOrder}
        history={history}
        request={publication.answering}
        siteRow={publication.siteRow}
        version={autosave.version}
        people={people}
        onPeople={setPeople}
        loadOlder={(before) => loadHistory(tenant.id, entryId, before)}
        onOlder={(before, page) => setHistory((held) => withOlder(held, before, page))}
        settle={settle}
        unsaved={pending || autosave.state === 'saving'}
        // Nothing is put into a draft that is locked.
        blocked={blocked || isLocked}
        publishing={publication.publishing}
        onFetchField={outside.set}
        replaced={replaced}
        onReadReplaced={() => void readReplaced(entryId)}
      />
    ),
    scheduling: withdrawing,
    unpublishQuestion: (close: () => void, lock: (locked: boolean) => void) => (
      <UnpublishQuestion publication={publication} scheduling={withdrawing} appears={appearing.waiting ?? null} usesOf={uses === undefined ? null : entryId} usesKnown={usesKnown} blocked={blocked} close={close} lock={lock} />
    ),
    notes: (
      <>
        <PublicationNotes publication={publication} refusal={refusalStrip} />
        {readyLine}
      </>
    ),
  };
  // A list's entry, once it is made; a single page has its one entry.
  const copyable = trashable && entryId !== null;
  const notices = (
    <>
      {isLocked ? <LockedNotice scheduling={appearing} leaves={goesWithIt} /> : null}
      {taken ? (
        <Notice tone="success" role="status">
          <span suppressHydrationWarning>{takenLine(taken, new Date())}</span>
          {keptBefore ? ` ${t.editor.history.replaced.kept}` : null}
        </Notice>
      ) : restored ? (
        <Notice tone="success" role="status">
          {/* What the draft's line says beside it: something to publish, or nothing (OB-01). */}
          <span suppressHydrationWarning>
            {restoredLine(restored, { published: publication.published, changed: publication.changed || pending || autosave.state === 'saving' }, new Date())}
          </span>
          {keptBefore ? ` ${t.editor.history.replaced.kept}` : null}
        </Notice>
      ) : null}
      {/* One, unless the entry was left unsaved in several tabs. */}
      {leftUnsaved.map(({ at, lost }, i) => (
        <Notice key={i} tone="warning" aria-live="polite" data-testid="left-unsaved">
          {(lost ? t.editor.leftUnsaved : t.editor.leftUnsavedUnsure).replace('{when}', siteTime(at, new Date()))}
        </Notice>
      ))}
      {keptOver && !blocked ? (
        // Not role="status": the save line is the page's one status region while the form is edited.
        <Notice tone="success" aria-live="polite" data-testid="kept-over">
          {t.editor.history.replaced.kept}
        </Notice>
      ) : null}
      {autosave.state === 'conflict' ? (
        <ConflictNotice theirs={autosave.theirs} fields={fields} mine={data} retry={autosave.retry} keepMine={keepMine} reloadTheirs={reloadTheirs} />
      ) : autosave.state === 'restored' ? (
        <RestoredNotice save={autosave.saveRestored} discard={discardCopy} locked={isLocked} />
      ) : (
        <SaveProblem state={autosave.state} retry={autosave.retry} />
      )}
    </>
  );

  if (inline && entryId !== null)
    return (
      <EditorTenantProvider value={tenant}>
        <IntroFrame
          {...actions}
          settled={refusalSettled ? controls.pill : undefined}
          id={`intro-${entryId}`}
          entryId={entryId}
          name={fixedHeading ?? title}
          publish={inline.publish}
          toPublish={toPublish}
          // A refusal that names the field is said at the field, the only one there is: no strip of links.
          notes={
            <>
              <PublicationNotes publication={publication} refusal={refused || refusalSettled ? <></> : null} />
              {readyLine}
            </>
          }
        >
          {/* ⌘S saves the introduction too; the list of keys belongs to an entry's own page. */}
          <FormKeys onSave={askSave} help={false} />
          <ScheduleSaid said={appearing.said || withdrawing.said} />
          <AskFirst publication={publication} go={goToField} />
          <FieldFromAddress fields={fields} data={data} />
          <div className="intro-notices">{notices}</div>
          <form onSubmit={(e) => e.preventDefault()} className="intro-form">
            {fields.map((f) => field(f.key))}
            {/* Only a sign that the text is edited here: the text itself is what is clicked, and its label names it. */}
            <span className="intro-pencil">
              <Icon name="pencil" />
            </span>
          </form>
        </IntroFrame>
      </EditorTenantProvider>
    );

  // One card, in the column where the window has it, else under the title, where it stands only with something in it.
  const memos = (place: 'column' | 'under') => (place === side || side === null ? <EntryNotes notes={together.notes} place={place} labels={fieldLabels} /> : null);
  // What has been shared, in the same two places; there only once something has.
  const hasShared = sharing.offered && (!sharing.read || sharing.shared.link !== null || sharing.shared.answers.length > 0);
  const sharedCard = (place: 'column' | 'under') => (hasShared && (place === side || side === null) ? <SharedCard sharing={sharing} place={place} onOpen={(from) => openSharing.current?.(from)} /> : null);
  const under = together.notes.any || !together.notes.read || together.notes.writing.has(NEW_ON_ENTRY) ? memos('under') : null;
  const refusedTitle = titleField && refusedByKey.get(titleField.key);
  // „Síðast yfirfarið“ stands only until the draft is saved anew.
  const reviewed = review ? <UntilSaved saved={saved !== null}>{review}</UntilSaved> : null;
  const header = workspace ? (
    <>
      <div ref={heading}>
        {/* The page's name is in the bar; here it is said for a reader who goes by headings. */}
        <PageHeader title={<>{workspace.label}<span className="sr-only">: {fixedHeading ?? title}</span></>}>
          <p className="lede">{t.editor.workspace.each}</p>
        </PageHeader>
      </div>
      <WorkspaceTabs label={workspace.label} pages={pages} current={workspace.current} unpublished={unpublished} userId={userId} />
      {reviewed}
    </>
  ) : frame === 'page' ? (
    <div ref={heading}>
      <PageHeader title={fixedHeading ?? title}>{reviewed}</PageHeader>
    </div>
  ) : null;

  return (
    <EditorTenantProvider value={tenant}>
      <LeavingProvider value={leaving}>
        <CopiedProvider value={copied}>
        <NotesProvider value={together.notes}>
        {browserTitle}
        <FormKeys onSave={askSave} />
        {/* WR-17, WR-10: what a publish asks first, whichever of this entry's controls it was pressed in. */}
        <AskFirst publication={publication} go={goToField} />
        <FieldFromAddress fields={fields} data={data} />
        {header}
        <EditorBar
          {...actions}
          shareCard={tenant.shareCard ? { save: settle, ownPage: tenant.shareCard.ownPage } : null}
          appearing={appearing}
          publishLaterQuestion={(close, lock) => <PublishLaterQuestion scheduling={appearing} blocked={blocked} close={close} lock={lock} />}
          sharing={tenant.sharesPreview === true ? { preview: sharing, open: openSharing } : null}
          back={back}
          title={fixedHeading ?? title}
          heading={heading}
          controls={controls}
          saveWord={<SaveWord state={autosave.state} pending={pending} nothing={untouched} />}
          untouched={untouched}
          copy={copyable ? { run: () => void copyEntry(), state: copying } : null}
          siteUrl={siteAddress}
          addressSure={addressSure}
          addressing={addressing}
          siteLink={siteAddress ?? siteHome}
          column={frame === 'entry'}
          // What the two lines say themselves (a delivery not confirmed, a publish failed before its
          // commit) steps aside from the strip where the lines are in view (the column, entry.css), and
          // what the phone's foot says itself below 1024 px (responsive.css).
          notes={
            <>
              <PublicationNotes publication={publication} lined={controls.lined} noted={controls.noted} refusal={refusalStrip} />
              {readyLine}
            </>
          }
          readiness={ready ? { words: readinessLine(ready), line: (leave) => <ReadinessLine readiness={ready} leave={leave} place="sheet" /> } : null}
          // Once in the trash, what the form still held is dropped with the tab's copy, so leaving for the list
          // saves nothing and asks nothing (not `close()`, which would show "signed out").
          trashQuestion={
            trashable && entryId !== null ? (close, lock) => <TrashEntry entryId={entryId} askUses={uses !== undefined} usesKnown={usesKnown} disabled={blocked} onSite={onSite} cancel={close} onBusyChange={lock} beforeLeave={() => (abandon(), dropOpenNotes(userId, entryId))} /> : null
          }
          scope={
            workspace && here
              ? {
                  workspace: workspace.label,
                  name: here.label,
                  publish: here.words.publish,
                  others: <OthersWait pages={pages} current={workspace.current} live={publication.check === 'draw' && afterLive} />,
                }
              : undefined
          }
          here={present(together.present)}
          lastSaved={together.lastSaved}
          memos={frame === 'entry' ? <>{sharedCard('column')}{memos('column')}</> : null}
          // The column has the card's own button, and so has the card under the title.
          note={{ offered: side !== 'column' && under === null, write: () => together.notes.start({ field: null, fromMenu: true }), made: together.notes.made, returnFocus: together.notes.returnFocus }}
          sections={frame === 'entry' ? <SectionNav sections={sections} /> : null}
        />
        {/* WR-05: under the bar, not in it, so the bar over the form stays one row (entry.css says which of the two shows). */}
        {ready ? <ReadinessLine readiness={ready} place="under" open={readyOpen} onOpenChange={setReadyOpen} /> : null}
        <NotesSaid notes={together.notes} />
        <ScheduleSaid said={appearing.said || withdrawing.said} />
        <span className="sr-only" aria-live="polite">{sharing.said}</span>
        <span className="sr-only" aria-live="polite" data-testid="address-said">{addressing?.said}</span>
        <div className="ed-page">
          {notices}
          <CopiedList copied={copied} />
          <form onSubmit={(e) => e.preventDefault()} className="ed-form">
            {header ? null : (
              <div ref={heading} className="ed-head" data-field={titleField?.key} data-refused={refusedTitle ? '' : undefined}>
                {titleField ? (
                  <>
                    <Refused.Provider value={refusedAtControl(titleField.key, refusedTitle)}>
                      <Locked locked={isLocked}>
                        <TitleInput key={`${generation}:${outside.mark(titleKey)}`} field={titleField} value={data[titleKey]} siblings={data} onChange={(value) => change(titleKey, value)} />
                      </Locked>
                    </Refused.Provider>
                    {refusedTitle?.map((p, i) => (
                      <p key={i} id={refusalId(titleField.key, i)} className="err refusal-line" data-testid={`refusal-${titleField.key}`}>
                        <Icon name="alert" />
                        {p.line}
                      </p>
                    ))}
                    <CopiedNote id={`field-${titleKey}`} />
                    {setBack(titleField.key)}
                  </>
                ) : (
                  <h1>{fixedHeading ?? title}</h1>
                )}
                {/* It keeps its room once something is written, so that nothing moves under the first letter. */}
                {fresh ? (
                  <p className="ed-not-made" data-over={untouched ? undefined : ''} data-testid="not-made">
                    {t.entries.notMade}
                  </p>
                ) : null}
              </div>
            )}
            {sharedCard('under')}
            {under}
            {sections.map((part, i) => (
              <FormPart key={i} part={part} index={i} columns={columns} lists={part.keys.length === 1 && isListNamed(fieldsByKey.get(part.keys[0]!), part.label)}>
                {part.keys.map((key) => field(key, part))}
              </FormPart>
            ))}
          </form>
          {uses === undefined ? null : <EntryUses uses={uses} />}
        </div>
        </NotesProvider>
        </CopiedProvider>
      </LeavingProvider>
    </EditorTenantProvider>
  );
}

/** The id of a refusal's line under its field, for the control's `aria-describedby`. */
const refusalId = (key: string, index: number) => `field-${key}-refusal-${index}`;

/** What the field's own controls are told of the refusal's lines under it, or null when it has none. */
const refusedAtControl = (key: string, problems: readonly RefusedField[] | undefined): RefusedHere | null =>
  problems ? { control: `field-${key}`, lines: problems.map((_, i) => refusalId(key, i)).join(' '), excess: problems.find((p) => p.excess !== undefined)?.excess ?? null, at: problems.find((p) => p.at !== undefined)?.at ?? null } : null;

const isListNamed = (field: FieldDescriptor | undefined, name: string | null): boolean => field?.kind === 'list' && field.label === name;

/**
 * R16: the strip under the bar for a refused publish that names its fields: how many need fixing,
 * and one link to each (a list item by its label and number). A link brings its field into view
 * under the bar and puts the focus in it; a list item's link opens that item.
 */
function RefusalStrip({ fields }: { fields: RefusedField[] }) {
  return (
    <div className="bar-strip refusal" data-testid="publish-refusal">
      <strong>{t.publish.invalid}</strong>
      <span>{refusalCount(fields.length)}</span>
      <span className="refusal-gap" />
      <span className="refusal-links">
        {fields.map((f) => (
          <a key={`${f.key}:${f.item ?? ''}`} href={`#field-${f.key}`} className="refusal-link" onClick={(e) => (e.preventDefault(), goToField(f))}>
            {f.name}
            <Icon name="arrowRight" />
          </a>
        ))}
      </span>
    </div>
  );
}

/**
 * What the publication has to say under the bar: a request that could not be sent, a status that
 * could not be read, and a state that went wrong, with its detail and what it names.
 */
function PublicationNotes({ publication, refusal, lined = false, noted = false }: { publication: Publication; refusal: ReactNode; lined?: boolean; noted?: boolean }) {
  const { state, loadFailed, notice } = publication;
  const failed = state?.tone === 'error';
  if (!failed && !loadFailed && !notice) return null;
  return (
    <>
      {/* A refusal that names its fields says so with links (R16); any other failure in words. */}
      {refusal ?? (failed ? (
        <div className="bar-strip" data-testid="publish-refusal" data-lined={lined ? '' : undefined} data-noted={noted ? '' : undefined}>
          <strong>{state.label}</strong>
          {state.lines ? (
            <ul data-testid="publish-lines">
              {state.lines.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          ) : null}
          {state.detail ? (
            <p data-testid="publish-detail">
              {state.label === t.publish.deliveryFailed ? `${state.detail} ${t.publish.refusal.draftUnchanged}` : state.detail}
            </p>
          ) : null}
        </div>
      ) : null)}
      {loadFailed ? <Notice role="note">{t.publish.statusUnavailable}</Notice> : null}
      {notice ? (
        <Notice tone="error" role="alert">
          {notice}
        </Notice>
      ) : null}
    </>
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
 * until the editor chooses to save them, or to drop them and go back to the saved draft. While the entry is locked
 * they can't be saved: the notice over the form says how to open it.
 */
function RestoredNotice({ save, discard, locked }: { save: () => void; discard: () => void; locked: boolean }) {
  return (
    <Notice as="div" tone="info" role="alert">
      <strong>{t.editor.restoredCopy}</strong>
      <p>{t.editor.restoredCopyBody}</p>
      <div className="note-acts">
        <Button variant="ink" size="sm" onClick={save} disabled={locked}>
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
    case 'locked':
    case 'outdated': {
      const words = state === 'locked' ? t.editor.lockedForm : t.editor.outdatedForm;
      // Nothing can be saved from here: the page has to be opened again, once what was typed is copied.
      return (
        <Notice as="div" tone="error" role="alert">
          <strong>{words.title}</strong>
          <p>{words.body}</p>
          <div className="note-acts">
            <Button size="sm" onClick={() => window.location.reload()}>
              {t.editor.reload}
            </Button>
          </div>
        </Notice>
      );
    }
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
