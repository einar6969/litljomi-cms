'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { BundlePreview } from './bundle.ts';
import { boxOf, fieldAddress, gapElement, markedTexts, showsDraft, textAt, type MarkedText } from './marked-page.ts';
import { fieldId, withoutPreviewMarks } from './marks.ts';
import { PREVIEW_END_PATH } from './preview-cookie.ts';

/** Everything a visitor of a preview reads here. The sites it stands on are Icelandic. */
const WORDS = {
  preview: 'Forskoðun',
  onlyPublished: 'Hér sést aðeins birt efni',
  missing: (n: number) => `${n} atriði vantar`,
  show: 'Sýna',
  showAll: 'Sýna það sem vantar',
  next: 'Næsta',
  nextAll: 'Sýna það næsta sem vantar',
  at: (i: number, n: number, name: string) => `${i} af ${n}: ${name}`,
  elsewhere: 'Sést ekki á þessari síðu.',
  edit: 'Breyta',
  editField: (name: string) => `Breyta: ${name}`,
  editEntry: 'Breyta færslunni',
  leave: 'Loka',
  leaveWhat: ' forskoðun',
};

// In a shadow root, so that no style of the site's reaches it and none of these reaches the site.
const STYLES = `
:host { all: initial; display: block; height: 72px; }
* { box-sizing: border-box; }
.bar, .edit { font: 500 14px/20px system-ui, -apple-system, 'Segoe UI', sans-serif; color: #fff; background: #171717; }
.bar { position: fixed; z-index: 2147483647; bottom: max(12px, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; width: max-content; max-width: calc(100vw - 16px); padding: 6px; border-radius: 12px; box-shadow: 0 0 0 1px rgba(255,255,255,.16), 0 8px 28px -8px rgba(0,0,0,.45); }
.name { flex: 1 0 92px; min-width: 92px; max-width: 240px; padding: 0 8px 0 10px; }
.name b { display: block; font-weight: inherit; }
.name i { display: block; overflow: hidden; font-size: 12px; font-style: normal; line-height: 16px; color: #bdbdbd; text-overflow: ellipsis; white-space: nowrap; }
.gaps { display: flex; align-items: center; min-width: 0; gap: 4px; }
.now { min-width: 0; padding: 0 4px 0 8px; color: #d4d4d4; }
.now:empty { padding: 0; }
.now b { display: block; overflow: hidden; font-weight: inherit; text-overflow: ellipsis; white-space: nowrap; }
.now i { display: block; font-size: 12px; font-style: normal; line-height: 16px; color: #bdbdbd; }
.now.only { color: #fff; }
.now.only b { white-space: normal; }
.act { flex: none; min-height: 36px; padding: 8px 12px; border: 0; border-radius: 8px; font: inherit; color: inherit; background: #333; text-decoration: none; cursor: pointer; }
.act.quiet { background: transparent; white-space: pre; }
.act:hover { background: #454545; }
.act:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
.edge { position: fixed; z-index: 2147483645; pointer-events: none; border-radius: 4px; outline: 1.5px solid rgba(23,23,23,.6); box-shadow: 0 0 0 3px rgba(255,255,255,.55); }
.edit { position: fixed; z-index: 2147483646; overflow: hidden; width: 1px; height: 1px; clip-path: inset(50%); white-space: nowrap; text-decoration: none; }
.edit.on { width: auto; transform: translateX(-100%); height: 28px; padding: 4px 10px; clip-path: none; border-radius: 7px; box-shadow: 0 0 0 1px rgba(255,255,255,.35); cursor: pointer; }
.edit.on:hover { background: #333; }
.edit.on:focus-visible { outline: 2px solid #171717; outline-offset: 2px; }
@media (pointer: coarse) { .edit.on { height: 40px; padding: 10px 16px; } .act { min-height: 44px; padding: 12px; } }
@media (max-width: 479px) { :host { height: 104px; } .wide { display: none; } .bar.at { flex-wrap: wrap; } .bar.at .name { display: flex; flex: 1 0 100%; align-items: baseline; gap: 8px; max-width: none; padding-top: 4px; } .bar.at .name i { min-width: 0; } .bar.at .gaps { flex: 1 1 0; } .bar.at .now { flex: 1; } }
@media print { :host { display: none; } }
`;

/** How far the outline stands from the text, and how long the control stays once the pointer has left it. */
const EDGE = 4;
const LINGER_MS = 300;

/** What is outlined: a marked text, or the element a gap was found in. */
type Active = { text: MarkedText | null; element: Element; by: 'pointer' | 'touch' | 'focus' | 'gap' };
type Box = { top: number; left: number; width: number; height: number };

const stillPlease = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = (el: Element) => el.getClientRects().length > 0;

function useShadow(): [(host: HTMLElement | null) => void, ShadowRoot | null] {
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const attach = useCallback((host: HTMLElement | null) => {
    if (!host) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    // A stylesheet object, not a <style>: a site's Content-Security-Policy may refuse the second.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    root.adoptedStyleSheets = [sheet];
    setShadow(root);
  }, []);
  return [attach, shadow];
}

/**
 * The marked texts of the page as it is now: a navigation within the site changes them. A part of the page can
 * be opened or closed without its content changing, in ways too many to watch. Which texts are shown matters to
 * the keyboard, so it is also looked at as Tab is pressed, before the focus moves; and after a click and a new
 * width, for a screen reader that moves without Tab.
 */
function useMarkedTexts(): MarkedText[] {
  const [texts, setTexts] = useState<MarkedText[]>([]);
  useEffect(() => {
    let timer: number | undefined;
    const read = () => {
      window.clearTimeout(timer);
      timer = undefined;
      setTexts(markedTexts(document.body));
    };
    const tab = (event: KeyboardEvent) => {
      if (event.key === 'Tab') flushSync(read);
    };
    // Not put off by the next change: a page that is always moving is read too.
    const later = () => {
      timer ??= window.setTimeout(read, 150);
    };
    const observer = new MutationObserver(later);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    document.addEventListener('keydown', tab, true);
    document.addEventListener('click', later, true);
    window.addEventListener('resize', later);
    read();
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', tab, true);
      document.removeEventListener('click', later, true);
      window.removeEventListener('resize', later);
      window.clearTimeout(timer);
    };
  }, []);
  return texts;
}

/**
 * Whether this page shows anything of what is previewed (0.5.2). A preview is of one entry, and the rest of the site is as
 * it is published: another entry's page too, though a preview of that one was opened in the same browser. Known before
 * the page is painted, as it is drawn anew: published content never stands under a bar that says only „Forskoðun“.
 */
function useDraftHere(entryId: string): boolean {
  const [here, setHere] = useState(() => showsDraft(document.body, entryId));
  useEffect(() => {
    let was: boolean | undefined;
    const look = () => {
      const now = showsDraft(document.body, entryId);
      if (now !== was) flushSync(() => setHere(now));
      was = now;
    };
    const observer = new MutationObserver(look);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-cms-entry'] });
    // Not in the effect itself, where React can't draw at once.
    queueMicrotask(look);
    return () => observer.disconnect();
  }, [entryId]);
  return here;
}

/** What is copied or dragged out of a preview goes without the marks. */
function useCleanCopy(): void {
  useEffect(() => {
    const clean = (event: Event, data: DataTransfer | null): boolean => {
      const selection = document.getSelection();
      if (event.defaultPrevented || !data || !selection || selection.isCollapsed) return false;
      const words = selection.toString();
      if (withoutPreviewMarks(words) === words) return false;
      const holder = document.createElement('div');
      for (let i = 0; i < selection.rangeCount; i += 1) holder.append(selection.getRangeAt(i).cloneContents());
      data.setData('text/plain', withoutPreviewMarks(words));
      data.setData('text/html', withoutPreviewMarks(holder.innerHTML));
      return true;
    };
    const copy = (event: ClipboardEvent) => {
      if (clean(event, event.clipboardData)) event.preventDefault();
    };
    // Never prevented: that would stop the drag. A link or a picture dragged by itself is not the selection.
    const drag = (event: DragEvent) => {
      if (event.target instanceof Node && document.getSelection()?.containsNode(event.target, true)) clean(event, event.dataTransfer);
    };
    document.addEventListener('copy', copy);
    document.addEventListener('dragstart', drag);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('dragstart', drag);
    };
  }, []);
}

/** Only in a preview, and only in the browser (`CmsPreview`). It reads the site's page and changes nothing in it. */
export default function PreviewOverlay({ preview }: { preview: BundlePreview }) {
  const [attach, shadow] = useShadow();
  const texts = useMarkedTexts();
  const draftHere = useDraftHere(preview.entryId);
  useCleanCopy();
  const [active, setActive] = useState<Active | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [gapAt, setGapAt] = useState<{ index: number; here: boolean } | null>(null);
  const leaving = useRef<number | undefined>(undefined);

  const names = useMemo(() => new Map((preview.fields ?? []).map((f) => [fieldId(f.path), f])), [preview.fields]);
  const gaps = useMemo(() => {
    const seen = new Map<string, number>();
    return (preview.gaps ?? []).map((gap) => {
      const nth = seen.get(gap.text) ?? 0;
      seen.set(gap.text, nth + 1);
      return { ...gap, field: fieldId(gap.path), nth };
    });
  }, [preview.gaps]);

  // The page was read again: what is outlined may be gone from it, or be another object for the same text.
  const current = useMemo(() => {
    if (!active) return null;
    if (!active.text) return active.element.isConnected ? active : null;
    const text = texts.find((t) => t.element === active.element && t.field === active.text!.field);
    return text ? { ...active, text } : null;
  }, [active, texts]);

  // The site's own clicks are never touched: this only looks at where the pointer and the focus are. The reader of a
  // shared link has nothing to change: no text is outlined for them by itself, only a gap they ask for.
  const editable = Boolean(preview.entryUrl);
  useEffect(() => {
    const pointedAt = (event: PointerEvent) => (editable && event.target instanceof Element ? textAt(texts, event.target, event.clientX, event.clientY) : null);
    const own = (event: Event) => (event.target as Element | null)?.shadowRoot != null && (event.target as Element).shadowRoot === shadow;
    const stay = () => {
      window.clearTimeout(leaving.current);
      leaving.current = undefined;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (own(event)) return stay();
      const text = pointedAt(event);
      if (text) {
        stay();
        setActive((was) => (was?.text === text && was.by === 'pointer' ? was : { text, element: text.element, by: 'pointer' }));
      } else if (leaving.current === undefined) {
        leaving.current = window.setTimeout(() => {
          leaving.current = undefined;
          setActive((was) => (was?.by === 'pointer' ? null : was));
        }, LINGER_MS);
      }
    };
    const press = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || own(event)) return;
      const text = pointedAt(event);
      setActive(text && { text, element: text.element, by: 'touch' });
    };
    const focus = (event: FocusEvent) => {
      const target = event.target;
      if (own(event) || !(target instanceof Element)) return;
      const text = editable && target.matches('a, button, summary') ? texts.find((t) => target.contains(t.element) || t.element.contains(target)) : undefined;
      setActive(text ? { text, element: text.element, by: 'focus' } : null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActive(null);
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerdown', press, { passive: true });
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key);
    return () => {
      stay();
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerdown', press);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key);
    };
  }, [texts, shadow, editable]);

  // The outline follows its text while the page scrolls or changes its size.
  useEffect(() => {
    if (!current) {
      setBox(null);
      return;
    }
    const measure = () => {
      const { text, element } = current;
      const at = text ? boxOf(text, texts.some((t) => t !== text && t.element === text.element)) : element.getBoundingClientRect();
      setBox(at.width > 0 && at.height > 0 ? { top: at.top - EDGE, left: at.left - EDGE, width: at.width + 2 * EDGE, height: at.height + 2 * EDGE } : null);
    };
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', again, { capture: true, passive: true });
    window.addEventListener('resize', again);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', again, { capture: true });
      window.removeEventListener('resize', again);
    };
  }, [current, texts]);

  const bringIntoView = (element: Element, always: boolean) => {
    const { top, bottom } = element.getBoundingClientRect();
    if (!always && top >= 0 && bottom <= window.innerHeight) return;
    // The beginning of what is taller than the window, the middle of everything else.
    const tall = bottom - top > window.innerHeight - 160;
    element.scrollIntoView({ block: tall ? 'start' : 'center', behavior: stillPlease() ? 'auto' : 'smooth' });
  };

  const showGap = () => {
    const index = gapAt ? (gapAt.index + 1) % gaps.length : 0;
    const gap = gaps[index]!;
    const visible = texts.filter((t) => shown(t.element));
    const element = gapElement(document.body, visible, gap, shown);
    setGapAt({ index, here: element !== null });
    if (!element) return setActive(null);
    const text = visible.find((t) => t.element === element && t.field === gap.field) ?? null;
    setActive({ text, element, by: 'gap' });
    bringIntoView(element, true);
  };

  const gap = draftHere && gapAt ? gaps[gapAt.index] : undefined;
  const gapAddress = gap ? fieldAddress(preview.entryUrl, gap.path) : null;

  const links = useMemo(
    () =>
      texts.map((text) => {
        const field = names.get(text.field);
        // A text the page doesn't show (a closed part, the other of two for two widths) is no stop for the keyboard.
        return { text, field, href: fieldAddress(preview.entryUrl, field?.path), visible: shown(text.element) };
      }),
    [texts, names, preview.entryUrl],
  );

  /** The control above the outline's end, where it covers least; under a small one that has no room above; at the window's top in one that began above it. */
  const editAt = (at: Box) => {
    const height = window.matchMedia('(pointer: coarse)').matches ? 40 : 28;
    const above = at.top - height;
    const top = above >= 8 ? above : at.height < 160 ? at.top + at.height : 8;
    return { top, left: Math.max(100, Math.min(at.left + at.width, document.documentElement.clientWidth - 8)) };
  };

  const content = (
    <>
      {current && box ? <div className="edge" style={box} /> : null}
      <div className={gap ? 'bar at' : 'bar'} role="region" aria-label={WORDS.preview}>
        <span className="name">
          <b>{WORDS.preview}</b>
          {/* A page may show other entries beside this one, and they are as they are published. */}
          {preview.name ? <i title={preview.name}>{preview.name}</i> : null}
        </span>
        <div className="gaps">
          {/* Always there, so that a screen reader says what comes into it. */}
          <div className={draftHere ? 'now' : 'now only'} role="status">
            {!draftHere ? <b>{WORDS.onlyPublished}</b> : gaps.length > 0 ? <b>{gap && gapAt ? WORDS.at(gapAt.index + 1, gaps.length, gap.label) : WORDS.missing(gaps.length)}</b> : null}
            {gap && gapAt && !gapAt.here ? <i>{WORDS.elsewhere}</i> : null}
          </div>
          {draftHere && gaps.length > 0 ? (
            <button type="button" className="act" aria-label={gap && gaps.length > 1 ? WORDS.nextAll : WORDS.showAll} onClick={showGap}>
              {gap && gaps.length > 1 ? WORDS.next : WORDS.show}
            </button>
          ) : null}
          {gap && gapAddress ? (
            <a className="act" href={gapAddress} target="_blank" rel="noopener noreferrer" aria-label={WORDS.editField(gap.label)}>
              {WORDS.edit}
            </a>
          ) : null}
        </div>
        <a className="act quiet" href={PREVIEW_END_PATH} aria-label={WORDS.leave + WORDS.leaveWhat}>
          {WORDS.leave}
          <span className="wide">{WORDS.leaveWhat}</span>
        </a>
      </div>
      {/* One for each text, in the page's order: hidden until its text is pointed at, or until the keyboard reaches it here. */}
      {links.map(({ text, field, href, visible }, i) => {
        if (!href) return null;
        const on = current?.text === text && box !== null && current.by !== 'gap';
        return (
          <a
            key={i}
            className={on ? 'edit on' : 'edit'}
            style={on ? editAt(box) : undefined}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={field ? WORDS.editField(field.label) : WORDS.editEntry}
            tabIndex={visible || on ? undefined : -1}
            aria-hidden={visible || on ? undefined : true}
            onFocus={() => {
              setActive({ text, element: text.element, by: 'focus' });
              bringIntoView(text.element, false);
            }}
            onBlur={() => setActive((was) => (was?.by === 'focus' && was.element === text.element ? null : was))}
          >
            {WORDS.edit}
          </a>
        );
      })}
    </>
  );

  return (
    <div ref={attach} lang="is" data-cms-preview="">
      {shadow ? createPortal(content, shadow) : null}
    </div>
  );
}
