/**
 * The number of the copy the reader last opened from this page, kept in the tab: an answer belongs to the version
 * seen (architecture §7.5), and the preview can open in this very tab, or the page be read again days later. Links
 * are told apart by a part of their key's SHA-256: the key itself is stored nowhere. A browser that keeps nothing,
 * or can make no hash, gives null, and the reader is asked to open the preview again.
 */
export type OpenedCopy = { read: () => number | null; write: (copy: number) => void };

const NOWHERE: OpenedCopy = { read: () => null, write: () => {} };

export async function openedCopy(key: string): Promise<OpenedCopy> {
  let slot: string;
  try {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    slot = `shared-preview:${Array.from(new Uint8Array(hash).slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return NOWHERE;
  }
  return {
    read: () => {
      try {
        const copy = Number(window.sessionStorage.getItem(slot));
        return Number.isInteger(copy) && copy > 0 ? copy : null;
      } catch {
        return null;
      }
    },
    write: (copy) => {
      try {
        window.sessionStorage.setItem(slot, String(copy));
      } catch {
        // Kept by the page alone, as long as it stands.
      }
    },
  };
}
